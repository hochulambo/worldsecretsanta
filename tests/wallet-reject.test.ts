import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { walletRejectionAllowsRetry } from "../src/lib/wallet-reject";

describe("wallet rejection", () => {
  it("lets the giver sign again after an explicit wallet rejection", () => {
    const phantom = { code: 4001, message: "User rejected the request." };
    const adapter = Object.assign(new Error("User rejected the request."), {
      name: "WalletSendTransactionError",
      error: phantom,
    });
    const nested = new Error("Wallet request failed");
    nested.cause = { code: 4001, message: "User rejected the request." };
    expect(walletRejectionAllowsRetry(phantom, null)).toBe(true);
    expect(walletRejectionAllowsRetry(adapter, null)).toBe(true);
    expect(walletRejectionAllowsRetry(nested, null)).toBe(true);
  });

  it("keeps checking after an ambiguous wallet error", () => {
    expect(walletRejectionAllowsRetry(new Error("Wallet request failed"), null)).toBe(false);
    expect(
      walletRejectionAllowsRetry(
        Object.assign(new Error("failed to get recent blockhash"), {
          name: "WalletSendTransactionError",
        }),
        null,
      ),
    ).toBe(false);
  });

  it("keeps checking when a rejection-looking error already has a signature", () => {
    const rejected = Object.assign(new Error("User rejected the request."), {
      name: "WalletSignTransactionError",
      error: { code: 4001, message: "User rejected the request." },
    });
    expect(walletRejectionAllowsRetry(rejected, "known-signature")).toBe(false);
  });

  it("wires rejection handling and continued checking into the gift panel", () => {
    const source = readFileSync("src/components/gift-panel.tsx", "utf8");
    expect(source).toMatch(/walletRejectionAllowsRetry/);
    expect(source).toMatch(/gift\.walletCancelled/);
    expect(source).toMatch(/clearPendingPayment\(withHeight\.intentId\)/);
    expect(source).toMatch(/startedAt < 90_000 \? 2500 : 10_000/);
    expect(source).toMatch(/tx\.recentBlockhash = latest\.blockhash/);
  });
});
