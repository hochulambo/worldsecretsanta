"use client";

import "./polyfill";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { useMemo, type ReactNode } from "react";
import "@solana/wallet-adapter-react-ui/styles.css";
import { LocalizedWalletModalProvider } from "./wallet-modal";
import { LocalMockWalletAdapter, localMockWalletEnabled } from "./local-mock-wallet";

export function Providers({ children }: { children: ReactNode }) {
  const endpoint = useMemo(() => {
    if (typeof window === "undefined") return "http://127.0.0.1/api/rpc";
    return `${window.location.origin}/api/rpc`;
  }, []);
  const wallets = useMemo(() => (localMockWalletEnabled() ? [new LocalMockWalletAdapter()] : []), []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <LocalizedWalletModalProvider>{children}</LocalizedWalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
