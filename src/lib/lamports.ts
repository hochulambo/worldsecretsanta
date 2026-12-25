import { LAMPORTS_PER_SOL } from "./config";

/**
 * Technical ceiling for one personal wish or gift: 1,000,000 SOL.
 * That amount, its fee, and a later sum all stay inside the safe-integer
 * range. This is not a product maximum and is not shown as one.
 */
export const MAX_WISH_SOL = 1_000_000;
export const PERSONAL_LAMPORTS_GUARD = BigInt(MAX_WISH_SOL) * BigInt(LAMPORTS_PER_SOL);

const SAFE_MAX = BigInt(Number.MAX_SAFE_INTEGER);

export function lamportsOf(value: string | number | bigint | null | undefined): bigint {
  if (value == null || value === "") return BigInt(0);
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return BigInt(0);
    return BigInt(Math.trunc(value));
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return BigInt(0);
  return BigInt(trimmed);
}

/** JSON keeps a number while the value is a safe integer, and an exact string after that. */
export function lamportsJson(value: string | number | bigint | null | undefined): number | string {
  const lamports = lamportsOf(value);
  if (lamports <= SAFE_MAX && lamports >= -SAFE_MAX) return Number(lamports);
  return lamports.toString();
}

export function addLamports(
  left: string | number | bigint | null | undefined,
  right: string | number | bigint | null | undefined,
): bigint {
  return lamportsOf(left) + lamportsOf(right);
}

/**
 * Parse a SOL amount into lamports from the typed decimal text.
 * More than 9 decimal places is rejected. No floating-point multiply.
 */
export function parseSolLamports(value: unknown): { lamports: bigint } | { error: string } {
  const raw =
    typeof value === "string"
      ? value.trim().replace(",", ".")
      : typeof value === "number" && Number.isFinite(value)
        ? String(value)
        : "";
  if (!/^\d+(\.\d+)?$/.test(raw)) return { error: "Enter an amount in SOL." };
  const [wholeRaw, fracRaw = ""] = raw.split(".");
  if (fracRaw.length > 9) return { error: "Enter an amount in SOL." };
  const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
  const frac = fracRaw.padEnd(9, "0");
  const lamports = BigInt(whole) * BigInt(LAMPORTS_PER_SOL) + BigInt(frac);
  if (lamports <= BigInt(0)) return { error: "Enter an amount in SOL." };
  return { lamports };
}

export function solTextFromLamports(value: string | number | bigint): string {
  const lamports = lamportsOf(value);
  const negative = lamports < BigInt(0);
  const abs = negative ? -lamports : lamports;
  const whole = abs / BigInt(LAMPORTS_PER_SOL);
  const frac = (abs % BigInt(LAMPORTS_PER_SOL)).toString().padStart(9, "0").replace(/0+$/, "");
  const text = frac ? `${whole.toString()}.${frac}` : whole.toString();
  return negative ? `-${text}` : text;
}
