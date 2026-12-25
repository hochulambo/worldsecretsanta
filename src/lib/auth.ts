import { createHmac, timingSafeEqual } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { cookies } from "next/headers";
import { SESSION_TTL_MS, isPublishedApp, signInMessage } from "./config";
import { sql } from "./db";
import { randomToken } from "./ids";

const COOKIE = "wg_session";

async function sessionSecret(): Promise<string> {
  const rows = await sql<{ value: string }>("select value from app_kv where name = $1", [
    "session_secret",
  ]);
  if (rows[0]?.value) return rows[0].value;
  const value = randomToken(32);
  await sql(
    "insert into app_kv (name, value) values ($1, $2) on conflict (name) do nothing",
    ["session_secret", value],
  );
  const again = await sql<{ value: string }>("select value from app_kv where name = $1", [
    "session_secret",
  ]);
  return again[0]?.value ?? value;
}

function signSessionId(id: string, secret: string): string {
  return createHmac("sha256", secret).update(id).digest("hex");
}

export function verifyWalletSignature(
  wallet: string,
  message: string,
  signatureBase58: string,
): boolean {
  try {
    const pubkey = new PublicKey(wallet).toBytes();
    const signature = bs58.decode(signatureBase58);
    return nacl.sign.detached.verify(
      new TextEncoder().encode(message),
      signature,
      pubkey,
    );
  } catch {
    return false;
  }
}

export async function createSession(wallet: string): Promise<string> {
  const id = randomToken(24);
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  await sql("insert into sessions (id, wallet, expires_at) values ($1, $2, $3)", [
    id,
    wallet,
    expires.toISOString(),
  ]);
  const secret = await sessionSecret();
  return `${id}.${signSessionId(id, secret)}`;
}

export async function readSessionWallet(token: string | undefined): Promise<string | null> {
  if (!token || !token.includes(".")) return null;
  const [id, mac] = token.split(".");
  if (!id || !mac) return null;
  const secret = await sessionSecret();
  const expected = signSessionId(id, secret);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const rows = await sql<{ wallet: string; expires_at: Date | string }>(
    "select wallet, expires_at from sessions where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await sql("delete from sessions where id = $1", [id]);
    return null;
  }
  return row.wallet;
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  const id = token.split(".")[0];
  if (id) await sql("delete from sessions where id = $1", [id]);
}

export async function walletFromRequest(request: Request): Promise<string | null> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)wg_session=([^;]+)/);
  return readSessionWallet(match?.[1] ? decodeURIComponent(match[1]) : undefined);
}

export async function walletFromCookies(): Promise<string | null> {
  const jar = await cookies();
  return readSessionWallet(jar.get(COOKIE)?.value);
}

export function sessionCookie(token: string): string {
  const secure = isPublishedApp() || process.env.NODE_ENV === "production";
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(): string {
  const secure = isPublishedApp() || process.env.NODE_ENV === "production";
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

export { COOKIE as SESSION_COOKIE, signInMessage };
