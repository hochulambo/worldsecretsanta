import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";
import { createSession } from "../src/lib/auth";
import { setChainClientForTests, type ChainClient, type MemoSearchResult } from "../src/lib/chain";
import { sql } from "../src/lib/db";
import { verifyAndRecordGift } from "../src/lib/gift-record";
import { POST as recoverGift } from "../src/app/api/gifts/recover/route";
import { POST as verifyGift } from "../src/app/api/gifts/verify/route";
import { verifyPayment, verifyProjectFee, type ChainTransaction } from "../src/lib/payment";
import {
  projectFeeEnabled,
  projectFeeLamports,
  quoteProjectFee,
  setFeeLandReaderForTests,
} from "../src/lib/project-fee";
import {
  applyVerifiedGift,
  createGiftIntent,
  createPersonalWish,
  getWish,
  projectFeeCollectedLamports,
} from "../src/lib/wishes";

const feeWallet = "3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp";

afterEach(() => {
  delete process.env.PROJECT_FEE_WALLET;
  delete process.env.PROJECT_FEE_PERCENT;
  delete process.env.PROJECT_TIP_WALLET;
  setFeeLandReaderForTests(null);
  setChainClientForTests(null);
});

function wallet(): string {
  return Keypair.generate().publicKey.toBase58();
}

function fundedDestination() {
  setFeeLandReaderForTests(async () => ({ lamports: 890_881, rentLamports: 329_600 }));
}

async function openWish(amount = 40_000_000) {
  const wisher = wallet();
  const giver = wallet();
  const posted = await createPersonalWish({
    wallet: wisher,
    text: "A warm hat for the project fee test",
    amountLamports: amount,
    nickname: "Fee",
    countryCode: null,
  });
  if (!("wish" in posted)) throw new Error("wish");
  return { wisher, giver, wishId: posted.wish.id };
}

