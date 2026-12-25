import { Connection, PublicKey } from "@solana/web3.js";
import { serverRpcUrl } from "./config";

/** Rent minimum the network returned for an empty system account. Used only if the live check fails. */
export const FEE_RENT_FALLBACK_LAMPORTS = 329_600;

export type FeeDestination = {
  lamports: number;
  rentLamports: number;
};

type FeeLandReader = (wallet: string) => Promise<FeeDestination>;

let landReader: FeeLandReader | null = null;

export function setFeeLandReaderForTests(reader: FeeLandReader | null): void {
  landReader = reader;
}

export function projectFeeWallet(): string | null {
  const raw = process.env.PROJECT_FEE_WALLET?.trim() ?? "";
  if (raw === "") return null;
  try {
    return new PublicKey(raw).toBase58();
  } catch {
    return null;
  }
}

/** Default 5. Accepts 0 to 10. Anything else turns the fee off. */
export function projectFeePercent(): number {
  const raw = process.env.PROJECT_FEE_PERCENT?.trim() ?? "";
  if (raw === "") return 5;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 10) return 0;
  return value;
}

export function projectFeeEnabled(): boolean {
  return projectFeeWallet() !== null && projectFeePercent() > 0;
}

/** Whole lamports. Does not raise a short fee up to the old tip minimum. */
export function projectFeeLamports(giftLamports: number, percent = projectFeePercent()): number {
  if (!Number.isFinite(giftLamports) || giftLamports <= 0) return 0;
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  const gift = BigInt(Math.trunc(giftLamports));
  const milli = BigInt(Math.round(percent * 1000));
  const denom = BigInt("100000");
  const fee = (gift * milli + denom / BigInt(2)) / denom;
  if (fee > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER;
  return Number(fee);
}

export function feeWalletForGift(input: { giver: string; recipient: string }): string | null {
  if (!projectFeeEnabled()) return null;
  const wallet = projectFeeWallet();
  if (!wallet) return null;
  if (wallet === input.giver || wallet === input.recipient) return null;
  return wallet;
}

async function readDestination(wallet: string): Promise<FeeDestination> {
  if (landReader) return landReader(wallet);
  const connection = new Connection(serverRpcUrl(), "confirmed");
  const address = new PublicKey(wallet);
  const [info, rent] = await Promise.all([
    connection.getAccountInfo(address, "confirmed"),
    connection.getMinimumBalanceForRentExemption(0, "confirmed"),
  ]);
  return {
    lamports: info?.lamports ?? 0,
    rentLamports: rent > 0 ? rent : FEE_RENT_FALLBACK_LAMPORTS,
  };
}

/**
 * A funded system account can receive any fee. An emptied account can receive a fee
 * only when that fee itself meets the rent minimum. A fee that cannot land is skipped
 * so the gift still goes through.
 */
export async function projectFeeCanLand(wallet: string, feeLamports: number): Promise<boolean> {
  if (feeLamports <= 0) return true;
  try {
    const destination = await readDestination(wallet);
    if (destination.lamports > 0) return true;
    return feeLamports >= destination.rentLamports;
  } catch {
    return feeLamports >= FEE_RENT_FALLBACK_LAMPORTS;
  }
}

export async function quoteProjectFee(input: {
  giftLamports: number;
  giver: string;
  recipient: string;
  charity: boolean;
}): Promise<{ feeLamports: number; feeRecipient: string | null; feePercent: number }> {
  const feePercent = projectFeePercent();
  if (input.charity || !projectFeeEnabled()) {
    return { feeLamports: 0, feeRecipient: null, feePercent: 0 };
  }
  const feeRecipient = feeWalletForGift({ giver: input.giver, recipient: input.recipient });
  if (!feeRecipient) return { feeLamports: 0, feeRecipient: null, feePercent };
  const feeLamports = projectFeeLamports(input.giftLamports, feePercent);
  if (feeLamports <= 0) return { feeLamports: 0, feeRecipient: null, feePercent };
  if (!(await projectFeeCanLand(feeRecipient, feeLamports))) {
    return { feeLamports: 0, feeRecipient: null, feePercent };
  }
  return { feeLamports, feeRecipient, feePercent };
}
