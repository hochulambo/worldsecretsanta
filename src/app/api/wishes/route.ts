import { requireWallet } from "@/lib/api-auth";
import { MIN_WISH_LAMPORTS } from "@/lib/config";
import { PERSONAL_LAMPORTS_GUARD } from "@/lib/lamports";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { localeFromRequest } from "@/i18n/request-locale";
import { translateServerError } from "@/i18n/server-errors";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { parseCountry, parseNickname, parseSolAmount, parseWishBody } from "@/lib/sanitize";
import { shortWallet } from "@/lib/format";
import { createPersonalWish, listOpenWishes, publicWish } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET() {
  const wishes = await listOpenWishes();
  return json({
    wishes: wishes.map((wish) =>
      publicWish(wish, { walletShort: wish.wallet ? shortWallet(wish.wallet) : null }),
    ),
  });
}

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  // Network limit stays in front as abuse protection, including mistyped letters.
  if (!(await rateLimit(`wish-ip:${clientIp(request)}`, 20, 60 * 60 * 1000))) {
    return error("Too many wishes from this network. Try later.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = parseWishBody(body?.text);
  if ("error" in text) return error(text.error, 400, request);
  const amount = parseSolAmount(body?.amountSol, MIN_WISH_LAMPORTS, PERSONAL_LAMPORTS_GUARD, {
    plainCeiling: true,
  });
  if ("error" in amount) return error(amount.error, 400, request);
  // Only a letter that passed validation counts toward the wallet limit.
  if (!(await rateLimit(`wish:${auth.wallet}`, 6, 60 * 60 * 1000))) {
    return error("Too many wishes from this wallet. Try later.", 429, request);
  }
  const created = await createPersonalWish({
    wallet: auth.wallet,
    text: text.text,
    amountLamports: amount.lamports,
    nickname: parseNickname(body?.nickname),
    countryCode: parseCountry(body?.countryCode),
  });
  if ("error" in created) {
    return json(
      {
        error: translateServerError(localeFromRequest(request), created.error),
        wishId: created.wishId ?? null,
      },
      created.status,
    );
  }
  return json(created, 201);
}
