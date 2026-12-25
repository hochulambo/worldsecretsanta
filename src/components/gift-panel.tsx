"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  PublicKey,
  Transaction,
  TransactionInstruction,
  SystemProgram,
} from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MEMO_PROGRAM_ID, MIN_GIFT_LAMPORTS } from "@/lib/config";
import { httpRpc } from "@/lib/confirm-payment";
import { COUNTRIES } from "@/lib/countries";
import { formatSol, parseSolInput } from "@/lib/format";
import { localeRequestHeaders } from "@/i18n/locales";
import { lamportsOf, parseSolLamports, solTextFromLamports } from "@/lib/lamports";
import {
  settlePendingPayment,
  verifyFailureIsRetryable,
  type RecoverResult,
  type VerifyResult,
} from "@/lib/gift-settle";
import {
  clearPendingPayment,
  readPendingPayment,
  readPendingPaymentForWish,
  writePendingPayment,
  type PendingPayment,
} from "@/lib/pending-payment";
import { MIN_TIP_SOL, percentTipLamports, percentTipOffered } from "@/lib/tips";
import { walletRejectionAllowsRetry } from "@/lib/wallet-reject";
import { useLocale } from "./locale-provider";

const CONFETTI = ["#ff2a3b", "#ffe14a", "#2ed573", "#5ce1e6", "#ffffff"];

type Review = {
  intentId: string;
  recipient: string;
  lamports: number;
  memo: string;
  tipLamports: number;
  tipRecipient: string | null;
  feeLamports: number;
  feeRecipient: string | null;
  feePercent: number;
};

function rpcEndpoint(): string {
  if (typeof window === "undefined") return "/api/rpc";
  return `${window.location.origin}/api/rpc`;
}

