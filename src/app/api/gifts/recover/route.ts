import { requireWallet } from "@/lib/api-auth";
import { chainClient } from "@/lib/chain";
import { sql } from "@/lib/db";
import { loadGiftIntent, verifyAndRecordGift } from "@/lib/gift-record";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  if (!(await rateLimit(`gift-recover:${auth.wallet}`, 120, 60 * 60 * 1000))) {
    return error("Too many verification attempts. Try later.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as {
    intentId?: string;
    signature?: string | null;
    lastValidBlockHeight?: number | null;
    startedAt?: number | null;
  } | null;
  const intentId = body?.intentId?.trim() ?? "";
  const signature = body?.signature?.trim() ?? "";
  const lastValidBlockHeight =
    typeof body?.lastValidBlockHeight === "number" && Number.isFinite(body.lastValidBlockHeight)
      ? body.lastValidBlockHeight
      : null;
  const startedAt =
    typeof body?.startedAt === "number" && Number.isFinite(body.startedAt) ? body.startedAt : null;
  if (!intentId) return error("Gift verification details are incomplete.", 400, request);

  const intent = await loadGiftIntent(intentId);
  if (!intent) return error("Gift intent not found.", 404, request);
  if (intent.giver_wallet !== auth.wallet) {
    return error("This gift belongs to another wallet.", 403, request);
  }

  if (intent.used_at) {
    const gifts = await sql<{ signature: string }>(
      "select signature from gifts where wish_id = $1 and giver_wallet = $2 and recipient = $3 and amount_lamports = $4 order by created_at desc limit 1",
      [intent.wish_id, auth.wallet, intent.recipient, intent.amount_lamports],
    );
    if (gifts[0] && (!signature || gifts[0].signature === signature)) {
      const recorded = await verifyAndRecordGift({
        intent,
        giverWallet: auth.wallet,
        signature: gifts[0].signature,
      });
      if (recorded.ok) {
        return json({
          status: "recorded",
          wish: recorded.wish,
          creditUnlocked: recorded.creditUnlocked,
          signature: recorded.signature,
        });
      }
    }
    return json({ status: "stillChecking", signature: signature || null });
  }

  if (signature) {
    const recorded = await verifyAndRecordGift({
      intent,
      giverWallet: auth.wallet,
      signature,
    });
    if (recorded.ok) {
      return json({
        status: "recorded",
        wish: recorded.wish,
        creditUnlocked: recorded.creditUnlocked,
        signature: recorded.signature,
      });
    }
    if (recorded.error === "Transaction failed on chain.") {
      return json({ status: "retryAllowed", reason: "failed" });
    }
    if (!recorded.retryable && recorded.status !== 400) {
      return error(recorded.error, recorded.status, request);
    }
    if (!recorded.retryable && recorded.error !== "Transaction was not found on chain." && recorded.error !== "Transaction is not confirmed yet.") {
      // A found transaction that does not match this gift must not unlock a second signature.
      let found = false;
      try {
        const tx = await chainClient().getTransaction(signature);
        found = tx.found && tx.success;
      } catch {
        found = false;
      }
      if (found) return error(recorded.error, recorded.status, request);
    }
  }

  let memoPayment = null;
  try {
    memoPayment = await chainClient().findMemoPayment(intent.recipient, intent.memo);
  } catch {
    memoPayment = null;
  }
  if (memoPayment?.signature) {
    const recorded = await verifyAndRecordGift({
      intent,
      giverWallet: auth.wallet,
      signature: memoPayment.signature,
      tx: memoPayment,
    });
    if (recorded.ok) {
      return json({
        status: "recorded",
        wish: recorded.wish,
        creditUnlocked: recorded.creditUnlocked,
        signature: recorded.signature,
      });
    }
    if (recorded.error === "Transaction failed on chain.") {
      return json({ status: "retryAllowed", reason: "failed" });
    }
  }

  if (lastValidBlockHeight != null) {
    try {
      const height = await chainClient().getBlockHeight();
      if (height > lastValidBlockHeight) {
        return json({ status: "retryAllowed", reason: "expired" });
      }
    } catch {
      return json({ status: "stillChecking", signature: signature || null });
    }
  } else if (startedAt != null && Date.now() - startedAt > 180_000) {
    return json({ status: "retryAllowed", reason: "expired" });
  }

  return json({ status: "stillChecking", signature: signature || memoPayment?.signature || null });
}
