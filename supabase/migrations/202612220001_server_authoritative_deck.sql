-- Server-authoritative deck storage. No client policy is granted on this table.
create table if not exists public.hand_server_secrets (
  hand_id uuid primary key references public.hands(id) on delete cascade,
  deck jsonb not null,
  board_cards jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.hand_server_secrets enable row level security;
revoke all on public.hand_server_secrets from anon, authenticated;
