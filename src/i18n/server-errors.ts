import { en, type MessageKey } from "./en";
import type { Locale } from "./locales";
import { t } from "./translate";

const EXACT = new Map<string, MessageKey>([["Enter a smaller amount.", "error.amountTooLarge"]]);
for (const [key, value] of Object.entries(en)) {
  if (key.startsWith("error.") || key.startsWith("reason.")) {
    EXACT.set(value, key as MessageKey);
  }
}

const PATTERNS: Array<{ re: RegExp; key: MessageKey; vars: (match: RegExpMatchArray) => Record<string, string> }> = [
  {
    re: /^Write a wish between (\S+) and (\S+) characters\.$/,
    key: "error.wishLength",
    vars: (match) => ({ min: match[1] ?? "", max: match[2] ?? "" }),
  },
  {
    re: /^Amount must be at least (\S+) SOL\.$/,
    key: "error.amountMin",
    vars: (match) => ({ min: match[1] ?? "" }),
  },
  {
    re: /^Amount must be at most (\S+) SOL\.$/,
    key: "error.amountMax",
    vars: (match) => ({ max: match[1] ?? "" }),
  },
  {
    re: /^Gift between (\S+) and (\S+) SOL\.$/,
    key: "error.giftRange",
    vars: (match) => ({ min: match[1] ?? "", max: match[2] ?? "" }),
  },
  {
    re: /^Donate between (\S+) and (\S+) SOL\.$/,
    key: "error.donateRange",
    vars: (match) => ({ min: match[1] ?? "", max: match[2] ?? "" }),
  },
  {
    re: /^A tip must be at least (\S+) SOL so the transfer can land\. Choose no tip or a larger tip\.$/,
    key: "error.tipMin",
    vars: (match) => ({ min: match[1] ?? "" }),
  },
  {
    re: /^A tip can be at most (\S+) SOL\.$/,
    key: "error.tipMax",
    vars: (match) => ({ max: match[1] ?? "" }),
  },
];

/** Translate a server error that was produced in English. Unknown text is left as-is. */
export function translateServerError(locale: Locale, message: string): string {
  if (locale === "en") return message;
  const exact = EXACT.get(message);
  if (exact) return t(locale, exact);
  for (const pattern of PATTERNS) {
    const match = message.match(pattern.re);
    if (match) return t(locale, pattern.key, pattern.vars(match));
  }
  return message;
}

export function knownEnglishErrors(): string[] {
  return [...EXACT.keys()];
}
