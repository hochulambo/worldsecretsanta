import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { POST as createWish } from "../src/app/api/wishes/route";
import { POST as createIntent } from "../src/app/api/gifts/intent/route";
import { GET as adminReports } from "../src/app/api/admin/reports/route";
import { createSession } from "../src/lib/auth";
import { localeFromRequest } from "../src/i18n/request-locale";
import type { Locale } from "../src/i18n/locales";
import { dictionaries } from "../src/i18n/messages";
import { PERSONAL_LAMPORTS_GUARD, solTextFromLamports } from "../src/lib/lamports";
import { createPersonalWish } from "../src/lib/wishes";

const foreign: Locale = "hi";

function wallet(): string {
  return Keypair.generate().publicKey.toBase58();
}

async function sessionCookie(address: string): Promise<string> {
  const token = await createSession(address);
  return `wg_session=${token}; wss_lang=${foreign}`;
}

function englishPageHeaders(cookie: string): Record<string, string> {
  return {
    "content-type": "application/json",
    origin: "http://127.0.0.1:3000",
    cookie,
    referer: "http://127.0.0.1:3000/",
    "accept-language": "hi-IN,hi;q=0.9",
    "sec-fetch-site": "same-origin",
  };
}

describe("API error language", () => {
  it("uses the locale cookie only when the request has no Referer", () => {
    const cookieOnly = new Request("http://127.0.0.1:3000/api/wishes", {
      headers: {
        cookie: `wss_lang=${foreign}`,
        "accept-language": "en",
      },
    });
    expect(localeFromRequest(cookieOnly)).toBe(foreign);

    const russianCookie = new Request("http://127.0.0.1:3000/api/wishes", {
      headers: {
        cookie: "wss_lang=ru",
        "accept-language": "ru",
      },
    });
    expect(localeFromRequest(russianCookie)).toBe("en");

    const browserOnly = new Request("http://127.0.0.1:3000/api/wishes", {
      headers: { "accept-language": foreign },
    });
    expect(localeFromRequest(browserOnly)).toBe("en");
  });

  it("reads the page URL and ignores the cookie and Accept-Language", () => {
    const english = new Request("http://127.0.0.1:3000/api/wishes", {
      headers: {
        referer: "http://127.0.0.1:3000/wish/abc",
        cookie: `wss_lang=${foreign}`,
        "accept-language": foreign,
      },
    });
    expect(localeFromRequest(english)).toBe("en");

    const prefixed = new Request("http://127.0.0.1:3000/api/wishes", {
      headers: {
        referer: `http://127.0.0.1:3000/${foreign}/wish/abc`,
        cookie: "wss_lang=en",
        "accept-language": "en",
      },
    });
    expect(localeFromRequest(prefixed)).toBe(foreign);
  });

  it("keeps an English wish error in English with a foreign browser language and cookie", async () => {
    const over = solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1));
    const tokenCookie = await sessionCookie(wallet());
    const response = await createWish(
      new Request("http://127.0.0.1:3000/api/wishes", {
        method: "POST",
        headers: englishPageHeaders(tokenCookie),
        body: JSON.stringify({
          text: "A wish typed on the English page",
          amountSol: over,
        }),
      }),
    );
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe("Enter a smaller amount.");
    expect(body.error).not.toBe(dictionaries[foreign]["error.amountTooLarge"]);
  });

  it("returns the prefixed page language for the same wish error", async () => {
    const over = solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1));
    const token = await createSession(wallet());
    const response = await createWish(
      new Request("http://127.0.0.1:3000/api/wishes", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
          cookie: `wg_session=${token}; wss_lang=en`,
          referer: `http://127.0.0.1:3000/${foreign}`,
          "accept-language": "en",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({
          text: "A wish typed on a prefixed page",
          amountSol: over,
        }),
      }),
    );
    const body = (await response.json()) as { error?: string };
    expect(body.error).toBe(dictionaries[foreign]["error.amountTooLarge"]);
  });

  it("keeps gift and charity form errors in the English page language", async () => {
    const giver = wallet();
    const cookie = await sessionCookie(giver);
    const gift = await createIntent(
      new Request("http://127.0.0.1:3000/api/gifts/intent", {
        method: "POST",
        headers: englishPageHeaders(cookie),
        body: JSON.stringify({ amountSol: "0.02" }),
      }),
    );
    const giftBody = (await gift.json()) as { error?: string };
    expect(giftBody.error).toBe("Choose a wish to gift.");

    const charity = await createIntent(
      new Request("http://127.0.0.1:3000/api/gifts/intent", {
        method: "POST",
        headers: {
          ...englishPageHeaders(cookie),
          referer: "http://127.0.0.1:3000/charity/charity-save-the-children",
        },
        body: JSON.stringify({
          wishId: "charity-save-the-children",
          amountSol: solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1)),
        }),
      }),
    );
    const charityBody = (await charity.json()) as { error?: string };
    expect(charityBody.error).toBe("Enter a smaller amount.");
  });

  it("keeps an admin form error in the English admin page language", async () => {
    const response = await adminReports(
      new Request("http://127.0.0.1:3000/api/admin/reports", {
        headers: {
          referer: "http://127.0.0.1:3000/admin",
          cookie: `wss_lang=${foreign}`,
          "accept-language": foreign,
        },
      }),
    );
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(401);
    expect(body.error).toBe("Admin secret required.");
  });

  it("keeps an English wish error in English for a Russian cookie, a Russian browser, and a /ru page", async () => {
    const over = solTextFromLamports(PERSONAL_LAMPORTS_GUARD + BigInt(1));
    const token = await createSession(wallet());
    const response = await createWish(
      new Request("http://127.0.0.1:3000/api/wishes", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
          cookie: `wg_session=${token}; wss_lang=ru`,
          referer: "http://127.0.0.1:3000/ru",
          "accept-language": "ru-RU,ru;q=0.9",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({
          text: "A wish typed after an old Russian link",
          amountSol: over,
        }),
      }),
    );
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe("Enter a smaller amount.");
    expect(localeFromRequest(new Request("http://127.0.0.1:3000/api/wishes", {
      headers: {
        referer: "http://127.0.0.1:3000/ru/wish/abc",
        cookie: "wss_lang=ru",
        "accept-language": "ru",
      },
    }))).toBe("en");
  });

  it("still translates a gift error on a prefixed wish page", async () => {
    const wisher = wallet();
    const giver = wallet();
    const posted = await createPersonalWish({
      wallet: wisher,
      text: "A wish that should answer in the page language",
      amountLamports: 20_000_000,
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
          cookie: `wg_session=${token}; wss_lang=en`,
          referer: `http://127.0.0.1:3000/${foreign}/wish/${posted.wish.id}`,
          "accept-language": "en",
          "sec-fetch-site": "same-origin",
        },
        body: JSON.stringify({ wishId: posted.wish.id, amountSol: "1" }),
      }),
    );
    const body = (await response.json()) as { error?: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe(
      dictionaries[foreign]["error.giftRange"]
        .replace("{min}", "0.01")
        .replace("{max}", "0.02"),
    );
  });
});
