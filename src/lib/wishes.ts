import {
  FREE_WISH_QUOTA,
  MAX_CHARITY_DONATION_LAMPORTS,
  MIN_GIFT_LAMPORTS,
  TOYS_FOR_TOTS_SOL_ADDRESS,
  TOYS_FOR_TOTS_WISH_ID,
  giftMemo,
  solFromLamports,
} from "./config";
import { countryByCode } from "./countries";
import type { MapWish } from "./map-data";
import { sql, withTransaction, type QueryFn } from "./db";
import { randomId } from "./ids";
import { tgbClient } from "./tgb";
import { tgbCredentialsPresent } from "./config";
import { chainClient } from "./chain";
import { paymentLandedDuringIntent } from "./payment";
import { projectFeeCanLand, projectFeeEnabled, quoteProjectFee } from "./project-fee";
import { quoteTip, tipWalletForGift, type TipChoice } from "./tips";
import { addLamports, lamportsJson, lamportsOf } from "./lamports";

export type WishRow = {
  id: string;
  kind: "personal" | "charity";
  wallet: string | null;
  body: string;
  amount_lamports: string | number;
  funded_lamports: string | number;
  nickname: string | null;
  country_code: string | null;
  status: string;
  used_free_slot: boolean;
  charity_name: string | null;
  charity_website: string | null;
  charity_donation_url: string | null;
  charity_goal_lamports: string | number | null;
  created_at: string | Date;
  granted_at: string | Date | null;
};

export type CharityAddressRow = {
  wish_id: string;
  source: string;
  deposit_address: string | null;
  source_note: string | null;
  reusable_confirmed: boolean;
  tgb_organization_id: number | null;
};

function n(value: string | number | null | undefined): number {
  return Number(value ?? 0);
}

export function publicWish(row: WishRow, extras?: Record<string, unknown>) {
  const country = countryByCode(row.country_code);
  return {
    id: row.id,
    kind: row.kind,
    text: row.body,
    amountSol: solFromLamports(lamportsOf(row.amount_lamports)),
    amountLamports: lamportsJson(row.amount_lamports),
    fundedSol: solFromLamports(lamportsOf(row.funded_lamports)),
    fundedLamports: lamportsJson(row.funded_lamports),
    remainingLamports: lamportsJson(
      lamportsOf(row.amount_lamports) > lamportsOf(row.funded_lamports)
        ? lamportsOf(row.amount_lamports) - lamportsOf(row.funded_lamports)
        : BigInt(0),
    ),
    nickname: row.nickname,
    countryCode: country?.code ?? null,
    countryName: country?.name ?? null,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    grantedAt: row.granted_at ? new Date(row.granted_at).toISOString() : null,
    charityName: row.charity_name,
    charityWebsite: row.charity_website,
    charityDonationUrl: row.charity_donation_url,
    charityGoalLamports: row.charity_goal_lamports == null ? null : n(row.charity_goal_lamports),
    ...extras,
  };
}

export async function freeWishesLeft(): Promise<number> {
  const [quota, used] = await Promise.all([
    sql<{ claimed: string | number }>("select claimed from free_wish_quota where id = 1"),
    sql<{ count: string | number }>(
      "select count(*)::int as count from wishes where used_free_slot = true",
    ),
  ]);
  const claimed = Math.max(n(quota[0]?.claimed), n(used[0]?.count));
  return Math.max(0, FREE_WISH_QUOTA - claimed);
}

export async function getWish(id: string): Promise<WishRow | null> {
  const rows = await sql<WishRow>("select * from wishes where id = $1", [id]);
  return rows[0] ?? null;
}

export async function listOpenWishes(): Promise<WishRow[]> {
  return sql<WishRow>(
    `select * from wishes
     where status = 'open' and kind = 'personal'
     order by created_at desc, id desc
     limit 100`,
  );
}

export type GrantedWishRow = WishRow & {
  giver_wallet: string | null;
  giver_country: string | null;
  giver_hidden: boolean;
  giver_excluded: boolean;
  giver_nickname: string | null;
};

