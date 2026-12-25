import { describe, expect, it, beforeEach } from "vitest";
import { resetMemoSearchCacheForTests, scanMemoPage } from "../src/lib/memo-search";
import type { ChainTransaction } from "../src/lib/payment";

const window = { startSec: 1_000, endSec: 2_000 };

function tx(signature: string, found = true): ChainTransaction {
  return {
    signature,
    found,
    confirmed: found,
    success: found,
    signers: [],
    transfers: [],
    memos: found ? ["worldsecretsanta:v1:wish:gift"] : [],
    blockTime: 1_500,
  };
}

beforeEach(() => {
  resetMemoSearchCacheForTests();
});

describe("memo search", () => {
  it("treats a missing candidate transaction as incomplete", async () => {
    const result = await scanMemoPage({
      recipient: "Recipient111",
      memo: "worldsecretsanta:v1:wish:gift",
      window,
      signatures: [{ signature: "sig-missing", blockTime: 1_500, err: null }],
      getTransaction: async (signature) => tx(signature, false),
    });
    expect(result.outcome).toBe("incomplete");
    expect(result.pageComplete).toBe(false);
  });

  it("does not call getTransaction for signatures outside the intent window", async () => {
    let calls = 0;
    const result = await scanMemoPage({
      recipient: "Recipient111",
      memo: "worldsecretsanta:v1:wish:gift",
      window,
      signatures: [
        { signature: "sig-new", blockTime: 2_500, err: null },
        { signature: "sig-old", blockTime: 500, err: null },
      ],
      getTransaction: async (signature) => {
        calls += 1;
        return tx(signature);
      },
    });
    expect(calls).toBe(0);
    expect(result.outcome).toBe("notFound");
    expect(result.sawOlderThanWindow).toBe(true);
  });
});
