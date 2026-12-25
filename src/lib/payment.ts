import { MEMO_PROGRAM_ID } from "./config";

export type TokenTransfer = {
  from: string;
  to: string;
  lamports: number;
};

export type ChainTransaction = {
  signature: string;
  found: boolean;
  confirmed: boolean;
  success: boolean;
  signers: string[];
  transfers: TokenTransfer[];
  memos: string[];
  blockTime?: number | null;
};

export type PaymentExpectation = {
  signature: string;
  sender: string;
  recipient: string;
  lamports: number;
  memo: string;
  signatureAlreadyUsed: boolean;
};

export type PaymentCheck =
  | { ok: true }
  | { ok: false; reason: string };

type RpcInstruction = {
  programId?: string | { toBase58?: () => string; toString?: () => string };
  program?: string;
  parsed?: unknown;
  data?: string;
  accounts?: string[];
};

type RpcTx = {
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    innerInstructions?: { instructions?: RpcInstruction[] }[] | null;
  } | null;
  transaction?: {
    signatures?: string[];
    message?: {
      accountKeys?: Array<string | { pubkey?: string | { toBase58?: () => string }; signer?: boolean }>;
      instructions?: RpcInstruction[];
    };
  };
};

function keyString(
  key: string | { pubkey?: string | { toBase58?: () => string }; toBase58?: () => string } | undefined,
): string {
  if (!key) return "";
  if (typeof key === "string") return key;
  if (typeof key.toBase58 === "function") return key.toBase58();
  const pubkey = key.pubkey;
  if (!pubkey) return "";
  if (typeof pubkey === "string") return pubkey;
  return typeof pubkey.toBase58 === "function" ? pubkey.toBase58() : "";
}

function programIdString(programId: RpcInstruction["programId"]): string {
  if (!programId) return "";
  if (typeof programId === "string") return programId;
  if (typeof programId.toBase58 === "function") return programId.toBase58();
  return programId.toString?.() ?? "";
}

function parseTransfer(ix: RpcInstruction): TokenTransfer | null {
  const parsed = ix.parsed;
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as {
    type?: string;
    info?: { source?: string; destination?: string; lamports?: number };
  };
  if (record.type !== "transfer" || !record.info) return null;
  const lamports = Number(record.info.lamports);
  if (!record.info.source || !record.info.destination || !Number.isFinite(lamports)) {
    return null;
  }
  return {
    from: record.info.source,
    to: record.info.destination,
    lamports,
  };
}

function parseMemo(ix: RpcInstruction): string | null {
  const programId = programIdString(ix.programId);
  if (ix.program === "spl-memo" || programId === MEMO_PROGRAM_ID) {
    if (typeof ix.parsed === "string") return ix.parsed;
    if (ix.parsed && typeof ix.parsed === "object" && "memo" in ix.parsed) {
      const memo = (ix.parsed as { memo?: unknown }).memo;
      if (typeof memo === "string") return memo;
    }
  }
  return null;
}

export function parseRpcTransaction(
  signature: string,
  raw: RpcTx | null,
  confirmed: boolean,
): ChainTransaction {
  if (!raw) {
    return {
      signature,
      found: false,
      confirmed: false,
      success: false,
      signers: [],
      transfers: [],
      memos: [],
      blockTime: null,
    };
  }
  const keys = raw.transaction?.message?.accountKeys ?? [];
  const signers = keys
    .filter((key) => typeof key === "object" && key.signer)
    .map((key) => keyString(key));
  if (signers.length === 0 && keys.length > 0) {
    signers.push(keyString(keys[0]));
  }
  const instructions = [
    ...(raw.transaction?.message?.instructions ?? []),
    ...((raw.meta?.innerInstructions ?? []).flatMap((inner) => inner.instructions ?? [])),
  ];
  const transfers = instructions
    .map(parseTransfer)
    .filter((item): item is TokenTransfer => item !== null);
  const memos = instructions
    .map(parseMemo)
    .filter((item): item is string => item !== null);
  return {
    signature,
    found: true,
    confirmed,
    success: raw.meta?.err == null,
    signers,
    transfers,
    memos,
    blockTime: typeof raw.blockTime === "number" ? raw.blockTime : null,
  };
}

/** Search window for a gift memo. The end is past expiry so a late landing is still inspected. */
export function intentSearchWindow(
  createdAt: string | Date,
  expiresAt: string | Date,
): { startSec: number; endSec: number } {
  return {
    startSec: Math.floor(new Date(createdAt).getTime() / 1000) - 120,
    endSec: Math.floor(new Date(expiresAt).getTime() / 1000) + 15 * 60,
  };
}