export async function listGrantedWishes(): Promise<GrantedWishRow[]> {
  return sql<GrantedWishRow>(
    `select w.*,
            gift.giver_wallet,
            gift.giver_country,
            coalesce(ws.hidden_from_leaderboard, false) as giver_hidden,
            (ex.wallet is not null) as giver_excluded,
            nick.nickname as giver_nickname
     from wishes w
     left join lateral (
       select giver_wallet, giver_country
       from gifts
       where wish_id = w.id
         and excluded_from_leaderboard = false
       order by created_at desc, id desc
       limit 1
     ) gift on true
     left join wallet_state ws on ws.wallet = gift.giver_wallet
     left join leaderboard_wallet_exclusions ex on ex.wallet = gift.giver_wallet
     left join lateral (
       select nickname
       from wishes
       where wallet = gift.giver_wallet
         and kind = 'personal'
         and nickname is not null
       order by created_at desc
       limit 1
     ) nick on true
     where w.status = 'granted' and w.kind = 'personal'
     order by w.granted_at desc nulls last, w.created_at desc, w.id desc
     limit 60`,
  );
}

export async function stats() {
  const [open, granted, gifts, funded, charity] = await Promise.all([
    sql<{ count: number }>(
      "select count(*)::int as count from wishes where status = 'open' and kind = 'personal'",
    ),
    sql<{ count: number }>(
      "select count(*)::int as count from wishes where status = 'granted' and kind = 'personal'",
    ),
    sql<{ count: number }>("select count(*)::int as count from gifts"),
    sql<{ sum: string | number | null }>("select coalesce(sum(amount_lamports),0) as sum from gifts"),
    sql<{ sum: string | number | null }>(
      "select coalesce(sum(g.amount_lamports),0) as sum from gifts g join wishes w on w.id = g.wish_id where w.kind = 'charity'",
    ),
  ]);
  return {
    openWishes: n(open[0]?.count),
    grantedWishes: n(granted[0]?.count),
    gifts: n(gifts[0]?.count),
    giftedLamports: lamportsJson(funded[0]?.sum),
    charityLamports: lamportsJson(charity[0]?.sum),
    freeWishesLeft: await freeWishesLeft(),
    projectFeeLamports: await projectFeeCollectedLamports(),
  };
}

export async function projectFeeCollectedLamports(): Promise<number | string> {
  const rows = await sql<{ sum: string | number | null }>(
    "select coalesce(sum(amount_lamports),0) as sum from project_fees",
  );
  return lamportsJson(rows[0]?.sum);
}

export async function grantedCountries(): Promise<string[]> {
  const rows = await sql<{ country_code: string }>(
    `select distinct country_code from wishes
     where status = 'granted' and kind = 'personal' and country_code is not null`,
  );
  return rows.map((row) => row.country_code).filter(Boolean);
}

const MAP_WISH_LIMIT = 1000;

export async function deliveryMap(): Promise<{
  wishes: MapWish[];
  unmappedOpenCount: number;
  mappedTotal: number;
}> {
  const [rows, unmapped, mapped] = await Promise.all([
    sql<Pick<WishRow, "id" | "body" | "nickname" | "country_code" | "amount_lamports" | "funded_lamports" | "status" | "created_at">>(
      `select id, body, nickname, country_code, amount_lamports, funded_lamports, status, created_at
       from wishes
       where kind = 'personal'
         and status in ('open', 'granted')
         and country_code is not null
       order by created_at desc, id desc
       limit $1`,
      [MAP_WISH_LIMIT],
    ),
    sql<{ count: number }>(
      `select count(*)::int as count from wishes
       where kind = 'personal' and status = 'open' and country_code is null`,
    ),
    sql<{ count: number }>(
      `select count(*)::int as count from wishes
       where kind = 'personal'
         and status in ('open', 'granted')
         and country_code is not null`,
    ),
  ]);
  const wishes: MapWish[] = [];
  for (const row of rows) {
    const country = countryByCode(row.country_code);
    if (!country) continue;
    if (row.status !== "open" && row.status !== "granted") continue;
    wishes.push({
      id: row.id,
      text: row.body,
      nickname: row.nickname,
      countryCode: country.code,
      countryName: country.name,
      amountLamports: lamportsJson(row.amount_lamports),
      fundedLamports: lamportsJson(row.funded_lamports),
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
    });
  }
  return { wishes, unmappedOpenCount: n(unmapped[0]?.count), mappedTotal: n(mapped[0]?.count) };
}

