import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { POST as createWish } from "../src/app/api/wishes/route";
import { createSession } from "../src/lib/auth";
import { sql } from "../src/lib/db";

function wallet(): string {
  return Keypair.generate().publicKey.toBase58();
}

async function postWish(
  address: string,
  body: Record<string, unknown>,
  ip: string,
) {
  const token = await createSession(address);
  return createWish(
    new Request("http://127.0.0.1:3000/api/wishes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        cookie: `wg_session=${token}`,
        "sec-fetch-site": "same-origin",
        "x-forwarded-for": ip,
        referer: "http://127.0.0.1:3000/",
      },
      body: JSON.stringify(body),
    }),
  );
}

describe("wish form posting", () => {
  it("does not count a mistyped amount against the wallet limit", async () => {
    const address = wallet();
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 7; i += 1) {
      const response = await postWish(
        address,
        { text: "A winter coat for the cold walk", amountSol: "nope" },
        ip,
      );
      const body = (await response.json()) as { error?: string };
      expect(response.status).toBe(400);
      expect(body.error).toBe("Enter an amount in SOL.");
    }
    const counted = await sql<{ count: number }>(
      "select count from rate_limits where bucket = $1",
      [`wish:${address}`],
    );
    expect(counted[0]).toBeUndefined();

    const posted = await postWish(
      address,
      { text: "A winter coat for the cold walk", amountSol: "0.05" },
      ip,
    );
    expect(posted.status).toBe(201);
    const after = await sql<{ count: number }>(
      "select count from rate_limits where bucket = $1",
      [`wish:${address}`],
    );
    expect(Number(after[0]?.count)).toBe(1);
  }, 15000);

  it("returns the open wish id when that wallet already has a letter", async () => {
    const address = wallet();
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    const first = await postWish(
      address,
      { text: "The first open letter from this wallet", amountSol: "0.04", countryCode: "" },
      ip,
    );
    const created = (await first.json()) as { wish?: { id?: string } };
    expect(first.status).toBe(201);
    expect(created.wish?.id).toBeTruthy();

    const second = await postWish(
      address,
      { text: "A second letter should point at the first", amountSol: "0.04" },
      ip,
    );
    const body = (await second.json()) as { error?: string; wishId?: string | null };
    expect(second.status).toBe(409);
    expect(body.error).toBe("This wallet already has an open wish.");
    expect(body.wishId).toBe(created.wish?.id);
  });
});
