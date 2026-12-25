import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  LOCALE_COOKIE,
  LOCALE_HEADER,
  PATH_HEADER,
  isBot,
  localeFromCookieHeader,
  negotiateLocale,
  retiredRussianPath,
  stripLocalePrefix,
  type Locale,
} from "@/i18n/locales";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function skip(pathname: string): boolean {
  if (pathname.startsWith("/api")) return true;
  if (pathname.startsWith("/admin")) return true;
  if (pathname.startsWith("/_next")) return true;
  if (pathname.startsWith("/fonts")) return true;
  return /\.[a-zA-Z0-9]+$/.test(pathname);
}

function withLocale(request: NextRequest, locale: Locale, path: string, rewriteTo?: string) {
  const headers = new Headers(request.headers);
  headers.set(LOCALE_HEADER, locale);
  headers.set(PATH_HEADER, path);
  const response = rewriteTo
    ? NextResponse.rewrite(new URL(rewriteTo, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: COOKIE_MAX_AGE,
    sameSite: "lax",
  });
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (skip(pathname)) return NextResponse.next();

  const retired = retiredRussianPath(pathname);
  if (retired) {
    const url = request.nextUrl.clone();
    url.pathname = retired;
    const response = NextResponse.redirect(url);
    response.cookies.set(LOCALE_COOKIE, "en", { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" });
    return response;
  }

  const stripped = stripLocalePrefix(pathname);

  // /en/... is accepted, then sent to the unprefixed English URL.
  if (pathname === "/en" || pathname.startsWith("/en/")) {
    const url = request.nextUrl.clone();
    url.pathname = stripped.path;
    const response = NextResponse.redirect(url);
    response.cookies.set(LOCALE_COOKIE, "en", { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" });
    return response;
  }

  if (stripped.locale) {
    const rewritePath = `${stripped.path}${search}`;
    return withLocale(request, stripped.locale, stripped.path, rewritePath);
  }

  const bot = isBot(request.headers.get("user-agent"));
  const cookie = localeFromCookieHeader(request.headers.get("cookie"));
  // Crawlers keep the unprefixed English URL. People follow a remembered choice,
  // then the browser language on a first visit. The original link still resolves.
  const chosen: Locale = bot ? "en" : (cookie ?? negotiateLocale(request.headers.get("accept-language")));

  if (chosen !== "en") {
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? `/${chosen}` : `/${chosen}${pathname}`;
    const response = NextResponse.redirect(url);
    response.cookies.set(LOCALE_COOKIE, chosen, { path: "/", maxAge: COOKIE_MAX_AGE, sameSite: "lax" });
    return response;
  }

  return withLocale(request, "en", pathname);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