async function ensureWallet(query: QueryFn, wallet: string): Promise<void> {
  await query(
    "insert into wallet_state (wallet) values ($1) on conflict (wallet) do nothing",
    [wallet],
  );
}

export async function walletSnapshot(wallet: string) {
  const state = await sql<{
    wish_credits: number;
    free_wish_used: boolean;
    hidden_from_leaderboard: boolean;
  }>(
    "select wish_credits, free_wish_used, hidden_from_leaderboard from wallet_state where wallet = $1",
    [wallet],
  );
  const open = await sql<WishRow>(
    "select * from wishes where wallet = $1 and kind = 'personal' and status = 'open' limit 1",
    [wallet],
  );
  return {
    wallet,
    wishCredits: state[0]?.wish_credits ?? 0,
    freeWishUsed: state[0]?.free_wish_used ?? false,
    hiddenFromLeaderboard: state[0]?.hidden_from_leaderboard ?? false,
    openWish: open[0] ? publicWish(open[0]) : null,
    freeWishesLeft: await freeWishesLeft(),
  };
}

export async function createPersonalWish(input: {
  wallet: string;
  text: string;
  amountLamports: number;
  nickname: string | null;
  countryCode: string | null;
}): Promise<
  | { wish: ReturnType<typeof publicWish> }
  | { error: string; status: number; wishId?: string }
> {
  return withTransaction(async (query) => {
    await ensureWallet(query, input.wallet);
    // One lock for the whole free-wish quota, then the wallet row, so two
    // requests cannot both claim slot 100 or both spend the same wallet's free wish.
    await query(
      "insert into free_wish_quota (id, claimed) values (1, 0) on conflict (id) do nothing",
    );
    const quota = await query<{ claimed: string | number }>(
      "select claimed from free_wish_quota where id = 1 for update",
    );
    await query("select wallet from wallet_state where wallet = $1 for update", [input.wallet]);
    const open = await query<{ id: string }>(
      "select id from wishes where wallet = $1 and kind = 'personal' and status = 'open' limit 1",
      [input.wallet],
    );
    if (open[0]) {
      return { error: "This wallet already has an open wish.", status: 409, wishId: open[0].id };
    }
    const state = await query<{ wish_credits: number; free_wish_used: boolean }>(
      "select wish_credits, free_wish_used from wallet_state where wallet = $1",
      [input.wallet],
    );
    const credits = state[0]?.wish_credits ?? 0;
    const freeUsed = state[0]?.free_wish_used ?? false;
    const usedFree = await query<{ count: number }>(
      "select count(*)::int as count from wishes where used_free_slot = true",
    );
    const claimed = Math.max(n(quota[0]?.claimed), n(usedFree[0]?.count));
    const freeLeft = Math.max(0, FREE_WISH_QUOTA - claimed);
    let usedFreeSlot = false;
    if (!freeUsed && freeLeft > 0) {
      usedFreeSlot = true;
    } else if (credits < 1) {
      return {
        error: "Gift someone else's wish first. A verified gift unlocks your own wish.",
        status: 403,
      };
    }
    const id = randomId("wish");
    await query(
      `insert into wishes (id, kind, wallet, body, amount_lamports, nickname, country_code, used_free_slot)
       values ($1, 'personal', $2, $3, $4, $5, $6, $7)`,
      [
        id,
        input.wallet,
        input.text,
        input.amountLamports,
        input.nickname,
        input.countryCode,
        usedFreeSlot,
      ],
    );
    if (usedFreeSlot) {
      await query("update wallet_state set free_wish_used = true where wallet = $1", [
        input.wallet,
      ]);
      await query("update free_wish_quota set claimed = $1 where id = 1", [claimed + 1]);
    } else {
      await query(
        "update wallet_state set wish_credits = wish_credits - 1 where wallet = $1",
        [input.wallet],
      );
    }
    const rows = await query<WishRow>("select * from wishes where id = $1", [id]);
    return { wish: publicWish(rows[0]!) };
  });
}

