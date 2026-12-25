export const LOCALES = ["en", "zh-CN", "hi"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_COOKIE = "wss_lang";

export const LOCALE_HEADER = "x-wss-locale";

export const PATH_HEADER = "x-wss-path";

/** Native names shown in the switcher. No flags. */
export const LOCALE_NATIVE_NAME: Record<Locale, string> = {
  en: "English",
  "zh-CN": "中文",
  hi: "हिन्दी",
};

export const LOCALE_HTML_LANG: Record<Locale, string> = {
  en: "en",
  "zh-CN": "zh-CN",
  hi: "hi",
};

export function isLocale(value: string | null | undefined): value is Locale {
  return LOCALES.includes(value as Locale);
}

/** URL prefix. English stays unprefixed so existing links keep working. */
export function localePrefix(locale: Locale): string {
  return locale === "en" ? "" : `/${locale}`;
}

export function localeHref(locale: Locale, path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (locale === "en") return normalized;
  if (normalized === "/") return `/${locale}`;
  return `/${locale}${normalized}`;
}

export function stripLocalePrefix(pathname: string): { locale: Locale | null; path: string } {
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    if (pathname === `/${locale}`) return { locale, path: "/" };
    if (pathname.startsWith(`/${locale}/`)) {
      return { locale, path: pathname.slice(locale.length + 1) || "/" };
    }
  }
  if (pathname === "/en" || pathname.startsWith("/en/")) {
    return { locale: "en", path: pathname === "/en" ? "/" : pathname.slice(3) || "/" };
  }
  return { locale: null, path: pathname || "/" };
}

/**
 * Pick a locale from an Accept-Language header.
 * zh, zh-CN, zh-Hans map to Simplified Chinese. Other Chinese tags fall through.
 * Unknown languages fall back to English.
 */
export function negotiateLocale(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const parts = header.split(",").map((part) => {
    const [tagRaw, ...params] = part.trim().split(";");
    const tag = (tagRaw ?? "").trim();
    const qParam = params.find((item) => item.trim().startsWith("q="));
    const q = qParam ? Number(qParam.trim().slice(2)) : 1;
    return { tag, q: Number.isFinite(q) ? q : 0 };
  });
  parts.sort((a, b) => b.q - a.q);
  for (const part of parts) {
    if (part.q <= 0 || !part.tag) continue;
    const tag = part.tag.toLowerCase();
    if (tag === "zh-cn" || tag === "zh-hans" || tag === "zh" || tag.startsWith("zh-hans") || tag.startsWith("zh-cn")) {
      return "zh-CN";
    }
    if (tag === "hi" || tag.startsWith("hi-")) return "hi";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return DEFAULT_LOCALE;
}

/** Header a page sends so an API reply can follow that page when Referer is missing. */
export function localeRequestHeaders(locale: Locale): Record<string, string> {
  return { [LOCALE_HEADER]: locale };
}

export function localeFromCookieHeader(cookieHeader: string | null | undefined): Locale | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(/(?:^|;\s*)wss_lang=([^;]+)/);
  if (!match) return null;
  const value = decodeURIComponent(match[1] ?? "");
  // A remembered Russian choice now opens the English site.
  if (value === "ru") return "en";
  return isLocale(value) ? value : null;
}

/** Old Russian URLs keep the same page, now in English. */
export function retiredRussianPath(pathname: string): string | null {
  if (pathname === "/ru") return "/";
  if (pathname.startsWith("/ru/")) return pathname.slice(3) || "/";
  return null;
}

export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegrambot/i.test(
    userAgent,
  );
}
