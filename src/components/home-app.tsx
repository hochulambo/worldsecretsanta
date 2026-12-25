"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { COUNTRIES } from "@/lib/countries";
import { formatSol } from "@/lib/format";
import { graphemeLength } from "@/lib/text-length";
import { WISH_TEXT_MAX, WISH_TEXT_MIN, type SolanaNetwork } from "@/lib/config";
import { previewNetworkName } from "@/lib/network-preview";
import type { MapWish } from "@/lib/map-data";
import { CharityCards } from "./charity-cards";
import { DeliveryMap } from "./delivery-map";
import { LeaderboardBoards } from "./leaderboard-boards";
import { localeRequestHeaders } from "@/i18n/locales";
import { formatCount } from "@/i18n/translate";
import { useLocale } from "./locale-provider";
import { FundingBar } from "./funding-bar";
import { ProjectFeeCounter } from "./project-fee-counter";
import { SiteShell } from "./site-shell";
import { type Me } from "./wallet-bar";
import type { LeaderboardBoard, LeaderboardPeriod } from "@/lib/leaderboard";

type Wish = {
  id: string;
  kind: "personal" | "charity";
  text: string;
  amountLamports: number | string;
  fundedLamports: number | string;
  nickname: string | null;
  countryCode: string | null;
  countryName: string | null;
  charityName: string | null;
  walletShort?: string | null;
  grantedBy?: string | null;
  giverCountry?: string | null;
};

type Stats = {
  openWishes: number;
  grantedWishes: number;
  gifts: number;
  freeWishesLeft: number;
  projectFeeLamports?: number | string;
};

type Config = {
  network: string;
  minGiftSol: number;
  freeWishQuota: number;
  freeWishesLeft: number;
  toysForTotsEnabled: boolean;
  feeEnabled?: boolean;
  feeWallet?: string | null;
};