export async function toysForTotsOnSiteEnabled(): Promise<boolean> {
  const env = (process.env.CHARITY_TOYS_FOR_TOTS_ENABLED ?? "").trim().toLowerCase();
  if (env === "0" || env === "off" || env === "false" || env === "no") return false;
  const rows = await sql<{ value: string }>(
    "select value from app_kv where name = $1",
    ["charity_toys_for_tots_enabled"],
  );
  return rows[0]?.value !== "off";
}

export async function charityDonationReady(wishId: string): Promise<{
  ready: boolean;
  mode: "tgb" | "admin_reusable" | "verified_direct" | "none";
  reason: string;
  organizationId: number | null;
  reusableAddress: string | null;
}> {
  if (
    wishId === "charity-make-a-wish" ||
    wishId === "charity-wfp-usa" ||
    wishId === "charity-international-medical-corps"
  ) {
    return {
      ready: false,
      mode: "none",
      reason:
        "Donating through the official link is off-site. It does not unlock a wish and does not count on the leaderboard, because this site cannot verify it.",
      organizationId: null,
      reusableAddress: null,
    };
  }
  if (wishId === TOYS_FOR_TOTS_WISH_ID) {
    const enabled = await toysForTotsOnSiteEnabled();
    if (!enabled) {
      return {
        ready: false,
        mode: "none",
        reason:
          "On-site donations to Marine Toys for Tots Foundation are paused. Use the charity's official crypto page. A donation made only there cannot be verified here and does not unlock a wish.",
        organizationId: null,
        reusableAddress: null,
      };
    }
    return {
      ready: true,
      mode: "verified_direct",
      reason:
        "SOL goes directly to the Solana address published by the official Toys for Tots account. This site never holds the donation.",
      organizationId: null,
      reusableAddress: TOYS_FOR_TOTS_SOL_ADDRESS,
    };
  }
  const rows = await sql<CharityAddressRow>(
    "select * from charity_addresses where wish_id = $1",
    [wishId],
  );
  const row = rows[0];
  const organizationId =
    row?.tgb_organization_id ??
    (process.env.TGB_ORGANIZATION_ID ? Number(process.env.TGB_ORGANIZATION_ID) : null);
  if (tgbCredentialsPresent() && organizationId && Number.isFinite(organizationId)) {
    return {
      ready: true,
      mode: "tgb",
      reason: "Each donation gets a fresh deposit address from The Giving Block.",
      organizationId,
      reusableAddress: null,
    };
  }
  if (
    row?.source === "admin_entered" &&
    row.deposit_address &&
    row.reusable_confirmed &&
    row.source_note
  ) {
    return {
      ready: true,
      mode: "admin_reusable",
      reason: "Admin configured a reusable deposit address issued by the charity or its processor.",
      organizationId: organizationId && Number.isFinite(organizationId) ? organizationId : null,
      reusableAddress: row.deposit_address,
    };
  }
  return {
    ready: false,
    mode: "none",
    reason:
      "No verified deposit address is configured. Donate on the charity's official page. A gift made only there cannot be verified here and does not unlock a wish.",
    organizationId: organizationId && Number.isFinite(organizationId) ? organizationId : null,
    reusableAddress: null,
  };
}

export async function createGiftIntent(input: {
  wishId: string;
  giverWallet: string;
  amountLamports: number;
  giverCountry: string | null;
  tipChoice?: TipChoice;
  customTipSol?: unknown;
}): Promise<
  | {
      intentId: string;
      recipient: string;
      lamports: number;
      memo: string;
      wishId: string;
      tipLamports: number;
      tipRecipient: string | null;
      feeLamports: number;
      feeRecipient: string | null;
      feePercent: number;
    }
  | { error: string; status: number }
