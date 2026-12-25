import { error, json } from "@/lib/http";
import { charityDonationReady, getWish, latestGiftForWish, publicWish } from "@/lib/wishes";
import { countryByCode } from "@/lib/countries";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const wish = await getWish(id);
  if (!wish || wish.status === "hidden") return error("Wish not found.", 404, request);
  const extras: Record<string, unknown> = {};
  if (wish.kind === "charity") {
    extras.donation = await charityDonationReady(wish.id);
  }
  if (wish.status === "granted") {
    const gift = await latestGiftForWish(wish.id);
    extras.lastGiftCountry = countryByCode(gift?.giver_country)?.name ?? null;
  }
  return json({ wish: publicWish(wish, extras) });
}
