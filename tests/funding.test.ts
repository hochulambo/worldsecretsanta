import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";
import { sql } from "../src/lib/db";
import { formatSol } from "../src/lib/format";
import { fundingFillPercent, fundingIsFull } from "../src/lib/funding";
import { PERSONAL_LAMPORTS_GUARD, parseSolLamports } from "../src/lib/lamports";
import { projectFeeLamports } from "../src/lib/project-fee";
import { parseSolAmount } from "../src/lib/sanitize";
import {
  applyVerifiedGift,
  createGiftIntent,
  createPersonalWish,
  getWish,
  publicWish,
  stats,
} from "../src/lib/wishes";
import { POST as createWish } from "../src/app/api/wishes/route";
import { POST as createIntent } from "../src/app/api/gifts/intent/route";
import { createSession } from "../src/lib/auth";
import { setFeeLandReaderForTests } from "../src/lib/project-fee";
import { solTextFromLamports } from "../src/lib/lamports";

function wallet(): string {
  return Keypair.generate().publicKey.toBase58();
}

async function signedWish(walletAddress: string, amountSol: string) {
  const token = await createSession(walletAddress);
  return createWish(
    new Request("http://127.0.0.1:3000/api/wishes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        cookie: `wg_session=${token}`,
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({
        text: "A wish that asks for more than five SOL",
        amountSol,
      }),
    }),
  );
}