> {
  const wish = await getWish(input.wishId);
  if (!wish || wish.status !== "open") {
    return { error: "This wish is not open.", status: 404 };
  }
  if (wish.kind === "personal") {
    if (!wish.wallet) return { error: "Wish wallet is missing.", status: 400 };
    if (wish.wallet === input.giverWallet) {
      return { error: "You cannot gift your own wish.", status: 400 };
    }
    const remaining = lamportsOf(wish.amount_lamports) - lamportsOf(wish.funded_lamports);
    if (remaining <= BigInt(0)) return { error: "This wish is already fully gifted.", status: 409 };
    const min = remaining < BigInt(MIN_GIFT_LAMPORTS) ? remaining : BigInt(MIN_GIFT_LAMPORTS);
    const gift = lamportsOf(input.amountLamports);
    if (gift < min || gift > remaining) {
      return {
        error: `Gift between ${solFromLamports(min)} and ${solFromLamports(remaining)} SOL.`,
        status: 400,
      };
    }
    const fee = await quoteProjectFee({
      giftLamports: input.amountLamports,
      giver: input.giverWallet,
      recipient: wish.wallet,
      charity: false,
    });
    const tipsAllowed = !projectFeeEnabled();
    const tipWallet = tipsAllowed
      ? tipWalletForGift({ giver: input.giverWallet, recipient: wish.wallet })
      : null;
    const quoted = quoteTip({
      giftLamports: input.amountLamports,
      choice: tipWallet ? (input.tipChoice ?? "none") : "none",
      customSol: input.customTipSol,
      tipWallet,
    });
    if ("error" in quoted) return { error: quoted.error, status: 400 };
    const intentId = randomId("gift");
    const memo = giftMemo(wish.id, intentId);
    await sql(
      `insert into gift_intents (id, wish_id, giver_wallet, amount_lamports, recipient, memo, giver_country, expires_at, tip_lamports, tip_recipient, fee_lamports, fee_recipient)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        intentId,
        wish.id,
        input.giverWallet,
        input.amountLamports,
        wish.wallet,
        memo,
        input.giverCountry,
        new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        quoted.tipLamports,
        quoted.tipRecipient,
        fee.feeLamports,
        fee.feeRecipient,
      ],
    );
    return {
      intentId,
      recipient: wish.wallet,
      lamports: input.amountLamports,
      memo,
      wishId: wish.id,
      tipLamports: quoted.tipLamports,
      tipRecipient: quoted.tipRecipient,
      feeLamports: fee.feeLamports,
      feeRecipient: fee.feeRecipient,
      feePercent: fee.feePercent,
    };
  }

  const ready = await charityDonationReady(wish.id);
  if (!ready.ready) {
    return { error: ready.reason, status: 409 };
  }
  if (
    input.amountLamports < MIN_GIFT_LAMPORTS ||
    input.amountLamports > MAX_CHARITY_DONATION_LAMPORTS
  ) {
    return {
      error: `Donate between ${solFromLamports(MIN_GIFT_LAMPORTS)} and ${solFromLamports(MAX_CHARITY_DONATION_LAMPORTS)} SOL.`,
      status: 400,
    };
  }
  let recipient = ready.reusableAddress;
  if (ready.mode === "tgb") {
    const client = tgbClient();
    if (!client || !ready.organizationId) {
      return { error: "Giving Block is not configured.", status: 503 };
    }
    const deposit = await client.createSolDeposit({
      organizationId: ready.organizationId,
      pledgeAmountSol: solFromLamports(input.amountLamports),
    });
    recipient = deposit.depositAddress;
  }
  if (!recipient) {
    return { error: "No deposit address is available.", status: 503 };
  }
  const intentId = randomId("gift");
  const memo = giftMemo(wish.id, intentId);
  await sql(
    `insert into gift_intents (id, wish_id, giver_wallet, amount_lamports, recipient, memo, giver_country, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      intentId,
      wish.id,
      input.giverWallet,
      input.amountLamports,
      recipient,
      memo,
      input.giverCountry,
      new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    ],
  );
  return {
    intentId,
    recipient,
    lamports: input.amountLamports,
    memo,
    wishId: wish.id,
    tipLamports: 0,
    tipRecipient: null,
    feeLamports: 0,
    feeRecipient: null,
    feePercent: 0,
  };
}

/**
 * Record the blockhash the server will accept for this intent. The stored height
 * only moves forward, so an older payment cannot be treated as expired early.
 */
export async function prepareIntentSend(intentId: string, giverWallet: string): Promise<
  | { blockhash: string; lastValidBlockHeight: number }
  | { error: string; status: number }
> {
  const intents = await sql<{
    id: string;
    giver_wallet: string;
    used_at: string | Date | null;
  }>(
    "select id, giver_wallet, used_at from gift_intents where id = $1",
    [intentId],
  );
  const intent = intents[0];
  if (!intent) return { error: "Gift intent not found.", status: 404 };
  if (intent.giver_wallet !== giverWallet) {
    return { error: "This gift belongs to another wallet.", status: 403 };
  }
  if (intent.used_at) return { error: "This gift was already recorded.", status: 409 };

  let latest: { blockhash: string; lastValidBlockHeight: number };
  try {
    latest = await chainClient().getLatestBlockhash();
  } catch {
    return { error: "Could not prepare this gift.", status: 503 };
  }
  if (!latest.blockhash || !Number.isFinite(latest.lastValidBlockHeight) || latest.lastValidBlockHeight <= 0) {
    return { error: "Could not prepare this gift.", status: 503 };
  }

  const updated = await sql<{ id: string }>(
    `update gift_intents
        set last_valid_block_height = greatest(coalesce(last_valid_block_height, 0), $3::bigint),
            recent_blockhash = case
              when $3::bigint >= coalesce(last_valid_block_height, 0) then $2
              else recent_blockhash
            end,
            send_prepared_at = coalesce(send_prepared_at, now())
      where id = $1 and used_at is null
      returning id`,
    [intentId, latest.blockhash, latest.lastValidBlockHeight],
  );
  if (!updated[0]) return { error: "Could not prepare this gift.", status: 409 };
  return { blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight };
}

/** Drop a stored fee only when it can no longer land, so the gift itself can still be sent. */
export async function refreshIntentFee(intentId: string, giverWallet: string): Promise<
  | { feeLamports: number; feeRecipient: string | null }
  | { error: string; status: number }
> {
  const intents = await sql<{
    id: string;
    giver_wallet: string;
    used_at: string | Date | null;
    fee_lamports: string | number | null;
    fee_recipient: string | null;
  }>("select id, giver_wallet, used_at, fee_lamports, fee_recipient from gift_intents where id = $1", [
    intentId,
  ]);
  const intent = intents[0];
  if (!intent) return { error: "Gift intent not found.", status: 404 };
  if (intent.giver_wallet !== giverWallet) {
    return { error: "This gift belongs to another wallet.", status: 403 };
  }
  const feeLamports = n(intent.fee_lamports);
  if (intent.used_at || feeLamports <= 0 || !intent.fee_recipient) {
    return { feeLamports: intent.used_at ? feeLamports : 0, feeRecipient: intent.used_at ? intent.fee_recipient : null };
  }
  if (await projectFeeCanLand(intent.fee_recipient, feeLamports)) {
    return { feeLamports, feeRecipient: intent.fee_recipient };
  }
  await sql(
    "update gift_intents set fee_lamports = 0, fee_recipient = null where id = $1 and used_at is null",
    [intentId],
  );
  return { feeLamports: 0, feeRecipient: null };
}

export async function applyVerifiedGift(input: {
  intentId: string;
  giverWallet: string;
  signature: string;
  blockTime?: number | null;
  /** Record the stored project fee only after that transfer was verified on chain. */
  recordFee?: boolean;
}): Promise<{ error: string; status: number } | { wish: ReturnType<typeof publicWish>; creditUnlocked: boolean }> {
  return withTransaction(async (query) => {
    const intents = await query<{
      id: string;
      wish_id: string;
      giver_wallet: string;
      amount_lamports: string | number;
      recipient: string;
      memo: string;
      giver_country: string | null;
      created_at: string | Date;
      expires_at: string | Date;
      used_at: string | Date | null;
      tip_lamports: string | number | null;
      tip_recipient: string | null;
      fee_lamports: string | number | null;
      fee_recipient: string | null;
    }>("select * from gift_intents where id = $1", [input.intentId]);
    const intent = intents[0];
    if (!intent) return { error: "Gift intent not found.", status: 404 };
    if (intent.giver_wallet !== input.giverWallet) {
      return { error: "This gift belongs to another wallet.", status: 403 };
    }
    const existing = await query<{
      signature: string;
      wish_id: string;
      giver_wallet: string;
      recipient: string;
      amount_lamports: string | number;
    }>(
      "select signature, wish_id, giver_wallet, recipient, amount_lamports from gifts where signature = $1",
      [input.signature],
    );
    if (existing[0]) {
      const sameGift =
        existing[0].wish_id === intent.wish_id &&
        existing[0].giver_wallet === input.giverWallet &&
        existing[0].recipient === intent.recipient &&
        n(existing[0].amount_lamports) === n(intent.amount_lamports);
      if (sameGift) {
        const wishes = await query<WishRow>("select * from wishes where id = $1", [intent.wish_id]);
        if (!wishes[0]) return { error: "This wish is not available.", status: 404 };
        return {
          wish: publicWish(wishes[0]),
          creditUnlocked: n(intent.amount_lamports) >= MIN_GIFT_LAMPORTS,
        };
      }
      return { error: "This transaction signature was already used.", status: 409 };
    }
    if (intent.used_at) return { error: "This gift was already recorded.", status: 409 };
    if (new Date(intent.expires_at).getTime() < Date.now()) {
      if (!paymentLandedDuringIntent(input.blockTime, intent.created_at, intent.expires_at)) {
        return { error: "This gift intent expired. Start again.", status: 410 };
      }
    }

    const wishes = await query<WishRow>("select * from wishes where id = $1 for update", [
      intent.wish_id,
    ]);
    const wish = wishes[0];
    if (!wish || wish.status === "hidden") {
      return { error: "This wish is not available.", status: 404 };
    }

    await query(
      `insert into gifts (id, wish_id, giver_wallet, recipient, amount_lamports, signature, giver_country)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        randomId("pay"),
        wish.id,
        input.giverWallet,
        intent.recipient,
        n(intent.amount_lamports),
        input.signature,
        intent.giver_country,
      ],
    );
    await query("update gift_intents set used_at = now() where id = $1", [intent.id]);
    const tipLamports = n(intent.tip_lamports);
    if (tipLamports > 0 && intent.tip_recipient) {
      await query(
        `insert into tips (id, gift_signature, giver_wallet, recipient, amount_lamports)
         values ($1,$2,$3,$4,$5)`,
        [randomId("tip"), input.signature, input.giverWallet, intent.tip_recipient, tipLamports],
      );
    }
    const feeLamports = n(intent.fee_lamports);
    if (input.recordFee && feeLamports > 0 && intent.fee_recipient) {
      await query(
        `insert into project_fees (id, gift_signature, giver_wallet, recipient, amount_lamports)
         values ($1,$2,$3,$4,$5)`,
        [randomId("fee"), input.signature, input.giverWallet, intent.fee_recipient, feeLamports],
      );
    }

    const funded = addLamports(wish.funded_lamports, intent.amount_lamports);
    let status = wish.status;
    let grantedAt: string | null = wish.granted_at ? new Date(wish.granted_at).toISOString() : null;
    if (wish.kind === "personal" && funded >= lamportsOf(wish.amount_lamports)) {
      status = "granted";
      grantedAt = new Date().toISOString();
    }
    await query(
      "update wishes set funded_lamports = $2, status = $3, granted_at = $4 where id = $1",
      [wish.id, funded.toString(), status, grantedAt],
    );

    await ensureWallet(query, input.giverWallet);
    const unlock = n(intent.amount_lamports) >= MIN_GIFT_LAMPORTS;
    if (unlock) {
      await query(
        "update wallet_state set wish_credits = wish_credits + 1 where wallet = $1",
        [input.giverWallet],
      );
    }
    const updated = await query<WishRow>("select * from wishes where id = $1", [wish.id]);
    return { wish: publicWish(updated[0]!), creditUnlocked: unlock };
  });
}

export async function latestGiftForWish(wishId: string) {
  const rows = await sql<{
    giver_country: string | null;
    amount_lamports: string | number;
    created_at: string | Date;
  }>(
    "select giver_country, amount_lamports, created_at from gifts where wish_id = $1 order by created_at desc limit 1",
    [wishId],
  );
  return rows[0] ?? null;
}
