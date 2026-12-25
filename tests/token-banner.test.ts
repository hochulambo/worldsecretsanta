import { afterEach, describe, expect, it } from "vitest";
import { tokenBannerEnabled } from "../src/lib/token-banner";

const previous = process.env.TOKEN_BANNER;

afterEach(() => {
  if (previous === undefined) delete process.env.TOKEN_BANNER;
  else process.env.TOKEN_BANNER = previous;
});

describe("token banner", () => {
  it("is on when the env var is unset", () => {
    delete process.env.TOKEN_BANNER;
    expect(tokenBannerEnabled()).toBe(true);
  });

  it("stays on for values other than off", () => {
    expect(tokenBannerEnabled("")).toBe(true);
    expect(tokenBannerEnabled("on")).toBe(true);
    expect(tokenBannerEnabled("1")).toBe(true);
  });

  it("hides only when TOKEN_BANNER is off", () => {
    expect(tokenBannerEnabled("off")).toBe(false);
    expect(tokenBannerEnabled(" OFF ")).toBe(false);
    process.env.TOKEN_BANNER = "off";
    expect(tokenBannerEnabled()).toBe(false);
  });
});
