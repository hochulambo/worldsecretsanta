import { solanaNetwork } from "./config";
import { sql } from "./db";
import { shortWallet } from "./format";
import { addLamports, lamportsJson, lamportsOf } from "./lamports";

export type LeaderboardPeriod = "all" | "week";

export type LeaderboardRow = {
  rank: number;
  wallet: string;
  label: string;
  nickname: string | null;
  amountLamports: number | string;
  count: number | null;
  signature: string | null;
  explorerUrl: string | null;
  you: boolean;
};

export type LeaderboardBoard = {
  id: "generous" | "santas" | "granted" | "charity";
  title: string;
  empty: string;
  rows: LeaderboardRow[];
  you: LeaderboardRow | null;
};

type GiftFact = {
  id: string;
  wish_id: string;
  giver_wallet: string;
  recipient: string;
  amount_lamports: string | number;
  signature: string;
  created_at: string | Date;
  kind: "personal" | "charity";
  wish_wallet: string | null;
  wish_amount: string | number;
};

function explorerUrl(signature: string): string {
  const network = solanaNetwork();
  const cluster = network === "mainnet-beta" ? "" : `?cluster=${network}`;
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}${cluster}`;
}

function weekStartUtc(now = new Date()): Date {
  const day = now.getUTCDay();
  const mondayOffset = day === 0 ? 6 : day - 1;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - mondayOffset));
}

/**
 * Counted gifts are rows already written after this server verified the
 * transfer on chain. Client-supplied amounts never enter this query.
 * Self-gifts, hidden wallets, admin exclusions, and local preview rows are out.
 */
async function countedGifts(period: LeaderboardPeriod): Promise<GiftFact[]> {
  const since = period === "week" ? weekStartUtc().toISOString() : null;
  return sql<GiftFact>(
    `select g.id, g.wish_id, g.giver_wallet, g.recipient, g.amount_lamports, g.signature, g.created_at,
            w.kind, w.wallet as wish_wallet, w.amount_lamports as wish_amount
     from gifts g
     join wishes w on w.id = g.wish_id
     left join wallet_state ws on ws.wallet = g.giver_wallet
     where g.excluded_from_leaderboard = false
       and g.id not like 'local-preview-%'
       and g.signature not like 'local-preview-%'
       and g.giver_wallet <> g.recipient
       and (w.kind <> 'personal' or w.wallet is null or g.giver_wallet <> w.wallet)
       and coalesce(ws.hidden_from_leaderboard, false) = false
       and not exists (
         select 1 from leaderboard_wallet_exclusions e where e.wallet = g.giver_wallet
       )
       and ($1::timestamptz is null or g.created_at >= $1::timestamptz)
     order by g.created_at asc, g.id asc`,
    [since],
  );
}

async function nicknamesFor(wallets: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (wallets.length === 0) return names;
  const rows = await sql<{ wallet: string; nickname: string }>(
    `select distinct on (wallet) wallet, nickname
     from wishes
     where kind = 'personal'
       and nickname is not null
       and wallet = any($1::text[])
     order by wallet, created_at desc`,
    [wallets],
  );
  for (const row of rows) names.set(row.wallet, row.nickname);
  return names;
}

function labelFor(wallet: string, nickname: string | null): string {
  return nickname && nickname.trim() !== "" ? nickname : shortWallet(wallet);
}

function rankRows(
  rows: Array<Omit<LeaderboardRow, "rank" | "label" | "you">>,
  viewer: string | null,
  limit: number,
): { rows: LeaderboardRow[]; you: LeaderboardRow | null } {
  const ranked = rows.map((row, index) => ({
    ...row,
    rank: index + 1,
    label: labelFor(row.wallet, row.nickname),
    you: viewer !== null && row.wallet === viewer,
  }));
  const you = viewer ? (ranked.find((row) => row.wallet === viewer) ?? null) : null;
  return { rows: ranked.slice(0, limit), you };
}

export async function leaderboard(input: {
  period: LeaderboardPeriod;
  viewer: string | null;
  limit?: number;
}): Promise<{
  period: LeaderboardPeriod;
  weekStartsAt: string;
  rule: string;
  boards: LeaderboardBoard[];
}> {
  const limit = input.limit ?? 25;
  const gifts = await countedGifts(input.period);
  const personal = gifts.filter((gift) => gift.kind === "personal");
  const charity = gifts.filter((gift) => gift.kind === "charity");

  const generousBest = new Map<string, GiftFact>();
  for (const gift of personal) {
    const current = generousBest.get(gift.giver_wallet);
    if (!current || lamportsOf(gift.amount_lamports) > lamportsOf(current.amount_lamports)) {
      generousBest.set(gift.giver_wallet, gift);
    }
  }
  const generous = [...generousBest.values()].sort((a, b) => {
    const amount = lamportsOf(b.amount_lamports) - lamportsOf(a.amount_lamports);
    if (amount !== BigInt(0)) return amount > BigInt(0) ? 1 : -1;
    const time = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (time !== 0) return time;
    return a.id.localeCompare(b.id);
  });

  type Total = { wallet: string; amount: bigint; firstAt: number; firstId: string };
  function totals(source: GiftFact[]): Total[] {
    const map = new Map<string, Total>();
    for (const gift of source) {
      const current = map.get(gift.giver_wallet);
      const at = new Date(gift.created_at).getTime();
      if (!current) {
        map.set(gift.giver_wallet, {
          wallet: gift.giver_wallet,
          amount: lamportsOf(gift.amount_lamports),
          firstAt: at,
          firstId: gift.id,
        });
      } else {
        current.amount = addLamports(current.amount, gift.amount_lamports);
      }
    }
    return [...map.values()].sort((a, b) => {
      if (b.amount !== a.amount) return b.amount > a.amount ? 1 : -1;
      if (a.firstAt !== b.firstAt) return a.firstAt - b.firstAt;
      return a.firstId.localeCompare(b.firstId);
    });
  }

  // A wish counts for a wallet only when that wallet's own verified gifts
  // cover the whole wish amount. A wish funded by several wallets counts for nobody.
  const byWish = new Map<string, GiftFact[]>();
  for (const gift of personal) {
    const list = byWish.get(gift.wish_id) ?? [];
    list.push(gift);
    byWish.set(gift.wish_id, list);
  }
  const granted = new Map<string, { count: number; firstAt: number; firstId: string }>();
  for (const wishGifts of byWish.values()) {
    const need = lamportsOf(wishGifts[0]?.wish_amount);
    const perWallet = new Map<string, { sum: bigint; doneAt: number; doneId: string }>();
    for (const gift of wishGifts) {
      const current = perWallet.get(gift.giver_wallet) ?? { sum: BigInt(0), doneAt: 0, doneId: gift.id };
      current.sum = addLamports(current.sum, gift.amount_lamports);
      if (current.sum >= need && current.doneAt === 0) {
        current.doneAt = new Date(gift.created_at).getTime();
        current.doneId = gift.id;
      }
      perWallet.set(gift.giver_wallet, current);
    }
    const sole = [...perWallet.entries()].filter(([, value]) => value.sum >= need);
    if (sole.length !== 1) continue;
    const [wallet, value] = sole[0]!;
    const current = granted.get(wallet) ?? { count: 0, firstAt: value.doneAt, firstId: value.doneId };
    current.count += 1;
    if (value.doneAt < current.firstAt) {
      current.firstAt = value.doneAt;
      current.firstId = value.doneId;
    }
    granted.set(wallet, current);
  }
  const grantedRows = [...granted.entries()].sort((a, b) => {
    if (b[1].count !== a[1].count) return b[1].count - a[1].count;
    if (a[1].firstAt !== b[1].firstAt) return a[1].firstAt - b[1].firstAt;
    return a[1].firstId.localeCompare(b[1].firstId);
  });

  const wallets = [
    ...new Set([
      ...generous.map((gift) => gift.giver_wallet),
      ...personal.map((gift) => gift.giver_wallet),
      ...charity.map((gift) => gift.giver_wallet),
      ...(input.viewer ? [input.viewer] : []),
    ]),
  ];
  const names = await nicknamesFor(wallets);

  const generousRanked = rankRows(
    generous.map((gift) => ({
      wallet: gift.giver_wallet,
      nickname: names.get(gift.giver_wallet) ?? null,
      amountLamports: lamportsJson(gift.amount_lamports),
      count: null,
      signature: gift.signature,
      explorerUrl: explorerUrl(gift.signature),
    })),
    input.viewer,
    limit,
  );
  const santaTotals = totals(personal);
  const santasRanked = rankRows(
    santaTotals.map((row) => ({
      wallet: row.wallet,
      nickname: names.get(row.wallet) ?? null,
      amountLamports: lamportsJson(row.amount),
      count: null,
      signature: null,
      explorerUrl: null,
    })),
    input.viewer,
    limit,
  );
  const grantedRanked = rankRows(
    grantedRows.map(([wallet, value]) => ({
      wallet,
      nickname: names.get(wallet) ?? null,
      amountLamports: 0,
      count: value.count,
      signature: null,
      explorerUrl: null,
    })),
    input.viewer,
    limit,
  );
  const charityRanked = rankRows(
    totals(charity).map((row) => ({
      wallet: row.wallet,
      nickname: names.get(row.wallet) ?? null,
      amountLamports: lamportsJson(row.amount),
      count: null,
      signature: null,
      explorerUrl: null,
    })),
    input.viewer,
    limit,
  );

  return {
    period: input.period,
    weekStartsAt: weekStartUtc().toISOString(),
    rule: "Most wishes granted counts a wish only when one wallet's verified gifts cover the whole wish. If several wallets funded it, that wish counts for nobody. Ties go to the earlier gift. A nickname is the latest personal wish that wallet posted.",
    boards: [
      {
        id: "generous",
        title: "Most generous gift",
        empty: "No verified personal gifts yet. The first wrapped present will land here.",
        ...generousRanked,
      },
      {
        id: "santas",
        title: "Top Santas",
        empty: "No verified personal gifts yet. Total SOL given will show here.",
        ...santasRanked,
      },
      {
        id: "granted",
        title: "Most wishes granted",
        empty: "No wish has been fully funded by one wallet yet.",
        ...grantedRanked,
      },
      {
        id: "charity",
        title: "Charity Santas",
        empty: "No verified charity donations yet. Off-site gifts are not counted.",
        ...charityRanked,
      },
    ],
  };
}

export async function setLeaderboardHidden(wallet: string, hidden: boolean): Promise<void> {
  await sql(
    `insert into wallet_state (wallet, hidden_from_leaderboard)
     values ($1, $2)
     on conflict (wallet) do update set hidden_from_leaderboard = excluded.hidden_from_leaderboard`,
    [wallet, hidden],
  );
}
