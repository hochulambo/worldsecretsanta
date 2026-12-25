const REJECTED = /user rejected|rejected the request|user denied|request rejected by user/i;

function rejectionCode(value: unknown): boolean {
  return value === 4001 || value === "4001";
}

/** True only for an explicit wallet rejection, including nested adapter causes. */
export function isExplicitWalletRejection(error: unknown, depth = 0): boolean {
  if (error == null || depth > 6) return false;
  if (typeof error === "string") return REJECTED.test(error);
  if (typeof error !== "object") return false;
  const row = error as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
    error?: unknown;
    cause?: unknown;
  };
  if (rejectionCode(row.code)) return true;
  if (typeof row.name === "string" && /user.?rejected/i.test(row.name)) return true;
  if (typeof row.message === "string" && REJECTED.test(row.message)) return true;
  return isExplicitWalletRejection(row.error, depth + 1) || isExplicitWalletRejection(row.cause, depth + 1);
}

/** Clear a pending payment only when the wallet rejected and no signature is known. */
export function walletRejectionAllowsRetry(error: unknown, signature: string | null): boolean {
  if (signature) return false;
  return isExplicitWalletRejection(error);
}
