import { Connection, PublicKey } from "@solana/web3.js";
import { serverRpcUrl } from "./config";
import {
  MEMO_SEARCH_FETCH_BUDGET,
  MEMO_SEARCH_MAX_PAGES,
  MEMO_SIGNATURE_PAGE,
  cachedMemoFailure,
  memoSearchCovered,
  memoSearchCursor,
  rememberMemoSearchProgress,
  scanMemoPage,
  type MemoSearchResult,
  type MemoSearchWindow,
} from "./memo-search";
import { parseRpcTransaction, type ChainTransaction } from "./payment";

export type { MemoSearchResult, MemoSearchWindow };

export type ChainClient = {
  getTransaction(signature: string): Promise<ChainTransaction>;
  findMemoPayment(
    recipient: string,
    memo: string,
    window: MemoSearchWindow,
  ): Promise<MemoSearchResult>;
  getBlockHeight(): Promise<number>;
  getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }>;
};

let overrideClient: ChainClient | null = null;

export function setChainClientForTests(client: ChainClient | null): void {
  overrideClient = client;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emptyTransaction(signature: string): ChainTransaction {
  return parseRpcTransaction(signature, null, false);
}

async function readTransactionOnce(connection: Connection, signature: string): Promise<ChainTransaction> {
  const raw = await connection.getParsedTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!raw) return emptyTransaction(signature);
  return parseRpcTransaction(
    signature,
    raw as unknown as Parameters<typeof parseRpcTransaction>[1],
    true,
  );
}

export function liveChainClient(): ChainClient {
  const client: ChainClient = {
    async getTransaction(signature: string): Promise<ChainTransaction> {
      if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) {
        return emptyTransaction(signature);
      }
      const connection = new Connection(serverRpcUrl(), "confirmed");
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const status = await connection.getSignatureStatus(signature, {
          searchTransactionHistory: true,
        });
        const confirmation = status.value?.confirmationStatus;
        const confirmed = confirmation === "confirmed" || confirmation === "finalized";
        const raw = await connection.getParsedTransaction(signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
        if (raw) {
          return parseRpcTransaction(
            signature,
            raw as unknown as Parameters<typeof parseRpcTransaction>[1],
            confirmed || raw.slot > 0,
          );
        }
        if (status.value?.err) {
          return {
            signature,
            found: true,
            confirmed: true,
            success: false,
            signers: [],
            transfers: [],
            memos: [],
            blockTime: null,
          };
        }
        await sleep(750);
      }
      return emptyTransaction(signature);
    },

    async findMemoPayment(
      recipient: string,
      memo: string,
      window: MemoSearchWindow,
    ): Promise<MemoSearchResult> {
      let address: PublicKey;
      try {
        address = new PublicKey(recipient);
      } catch {
        return { outcome: "incomplete" };
      }
      const connection = new Connection(serverRpcUrl(), "confirmed");
      let fetches = 0;
      const loadPage = async (before: string | undefined) => {
        const signatures = await connection.getSignaturesForAddress(address, {
          limit: MEMO_SIGNATURE_PAGE,
          before,
        });
        const scanned = await scanMemoPage({
          recipient,
          memo,
          window,
          signatures: signatures.map((item) => ({
            signature: item.signature,
            blockTime: item.blockTime ?? null,
            err: item.err,
          })),
          fetchBudget: Math.max(0, MEMO_SEARCH_FETCH_BUDGET - fetches),
          getTransaction: async (signature) => {
            fetches += 1;
            return readTransactionOnce(connection, signature);
          },
        });
        return { signatures, scanned };
      };
      const finishCovered = (): MemoSearchResult => {
        rememberMemoSearchProgress(recipient, memo, memoSearchCursor(recipient, memo), true);
        const failed = cachedMemoFailure(recipient, memo);
        if (failed) return { outcome: "failed", tx: failed };
        return { outcome: "notFound" };
      };

      // Always re-read the newest page so a payment that lands later is still seen.
      let newest;
      try {
        newest = await loadPage(undefined);
      } catch {
        return { outcome: "incomplete" };
      }
      if (newest.scanned.outcome === "found") return newest.scanned;
      if (!newest.scanned.pageComplete) return { outcome: "incomplete" };
      const newestEnded = newest.signatures.length < MEMO_SIGNATURE_PAGE;
      if (newest.scanned.sawOlderThanWindow || newestEnded) return finishCovered();

      const newestOldest = newest.signatures[newest.signatures.length - 1]?.signature;
      if (!newestOldest) return { outcome: "incomplete" };
      if (!memoSearchCursor(recipient, memo)) {
        rememberMemoSearchProgress(recipient, memo, newestOldest, false);
      }

      // Older pages continue from the saved cursor so a long history is not restarted every poll.
      let before = memoSearchCursor(recipient, memo);
      for (let page = 1; page < MEMO_SEARCH_MAX_PAGES; page += 1) {
        let loaded;
        try {
          loaded = await loadPage(before);
        } catch {
          return { outcome: "incomplete" };
        }
        if (loaded.scanned.outcome === "found") return loaded.scanned;
        if (!loaded.scanned.pageComplete) return { outcome: "incomplete" };
        const historyEnded = loaded.signatures.length < MEMO_SIGNATURE_PAGE;
        if (loaded.scanned.sawOlderThanWindow || historyEnded) return finishCovered();
        const oldest = loaded.signatures[loaded.signatures.length - 1]?.signature;
        if (!oldest) return { outcome: "incomplete" };
        before = oldest;
        rememberMemoSearchProgress(recipient, memo, before, false);
      }
      if (memoSearchCovered(recipient, memo)) return finishCovered();
      return { outcome: "incomplete" };
    },

    async getBlockHeight(): Promise<number> {
      const connection = new Connection(serverRpcUrl(), "confirmed");
      return connection.getBlockHeight("confirmed");
    },

    async getLatestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
      const connection = new Connection(serverRpcUrl(), "confirmed");
      const latest = await connection.getLatestBlockhash("confirmed");
      return { blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight };
    },
  };
  return client;
}

export function chainClient(): ChainClient {
  return overrideClient ?? liveChainClient();
}