function chainTx(overrides: Partial<ChainTransaction>): ChainTransaction {
  return {
    signature: "fee-sig",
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

function mockChain(tx: ChainTransaction, search?: MemoSearchResult): ChainClient {
  return {
    async getTransaction() {
      return tx;
    },
    async findMemoPayment() {
      return search ?? { outcome: "found", tx };
    },
    async getBlockHeight() {
      return 80;
    },
    async getLatestBlockhash() {
      return { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 };
    },
  };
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

async function feeIntent(amount = 20_000_000) {
  process.env.PROJECT_FEE_WALLET = feeWallet;
  process.env.PROJECT_FEE_PERCENT = "5";
  fundedDestination();
  const opened = await openWish(amount);
  const intent = await createGiftIntent({
    wishId: opened.wishId,
    giverWallet: opened.giver,
    amountLamports: amount,
    giverCountry: null,
  });
  if (!("intentId" in intent)) throw new Error("intent");
  return { ...opened, intent };
}

describe("project fee", () => {
  it("rounds the fee in whole lamports and keeps the small minimum gift fee", () => {
    expect(projectFeeLamports(1_000_000_000, 5)).toBe(50_000_000);
    expect(projectFeeLamports(10_000_000, 5)).toBe(500_000);
    expect(projectFeeLamports(10_000_001, 5)).toBe(500_000);
    expect(projectFeeLamports(10_000_010, 5)).toBe(500_001);
  });

  it("turns the fee off when the wallet or percent is missing, invalid, or zero", async () => {
    const giver = wallet();
    const recipient = wallet();
    expect(projectFeeEnabled()).toBe(false);
    process.env.PROJECT_FEE_WALLET = "not-a-wallet";
    process.env.PROJECT_FEE_PERCENT = "5";
    expect(projectFeeEnabled()).toBe(false);
    process.env.PROJECT_FEE_WALLET = feeWallet;
    process.env.PROJECT_FEE_PERCENT = "11";
    expect(projectFeeEnabled()).toBe(false);
    process.env.PROJECT_FEE_PERCENT = "nope";
    expect(projectFeeEnabled()).toBe(false);
    process.env.PROJECT_FEE_PERCENT = "0";
    expect(projectFeeEnabled()).toBe(false);
    process.env.PROJECT_FEE_PERCENT = "5";
    expect(projectFeeEnabled()).toBe(true);
    fundedDestination();
    const quoted = await quoteProjectFee({
      giftLamports: MIN_GIFT_LAMPORTS,
      giver,
      recipient,
      charity: false,
    });
    expect(quoted.feeLamports).toBe(500_000);
  });

  it("charges no fee on charity, or when the giver or recipient is the project wallet", async () => {
    process.env.PROJECT_FEE_WALLET = feeWallet;
    process.env.PROJECT_FEE_PERCENT = "5";
    fundedDestination();
    const giver = wallet();
    const recipient = wallet();
    expect(
      await quoteProjectFee({
        giftLamports: MIN_GIFT_LAMPORTS,
        giver,
        recipient,
        charity: true,
      }),
    ).toEqual({ feeLamports: 0, feeRecipient: null, feePercent: 0 });
    expect(
      (await quoteProjectFee({ giftLamports: MIN_GIFT_LAMPORTS, giver: feeWallet, recipient, charity: false }))
        .feeLamports,
    ).toBe(0);
    expect(
      (await quoteProjectFee({ giftLamports: MIN_GIFT_LAMPORTS, giver, recipient: feeWallet, charity: false }))
        .feeLamports,
    ).toBe(0);

    const charity = await createGiftIntent({
      wishId: "charity-toys-for-tots",
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    expect("intentId" in charity).toBe(true);
    if ("intentId" in charity) expect(charity.feeLamports).toBe(0);
  });

  it("stores the fee on the intent and ignores a later settings change", async () => {
    process.env.PROJECT_FEE_WALLET = feeWallet;
    process.env.PROJECT_FEE_PERCENT = "5";
    process.env.PROJECT_TIP_WALLET = wallet();
    fundedDestination();
    const opened = await openWish();
    const intent = await createGiftIntent({
      wishId: opened.wishId,
      giverWallet: opened.giver,
      amountLamports: 20_000_000,
      giverCountry: null,
      tipChoice: "10",
    });
    expect("intentId" in intent).toBe(true);
    if (!("intentId" in intent)) return;
    expect(intent.feeLamports).toBe(1_000_000);
    expect(intent.feeRecipient).toBe(feeWallet);
    expect(intent.tipLamports).toBe(0);
    process.env.PROJECT_FEE_PERCENT = "8";
    const stored = await sql<{ fee_lamports: string | number; fee_recipient: string }>(
      "select fee_lamports, fee_recipient from gift_intents where id = $1",
      [intent.intentId],
    );
    expect(Number(stored[0]?.fee_lamports)).toBe(1_000_000);
    expect(stored[0]?.fee_recipient).toBe(feeWallet);
  });

  it("checks the fee separately and never lets a fee transfer satisfy the gift", async () => {
    process.env.PROJECT_FEE_WALLET = feeWallet;
    fundedDestination();
    const opened = await openWish(20_000_000);
    const intent = await createGiftIntent({
      wishId: opened.wishId,
      giverWallet: opened.giver,
      amountLamports: 20_000_000,
      giverCountry: null,
    });
    if (!("intentId" in intent)) throw new Error("intent");
    const giftOnly = chainTx({
      signature: "fee-missing",
      signers: [opened.giver],
      transfers: [{ from: opened.giver, to: intent.recipient, lamports: intent.lamports }],
      memos: [intent.memo],
    });
    const feeOnly = chainTx({
      signature: "fee-only",
      signers: [opened.giver],
      transfers: [{ from: opened.giver, to: feeWallet, lamports: intent.feeLamports }],
      memos: [intent.memo],
    });
    expect(
      verifyPayment(feeOnly, {
        signature: "fee-only",
        sender: opened.giver,
        recipient: intent.recipient,
        lamports: intent.lamports,
        memo: intent.memo,
        signatureAlreadyUsed: false,
      }).ok,
    ).toBe(false);
    expect(
      verifyProjectFee(giftOnly, {
        sender: opened.giver,
        recipient: feeWallet,
        lamports: intent.feeLamports,
      }).ok,
    ).toBe(false);

    const intentRow = (await sql<Parameters<typeof verifyAndRecordGift>[0]["intent"]>(
      "select * from gift_intents where id = $1",
      [intent.intentId],
    ))[0]!;
    setChainClientForTests(mockChain(giftOnly));
    const missing = await verifyAndRecordGift({
      intent: intentRow,
      giverWallet: opened.giver,
      signature: "fee-missing",
      tx: giftOnly,
    });
    expect(missing.ok).toBe(true);
    const fees = await sql<{ count: number }>(
      "select count(*)::int as count from project_fees where gift_signature = $1",
      ["fee-missing"],
    );
    expect(fees[0]?.count).toBe(0);
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(20_000_000);

    const second = await openWish(20_000_000);
    const secondIntent = await createGiftIntent({
      wishId: second.wishId,
      giverWallet: second.giver,
      amountLamports: 20_000_000,
      giverCountry: null,
    });
    if (!("intentId" in secondIntent)) throw new Error("intent");
    const secondRow = (await sql<Parameters<typeof verifyAndRecordGift>[0]["intent"]>(
      "select * from gift_intents where id = $1",
      [secondIntent.intentId],
    ))[0]!;
    const wrongForSecond = chainTx({
      signature: "fee-wrong",
      signers: [second.giver],
      transfers: [
        { from: second.giver, to: secondIntent.recipient, lamports: secondIntent.lamports },
        { from: second.giver, to: feeWallet, lamports: secondIntent.feeLamports - 1 },
      ],
      memos: [secondIntent.memo],
    });
    setChainClientForTests(mockChain(wrongForSecond));
    const wrong = await verifyAndRecordGift({
      intent: secondRow,
      giverWallet: second.giver,
      signature: "fee-wrong",
      tx: wrongForSecond,
    });
    expect(wrong.ok).toBe(true);
    const wrongFees = await sql<{ count: number }>(
      "select count(*)::int as count from project_fees where gift_signature = $1",
      ["fee-wrong"],
    );
    expect(wrongFees[0]?.count).toBe(0);
  });

  it("counts only the gift toward wish progress and sums verified fees", async () => {
    process.env.PROJECT_FEE_WALLET = feeWallet;
    fundedDestination();
    const before = await projectFeeCollectedLamports();
    const opened = await openWish(40_000_000);
    const first = await createGiftIntent({
      wishId: opened.wishId,
      giverWallet: opened.giver,
      amountLamports: 10_000_000,
      giverCountry: null,
    });
    if (!("intentId" in first)) throw new Error("intent");
    expect(first.feeLamports).toBe(500_000);
    const recorded = await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: opened.giver,
      signature: "partial-fee-sig",
      recordFee: true,
    });
    expect("error" in recorded).toBe(false);
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(10_000_000);
    expect(wish?.status).toBe("open");
    expect(Number(await projectFeeCollectedLamports())).toBe(Number(before) + 500_000);

    const secondGiver = wallet();
    const second = await createGiftIntent({
      wishId: opened.wishId,
      giverWallet: secondGiver,
      amountLamports: 30_000_000,
      giverCountry: null,
    });
    if (!("intentId" in second)) throw new Error("intent");
    await applyVerifiedGift({
      intentId: second.intentId,
      giverWallet: secondGiver,
      signature: "rest-fee-sig",
      recordFee: true,
    });
    const granted = await getWish(opened.wishId);
    expect(Number(granted?.funded_lamports)).toBe(40_000_000);
    expect(granted?.status).toBe("granted");
    expect(Number(await projectFeeCollectedLamports())).toBe(Number(before) + 2_000_000);
  });

  it("skips a fee that cannot land on an emptied wallet and still keeps a fee that can", async () => {
    process.env.PROJECT_FEE_WALLET = feeWallet;
    process.env.PROJECT_FEE_PERCENT = "1";
    setFeeLandReaderForTests(async () => ({ lamports: 0, rentLamports: 329_600 }));
    const small = await quoteProjectFee({
      giftLamports: MIN_GIFT_LAMPORTS,
      giver: wallet(),
      recipient: wallet(),
      charity: false,
    });
    expect(small.feeLamports).toBe(0);
    process.env.PROJECT_FEE_PERCENT = "5";
    const enough = await quoteProjectFee({
      giftLamports: MIN_GIFT_LAMPORTS,
      giver: wallet(),
      recipient: wallet(),
      charity: false,
    });
    expect(enough.feeLamports).toBe(500_000);
  });

  it("records a memo-found gift without a fee and does not offer another payment", async () => {
    const opened = await feeIntent();
    await sql("update gift_intents set last_valid_block_height = 40 where id = $1", [opened.intent.intentId]);
    const before = await projectFeeCollectedLamports();
    const tx = chainTx({
      signature: "memo-no-fee",
      signers: [opened.giver],
      transfers: [{ from: opened.giver, to: opened.intent.recipient, lamports: opened.intent.lamports }],
      memos: [opened.intent.memo],
    });
    setChainClientForTests(mockChain(tx));
    const response = await recoverGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: opened.intent.intentId,
        signature: null,
      }),
    );
    const body = (await response.json()) as { status?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("recorded");
    expect(body.status).not.toBe("retryAllowed");
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(opened.intent.lamports);
    expect(await projectFeeCollectedLamports()).toBe(before);
    const fees = await sql<{ count: number }>(
      "select count(*)::int as count from project_fees where gift_signature = $1",
      ["memo-no-fee"],
    );
    expect(fees[0]?.count).toBe(0);
  });

  it("records a signature-found gift without a fee and does not offer another payment", async () => {
    const opened = await feeIntent();
    await sql("update gift_intents set last_valid_block_height = 40 where id = $1", [opened.intent.intentId]);
    const before = await projectFeeCollectedLamports();
    const tx = chainTx({
      signature: "sig-no-fee",
      signers: [opened.giver],
      transfers: [{ from: opened.giver, to: opened.intent.recipient, lamports: opened.intent.lamports }],
      memos: [opened.intent.memo],
    });
    setChainClientForTests(mockChain(tx, { outcome: "notFound" }));
    const response = await recoverGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: opened.intent.intentId,
        signature: "sig-no-fee",
      }),
    );
    const body = (await response.json()) as { status?: string };
    expect(response.status).toBe(200);
    expect(body.status).toBe("recorded");
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(opened.intent.lamports);
    expect(await projectFeeCollectedLamports()).toBe(before);
    const again = await verifyGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: opened.intent.intentId,
        signature: "sig-no-fee",
      }),
    );
    expect(again.status).toBe(200);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where signature = $1",
      ["sig-no-fee"],
    );
    expect(gifts[0]?.count).toBe(1);
    expect(await projectFeeCollectedLamports()).toBe(before);
  });

  it("does not double-count a gift or fee when verify is repeated", async () => {
    const opened = await feeIntent();
    const tx = chainTx({
      signature: "fee-once",
      signers: [opened.giver],
      transfers: [
        { from: opened.giver, to: opened.intent.recipient, lamports: opened.intent.lamports },
        { from: opened.giver, to: feeWallet, lamports: opened.intent.feeLamports },
      ],
      memos: [opened.intent.memo],
    });
    setChainClientForTests(mockChain(tx));
    const before = await projectFeeCollectedLamports();
    const first = await verifyGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: opened.intent.intentId,
        signature: "fee-once",
      }),
    );
    expect(first.status).toBe(200);
    const second = await verifyGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/verify", {
        intentId: opened.intent.intentId,
        signature: "fee-once",
      }),
    );
    expect(second.status).toBe(200);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where signature = $1",
      ["fee-once"],
    );
    const fees = await sql<{ count: number }>(
      "select count(*)::int as count from project_fees where gift_signature = $1",
      ["fee-once"],
    );
    expect(gifts[0]?.count).toBe(1);
    expect(fees[0]?.count).toBe(1);
    expect(Number(await projectFeeCollectedLamports())).toBe(Number(before) + opened.intent.feeLamports);
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(opened.intent.lamports);
  });

  it("does not record a wrong gift amount and does not allow a retry", async () => {
    const opened = await feeIntent();
    await sql("update gift_intents set last_valid_block_height = 40 where id = $1", [opened.intent.intentId]);
    const tx = chainTx({
      signature: "wrong-amount",
      signers: [opened.giver],
      transfers: [
        { from: opened.giver, to: opened.intent.recipient, lamports: opened.intent.lamports - 1 },
        { from: opened.giver, to: feeWallet, lamports: opened.intent.feeLamports },
      ],
      memos: [opened.intent.memo],
    });
    setChainClientForTests(mockChain(tx));
    const response = await recoverGift(
      await signedRequest(opened.giver, "http://127.0.0.1:3000/api/gifts/recover", {
        intentId: opened.intent.intentId,
        signature: "wrong-amount",
      }),
    );
    const body = (await response.json()) as { status?: string; error?: string };
    expect(body.status).not.toBe("retryAllowed");
    expect(body.status).not.toBe("recorded");
    const wish = await getWish(opened.wishId);
    expect(Number(wish?.funded_lamports)).toBe(0);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where wish_id = $1",
      [opened.wishId],
    );
    expect(gifts[0]?.count).toBe(0);
  });

  it("keeps the fee transfer in the site gift transaction", () => {
    const source = readFileSync("src/components/gift-panel.tsx", "utf8");
    expect(source).toMatch(/feeLamports > 0 && feeRecipient/);
    expect(source).toMatch(/lamports: feeLamports/);
  });

  it("keeps existing rows when the fee migration runs", async () => {
    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_auth_nonce_origin.sql", "utf8"));
    await db.exec(await readFile("migrations/003_leaderboard_charities.sql", "utf8"));
    await db.exec(await readFile("migrations/004_optional_tips.sql", "utf8"));
    await db.query(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, status)
       values ('keep-fee-wish', 'personal', 'KeepWallet111111111111111111111111111', 'Please keep this gift', 20000000, 20000000, 'granted')`,
    );
    await db.query(
      `insert into gift_intents (id, wish_id, giver_wallet, amount_lamports, recipient, memo, expires_at)
       values ('keep-fee-intent', 'keep-fee-wish', 'KeepGiver1111111111111111111111111111', 20000000, 'KeepWallet111111111111111111111111111', 'worldsecretsanta:v1:keep-fee-wish:keep-fee-intent', now())`,
    );
    await db.query(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature)
       values ('keep-fee-gift', 'keep-fee-wish', 'KeepGiver1111111111111111111111111111', 'KeepWallet111111111111111111111111111', 20000000, 'keep-fee-sig')`,
    );
    await db.exec(await readFile("migrations/005_project_fee.sql", "utf8"));
    const intent = await db.query<{ fee_lamports: string | number; signature: string }>(
      "select fee_lamports from gift_intents where id = 'keep-fee-intent'",
    );
    const gift = await db.query<{ signature: string }>("select signature from gifts where id = 'keep-fee-gift'");
    const fees = await db.query<{ count: number }>("select count(*)::int as count from project_fees");
    expect(Number(intent.rows[0]?.fee_lamports)).toBe(0);
    expect(gift.rows[0]?.signature).toBe("keep-fee-sig");
    expect(Number(fees.rows[0]?.count)).toBe(0);
    await db.close();
  });
});
