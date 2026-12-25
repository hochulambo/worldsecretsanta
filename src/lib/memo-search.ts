import type { ChainTransaction } from "./payment";

export type MemoSearchResult =
  | { outcome: "found"; tx: ChainTransaction }
  | { outcome: "failed"; tx: ChainTransaction }
  | { outcome: "notFound" }
  | { outcome: "incomplete" };

export type MemoPageResult = MemoSearchResult & {
  pageComplete: boolean;
  sawOlderThanWindow: boolean;
};

export type SignatureRef = {
  signature: string;
  blockTime: number | null;
  err: unknown;
};

export type MemoSearchWindow = {
  startSec: number;
  endSec: number;
};

export const MEMO_SIGNATURE_PAGE = 40;
export const MEMO_SEARCH_MAX_PAGES = 3;
export const MEMO_SEARCH_FETCH_BUDGET = 6;

type ScanState = {
  inspected: Map<string, ChainTransaction>;
  found: ChainTransaction | null;
  failed: ChainTransaction | null;
  before: string | undefined;
  covered: boolean;
};

const scans = new Map<string, ScanState>();

export function resetMemoSearchCacheForTests(): void {
  scans.clear();
}

function stateFor(recipient: string, memo: string): ScanState {
  const key = `${recipient}\n${memo}`;
  const existing = scans.get(key);
  if (existing) return existing;
  const created: ScanState = {
    inspected: new Map(),
    found: null,
    failed: null,
    before: undefined,
    covered: false,
  };
  scans.set(key, created);
  return created;
}

export function signatureOutsideWindow(blockTime: number | null, window: MemoSearchWindow): boolean {
  if (blockTime == null || !Number.isFinite(blockTime)) return false;
  return blockTime < window.startSec || blockTime > window.endSec;
}

/**
 * Inspect one page of recipient signatures. A failed or missing transaction lookup
 * is incomplete, not a definite miss. The caller decides whether the window is covered.
 */
export async function scanMemoPage(input: {
  recipient: string;
  memo: string;
  window: MemoSearchWindow;
  signatures: SignatureRef[];
  getTransaction: (signature: string) => Promise<ChainTransaction>;
  fetchBudget?: number;
}): Promise<MemoPageResult> {
  const state = stateFor(input.recipient, input.memo);
  if (state.found) {
    return { outcome: "found", tx: state.found, pageComplete: true, sawOlderThanWindow: false };
  }

  let fetches = 0;
  const budget = input.fetchBudget ?? MEMO_SEARCH_FETCH_BUDGET;
  let sawOlderThanWindow = false;

  for (const item of input.signatures) {
    if (item.blockTime != null && item.blockTime < input.window.startSec) {
      sawOlderThanWindow = true;
    }
    if (signatureOutsideWindow(item.blockTime, input.window)) continue;

    let tx = state.inspected.get(item.signature);
    if (!tx) {
      if (fetches >= budget) {
        return { outcome: "incomplete", pageComplete: false, sawOlderThanWindow };
      }
      fetches += 1;
      try {
        tx = await input.getTransaction(item.signature);
      } catch {
        return { outcome: "incomplete", pageComplete: false, sawOlderThanWindow };
      }
      if (!tx.found) {
        return { outcome: "incomplete", pageComplete: false, sawOlderThanWindow };
      }
      state.inspected.set(item.signature, tx);
    }

    if (!tx.memos.some((memo) => memo.includes(input.memo))) continue;
    if (tx.success) {
      state.found = tx;
      return { outcome: "found", tx, pageComplete: true, sawOlderThanWindow };
    }
    state.failed = tx;
  }

  if (state.failed) {
    return {
      outcome: "failed",
      tx: state.failed,
      pageComplete: true,
      sawOlderThanWindow,
    };
  }
  return { outcome: "notFound", pageComplete: true, sawOlderThanWindow };
}

export function cachedMemoFailure(recipient: string, memo: string): ChainTransaction | null {
  return stateFor(recipient, memo).failed;
}

export function memoSearchCursor(recipient: string, memo: string): string | undefined {
  return stateFor(recipient, memo).before;
}

export function memoSearchCovered(recipient: string, memo: string): boolean {
  return stateFor(recipient, memo).covered;
}

/** Remember how far the recipient history has been scanned, so the next poll can continue. */
export function rememberMemoSearchProgress(
  recipient: string,
  memo: string,
  before: string | undefined,
  covered: boolean,
): void {
  const state = stateFor(recipient, memo);
  state.before = before;
  if (covered) state.covered = true;
}
