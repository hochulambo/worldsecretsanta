import { createSession, sessionCookie, verifyWalletSignature } from "@/lib/auth";
import { signInMessage } from "@/lib/config";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isSolanaAddress } from "@/lib/sanitize";
import { resolveSignInOrigin } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await rateLimit(`verify:${clientIp(request)}`, 12, 60_000))) {
    return error("Too many sign-in attempts. Wait a minute.", 429, request);
  }
  const origin = resolveSignInOrigin(request);
  if (!origin) return error("This sign-in request is not from a recognized site address.", 403, request);
  const body = (await request.json().catch(() => null)) as {
    wallet?: string;
    nonce?: string;
    signature?: string;
  } | null;
  const wallet = body?.wallet?.trim() ?? "";
  const nonce = body?.nonce?.trim() ?? "";
  const signature = body?.signature?.trim() ?? "";
  if (!isSolanaAddress(wallet) || nonce === "" || signature === "") {
    return error("Sign-in details are incomplete.", 400, request);
  }
  const rows = await sql<{
    wallet: string;
    issued_at: string | Date;
    expires_at: string | Date;
    used_at: string | Date | null;
    origin: string | null;
  }>("select wallet, issued_at, expires_at, used_at, origin from auth_nonces where nonce = $1", [nonce]);
  const row = rows[0];
  if (!row || row.wallet !== wallet) return error("This sign-in nonce is not valid.", 401, request);
  if (row.used_at) return error("This sign-in nonce was already used.", 401, request);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return error("This sign-in nonce expired. Try again.", 401, request);
  }
  if (row.origin && row.origin !== origin) {
    return error("This sign-in was started on a different site address.", 401, request);
  }
  const consumed = await sql<{ nonce: string }>(
    "update auth_nonces set used_at = now() where nonce = $1 and used_at is null returning nonce",
    [nonce],
  );
  if (!consumed[0]) return error("This sign-in nonce was already used.", 401, request);
  const message = signInMessage({
    wallet,
    nonce,
    issuedAt: new Date(row.issued_at).toISOString(),
    origin: row.origin || origin,
  });
  if (!verifyWalletSignature(wallet, message, signature)) {
    return error("Wallet signature could not be verified.", 401, request);
  }
  const token = await createSession(wallet);
  const response = json({ wallet });
  response.headers.set("set-cookie", sessionCookie(token));
  return response;
}
