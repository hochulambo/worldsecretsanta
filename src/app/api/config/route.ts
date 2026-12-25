import { APP_NAME } from "@/lib/brand";
import { localeFromRequest } from "@/i18n/request-locale";
import { t } from "@/i18n/translate";
import {
  FREE_WISH_QUOTA,
  MAX_CHARITY_DONATION_SOL,
  MAX_WISH_SOL,
  MIN_GIFT_SOL,
  MIN_WISH_SOL,
  publicRpcFallback,
  solanaNetwork,
} from "@/lib/config";
import { json } from "@/lib/http";
import { projectFeeEnabled, projectFeePercent, projectFeeWallet } from "@/lib/project-fee";
import { MAX_TIP_SOL, MIN_TIP_SOL, projectTipWallet } from "@/lib/tips";
import { freeWishesLeft, toysForTotsOnSiteEnabled } from "@/lib/wishes";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const network = solanaNetwork();
  const locale = localeFromRequest(request);
  return json({
    name: APP_NAME,
    tagline: t(locale, "meta.tagline"),
    description: t(locale, "meta.description"),
    network,
    rpcProxy: "/api/rpc",
    publicRpcHint: publicRpcFallback(network),
    freeWishQuota: FREE_WISH_QUOTA,
    freeWishesLeft: await freeWishesLeft(),
    minGiftSol: MIN_GIFT_SOL,
    minWishSol: MIN_WISH_SOL,
    maxWishSol: MAX_WISH_SOL,
    maxCharityDonationSol: MAX_CHARITY_DONATION_SOL,
    toysForTotsEnabled: await toysForTotsOnSiteEnabled(),
    tipsEnabled: projectTipWallet() !== null && !projectFeeEnabled(),
    tipWallet: projectFeeEnabled() ? null : projectTipWallet(),
    feeEnabled: projectFeeEnabled(),
    feePercent: projectFeeEnabled() ? projectFeePercent() : 0,
    feeWallet: projectFeeEnabled() ? projectFeeWallet() : null,
    minTipSol: MIN_TIP_SOL,
    maxTipSol: MAX_TIP_SOL,
  });
}
