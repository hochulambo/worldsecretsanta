import { requireAdmin } from "@/lib/admin";
import { sql } from "@/lib/db";
import { error, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const reports = await sql(
    `select r.id, r.wish_id, r.reason, r.created_at, w.body, w.status, w.kind
     from reports r join wishes w on w.id = r.wish_id
     order by r.created_at desc limit 100`,
  );
  return json({ reports });
}
