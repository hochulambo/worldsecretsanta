import { timingSafeEqual } from "node:crypto";
import { isPublishedApp } from "./config";
import { sql } from "./db";
import { randomToken } from "./ids";

export async function adminSecret(): Promise<string | null> {
  const fromEnv = process.env.WISHGLOW_ADMIN_SECRET?.trim() ?? "";
  if (fromEnv !== "") return fromEnv;
  if (isPublishedApp()) return null;
  const rows = await sql<{ value: string }>("select value from app_kv where name = $1", [
    "local_admin_secret",
  ]);
  if (rows[0]?.value) return rows[0].value;
  const value = randomToken(24);
  await sql(
    "insert into app_kv (name, value) values ($1, $2) on conflict (name) do nothing",
    ["local_admin_secret", value],
  );
  const again = await sql<{ value: string }>("select value from app_kv where name = $1", [
    "local_admin_secret",
  ]);
  return again[0]?.value ?? value;
}

export async function requireAdmin(request: Request): Promise<boolean> {
  const secret = await adminSecret();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (token === "") return false;
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
