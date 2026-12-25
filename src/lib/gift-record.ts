import { chainClient } from "./chain";
import { sql } from "./db";
import { verifyPayment, verifyProjectFee, verifyTip, type ChainTransaction } from "./payment";
import { applyVerifiedGift, getWish, publicWish, toysForTotsOnSiteEnabled } from "./wishes";
import { MIN_GIFT_LAMPORTS, TOYS_FOR_TOTS_WISH_ID } from "./config";

export type GiftIntentRow = {
  id: string;
  wish_id: string;
  giver_wallet: string;
  amount_lamports: string | number;
  recipient: string;
  memo: string;
  used_at: string | Date | null;
  created_at: string | Date;
  expires_at: string | Date;
  tip_lamports: string | number | null;
  tip_recipient: string | null;
  fee_lamports: string | number | null;
  fee_recipient: string | null;
  recent_blockhash?: string | null;
  last_valid_block_height?: string | number | null;
  send_prepared_at?: string | Date | null;
};

export type RecordGiftResult =
  | { ok: true; wish: ReturnType<typeof publicWish>; creditUnlocked: boolean; signature: string }
  | { ok: false; error: string; status: number; retryable?: boolean };

export async function loadGiftIntent(intentId: string): Promise<GiftIntentRow | null> {
  const intents = await sql<GiftIntentRow>("select * from gift_intents where id = $1", [intentId]);
  return intents[0] ?? null;
}

async function recordedGiftForSignature(signature: string) {
  const rows = await sql<{
    signature: string;
    wish_id: string;
    giver_wallet: string;
    recipient: string;
    amount_lamports: string | number;
  }>(
    "select signature, wish_id, giver_wallet, recipient, amount_lamports from gifts where signature = $1",
    [signature],
  );
  return rows[0] ?? null;
}

function giftMatchesIntent(
  gift: {
    wish_id: string;
    giver_wallet: string;
    recipient: string;
    amount_lamports: string | number;
  },
  intent: GiftIntentRow,
  giverWallet: string,
): boolean {
  return (
    gift.wish_id === intent.wish_id &&
    gift.giver_wallet === giverWallet &&
    gift.recipient === intent.recipient &&
    Number(gift.amount_lamports) === Number(intent.amount_lamports)
  );
}

export async function alreadyRecordedGift(
  intent: GiftIntentRow,
  giverWallet: string,
  signature: string,
): Promise<RecordGiftResult | null> {
  const gift = await recordedGiftForSignature(signature);
  if (!gift) return null;
  if (!giftMatchesIntent(gift, intent, giverWallet)) {
    return { ok: false, error: "This transaction signature was already used.", status: 409 };
  }
  const wish = await getWish(intent.wish_id);
  if (!wish) return { ok: false, error: "This wish is not available.", status: 404 };
  return {
    ok: true,
    wish: publicWish(wish),
    creditUnlocked: Number(intent.amount_lamports) >= MIN_GIFT_LAMPORTS,
    signature,
  };
}

function retryableReason(reason: string): boolean {
  return reason === "Transaction was not found on chain." || reason === "Transaction is not confirmed yet.";
}

export async function verifyAndRecordGift(input: {
  intent: GiftIntentRow;
  giverWallet: string;
  signature: string;
  tx?: ChainTransaction;
}): Promise<RecordGiftResult> {
  const { intent, giverWallet, signature } = input;
  if (intent.giver_wallet !== giverWallet) {
    return { ok: false, error: "This gift belongs to another wallet.", status: 403 };
  }
  const wish = await getWish(intent.wish_id);
  if (wish?.id === TOYS_FOR_TOTS_WISH_ID && !(await toysForTotsOnSiteEnabled())) {
    return { ok: false, error: "On-site Toys for Tots donations are paused.", status: 409 };
  }

  const replay = await alreadyRecordedGift(intent, giverWallet, signature);
  if (replay) return replay;

  if (intent.used_at) {
    return { ok: false, error: "This gift was already recorded.", status: 409 };
  }

  let tx = input.tx;
  if (!tx) {
    try {
      tx = await chainClient().getTransaction(signature);
    } catch {
      return { ok: false, error: "Transaction was not found on chain.", status: 400, retryable: true };
    }
  }

  const used = await recordedGiftForSignature(signature);
  const check = verifyPayment(tx, {
    signature,
    sender: giverWallet,
    recipient: intent.recipient,
    lamports: Number(intent.amount_lamports),
    memo: intent.memo,
    signatureAlreadyUsed: Boolean(used),
  });
  if (!check.ok) {
    return {
      ok: false,
      error: check.reason,
      status: 400,
      retryable: retryableReason(check.reason),
    };
  }

  const feeLamports = Number(intent.fee_lamports ?? 0);
  let recordFee = false;
  if (feeLamports > 0 && intent.fee_recipient) {
    const feeCheck = verifyProjectFee(tx, {
      sender: giverWallet,
      recipient: intent.fee_recipient,
      lamports: feeLamports,
    });
    // A valid gift still counts when an older client omitted the fee. The counter
    // includes a fee only after that transfer is verified on chain.
    recordFee = feeCheck.ok;
  }

  const tipLamports = Number(intent.tip_lamports ?? 0);
  if (tipLamports > 0) {
    if (!intent.tip_recipient) return { ok: false, error: "Tip details are incomplete.", status: 400 };
    const tipUsed = await sql<{ gift_signature: string }>(
      "select gift_signature from tips where gift_signature = $1",
      [signature],
    );
    if (tipUsed[0]) {
      const again = await alreadyRecordedGift(intent, giverWallet, signature);
      if (again) return again;
      return { ok: false, error: "This transaction signature was already used.", status: 409 };
    }
    const tipCheck = verifyTip(tx, {
      sender: giverWallet,
      recipient: intent.tip_recipient,
      lamports: tipLamports,
    });
    if (!tipCheck.ok) return { ok: false, error: tipCheck.reason, status: 400 };
  }

  const applied = await applyVerifiedGift({
    intentId: intent.id,
    giverWallet,
    signature,
    blockTime: tx.blockTime ?? null,
    recordFee,
  });
  if ("error" in applied) {
    if (applied.error === "This gift was already recorded." || applied.error === "This transaction signature was already used.") {
      const again = await alreadyRecordedGift(intent, giverWallet, signature);
      if (again?.ok) return again;
    }
    return { ok: false, error: applied.error, status: applied.status };
  }
  return { ok: true, wish: applied.wish, creditUnlocked: applied.creditUnlocked, signature };
}
