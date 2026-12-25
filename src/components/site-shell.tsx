"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { APP_NAME } from "@/lib/brand";
import { LanguageSwitcher } from "./language-switcher";
import { useLocale } from "./locale-provider";
import { Snowfall } from "./snowfall";
import { WalletBar, type Me } from "./wallet-bar";
import { XAccountLink } from "./x-account-link";

export function SiteShell({
  children,
  onMe,
}: {
  children: React.ReactNode;
  onMe?: (me: Me) => void;
}) {
  const { t, href } = useLocale();
  const [feePercent, setFeePercent] = useState(0);
  useEffect(() => {
    void fetch("/api/config")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { feeEnabled?: boolean; feePercent?: number } | null) => {
        setFeePercent(data?.feeEnabled && data.feePercent ? data.feePercent : 0);
      })
      .catch(() => setFeePercent(0));
  }, []);
  return (
    <div className="relative min-h-screen">
      <Snowfall />
      <div className="site-frame relative z-10 mx-auto flex min-h-screen w-full max-w-7xl flex-col">
        <header className="site-header">
          <Link href={href("/")} className="tap site-header-logo" aria-label={APP_NAME}>
            <img
              src="/logo/logo-horizontal.svg"
              alt="World Secret Santa"
              className="header-logo"
            />
          </Link>
          <a href={href("/leaderboard")} className="btn-yellow tap header-nice-list">
            {t("nav.niceList")}
          </a>
          <XAccountLink variant="header" />
          <LanguageSwitcher />
          <WalletBar onMe={onMe} />
        </header>
        <div className="garland" aria-hidden="true" />
        {children}
        <footer className="rounded-[22px] border-4 border-[var(--ink)] bg-white/90 px-4 py-3 pb-4 text-sm font-bold text-[var(--ink)] shadow-[0_6px_0_#1e272e]">
          <p>{feePercent > 0 ? t("footer.rulesFee", { percent: feePercent }) : t("footer.rules")}</p>
          <p className="mt-2">
            <XAccountLink variant="footer" />
          </p>
        </footer>
      </div>
    </div>
  );
}
