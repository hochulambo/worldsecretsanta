import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createSession } from "../src/lib/auth";
import { setChainClientForTests, type ChainClient, type MemoSearchResult } from "../src/lib/chain";
import { waitForHttpConfirmation, type RpcCall } from "../src/lib/confirm-payment";
import { sql } from "../src/lib/db";
import { settlePendingPayment } from "../src/lib/gift-settle";
import type { ChainTransaction } from "../src/lib/payment";
import {
  clearPendingPayment,
  readPendingPayment,
  readPendingPayments,
  writePendingPayment,
  type PendingPayment,
} from "../src/lib/pending-payment";
import {
  applyVerifiedGift,
  createGiftIntent,
  createPersonalWish,
  getWish,
  prepareIntentSend,
} from "../src/lib/wishes";
import { POST as recoverGift } from "../src/app/api/gifts/recover/route";
import { POST as verifyGift } from "../src/app/api/gifts/verify/route";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";

afterEach(() => {
  setChainClientForTests(null);
  clearPendingPayment();
});

function wallet(): string {
  return Keypair.generate().publicKey.toBase58();
}

function pending(overrides: Partial<PendingPayment> = {}): PendingPayment {
  return {
    wishId: "wish_1",
    intentId: "gift_1",
    signature: "sig-1",
    recipient: "Recipient11111111111111111111111111111",
    lamports: 20_000_000,
    memo: "worldsecretsanta:v1:wish_1:gift_1",
    tipLamports: 0,
    tipRecipient: null,
    feeLamports: 0,
    feeRecipient: null,
    feePercent: 0,
    lastValidBlockHeight: 100,
    startedAt: Date.now(),
    ...overrides,
  };
}

