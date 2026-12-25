import { en, type MessageKey } from "./en";
import { hi } from "./hi";
import type { Locale } from "./locales";
import { ru } from "./ru";
import { zhCN } from "./zh-CN";

export type { MessageKey };

export const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  en,
  "zh-CN": zhCN,
  hi,
  ru,
};

export function messageKeys(): MessageKey[] {
  return Object.keys(en) as MessageKey[];
}