describe("wish funding", () => {
  it("shows an empty bar at 0, a partial fill, a full bar, and a cap when overfunded", () => {
    expect(fundingFillPercent(0, 1_000_000_000)).toBe(0);
    expect(fundingIsFull(0, 1_000_000_000)).toBe(false);
    expect(fundingFillPercent(400_000_000, 1_000_000_000)).toBe(40);
    expect(fundingIsFull(400_000_000, 1_000_000_000)).toBe(false);
    expect(fundingFillPercent(1_000_000_000, 1_000_000_000)).toBe(100);
    expect(fundingIsFull(1_000_000_000, 1_000_000_000)).toBe(true);
    expect(fundingFillPercent(1_200_000_000, 1_000_000_000)).toBe(100);
    expect(fundingFillPercent(1, 250_000_000_000_000)).toBeGreaterThan(0);
    expect(fundingFillPercent(1, 250_000_000_000_000)).toBeLessThan(100);
    expect(formatSol(0)).toBe("0");
    expect(formatSol(250_000_000_000_000)).toBe("250000");
    expect(formatSol(1_000_000_000_000)).toBe("1000");
  });

  it("lets two partial gifts grant a wish and does not count the fee in the bar", async () => {
    process.env.PROJECT_FEE_WALLET = "3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp";
    process.env.PROJECT_FEE_PERCENT = "5";
    setFeeLandReaderForTests(async () => ({ lamports: 890_881, rentLamports: 329_600 }));
    const wisher = wallet();
    const firstGiver = wallet();
    const secondGiver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A shared sled for the snowy hill",
      amountLamports: 40_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    expect(publicWish((await getWish(posted.wish.id))!).fundedLamports).toBe(0);

    const first = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: firstGiver,
      amountLamports: 15_000_000,
      giverCountry: null,
    });
    if (!("intentId" in first)) throw new Error(first.error);
    expect(first.feeLamports).toBe(projectFeeLamports(15_000_000));
    const recorded = await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: firstGiver,
      signature: "partial-one",
      recordFee: true,
    });
    if ("error" in recorded) throw new Error(recorded.error);
    const partial = await getWish(posted.wish.id);
    expect(Number(partial?.funded_lamports)).toBe(15_000_000);
    expect(partial?.status).toBe("open");
    expect(fundingFillPercent(partial!.funded_lamports, partial!.amount_lamports)).toBe(37.5);

    const second = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: secondGiver,
      amountLamports: 25_000_000,
      giverCountry: null,
    });
    if (!("intentId" in second)) throw new Error(second.error);
    const finished = await applyVerifiedGift({
      intentId: second.intentId,
      giverWallet: secondGiver,
      signature: "partial-two",
      recordFee: true,
    });
    if ("error" in finished) throw new Error(finished.error);
    const granted = await getWish(posted.wish.id);
    expect(Number(granted?.funded_lamports)).toBe(40_000_000);
    expect(granted?.status).toBe("granted");
    const fees = await sql<{ sum: string }>(
      "select coalesce(sum(amount_lamports),0)::text as sum from project_fees where gift_signature in ('partial-one', 'partial-two')",
    );
    expect(fees[0]?.sum).toBe(String(projectFeeLamports(15_000_000) + projectFeeLamports(25_000_000)));
    delete process.env.PROJECT_FEE_WALLET;
    delete process.env.PROJECT_FEE_PERCENT;
    setFeeLandReaderForTests(null);
  });

  it("records both payments when two gifts overlap and the total goes over", async () => {
    const wisher = wallet();
    const firstGiver = wallet();
    const secondGiver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "Two santas reach this wish together",
      amountLamports: 20_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const first = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: firstGiver,
      amountLamports: 20_000_000,
      giverCountry: null,
    });
    const second = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: secondGiver,
      amountLamports: 20_000_000,
      giverCountry: null,
    });
    if (!("intentId" in first) || !("intentId" in second)) throw new Error("intent");
    const one = await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: firstGiver,
      signature: "overlap-one",
    });
    const two = await applyVerifiedGift({
      intentId: second.intentId,
      giverWallet: secondGiver,
      signature: "overlap-two",
    });
    expect("error" in one).toBe(false);
    expect("error" in two).toBe(false);
    const wish = await getWish(posted.wish.id);
    expect(Number(wish?.funded_lamports)).toBe(40_000_000);
    expect(wish?.status).toBe("granted");
    expect(fundingFillPercent(wish!.funded_lamports, wish!.amount_lamports)).toBe(100);
    const gifts = await sql<{ count: number }>(
      "select count(*)::int as count from gifts where wish_id = $1",
      [posted.wish.id],
    );
    expect(gifts[0]?.count).toBe(2);
  });

  it("accepts the amount left when it is below the minimum gift", async () => {
    const wisher = wallet();
    const firstGiver = wallet();
    const secondGiver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A small remainder still finishes this wish",
      amountLamports: 15_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const first = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: firstGiver,
      amountLamports: 10_000_000,
      giverCountry: null,
    });
    if (!("intentId" in first)) throw new Error(first.error);
    await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: firstGiver,
      signature: "remainder-first",
    });
    const left = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: secondGiver,
      amountLamports: 5_000_000,
      giverCountry: null,
    });
    expect("intentId" in left).toBe(true);
    if (!("intentId" in left)) return;
    expect(left.lamports).toBe(5_000_000);
    expect(5_000_000).toBeLessThan(MIN_GIFT_LAMPORTS);
    const tooSmall = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: wallet(),
      amountLamports: 4_000_000,
      giverCountry: null,
    });
    expect("error" in tooSmall).toBe(true);
  });

  it("accepts a wish above 5 SOL and a matching gift with the right fee", async () => {
    process.env.PROJECT_FEE_PERCENT = "5";
    const response = await signedWish(wallet(), "6.5");
    const body = (await response.json()) as { wish?: { amountLamports?: number }; error?: string };
    expect(response.status).toBe(201);
    expect(body.wish?.amountLamports).toBe(6_500_000_000);

    process.env.PROJECT_FEE_WALLET = "3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp";
    setFeeLandReaderForTests(async () => ({ lamports: 890_881, rentLamports: 329_600 }));
    const wisher = wallet();
    const giver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A gift larger than the old five SOL cap",
      amountLamports: 6_500_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const intent = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: giver,
      amountLamports: 6_500_000_000,
      giverCountry: null,
    });
    if (!("intentId" in intent)) throw new Error(intent.error);
    expect(intent.lamports).toBe(6_500_000_000);
    expect(intent.feeLamports).toBe(325_000_000);
    const recorded = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "above-five-sig",
      recordFee: Boolean(intent.feeRecipient),
    });
    expect("error" in recorded).toBe(false);
    const wish = await getWish(posted.wish.id);
    expect(Number(wish?.funded_lamports)).toBe(6_500_000_000);
    expect(wish?.status).toBe("granted");
    delete process.env.PROJECT_FEE_WALLET;
    delete process.env.PROJECT_FEE_PERCENT;
    setFeeLandReaderForTests(null);
  });

  it("rejects an amount past the technical guard with a plain error", () => {
    expect(PERSONAL_LAMPORTS_GUARD).toBe(BigInt("1000000000000000"));
    expect(parseSolAmount("1000000", 1, PERSONAL_LAMPORTS_GUARD, { plainCeiling: true })).toEqual({
      lamports: 1_000_000_000_000_000,
    });
    const over = solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1));
    const parsed = parseSolAmount(over, 1, PERSONAL_LAMPORTS_GUARD, { plainCeiling: true });
    expect(parsed).toEqual({ error: "Enter a smaller amount." });
    const huge = parseSolLamports("9007199.254740992");
    expect("lamports" in huge).toBe(true);
  });

  it("parses decimals exactly and keeps large sums exact", async () => {
    expect(parseSolLamports("0.29")).toEqual({ lamports: BigInt("290000000") });
    expect(parseSolLamports("1000")).toEqual({ lamports: BigInt("1000000000000") });
    expect(parseSolLamports("250000.000000001")).toEqual({ lamports: BigInt("250000000000001") });
    expect(parseSolAmount("6.5", 10_000_000, PERSONAL_LAMPORTS_GUARD, { plainCeiling: true })).toEqual({
      lamports: 6_500_000_000,
    });

    const before = await stats();
    const beforeSum = BigInt(String(before.giftedLamports));
    await sql(
      `insert into wishes (id, kind, wallet, body, amount_lamports, funded_lamports, status)
       values ('sum-wish', 'personal', 'SumWallet1111111111111111111111111111', 'Exact sum wish text here', 1, 0, 'granted')`,
    );
    await sql(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature)
       values
         ('sum-gift-a', 'sum-wish', 'SumGiverA111111111111111111111111111', 'SumWallet1111111111111111111111111111', 9007199254740991, 'sum-sig-a'),
         ('sum-gift-b', 'sum-wish', 'SumGiverB111111111111111111111111111', 'SumWallet1111111111111111111111111111', 2, 'sum-sig-b')`,
    );
    const after = await stats();
    expect(String(after.giftedLamports)).toBe((beforeSum + BigInt("9007199254740993")).toString());
  });

  it("accepts a gift above 5 SOL through the intent route with the right fee", async () => {
    process.env.PROJECT_FEE_WALLET = "3SM6MHSWkE6i5kC7pUDioATmpeiRrzeYkHdfF2QbLRPp";
    process.env.PROJECT_FEE_PERCENT = "5";
    setFeeLandReaderForTests(async () => ({ lamports: 890_881, rentLamports: 329_600 }));
    const wisher = wallet();
    const giver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A hall that asks for one thousand SOL",
      amountLamports: 1_000_000_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const token = await createSession(giver);
    const response = await createIntent(
      new Request("http://127.0.0.1:3000/api/gifts/intent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
          cookie: `wg_session=${token}`,
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ wishId: posted.wish.id, amountSol: "6.5" }),
      }),
    );
    const body = (await response.json()) as {
      intentId?: string;
      lamports?: number;
      feeLamports?: number;
      error?: string;
    };
    expect(response.status).toBe(200);
    expect(body.lamports).toBe(6_500_000_000);
    expect(body.feeLamports).toBe(325_000_000);
    const recorded = await applyVerifiedGift({
      intentId: body.intentId!,
      giverWallet: giver,
      signature: "intent-above-five",
      recordFee: true,
    });
    expect("error" in recorded).toBe(false);
    const wish = await getWish(posted.wish.id);
    expect(String(wish?.funded_lamports)).toBe("6500000000");
    expect(wish?.status).toBe("open");
    delete process.env.PROJECT_FEE_WALLET;
    delete process.env.PROJECT_FEE_PERCENT;
    setFeeLandReaderForTests(null);
  });

  it("rejects a wish and a gift past the technical guard through the API", async () => {
    const over = solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1));
    const wishResponse = await signedWish(wallet(), over);
    const wishBody = (await wishResponse.json()) as { error?: string };
    expect(wishResponse.status).toBe(400);
    expect(wishBody.error).toBe("Enter a smaller amount.");
    expect(wishBody.error).not.toMatch(/SOL/);

    const wisher = wallet();
    const giver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A wish used to check the gift guard",
      amountLamports: 20_000_000,
      nickname: null,
      countryCode: null,
    });
    if (!("wish" in posted)) throw new Error("wish");
    const token = await createSession(giver);
    const giftResponse = await createIntent(
      new Request("http://127.0.0.1:3000/api/gifts/intent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
          cookie: `wg_session=${token}`,
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ wishId: posted.wish.id, amountSol: over }),
      }),
    );
    const giftBody = (await giftResponse.json()) as { error?: string };
    expect(giftResponse.status).toBe(400);
    expect(giftBody.error).toBe("Enter a smaller amount.");
  });
});
