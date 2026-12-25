import { lamportsOf } from "./lamports";

/** Fill percent for the bar. A partial gift never looks full, and a tiny gift still gets a sliver. */
export function fundingFillPercent(
  fundedLamports: string | number | bigint,
  amountLamports: string | number | bigint,
): number {
  const funded = lamportsOf(fundedLamports);
  const amount = lamportsOf(amountLamports);
  if (amount <= BigInt(0) || funded <= BigInt(0)) return 0;
  if (funded >= amount) return 100;
  const raw = Number((funded * BigInt("10000")) / amount) / 100;
  return Math.min(99, Math.max(raw, 2));
}

export function fundingIsFull(
  fundedLamports: string | number | bigint,
  amountLamports: string | number | bigint,
): boolean {
  const amount = lamportsOf(amountLamports);
  return amount > BigInt(0) && lamportsOf(fundedLamports) >= amount;
}
