import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { sql } from "../src/lib/db";
import { createPersonalWish, listGrantedWishes, listOpenWishes } from "../src/lib/wishes";

describe("home wish columns", () => {
  it("lists open personal wishes and leaves out granted, hidden, and charity rows", async () => {
    const openWallet = Keypair.generate().publicKey.toBase58();
    const grantedWallet = Keypair.generate().publicKey.toBase58();
    const hiddenWallet = Keypair.generate().publicKey.toBase58();

    const open = await createPersonalWish({
      wallet: openWallet,
      text: "A lamp for evening study",
      amountLamports: 18_000_000,
      nickname: "Open",
      countryCode: "PT",
    });
    const granted = await createPersonalWish({
      wallet: grantedWallet,
      text: "Flour for the holiday bread",
      amountLamports: 12_000_000,
      nickname: "Done",
      countryCode: "BR",
    });
    const hidden = await createPersonalWish({
      wallet: hiddenWallet,
      text: "A hidden letter that must leave the list",
      amountLamports: 15_000_000,
      nickname: "Hide",
      countryCode: "FR",
    });
    expect("wish" in open && "wish" in granted && "wish" in hidden).toBe(true);
    if (!("wish" in open) || !("wish" in granted) || !("wish" in hidden)) return;

    await sql(
      "update wishes set status = 'granted', granted_at = now(), funded_lamports = amount_lamports where id = $1",
      [granted.wish.id],
    );
    await sql("update wishes set status = 'hidden' where id = $1", [hidden.wish.id]);

    const rows = await listOpenWishes();
    const ids = rows.map((row) => row.id);
    expect(ids).toContain(open.wish.id);
    expect(ids).not.toContain(granted.wish.id);
    expect(ids).not.toContain(hidden.wish.id);
    expect(rows.every((row) => row.kind === "personal" && row.status === "open")).toBe(true);
    expect(ids).not.toContain("charity-toys-for-tots");
    expect(ids).not.toContain("charity-save-the-children");
  });

  it("lists fulfilled personal wishes newest first and leaves out open, hidden, and charity rows", async () => {
    const olderWallet = Keypair.generate().publicKey.toBase58();
    const newerWallet = Keypair.generate().publicKey.toBase58();
    const openWallet = Keypair.generate().publicKey.toBase58();
    const hiddenWallet = Keypair.generate().publicKey.toBase58();
    const giver = Keypair.generate().publicKey.toBase58();
    const hiddenGiver = Keypair.generate().publicKey.toBase58();

    const older = await createPersonalWish({
      wallet: olderWallet,
      text: "Boots for the early shift",
      amountLamports: 20_000_000,
      nickname: "Older",
      countryCode: "UA",
    });
    const newer = await createPersonalWish({
      wallet: newerWallet,
      text: "Rice for the holiday table",
      amountLamports: 16_000_000,
      nickname: "Newer",
      countryCode: "IN",
    });
    const open = await createPersonalWish({
      wallet: openWallet,
      text: "A notebook for evening classes",
      amountLamports: 14_000_000,
      nickname: "StillOpen",
      countryCode: null,
    });
    const hidden = await createPersonalWish({
      wallet: hiddenWallet,
      text: "A hidden present that must leave the list",
      amountLamports: 14_000_000,
      nickname: "Gone",
      countryCode: "DE",
    });
    expect("wish" in older && "wish" in newer && "wish" in open && "wish" in hidden).toBe(true);
    if (!("wish" in older) || !("wish" in newer) || !("wish" in open) || !("wish" in hidden)) return;

    await sql(
      "update wishes set status = 'granted', funded_lamports = amount_lamports, granted_at = now() - interval '2 hours' where id = $1",
      [older.wish.id],
    );
    await sql(
      "update wishes set status = 'granted', funded_lamports = amount_lamports, granted_at = now() where id = $1",
      [newer.wish.id],
    );
    await sql(
      "update wishes set status = 'hidden', funded_lamports = amount_lamports, granted_at = now() where id = $1",
      [hidden.wish.id],
    );
    await sql(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
       values ($1, $2, $3, $4, 16000000, $5, 'ES')`,
      [`col-gift-${newer.wish.id}`, newer.wish.id, giver, newerWallet, `col-sig-${newer.wish.id}`],
    );
    await sql("insert into wallet_state (wallet, hidden_from_leaderboard) values ($1, true)", [hiddenGiver]);
    await sql(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
       values ($1, $2, $3, $4, 20000000, $5, 'BR')`,
      [`col-gift-${older.wish.id}`, older.wish.id, hiddenGiver, olderWallet, `col-sig-${older.wish.id}`],
    );

    const rows = await listGrantedWishes();
    const ids = rows.map((row) => row.id);
    expect(ids).toContain(newer.wish.id);
    expect(ids).toContain(older.wish.id);
    expect(ids.indexOf(newer.wish.id)).toBeLessThan(ids.indexOf(older.wish.id));
    expect(ids).not.toContain(open.wish.id);
    expect(ids).not.toContain(hidden.wish.id);
    expect(rows.every((row) => row.kind === "personal" && row.status === "granted")).toBe(true);
    expect(ids.some((id) => id.startsWith("charity-"))).toBe(false);

    const newerRow = rows.find((row) => row.id === newer.wish.id);
    const olderRow = rows.find((row) => row.id === older.wish.id);
    expect(newerRow?.giver_wallet).toBe(giver);
    expect(newerRow?.giver_country).toBe("ES");
    expect(newerRow?.giver_hidden).toBe(false);
    expect(olderRow?.giver_hidden).toBe(true);
  });

  it("keeps wishes from excluded wallets on the lists and marks an excluded giver", async () => {
    const author = Keypair.generate().publicKey.toBase58();
    const giver = Keypair.generate().publicKey.toBase58();
    const open = await createPersonalWish({
      wallet: author,
      text: "A coat from a wallet kept off the boards",
      amountLamports: 18_000_000,
      nickname: "BoardOff",
      countryCode: "PT",
    });
    const recipient = Keypair.generate().publicKey.toBase58();
    const granted = await createPersonalWish({
      wallet: recipient,
      text: "Blankets granted by a wallet kept off the boards",
      amountLamports: 18_000_000,
      nickname: "Gifted",
      countryCode: "ES",
    });
    expect("wish" in open && "wish" in granted).toBe(true);
    if (!("wish" in open) || !("wish" in granted)) return;

    await sql(
      "insert into leaderboard_wallet_exclusions (wallet, reason) values ($1, 'test'), ($2, 'test') on conflict do nothing",
      [author, giver],
    );
    await sql(
      "update wishes set status = 'granted', granted_at = now(), funded_lamports = amount_lamports where id = $1",
      [granted.wish.id],
    );
    await sql(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
       values ($1, $2, $3, $4, 18000000, $5, 'PT')`,
      [`col-gift-${granted.wish.id}`, granted.wish.id, giver, recipient, `col-sig-${granted.wish.id}`],
    );

    const openIds = (await listOpenWishes()).map((row) => row.id);
    const grantedRows = await listGrantedWishes();
    expect(openIds).toContain(open.wish.id);
    expect(grantedRows.map((row) => row.id)).toContain(granted.wish.id);
    expect(grantedRows.find((row) => row.id === granted.wish.id)?.giver_excluded).toBe(true);
  });
});
