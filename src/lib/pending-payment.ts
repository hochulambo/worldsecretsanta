export type PendingPayment = {
  wishId: string;
  intentId: string;
  signature: string | null;
  recipient: string;
  lamports: number;
  memo: string;
  tipLamports: number;
  tipRecipient: string | null;
  feeLamports: number;
  feeRecipient: string | null;
  feePercent: number;
  lastValidBlockHeight: number | null;
  startedAt: number;
};

const KEY = "wss_pending_gifts";
const LEGACY_KEY = "wss_pending_gift";

let memoryPending = new Map<string, PendingPayment>();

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

function parsePending(value: unknown): PendingPayment | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<PendingPayment>;
  if (typeof row.wishId !== "string" || typeof row.intentId !== "string") return null;
  if (typeof row.recipient !== "string" || typeof row.memo !== "string") return null;
  if (typeof row.lamports !== "number") return null;
  return {
    wishId: row.wishId,
    intentId: row.intentId,
    signature: typeof row.signature === "string" ? row.signature : null,
    recipient: row.recipient,
    lamports: row.lamports,
    memo: row.memo,
    tipLamports: typeof row.tipLamports === "number" ? row.tipLamports : 0,
    tipRecipient: typeof row.tipRecipient === "string" ? row.tipRecipient : null,
    feeLamports: typeof row.feeLamports === "number" ? row.feeLamports : 0,
    feeRecipient: typeof row.feeRecipient === "string" ? row.feeRecipient : null,
    feePercent: typeof row.feePercent === "number" ? row.feePercent : 0,
    lastValidBlockHeight:
      typeof row.lastValidBlockHeight === "number" ? row.lastValidBlockHeight : null,
    startedAt: typeof row.startedAt === "number" ? row.startedAt : Date.now(),
  };
}

function readStore(store: Storage): Map<string, PendingPayment> {
  const next = new Map<string, PendingPayment>();
  const raw = store.getItem(KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      const rows = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object"
          ? Object.values(parsed as Record<string, unknown>)
          : [];
      for (const row of rows) {
        const pending = parsePending(row);
        if (pending) next.set(pending.intentId, pending);
      }
    } catch {
      // Fall through and still try the old single-payment key.
    }
  }
  const legacy = parsePending(safeJson(store.getItem(LEGACY_KEY)));
  if (legacy && !next.has(legacy.intentId)) next.set(legacy.intentId, legacy);
  if (legacy) {
    writeStore(store, next);
    try {
      store.removeItem(LEGACY_KEY);
    } catch {
      // The migrated copy is already stored under the new key.
    }
  }
  return next;
}

function safeJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function writeStore(store: Storage, payments: Map<string, PendingPayment>): void {
  const payload: Record<string, PendingPayment> = {};
  for (const [intentId, payment] of payments) payload[intentId] = payment;
  store.setItem(KEY, JSON.stringify(payload));
}

function loadAll(): Map<string, PendingPayment> {
  const store = storage();
  if (!store) return new Map(memoryPending);
  const loaded = readStore(store);
  memoryPending = new Map(loaded);
  return loaded;
}

function saveAll(payments: Map<string, PendingPayment>): void {
  memoryPending = new Map(payments);
  const store = storage();
  if (!store) return;
  try {
    writeStore(store, payments);
  } catch {
    // Memory still holds the pending payments if storage rejects the write.
  }
}

export function readPendingPayments(): PendingPayment[] {
  return [...loadAll().values()].sort((a, b) => b.startedAt - a.startedAt);
}

export function readPendingPayment(intentId?: string): PendingPayment | null {
  const payments = loadAll();
  if (intentId) return payments.get(intentId) ?? null;
  return readPendingPayments()[0] ?? null;
}

export function readPendingPaymentForWish(wishId: string): PendingPayment | null {
  return readPendingPayments().find((payment) => payment.wishId === wishId) ?? null;
}

export function writePendingPayment(value: PendingPayment): void {
  const payments = loadAll();
  payments.set(value.intentId, value);
  saveAll(payments);
}

export function clearPendingPayment(intentId?: string): void {
  if (!intentId) {
    memoryPending = new Map();
    const store = storage();
    if (!store) return;
    try {
      store.removeItem(KEY);
      store.removeItem(LEGACY_KEY);
    } catch {
      // Ignore storage failures after the in-memory copy is cleared.
    }
    return;
  }
  const payments = loadAll();
  payments.delete(intentId);
  saveAll(payments);
}