function chainTx(overrides: Partial<ChainTransaction> = {}): ChainTransaction {
  return {
    signature: "sig-live",
    found: true,
    confirmed: true,
    success: true,
    signers: [],
    transfers: [],
    memos: [],
    blockTime: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

function mockChain(handlers: Partial<ChainClient> & { tx?: ChainTransaction | null; memoTx?: ChainTransaction | null; memoSearch?: MemoSearchResult }): ChainClient {
  return {
    async getTransaction(signature: string) {
      if (handlers.getTransaction) return handlers.getTransaction(signature);
      if (handlers.tx && handlers.tx.signature === signature) return handlers.tx;
      return chainTx({ signature, found: false, confirmed: false, success: false });
    },
    async findMemoPayment(recipient, memo, window) {
      if (handlers.findMemoPayment) return handlers.findMemoPayment(recipient, memo, window);
      if (handlers.memoSearch) return handlers.memoSearch;
      if (handlers.memoTx) return { outcome: "found", tx: handlers.memoTx };
      return { outcome: "notFound" };
    },
    async getBlockHeight() {
      if (handlers.getBlockHeight) return handlers.getBlockHeight();
      return 50;
    },
    async getLatestBlockhash() {
      if (handlers.getLatestBlockhash) return handlers.getLatestBlockhash();
      return { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 };
    },
  };
}

function memoryStorage() {
  const data = new Map<string, string>();
  const store = {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  return store;
}

async function signedRequest(walletAddress: string, url: string, body: unknown): Promise<Request> {
  const token = await createSession(walletAddress);
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:3000",
      cookie: `wg_session=${token}`,
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify(body),
  });
}

async function openGift(amount = 20_000_000) {
  const wisher = wallet();
  const giver = wallet();
  const posted = await createPersonalWish({
    wallet: wisher,
    text: "A winter coat for the recovery test",
    amountLamports: amount,
    nickname: "Coat",
    countryCode: "UA",
  });
  if (!("wish" in posted)) throw new Error("wish");
  const intent = await createGiftIntent({
    wishId: posted.wish.id,
    giverWallet: giver,
    amountLamports: amount,
    giverCountry: null,
  });
  if (!("intentId" in intent)) throw new Error("intent");
  return { wisher, giver, wishId: posted.wish.id, intent };
}

describe("payment confirmation and recovery", () => {
  it("does not use confirmTransaction in the gift panel", () => {
    const source = readFileSync("src/components/gift-panel.tsx", "utf8");
    expect(source).not.toMatch(/confirmTransaction/);
    expect(source).toMatch(/getSignatureStatuses|waitForHttpConfirmation|settlePendingPayment/);
  });

  it("confirms over HTTP when a websocket never opens", async () => {
    const methods: string[] = [];
    const rpc: RpcCall = async (method) => {
      methods.push(method);
      if (method !== "getSignatureStatuses") throw new Error("unexpected rpc");
      return { value: [{ err: null, confirmationStatus: "confirmed" }] };
    };
    const state = await waitForHttpConfirmation(rpc, "sig-http", {
      timeoutMs: 1_000,
      intervalMs: 10,
    });
    expect(state).toBe("confirmed");
    expect(methods).toEqual(["getSignatureStatuses"]);
  });

  it("keeps waiting when confirmation takes longer than 30 seconds", async () => {
    let clock = 0;
    const rpc: RpcCall = async () => {
      if (clock < 35_000) return { value: [null] };
      return { value: [{ err: null, confirmationStatus: "confirmed" }] };
    };
    const state = await waitForHttpConfirmation(rpc, "sig-slow", {
      timeoutMs: 90_000,
      intervalMs: 2_500,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    expect(state).toBe("confirmed");
    expect(clock).toBeGreaterThan(30_000);
  });

  it("retries verify after one failure and then records the gift", async () => {
    let verifyCalls = 0;
    const outcome = await settlePendingPayment(pending(), {
      rpc: async () => ({ value: [{ err: null, confirmationStatus: "confirmed" }] }),
      verify: async () => {
        verifyCalls += 1;
        if (verifyCalls === 1) return { ok: false, retryable: true, message: "Transaction was not found on chain." };
        return { ok: true, creditUnlocked: true };
      },
      recover: async () => ({ status: "stillChecking" }),
      wait: { timeoutMs: 1_000, intervalMs: 10 },
    });
    expect(outcome).toEqual({ kind: "recorded", creditUnlocked: true, signature: "sig-1" });
    expect(verifyCalls).toBe(2);
  });

  it("restores a pending payment after reload", () => {
    const saved = pending({ signature: "sig-reload" });
    writePendingPayment(saved);
    expect(readPendingPayment()).toEqual(saved);
  });

  it("records a matching payment when the wallet throws after sending", async () => {
    const { giver, intent } = await openGift();
    const signature = "recover-memo-sig";
    const tx = chainTx({
      signature,
      signers: [giver],
      transfers: [{ from: giver, to: intent.recipient, lamports: intent.lamports }],
      memos: [intent.memo],
    });
    setChainClientForTests(mockChain({ memoTx: tx, tx }));
    const response = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        signature: null,
        lastValidBlockHeight: 100,
      }),
    );
    const body = (await response.json()) as { status?: string; signature?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("recorded");
    expect(body.signature).toBe(signature);
    const wish = await getWish(intent.wishId);
    expect(Number(wish?.funded_lamports)).toBe(intent.lamports);
  });

  it("returns success when the same intent and signature are verified again", async () => {
    const { giver, intent } = await openGift();
    const signature = "repeat-verify-sig";
    const tx = chainTx({
      signature,
      signers: [giver],
      transfers: [{ from: giver, to: intent.recipient, lamports: intent.lamports }],
      memos: [intent.memo],
    });
    setChainClientForTests(mockChain({ tx }));
    const first = await verifyGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: intent.intentId,
        signature,
      }),
    );
    expect(first.status).toBe(200);
    const second = await verifyGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: intent.intentId,
        signature,
      }),
    );
    const body = (await second.json()) as { error?: string; wish?: { id: string } };
    expect(second.status).toBe(200);
    expect(body.error).toBeUndefined();
    expect(body.wish?.id).toBe(intent.wishId);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where signature = $1",
      [signature],
    );
    expect(gifts[0]?.count).toBe(1);
  });

  it("records a late verify when the payment landed while the intent was valid", async () => {
    const { giver, intent } = await openGift();
    const created = new Date(Date.now() - 40 * 60 * 1000);
    const expired = new Date(Date.now() - 10 * 60 * 1000);
    await sql("update gift_intents set created_at = $2, expires_at = $3 where id = $1", [
      intent.intentId,
      created.toISOString(),
      expired.toISOString(),
    ]);
    const signature = "late-verify-sig";
    const blockTime = Math.floor((created.getTime() + 5 * 60 * 1000) / 1000);
    const tx = chainTx({
      signature,
      signers: [giver],
      transfers: [{ from: giver, to: intent.recipient, lamports: intent.lamports }],
      memos: [intent.memo],
      blockTime,
    });
    setChainClientForTests(mockChain({ tx }));
    const response = await verifyGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: intent.intentId,
        signature,
      }),
    );
    expect(response.status).toBe(200);
    const wish = await getWish(intent.wishId);
    expect(Number(wish?.funded_lamports)).toBe(intent.lamports);
  });

  it("still records a payment when the wish was already granted by someone else", async () => {
    const wisher = wallet();
    const firstGiver = wallet();
    const secondGiver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A wish that two people try to finish",
      amountLamports: MIN_GIFT_LAMPORTS,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const first = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: firstGiver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    const second = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: secondGiver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    if (!("intentId" in first) || !("intentId" in second)) throw new Error("intent");
    const granted = await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: firstGiver,
      signature: "granted-first-sig",
    });
    expect("error" in granted).toBe(false);
    const kept = await applyVerifiedGift({
      intentId: second.intentId,
      giverWallet: secondGiver,
      signature: "granted-second-sig",
    });
    expect("error" in kept).toBe(false);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where wish_id = $1",
      [posted.wish.id],
    );
    expect(gifts[0]?.count).toBe(2);
  });

  it("does not let one intent credit two gifts", async () => {
    const { giver, intent } = await openGift();
    const first = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "one-intent-a",
    });
    expect("error" in first).toBe(false);
    const second = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "one-intent-b",
    });
    expect("error" in second).toBe(true);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where wish_id = $1",
      [intent.wishId],
    );
    expect(gifts[0]?.count).toBe(1);
  });

  it("keeps checking when the signature lookup throws after the blockhash expires", async () => {
    const { giver, intent } = await openGift();
    await sql(
      "update gift_intents set last_valid_block_height = 40, expires_at = $2 where id = $1",
      [intent.intentId, new Date(Date.now() - 60_000).toISOString()],
    );
    setChainClientForTests(
      mockChain({
        getTransaction: async () => {
          throw new Error("rpc unavailable");
        },
        memoSearch: { outcome: "notFound" },
        getBlockHeight: async () => 80,
      }),
    );
    const response = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        signature: "sig-rpc-down",
      }),
    );
    const body = (await response.json()) as { status?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("stillChecking");
  });

  it("keeps checking when the memo lookup fails after the blockhash expires", async () => {
    const { giver, intent } = await openGift();
    await sql(
      "update gift_intents set last_valid_block_height = 40, expires_at = $2 where id = $1",
      [intent.intentId, new Date(Date.now() - 60_000).toISOString()],
    );
    setChainClientForTests(
      mockChain({
        memoSearch: { outcome: "incomplete" },
        getBlockHeight: async () => 80,
      }),
    );
    const response = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        signature: null,
        lastValidBlockHeight: 1,
      }),
    );
    const body = (await response.json()) as { status?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("stillChecking");
  });

  it("allows a retry only after a complete search finds nothing and the server blockhash has expired", async () => {
    const { giver, intent } = await openGift();
    await sql("update gift_intents set last_valid_block_height = 40 where id = $1", [intent.intentId]);
    setChainClientForTests(
      mockChain({
        memoSearch: { outcome: "notFound" },
        getBlockHeight: async () => 80,
      }),
    );
    const response = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        signature: null,
      }),
    );
    const body = (await response.json()) as { status?: string; reason?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("retryAllowed");
    expect(body.reason).toBe("expired");
  });

  it("does not allow an early retry from a missing or tampered browser height", async () => {
    const { giver, intent } = await openGift();
    await sql("update gift_intents set last_valid_block_height = 500 where id = $1", [intent.intentId]);
    setChainClientForTests(
      mockChain({
        memoSearch: { outcome: "notFound" },
        getBlockHeight: async () => 40,
      }),
    );
    const tampered = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        lastValidBlockHeight: 1,
        startedAt: Date.now() - 600_000,
      }),
    );
    expect(((await tampered.json()) as { status?: string }).status).toBe("stillChecking");

    await sql("update gift_intents set last_valid_block_height = null where id = $1", [intent.intentId]);
    const missing = await recoverGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: intent.intentId,
        startedAt: Date.now() - 600_000,
      }),
    );
    expect(((await missing.json()) as { status?: string }).status).toBe("stillChecking");
  });

  it("keeps two pending gifts on different wishes", () => {
    memoryStorage();
    const first = pending({ wishId: "wish_a", intentId: "gift_a", signature: "sig-a" });
    const second = pending({ wishId: "wish_b", intentId: "gift_b", signature: "sig-b", startedAt: Date.now() + 1 });
    writePendingPayment(first);
    writePendingPayment(second);
    const saved = readPendingPayments();
    expect(saved.map((item) => item.intentId).sort()).toEqual(["gift_a", "gift_b"]);
    clearPendingPayment("gift_a");
    expect(readPendingPayment("gift_b")?.signature).toBe("sig-b");
    expect(readPendingPayment("gift_a")).toBeNull();
  });

  it("migrates an old single pending payment", () => {
    const store = memoryStorage();
    const legacy = pending({ intentId: "gift_legacy", signature: "sig-legacy" });
    store.setItem("wss_pending_gift", JSON.stringify(legacy));
    expect(readPendingPayment("gift_legacy")).toEqual(legacy);
    expect(store.getItem("wss_pending_gift")).toBeNull();
    expect(store.getItem("wss_pending_gifts")).toContain("gift_legacy");
  });

  it("does not lower the stored height when an older prepare finishes after a newer one", async () => {
    const { giver, intent } = await openGift();
    let calls = 0;
    let releaseOlder: () => void = () => undefined;
    const olderGate = new Promise<void>((resolve) => {
      releaseOlder = resolve;
    });
    setChainClientForTests(
      mockChain({
        async getLatestBlockhash() {
          calls += 1;
          if (calls === 1) {
            await olderGate;
            return { blockhash: "OlderBlockhash111111111111111111111", lastValidBlockHeight: 100 };
          }
          return { blockhash: "NewerBlockhash111111111111111111111", lastValidBlockHeight: 250 };
        },
      }),
    );
    const older = prepareIntentSend(intent.intentId, giver);
    const started = Date.now();
    while (calls < 1 && Date.now() - started < 1_000) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(calls).toBe(1);
    const newer = await prepareIntentSend(intent.intentId, giver);
    expect(newer).toEqual({
      blockhash: "NewerBlockhash111111111111111111111",
      lastValidBlockHeight: 250,
    });
    releaseOlder();
    const olderResult = await older;
    expect(olderResult).toEqual({
      blockhash: "OlderBlockhash111111111111111111111",
      lastValidBlockHeight: 100,
    });
    const rows = await sql<{ last_valid_block_height: string | number; recent_blockhash: string }>(
      "select last_valid_block_height, recent_blockhash from gift_intents where id = $1",
      [intent.intentId],
    );
    expect(Number(rows[0]?.last_valid_block_height)).toBe(250);
    expect(rows[0]?.recent_blockhash).toBe("NewerBlockhash111111111111111111111");
  });

  it("keeps existing gift rows when the blockhash migration runs", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { readFile } = await import("node:fs/promises");
    const db = new PGlite();
    for (const file of [
      "migrations/001_init.sql",
      "migrations/002_auth_nonce_origin.sql",
      "migrations/003_leaderboard_charities.sql",
      "migrations/004_optional_tips.sql",
      "migrations/005_project_fee.sql",
    ]) {
      await db.exec(await readFile(file, "utf8"));
    }
    await db.query(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, status)
       values ('keep-hash-wish', 'personal', 'KeepWallet111111111111111111111111111', 'Please keep this gift', 20000000, 0, 'open')`,
    );
    await db.query(
      `insert into gift_intents (id, wish_id, giver_wallet, amount_lamports, recipient, memo, expires_at)
       values ('keep-hash-intent', 'keep-hash-wish', 'KeepGiver1111111111111111111111111111', 20000000, 'KeepWallet111111111111111111111111111', 'worldsecretsanta:v1:keep-hash-wish:keep-hash-intent', now())`,
    );
    await db.exec(await readFile("migrations/006_payment_blockhash.sql", "utf8"));
    const intent = await db.query<{ last_valid_block_height: string | number | null }>(
      "select last_valid_block_height from gift_intents where id = 'keep-hash-intent'",
    );
    expect(intent.rows[0]?.last_valid_block_height).toBeNull();
    await db.close();
  });

  it("records a Toys for Tots donation through the same verify path", async () => {
    const giver = wallet();
    const intent = await createGiftIntent({
      wishId: "charity-toys-for-tots",
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    if (!("intentId" in intent)) throw new Error(intent.error);
    const signature = "toys-verify-sig";
    const tx = chainTx({
      signature,
      signers: [giver],
      transfers: [{ from: giver, to: intent.recipient, lamports: intent.lamports }],
      memos: [intent.memo],
    });
    setChainClientForTests(mockChain({ tx }));
    const response = await verifyGift(
      await signedRequest(giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: intent.intentId,
        signature,
      }),
    );
    expect(response.status).toBe(200);
  });
});
