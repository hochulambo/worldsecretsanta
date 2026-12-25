import { requireWallet } from "@/lib/api-auth";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { refreshIntentFee } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { intentId?: string } | null;
  const intentId = body?.intentId?.trim() ?? "";
  if (!intentId) return error("Gift verification details are incomplete.", 400, request);
  const refreshed = await refreshIntentFee(intentId, auth.wallet);
  if ("error" in refreshed) return error(refreshed.error, refreshed.status, request);
  return json(refreshed);
}
