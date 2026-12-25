import { PublicKey } from "@solana/web3.js";
import { LAMPORTS_PER_SOL } from "./config";

/** Smallest tip that can fund a new system account and still be a real transfer. */
export const MIN_TIP_LAMPORTS = 1_000_000;
export const MIN_TIP_SOL = MIN_TIP_LAMPORTS / LAMPORTS_PER_SOL;

/** Custom tips above this are refused so a typo cannot drain a wallet. */
export const MAX_TIP_LAMPORTS = 1 * LAMPORTS_PER_SOL;
export const MAX_TIP_SOL = MAX_TIP_LAMPORTS / LAMPORTS_PER_SOL;

export type TipChoice = "none" | "5" | "10" | "custom";

export function projectTipWallet(): string | null {
  const raw = process.env.PROJECT_TIP_WALLET?.trim() ?? "";
  if (raw === "") return null;
  try {
    return new PublicKey(raw).toBase58();
  } catch {
    return null;
  }
}

export function tipWalletForGift(input: {
  giver: string;
  recipient: string;
}): string | null {
  const wallet = projectTipWallet();
  if (!wallet) return null;
  if (wallet === input.giver || wallet === input.recipient) return null;
  return wallet;
}

export function parseTipChoice(value: unknown): TipChoice {
  if (value === "5" || value === "10" || value === "custom") return value;
  return "none";
}

/** Percent tip in lamports. Does not raise a short amount up to the minimum. */
export function percentTipLamports(giftLamports: number, percent: 5 | 10): number {
  if (!Number.isFinite(giftLamports) || giftLamports <= 0) return 0;
  return Math.round((giftLamports * percent) / 100);
}

/** A 5% or 10% choice is offered only when that exact amount can land. */
export function percentTipOffered(giftLamports: number, percent: 5 | 10): boolean {
  const tipLamports = percentTipLamports(giftLamports, percent);
  return tipLamports >= MIN_TIP_LAMPORTS && tipLamports <= MAX_TIP_LAMPORTS;
}

export function quoteTip(input: {
  giftLamports: number;
  choice: TipChoice;
  customSol?: unknown;
  tipWallet: string | null;
}): { tipLamports: number; tipRecipient: string | null } | { error: string } {
  if (input.choice === "none" || !input.tipWallet) {
    return { tipLamports: 0, tipRecipient: null };
  }

  let tipLamports = 0;
  if (input.choice === "5" || input.choice === "10") {
    tipLamports = percentTipLamports(input.giftLamports, input.choice === "5" ? 5 : 10);
  } else {
    const amount = typeof input.customSol === "number" ? input.customSol : Number(input.customSol);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { error: "Enter a custom tip in SOL, or choose no tip." };
    }
    tipLamports = Math.round(amount * LAMPORTS_PER_SOL);
  }

  if (tipLamports < MIN_TIP_LAMPORTS) {
    return {
      error: `A tip must be at least ${MIN_TIP_SOL} SOL so the transfer can land. Choose no tip or a larger tip.`,
    };
  }
  if (tipLamports > MAX_TIP_LAMPORTS) {
    return { error: `A tip can be at most ${MAX_TIP_SOL} SOL.` };
  }
  return { tipLamports, tipRecipient: input.tipWallet };
}
