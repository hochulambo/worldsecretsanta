import { walletFromRequest } from "@/lib/auth";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { randomId } from "@/lib/ids";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { parseReportReason } from "@/lib/sanitize";
import { getWish } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await rateLimit(`report:${clientIp(request)}`, 8, 60 * 60 * 1000))) {
    return error("Too many reports. Try later.", 429, request);
  }
  const body = (await request.json().catch(() => null)) as {
    wishId?: string;
    reason?: string;
  } | null;
  const wishId = body?.wishId?.trim() ?? "";
  const wish = await getWish(wishId);
  if (!wish || wish.status === "hidden") return error("Wish not found.", 404, request);
  const reason = parseReportReason(body?.reason);
  if ("error" in reason) return error(reason.error, 400, request);
  await sql(
    "insert into reports (id, wish_id, reporter_wallet, reason) values ($1, $2, $3, $4)",
    [randomId("rep"), wishId, await walletFromRequest(request), reason.reason],
  );
  return json({ ok: true });
}
