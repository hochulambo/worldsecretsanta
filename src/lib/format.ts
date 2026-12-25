import type { Locale } from "@/i18n/locales";
import { lamportsOf } from "./lamports";

export function shortWallet(wallet: string | null | undefined): string {
  if (!wallet) return "Anonymous";
  return `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;
}

function formatWhole(whole: bigint, locale: Locale | string): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 }).format(whole);
}

/** SOL amounts keep a dot in every language so 0.01 means the same transfer. */
export function formatSol(lamports: number | bigint | string, locale: Locale | string = "en"): string {
  const value = lamportsOf(lamports);
  if (value === BigInt(0)) return "0";
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const whole = abs / BigInt("1000000000");
  const frac = abs % BigInt("1000000000");
  const digits = whole >= BigInt(1) ? 3 : abs >= BigInt("100000") ? 4 : 9;
  let fracText = frac.toString().padStart(9, "0").slice(0, digits);
  const rest = frac.toString().padStart(9, "0").slice(digits);
  if (rest !== "" && Number(rest[0]) >= 5) {
    const bumped = BigInt(fracText || "0") + BigInt(1);
    const limit = BigInt(10) ** BigInt(digits);
    if (bumped >= limit) {
      const nextWhole = whole + BigInt(1);
      const text = formatWhole(nextWhole, locale);
      return negative ? `-${text}` : text;
    }
    fracText = bumped.toString().padStart(digits, "0");
  }
  fracText = fracText.replace(/0+$/, "");
  const wholeText = formatWhole(whole, locale);
  const text = fracText ? `${wholeText}.${fracText}` : wholeText;
  return negative ? `-${text}` : text;
}

export function parseSolInput(value: string): number {
  return Number(value.trim().replace(",", "."));
}
