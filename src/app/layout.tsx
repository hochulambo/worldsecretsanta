import type { Metadata } from "next";
import { Baloo_2, Fredoka, Noto_Sans_SC, Nunito, ZCOOL_KuaiLe } from "next/font/google";
import { LocaleProvider } from "@/components/locale-provider";
import { Providers } from "@/components/providers";
import { TokenBanner } from "@/components/token-banner";
import { TwitterAccountMeta } from "@/components/twitter-account-meta";
import { APP_NAME } from "@/lib/brand";
import { LOCALES, LOCALE_HTML_LANG, localeHref } from "@/i18n/locales";
import { requestLocale, requestPath } from "@/i18n/request-locale";
import { t } from "@/i18n/translate";
import { absoluteUrl } from "@/lib/site-url";
import "./globals.css";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin", "cyrillic"],
});

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
});

const baloo = Baloo_2({
  variable: "--font-baloo",
  subsets: ["latin", "devanagari"],
  weight: ["500", "700"],
  preload: false,
});

const zcool = ZCOOL_KuaiLe({
  variable: "--font-zcool",
  weight: "400",
  preload: false,
});

const notoSc = Noto_Sans_SC({
  variable: "--font-noto-sc",
  weight: ["400", "700"],
  preload: false,
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await requestLocale();
  const path = await requestPath();
  const languages: Record<string, string> = { "x-default": absoluteUrl(localeHref("en", path)) };
  for (const item of LOCALES) {
    languages[item] = absoluteUrl(localeHref(item, path));
  }
  return {
    metadataBase: new URL(absoluteUrl("/")),
    title: t(locale, "meta.title"),
    description: t(locale, "meta.description"),
    alternates: {
      canonical: absoluteUrl(localeHref(locale, path)),
      languages,
    },
    icons: {
      icon: [
        { url: "/favicon.ico" },
        { url: "/logo/favicon.svg", type: "image/svg+xml" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: "/apple-touch-icon.png",
    },
  };
}

export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await requestLocale();
  const path = await requestPath();
  const fontClass = [
    nunito.variable,
    fredoka.variable,
    locale === "hi" ? baloo.variable : "",
    locale === "zh-CN" ? `${zcool.variable} ${notoSc.variable}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <html lang={LOCALE_HTML_LANG[locale]}>
      <head>
        <meta property="og:title" content={APP_NAME} />
        <meta property="og:description" content={t(locale, "meta.description")} />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <TwitterAccountMeta />
        {LOCALES.map((item) => (
          <link
            key={item}
            rel="alternate"
            hrefLang={item}
            href={absoluteUrl(localeHref(item, path))}
          />
        ))}
        <link rel="alternate" hrefLang="x-default" href={absoluteUrl(localeHref("en", path))} />
      </head>
      <body className={`${fontClass} antialiased`} data-locale={locale}>
        <LocaleProvider locale={locale}>
          <TokenBanner />
          <Providers>{children}</Providers>
        </LocaleProvider>
      </body>
    </html>
  );
}
