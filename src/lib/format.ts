import type { Locale } from "@/i18n/locales";

export function shortWallet(wallet: string | null | undefined): string {
  if (!wallet) return "Anonymous";
  return `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;
}

/** SOL amounts keep a dot in every language so 0.01 means the same transfer. */
export function formatSol(lamports: number, locale: Locale | string = "en"): string {
  const value = lamports / 1_000_000_000;
  if (value === 0) return "0";
  const digits = value >= 1 ? 3 : value >= 0.0001 ? 4 : 9;
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
    useGrouping: false,
  }).format(value);
  // Keep the decimal point stable for money, even when the locale prefers a comma.
  return formatted.replace(",", ".");
}

export function parseSolInput(value: string): number {
  return Number(value.trim().replace(",", "."));
}
