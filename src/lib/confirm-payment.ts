export type RpcCall = (method: string, params: unknown[]) => Promise<unknown>;

export type SignatureState = "confirmed" | "failed" | "pending";

export type WaitOptions = {
  timeoutMs?: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Browser JSON-RPC over HTTP. Confirmation must not open a WebSocket. */
export function httpRpc(endpoint: string, fetchImpl: typeof fetch = fetch): RpcCall {
  return async (method, params) => {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
      result?: unknown;
    } | null;
    if (!response.ok || !body || body.error) {
      throw new Error("rpc");
    }
    return body.result;
  };
}

export async function readSignatureState(rpc: RpcCall, signature: string): Promise<SignatureState> {
  const result = (await rpc("getSignatureStatuses", [
    [signature],
    { searchTransactionHistory: true },
  ])) as {
    value?: Array<null | { err?: unknown; confirmationStatus?: string | null }>;
  } | null;
  const value = result?.value?.[0];
  if (!value) return "pending";
  if (value.err) return "failed";
  if (value.confirmationStatus === "confirmed" || value.confirmationStatus === "finalized") {
    return "confirmed";
  }
  return "pending";
}

/**
 * Poll signature status over HTTP until the payment confirms, fails, or the wait ends.
 * A slow network stays pending. It is not treated as a failed payment.
 */
export async function waitForHttpConfirmation(
  rpc: RpcCall,
  signature: string,
  options: WaitOptions = {},
): Promise<SignatureState> {
  const timeoutMs = options.timeoutMs ?? 90_000;
  const intervalMs = options.intervalMs ?? 2_500;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? sleepMs;
  const started = now();
  while (now() - started < timeoutMs) {
    try {
      const state = await readSignatureState(rpc, signature);
      if (state === "confirmed" || state === "failed") return state;
    } catch {
      // A dropped poll is not a failed payment.
    }
    if (now() - started + intervalMs >= timeoutMs) break;
    await sleep(intervalMs);
  }
  try {
    return await readSignatureState(rpc, signature);
  } catch {
    return "pending";
  }
}

export async function latestBlockhash(rpc: RpcCall): Promise<{
  blockhash: string;
  lastValidBlockHeight: number;
}> {
  const result = (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }])) as {
    value?: { blockhash?: string; lastValidBlockHeight?: number };
    blockhash?: string;
    lastValidBlockHeight?: number;
  } | null;
  const blockhash = result?.value?.blockhash ?? result?.blockhash ?? "";
  const lastValidBlockHeight = Number(
    result?.value?.lastValidBlockHeight ?? result?.lastValidBlockHeight ?? 0,
  );
  if (!blockhash || !Number.isFinite(lastValidBlockHeight) || lastValidBlockHeight <= 0) {
    throw new Error("blockhash");
  }
  return { blockhash, lastValidBlockHeight };
}
