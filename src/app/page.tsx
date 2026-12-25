import { HomeApp } from "@/components/home-app";
import { SiteSocialPreview } from "@/components/site-social-preview";
import { MIN_GIFT_SOL, solanaNetwork } from "@/lib/config";
import { localPreviewEnabled } from "@/lib/site-url";
import { freeWishesLeft, toysForTotsOnSiteEnabled } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [freeLeft, toysEnabled] = await Promise.all([freeWishesLeft(), toysForTotsOnSiteEnabled()]);
  return (
    <>
      <SiteSocialPreview />
      <HomeApp
        network={solanaNetwork()}
        minGiftSol={MIN_GIFT_SOL}
        freeWishesLeft={freeLeft}
        toysForTotsEnabled={toysEnabled}
        localPreview={localPreviewEnabled()}
      />
    </>
  );
}
