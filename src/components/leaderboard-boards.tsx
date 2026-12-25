"use client";

import { formatSol } from "@/lib/format";
import type { LeaderboardBoard, LeaderboardPeriod } from "@/lib/leaderboard";
import type { MessageKey } from "@/i18n/messages";
import { formatCount, formatDate } from "@/i18n/translate";
import { useLocale } from "./locale-provider";

const TITLES: Record<LeaderboardBoard["id"], MessageKey> = {
  generous: "board.generous",
  santas: "board.santas",
  granted: "board.granted",
  charity: "board.charity",
};

const EMPTY: Record<LeaderboardBoard["id"], MessageKey> = {
  generous: "board.generousEmpty",
  santas: "board.santasEmpty",
  granted: "board.grantedEmpty",
  charity: "board.charityEmpty",
};

export function LeaderboardBoards({
  boards,
  period,
  onPeriod,
  compact,
  weekStartsAt,
}: {
  boards: LeaderboardBoard[];
  period: LeaderboardPeriod;
  onPeriod: (period: LeaderboardPeriod) => void;
  compact?: boolean;
  rule?: string;
  weekStartsAt?: string | null;
}) {
  const { t, plural, locale, href } = useLocale();
  const shown = compact ? boards.filter((board) => board.id !== "charity").slice(0, 3) : boards;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={period === "all" ? "btn-red tap" : "btn-yellow tap"}
          onClick={() => onPeriod("all")}
        >
          {t("board.allTime")}
        </button>
        <button
          type="button"
          className={period === "week" ? "btn-red tap" : "btn-yellow tap"}
          onClick={() => onPeriod("week")}
        >
          {t("board.thisWeek")}
        </button>
      </div>
      <p className="text-sm font-bold text-[var(--muted)]">
        {t("board.weekNote")}
        {weekStartsAt ? ` ${t("board.weekStarts", { date: formatDate(locale, weekStartsAt) })}` : ""}
      </p>
      <div className={compact ? "grid gap-3" : "grid gap-3 lg:grid-cols-2"}>
        {shown.map((board) => (
          <section key={board.id} className="paper p-4">
            <h3 className="display text-2xl">{t(TITLES[board.id])}</h3>
            {board.rows.length === 0 ? (
              <p className="mt-3 text-sm font-bold text-[var(--muted)]">{t(EMPTY[board.id])}</p>
            ) : (
              <ol className="nice-rows mt-3">
                {(compact ? board.rows.slice(0, 3) : board.rows).map((row) => (
                  <li key={`${board.id}-${row.wallet}`} className={row.you ? "nice-row nice-row-you" : "nice-row"}>
                    <span className="nice-rank">{formatCount(locale, row.rank)}</span>
                    <span className="nice-name">
                      {row.label}
                      {row.you ? ` · ${t("board.you")}` : ""}
                    </span>
                    <span className="nice-amount">
                      {board.id === "granted"
                        ? plural(row.count ?? 0, "board.wishes")
                        : `${formatSol(row.amountLamports, locale)} SOL`}
                    </span>
                    {row.explorerUrl && (
                      <a className="nice-tx underline" href={row.explorerUrl} target="_blank" rel="noreferrer">
                        {t("board.transaction")}
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {board.you && !board.rows.some((row) => row.you) && (
              <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                {t("board.yourRank", { rank: formatCount(locale, board.you.rank) })}
                {board.id === "granted"
                  ? ` · ${plural(board.you.count ?? 0, "board.wishes")}`
                  : ` · ${formatSol(board.you.amountLamports, locale)} SOL`}
              </p>
            )}
            {board.you && board.rows.some((row) => row.you) && (
              <p className="mt-3 text-sm font-bold text-[var(--ink)]">
                {t("board.yourRank", { rank: formatCount(locale, board.you.rank) })}
              </p>
            )}
          </section>
        ))}
      </div>
      {!compact && <p className="text-sm font-bold text-[var(--ink)]">{t("board.rule")}</p>}
      {compact && (
        <a href={href("/leaderboard")} className="btn-yellow tap">
          {t("board.open")}
        </a>
      )}
    </div>
  );
}
