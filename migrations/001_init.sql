create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists app_kv (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists auth_nonces (
  nonce text primary key,
  wallet text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create table if not exists sessions (
  id text primary key,
  wallet text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists wishes (
  id text primary key,
  kind text not null default 'personal',
  wallet text,
  body text not null,
  amount_lamports bigint not null,
  funded_lamports bigint not null default 0,
  nickname text,
  country_code text,
  status text not null default 'open',
  used_free_slot boolean not null default false,
  charity_name text,
  charity_website text,
  charity_donation_url text,
  charity_goal_lamports bigint,
  created_at timestamptz not null default now(),
  granted_at timestamptz
);

create unique index if not exists one_open_personal_wish
  on wishes (wallet)
  where status = 'open' and kind = 'personal' and wallet is not null;

create table if not exists wallet_state (
  wallet text primary key,
  wish_credits integer not null default 0,
  free_wish_used boolean not null default false
);

create table if not exists gift_intents (
  id text primary key,
  wish_id text not null,
  giver_wallet text not null,
  amount_lamports bigint not null,
  recipient text not null,
  memo text not null,
  giver_country text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists gifts (
  id text primary key,
  wish_id text not null,
  giver_wallet text not null,
  recipient text not null,
  amount_lamports bigint not null,
  signature text not null unique,
  giver_country text,
  created_at timestamptz not null default now()
);

create table if not exists charity_addresses (
  wish_id text primary key,
  source text not null,
  deposit_address text,
  source_note text,
  reusable_confirmed boolean not null default false,
  tgb_organization_id integer,
  updated_at timestamptz not null default now()
);

create table if not exists reports (
  id text primary key,
  wish_id text not null,
  reporter_wallet text,
  reason text not null,
  created_at timestamptz not null default now()
);

create table if not exists rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  count integer not null
);

insert into wishes (
  id, kind, wallet, body, amount_lamports, funded_lamports, status,
  charity_name, charity_website, charity_donation_url, charity_goal_lamports
) values (
  'charity-save-the-children',
  'charity',
  null,
  'Support Save the Children programs for children. This listing is independent and is not a partnership or endorsement.',
  0,
  0,
  'open',
  'Save the Children',
  'https://www.savethechildren.org',
  'https://support.savethechildren.org/site/SPageNavigator/donation__crypto.html',
  null
) on conflict (id) do nothing;

insert into charity_addresses (wish_id, source, deposit_address, source_note, reusable_confirmed)
values ('charity-save-the-children', 'none', null, null, false)
on conflict (wish_id) do nothing;