export function HomeApp({
  network,
  minGiftSol,
  freeWishesLeft,
  toysForTotsEnabled,
  localPreview,
}: {
  network: SolanaNetwork;
  minGiftSol: number;
  freeWishesLeft: number;
  toysForTotsEnabled: boolean;
  localPreview: boolean;
}) {
  const { t, plural, grantedStats, locale, country, href } = useLocale();
  const previewNetwork = previewNetworkName(network);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [granted, setGranted] = useState<Wish[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [toysEnabled, setToysEnabled] = useState(toysForTotsEnabled);
  const [mapWishes, setMapWishes] = useState<MapWish[]>([]);
  const [unmappedOpenCount, setUnmappedOpenCount] = useState(0);
  const [me, setMe] = useState<Me>({ signedIn: false });
  const [text, setText] = useState("");
  const [amountSol, setAmountSol] = useState("0.05");
  const [nickname, setNickname] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);
  const [postedWishId, setPostedWishId] = useState<string | null>(null);
  const [openWishId, setOpenWishId] = useState<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [boardPeriod, setBoardPeriod] = useState<LeaderboardPeriod>("all");
  const [boards, setBoards] = useState<LeaderboardBoard[]>([]);
  const [weekStartsAt, setWeekStartsAt] = useState<string | null>(null);
  const [selectedWishId, setSelectedWishId] = useState<string | null>(null);
  const [showAllOpen, setShowAllOpen] = useState(false);
  const [showAllGranted, setShowAllGranted] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const mapSignature = useRef("");
  const listPreview = 5;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("wss_wish_draft");
      if (raw) {
        const draft = JSON.parse(raw) as {
          text?: string;
          amountSol?: string;
          nickname?: string;
          countryCode?: string;
        };
        if (typeof draft.text === "string") setText(draft.text);
        if (typeof draft.amountSol === "string") setAmountSol(draft.amountSol);
        if (typeof draft.nickname === "string") setNickname(draft.nickname);
        if (typeof draft.countryCode === "string") setCountryCode(draft.countryCode);
      }
    } catch {
      // A blocked session store should not stop the form.
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    try {
      sessionStorage.setItem(
        "wss_wish_draft",
        JSON.stringify({ text, amountSol, nickname, countryCode }),
      );
    } catch {
      // Ignore a full or blocked session store.
    }
  }, [draftReady, text, amountSol, nickname, countryCode]);

  const loadMap = useCallback(async () => {
    const mapRes = await fetch("/api/map").catch(() => null);
    if (!mapRes?.ok) return;
    const mapData = (await mapRes.json()) as { wishes?: MapWish[]; unmappedOpenCount?: number };
    const nextWishes = mapData.wishes ?? [];
    const signature = nextWishes
      .map((wish) => `${wish.id}:${wish.status}:${wish.fundedLamports}:${wish.countryCode}`)
      .join("|");
    if (signature !== mapSignature.current) {
      mapSignature.current = signature;
      setMapWishes(nextWishes);
    }
    setUnmappedOpenCount(mapData.unmappedOpenCount ?? 0);
  }, []);

  const load = useCallback(async () => {
    const [wishRes, grantedRes, statsRes, configRes, boardRes] = await Promise.all([
      fetch("/api/wishes").catch(() => null),
      fetch("/api/wishes/granted").catch(() => null),
      fetch("/api/stats").catch(() => null),
      fetch("/api/config").catch(() => null),
      fetch(`/api/leaderboard?period=${boardPeriod}`, { credentials: "include" }).catch(() => null),
    ]);
    if (wishRes?.ok) setWishes(((await wishRes.json()) as { wishes: Wish[] }).wishes ?? []);
    if (grantedRes?.ok) setGranted(((await grantedRes.json()) as { wishes: Wish[] }).wishes ?? []);
    if (statsRes?.ok) setStats((await statsRes.json()) as Stats);
    if (configRes?.ok) {
      const next = (await configRes.json()) as Config;
      setConfig(next);
      if (typeof next.toysForTotsEnabled === "boolean") setToysEnabled(next.toysForTotsEnabled);
    }
    if (boardRes?.ok) {
      const boardData = (await boardRes.json()) as { boards?: LeaderboardBoard[]; weekStartsAt?: string };
      setBoards(boardData.boards ?? []);
      setWeekStartsAt(boardData.weekStartsAt ?? null);
    }
  }, [boardPeriod]);

  useEffect(() => {
    void load();
    void loadMap();
    const listTimer = setInterval(() => void load(), 2500);
    // The map can carry up to 1000 wishes, so it refreshes less often than the lists.
    const mapTimer = setInterval(() => void loadMap(), 10000);
    return () => {
      clearInterval(listTimer);
      clearInterval(mapTimer);
    };
  }, [load, loadMap]);

  const selectWish = useCallback((wishId: string | null) => {
    setSelectedWishId(wishId);
  }, []);

  useEffect(() => {
    if (!selectedWishId) return;
    const openIndex = wishes.findIndex((wish) => wish.id === selectedWishId);
    const grantedIndex = granted.findIndex((wish) => wish.id === selectedWishId);
    if (openIndex >= listPreview) setShowAllOpen(true);
    if (grantedIndex >= listPreview) setShowAllGranted(true);
  }, [selectedWishId, wishes, granted]);

  useEffect(() => {
    if (!selectedWishId) return;
    const row = rowRefs.current.get(selectedWishId);
    if (!row) return;
    // Phone lists sit below the map. Scrolling them into view would hide the annotation.
    if (!window.matchMedia("(min-width: 1100px)").matches) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [selectedWishId, showAllOpen, showAllGranted]);

  const personal = wishes.filter((wish) => wish.kind === "personal");
  const freeLeft = stats?.freeWishesLeft ?? config?.freeWishesLeft ?? freeWishesLeft;
  const giftMin = config?.minGiftSol ?? minGiftSol;
  const freeOpen = freeLeft > 0;
  const inviteFirstLetter = personal.length === 0 && mapWishes.length === 0 && unmappedOpenCount === 0;
  const openOnMap = mapWishes.filter((wish) => wish.status === "open").length;
  const wishCount = graphemeLength(text);
  const openTotal = stats?.openWishes ?? personal.length;
  const grantedTotal = stats?.grantedWishes ?? granted.length;

  async function postWish(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFormOk(null);
    setPostedWishId(null);
    setOpenWishId(null);
    if (!me.signedIn) {
      window.dispatchEvent(new Event("wss-connect-wallet"));
      return;
    }
    if (wishCount < WISH_TEXT_MIN || wishCount > WISH_TEXT_MAX) {
      setFormError(t("form.tooShort", { min: WISH_TEXT_MIN, max: WISH_TEXT_MAX }));
      return;
    }
    const response = await fetch("/api/wishes", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
      body: JSON.stringify({
        text,
        amountSol: amountSol.trim().replace(",", "."),
        nickname,
        countryCode,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      wishId?: string | null;
      wish?: { id?: string };
    };
    if (!response.ok) {
      setFormError(data.error ?? t("form.failed"));
      setOpenWishId(typeof data.wishId === "string" && data.wishId ? data.wishId : null);
      return;
    }
    setText("");
    setPostedWishId(data.wish?.id ?? null);
    setFormOk(countryCode ? t("form.okMap") : t("form.okList"));
    await Promise.all([load(), loadMap()]);
  }

  const steps = [
    { image: "/art/step-read.jpg", title: t("how.readTitle"), copy: t("how.readCopy") },
    { image: "/art/step-wrap.jpg", title: t("how.wrapTitle"), copy: t("how.wrapCopy") },
    { image: "/art/step-post.jpg", title: t("how.postTitle"), copy: t("how.postCopy") },
  ];

  function rememberRow(id: string, node: HTMLElement | null) {
    if (node) rowRefs.current.set(id, node);
    else rowRefs.current.delete(id);
  }

  return (
    <SiteShell onMe={setMe}>
      {localPreview && (
        <p className="paper notice-banner px-4 py-2 text-sm font-bold text-[var(--red)]">
          {t("preview.local")}
        </p>
      )}
      {previewNetwork && (
        <p className="paper notice-banner px-4 py-2 text-sm font-bold text-[var(--ink)]">
          {t("preview.network", { network: previewNetwork })}
        </p>
      )}

      {config?.feeEnabled && config.feeWallet ? (
        <ProjectFeeCounter
          lamports={stats?.projectFeeLamports ?? 0}
          wallet={config.feeWallet}
          network={config.network ?? network}
        />
      ) : null}

      <section className="cartoon-hero">
        <div className="hero-stage">
        <div className="hero-board">
          <aside id="letters" className="wish-column wish-column-open" aria-labelledby="open-wishes-title">
            <div className="wish-column-body">
            <div className="wish-column-head">
              <h2 id="open-wishes-title" className="section-title">{t("column.openTitle")}</h2>
              <p className="wish-column-count">
                {personal.length === 0 ? t("letters.emptyKicker") : plural(personal.length, "letters.waiting")}
              </p>
            </div>
            {unmappedOpenCount > 0 ? (
              <p className="wish-column-note">{plural(unmappedOpenCount, "map.unmapped")}</p>
            ) : null}
            <div className="wish-column-scroll">
              {personal.length === 0 ? (
                <div className="wish-empty">
                  <p className="sticker-kicker">{t("letters.emptyKicker")}</p>
                  <p className="display mt-2 text-2xl">{t("column.openEmpty")}</p>
                  <p className="mt-2 text-sm font-bold text-[var(--muted)]">
                    {freeOpen ? t("letters.emptyFree") : t("letters.emptyPaid")}
                  </p>
                </div>
              ) : (
                <ul className={`wish-rows ${showAllOpen ? "wish-rows-expanded" : ""}`}>
                  {personal.map((wish) => {
                    const place = country(wish.countryCode, wish.countryName);
                    const name = wish.nickname || wish.walletShort || t("card.friend");
                    const selected = selectedWishId === wish.id;
                    return (
                      <li key={wish.id}>
                        <article
                          ref={(node) => rememberRow(wish.id, node)}
                          className={`wish-row ${selected ? "wish-row-selected" : ""}`}
                        >
                          <button
                            type="button"
                            className="wish-row-select"
                            aria-pressed={selected}
                            onClick={() => selectWish(wish.id)}
                          >
                            <span className="wish-row-text">{wish.text}</span>
                            <span className="wish-row-meta">{t("card.from", { name })}</span>
                            <FundingBar
                              fundedLamports={wish.fundedLamports}
                              amountLamports={wish.amountLamports}
                              minGiftSol={giftMin}
                              compact
                            />
                            {place ? <span className="country-chip">{place}</span> : <span className="country-chip">{t("card.listOnly")}</span>}
                          </button>
                          <a className="btn-red tap wish-row-grant" href={href(`/wish/${wish.id}#gift`)}>
                            {t("column.grant")}
                          </a>
                        </article>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!showAllOpen && personal.length > listPreview ? (
                <button type="button" className="btn-yellow tap wish-show-all" onClick={() => setShowAllOpen(true)}>
                  {t("column.showAllOpen", { count: formatCount(locale, personal.length) })}
                </button>
              ) : null}
              {openTotal > personal.length ? (
                <p className="wish-column-note">{t("column.moreOpen", { count: formatCount(locale, personal.length) })}</p>
              ) : null}
            </div>
            <CharityCards toysEnabled={toysEnabled} compact />
            </div>
          </aside>

          <div className="hero-map">
            <div className="hero-map-frame">
              <DeliveryMap wishes={mapWishes} selectedWishId={selectedWishId} onSelectWish={selectWish} />
              <aside className="free-wish-sticker" aria-live="polite">
                {freeOpen ? (
                  <>
                    <p className="sticker-kicker">{t("free.kicker")}</p>
                    <p className="display free-wish-sticker-count">
                      {t("free.left", { count: formatCount(locale, freeLeft) })}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="sticker-kicker sticker-kicker-red">{t("free.goneKicker")}</p>
                    <p className="display free-wish-sticker-count">{t("free.goneTitle")}</p>
                  </>
                )}
              </aside>
            </div>
          </div>

          <aside id="opened" className="wish-column wish-column-granted" aria-labelledby="granted-wishes-title">
            <div className="wish-column-body">
            <div className="wish-column-head">
              <h2 id="granted-wishes-title" className="section-title">{t("column.grantedTitle")}</h2>
              <p className="wish-column-count">
                {granted.length === 0 ? t("opened.empty") : plural(granted.length, "column.grantedCount")}
              </p>
            </div>
            <div className="wish-column-scroll">
              {granted.length === 0 ? (
                <div className="wish-empty wish-empty-granted">
                  <p className="sticker-kicker sticker-kicker-red">{t("opened.title")}</p>
                  <p className="display mt-2 text-2xl">{t("column.grantedEmpty")}</p>
                  <p className="mt-2 text-sm font-bold text-[var(--muted)]">{t("opened.note")}</p>
                </div>
              ) : (
                <ul className={`wish-rows ${showAllGranted ? "wish-rows-expanded" : ""}`}>
                  {granted.map((wish) => {
                    const place = country(wish.countryCode, wish.countryName);
                    const giverPlace = country(wish.giverCountry, null);
                    const giver = wish.grantedBy || t("column.santa");
                    const selected = selectedWishId === wish.id;
                    return (
                      <li key={wish.id}>
                        <article
                          ref={(node) => rememberRow(wish.id, node)}
                          className={`wish-row wish-row-granted ${selected ? "wish-row-selected" : ""}`}
                        >
                          <button
                            type="button"
                            className="wish-row-select"
                            aria-pressed={selected}
                            onClick={() => selectWish(wish.id)}
                          >
                            <span className="wish-row-text">{wish.text}</span>
                            <span className="wish-row-meta">
                              {giverPlace && giverPlace !== place
                                ? t("column.grantedByIn", { name: giver, country: giverPlace })
                                : t("column.grantedBy", { name: giver })}
                            </span>
                            <span className="wish-row-amount">
                              {t("column.amount", { amount: formatSol(wish.fundedLamports || wish.amountLamports, locale) })}
                            </span>
                            {place ? <span className="country-chip">{place}</span> : <span className="country-chip">{t("card.listOnly")}</span>}
                          </button>
                          <a className="btn-yellow tap wish-row-grant" href={href(`/granted/${wish.id}`)}>
                            {t("column.openPresent")}
                          </a>
                        </article>
                      </li>
                    );
                  })}
                </ul>
              )}
              {!showAllGranted && granted.length > listPreview ? (
                <button type="button" className="btn-yellow tap wish-show-all" onClick={() => setShowAllGranted(true)}>
                  {t("column.showAllGranted", { count: formatCount(locale, granted.length) })}
                </button>
              ) : null}
              {grantedTotal > granted.length ? (
                <p className="wish-column-note">{t("column.moreGranted", { count: formatCount(locale, granted.length) })}</p>
              ) : null}
            </div>
            </div>
          </aside>
        </div>
        <nav className="hero-list-jumps" aria-label={t("column.jumpLabel")}>
          <a href="#letters" className="btn-yellow tap">{t("column.openTitle")}</a>
          <a href="#opened" className="btn-yellow tap">{t("column.grantedTitle")}</a>
        </nav>
        <div className="hero-cast-row">
          <div className="cast cast-santa cast-puppet" role="img" aria-label={t("cast.santa")}>
            <img src="/art/cast/santa-body.png" alt="" />
            <img src="/art/cast/santa-arm.png" alt="" className="puppet-santa-arm" />
          </div>
          <div className="cast cast-elf-left cast-puppet" role="img" aria-label={t("cast.elfGrin")}>
            <img src="/art/cast/elf-grin-body.png" alt="" />
            <img src="/art/cast/elf-grin-cane.png" alt="" className="puppet-elf-grin-cane" />
            <img src="/art/cast/elf-grin-hand.png" alt="" />
          </div>
          <div className="cast cast-reindeer cast-puppet" role="img" aria-label={t("cast.reindeer")}>
            <img src="/art/cast/reindeer-body.png" alt="" />
            <img src="/art/cast/reindeer-tail.png" alt="" className="puppet-reindeer-tail" />
            <img src="/art/cast/reindeer-ear-left.png" alt="" className="puppet-reindeer-ear-l" />
            <img src="/art/cast/reindeer-ear-right.png" alt="" className="puppet-reindeer-ear-r" />
            <img src="/art/cast/reindeer-tongue.png" alt="" className="puppet-reindeer-tongue" />
          </div>
          <div className="cast cast-elf-right cast-puppet" role="img" aria-label={t("cast.elfShock")}>
            <img src="/art/cast/elf-shock-body.png" alt="" />
            <img src="/art/cast/elf-shock-present.png" alt="" className="puppet-elf-shock-present" />
          </div>
        </div>
        </div>
        {inviteFirstLetter ? (
          <div className="delivery-map-invite">
            <p>{t("map.emptyInvite")}</p>
            <a href="#letter-form" className="btn-red tap">
              {t("map.writeFirst")}
            </a>
          </div>
        ) : null}
        <p className="delivery-map-note">
          {mapWishes.length === 0 ? t("map.privacy") : plural(openOnMap, "map.openOnMap")}
          {unmappedOpenCount > 0 ? ` ${plural(unmappedOpenCount, "map.unmapped")}` : ""}
        </p>
        <div className="delivery-hero-copy">
          <p className="live-badge">{t("hero.live")}</p>
          <h1 className="display mt-2 text-4xl leading-none sm:text-6xl">{t("meta.tagline")}</h1>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <a href="#letters" className="btn-red tap">{t("hero.grant")}</a>
            <a href="#letter-form" className="btn-yellow tap">{t("hero.write")}</a>
          </div>
        </div>
      </section>

      <section className="space-y-3" id="nice-list-preview">
        <h2 className="section-title">{t("board.section")}</h2>
        <LeaderboardBoards
          boards={boards}
          period={boardPeriod}
          onPeriod={setBoardPeriod}
          compact
          weekStartsAt={weekStartsAt}
        />
      </section>

      <section id="letter-form" className="letter overflow-hidden">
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
        <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <img src="/logo/logo-icon.png" alt="" className="h-16 w-16 object-contain" />
          <div>
            <p className="sticker-kicker">{t("form.kicker")}</p>
            <h2 className="display mt-2 text-3xl">{t("form.title")}</h2>
          </div>
        </div>
        <div className="free-wish-banner mb-4">
          {freeOpen ? (
            <>
              <p className="sticker-kicker">{t("free.kicker")}</p>
              <p className="display mt-2 text-3xl">
                {t("free.left", { count: formatCount(locale, freeLeft) })}
              </p>
            </>
          ) : (
            <>
              <p className="sticker-kicker sticker-kicker-red">{t("free.goneTitle")}</p>
              <p className="mt-2 text-sm font-bold text-[var(--ink)]">{t("free.formGone")}</p>
            </>
          )}
        </div>
        <p className="mb-4 text-sm text-[var(--muted)]">
          {me.signedIn ? (freeOpen ? t("form.signedFree") : t("form.signedPaid")) : t("form.needSign")}
        </p>
        <form onSubmit={postWish} className="wish-form space-y-4">
          <p className="display text-3xl">{t("form.hello")}</p>
          <label className="block text-sm font-bold">
            {t("form.wish")}
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={4}
              placeholder={t("form.wishPlaceholder")}
              className="field-letter mt-1 text-lg leading-7"
              lang={locale}
            />
          </label>
          <p className="text-sm font-bold text-[var(--muted)]">
            {t("form.count", { count: formatCount(locale, wishCount), max: formatCount(locale, WISH_TEXT_MAX) })}
          </p>
          <label className="block text-sm font-bold">
            {t("form.amount")}
            <input
              value={amountSol}
              onChange={(event) => setAmountSol(event.target.value)}
              inputMode="decimal"
              className="field-letter mt-1"
            />
          </label>
          <p className="text-sm text-[var(--ink)]">{t("form.amountHelp")}</p>
          <label className="block text-sm font-bold">
            {t("form.nickname")}
            <input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              className="field-letter mt-1"
              lang={locale}
            />
          </label>
          <div className="country-choice">
            <label className="block text-sm font-bold" htmlFor="wish-country">
              {t("form.country")}
            </label>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("form.countryHelp")}</p>
            <select
              id="wish-country"
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
              className="field mt-2"
            >
              <option value="">{t("form.noCountry")}</option>
              {COUNTRIES.map((item) => (
                <option key={item.code} value={item.code}>
                  {country(item.code, item.name)}
                </option>
              ))}
            </select>
          </div>
          {me.signedIn ? (
            <button type="submit" className="btn-red w-full">
              {t("form.submit")}
            </button>
          ) : (
            <button
              type="button"
              className="btn-red w-full"
              onClick={() => window.dispatchEvent(new Event("wss-connect-wallet"))}
            >
              {t("form.connectToPost")}
            </button>
          )}
          {formError && (
            <p className="wish-form-note text-sm font-bold text-[var(--red)]">
              {formError}
              {openWishId ? (
                <>
                  {" "}
                  <Link className="underline" href={href(`/wish/${openWishId}`)}>
                    {t("form.openWish")}
                  </Link>
                </>
              ) : null}
            </p>
          )}
          {formOk && (
            <p className="wish-form-note text-sm font-bold text-[var(--ink)]">
              {formOk}
              {postedWishId ? (
                <>
                  {" "}
                  <Link className="underline" href={href(`/wish/${postedWishId}`)}>
                    {t("form.viewLetter")}
                  </Link>
                </>
              ) : null}
            </p>
          )}
        </form>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="section-title">{t("how.title")}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {steps.map((step, index) => (
            <div key={step.title} className="letter step-card overflow-hidden">
              <img src={step.image} alt="" className="aspect-[4/3] w-full object-cover object-center" />
              <div className="p-4">
                <p className="sticker-kicker mb-3">{index + 1}</p>
                <h3 className="display text-xl">{step.title}</h3>
                <p className="mt-2 text-sm text-[var(--muted)]">{step.copy}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="paper p-4 text-sm text-[var(--ink)]">
        {freeOpen
          ? `${t("rules.freeLeft", { count: formatCount(locale, freeLeft) })} `
          : `${t("rules.freeGone")} `}
        {t("rules.rest", { min: giftMin })}
        {stats ? ` ${grantedStats(stats.grantedWishes, stats.gifts)}` : ""}
      </div>
    </SiteShell>
  );
}
