import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { MIN_GIFT_LAMPORTS, TOYS_FOR_TOTS_SOL_ADDRESS, TOYS_FOR_TOTS_WISH_ID } from "../src/lib/config";
import { sql } from "../src/lib/db";
import { leaderboard, setLeaderboardHidden } from "../src/lib/leaderboard";
import { verifyPayment } from "../src/lib/payment";
import {
  applyVerifiedGift,
  charityDonationReady,
  createGiftIntent,
  createPersonalWish,
  freeWishesLeft,
} from "../src/lib/wishes";

const createdWallets: string[] = [];

function wallet(): string {
  const value = Keypair.generate().publicKey.toBase58();
  createdWallets.push(value);
  return value;
}

async function insertGift(input: {
  id: string;
  wishId: string;
  giver: string;
  recipient: string;
  lamports: number;
  signature: string;
  createdAt?: string;
}) {
  await sql(
    `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, created_at)
     values ($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz, now()))`,
    [
      input.id,
      input.wishId,
      input.giver,
      input.recipient,
      input.lamports,
      input.signature,
      input.createdAt ?? null,
    ],
  );
}

afterEach(async () => {
  await sql("delete from gifts where id like 'lb-%'");
  await sql("delete from wishes where id like 'lb-%'");
  await sql("delete from gift_intents where wish_id like 'lb-%' or id like 'lb-%'");
  await sql("delete from leaderboard_wallet_exclusions");
  await sql("update gifts set excluded_from_leaderboard = false where id like 'lb-%'");
  if (createdWallets.length > 0) {
    await sql("update wallet_state set hidden_from_leaderboard = false where wallet = any($1::text[])", [
      createdWallets,
    ]);
  }
  await sql("delete from app_kv where name = 'charity_toys_for_tots_enabled'");
  delete process.env.CHARITY_TOYS_FOR_TOTS_ENABLED;
});

