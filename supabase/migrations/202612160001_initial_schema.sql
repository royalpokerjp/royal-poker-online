-- ROYAL POKER initial Supabase schema
-- All chip values are non-cash, non-transferable free-play points.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Player',
  role text not null default 'player' check (role in ('player','admin')),
  created_at timestamptz not null default now()
);


create unique index if not exists one_admin_account on public.profiles ((role)) where role = 'admin';

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $function$
begin
  insert into public.profiles(id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', 'Player'), 'player')
  on conflict (id) do nothing;
  return new;
end;
$function$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.create_profile_for_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin'); $$;

create table if not exists public.game_settings (
  id boolean primary key default true check (id),
  small_blind bigint not null default 100 check (small_blind > 0),
  big_blind bigint not null default 200 check (big_blind > small_blind),
  rake_basis_points integer not null default 0 check (rake_basis_points between 0 and 10000),
  action_seconds integer not null default 30 check (action_seconds between 5 and 120),
  extension_seconds integer not null default 30 check (extension_seconds between 5 and 120),
  extensions_per_hand integer not null default 5 check (extensions_per_hand between 0 and 10),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.game_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.tables (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'ROYAL TABLE 01',
  max_players integer not null default 9 check(max_players between 2 and 9),
  status text not null default 'waiting' check(status in ('waiting','playing','paused')),
  created_at timestamptz not null default now()
);

create table if not exists public.table_seats (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.tables(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seat_no integer not null check(seat_no between 1 and 9),
  stack bigint not null default 10000 check(stack >= 0),
  joined_at timestamptz not null default now(),
  unique(table_id,user_id),
  unique(table_id,seat_no)
);

create table if not exists public.hands (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.tables(id) on delete cascade,
  hand_no bigint not null,
  status text not null default 'dealing' check(status in ('dealing','preflop','flop','turn','river','showdown','complete','cancelled')),
  community_cards jsonb not null default '[]'::jsonb,
  pot bigint not null default 0 check(pot >= 0),
  current_bet bigint not null default 0 check(current_bet >= 0),
  actor_user_id uuid references public.profiles(id),
  deadline_at timestamptz,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique(table_id,hand_no)
);

-- Private hole cards: players can read only their own row. Admin access is logged via the server function.
create table if not exists public.hand_private_cards (
  hand_id uuid not null references public.hands(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hole_cards jsonb not null,
  primary key(hand_id,user_id)
);

create table if not exists public.hand_actions (
  id bigint generated always as identity primary key,
  hand_id uuid not null references public.hands(id) on delete cascade,
  user_id uuid references public.profiles(id),
  action text not null check(action in ('post_sb','post_bb','fold','check','call','bet','raise','all_in','show','muck','timeout')),
  amount bigint not null default 0 check(amount >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.join_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','approved','denied')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id)
);

create table if not exists public.rebuy_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  amount bigint not null check(amount in (5000,10000,15000,20000)),
  status text not null default 'pending' check(status in ('pending','approved','denied')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id)
);

create table if not exists public.terms_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  terms_version text not null,
  accepted boolean not null,
  accepted_at timestamptz not null default now(),
  unique(user_id,terms_version)
);

create table if not exists public.admin_audit_logs (
  id bigint generated always as identity primary key,
  admin_id uuid not null references public.profiles(id),
  event_type text not null,
  target_user_id uuid references public.profiles(id),
  table_id uuid references public.tables(id),
  hand_id uuid references public.hands(id),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.game_settings enable row level security;
alter table public.tables enable row level security;
alter table public.table_seats enable row level security;
alter table public.hands enable row level security;
alter table public.hand_private_cards enable row level security;
alter table public.hand_actions enable row level security;
alter table public.join_requests enable row level security;
alter table public.rebuy_requests enable row level security;
alter table public.terms_consents enable row level security;
alter table public.admin_audit_logs enable row level security;

create policy "profiles read self or admin" on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "profiles update self name only via server" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = 'player');
create policy "settings readable" on public.game_settings for select using (auth.uid() is not null);
create policy "settings admin update" on public.game_settings for update using (public.is_admin()) with check (public.is_admin());
create policy "tables visible to signed-in users" on public.tables for select using (auth.uid() is not null);
create policy "seats visible to signed-in users" on public.table_seats for select using (auth.uid() is not null);
create policy "hands visible to signed-in users" on public.hands for select using (auth.uid() is not null);
create policy "players read only own hole cards" on public.hand_private_cards for select using (user_id = auth.uid());
create policy "actions visible to signed-in users" on public.hand_actions for select using (auth.uid() is not null);
create policy "own join requests or admin" on public.join_requests for select using (user_id = auth.uid() or public.is_admin());
create policy "own rebuy requests or admin" on public.rebuy_requests for select using (user_id = auth.uid() or public.is_admin());
create policy "own terms consents or admin" on public.terms_consents for select using (user_id = auth.uid() or public.is_admin());
create policy "audit logs admin only" on public.admin_audit_logs for select using (public.is_admin());

-- Client-side direct writes are intentionally not granted. Mutations must go through
-- authenticated Edge Functions that validate role, turn, stack, consent and audit events.
