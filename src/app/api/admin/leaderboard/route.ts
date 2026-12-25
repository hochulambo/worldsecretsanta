import { requireAdmin } from "@/lib/admin";
import { sql } from "@/lib/db";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { isSolanaAddress } from "@/lib/sanitize";
import { toysForTotsOnSiteEnabled } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const tips = await sql<{ count: number; sum: string | number | null }>(
    "select count(*)::int as count, coalesce(sum(amount_lamports), 0) as sum from tips",
  );
  return json({
    toysForTotsEnabled: await toysForTotsOnSiteEnabled(),
    tipCount: tips[0]?.count ?? 0,
    tipLamports: (() => {
      const sum = BigInt(String(tips[0]?.sum ?? 0));
      return sum <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(sum) : sum.toString();
    })(),
  });
}

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  if (!(await requireAdmin(request))) return error("Admin secret required.", 401, request);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = typeof body?.action === "string" ? body.action : "";

  if (action === "exclude-wallet" || action === "include-wallet") {
    const wallet = typeof body?.wallet === "string" ? body.wallet.trim() : "";
    if (!isSolanaAddress(wallet)) return error("Enter a valid wallet.", 400, request);
    if (action === "exclude-wallet") {
      const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 240) : "";
      await sql(
        `insert into leaderboard_wallet_exclusions (wallet, reason)
         values ($1, $2)
         on conflict (wallet) do update set reason = excluded.reason`,
        [wallet, reason || null],
      );
    } else {
      await sql("delete from leaderboard_wallet_exclusions where wallet = $1", [wallet]);
    }
    return json({ ok: true });
  }

  if (action === "exclude-gift" || action === "include-gift") {
    const giftId = typeof body?.giftId === "string" ? body.giftId.trim() : "";
    const signature = typeof body?.signature === "string" ? body.signature.trim() : "";
    if (!giftId && !signature) return error("Gift id or signature required.", 400, request);
    const excluded = action === "exclude-gift";
    const rows = giftId
      ? await sql<{ id: string }>(
          "update gifts set excluded_from_leaderboard = $2 where id = $1 returning id",
          [giftId, excluded],
        )
      : await sql<{ id: string }>(
          "update gifts set excluded_from_leaderboard = $2 where signature = $1 returning id",
          [signature, excluded],
        );
    if (!rows[0]) return error("Gift not found.", 404, request);
    return json({ ok: true, giftId: rows[0].id });
  }

  if (action === "toys-for-tots") {
    const enabled = body?.enabled === true;
    await sql(
      `insert into app_kv (name, value, updated_at)
       values ('charity_toys_for_tots_enabled', $1, now())
       on conflict (name) do update set value = excluded.value, updated_at = now()`,
      [enabled ? "on" : "off"],
    );
    return json({ ok: true, enabled });
  }

  return error("Unknown admin action.", 400, request);
}
