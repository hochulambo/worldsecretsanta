import { requireAdmin } from "@/lib/admin";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const body = (await request.json().catch(() => null)) as { wishId?: string } | null;
  const wishId = body?.wishId?.trim() ?? "";
  if (!wishId) return error("Wish id required.", 400, request);
  await sql("update wishes set status = 'hidden' where id = $1", [wishId]);
  return json({ ok: true });
}
