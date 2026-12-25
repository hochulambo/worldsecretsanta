"use client";

import { CHARITY_CARDS } from "@/lib/charities";
import type { MessageKey } from "@/i18n/messages";
import { useLocale } from "./locale-provider";

const BLURB: Record<string, MessageKey> = {
  "charity-toys-for-tots": "charity.toys.blurb",
  "charity-save-the-children": "charity.save.blurb",
  "charity-make-a-wish": "charity.wish.blurb",
  "charity-wfp-usa": "charity.wfp.blurb",
  "charity-international-medical-corps": "charity.imc.blurb",
};

export function CharityCards({
  toysEnabled,
  compact = false,
}: {
  toysEnabled: boolean;
  compact?: boolean;
}) {
  const { t, href } = useLocale();
  return (
    <section className={compact ? "charity-column" : "space-y-3"} id="charities">
      <h2 className="section-title">{t("charity.section")}</h2>
      <p className="text-sm font-bold text-[var(--ink)]">{t("charity.intro")}</p>
      <div className={compact ? "charity-column-list" : "grid gap-3 md:grid-cols-2"}>
        {CHARITY_CARDS.map((charity) => {
          const onSite = charity.onSite && toysEnabled;
          const blurb = BLURB[charity.id];
          const purpose = blurb ? t(blurb) : charity.blurb;
          if (compact) {
            const place = charity.onSite
              ? onSite
                ? t("charity.onSiteShort")
                : t("charity.pausedShort")
              : t("charity.offSiteShort");
            return (
              <article key={charity.id} className="paper charity-card charity-card-compact">
                <h3 className="display">{charity.name}</h3>
                <p className="charity-purpose">{purpose}</p>
                <p className="charity-place">{place}</p>
                <a href={href(`/charity/${charity.id}`)} className="btn-yellow tap">
                  {onSite ? t("charity.donateHere") : t("charity.readListing")}
                </a>
              </article>
            );
          }
          return (
            <article key={charity.id} className="paper charity-card p-5">
              <p className="sticker-kicker sticker-kicker-lime">{t("charity.kicker")}</p>
              <h3 className="display mt-3 text-2xl">{charity.name}</h3>
              <p className="mt-2 text-sm text-[var(--muted)]">{purpose}</p>
              {charity.onSite ? (
                <div className="mt-3 space-y-2 text-sm font-bold text-[var(--ink)]">
                  <p>{onSite ? t("charity.onSite") : t("charity.paused")}</p>
                  {charity.sourceUrl && (
                    <p>
                      {t("charity.sourceBefore")}{" "}
                      <a className="underline" href={charity.sourceUrl} target="_blank" rel="noreferrer">
                        {t("charity.sourceLink")}
                      </a>
                      {t("charity.sourceAfter")}
                    </p>
                  )}
                  <p>
                    {t("charity.cryptoBefore") ? `${t("charity.cryptoBefore")} ` : ""}
                    <a className="underline" href={charity.donationUrl} target="_blank" rel="noreferrer">
                      {t("charity.cryptoLink")}
                    </a>{" "}
                    {t("charity.cryptoAfter")}
                  </p>
                  {onSite && charity.address && (
                    <p className="break-all text-xs">{t("charity.address", { address: charity.address })}</p>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-sm font-bold text-[var(--ink)]">{t("charity.offSite")}</p>
              )}
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <a href={href(`/charity/${charity.id}`)} className="btn-yellow tap">
                  {onSite ? t("charity.donateHere") : t("charity.readListing")}
                </a>
                <a href={charity.donationUrl} className="btn-red tap" target="_blank" rel="noreferrer">
                  {t("charity.officialCrypto")}
                </a>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
