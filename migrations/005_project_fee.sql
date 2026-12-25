-- Additive migration. Existing gift intents and gifts stay valid with a zero fee.

alter table gift_intents
  add column if not exists fee_lamports bigint not null default 0;

alter table gift_intents
  add column if not exists fee_recipient text;

create table if not exists project_fees (
  id text primary key,
  gift_signature text not null unique,
  giver_wallet text not null,
  recipient text not null,
  amount_lamports bigint not null check (amount_lamports > 0),
  created_at timestamptz not null default now()
);

create index if not exists project_fees_created_idx on project_fees (created_at);
