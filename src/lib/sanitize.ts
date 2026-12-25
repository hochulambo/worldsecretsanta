import {
  NICKNAME_MAX,
  REPORT_REASON_MAX,
  WISH_TEXT_MAX,
  WISH_TEXT_MIN,
} from "./config";
import { parseSolLamports, solTextFromLamports } from "./lamports";
import { isCountryCode } from "./countries";
import { graphemeLength, sliceGraphemes } from "./text-length";

const LINK_RE =
  /\b((https?:\/\/|www\.)\S+|[a-z0-9-]+\.(com|net|org|io|xyz|app|dev|me|co|gg|ly)(\/\S*)?)\b/i;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/;
const ADDRESS_RE =
  /\b\d{1,6}\s+[A-Za-z0-9.'-]+\s+(street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl)\b/i;
const HANDLE_RE = /\b(t\.me\/|discord\.gg\/|wa\.me\/|bit\.ly\/)\S+/i;

const ILLEGAL_RE =
  /\b(child\s*porn|csam|rape\s*a\s*child|hitman\s*for\s*hire|buy\s*fentanyl|sell\s*fentanyl|explosive\s*recipe)\b/i;

/** Basic abuse and scam phrases. Matching is case-insensitive for Latin and Cyrillic. */
const ABUSE_PATTERNS: RegExp[] = [
  /\b(kill yourself|kys|go die|rape you|i will kill)\b/i,
  /\b(scam|send me your seed|seed phrase)\b/i,
  /(傻逼|操你妈|去死吧|儿童色情|这是诈骗|滚你妈)/,
  /(चूतिया|भोसड़ी|मादरचोद|बलात्कार|धोखाधड़ी|मर जा)/,
  /(сука|бляд|пидор|убей себя|мошенничество|изнасил)/i,
  /(兒童色情|去死)/,
];

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return sliceGraphemes(cleaned, max);
}

export function publicTextIssue(text: string): string | null {
  if (LINK_RE.test(text) || HANDLE_RE.test(text) || EMAIL_RE.test(text)) {
    return "Wish text cannot include links, emails, or contact handles.";
  }
  if (PHONE_RE.test(text)) {
    return "Wish text cannot include phone numbers.";
  }
  if (ADDRESS_RE.test(text)) {
    return "Wish text cannot include street addresses.";
  }
  if (ILLEGAL_RE.test(text) || ABUSE_PATTERNS.some((pattern) => pattern.test(text))) {
    return "This wish cannot be posted.";
  }
  return null;
}

export function parseWishBody(value: unknown): { text: string } | { error: string } {
  const text = cleanText(value, WISH_TEXT_MAX);
  const length = graphemeLength(text);
  if (length < WISH_TEXT_MIN || length > WISH_TEXT_MAX) {
    return { error: `Write a wish between ${WISH_TEXT_MIN} and ${WISH_TEXT_MAX} characters.` };
  }
  const issue = publicTextIssue(text);
  if (issue) return { error: issue };
  return { text };
}

export function parseNickname(value: unknown): string | null {
  const text = cleanText(value, NICKNAME_MAX);
  if (text === "") return null;
  if (graphemeLength(text) > NICKNAME_MAX) return null;
  if (!/^[\p{L}\p{M}\p{N} .'-]+$/u.test(text)) return null;
  if (publicTextIssue(text)) return null;
  return text;
}

export function parseCountry(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const code = value.trim().toUpperCase();
  return isCountryCode(code) ? code : null;
}

export function parseReportReason(value: unknown): { reason: string } | { error: string } {
  const reason = cleanText(value, REPORT_REASON_MAX);
  if (graphemeLength(reason) < 4) return { error: "Please say why you are reporting this wish." };
  return { reason };
}

export function parseSolAmount(
  value: unknown,
  minLamports: number | bigint,
  maxLamports: number | bigint,
  options?: { plainCeiling?: boolean },
): { lamports: number } | { error: string } {
  const parsed = parseSolLamports(value);
  if ("error" in parsed) return parsed;
  const min = BigInt(minLamports);
  const max = BigInt(maxLamports);
  if (parsed.lamports < min) {
    return { error: `Amount must be at least ${solTextFromLamports(min)} SOL.` };
  }
  if (parsed.lamports > max) {
    if (options?.plainCeiling) return { error: "Enter a smaller amount." };
    return { error: `Amount must be at most ${solTextFromLamports(max)} SOL.` };
  }
  if (parsed.lamports > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { error: "Enter a smaller amount." };
  }
  return { lamports: Number(parsed.lamports) };
}

export function isSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}
