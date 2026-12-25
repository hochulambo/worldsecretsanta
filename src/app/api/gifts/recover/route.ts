import { requireWallet } from "@/lib/api-auth";
import { chainClient } from "@/lib/chain";
import { sql } from "@/lib/db";
import { loadGiftIntent, verifyAndRecordGift, type GiftIntentRow } from "@/lib/gift-record";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { intentSearchWindow } from "@/lib/payment";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Intents created before the server stored a blockhash stay closed this long after expiry. */
const PREUPDATE_GRACE_MS = 15 * 60 * 1000;

function stillChecking(signature: string | null) {
  return json({ status: "stillChecking", signature });
}

async function paymentWindowClosed(intent: GiftIntentRow): Promise<boolean> {
  const stored = intent.last_valid_block_height == null ? null : Number(intent.last_valid_block_height);
  if (stored != null && Number.isFinite(stored) && stored > 0) {
    try {
      const height = await chainClient().getBlockHeight();
      return height > stored;
    } catch {
      return false;
    }
  }
  const expires = new Date(intent.expires_at).getTime();
  if (!Number.isFinite(expires)) return false;
  return Date.now() > expires + PREUPDATE_GRACE_MS;
}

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
  } | null;
  const intentId = body?.intentId?.trim() ?? "";
  const signature = body?.signature?.trim() ?? "";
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
    return stillChecking(signature || null);
  }

  let signatureFailed = false;
  if (signature) {
    let tx;
    try {
      tx = await chainClient().getTransaction(signature);
    } catch {
      return stillChecking(signature);
    }
    if (tx.found && !tx.success) {
      signatureFailed = true;
    } else if (tx.found && tx.success) {
      const recorded = await verifyAndRecordGift({
        intent,
        giverWallet: auth.wallet,
        signature,
        tx,
      });
      if (recorded.ok) {
        return json({
          status: "recorded",
          wish: recorded.wish,
          creditUnlocked: recorded.creditUnlocked,
          signature: recorded.signature,
        });
      }
      // A found payment that does not match this gift must not unlock another signature.
      return error(recorded.error, recorded.status, request);
    }
  }

  let search;
  try {
    search = await chainClient().findMemoPayment(
      intent.recipient,
      intent.memo,
      intentSearchWindow(intent.created_at, intent.expires_at),
    );
  } catch {
    return stillChecking(signature || null);
  }

  if (search.outcome === "incomplete") {
    return stillChecking(signature || null);
  }

  if (search.outcome === "found") {
    const recorded = await verifyAndRecordGift({
      intent,
      giverWallet: auth.wallet,
      signature: search.tx.signature,
      tx: search.tx,
    });
    if (recorded.ok) {
      return json({
        status: "recorded",
        wish: recorded.wish,
        creditUnlocked: recorded.creditUnlocked,
        signature: recorded.signature,
      });
    }
    // A successful on-chain payment must never unlock another signature.
    if (recorded.retryable) return stillChecking(search.tx.signature);
    return error(recorded.error, recorded.status, request);
  }

  if (search.outcome === "failed" || signatureFailed) {
    return json({ status: "retryAllowed", reason: "failed" });
  }

  if (!(await paymentWindowClosed(intent))) {
    return stillChecking(signature || null);
  }

  return json({ status: "retryAllowed", reason: "expired" });
}
