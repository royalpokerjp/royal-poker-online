-- ROYAL POKER gameplay foundation: safe hand concurrency, street state and rake ledger.
-- Rake is an in-game free-chip rule only; no cash value, withdrawals, transfers or prizes.
alter table public.hand_player_states
  add column if not exists street_committed bigint not null default 0 check (street_committed >= 0),
  add column if not exists extensions_used integer not null default 0 check (extensions_used between 0 and 10),
  add column if not exists last_action_at timestamptz;

-- A table may have only one live hand. This protects against two ready players
-- requesting hand creation at nearly the same time.
create unique index if not exists one_active_hand_per_table
  on public.hands(table_id)
  where status in ('dealing','preflop','flop','turn','river','showdown');

-- Per-hand rake accounting is kept separately from player actions.
create table if not exists public.hand_rake_ledger (
  hand_id uuid primary key references public.hands(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  gross_pot bigint not null default 0 check (gross_pot >= 0),
  rake_basis_points integer not null check (rake_basis_points between 0 and 1000),
  rake_amount bigint not null default 0 check (rake_amount >= 0),
  net_pot bigint not null default 0 check (net_pot >= 0),
  recorded_at timestamptz not null default now()
);
alter table public.hand_rake_ledger enable row level security;
create policy "rake ledger admin read" on public.hand_rake_ledger
  for select using (public.is_admin());
revoke insert, update, delete on public.hand_rake_ledger from anon, authenticated;

-- Align the configured defaults with the agreed 20s / +20s timer and 5% rake.
update public.game_settings
set action_seconds = 20,
    extension_seconds = 20,
    rake_basis_points = 500,
    updated_at = now()
where id = true;

-- Keep the rake rate within the supported 0-10% range.
alter table public.game_settings
  drop constraint if exists game_settings_rake_basis_points_check;
alter table public.game_settings
  add constraint game_settings_rake_basis_points_check
  check (rake_basis_points between 0 and 1000);
