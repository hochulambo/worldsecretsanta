export type PendingPayment = {
  wishId: string;
  intentId: string;
  signature: string | null;
  recipient: string;
  lamports: number;
  memo: string;
  tipLamports: number;
  tipRecipient: string | null;
  lastValidBlockHeight: number | null;
  startedAt: number;
};

const KEY = "wss_pending_gift";

let memoryPending: PendingPayment | null = null;

function storage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const probe = "__wss_pending_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

function parsePending(raw: string | null): PendingPayment | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingPayment>;
    if (!value || typeof value.wishId !== "string" || typeof value.intentId !== "string") return null;
    if (typeof value.recipient !== "string" || typeof value.memo !== "string") return null;
    if (typeof value.lamports !== "number") return null;
    return {
      wishId: value.wishId,
      intentId: value.intentId,
      signature: typeof value.signature === "string" ? value.signature : null,
      recipient: value.recipient,
      lamports: value.lamports,
      memo: value.memo,
      tipLamports: typeof value.tipLamports === "number" ? value.tipLamports : 0,
      tipRecipient: typeof value.tipRecipient === "string" ? value.tipRecipient : null,
      lastValidBlockHeight:
        typeof value.lastValidBlockHeight === "number" ? value.lastValidBlockHeight : null,
      startedAt: typeof value.startedAt === "number" ? value.startedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function readPendingPayment(): PendingPayment | null {
  const store = storage();
  if (!store) return memoryPending;
  return parsePending(store.getItem(KEY)) ?? memoryPending;
}

export function writePendingPayment(value: PendingPayment): void {
  memoryPending = value;
  const store = storage();
  if (!store) return;
  try {
    store.setItem(KEY, JSON.stringify(value));
  } catch {
    // Memory still holds the pending payment if storage rejects the write.
  }
}

export function clearPendingPayment(intentId?: string): void {
  const current = readPendingPayment();
  if (intentId && current && current.intentId !== intentId) return;
  memoryPending = null;
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(KEY);
  } catch {
    // Ignore storage failures after the in-memory copy is cleared.
  }
}
