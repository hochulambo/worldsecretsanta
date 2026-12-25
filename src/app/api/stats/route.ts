import { json } from "@/lib/http";
import { stats } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET() {
  return json(await stats());
}
