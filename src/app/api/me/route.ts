import { walletFromRequest } from "@/lib/auth";
import { json } from "@/lib/http";
import { walletSnapshot } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const wallet = await walletFromRequest(request);
  if (!wallet) return json({ signedIn: false });
  return json({ signedIn: true, ...(await walletSnapshot(wallet)) });
}
