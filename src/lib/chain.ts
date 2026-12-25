import { Connection, PublicKey } from "@solana/web3.js";
import { serverRpcUrl } from "./config";
import { parseRpcTransaction, type ChainTransaction } from "./payment";

export type ChainClient = {
  getTransaction(signature: string): Promise<ChainTransaction>;
  findMemoPayment(recipient: string, memo: string): Promise<ChainTransaction | null>;
  getBlockHeight(): Promise<number>;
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

export function liveChainClient(): ChainClient {
  const client: ChainClient = {
    async getTransaction(signature: string): Promise<ChainTransaction> {
      if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) {
        return emptyTransaction(signature);
      }
      const connection = new Connection(serverRpcUrl(), "confirmed");
      for (let attempt = 0; attempt < 8; attempt += 1) {
        let status;
        try {
          status = await connection.getSignatureStatus(signature, {
            searchTransactionHistory: true,
          });
        } catch {
          return emptyTransaction(signature);
        }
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

    async findMemoPayment(recipient: string, memo: string): Promise<ChainTransaction | null> {
      let address: PublicKey;
      try {
        address = new PublicKey(recipient);
      } catch {
        return null;
      }
      const connection = new Connection(serverRpcUrl(), "confirmed");
      let signatures;
      try {
        signatures = await connection.getSignaturesForAddress(address, { limit: 40 });
      } catch {
        return null;
      }
      for (const item of signatures) {
        if (item.err) continue;
        const tx = await client.getTransaction(item.signature);
        if (tx.found && tx.success && tx.memos.some((itemMemo) => itemMemo.includes(memo))) {
          return tx;
        }
      }
      return null;
    },

    async getBlockHeight(): Promise<number> {
      const connection = new Connection(serverRpcUrl(), "confirmed");
      return connection.getBlockHeight("confirmed");
    },
  };
  return client;
}

export function chainClient(): ChainClient {
  return overrideClient ?? liveChainClient();
}
