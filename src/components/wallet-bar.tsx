"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { BaseWalletMultiButton, useWalletModal } from "@solana/wallet-adapter-react-ui";
import bs58 from "bs58";
import { useCallback, useEffect, useState } from "react";
import { localeRequestHeaders } from "@/i18n/locales";
import { useLocale } from "./locale-provider";

export type Me = {
  signedIn: boolean;
  wallet?: string;
  wishCredits?: number;
  freeWishUsed?: boolean;
  freeWishesLeft?: number;
  hiddenFromLeaderboard?: boolean;
  openWish?: { id: string; text: string } | null;
};

export function WalletBar({
  onMe,
}: {
  onMe?: (me: Me) => void;
}) {
  const { t, plural, locale } = useLocale();
  const { publicKey, signMessage, connected, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const [me, setMe] = useState<Me>({ signedIn: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signAttempt, setSignAttempt] = useState(0);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/me", { credentials: "include" });
    const data = (await response.json()) as Me;
    setMe(data);
    onMe?.(data);
    return data;
  }, [onMe]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    function onConnectRequest() {
      if (!connected) setVisible(true);
      else setSignAttempt((count) => count + 1);
    }
    window.addEventListener("wss-connect-wallet", onConnectRequest);
    return () => window.removeEventListener("wss-connect-wallet", onConnectRequest);
  }, [connected, setVisible]);

  useEffect(() => {
    if (!connected || !publicKey || !signMessage) return;
    let cancelled = false;
    (async () => {
      const current = await refresh();
      if (cancelled) return;
      if (current.signedIn && current.wallet === publicKey.toBase58()) return;
      setBusy(true);
      setError(null);
      try {
        const nonceRes = await fetch("/api/auth/nonce", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
          body: JSON.stringify({ wallet: publicKey.toBase58() }),
        });
        const nonceData = (await nonceRes.json()) as { message?: string; nonce?: string; error?: string };
        if (!nonceRes.ok || !nonceData.message || !nonceData.nonce) {
          throw new Error(nonceData.error ?? t("wallet.signStart"));
        }
        const signature = await signMessage(new TextEncoder().encode(nonceData.message));
        const verifyRes = await fetch("/api/auth/verify", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", ...localeRequestHeaders(locale) },
          body: JSON.stringify({
            wallet: publicKey.toBase58(),
            nonce: nonceData.nonce,
            signature: bs58.encode(signature),
          }),
        });
        const verifyData = (await verifyRes.json()) as { error?: string };
        if (!verifyRes.ok) throw new Error(verifyData.error ?? t("wallet.signFailed"));
        await refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : t("wallet.signFailed"));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, publicKey, signMessage, refresh, t, locale, signAttempt]);

  return (
    <div className="wallet-bar">
      <div className="wallet-bar-row">
        <BaseWalletMultiButton
          labels={{
            "change-wallet": t("wallet.change"),
            connecting: t("wallet.connecting"),
            "copy-address": t("wallet.copy"),
            copied: t("wallet.copied"),
            disconnect: t("wallet.disconnect"),
            "has-wallet": t("wallet.connect"),
            "no-wallet": t("wallet.connect"),
          }}
        />
        {me.signedIn && (
          <button
            className="tap rounded-full border-4 border-[var(--ink)] bg-white px-3 py-2 text-sm font-extrabold text-[var(--ink)]"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
              await disconnect();
              await refresh();
            }}
          >
            {t("wallet.signOut")}
          </button>
        )}
      </div>
      {busy && <p className="text-xs font-bold text-[var(--ink)]">{t("wallet.signHint")}</p>}
      {error && <p className="max-w-xs text-xs font-bold text-[var(--red)]">{error}</p>}
      {me.signedIn && (
        <p className="text-xs font-bold text-[var(--ink)]">
          {plural(me.wishCredits ?? 0, "wallet.credits")}
        </p>
      )}
    </div>
  );
}
