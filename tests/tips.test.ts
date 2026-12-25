import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";
import { sql } from "../src/lib/db";
import { leaderboard } from "../src/lib/leaderboard";
import { verifyPayment, verifyTip } from "../src/lib/payment";
import { percentTipLamports, percentTipOffered, quoteTip, tipWalletForGift } from "../src/lib/tips";
import { applyVerifiedGift, createGiftIntent, createPersonalWish, getWish } from "../src/lib/wishes";

const tipWallet = Keypair.generate().publicKey.toBase58();

afterEach(() => {
  delete process.env.PROJECT_TIP_WALLET;
});

describe("optional workshop tips", () => {
  it("quotes 5%, 10%, and custom tips and refuses unsafe amounts", () => {
    process.env.PROJECT_TIP_WALLET = tipWallet;
    expect(quoteTip({ giftLamports: 100_000_000, choice: "none", tipWallet })).toEqual({
      tipLamports: 0,
      tipRecipient: null,
    });
    expect(quoteTip({ giftLamports: 100_000_000, choice: "5", tipWallet })).toEqual({
      tipLamports: 5_000_000,
      tipRecipient: tipWallet,
    });
    expect(quoteTip({ giftLamports: 100_000_000, choice: "10", tipWallet })).toEqual({
      tipLamports: 10_000_000,
      tipRecipient: tipWallet,
    });
    expect(quoteTip({ giftLamports: 100_000_000, choice: "custom", customSol: 0.02, tipWallet })).toEqual({
      tipLamports: 20_000_000,
      tipRecipient: tipWallet,
    });
    const tiny = quoteTip({ giftLamports: MIN_GIFT_LAMPORTS, choice: "5", tipWallet });
    expect("error" in tiny).toBe(true);
    expect(percentTipLamports(MIN_GIFT_LAMPORTS, 5)).toBe(500_000);
    expect(percentTipOffered(MIN_GIFT_LAMPORTS, 5)).toBe(false);
    expect(percentTipOffered(MIN_GIFT_LAMPORTS, 10)).toBe(true);
    expect(percentTipOffered(20_000_000, 5)).toBe(true);
    const huge = quoteTip({ giftLamports: 100_000_000, choice: "custom", customSol: 2, tipWallet });
    expect("error" in huge).toBe(true);
  });

  it("hides the tip wallet when it is unset, invalid, or the same as the giver or recipient", () => {
    const giver = Keypair.generate().publicKey.toBase58();
    const recipient = Keypair.generate().publicKey.toBase58();
    expect(tipWalletForGift({ giver, recipient })).toBeNull();
    process.env.PROJECT_TIP_WALLET = "not-a-wallet";
    expect(tipWalletForGift({ giver, recipient })).toBeNull();
    process.env.PROJECT_TIP_WALLET = giver;
    expect(tipWalletForGift({ giver, recipient })).toBeNull();
    process.env.PROJECT_TIP_WALLET = recipient;
    expect(tipWalletForGift({ giver, recipient })).toBeNull();
    process.env.PROJECT_TIP_WALLET = tipWallet;
    expect(tipWalletForGift({ giver, recipient })).toBe(tipWallet);
  });

  it("checks the gift and the tip separately and does not let a tip fund the wish", async () => {
    process.env.PROJECT_TIP_WALLET = tipWallet;
    const wisher = Keypair.generate().publicKey.toBase58();
    const giver = Keypair.generate().publicKey.toBase58();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A scarf for the late bus",
      amountLamports: 40_000_000,
      nickname: "Tip",
      countryCode: null,
    });
    expect("wish" in posted).toBe(true);
    if (!("wish" in posted)) return;

    const intent = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: giver,
      amountLamports: 40_000_000,
      giverCountry: null,
      tipChoice: "10",
    });
    expect("intentId" in intent).toBe(true);
    if (!("intentId" in intent)) return;
    expect(intent.lamports).toBe(40_000_000);
    expect(intent.tipLamports).toBe(4_000_000);
    expect(intent.tipRecipient).toBe(tipWallet);

    const giftOnly = verifyPayment(
      {
        signature: "tip-sig",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [
          { from: giver, to: wisher, lamports: 40_000_000 },
          { from: giver, to: tipWallet, lamports: 4_000_000 },
        ],
        memos: [intent.memo],
      },
      {
        signature: "tip-sig",
        sender: giver,
        recipient: wisher,
        lamports: 40_000_000,
        memo: intent.memo,
        signatureAlreadyUsed: false,
      },
    );
    expect(giftOnly).toEqual({ ok: true });

    const tipAsGift = verifyPayment(
      {
        signature: "tip-sig-bad",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [{ from: giver, to: tipWallet, lamports: 44_000_000 }],
        memos: [intent.memo],
      },
      {
        signature: "tip-sig-bad",
        sender: giver,
        recipient: wisher,
        lamports: 40_000_000,
        memo: intent.memo,
        signatureAlreadyUsed: false,
      },
    );
    expect(tipAsGift.ok).toBe(false);

    const wrongTip = verifyTip(
      {
        signature: "tip-sig",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [
          { from: giver, to: wisher, lamports: 40_000_000 },
          { from: giver, to: wisher, lamports: 4_000_000 },
        ],
        memos: [intent.memo],
      },
      { sender: giver, recipient: tipWallet, lamports: 4_000_000 },
    );
    expect(wrongTip.ok).toBe(false);

    const failed = verifyTip(
      {
        signature: "tip-fail",
        found: true,
        confirmed: true,
        success: false,
        signers: [giver],
        transfers: [],
        memos: [],
      },
      { sender: giver, recipient: tipWallet, lamports: 4_000_000 },
    );
    expect(failed.ok).toBe(false);

    const applied = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "tip-sig-record",
    });
    expect("error" in applied).toBe(false);
    const wish = await getWish(posted.wish.id);
    expect(Number(wish?.funded_lamports)).toBe(40_000_000);
    expect(wish?.status).toBe("granted");

    const tips = await sql<{ amount_lamports: string | number }>(
      "select amount_lamports from tips where gift_signature = 'tip-sig-record'",
    );
    expect(Number(tips[0]?.amount_lamports)).toBe(4_000_000);

    const board = await leaderboard({ period: "all", viewer: giver });
    const santas = board.boards.find((item) => item.id === "santas");
    const row = santas?.rows.find((item) => item.wallet === giver);
    expect(row?.amountLamports).toBe(40_000_000);
    expect(santas?.rows.some((item) => item.amountLamports === 44_000_000)).toBe(false);

    await sql("delete from tips where gift_signature = 'tip-sig-record'");
    await sql("delete from gifts where signature = 'tip-sig-record'");
    await sql("delete from wishes where id = $1", [posted.wish.id]);
  });

  it("does not add a tip to a charity donation, and keeps old gift rows through the migration", async () => {
    process.env.PROJECT_TIP_WALLET = tipWallet;
    const giver = Keypair.generate().publicKey.toBase58();
    const charity = await createGiftIntent({
      wishId: "charity-toys-for-tots",
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
      tipChoice: "10",
    });
    expect("intentId" in charity).toBe(true);
    if ("intentId" in charity) {
      expect(charity.tipLamports).toBe(0);
      expect(charity.tipRecipient).toBeNull();
    }

    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_auth_nonce_origin.sql", "utf8"));
    await db.exec(await readFile("migrations/003_leaderboard_charities.sql", "utf8"));
    await db.query(
      `insert into wishes (id, kind, wallet, body, amount_lamports, status)
       values ('keep-tip-wish', 'personal', 'KeepWallet111111111111111111111111111', 'Please keep this gift', 20000000, 'open')`,
    );
    await db.query(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature)
       values ('keep-tip-gift', 'keep-tip-wish', 'KeepGiver1111111111111111111111111111', 'KeepWallet111111111111111111111111111', 20000000, 'keep-tip-sig')`,
    );
    await db.exec(await readFile("migrations/004_optional_tips.sql", "utf8"));
    const gift = await db.query<{ signature: string }>("select signature from gifts where id = 'keep-tip-gift'");
    const tips = await db.query<{ count: number }>("select count(*)::int as count from tips");
    expect(gift.rows[0]?.signature).toBe("keep-tip-sig");
    expect(Number(tips.rows[0]?.count)).toBe(0);
    await db.close();
  });
});
