import { afterEach, describe, expect, it } from "vitest";
import { giftMemo, signInMessage } from "../src/lib/config";
import {
  absoluteUrl,
  localPreviewEnabled,
  publicSiteUrl,
  resolveSignInOrigin,
} from "../src/lib/site-url";

const keys = [
  "PUBLIC_SITE_URL",
  "CANONICAL_URL",
  "PUBLIC_URL",
  "PUBLIC_SITE_ORIGINS",
  "PUBLIC_PREVIEW_URL",
  "CURSOR_APP_ID",
  "NODE_ENV",
  "VERCEL",
  "VERCEL_ENV",
  "WISHGLOW_LOCAL_PREVIEW",
  "PORT",
] as const;

const snapshot = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function request(origin: string, site?: string): Request {
  const headers = new Headers({ origin });
  if (site) headers.set("sec-fetch-site", site);
  return new Request("https://provider.example/api/auth/nonce", {
    method: "POST",
    headers,
  });
}

describe("canonical public URL", () => {
  it("defaults to the workshop domain in production", () => {
    delete process.env.PUBLIC_SITE_URL;
    delete process.env.CANONICAL_URL;
    delete process.env.PUBLIC_URL;
    process.env.NODE_ENV = "production";
    expect(publicSiteUrl()).toBe("https://worldsecretsanta.xyz");
    expect(absoluteUrl("/og.jpg")).toBe("https://worldsecretsanta.xyz/og.jpg");
  });

  it("uses the configured public URL for share links and previews", () => {
    process.env.PUBLIC_SITE_URL = "https://preview.example/";
    expect(publicSiteUrl()).toBe("https://preview.example");
    expect(absoluteUrl("/granted/wish_1")).toBe("https://preview.example/granted/wish_1");
  });
});

describe("sign-in domain checks", () => {
  it("accepts the canonical domain and its www alias", () => {
    process.env.PUBLIC_SITE_URL = "https://worldsecretsanta.xyz";
    expect(resolveSignInOrigin(request("https://worldsecretsanta.xyz"))).toBe(
      "https://worldsecretsanta.xyz",
    );
    expect(resolveSignInOrigin(request("https://www.worldsecretsanta.xyz"))).toBe(
      "https://www.worldsecretsanta.xyz",
    );
  });

  it("accepts a same-origin published or preview host", () => {
    process.env.PUBLIC_SITE_URL = "https://worldsecretsanta.xyz";
    expect(
      resolveSignInOrigin(request("https://world-secret-santa.example", "same-origin")),
    ).toBe("https://world-secret-santa.example");
  });

  it("rejects an unrelated origin", () => {
    process.env.PUBLIC_SITE_URL = "https://worldsecretsanta.xyz";
    expect(resolveSignInOrigin(request("https://evil.example", "cross-site"))).toBeNull();
    expect(resolveSignInOrigin(request("https://evil.example"))).toBeNull();
  });
});

describe("local preview lock", () => {
  it("stays off in production even when the preview flag is set", () => {
    process.env.WISHGLOW_LOCAL_PREVIEW = "1";
    process.env.NODE_ENV = "production";
    expect(localPreviewEnabled()).toBe(false);
  });

  it("stays off on a published app", () => {
    process.env.WISHGLOW_LOCAL_PREVIEW = "1";
    process.env.NODE_ENV = "development";
    process.env.CURSOR_APP_ID = "app_123";
    expect(localPreviewEnabled()).toBe(false);
  });

  it("does not ask the browser to call the local preview endpoint", async () => {
    const { readFile } = await import("node:fs/promises");
    const home = await readFile(new URL("../src/components/home-app.tsx", import.meta.url), "utf8");
    expect(home).not.toContain("/api/local-preview");
    expect(home).toContain("localPreview &&");
  });
});

describe("visitor-facing brand", () => {
  it("puts the new name in the wallet message and gift memo", () => {
    const message = signInMessage({
      wallet: "Wallet111",
      nonce: "n",
      issuedAt: "2026-12-24T00:00:00.000Z",
      origin: "https://worldsecretsanta.xyz",
    });
    expect(message.startsWith("World Secret Santa wants you to sign in")).toBe(true);
    expect(giftMemo("wish_1", "gift_1")).toBe("worldsecretsanta:v1:wish_1:gift_1");
  });
});
