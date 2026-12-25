import { sql } from "./db";

export async function rateLimit(
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const now = new Date();
  const rows = await sql<{ window_start: Date | string; count: number }>(
    "select window_start, count from rate_limits where bucket = $1",
    [bucket],
  );
  const row = rows[0];
  if (!row) {
    await sql(
      "insert into rate_limits (bucket, window_start, count) values ($1, $2, 1) on conflict (bucket) do update set window_start = excluded.window_start, count = 1",
      [bucket, now.toISOString()],
    );
    return true;
  }
  const start = new Date(row.window_start).getTime();
  if (now.getTime() - start > windowMs) {
    await sql(
      "update rate_limits set window_start = $2, count = 1 where bucket = $1",
      [bucket, now.toISOString()],
    );
    return true;
  }
  if (row.count >= limit) return false;
  await sql("update rate_limits set count = count + 1 where bucket = $1", [bucket]);
  return true;
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}