/** True when the chain block time falls inside the intent window, with a short clock skew. */
export function paymentLandedDuringIntent(
  blockTime: number | null | undefined,
  createdAt: string | Date,
  expiresAt: string | Date,
): boolean {
  if (blockTime == null || !Number.isFinite(blockTime)) return false;
  const start = Math.floor(new Date(createdAt).getTime() / 1000) - 120;
  const end = Math.floor(new Date(expiresAt).getTime() / 1000);
  return blockTime >= start && blockTime <= end;
}

export function verifyPayment(
  tx: ChainTransaction,
  expected: PaymentExpectation,
): PaymentCheck {
  if (expected.signatureAlreadyUsed) {
    return { ok: false, reason: "This transaction signature was already used." };
  }
  if (!tx.found) {
    return { ok: false, reason: "Transaction was not found on chain." };
  }
  if (!tx.confirmed) {
    return { ok: false, reason: "Transaction is not confirmed yet." };
  }
  if (!tx.success) {
    return { ok: false, reason: "Transaction failed on chain." };
  }
  if (tx.signature !== expected.signature) {
    return { ok: false, reason: "Transaction signature does not match." };
  }
  if (!tx.signers.includes(expected.sender)) {
    return { ok: false, reason: "Transaction sender does not match the signed-in wallet." };
  }
  const match = tx.transfers.find(
    (transfer) =>
      transfer.from === expected.sender &&
      transfer.to === expected.recipient &&
      transfer.lamports === expected.lamports,
  );
  if (!match) {
    const wrongRecipient = tx.transfers.some(
      (transfer) => transfer.from === expected.sender && transfer.to !== expected.recipient,
    );
    if (wrongRecipient) {
      return { ok: false, reason: "Transaction recipient does not match this wish." };
    }
    const wrongAmount = tx.transfers.some(
      (transfer) =>
        transfer.from === expected.sender &&
        transfer.to === expected.recipient &&
        transfer.lamports !== expected.lamports,
    );
    if (wrongAmount) {
      return { ok: false, reason: "Transaction amount does not match the gift." };
    }
    return { ok: false, reason: "Transaction does not contain the expected SOL transfer." };
  }
  if (!tx.memos.some((memo) => memo.includes(expected.memo))) {
    return { ok: false, reason: "Transaction is not tied to this wish." };
  }
  return { ok: true };
}

/** Fee check is separate from the gift. A fee transfer never satisfies the gift. */
export function verifyProjectFee(
  tx: ChainTransaction,
  expected: { sender: string; recipient: string; lamports: number },
): PaymentCheck {
  if (!tx.found) {
    return { ok: false, reason: "Transaction was not found on chain." };
  }
  if (!tx.confirmed) {
    return { ok: false, reason: "Transaction is not confirmed yet." };
  }
  if (!tx.success) {
    return { ok: false, reason: "Transaction failed on chain." };
  }
  if (!tx.signers.includes(expected.sender)) {
    return { ok: false, reason: "Transaction sender does not match the signed-in wallet." };
  }
  const match = tx.transfers.find(
    (transfer) =>
      transfer.from === expected.sender &&
      transfer.to === expected.recipient &&
      transfer.lamports === expected.lamports,
  );
  if (!match) {
    const feeOnly = tx.transfers.some(
      (transfer) => transfer.from === expected.sender && transfer.to === expected.recipient,
    );
    if (feeOnly) {
      return { ok: false, reason: "Project fee amount does not match this gift." };
    }
    return { ok: false, reason: "Project fee transfer is missing from this gift." };
  }
  return { ok: true };
}

/** Tip check is separate from the gift. A tip transfer never satisfies the gift. */
export function verifyTip(
  tx: ChainTransaction,
  expected: { sender: string; recipient: string; lamports: number },
): PaymentCheck {
  if (!tx.found) {
    return { ok: false, reason: "Transaction was not found on chain." };
  }
  if (!tx.confirmed) {
    return { ok: false, reason: "Transaction is not confirmed yet." };
  }
  if (!tx.success) {
    return { ok: false, reason: "Transaction failed on chain." };
  }
  if (!tx.signers.includes(expected.sender)) {
    return { ok: false, reason: "Transaction sender does not match the signed-in wallet." };
  }
  const match = tx.transfers.find(
    (transfer) =>
      transfer.from === expected.sender &&
      transfer.to === expected.recipient &&
      transfer.lamports === expected.lamports,
  );
  if (!match) {
    const wrongRecipient = tx.transfers.some(
      (transfer) =>
        transfer.from === expected.sender &&
        transfer.to !== expected.recipient &&
        transfer.lamports === expected.lamports,
    );
    if (wrongRecipient) {
      return { ok: false, reason: "Tip recipient does not match the workshop wallet." };
    }
    return { ok: false, reason: "Tip amount does not match this gift." };
  }
  return { ok: true };
}
