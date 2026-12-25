import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ShareButton } from "@/components/share-button";
import { SiteShell } from "@/components/site-shell";
import { TwitterAccountMeta } from "@/components/twitter-account-meta";
import { X_ACCOUNT } from "@/lib/brand";
import { formatSol } from "@/lib/format";
import { absoluteUrl } from "@/lib/site-url";
import { getWish, latestGiftForWish, publicWish } from "@/lib/wishes";
import { localeHref } from "@/i18n/locales";
import { requestLocale } from "@/i18n/request-locale";
import { countryName, formatDate, t } from "@/i18n/translate";

export const dynamic = "force-dynamic";

function headlineFor(locale: Awaited<ReturnType<typeof requestLocale>>, giverCountry: string | null) {
  return giverCountry
    ? t(locale, "granted.headlineFrom", { country: giverCountry })
    : t(locale, "granted.headline");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const locale = await requestLocale();
  const { id } = await params;
  const row = await getWish(id);
  const gift = row ? await latestGiftForWish(row.id) : null;
  const giverCountry = countryName(locale, gift?.giver_country, null) || null;
  const headline = headlineFor(locale, giverCountry);
  return {
    title: t(locale, "granted.pageTitle", { headline }),
    description: t(locale, "granted.share", { headline }),
    openGraph: { title: headline },
    twitter: {
      card: "summary_large_image",
      title: headline,
      site: X_ACCOUNT.handle,
      creator: X_ACCOUNT.handle,
    },
  };
}

export default async function GrantedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const locale = await requestLocale();
  const { id } = await params;
  const row = await getWish(id);
  if (!row || row.kind !== "personal" || row.status !== "granted") notFound();
  const wish = publicWish(row);
  const gift = await latestGiftForWish(wish.id);
  const giverCountry = countryName(locale, gift?.giver_country, null) || null;
  const headline = headlineFor(locale, giverCountry);
  const shareText = t(locale, "granted.share", { headline });
  const shareUrl = absoluteUrl(localeHref(locale, `/granted/${wish.id}`));
  const previewUrl = absoluteUrl(`/granted/${wish.id}/preview?lang=${encodeURIComponent(locale)}`);
  const place = countryName(locale, wish.countryCode, wish.countryName);
  return (
    <SiteShell>
      <meta property="og:title" content={headline} />
      <meta property="og:url" content={shareUrl} />
      <meta property="og:image" content={previewUrl} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta name="twitter:card" content="summary_large_image" />
      <TwitterAccountMeta />
      <meta name="twitter:title" content={headline} />
      <meta name="twitter:image" content={previewUrl} />
      <article className="letter opened-card overflow-hidden md:grid md:grid-cols-[minmax(240px,38%)_1fr]">
        <img
          src="/art/opened-present.jpg"
          alt={t(locale, "granted.imageAlt")}
          className="h-56 w-full object-cover object-center md:h-full md:min-h-[460px]"
        />
        <div className="p-6 sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <p className="sticker-kicker sticker-kicker-red">{t(locale, "granted.kicker")}</p>
            <span className="country-chip">{place || t(locale, "card.listOnly")}</span>
          </div>
          <h1 className="display mt-4 text-4xl leading-tight">{headline}</h1>
          <p className="display mt-5 text-3xl">{wish.text}</p>
          <p className="mt-4 text-lg font-bold text-[var(--ink)]">
            {t(locale, "granted.gifted", { amount: formatSol(wish.fundedLamports, locale) })}
          </p>
          <p className="mt-2 text-sm font-bold text-[var(--ink)]">{t(locale, "granted.safety")}</p>
          {wish.grantedAt ? (
            <p className="mt-2 text-sm font-bold text-[var(--muted)]">
              {t(locale, "granted.when", { date: formatDate(locale, wish.grantedAt) })}
            </p>
          ) : null}
          <ShareButton text={shareText} url={shareUrl} />
          <p className="mt-4 text-sm text-[var(--muted)]">{t(locale, "granted.countryNote")}</p>
        </div>
      </article>
    </SiteShell>
  );
}
