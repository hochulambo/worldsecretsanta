"use client";

import { useCallback, useEffect, useState } from "react";
import { LeaderboardBoards } from "@/components/leaderboard-boards";
import { SiteShell } from "@/components/site-shell";
import { localeRequestHeaders } from "@/i18n/locales";
import { useLocale } from "@/components/locale-provider";
import type { LeaderboardBoard, LeaderboardPeriod } from "@/lib/leaderboard";
import type { Me } from "@/components/wallet-bar";

type Payload = {
  period: LeaderboardPeriod;
  rule: string;
  boards: LeaderboardBoard[];
  weekStartsAt?: string;
};

export default function LeaderboardPage() {
  const { t, locale } = useLocale();
  const [period, setPeriod] = useState<LeaderboardPeriod>("all");
  const [data, setData] = useState<Payload | null>(null);
  const [me, setMe] = useState<Me>({ signedIn: false });
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (next: LeaderboardPeriod) => {
    const response = await fetch(`/api/leaderboard?period=${next}`, { credentials: "include" });
    setData((await response.json()) as Payload);
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

  useEffect(() => {
    setHidden(Boolean(me.hiddenFromLeaderboard));
  }, [me.hiddenFromLeaderboard]);

  return (
    <SiteShell onMe={setMe}>
      <section className="letter p-5 sm:p-6">
        <p className="sticker-kicker sticker-kicker-red">{t("board.pageKicker")}</p>
        <h1 className="display mt-3 text-4xl">{t("board.pageTitle")}</h1>
        <p className="mt-3 text-sm font-bold text-[var(--ink)]">{t("board.pageIntro")}</p>
      </section>
      {me.signedIn && (
        <label className="paper flex items-center gap-3 p-4 text-sm font-bold">
          <input
            type="checkbox"
            checked={hidden}
            onChange={async (event) => {
              const next = event.target.checked;
              setHidden(next);
              const response = await fetch("/api/leaderboard/privacy", {
                method: "POST",
                credentials: "include",
                headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
                body: JSON.stringify({ hidden: next }),
              });
              const body = (await response.json()) as { error?: string };
              setMessage(response.ok ? (next ? t("board.hidden") : t("board.visible")) : (body.error ?? t("board.saveFailed")));
              await load(period);
            }}
          />
          {t("board.hide")}
        </label>
      )}
      {message && <p className="text-sm font-bold text-[var(--ink)]">{message}</p>}
      {data ? (
        <LeaderboardBoards
          boards={data.boards}
          period={period}
          onPeriod={setPeriod}
          weekStartsAt={data.weekStartsAt}
        />
      ) : (
        <p className="paper p-4 font-bold">{t("board.loading")}</p>
      )}
    </SiteShell>
  );
}
