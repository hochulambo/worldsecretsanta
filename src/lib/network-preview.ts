import type { SolanaNetwork } from "./config";

/**
 * The preview banner is a safety claim: "no real funds move here".
 * Show it only when the server network is known to be a test cluster.
 * A missing or unknown value must never be treated as devnet.
 */
export function previewNetworkName(
  network: string | null | undefined,
): Exclude<SolanaNetwork, "mainnet-beta"> | null {
  if (network === "devnet" || network === "testnet") return network;
  return null;
}
