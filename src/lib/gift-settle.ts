import { waitForHttpConfirmation, type RpcCall, type WaitOptions } from "./confirm-payment";
import type { PendingPayment } from "./pending-payment";

export type VerifyResult =
  | { ok: true; creditUnlocked: boolean }
  | { ok: false; retryable: boolean; message: string };

export type RecoverResult =
  | { status: "recorded"; creditUnlocked: boolean; signature?: string | null }
  | { status: "stillChecking"; signature?: string | null }
  | { status: "retryAllowed"; reason: "failed" | "expired" }
  | { status: "error"; message: string };

export type SettleOutcome =
  | { kind: "recorded"; creditUnlocked: boolean; signature: string | null }
  | { kind: "stillChecking"; signature: string | null }
  | { kind: "retryAllowed"; reason: "failed" | "expired" }
  | { kind: "error"; message: string; signature: string | null };

export type SettleDeps = {
  rpc: RpcCall;
  verify: (intentId: string, signature: string) => Promise<VerifyResult>;
  recover: (pending: PendingPayment) => Promise<RecoverResult>;
  wait?: WaitOptions;
  verifyAttempts?: number;
};

const RETRYABLE = /not found|not confirmed|could not verify|network|rpc/i;

export function verifyFailureIsRetryable(message: string, status: number): boolean {
  if (status === 429 || status >= 500) return true;
  return RETRYABLE.test(message);
}

async function verifyUntilSettled(
  pending: PendingPayment,
  signature: string,
  deps: SettleDeps,
): Promise<SettleOutcome> {
  const attempts = deps.verifyAttempts ?? 3;
  let lastMessage = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = await deps.verify(pending.intentId, signature);
    if (result.ok) {
      return { kind: "recorded", creditUnlocked: result.creditUnlocked, signature };
    }
    lastMessage = result.message;
    if (!result.retryable) {
      const recovered = await deps.recover({ ...pending, signature });
      return outcomeFromRecover(recovered, signature, lastMessage);
    }
  }
  const recovered = await deps.recover({ ...pending, signature });
  if (recovered.status === "recorded" || recovered.status === "retryAllowed") {
    return outcomeFromRecover(recovered, signature, lastMessage);
  }
  return { kind: "stillChecking", signature };
}

function outcomeFromRecover(
  recovered: RecoverResult,
  signature: string | null,
  fallback: string,
): SettleOutcome {
  if (recovered.status === "recorded") {
    return {
      kind: "recorded",
      creditUnlocked: recovered.creditUnlocked,
      signature: recovered.signature ?? signature,
    };
  }
  if (recovered.status === "retryAllowed") {
    return { kind: "retryAllowed", reason: recovered.reason };
  }
  if (recovered.status === "error") {
    return { kind: "error", message: recovered.message || fallback, signature };
  }
  return { kind: "stillChecking", signature: recovered.signature ?? signature };
}

/** Confirm and record a payment that may already be on chain. Never asks for a second signature. */
export async function settlePendingPayment(
  pending: PendingPayment,
  deps: SettleDeps,
): Promise<SettleOutcome> {
  if (pending.signature) {
    const state = await waitForHttpConfirmation(deps.rpc, pending.signature, deps.wait);
    if (state === "failed") {
      const recovered = await deps.recover(pending);
      if (recovered.status === "recorded" || recovered.status === "retryAllowed") {
        return outcomeFromRecover(recovered, pending.signature, "");
      }
      return { kind: "stillChecking", signature: pending.signature };
    }
    if (state === "confirmed") {
      return verifyUntilSettled(pending, pending.signature, deps);
    }
  }
  const recovered = await deps.recover(pending);
  return outcomeFromRecover(recovered, pending.signature, "");
}
