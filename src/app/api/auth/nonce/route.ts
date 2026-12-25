import { NONCE_TTL_MS, signInMessage } from "@/lib/config";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { randomToken } from "@/lib/ids";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isSolanaAddress } from "@/lib/sanitize";
import { resolveSignInOrigin } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await rateLimit(`nonce:${clientIp(request)}`, 12, 60_000))) {
    return error("Too many sign-in attempts. Wait a minute.", 429, request);
  }
  const origin = resolveSignInOrigin(request);
  if (!origin) return error("This sign-in request is not from a recognized site address.", 403, request);
  const body = (await request.json().catch(() => null)) as { wallet?: string } | null;
  const wallet = body?.wallet?.trim() ?? "";
  if (!isSolanaAddress(wallet)) return error("Connect a valid Solana wallet.", 400, request);
  const nonce = randomToken(16);
  const issuedAt = new Date().toISOString();
  await sql(
    "insert into auth_nonces (nonce, wallet, issued_at, expires_at, origin) values ($1, $2, $3, $4, $5)",
    [nonce, wallet, issuedAt, new Date(Date.now() + NONCE_TTL_MS).toISOString(), origin],
  );
  return json({
    nonce,
    issuedAt,
    message: signInMessage({
      wallet,
      nonce,
      issuedAt,
      origin,
    }),
  });
}
