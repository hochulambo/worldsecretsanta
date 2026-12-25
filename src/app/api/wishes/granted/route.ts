import { shortWallet } from "@/lib/format";
import { json } from "@/lib/http";
import { listGrantedWishes, publicWish } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET() {
  const wishes = await listGrantedWishes();
  return json({
    wishes: wishes.map((wish) => {
      const hideGiver = !wish.giver_wallet || wish.giver_hidden || wish.giver_excluded;
      return publicWish(wish, {
        grantedBy: hideGiver ? null : wish.giver_nickname || shortWallet(wish.giver_wallet),
        giverCountry: hideGiver ? null : wish.giver_country,
      });
    }),
  });
}
