import Link from "next/link";
import { notFound } from "next/navigation";
import { GiftPanel } from "@/components/gift-panel";
import { ReportButton } from "@/components/report-button";
import { SiteShell } from "@/components/site-shell";
import { SiteSocialPreview } from "@/components/site-social-preview";
import { MIN_GIFT_SOL } from "@/lib/config";
import { projectFeeEnabled, projectFeePercent } from "@/lib/project-fee";
import { formatSol, shortWallet } from "@/lib/format";
import { getWish, publicWish } from "@/lib/wishes";
import { localeHref } from "@/i18n/locales";
import { requestLocale } from "@/i18n/request-locale";
import { countryName, t } from "@/i18n/translate";

export const dynamic = "force-dynamic";

export default async function WishPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const locale = await requestLocale();
  const { id } = await params;
  const row = await getWish(id);
  if (!row || row.status === "hidden" || row.kind !== "personal") notFound();
  const wish = publicWish(row);
  const place = countryName(locale, wish.countryCode, wish.countryName);
  const name = wish.nickname || t(locale, "card.friend");
  if (wish.status === "granted") {
    return (
      <SiteShell>
        <SiteSocialPreview />
        <div className="letter opened-card p-6">
          <p className="sticker-kicker sticker-kicker-red">{t(locale, "granted.kicker")}</p>
          <h1 className="display mt-3 text-3xl">{t(locale, "wish.already")}</h1>
          <Link className="btn-red mt-5" href={localeHref(locale, `/granted/${wish.id}`)}>
            {t(locale, "wish.openGranted")}
          </Link>
        </div>
      </SiteShell>
    );
  }
  return (
    <SiteShell>
      <SiteSocialPreview />
      <article className="letter overflow-hidden">
        <div className="letter-mail" aria-hidden="true">
          <svg viewBox="0 0 72 54" className="letter-mail-icon">
            <rect x="4" y="16" width="64" height="34" rx="6" fill="#ffffff" stroke="#1e272e" strokeWidth="4" />
            <path d="M8 46 L28 28 L8 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
            <path d="M64 46 L44 28 L64 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
            <path d="M6 18 L36 40 L66 18" fill="#fff4c2" stroke="#1e272e" strokeWidth="3.2" strokeLinejoin="round" />
            <path d="M5 17 L36 1.5 L67 17 L36 36 Z" fill="#ffe14a" stroke="#1e272e" strokeWidth="4" strokeLinejoin="round" />
            <circle cx="36" cy="24" r="9" fill="#ff2a3b" stroke="#1e272e" strokeWidth="3.4" />
            <circle cx="36" cy="24" r="3.2" fill="#ffe14a" />
          </svg>
        </div>
        <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <p className="sticker-kicker">{t(locale, "wish.open")}</p>
          <span className="country-chip">{place || t(locale, "card.listOnly")}</span>
        </div>
        <h1 className="display mt-4 text-4xl leading-tight">{wish.text}</h1>
        <p className="mt-3 font-bold text-[var(--muted)]">
          {place ? t(locale, "wish.fromIn", { name, country: place }) : t(locale, "wish.from", { name })}
          {" · "}
          {shortWallet(row.wallet)}
        </p>
        <p className="mt-4 text-lg font-bold text-[var(--lime-deep)]">
          {t(locale, "card.progress", {
            funded: formatSol(wish.fundedLamports, locale),
            amount: formatSol(wish.amountLamports, locale),
          })}
        </p>
        <p className="mt-3 text-sm text-[var(--ink)]">
          {projectFeeEnabled()
            ? t(locale, "wish.safetyFee", { percent: projectFeePercent() })
            : t(locale, "wish.safety")}
        </p>
        <ReportButton wishId={wish.id} />
        </div>
      </article>
      <GiftPanel
        wishId={wish.id}
        remainingLamports={wish.remainingLamports}
        minGiftSol={MIN_GIFT_SOL}
        recipientWallet={row.wallet}
      />
    </SiteShell>
  );
}
