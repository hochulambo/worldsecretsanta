import { notFound } from "next/navigation";
import { GiftPanel } from "@/components/gift-panel";
import { ReportButton } from "@/components/report-button";
import { SiteShell } from "@/components/site-shell";
import { SiteSocialPreview } from "@/components/site-social-preview";
import {
  MIN_GIFT_SOL,
  TOYS_FOR_TOTS_SOL_ADDRESS,
  TOYS_FOR_TOTS_SOURCE_URL,
  TOYS_FOR_TOTS_WISH_ID,
} from "@/lib/config";
import { formatSol } from "@/lib/format";
import { projectFeeEnabled } from "@/lib/project-fee";
import { charityDonationReady, getWish, publicWish } from "@/lib/wishes";
import { requestLocale } from "@/i18n/request-locale";
import { translateServerError } from "@/i18n/server-errors";
import { t } from "@/i18n/translate";
import type { MessageKey } from "@/i18n/messages";

export const dynamic = "force-dynamic";

const BLURB: Record<string, MessageKey> = {
  "charity-toys-for-tots": "charity.toys.blurb",
  "charity-save-the-children": "charity.save.blurb",
  "charity-make-a-wish": "charity.wish.blurb",
  "charity-wfp-usa": "charity.wfp.blurb",
  "charity-international-medical-corps": "charity.imc.blurb",
};

export default async function CharityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const locale = await requestLocale();
  const { id } = await params;
  const row = await getWish(id);
  if (!row || row.status === "hidden" || row.kind !== "charity") notFound();
  const wish = publicWish(row);
  const donation = await charityDonationReady(wish.id);
  const blurbKey = BLURB[wish.id];
  const reason = translateServerError(locale, donation.reason);
  return (
    <SiteShell>
      <SiteSocialPreview />
      <article className="paper p-5 sm:p-6">
        <p className="sticker-kicker sticker-kicker-lime">{t(locale, "charity.listingKicker")}</p>
        <h1 className="display mt-3 text-3xl">{wish.charityName}</h1>
        <p className="mt-3 text-[var(--muted)]">{blurbKey ? t(locale, blurbKey) : wish.text}</p>
        <p className="mt-4 font-bold text-[var(--lime-deep)]">
          {t(locale, "charity.verified", { amount: formatSol(wish.fundedLamports, locale) })}
          {wish.charityGoalLamports
            ? ` · ${t(locale, "charity.goal", { amount: formatSol(wish.charityGoalLamports, locale) })}`
            : ""}
        </p>
        <div className="mt-4 flex flex-col gap-1 text-sm">
          {wish.charityWebsite && (
            <a className="tap font-bold text-[var(--red)] underline" href={wish.charityWebsite} target="_blank" rel="noreferrer">
              {t(locale, "charity.website")}
            </a>
          )}
          {wish.charityDonationUrl && (
            <a className="tap font-bold text-[var(--red)] underline" href={wish.charityDonationUrl} target="_blank" rel="noreferrer">
              {t(locale, "charity.donationPage")}
            </a>
          )}
        </div>
        <p className="mt-4 text-sm text-[var(--ink)]">
          {t(locale, "charity.independent", { charity: wish.charityName ?? "" })}
        </p>
        {wish.id === TOYS_FOR_TOTS_WISH_ID ? (
          <div className="mt-3 space-y-2 text-sm text-[var(--ink)]">
            <p className="font-bold">{donation.ready ? t(locale, "charity.onSite") : t(locale, "charity.paused")}</p>
            <p>
              {t(locale, "charity.toysSourceBefore")}{" "}
              <a className="font-bold text-[var(--red)] underline" href={TOYS_FOR_TOTS_SOURCE_URL} target="_blank" rel="noreferrer">
                {t(locale, "charity.toysSourceLink")}
              </a>
              {t(locale, "charity.toysSourceAfter")}
            </p>
            {donation.ready ? (
              <p className="break-all font-bold">
                {t(locale, "charity.toysAddress", { address: TOYS_FOR_TOTS_SOL_ADDRESS })}
              </p>
            ) : (
              <p className="font-bold">{reason}</p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-sm font-bold text-[var(--ink)]">{t(locale, "charity.offSite")}</p>
        )}
        {projectFeeEnabled() ? (
          <p className="mt-3 text-sm font-bold text-[var(--ink)]">{t(locale, "gift.charityNoFee")}</p>
        ) : null}
        {donation.ready && (
          <p className="mt-3 text-sm text-[var(--lime-deep)]">
            {t(locale, "charity.currency", {
              currency: t(locale, "currency.sol"),
              disclaimer: t(locale, "disclaimer.sol"),
            })}
          </p>
        )}
        <ReportButton wishId={wish.id} listing />
      </article>
      <GiftPanel
        wishId={wish.id}
        remainingLamports={0}
        minGiftSol={MIN_GIFT_SOL}
        charity
        donationReady={donation.ready}
        officialUrl={wish.charityDonationUrl}
        donationReason={reason}
      />
    </SiteShell>
  );
}
