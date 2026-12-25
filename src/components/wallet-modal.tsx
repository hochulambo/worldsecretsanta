"use client";

import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet, type Wallet } from "@solana/wallet-adapter-react";
import { WalletModalContext, useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "./locale-provider";

export function LocalizedWalletModalProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  return (
    <WalletModalContext.Provider value={{ visible, setVisible }}>
      {children}
      {visible ? <LocalizedWalletModal /> : null}
    </WalletModalContext.Provider>
  );
}

function LocalizedWalletModal() {
  const { t } = useLocale();
  const { wallets, select } = useWallet();
  const { setVisible } = useWalletModal();
  const [expanded, setExpanded] = useState(false);
  const [portal, setPortal] = useState<Element | null>(null);

  const [listed, collapsed] = useMemo(() => {
    const installed: Wallet[] = [];
    const rest: Wallet[] = [];
    for (const wallet of wallets) {
      if (wallet.readyState === WalletReadyState.Installed) installed.push(wallet);
      else rest.push(wallet);
    }
    return installed.length ? [installed, rest] : [rest, [] as Wallet[]];
  }, [wallets]);

  const hide = useCallback(() => setVisible(false), [setVisible]);

  useEffect(() => {
    setPortal(document.body);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [hide]);

  if (!portal) return null;

  const choose = (name: Wallet["adapter"]["name"]) => {
    select(name);
    hide();
  };

  return createPortal(
    <div
      className="wallet-adapter-modal wallet-adapter-modal-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-adapter-modal-title"
    >
      <div className="wallet-adapter-modal-container">
        <div className="wallet-adapter-modal-wrapper">
          <button
            type="button"
            className="wallet-adapter-modal-button-close"
            onClick={hide}
            aria-label={t("wallet.close")}
          >
            <svg width="14" height="14" aria-hidden="true">
              <path d="M14 12.461 8.3 6.772l5.234-5.233L12.006 0 6.772 5.234 1.54 0 0 1.539l5.234 5.233L0 12.006l1.539 1.528L6.772 8.3l5.69 5.7L14 12.461z" />
            </svg>
          </button>
          {listed.length ? (
            <>
              <h1 className="wallet-adapter-modal-title" id="wallet-adapter-modal-title">
                {t("wallet.modalConnect")}
              </h1>
              <ul className="wallet-adapter-modal-list">
                {listed.map((wallet) => (
                  <WalletChoice
                    key={wallet.adapter.name}
                    wallet={wallet}
                    detectedLabel={t("wallet.detected")}
                    onChoose={choose}
                  />
                ))}
              </ul>
              {collapsed.length ? (
                <>
                  <button
                    type="button"
                    className="wallet-adapter-modal-list-more"
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? t("wallet.modalLess") : t("wallet.modalMore")}
                  </button>
                  {expanded ? (
                    <ul className="wallet-adapter-modal-list">
                      {collapsed.map((wallet) => (
                        <WalletChoice
                          key={wallet.adapter.name}
                          wallet={wallet}
                          detectedLabel={t("wallet.detected")}
                          onChoose={choose}
                        />
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
              <h1 className="wallet-adapter-modal-title" id="wallet-adapter-modal-title">
                {t("wallet.modalNeed")}
              </h1>
              {collapsed.length ? (
                <>
                  <button
                    type="button"
                    className="wallet-adapter-modal-list-more"
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? t("wallet.modalHide") : t("wallet.modalHave")}
                  </button>
                  {expanded ? (
                    <ul className="wallet-adapter-modal-list">
                      {collapsed.map((wallet) => (
                        <WalletChoice
                          key={wallet.adapter.name}
                          wallet={wallet}
                          detectedLabel={t("wallet.detected")}
                          onChoose={choose}
                        />
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}
            </>
          )}
        </div>
      </div>
      <div className="wallet-adapter-modal-overlay" onMouseDown={hide} />
    </div>,
    portal,
  );
}

function WalletChoice({
  wallet,
  detectedLabel,
  onChoose,
}: {
  wallet: Wallet;
  detectedLabel: string;
  onChoose: (name: Wallet["adapter"]["name"]) => void;
}) {
  return (
    <li>
      <button type="button" className="wallet-adapter-button" onClick={() => onChoose(wallet.adapter.name)}>
        {wallet.adapter.icon ? <img src={wallet.adapter.icon} alt="" width={24} height={24} /> : null}
        {wallet.adapter.name}
        {wallet.readyState === WalletReadyState.Installed ? <span>{detectedLabel}</span> : null}
      </button>
    </li>
  );
}
