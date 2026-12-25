"use client";

import { createContext, useContext, useMemo } from "react";
import { localeHref, type Locale } from "@/i18n/locales";
import { countryName, grantedWishStats, plural, t, type TranslateVars } from "@/i18n/translate";
import type { MessageKey } from "@/i18n/messages";

type LocaleContextValue = {
  locale: Locale;
  t: (key: MessageKey, vars?: TranslateVars) => string;
  plural: (count: number, base: string, vars?: TranslateVars) => string;
  grantedStats: (granted: number, gifts: number) => string;
  href: (path: string) => string;
  country: (code: string | null | undefined, fallback?: string | null) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      t: (key, vars) => t(locale, key, vars),
      plural: (count, base, vars) => plural(locale, count, base, vars),
      grantedStats: (granted, gifts) => grantedWishStats(locale, granted, gifts),
      href: (path) => localeHref(locale, path),
      country: (code, fallback) => countryName(locale, code, fallback),
    }),
    [locale],
  );
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error("LocaleProvider is missing.");
  }
  return value;
}
