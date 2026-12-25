-- Additive migration. Existing gift intents, gifts, wishes, and wallets stay in place.

alter table gift_intents
  add column if not exists tip_lamports bigint not null default 0;

alter table gift_intents
  add column if not exists tip_recipient text;

create table if not exists tips (
  id text primary key,
  gift_signature text not null unique,
  giver_wallet text not null,
  recipient text not null,
  amount_lamports bigint not null check (amount_lamports > 0),
  created_at timestamptz not null default now()
);

create index if not exists tips_created_idx on tips (created_at);
