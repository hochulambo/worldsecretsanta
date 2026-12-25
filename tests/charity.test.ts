import { afterEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";
import { verifyPayment } from "../src/lib/payment";
import { setTgbClientForTests } from "../src/lib/tgb";
import {
  applyVerifiedGift,
  charityDonationReady,
  createGiftIntent,
  createPersonalWish,
  getWish,
} from "../src/lib/wishes";
import { sql } from "../src/lib/db";

const charityId = "charity-save-the-children";

afterEach(async () => {
  setTgbClientForTests(null);
  await sql(
    `update charity_addresses
     set source = 'none', deposit_address = null, source_note = null, reusable_confirmed = false, tgb_organization_id = null
     where wish_id = $1`,
    [charityId],
  );
});

describe("charity donations", () => {
  it("does not enable on-site donations without a verified address", async () => {
    const ready = await charityDonationReady(charityId);
    expect(ready.ready).toBe(false);
    const giver = Keypair.generate().publicKey.toBase58();
    const intent = await createGiftIntent({
      wishId: charityId,
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    expect("error" in intent).toBe(true);
  });

  it("does not treat a non-reusable admin address as ready for many donors", async () => {
    const address = Keypair.generate().publicKey.toBase58();
    await sql(
      `update charity_addresses
       set source = 'admin_entered', deposit_address = $2, source_note = $3, reusable_confirmed = false
       where wish_id = $1`,
      [charityId, address, "Issued once by the processor for a single donor"],
    );
    const ready = await charityDonationReady(charityId);
    expect(ready.ready).toBe(false);
  });

  it("creates a fresh Giving Block address per donation and verifies the transfer", async () => {
    const addresses = [
      Keypair.generate().publicKey.toBase58(),
      Keypair.generate().publicKey.toBase58(),
    ];
    let calls = 0;
    setTgbClientForTests({
      async createSolDeposit() {
        const depositAddress = addresses[calls]!;
        calls += 1;
        return { depositAddress, pledgeId: `pledge-${calls}` };
      },
    });
    process.env.TGB_API_LOGIN = "test-login";
    process.env.TGB_API_PASSWORD = "test-password";
    await sql(
      "update charity_addresses set tgb_organization_id = 42 where wish_id = $1",
      [charityId],
    );

    const giver = Keypair.generate().publicKey.toBase58();
    const first = await createGiftIntent({
      wishId: charityId,
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: "BR",
    });
    const second = await createGiftIntent({
      wishId: charityId,
      giverWallet: giver,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: "BR",
    });
    expect("intentId" in first && "intentId" in second).toBe(true);
    if (!("intentId" in first) || !("intentId" in second)) return;
    expect(first.recipient).toBe(addresses[0]);
    expect(second.recipient).toBe(addresses[1]);
    expect(first.recipient).not.toBe(second.recipient);

    const payment = verifyPayment(
      {
        signature: "charity-sig-1",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [{ from: giver, to: first.recipient, lamports: first.lamports }],
        memos: [first.memo],
      },
      {
        signature: "charity-sig-1",
        sender: giver,
        recipient: first.recipient,
        lamports: first.lamports,
        memo: first.memo,
        signatureAlreadyUsed: false,
      },
    );
    expect(payment).toEqual({ ok: true });

    const applied = await applyVerifiedGift({
      intentId: first.intentId,
      giverWallet: giver,
      signature: "charity-sig-1",
    });
    expect("error" in applied).toBe(false);
    if ("error" in applied) return;
    expect(applied.creditUnlocked).toBe(true);

    const wish = await createPersonalWish({
      wallet: giver,
      text: "A warm meal after the night shift",
      amountLamports: 50_000_000,
      nickname: "Night",
      countryCode: "BR",
    });
    expect("wish" in wish).toBe(true);
    const charity = await getWish(charityId);
    expect(Number(charity?.funded_lamports)).toBeGreaterThanOrEqual(MIN_GIFT_LAMPORTS);

    delete process.env.TGB_API_LOGIN;
    delete process.env.TGB_API_PASSWORD;
  });

  it("rejects a charity payment sent to the wrong address", () => {
    const giver = Keypair.generate().publicKey.toBase58();
    const expected = Keypair.generate().publicKey.toBase58();
    const other = Keypair.generate().publicKey.toBase58();
    const result = verifyPayment(
      {
        signature: "bad-charity",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [{ from: giver, to: other, lamports: MIN_GIFT_LAMPORTS }],
        memos: ["worldsecretsanta:v1:charity-save-the-children:gift_1"],
      },
      {
        signature: "bad-charity",
        sender: giver,
        recipient: expected,
        lamports: MIN_GIFT_LAMPORTS,
        memo: "worldsecretsanta:v1:charity-save-the-children:gift_1",
        signatureAlreadyUsed: false,
      },
    );
    expect(result.ok).toBe(false);
  });
});
