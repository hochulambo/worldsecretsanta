import { requireWallet } from "@/lib/api-auth";
import { loadGiftIntent, verifyAndRecordGift } from "@/lib/gift-record";
import { localeFromRequest } from "@/i18n/request-locale";
import { translateServerError } from "@/i18n/server-errors";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  if (!(await rateLimit(`gift-verify:${auth.wallet}`, 30, 60 * 60 * 1000))) {
    return error("Too many verification attempts. Try later.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as {
    intentId?: string;
    signature?: string;
  } | null;
  const intentId = body?.intentId?.trim() ?? "";
  const signature = body?.signature?.trim() ?? "";
  if (!intentId || !signature) return error("Gift verification details are incomplete.", 400, request);

  const intent = await loadGiftIntent(intentId);
  if (!intent) return error("Gift intent not found.", 404, request);
  if (intent.giver_wallet !== auth.wallet) {
    return error("This gift belongs to another wallet.", 403, request);
  }

  const recorded = await verifyAndRecordGift({
    intent,
    giverWallet: auth.wallet,
    signature,
  });
  if (!recorded.ok) {
    return json(
      {
        error: translateServerError(localeFromRequest(request), recorded.error),
        retryable: Boolean(recorded.retryable),
      },
      recorded.status,
    );
  }
  return json({
    wish: recorded.wish,
    creditUnlocked: recorded.creditUnlocked,
    signature: recorded.signature,
  });
}
