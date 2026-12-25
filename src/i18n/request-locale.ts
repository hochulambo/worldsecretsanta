import { cookies, headers } from "next/headers";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  PATH_HEADER,
  isLocale,
  negotiateLocale,
  localeFromCookieHeader,
  stripLocalePrefix,
  type Locale,
} from "./locales";

export async function requestLocale(): Promise<Locale> {
  const headerStore = await headers();
  const fromHeader = headerStore.get(LOCALE_HEADER);
  if (isLocale(fromHeader)) return fromHeader;
  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  if (fromCookie === "ru") return "en";
  if (isLocale(fromCookie)) return fromCookie;
  return negotiateLocale(headerStore.get("accept-language")) || DEFAULT_LOCALE;
}

export async function requestPath(): Promise<string> {
  const headerStore = await headers();
  return headerStore.get(PATH_HEADER) || "/";
}

/**
 * Language for an API response. A same-site Referer decides it: an unprefixed
 * page is English, and a prefixed page keeps that prefix. Accept-Language is
 * ignored. The locale cookie is used only when the request has no Referer.
 * A retired /ru page is English.
 */
export function localeFromRequest(request: Request): Locale {
  const referer = request.headers.get("referer");
  if (referer) {
    const fromPage = localeFromReferer(request);
    if (fromPage) return fromPage;
    const header = request.headers.get(LOCALE_HEADER);
    if (isLocale(header)) return header;
    return DEFAULT_LOCALE;
  }
  const header = request.headers.get(LOCALE_HEADER);
  if (isLocale(header)) return header;
  const fromCookie = localeFromCookieHeader(request.headers.get("cookie"));
  if (fromCookie) return fromCookie;
  return DEFAULT_LOCALE;
}

function localeFromReferer(request: Request): Locale | null {
  const referer = request.headers.get("referer");
  if (!referer) return null;
  try {
    const page = new URL(referer);
    const self = new URL(request.url);
    const host = request.headers.get("host");
    const sameOrigin = page.origin === self.origin || (host !== null && page.host === host);
    if (!sameOrigin) return null;
    if (page.pathname === "/ru" || page.pathname.startsWith("/ru/")) return DEFAULT_LOCALE;
    const stripped = stripLocalePrefix(page.pathname);
    return stripped.locale ?? DEFAULT_LOCALE;
  } catch {
    return null;
  }
}
