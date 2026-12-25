-- Additive migration. Safe while the previous app is still running:
-- new columns are nullable, and old inserts leave them empty.

alter table gift_intents
  add column if not exists recent_blockhash text;

alter table gift_intents
  add column if not exists last_valid_block_height bigint;

alter table gift_intents
  add column if not exists send_prepared_at timestamptz;
