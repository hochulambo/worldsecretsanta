import { requireWallet } from "@/lib/api-auth";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { setLeaderboardHidden } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { hidden?: unknown } | null;
  if (typeof body?.hidden !== "boolean") return error("Choose whether to hide this wallet.", 400, request);
  await setLeaderboardHidden(auth.wallet, body.hidden);
  return json({ hidden: body.hidden });
}
