"use client";

import Link from "next/link";
import { formatSol } from "@/lib/format";
import { useLocale } from "./locale-provider";

export function LetterCard({
  href,
  text,
  nickname,
  countryCode,
  countryName,
  fundedLamports,
  amountLamports,
  granted,
}: {
  href: string;
  text: string;
  nickname: string | null;
  countryCode?: string | null;
  countryName: string | null;
  fundedLamports: number;
  amountLamports: number;
  granted?: boolean;
}) {
  const { t, locale, href: localeHref, country } = useLocale();
  const place = country(countryCode, countryName);
  const name = nickname || t("card.friend");
  return (
    <Link href={localeHref(href)} className={`letter block overflow-hidden ${granted ? "opened-card" : "open-letter"}`}>
      {granted ? (
        <img
          src="/art/opened-present.jpg"
          alt=""
          className="h-44 w-full object-cover object-center"
        />
      ) : (
        <div className="letter-mail" aria-hidden="true">
          <svg viewBox="0 0 72 54" className="letter-mail-icon">
            <rect x="4" y="16" width="64" height="34" rx="6" fill="#ffffff" stroke="#1e272e" strokeWidth="4" />
            <path d="M8 46 L28 28 L8 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
            <path d="M64 46 L44 28 L64 20 Z" fill="#ffe98a" stroke="#1e272e" strokeWidth="3" strokeLinejoin="round" />
            <path d="M6 18 L36 40 L66 18" fill="#fff4c2" stroke="#1e272e" strokeWidth="3.2" strokeLinejoin="round" />
            <path d="M5 17 L36 1.5 L67 17 L36 36 Z" fill="#ffe14a" stroke="#1e272e" strokeWidth="4" strokeLinejoin="round" />
            <circle cx="36" cy="24" r="9" fill="#ff2a3b" stroke="#1e272e" strokeWidth="3.4" />
            <circle cx="36" cy="24" r="3.2" fill="#ffe14a" />
          </svg>
        </div>
      )}
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <p className={`sticker-kicker ${granted ? "sticker-kicker-red" : ""}`}>
            {granted ? t("card.opened") : t("card.open")}
          </p>
          <span className="country-chip">{place || t("card.listOnly")}</span>
        </div>
        <p className="display mt-3 text-3xl leading-tight">{text}</p>
        <p className="mt-3 text-sm font-bold text-[var(--muted)]">
          {place ? t("card.fromIn", { name, country: place }) : t("card.from", { name })}
        </p>
        <p className="mt-2 text-sm font-bold text-[var(--lime-deep)]">
          {t("card.progress", {
            funded: formatSol(fundedLamports, locale),
            amount: formatSol(amountLamports, locale),
          })}
        </p>
      </div>
    </Link>
  );
}
