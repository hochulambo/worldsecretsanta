import { APP_NAME } from "./brand";

export const LAMPORTS_PER_SOL = 1_000_000_000;

/** First wishes that can be posted without gifting first, one per wallet. */
export const FREE_WISH_QUOTA = 100;

/** Minimum gift or charity donation that unlocks one wish credit. */
export const MIN_GIFT_SOL = 0.01;
export const MIN_GIFT_LAMPORTS = Math.round(MIN_GIFT_SOL * LAMPORTS_PER_SOL);

export const MIN_WISH_SOL = 0.01;
export const MIN_WISH_LAMPORTS = Math.round(MIN_WISH_SOL * LAMPORTS_PER_SOL);

export const MAX_CHARITY_DONATION_SOL = 10;
export const MAX_CHARITY_DONATION_LAMPORTS = Math.round(
  MAX_CHARITY_DONATION_SOL * LAMPORTS_PER_SOL,
);

export const WISH_TEXT_MIN = 8;
export const WISH_TEXT_MAX = 180;
export const NICKNAME_MAX = 24;
export const REPORT_REASON_MAX = 240;

export const NONCE_TTL_MS = 10 * 60 * 1000;
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const GIFT_INTENT_TTL_MS = 30 * 60 * 1000;

export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const MEMO_PREFIX = "worldsecretsanta:v1";

/** Marine Toys for Tots Foundation. Address published by @ToysForTots_USA on 2025-12-10. */
export const TOYS_FOR_TOTS_WISH_ID = "charity-toys-for-tots";
export const TOYS_FOR_TOTS_SOL_ADDRESS = "54R3S11NhNadwK4iaLJc1zYSGC6EXTjyk6VS8GhK4e4H";
export const TOYS_FOR_TOTS_SOURCE_URL =
  "https://x.com/ToysForTots_USA/status/1998830350072455339";
export const TOYS_FOR_TOTS_CRYPTO_PAGE = "https://www.toysfortots.org/support-us/donatecrypto/";

export const SOL_CURRENCY_LABEL = "SOL (Solana)";
export const TGB_SOL_DISCLAIMER =
  "Send only SOL to this address. Sending other unsupported tokens or NFTs to this address may result in the loss of your donation.";

export type SolanaNetwork = "mainnet-beta" | "devnet" | "testnet";

export function isPublishedApp(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export function solanaNetwork(): SolanaNetwork {
  const raw = process.env.SOLANA_NETWORK?.trim();
  if (raw === "mainnet-beta" || raw === "devnet" || raw === "testnet") {
    return raw;
  }
  return isPublishedApp() ? "mainnet-beta" : "devnet";
}

export function publicRpcFallback(network: SolanaNetwork = solanaNetwork()): string {
  if (network === "mainnet-beta") return "https://api.mainnet-beta.solana.com";
  if (network === "testnet") return "https://api.testnet.solana.com";
  return "https://api.devnet.solana.com";
}

/** Server-only RPC. Never expose a keyed URL to the browser. */
export function serverRpcUrl(): string {
  const custom = process.env.SOLANA_RPC_URL?.trim() ?? "";
  return custom !== "" ? custom : publicRpcFallback();
}

export function tgbApiBaseUrl(): string {
  const custom = process.env.TGB_API_BASE_URL?.trim() ?? "";
  if (custom !== "") return custom.replace(/\/$/, "");
  if (process.env.TGB_API_ENV?.trim() === "sandbox") {
    return "https://public-api.sandbox.thegivingblock.com";
  }
  return "https://public-api.tgbwidget.com";
}

export function tgbCredentialsPresent(): boolean {
  return (
    (process.env.TGB_API_LOGIN?.trim() ?? "") !== "" &&
    (process.env.TGB_API_PASSWORD?.trim() ?? "") !== ""
  );
}

export function signInMessage(input: {
  wallet: string;
  nonce: string;
  issuedAt: string;
  origin: string;
}): string {
  return [
    `${APP_NAME} wants you to sign in with your Solana wallet.`,
    "",
    `Wallet: ${input.wallet}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
    `URI: ${input.origin}`,
    "",
    "This signature only proves you own this wallet. It does not send SOL or approve any transfer.",
  ].join("\n");
}

export function giftMemo(wishId: string, intentId: string): string {
  return `${MEMO_PREFIX}:${wishId}:${intentId}`;
}

export function solFromLamports(lamports: number | bigint): string {
  const value = typeof lamports === "bigint" ? lamports : BigInt(Math.trunc(lamports));
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const whole = abs / BigInt(LAMPORTS_PER_SOL);
  const frac = (abs % BigInt(LAMPORTS_PER_SOL)).toString().padStart(9, "0").replace(/0+$/, "");
  const text = frac ? `${whole.toString()}.${frac}` : whole.toString();
  return negative ? `-${text}` : text;
}
