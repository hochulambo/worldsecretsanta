"use client";

import { formatSol, shortWallet } from "@/lib/format";
import { useLocale } from "./locale-provider";

export function ProjectFeeCounter({
  lamports,
  wallet,
  network,
}: {
  lamports: number | string;
  wallet: string;
  network: string;
}) {
  const { t, locale } = useLocale();
  const cluster = network === "mainnet-beta" ? "" : `?cluster=${encodeURIComponent(network)}`;
  const solscan = `https://solscan.io/account/${wallet}${cluster}`;
  return (
    <section className="fee-counter fee-counter-strip paper" aria-live="polite">
      <p className="sticker-kicker">{t("fee.counterKicker")}</p>
      <p className="display fee-counter-amount">{t("fee.counterAmount", { amount: formatSol(lamports, locale) })}</p>
      <p className="fee-counter-purpose">{t("fee.counterPurposeShort")}</p>
      <p className="fee-counter-wallet">
        {t("fee.counterWallet", { wallet: shortWallet(wallet) })}{" "}
        <a href={solscan} target="_blank" rel="noopener noreferrer" className="underline">
          {t("fee.counterSolscan")}
        </a>
      </p>
    </section>
  );
}
