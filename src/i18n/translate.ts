import { COUNTRY_NAMES } from "./country-names";
import { dictionaries, type MessageKey } from "./messages";
import type { Locale } from "./locales";

export type TranslateVars = Record<string, string | number>;

export function t(locale: Locale, key: MessageKey, vars?: TranslateVars): string {
  const template = dictionaries[locale][key] ?? dictionaries.en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] == null ? "" : String(vars[name]),
  );
}

export function plural(
  locale: Locale,
  count: number,
  base: string,
  vars?: TranslateVars,
): string {
  const rule = new Intl.PluralRules(locale).select(count);
  const preferred = `${base}.${rule}` as MessageKey;
  const fallback = `${base}.other` as MessageKey;
  const key = preferred in dictionaries.en ? preferred : fallback;
  return t(locale, key, { count: formatCount(locale, count), ...vars });
}

export function formatCount(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** Granted-wish stats pick a plural form for each number on its own. */
export function grantedWishStats(locale: Locale, granted: number, gifts: number): string {
  const grantedText = plural(locale, granted, "rules.statsGranted");
  const giftsText = plural(locale, gifts, "rules.statsGifts");
  return `${grantedText} ${giftsText}`;
}

export function formatDate(locale: Locale, value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export function countryName(locale: Locale, code: string | null | undefined, fallback?: string | null): string {
  if (!code) return fallback ?? "";
  return COUNTRY_NAMES[locale][code.toUpperCase()] ?? fallback ?? code;
}
