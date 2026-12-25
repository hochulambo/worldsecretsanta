import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { X_ACCOUNT } from "../src/lib/brand";
import { en } from "../src/i18n/en";
import { hi } from "../src/i18n/hi";
import { ru } from "../src/i18n/ru";
import { zhCN } from "../src/i18n/zh-CN";

describe("official X account", () => {
  it("keeps the handle and URL in the brand constant", () => {
    expect(X_ACCOUNT.handle).toBe("@wsecretsanta");
    expect(X_ACCOUNT.url).toBe("https://x.com/wsecretsanta");
    expect(X_ACCOUNT.via).toBe("wsecretsanta");
  });

  it("labels the account in every language", () => {
    for (const table of [en, zhCN, hi, ru]) {
      expect(table["nav.xAccount"]).toContain("@wsecretsanta");
    }
  });

  it("adds the account to share links and social cards", () => {
    const share = readFileSync("src/components/share-button.tsx", "utf8");
    expect(share).toContain("via=");
    expect(share).toContain("X_ACCOUNT.via");
    for (const file of [
      "src/app/layout.tsx",
      "src/components/site-social-preview.tsx",
      "src/app/granted/[id]/page.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/twitter:card|card: "summary_large_image"/);
      expect(source).toMatch(/TwitterAccountMeta|site: X_ACCOUNT.handle/);
    }
    const meta = readFileSync("src/components/twitter-account-meta.tsx", "utf8");
    expect(meta).toContain('name="twitter:site"');
    expect(meta).toContain('name="twitter:creator"');
    expect(meta).toContain("X_ACCOUNT.handle");
  });

  it("opens the account in a new tab from the header and footer", () => {
    const link = readFileSync("src/components/x-account-link.tsx", "utf8");
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toContain("X_ACCOUNT.url");
    const shell = readFileSync("src/components/site-shell.tsx", "utf8");
    expect(shell).toContain('variant="header"');
    expect(shell).toContain('variant="footer"');
  });
});
