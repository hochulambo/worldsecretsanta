import { describe, expect, it } from "vitest";
import { previewNetworkName } from "../src/lib/network-preview";

describe("preview network notice", () => {
  it("shows the no-real-funds notice only on a known test network", () => {
    expect(previewNetworkName("mainnet-beta")).toBeNull();
    expect(previewNetworkName("devnet")).toBe("devnet");
    expect(previewNetworkName("testnet")).toBe("testnet");
    expect(previewNetworkName(undefined)).toBeNull();
    expect(previewNetworkName(null)).toBeNull();
    expect(previewNetworkName("")).toBeNull();
    expect(previewNetworkName("mainnet")).toBeNull();
  });
});
