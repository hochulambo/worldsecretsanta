import { requireWallet } from "@/lib/api-auth";
import { assertSameOriginWrite, error, json } from "@/lib/http";
import { prepareIntentSend } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = assertSameOriginWrite(request);
  if (blocked) return blocked;
  const auth = await requireWallet(request);
  if (auth instanceof Response) return auth;
  const body = (await request.json().catch(() => null)) as { intentId?: string } | null;
  const intentId = body?.intentId?.trim() ?? "";
  if (!intentId) return error("Gift verification details are incomplete.", 400, request);
  const prepared = await prepareIntentSend(intentId, auth.wallet);
  if ("error" in prepared) return error(prepared.error, prepared.status, request);
  return json(prepared);
}
