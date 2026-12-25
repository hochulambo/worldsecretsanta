import { describe, expect, it } from "vitest";
import { parseRpcTransaction, verifyPayment, type ChainTransaction } from "../src/lib/payment";

const sender = "Sender111111111111111111111111111111111";
const recipient = "Recipient11111111111111111111111111111";
const memo = "worldsecretsanta:v1:wish_abc:gift_xyz";

function tx(overrides: Partial<ChainTransaction> = {}): ChainTransaction {
  return {
    signature: "sig-ok",
    found: true,
    confirmed: true,
    success: true,
    signers: [sender],
    transfers: [{ from: sender, to: recipient, lamports: 20_000_000 }],
    memos: [memo],
    ...overrides,
  };
}

const expected = {
  signature: "sig-ok",
  sender,
  recipient,
  lamports: 20_000_000,
  memo,
  signatureAlreadyUsed: false,
};

describe("payment verification", () => {
  it("accepts a confirmed matching transfer", () => {
    expect(verifyPayment(tx(), expected)).toEqual({ ok: true });
  });

  it("rejects a forged or missing transaction", () => {
    const result = verifyPayment(tx({ found: false, confirmed: false, success: false }), expected);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/not found/i);
  });

  it("rejects a replayed signature", () => {
    const result = verifyPayment(tx(), { ...expected, signatureAlreadyUsed: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/already used/i);
  });

  it("rejects the wrong recipient", () => {
    const result = verifyPayment(
      tx({ transfers: [{ from: sender, to: "SomeoneElse111111111111111111111111111", lamports: 20_000_000 }] }),
      expected,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/recipient/i);
  });

  it("rejects the wrong amount", () => {
    const result = verifyPayment(
      tx({ transfers: [{ from: sender, to: recipient, lamports: 1 }] }),
      expected,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/amount/i);
  });

  it("rejects a failed transaction", () => {
    const result = verifyPayment(tx({ success: false }), expected);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/failed/i);
  });

  it("rejects a transaction that is not tied to the wish", () => {
    const result = verifyPayment(tx({ memos: ["other"] }), expected);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/tied/i);
  });

  it("parses a jsonParsed RPC payload", () => {
    const parsed = parseRpcTransaction(
      "sig-ok",
      {
        meta: { err: null },
        transaction: {
          signatures: ["sig-ok"],
          message: {
            accountKeys: [{ pubkey: sender, signer: true }],
            instructions: [
              {
                program: "system",
                parsed: {
                  type: "transfer",
                  info: { source: sender, destination: recipient, lamports: 20_000_000 },
                },
              },
              {
                program: "spl-memo",
                programId: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
                parsed: memo,
              },
            ],
          },
        },
      },
      true,
    );
    expect(verifyPayment(parsed, expected)).toEqual({ ok: true });
  });
});
