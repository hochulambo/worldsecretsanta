import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { MIN_GIFT_LAMPORTS } from "../src/lib/config";
import { verifyPayment } from "../src/lib/payment";
import {
  applyVerifiedGift,
  createGiftIntent,
  createPersonalWish,
  getWish,
  walletSnapshot,
} from "../src/lib/wishes";

describe("wish and gift flow", () => {
  it("lets a free wish, a verified gift, and a newly unlocked wish complete", async () => {
    const wisher = Keypair.generate().publicKey.toBase58();
    const giver = Keypair.generate().publicKey.toBase58();

    const posted = await createPersonalWish({
      wallet: wisher,
      text: "Help me buy a winter coat",
      amountLamports: 30_000_000,
      nickname: "Coat",
      countryCode: "UA",
    });
    expect("wish" in posted).toBe(true);
    if (!("wish" in posted)) return;

    const giverFree = await createPersonalWish({
      wallet: giver,
      text: "A free opening wish from the giver",
      amountLamports: 20_000_000,
      nickname: null,
      countryCode: null,
    });
    expect("wish" in giverFree).toBe(true);
    const blocked = await createPersonalWish({
      wallet: giver,
      text: "I want a second chance wish",
      amountLamports: 20_000_000,
      nickname: null,
      countryCode: null,
    });
    expect("error" in blocked).toBe(true);

    const selfGift = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: wisher,
      amountLamports: MIN_GIFT_LAMPORTS,
      giverCountry: null,
    });
    expect("error" in selfGift).toBe(true);

    const intent = await createGiftIntent({
      wishId: posted.wish.id,
      giverWallet: giver,
      amountLamports: 30_000_000,
      giverCountry: "BR",
    });
    expect("intentId" in intent).toBe(true);
    if (!("intentId" in intent)) return;

    const check = verifyPayment(
      {
        signature: "flow-sig-1",
        found: true,
        confirmed: true,
        success: true,
        signers: [giver],
        transfers: [{ from: giver, to: intent.recipient, lamports: intent.lamports }],
        memos: [intent.memo],
      },
      {
        signature: "flow-sig-1",
        sender: giver,
        recipient: intent.recipient,
        lamports: intent.lamports,
        memo: intent.memo,
        signatureAlreadyUsed: false,
      },
    );
    expect(check).toEqual({ ok: true });

    const applied = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "flow-sig-1",
    });
    expect("error" in applied).toBe(false);
    const granted = await getWish(posted.wish.id);
    expect(granted?.status).toBe("granted");
    const creditsAfterGift = (await walletSnapshot(giver)).wishCredits;

    const replay = await applyVerifiedGift({
      intentId: intent.intentId,
      giverWallet: giver,
      signature: "flow-sig-1",
    });
    expect("error" in replay).toBe(false);
    const snapshot = await walletSnapshot(giver);
    expect(snapshot.wishCredits).toBe(creditsAfterGift);
    expect(snapshot.wishCredits).toBeGreaterThanOrEqual(1);

    if ("wish" in giverFree) {
      const grantGiverWish = await createGiftIntent({
        wishId: giverFree.wish.id,
        giverWallet: wisher,
        amountLamports: 20_000_000,
        giverCountry: null,
      });
      expect("intentId" in grantGiverWish).toBe(true);
      if ("intentId" in grantGiverWish) {
        await applyVerifiedGift({
          intentId: grantGiverWish.intentId,
          giverWallet: wisher,
          signature: "flow-sig-2",
        });
      }
    }

    const unlocked = await createPersonalWish({
      wallet: giver,
      text: "Now I can wish because I gifted",
      amountLamports: 20_000_000,
      nickname: "Giver",
      countryCode: "BR",
    });
    expect("wish" in unlocked).toBe(true);
  });
});
