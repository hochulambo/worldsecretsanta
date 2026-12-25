"use client";

import { MIN_GIFT_LAMPORTS } from "@/lib/config";
import { formatSol } from "@/lib/format";
import { fundingFillPercent, fundingIsFull } from "@/lib/funding";
import { lamportsOf } from "@/lib/lamports";
import { useLocale } from "./locale-provider";

export function FundingBar({
  fundedLamports,
  amountLamports,
  minGiftSol,
  compact = false,
  showHint = true,
}: {
  fundedLamports: number | string;
  amountLamports: number | string;
  minGiftSol: number;
  compact?: boolean;
  showHint?: boolean;
}) {
  const { t, locale } = useLocale();
  const funded = lamportsOf(fundedLamports);
  const amount = lamportsOf(amountLamports);
  const remaining = amount > funded ? amount - funded : BigInt(0);
  const label = t("card.collected", {
    funded: formatSol(fundedLamports, locale),
    amount: formatSol(amountLamports, locale),
  });
  const fill = fundingFillPercent(fundedLamports, amountLamports);
  const full = fundingIsFull(fundedLamports, amountLamports);
  const minLamports = BigInt(MIN_GIFT_LAMPORTS);
  const hint =
    remaining > BigInt(0) && remaining < minLamports
      ? t("card.giveLeft", { remaining: formatSol(remaining, locale) })
      : t("card.givePart", { min: minGiftSol });

  return (
    <div className={`funding-block ${compact ? "funding-block-compact" : ""}`}>
      <p className="funding-label">{label}</p>
      <div
        className="funding-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={full ? 100 : Math.min(99, Math.round(fill))}
        aria-valuetext={label}
      >
        <div
          className="funding-bar-fill"
          data-partial={funded > BigInt(0) && !full ? "true" : "false"}
          style={{ width: `${fill}%` }}
        />
      </div>
      {showHint && remaining > BigInt(0) ? <p className="funding-hint">{hint}</p> : null}
    </div>
  );
}