describe("leaderboard and free wishes", () => {
  it("ranks verified gifts, breaks ties by the earlier gift, and ignores unsafe rows", async () => {
    const early = wallet();
    const late = wallet();
    const self = wallet();
    const hidden = wallet();
    const excluded = wallet();
    const charityGiver = wallet();
    const wisher = wallet();

    await sql(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, nickname, status)
       values
         ('lb-wish-a', 'personal', $1, 'A winter coat for school', 50000000, 50000000, 'Early', 'granted'),
         ('lb-wish-b', 'personal', $1, 'Boots for the night bus', 50000000, 20000000, 'Late', 'open'),
         ('lb-wish-self', 'personal', $2, 'A lamp for evening study', 20000000, 20000000, 'Self', 'granted')`,
      [wisher, self],
    );

    await insertGift({
      id: "lb-gift-early",
      wishId: "lb-wish-a",
      giver: early,
      recipient: wisher,
      lamports: 40_000_000,
      signature: "lb-sig-early",
      createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await insertGift({
      id: "lb-gift-late",
      wishId: "lb-wish-b",
      giver: late,
      recipient: wisher,
      lamports: 40_000_000,
      signature: "lb-sig-late",
      createdAt: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await insertGift({
      id: "lb-gift-self",
      wishId: "lb-wish-self",
      giver: self,
      recipient: self,
      lamports: 90_000_000,
      signature: "lb-sig-self",
    });
    await insertGift({
      id: "lb-gift-hidden",
      wishId: "lb-wish-b",
      giver: hidden,
      recipient: wisher,
      lamports: 80_000_000,
      signature: "lb-sig-hidden",
    });
    await insertGift({
      id: "lb-gift-excluded",
      wishId: "lb-wish-b",
      giver: excluded,
      recipient: wisher,
      lamports: 70_000_000,
      signature: "lb-sig-excluded",
    });
    await insertGift({
      id: "lb-gift-charity",
      wishId: TOYS_FOR_TOTS_WISH_ID,
      giver: charityGiver,
      recipient: TOYS_FOR_TOTS_SOL_ADDRESS,
      lamports: 60_000_000,
      signature: "lb-sig-charity",
    });
    await insertGift({
      id: "local-preview-lb",
      wishId: "lb-wish-b",
      giver: wallet(),
      recipient: wisher,
      lamports: 99_000_000,
      signature: "local-preview-sig",
    });
    await sql(
      `insert into gift_intents (id, wish_id, giver_wallet, amount_lamports, recipient, memo, expires_at)
       values ('lb-intent-open', 'lb-wish-b', $1, 15000000, $2, 'memo', now() + interval '1 hour')`,
      [wallet(), wisher],
    );

    await setLeaderboardHidden(hidden, true);
    await sql("update gifts set excluded_from_leaderboard = true where id = 'lb-gift-excluded'");
    await sql(
      "insert into leaderboard_wallet_exclusions (wallet, reason) values ($1, 'test') on conflict do nothing",
      [excluded],
    );

    const board = await leaderboard({ period: "all", viewer: early });
    const generous = board.boards.find((item) => item.id === "generous")!;
    const santas = board.boards.find((item) => item.id === "santas")!;
    const charity = board.boards.find((item) => item.id === "charity")!;

    expect(generous.rows.map((row) => row.wallet)).toEqual([early, late]);
    expect(generous.rows[0]?.amountLamports).toBe(40_000_000);
    expect(generous.rows[0]?.signature).toBe("lb-sig-early");
    expect(generous.rows[0]?.you).toBe(true);
    expect(generous.you?.rank).toBe(1);
    expect(santas.rows.some((row) => row.wallet === self)).toBe(false);
    expect(santas.rows.some((row) => row.wallet === hidden)).toBe(false);
    expect(santas.rows.some((row) => row.wallet === excluded)).toBe(false);
    expect(santas.rows.some((row) => row.amountLamports === 99_000_000)).toBe(false);
    expect(santas.rows.some((row) => row.wallet === charityGiver)).toBe(false);
    expect(charity.rows.map((row) => row.wallet)).toEqual([charityGiver]);
    expect(charity.rows[0]?.amountLamports).toBe(60_000_000);

    const weekGiver = wallet();
    await insertGift({
      id: "lb-gift-week",
      wishId: "lb-wish-b",
      giver: weekGiver,
      recipient: wisher,
      lamports: 15_000_000,
      signature: "lb-sig-week",
      createdAt: new Date().toISOString(),
    });
    const week = await leaderboard({ period: "week", viewer: null });
    const weekSantas = week.boards.find((item) => item.id === "santas")!;
    expect(weekSantas.rows.some((row) => row.wallet === early || row.wallet === late)).toBe(false);
    expect(weekSantas.rows.some((row) => row.wallet === weekGiver)).toBe(true);
    const weekCharity = week.boards.find((item) => item.id === "charity")!;
    expect(weekCharity.rows.some((row) => row.wallet === charityGiver)).toBe(true);

    const failed = verifyPayment(
      {
        signature: "lb-failed",
        found: true,
        confirmed: true,
        success: false,
        signers: [early],
        transfers: [{ from: early, to: wisher, lamports: MIN_GIFT_LAMPORTS }],
        memos: ["worldsecretsanta:v1:lb-wish-b:gift"],
      },
      {
        signature: "lb-failed",
        sender: early,
        recipient: wisher,
        lamports: MIN_GIFT_LAMPORTS,
        memo: "worldsecretsanta:v1:lb-wish-b:gift",
        signatureAlreadyUsed: false,
      },
    );
    expect(failed.ok).toBe(false);
    const unverified = verifyPayment(
      {
        signature: "lb-missing",
        found: false,
        confirmed: false,
        success: false,
        signers: [],
        transfers: [],
        memos: [],
      },
      {
        signature: "lb-missing",
        sender: early,
        recipient: wisher,
        lamports: MIN_GIFT_LAMPORTS,
        memo: "memo",
        signatureAlreadyUsed: false,
      },
    );
    expect(unverified.ok).toBe(false);
  });

  it("counts a wish only when one wallet fully funded it", async () => {
    const sole = wallet();
    const partialA = wallet();
    const partialB = wallet();
    const wisher = wallet();
    await sql(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, status)
       values
         ('lb-sole', 'personal', $1, 'A fully funded violin bow', 30000000, 30000000, 'granted'),
         ('lb-split', 'personal', $1, 'A wish funded by two Santas', 30000000, 30000000, 'granted')`,
      [wisher],
    );
    await insertGift({
      id: "lb-sole-gift",
      wishId: "lb-sole",
      giver: sole,
      recipient: wisher,
      lamports: 30_000_000,
      signature: "lb-sig-sole",
    });
    await insertGift({
      id: "lb-split-a",
      wishId: "lb-split",
      giver: partialA,
      recipient: wisher,
      lamports: 10_000_000,
      signature: "lb-sig-split-a",
    });
    await insertGift({
      id: "lb-split-b",
      wishId: "lb-split",
      giver: partialB,
      recipient: wisher,
      lamports: 20_000_000,
      signature: "lb-sig-split-b",
    });
    const board = await leaderboard({ period: "all", viewer: null });
    const granted = board.boards.find((item) => item.id === "granted")!;
    expect(granted.rows.find((row) => row.wallet === sole)?.count).toBe(1);
    expect(granted.rows.some((row) => row.wallet === partialA || row.wallet === partialB)).toBe(false);
  });

  it("does not count the same signature twice", async () => {
    const giver = wallet();
    const wisher = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "Need a bus pass this month",
      amountLamports: 20_000_000,
      nickname: "Bus",
      countryCode: null,
    });
    expect("wish" in posted).toBe(true);
    if (!("wish" in posted)) return;
    const intent = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: giver,
      amountLamports: 20_000_000,
      giverCountry: null,
    });
    expect("intentId" in intent).toBe(true);
    if (!("intentId" in intent)) return;
    const first = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "lb-dup-sig",
    });
    expect("error" in first).toBe(false);
    const second = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "lb-dup-sig",
    });
    expect("error" in second).toBe(false);
    const rows = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where signature = 'lb-dup-sig'",
    );
    expect(rows[0]?.count).toBe(1);
    await sql("delete from gifts where signature = 'lb-dup-sig'");
    await sql("delete from wishes where id = $1", [posted.wish.id]);
  });

  it("lets only one wallet claim the last free wish", async () => {
    const before = await sql<{ claimed: number }>("select claimed from free_wish_quota where id = 1");
    const claimedBefore = Number(before[0]?.claimed ?? 0);
    await sql("update free_wish_quota set claimed = 99 where id = 1");
    const wallets = Array.from({ length: 8 }, () => wallet());
    const results = await Promise.all(
      wallets.map((item, index) =>
        createPersonalWish({
          wallet: item,
          text: `Free wish race number ${index} please`,
          amountLamports: 20_000_000,
          nickname: null,
          countryCode: null,
        }),
      ),
    );
    const wins = results.filter((result) => "wish" in result);
    expect(wins).toHaveLength(1);
    expect(await freeWishesLeft()).toBe(0);
    const again = await createPersonalWish({
      wallet: wallets[0]!,
      text: "Same wallet tries the free wish twice",
      amountLamports: 20_000_000,
      nickname: null,
      countryCode: null,
    });
    expect("error" in again).toBe(true);

    const same = wallet();
    await sql("update free_wish_quota set claimed = 50 where id = 1");
    const twins = await Promise.all([
      createPersonalWish({
        wallet: same,
        text: "Same wallet posts the free wish twice",
        amountLamports: 20_000_000,
        nickname: null,
        countryCode: null,
      }),
      createPersonalWish({
        wallet: same,
        text: "Same wallet posts the free wish again",
        amountLamports: 20_000_000,
        nickname: null,
        countryCode: null,
      }),
    ]);
    expect(twins.filter((result) => "wish" in result)).toHaveLength(1);
    for (const result of twins) {
      if ("wish" in result) await sql("delete from wishes where id = $1", [result.wish.id]);
    }
    await sql("update wallet_state set free_wish_used = false where wallet = $1", [same]);

    for (const result of wins) {
      if ("wish" in result) await sql("delete from wishes where id = $1", [result.wish.id]);
    }
    await sql("update free_wish_quota set claimed = $1 where id = 1", [claimedBefore]);
    for (const item of wallets) {
      await sql("update wallet_state set free_wish_used = false where wallet = $1", [item]);
    }
  });

  it("refuses a Toys for Tots payment to the wrong recipient and honors the pause switch", async () => {
    const giver = wallet();
    const ready = await charityDonationReady(TOYS_FOR_TOTS_WISH_ID);
    expect(ready.ready).toBe(true);
    expect(ready.reusableAddress).toBe(TOYS_FOR_TOTS_SOL_ADDRESS);
    const intent = await createGiftIntent({
      wishId: TOYS_FOR_TOTS_WISH_ID,
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    expect("intentId" in intent).toBe(true);
    if (!("intentId" in intent)) return;
    expect(intent.recipient).toBe(TOYS_FOR_TOTS_SOL_ADDRESS);
    const other = wallet();
    const mismatch = verifyPayment(
      {
        signature: "tft-bad",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [{ from: giver, to: other, lamports: intent.lamports }],
        memos: [intent.memo],
      },
      {
        signature: "tft-bad",
        sender: giver,
        recipient: intent.recipient,
        lamports: intent.lamports,
        memo: intent.memo,
        signatureAlreadyUsed: false,
      },
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.reason).toMatch(/recipient/i);

    process.env.CHARITY_TOYS_FOR_TOTS_ENABLED = "off";
    const paused = await charityDonationReady(TOYS_FOR_TOTS_WISH_ID);
    expect(paused.ready).toBe(false);
    const blocked = await createGiftIntent({
      wishId: TOYS_FOR_TOTS_WISH_ID,
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    expect("error" in blocked).toBe(true);
    delete process.env.CHARITY_TOYS_FOR_TOTS_ENABLED;

    await sql(
      `insert into app_kv (name, value) values ('charity_toys_for_tots_enabled', 'off')
       on conflict (name) do update set value = 'off'`,
    );
    const adminPaused = await charityDonationReady(TOYS_FOR_TOTS_WISH_ID);
    expect(adminPaused.ready).toBe(false);

    process.env.TGB_API_LOGIN = "test-login";
    process.env.TGB_API_PASSWORD = "test-password";
    process.env.TGB_ORGANIZATION_ID = "42";
    const linked = await charityDonationReady("charity-make-a-wish");
    expect(linked.ready).toBe(false);
    delete process.env.TGB_API_LOGIN;
    delete process.env.TGB_API_PASSWORD;
    delete process.env.TGB_ORGANIZATION_ID;
  });

  it("keeps existing rows when the additive migration runs", async () => {
    const db = new PGlite();
    await db.exec(await readFile("migrations/001_init.sql", "utf8"));
    await db.exec(await readFile("migrations/002_auth_nonce_origin.sql", "utf8"));
    await db.query(
      `insert into wishes (id, kind, wallet, body, amount_lamports, used_free_slot, status)
       values ('keep-wish', 'personal', 'KeepWallet111111111111111111111111111', 'Please keep this letter', 20000000, true, 'open')`,
    );
    await db.query(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature)
       values ('keep-gift', 'keep-wish', 'KeepGiver1111111111111111111111111111', 'KeepWallet111111111111111111111111111', 20000000, 'keep-sig')`,
    );
    await db.exec(await readFile("migrations/003_leaderboard_charities.sql", "utf8"));
    const wish = await db.query<{ body: string; used_free_slot: boolean }>(
      "select body, used_free_slot from wishes where id = 'keep-wish'",
    );
    const gift = await db.query<{ signature: string; excluded_from_leaderboard: boolean }>(
      "select signature, excluded_from_leaderboard from gifts where id = 'keep-gift'",
    );
    const quota = await db.query<{ claimed: number }>("select claimed from free_wish_quota where id = 1");
    const toys = await db.query<{ deposit_address: string }>(
      "select deposit_address from charity_addresses where wish_id = 'charity-toys-for-tots'",
    );
    expect(wish.rows[0]?.body).toBe("Please keep this letter");
    expect(wish.rows[0]?.used_free_slot).toBe(true);
    expect(gift.rows[0]?.signature).toBe("keep-sig");
    expect(gift.rows[0]?.excluded_from_leaderboard).toBe(false);
    expect(Number(quota.rows[0]?.claimed)).toBe(1);
    expect(toys.rows[0]?.deposit_address).toBe(TOYS_FOR_TOTS_SOL_ADDRESS);
    await db.close();
  });
});
