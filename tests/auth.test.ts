import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { verifyWalletSignature } from "../src/lib/auth";
import { signInMessage } from "../src/lib/config";

describe("wallet sign-in", () => {
  it("accepts a real signature and rejects a forged one", () => {
    const keypair = Keypair.generate();
    const wallet = keypair.publicKey.toBase58();
    const message = signInMessage({
      wallet,
      nonce: "abc123",
      issuedAt: "2026-12-24T00:00:00.000Z",
      origin: "http://127.0.0.1:3000",
    });
    const signature = nacl.sign.detached(new TextEncoder().encode(message), keypair.secretKey);
    expect(verifyWalletSignature(wallet, message, bs58.encode(signature))).toBe(true);
    expect(verifyWalletSignature(wallet, message + "x", bs58.encode(signature))).toBe(false);
    const other = Keypair.generate();
    const forged = nacl.sign.detached(new TextEncoder().encode(message), other.secretKey);
    expect(verifyWalletSignature(wallet, message, bs58.encode(forged))).toBe(false);
    expect(message).toContain("World Secret Santa wants you to sign in");
    expect(message).not.toContain("Wishglow");
  });
});
