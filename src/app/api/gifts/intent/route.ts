import { requireWallet } from "@/lib/api-auth";
import { MIN_GIFT_LAMPORTS, solFromLamports } from "@/lib/config";
import { PERSONAL_LAMPORTS_GUARD } from "@/lib/lamports";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { parseCountry, parseSolAmount } from "@/lib/sanitize";
import { parseTipChoice } from "@/lib/tips";
import { createGiftIntent } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  if (!(await rateLimit(`intent:${auth.wallet}`, 20, 60 * 60 * 1000))) {
    return error("Too many gift attempts. Try later.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const wishId = typeof body?.wishId === "string" ? body.wishId : "";
  if (!wishId) return error("Choose a wish to gift.", 400, request);
  const amount = parseSolAmount(body?.amountSol, 1, PERSONAL_LAMPORTS_GUARD, { plainCeiling: true });
  if ("error" in amount) return error(amount.error, 400, request);
  const intent = await createGiftIntent({
    wishId,
    giverWallet: auth.wallet,
    amountLamports: amount.lamports,
    giverCountry: parseCountry(body?.countryCode),
    tipChoice: parseTipChoice(body?.tipChoice),
    customTipSol: body?.customTipSol,
  });
  if ("error" in intent) return error(intent.error, intent.status, request);
  return json({
    ...intent,
    amountSol: solFromLamports(amount.lamports),
    irreversible: true,
    minGiftSol: solFromLamports(MIN_GIFT_LAMPORTS),
  });
}
