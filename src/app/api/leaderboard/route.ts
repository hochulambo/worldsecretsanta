import { walletFromRequest } from "@/lib/auth";
import { json } from "@/lib/http";
import { leaderboard, type LeaderboardPeriod } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const period: LeaderboardPeriod = url.searchParams.get("period") === "week" ? "week" : "all";
  const viewer = await walletFromRequest(request);
  return json(await leaderboard({ period, viewer }));
}