export function GiftPanel({
  wishId,
  remainingLamports,
  minGiftSol,
  charity,
  donationReady,
  officialUrl,
  donationReason,
  recipientWallet,
  onRecorded,
}: {
  wishId: string;
  remainingLamports: number | string;
  minGiftSol: number;
  charity?: boolean;
  donationReady?: boolean;
  officialUrl?: string | null;
  donationReason?: string | null;
  recipientWallet?: string | null;
  onRecorded?: () => void;
}) {
  const { t, locale, country } = useLocale();
  const { publicKey, sendTransaction, connected } = useWallet();
  const { connection } = useConnection();
  const restSol = charity ? String(minGiftSol) : solTextFromLamports(remainingLamports);
  const [amountSol, setAmountSol] = useState(charity ? String(minGiftSol) : restSol);
  const [countryCode, setCountryCode] = useState("");
  const [tipChoice, setTipChoice] = useState<"none" | "5" | "10" | "custom">("none");
  const [customTipSol, setCustomTipSol] = useState("");
  const [tipWallet, setTipWallet] = useState<string | null>(null);
  const [feeEnabled, setFeeEnabled] = useState(false);
  const [feePercent, setFeePercent] = useState(0);
  const [minTipSol, setMinTipSol] = useState(0.001);
  const [maxTipSol, setMaxTipSol] = useState(1);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const [retryAllowed, setRetryAllowed] = useState(false);

  const maxSol = useMemo(
    () => (charity ? "10" : formatSol(remainingLamports, locale)),
    [charity, remainingLamports, locale],
  );
  const remainingBelowMin =
    !charity &&
    lamportsOf(remainingLamports) > BigInt(0) &&
    lamportsOf(remainingLamports) < BigInt(MIN_GIFT_LAMPORTS);

  const previousRest = useRef(restSol);
  useEffect(() => {
    if (charity) return;
    setAmountSol((current) => (current === previousRest.current ? restSol : current));
    previousRest.current = restSol;
  }, [charity, restSol]);

  useEffect(() => {
    void fetch("/api/config")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: {
        tipsEnabled?: boolean;
        tipWallet?: string | null;
        minTipSol?: number;
        maxTipSol?: number;
        feeEnabled?: boolean;
        feePercent?: number;
      } | null) => {
        if (!data) {
          setTipWallet(null);
          setFeeEnabled(false);
          return;
        }
        const feeOn = Boolean(data.feeEnabled);
        setFeeEnabled(feeOn);
        setFeePercent(feeOn && data.feePercent ? data.feePercent : 0);
        setTipWallet(!feeOn && data.tipsEnabled && data.tipWallet ? data.tipWallet : null);
        if (data.minTipSol) setMinTipSol(data.minTipSol);
        if (data.maxTipSol) setMaxTipSol(data.maxTipSol);
      })
      .catch(() => {
        setTipWallet(null);
        setFeeEnabled(false);
      });
  }, []);

  const giverWallet = publicKey?.toBase58() ?? null;
  const tipsVisible =
    !charity &&
    !feeEnabled &&
    Boolean(tipWallet) &&
    tipWallet !== recipientWallet &&
    (!giverWallet || tipWallet !== giverWallet);
  const parsedGift = parseSolLamports(amountSol);
  const giftLamports =
    "lamports" in parsedGift && parsedGift.lamports <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(parsedGift.lamports)
      : 0;
  const fiveOffered = percentTipOffered(giftLamports, 5);
  const tenOffered = percentTipOffered(giftLamports, 10);
  const fiveLamports = percentTipLamports(giftLamports, 5);
  const tenLamports = percentTipLamports(giftLamports, 10);
  const previewTipLamports =
    tipChoice === "5" || tipChoice === "10"
      ? percentTipLamports(giftLamports, tipChoice === "5" ? 5 : 10)
      : tipChoice === "custom"
        ? Math.round(parseSolInput(customTipSol) * 1_000_000_000)
        : 0;

  useEffect(() => {
    if (tipChoice === "5" && !fiveOffered) setTipChoice("none");
    if (tipChoice === "10" && !tenOffered) setTipChoice("none");
  }, [tipChoice, fiveOffered, tenOffered]);

  const markRecorded = useCallback(
    (creditUnlocked: boolean, intentId: string) => {
      clearPendingPayment(intentId);
      setPending(null);
      setRetryAllowed(false);
      setCelebrate(true);
      setError(null);
      setStatus(creditUnlocked ? t("gift.verifiedUnlock") : t("gift.verified"));
      setReview(null);
      onRecorded?.();
    },
    [onRecorded, t],
  );

  const verifyGift = useCallback(async (intentId: string, signature: string): Promise<VerifyResult> => {
    try {
      const verifyRes = await fetch("/api/gifts/verify", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
        body: JSON.stringify({ intentId, signature }),
      });
      const verify = (await verifyRes.json().catch(() => null)) as {
        error?: string;
        retryable?: boolean;
        creditUnlocked?: boolean;
      } | null;
      if (verifyRes.ok) return { ok: true, creditUnlocked: Boolean(verify?.creditUnlocked) };
      const message = verify?.error ?? "";
      return {
        ok: false,
        retryable:
          typeof verify?.retryable === "boolean"
            ? verify.retryable
            : verifyFailureIsRetryable(message, verifyRes.status),
        message,
      };
    } catch {
      return { ok: false, retryable: true, message: "" };
    }
  }, [locale]);

  const recoverGift = useCallback(async (current: PendingPayment): Promise<RecoverResult> => {
    try {
      const response = await fetch("/api/gifts/recover", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
        body: JSON.stringify({
          intentId: current.intentId,
          signature: current.signature,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        status?: RecoverResult["status"];
        reason?: "failed" | "expired";
        creditUnlocked?: boolean;
        signature?: string | null;
      } | null;
      if (!response.ok) {
        return { status: "error", message: data?.error ?? "" };
      }
      if (data?.status === "recorded") {
        return {
          status: "recorded",
          creditUnlocked: Boolean(data.creditUnlocked),
          signature: data.signature ?? current.signature,
        };
      }
      if (data?.status === "retryAllowed" && (data.reason === "failed" || data.reason === "expired")) {
        return { status: "retryAllowed", reason: data.reason };
      }
      return { status: "stillChecking", signature: data?.signature ?? current.signature };
    } catch {
      return { status: "stillChecking", signature: current.signature };
    }
  }, [locale]);

  const settle = useCallback(
    async (current: PendingPayment) => {
      setBusy(true);
      setError(null);
      setRetryAllowed(false);
      setStatus(t("gift.stillChecking"));
      setPending(current);
      writePendingPayment(current);
      try {
        const outcome = await settlePendingPayment(current, {
          rpc: httpRpc(rpcEndpoint()),
          verify: verifyGift,
          recover: recoverGift,
        });
        if (outcome.kind === "recorded") {
          markRecorded(outcome.creditUnlocked, current.intentId);
          return;
        }
        if (outcome.kind === "retryAllowed") {
          clearPendingPayment(current.intentId);
          setPending(null);
          setRetryAllowed(true);
          setStatus(null);
          setError(outcome.reason === "failed" ? t("gift.chainFailed") : t("gift.retryReady"));
          return;
        }
        if (outcome.kind === "error") {
          setStatus(t("gift.stillChecking"));
          setError(outcome.message || t("gift.verifyFailed"));
        } else {
          setStatus(t("gift.stillChecking"));
          setError(null);
        }
        // A missing signature can land a moment later. Keep looking until the server gives a final answer.
        const latest = readPendingPayment(current.intentId);
        if (latest) {
          const delay = Date.now() - latest.startedAt < 90_000 ? 2500 : 10_000;
          window.setTimeout(() => {
            const again = readPendingPayment(current.intentId);
            if (again) void settle(again);
          }, delay);
        }
      } finally {
        setBusy(false);
      }
    },
    [markRecorded, recoverGift, t, verifyGift],
  );

  useEffect(() => {
    const stored = readPendingPaymentForWish(wishId);
    if (!stored) return;
    setReview({
      intentId: stored.intentId,
      recipient: stored.recipient,
      lamports: stored.lamports,
      memo: stored.memo,
      tipLamports: stored.tipLamports,
      tipRecipient: stored.tipRecipient,
      feeLamports: stored.feeLamports,
      feeRecipient: stored.feeRecipient,
      feePercent: stored.feePercent,
    });
    setPending(stored);
    void settle(stored);
    // Resume once on mount. settle is stable enough for the first check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wishId]);

  async function prepare() {
    if (pending && !retryAllowed) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (!publicKey) throw new Error(t("gift.connectFirst"));
      const intentRes = await fetch("/api/gifts/intent", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
        body: JSON.stringify({
          wishId,
          amountSol: amountSol.trim().replace(",", "."),
          countryCode,
          tipChoice:
            tipsVisible &&
            ((tipChoice === "5" && fiveOffered) || (tipChoice === "10" && tenOffered) || tipChoice === "custom")
              ? tipChoice
              : "none",
          customTipSol: tipChoice === "custom" ? parseSolInput(customTipSol) : undefined,
        }),
      });
      const intent = (await intentRes.json()) as {
        error?: string;
        intentId?: string;
        recipient?: string;
        lamports?: number;
        memo?: string;
        tipLamports?: number;
        tipRecipient?: string | null;
        feeLamports?: number;
        feeRecipient?: string | null;
        feePercent?: number;
      };
      if (!intentRes.ok || !intent.intentId || !intent.recipient || !intent.lamports || !intent.memo) {
        throw new Error(intent.error ?? t("gift.prepareFailed"));
      }
      setRetryAllowed(false);
      setReview({
        intentId: intent.intentId,
        recipient: intent.recipient,
        lamports: intent.lamports,
        memo: intent.memo,
        tipLamports: intent.tipLamports ?? 0,
        tipRecipient: intent.tipRecipient ?? null,
        feeLamports: intent.feeLamports ?? 0,
        feeRecipient: intent.feeRecipient ?? null,
        feePercent: intent.feePercent ?? 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!message || /failed to fetch|networkerror|rpc/i.test(message)) {
        setError(t("gift.prepareFailed"));
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendGift() {
    if (!review || !publicKey || (pending && !retryAllowed)) return;
    setBusy(true);
    setError(null);
    setRetryAllowed(false);
    const started: PendingPayment = {
      wishId,
      intentId: review.intentId,
      signature: null,
      recipient: review.recipient,
      lamports: review.lamports,
      memo: review.memo,
      tipLamports: review.tipLamports,
      tipRecipient: review.tipRecipient,
      feeLamports: review.feeLamports,
      feeRecipient: review.feeRecipient,
      feePercent: review.feePercent,
      lastValidBlockHeight: null,
      startedAt: Date.now(),
    };
    writePendingPayment(started);
    setPending(started);
    setStatus(t("gift.stillChecking"));
    try {
      let feeLamports = review.feeLamports;
      let feeRecipient = review.feeRecipient;
      if (feeLamports > 0) {
        const feeRes = await fetch("/api/gifts/fee-ready", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
          body: JSON.stringify({ intentId: review.intentId }),
        });
        const feeData = (await feeRes.json().catch(() => null)) as {
          feeLamports?: number;
          feeRecipient?: string | null;
        } | null;
        if (feeRes.ok && feeData) {
          feeLamports = feeData.feeLamports ?? 0;
          feeRecipient = feeData.feeRecipient ?? null;
          setReview({ ...review, feeLamports, feeRecipient });
        }
      }
      const readyRes = await fetch("/api/gifts/send-ready", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
        body: JSON.stringify({ intentId: review.intentId }),
      });
      const ready = (await readyRes.json().catch(() => null)) as {
        blockhash?: string;
        lastValidBlockHeight?: number;
        error?: string;
      } | null;
      if (!readyRes.ok || !ready?.blockhash || !ready.lastValidBlockHeight) {
        clearPendingPayment(started.intentId);
        setPending(null);
        setStatus(null);
        throw new Error(ready?.error ?? t("gift.prepareFailed"));
      }
      const latest = { blockhash: ready.blockhash, lastValidBlockHeight: ready.lastValidBlockHeight };
      const tx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: publicKey,
          toPubkey: new PublicKey(review.recipient),
          lamports: review.lamports,
        }),
      );
      if (feeLamports > 0 && feeRecipient) {
        tx.add(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey: new PublicKey(feeRecipient),
            lamports: feeLamports,
          }),
        );
      }
      if (review.tipLamports > 0 && review.tipRecipient) {
        tx.add(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey: new PublicKey(review.tipRecipient),
            lamports: review.tipLamports,
          }),
        );
      }
      tx.add(
        new TransactionInstruction({
          keys: [],
          programId: new PublicKey(MEMO_PROGRAM_ID),
          data: Buffer.from(review.memo, "utf8"),
        }),
      );
      tx.feePayer = publicKey;
      tx.recentBlockhash = latest.blockhash;
      const withHeight: PendingPayment = {
        ...started,
        feeLamports,
        feeRecipient,
        lastValidBlockHeight: latest.lastValidBlockHeight,
      };
      writePendingPayment(withHeight);
      setPending(withHeight);
      let signature: string | null = null;
      try {
        signature = await sendTransaction(tx, connection);
      } catch (err) {
        if (walletRejectionAllowsRetry(err, signature)) {
          clearPendingPayment(withHeight.intentId);
          setPending(null);
          setStatus(null);
          setError(t("gift.walletCancelled"));
          return;
        }
        await settle(withHeight);
        return;
      }
      const sent: PendingPayment = { ...withHeight, signature };
      writePendingPayment(sent);
      setPending(sent);
      await settle(sent);
    } catch (err) {
      const current = readPendingPayment(started.intentId);
      if (!current) {
        const message = err instanceof Error ? err.message : "";
        setError(message || t("gift.prepareFailed"));
        return;
      }
      await settle(current);
    } finally {
      setBusy(false);
    }
  }

  const checking = Boolean(pending) && !retryAllowed;
  const shownSignature = pending?.signature ?? null;

  if (charity && !donationReady) {
    return (
      <div className="wrap-panel space-y-3 p-5">
        <div>
          <p className="sticker-kicker sticker-kicker-lime">{t("gift.charityKicker")}</p>
          <h2 className="display mt-3 text-2xl">{t("gift.donateOfficial")}</h2>
        </div>
        <p className="text-sm text-[var(--ink)]">{donationReason || t("gift.noAddress")}</p>
        {officialUrl && (
          <a href={officialUrl} target="_blank" rel="noreferrer" className="btn-red tap">
            {t("gift.openOfficial")}
          </a>
        )}
      </div>
    );
  }

  return (
    <div id="gift" className="wrap-panel wrap-panel-banner relative z-0 overflow-hidden">
      {!charity && (
        <div className="gift-banner" aria-hidden="true">
          <img src="/art/elf-grin.png" alt="" />
        </div>
      )}
      <div className="space-y-3 p-5">
        <div>
          <p className={`sticker-kicker ${charity ? "sticker-kicker-lime" : ""}`}>
            {charity ? t("gift.charityKicker") : t("gift.wrapKicker")}
          </p>
          <h2 className="display mt-3 text-2xl">
            {charity ? t("gift.donateTitle") : t("gift.sendTitle")}
          </h2>
        </div>
      <p className="text-sm text-[var(--ink)]">{t("gift.reviewLead", { min: minGiftSol })}</p>
      {charity && (
        <p className="text-sm text-[var(--lime-deep)]">
          {t("charity.currency", { currency: t("currency.sol"), disclaimer: t("disclaimer.sol") })}
        </p>
      )}
      {!review ? (
        <div className="gift-tag space-y-3 p-4">
          <p className="sticker-kicker">{t("gift.details")}</p>
          <label className="block text-sm font-bold">
            {t("gift.amount")}
            <input
              value={amountSol}
              onChange={(event) => setAmountSol(event.target.value)}
              inputMode="decimal"
              className="field-gift mt-1"
            />
          </label>
          {!charity ? (
            <div className="gift-part-row">
              <p className="text-sm text-[var(--ink)]">
                {remainingBelowMin
                  ? t("card.giveLeft", { remaining: formatSol(remainingLamports, locale) })
                  : t("card.givePart", { min: minGiftSol })}
              </p>
              <button type="button" className="btn-yellow tap" onClick={() => setAmountSol(restSol)}>
                {t("gift.theRest")}
              </button>
            </div>
          ) : null}
          <p className="text-sm text-[var(--ink)]">{t("gift.upTo", { max: maxSol })}</p>
          {tipsVisible && (
            <fieldset className="tip-choice space-y-2">
              <legend className="text-sm font-bold">{t("gift.tipLegend")}</legend>
              <p className="text-sm text-[var(--ink)]">{t("gift.tipNote")}</p>
              {(
                [
                  ["none", t("gift.tipNone"), true, 0],
                  ["5", "5%", fiveOffered, fiveLamports],
                  ["10", "10%", tenOffered, tenLamports],
                  ["custom", t("gift.tipCustom"), true, 0],
                ] as const
              ).map(([value, label, offered, lamports]) => (
                <label
                  key={value}
                  className={`flex flex-wrap items-center gap-2 text-sm font-bold ${offered ? "" : "tip-choice-disabled"}`}
                >
                  <input
                    type="radio"
                    name="tip-choice"
                    checked={tipChoice === value}
                    disabled={!offered}
                    onChange={() => {
                      if (offered) setTipChoice(value);
                    }}
                  />
                  {label}
                  {(value === "5" || value === "10") && Number.isFinite(giftLamports) && giftLamports > 0
                    ? ` · ${formatSol(lamports, locale)} SOL`
                    : ""}
                  {!offered ? (
                    <span className="tip-choice-reason">
                      {t("gift.tipBelowMin", {
                        amount: formatSol(lamports, locale),
                        min: minTipSol || MIN_TIP_SOL,
                      })}
                    </span>
                  ) : null}
                </label>
              ))}
              {tipChoice === "custom" && (
                <label className="block text-sm font-bold">
                  {t("gift.tipCustomLabel")}
                  <input
                    value={customTipSol}
                    onChange={(event) => setCustomTipSol(event.target.value)}
                    inputMode="decimal"
                    className="field-gift mt-1"
                  />
                </label>
              )}
              {tipChoice !== "none" && (
                <p className="text-sm text-[var(--ink)]">
                  {t("gift.tipRange", { min: minTipSol, max: maxTipSol })}
                  {previewTipLamports > 0
                    ? ` ${t("gift.tipPreview", { amount: formatSol(previewTipLamports, locale) })}`
                    : ""}
                </p>
              )}
            </fieldset>
          )}
          <label className="block text-sm font-bold">
            {t("gift.country")}
            <select
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
              className="field-gift mt-1"
            >
              <option value="">{t("gift.noCountry")}</option>
              {COUNTRIES.map((item) => (
                <option key={item.code} value={item.code}>
                  {country(item.code, item.name)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => void prepare()} disabled={!connected || busy} className="btn-red w-full">
            {busy ? t("gift.wrapping") : charity ? t("gift.reviewDonation") : t("gift.reviewGift")}
          </button>
        </div>
      ) : (
        <div className="gift-tag space-y-3 p-4">
          <p className="text-sm font-bold">{t("gift.check")}</p>
          <p className="text-sm">{t("gift.lineGift", { amount: formatSol(review.lamports, locale) })}</p>
          <p className="break-all text-sm">{t("gift.lineRecipient", { wallet: review.recipient })}</p>
          {review.feeLamports > 0 ? (
            <>
              <p className="text-sm">
                {t("gift.lineFee", {
                  percent: review.feePercent || feePercent,
                  amount: formatSol(review.feeLamports, locale),
                })}
              </p>
              <p className="text-sm">
                {t("gift.lineTotal", {
                  amount: formatSol(review.lamports + review.feeLamports, locale),
                })}
              </p>
              <p className="text-sm">{t("gift.feeNote", { percent: review.feePercent || feePercent })}</p>
            </>
          ) : review.tipLamports > 0 && review.tipRecipient ? (
            <>
              <p className="text-sm">{t("gift.lineTip", { amount: formatSol(review.tipLamports, locale) })}</p>
              <p className="break-all text-sm">{t("gift.lineTipWallet", { wallet: review.tipRecipient })}</p>
              <p className="text-sm">{t("gift.lineTotal", { amount: formatSol(review.lamports + review.tipLamports, locale) })}</p>
              <p className="text-sm">{t("gift.tipNote")}</p>
            </>
          ) : feeEnabled && !charity ? (
            <p className="text-sm">{t("gift.lineTotal", { amount: formatSol(review.lamports, locale) })}</p>
          ) : (
            <p className="text-sm">{t("gift.lineNoTip", { amount: formatSol(review.lamports, locale) })}</p>
          )}
          <p className="text-sm">
            {review.feeLamports > 0 || (feeEnabled && !charity)
              ? t("gift.irreversibleFee")
              : t("gift.irreversible")}
          </p>
          {charity && feeEnabled && <p className="text-sm">{t("gift.charityNoFee")}</p>}
          {charity && <p className="text-sm">{t("disclaimer.sol")}</p>}
          {checking ? (
            <>
              <p className="text-sm font-bold">{t("gift.stillChecking")}</p>
              {shownSignature ? (
                <p className="break-all text-sm">{t("gift.signature", { signature: shownSignature })}</p>
              ) : (
                <p className="text-sm">{t("gift.lookingUp")}</p>
              )}
              <button
                onClick={() => {
                  const current = pending ?? (review ? readPendingPayment(review.intentId) : null);
                  if (current) void settle(current);
                }}
                disabled={busy}
                className="btn-red w-full"
              >
                {busy ? t("gift.checking") : t("gift.checkAgain")}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => void sendGift()} disabled={busy} className="btn-red w-full">
                {busy ? t("gift.sending") : t("gift.signSend")}
              </button>
              <button onClick={() => setReview(null)} className="btn-pine w-full">
                {t("gift.back")}
              </button>
            </>
          )}
        </div>
      )}
      {celebrate && (
        <div className="celebrate party px-4 py-4">
          {CONFETTI.map((color, index) => (
            <span
              key={color}
              className="confetti"
              style={{
                left: `${12 + index * 18}%`,
                background: color,
                animationDelay: `${index * 0.12}s`,
              }}
            />
          ))}
          <div className="relative z-10 flex items-center gap-3">
            <img src="/art/santa-head.png" alt="" className="party-santa" />
            <div>
              <p className="display text-2xl">{t("gift.party")}</p>
              <p className="mt-1 text-sm font-bold">{t("gift.partyNote")}</p>
            </div>
          </div>
        </div>
      )}
      {status && <p className="text-sm font-bold text-[var(--lime-deep)]">{status}</p>}
      {error && <p className="text-sm font-bold text-[var(--red)]">{error}</p>}
      </div>
    </div>
  );
}
