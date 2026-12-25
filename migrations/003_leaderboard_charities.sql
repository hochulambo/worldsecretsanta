-- Additive migration. Existing wishes, gifts, wallets, and charity rows stay in place.

alter table wallet_state
  add column if not exists hidden_from_leaderboard boolean not null default false;

alter table gifts
  add column if not exists excluded_from_leaderboard boolean not null default false;

create table if not exists leaderboard_wallet_exclusions (
  wallet text primary key,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists free_wish_quota (
  id integer primary key check (id = 1),
  claimed integer not null default 0 check (claimed >= 0)
);

insert into free_wish_quota (id, claimed)
select 1, count(*)::int from wishes where used_free_slot = true
on conflict (id) do update
set claimed = greatest(free_wish_quota.claimed, excluded.claimed);

create index if not exists gifts_giver_created_idx on gifts (giver_wallet, created_at);
create index if not exists gifts_created_idx on gifts (created_at);

insert into wishes (
  id, kind, wallet, body, amount_lamports, funded_lamports, status,
  charity_name, charity_website, charity_donation_url, charity_goal_lamports
) values
  (
    'charity-toys-for-tots',
    'charity',
    null,
    'Toys for children at Christmas. This listing is independent and is not a partnership or endorsement.',
    0,
    0,
    'open',
    'Marine Toys for Tots Foundation',
    'https://www.toysfortots.org',
    'https://www.toysfortots.org/support-us/donatecrypto/',
    null
  ),
  (
    'charity-make-a-wish',
    'charity',
    null,
    'Wishes for children with critical illnesses. This listing is independent and is not a partnership or endorsement.',
    0,
    0,
    'open',
    'Make-A-Wish International',
    'https://worldwish.org',
    'https://worldwish.org/get-involved/other-ways-to-support/donate-crypto/',
    null
  ),
  (
    'charity-wfp-usa',
    'charity',
    null,
    'Food assistance for people facing hunger. This listing is independent and is not a partnership or endorsement.',
    0,
    0,
    'open',
    'World Food Program USA',
    'https://wfpusa.org',
    'https://wfpusa.org/ways-to-give/crypto',
    null
  ),
  (
    'charity-international-medical-corps',
    'charity',
    null,
    'Emergency medical care after disasters and conflict. This listing is independent and is not a partnership or endorsement.',
    0,
    0,
    'open',
    'International Medical Corps',
    'https://internationalmedicalcorps.org',
    'https://internationalmedicalcorps.org/donate-cryptocurrency/',
    null
  )
on conflict (id) do nothing;

insert into charity_addresses (wish_id, source, deposit_address, source_note, reusable_confirmed)
values
  (
    'charity-toys-for-tots',
    'verified_direct',
    '54R3S11NhNadwK4iaLJc1zYSGC6EXTjyk6VS8GhK4e4H',
    'Published by the official @ToysForTots_USA account on 2025-12-10 as their Solana address: https://x.com/ToysForTots_USA/status/1998830350072455339',
    true
  ),
  ('charity-make-a-wish', 'none', null, null, false),
  ('charity-wfp-usa', 'none', null, null, false),
  ('charity-international-medical-corps', 'none', null, null, false)
on conflict (wish_id) do nothing;

update wishes
set body = 'Support Save the Children programs for children. This listing is independent and is not a partnership or endorsement. Donating on their official page is off-site and does not unlock a wish here.'
where id = 'charity-save-the-children'
  and body = 'Support Save the Children programs for children. This listing is independent and is not a partnership or endorsement.';
