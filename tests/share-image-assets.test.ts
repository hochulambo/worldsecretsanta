import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const runtimeFiles = [
  "src/fonts/NotoSans-Bold.ttf",
  "src/fonts/NotoSansDevanagari-Bold.ttf",
  "src/fonts/NotoSansSC-Regular.otf",
  "public/art/opened-present.jpg",
  "public/logo/logo-horizontal.png",
];

describe("share image runtime files", () => {
  it("keeps every font and image the preview route reads", () => {
    const route = readFileSync("src/app/granted/[id]/preview/route.tsx", "utf8");
    const config = readFileSync("next.config.ts", "utf8");
    for (const file of runtimeFiles) {
      expect(route).toContain(file);
      expect(config).toContain(`./${file}`);
      expect(readFileSync(file).byteLength).toBeGreaterThan(1000);
    }
  });
});
