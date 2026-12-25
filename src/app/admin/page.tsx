"use client";

import { useState } from "react";
import { localeRequestHeaders } from "@/i18n/locales";
import { APP_NAME } from "@/lib/brand";

export default function AdminPage() {
  const [secret, setSecret] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [reports, setReports] = useState<Array<Record<string, string>>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [wishId, setWishId] = useState("charity-save-the-children");
  const [depositAddress, setDepositAddress] = useState("");
  const [sourceNote, setSourceNote] = useState("");
  const [reusableConfirmed, setReusableConfirmed] = useState(false);
  const [tgbOrganizationId, setTgbOrganizationId] = useState("");
  const [excludeWallet, setExcludeWallet] = useState("");
  const [excludeGift, setExcludeGift] = useState("");
  const [toysEnabled, setToysEnabled] = useState(true);
  const [tipCount, setTipCount] = useState(0);
  const [tipLamports, setTipLamports] = useState(0);

  async function loadReports() {
    const response = await fetch("/api/admin/reports", {
      headers: { authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
    });
    const data = (await response.json()) as { reports?: Array<Record<string, string>>; error?: string };
    if (!response.ok) {
      setUnlocked(false);
      setMessage(data.error ?? "Admin request failed.");
      return;
    }
    setUnlocked(true);
    setReports(data.reports ?? []);
    setMessage(null);
    const toys = await fetch("/api/admin/leaderboard", {
      headers: { authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
    });
    if (toys.ok) {
      const state = (await toys.json()) as {
        toysForTotsEnabled?: boolean;
        tipCount?: number;
        tipLamports?: number;
      };
      setToysEnabled(state.toysForTotsEnabled !== false);
      setTipCount(state.tipCount ?? 0);
      setTipLamports(state.tipLamports ?? 0);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 px-4 py-8 text-[var(--ink)]">
      <div className="garland" aria-hidden="true" />
      <div>
        <img src="/logo/logo-horizontal.svg" alt="World Secret Santa" className="header-logo" />
        <h1 className="display mt-3 text-4xl">{APP_NAME} admin</h1>
      </div>
      <div className="letter space-y-3 p-5">
      <input
        type="password"
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
        placeholder="Admin secret"
        className="field"
      />
      <button onClick={() => void loadReports()} className="btn-red">
        Load reports
      </button>
      </div>
      {message && <p className="text-sm font-bold text-[var(--red)]">{message}</p>}
      {unlocked && (
      <>
      <section className="paper space-y-3 p-5">
        <h2 className="text-xl">Verified tips</h2>
        <p className="text-sm text-[var(--ink)]">
          {tipCount} verified {tipCount === 1 ? "tip" : "tips"}, {(tipLamports / 1_000_000_000).toFixed(4).replace(/0+$/, "").replace(/\.$/, "")} SOL.
          Tips are optional and separate from gifts.
        </p>
      </section>
      <section className="paper space-y-3 p-5">
        <h2 className="text-xl">Reports</h2>
        {reports.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No reports loaded.</p>
        ) : (
          reports.map((report) => (
            <div key={report.id} className="border-t border-[var(--line)] pt-3 text-sm">
              <p>{report.reason}</p>
              <p className="text-[var(--muted)]">{report.wish_id}</p>
              <button
                className="mt-2 text-[var(--red)] underline"
                onClick={async () => {
                  await fetch("/api/admin/hide", {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      authorization: `Bearer ${secret}`,
                      ...localeRequestHeaders("en"),
                    },
                    body: JSON.stringify({ wishId: report.wish_id }),
                  });
                  await loadReports();
                }}
              >
                Hide wish
              </button>
            </div>
          ))
        )}
      </section>
      <section className="paper space-y-3 p-5">
        <h2 className="text-xl">Charity deposit address</h2>
        <p className="text-sm text-[var(--muted)]">
          Giving Block addresses are issued per donation and should not be reused across donors.
          Only mark an address reusable if the charity or its processor confirmed that.
        </p>
        <input value={wishId} onChange={(e) => setWishId(e.target.value)} className="field" />
        <input value={tgbOrganizationId} onChange={(e) => setTgbOrganizationId(e.target.value)} placeholder="Giving Block organization id" className="field" />
        <input value={depositAddress} onChange={(e) => setDepositAddress(e.target.value)} placeholder="Admin-entered deposit address" className="field" />
        <textarea value={sourceNote} onChange={(e) => setSourceNote(e.target.value)} placeholder="Where this address came from" className="field" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reusableConfirmed} onChange={(e) => setReusableConfirmed(e.target.checked)} />
          Issuer confirmed this address may be reused by several donors
        </label>
        <button
          className="btn-red"
          onClick={async () => {
            const response = await fetch("/api/admin/charity", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${secret}`,
                ...localeRequestHeaders("en"),
              },
              body: JSON.stringify({
                wishId,
                depositAddress,
                sourceNote,
                reusableConfirmed,
                tgbOrganizationId,
              }),
            });
            const data = (await response.json()) as { error?: string; donation?: { reason: string } };
            setMessage(response.ok ? (data.donation?.reason ?? "Saved.") : (data.error ?? "Save failed."));
          }}
        >
          Save charity settings
        </button>
      </section>
      <section className="paper space-y-3 p-5">
        <h2 className="text-xl">Toys for Tots on-site donations</h2>
        <p className="text-sm text-[var(--muted)]">
          Pause immediately if the charity changes the published address. CHARITY_TOYS_FOR_TOTS_ENABLED=off also stops new on-site donations after a restart.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={toysEnabled} onChange={(e) => setToysEnabled(e.target.checked)} />
          Allow on-site Toys for Tots donations
        </label>
        <button
          className="btn-red"
          onClick={async () => {
            const response = await fetch("/api/admin/leaderboard", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
              body: JSON.stringify({ action: "toys-for-tots", enabled: toysEnabled }),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? "Toys for Tots switch saved." : (data.error ?? "Save failed."));
          }}
        >
          Save Toys for Tots switch
        </button>
      </section>
      <section className="paper space-y-3 p-5">
        <h2 className="text-xl">Leaderboard exclusions</h2>
        <p className="text-sm text-[var(--muted)]">
          Extra wallets cannot be fully prevented. Exclude a wallet or one gift from Santa&apos;s Nice List.
        </p>
        <input value={excludeWallet} onChange={(e) => setExcludeWallet(e.target.value)} placeholder="Wallet to exclude" className="field" />
        <button
          className="btn-red"
          onClick={async () => {
            const response = await fetch("/api/admin/leaderboard", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
              body: JSON.stringify({ action: "exclude-wallet", wallet: excludeWallet }),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? "Wallet excluded from the boards." : (data.error ?? "Exclude failed."));
          }}
        >
          Exclude wallet
        </button>
        <button
          className="btn-yellow"
          onClick={async () => {
            const response = await fetch("/api/admin/leaderboard", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
              body: JSON.stringify({ action: "include-wallet", wallet: excludeWallet }),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? "Wallet included on the boards again." : (data.error ?? "Include failed."));
          }}
        >
          Include wallet again
        </button>
        <input value={excludeGift} onChange={(e) => setExcludeGift(e.target.value)} placeholder="Gift id or signature" className="field" />
        <button
          className="btn-red"
          onClick={async () => {
            const value = excludeGift.trim();
            const response = await fetch("/api/admin/leaderboard", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
              body: JSON.stringify(
                value.startsWith("pay_") ? { action: "exclude-gift", giftId: value } : { action: "exclude-gift", signature: value },
              ),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? "Gift excluded from the boards." : (data.error ?? "Exclude failed."));
          }}
        >
          Exclude gift
        </button>
        <button
          className="btn-yellow"
          onClick={async () => {
            const value = excludeGift.trim();
            const response = await fetch("/api/admin/leaderboard", {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${secret}`, ...localeRequestHeaders("en") },
              body: JSON.stringify(
                value.startsWith("pay_") ? { action: "include-gift", giftId: value } : { action: "include-gift", signature: value },
              ),
            });
            const data = (await response.json()) as { error?: string };
            setMessage(response.ok ? "Gift included on the boards again." : (data.error ?? "Include failed."));
          }}
        >
          Include gift again
        </button>
      </section>
      </>
      )}
    </main>
  );
}
