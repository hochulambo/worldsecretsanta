import { cookies, headers } from "next/headers";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  PATH_HEADER,
  isLocale,
  negotiateLocale,
  type Locale,
} from "./locales";

export async function requestLocale(): Promise<Locale> {
  const headerStore = await headers();
  const fromHeader = headerStore.get(LOCALE_HEADER);
  if (isLocale(fromHeader)) return fromHeader;
  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  return negotiateLocale(headerStore.get("accept-language")) || DEFAULT_LOCALE;
}

export async function requestPath(): Promise<string> {
  const headerStore = await headers();
  return headerStore.get(PATH_HEADER) || "/";
}

export function localeFromRequest(request: Request): Locale {
  const header = request.headers.get(LOCALE_HEADER);
  if (isLocale(header)) return header;
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)wss_lang=([^;]+)/);
  const value = match ? decodeURIComponent(match[1] ?? "") : "";
  if (isLocale(value)) return value;
  return negotiateLocale(request.headers.get("accept-language"));
}
