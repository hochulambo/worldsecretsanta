"use client";

import {
  BaseMessageSignerWalletAdapter,
  WalletReadyState,
  type WalletName,
} from "@solana/wallet-adapter-base";
import { Keypair, PublicKey, Transaction, type Connection, type TransactionSignature } from "@solana/web3.js";
import nacl from "tweetnacl";

const NAME = "Local preview wallet" as WalletName<"Local preview wallet">;
const SEED_KEY = "wss_mock_wallet_seed";

function loadKeypair(): Keypair {
  try {
    const stored = localStorage.getItem(SEED_KEY);
    if (stored) {
      const bytes = Uint8Array.from(JSON.parse(stored) as number[]);
      if (bytes.length === 64) return Keypair.fromSecretKey(bytes);
    }
  } catch {
    // Fall through and mint a preview key.
  }
  const keypair = Keypair.generate();
  try {
    localStorage.setItem(SEED_KEY, JSON.stringify(Array.from(keypair.secretKey)));
  } catch {
    // Preview can still sign for this page load.
  }
  return keypair;
}

/** Browser-only wallet for local payment checks. Not registered unless the preview flag is on. */
export class LocalMockWalletAdapter extends BaseMessageSignerWalletAdapter {
  name = NAME;
  url = "https://worldsecretsanta.com";
  icon =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24'><rect width='24' height='24' rx='6' fill='%23ff2a3b'/></svg>";
  readonly supportedTransactionVersions = null;
  private keypair: Keypair | null = null;
  private _connecting = false;
  private _publicKey: PublicKey | null = null;

  get publicKey() {
    return this._publicKey;
  }

  get connecting() {
    return this._connecting;
  }

  get readyState() {
    return typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.Installed;
  }

  async connect(): Promise<void> {
    this._connecting = true;
    try {
      this.keypair = loadKeypair();
      this._publicKey = this.keypair.publicKey;
      this.emit("connect", this.keypair.publicKey);
    } finally {
      this._connecting = false;
    }
  }

  async disconnect(): Promise<void> {
    this.keypair = null;
    this._publicKey = null;
    this.emit("disconnect");
  }

  async signTransaction<T extends Transaction>(transaction: T): Promise<T> {
    if (!this.keypair) throw new Error("Wallet not connected");
    transaction.partialSign(this.keypair);
    return transaction;
  }

  async signMessage(message: Uint8Array): Promise<Uint8Array> {
    if (!this.keypair) throw new Error("Wallet not connected");
    return nacl.sign.detached(message, this.keypair.secretKey);
  }

  async sendTransaction(transaction: Transaction, connection: Connection): Promise<TransactionSignature> {
    if (!this.keypair) throw new Error("Wallet not connected");
    if (!transaction.feePayer) transaction.feePayer = this.keypair.publicKey;
    if (!transaction.recentBlockhash) {
      const latest = await connection.getLatestBlockhash("confirmed");
      transaction.recentBlockhash = latest.blockhash;
    }
    transaction.partialSign(this.keypair);
    const signature = await connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: true,
    });
    const throwAfter = (window as unknown as { __wssMockThrowAfterSend?: boolean }).__wssMockThrowAfterSend;
    if (throwAfter) {
      throw new Error("Wallet request failed");
    }
    return signature;
  }
}

export function localMockWalletEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_WISHGLOW_MOCK_WALLET === "1";
}
