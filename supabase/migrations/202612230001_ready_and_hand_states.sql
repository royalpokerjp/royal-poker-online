create table if not exists public.hand_ready_players (
 table_id uuid not null references public.tables(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 ready_at timestamptz not null default now(),
 primary key(table_id,user_id)
);
alter table public.hand_ready_players enable row level security;
create policy "players read own ready state" on public.hand_ready_players for select using (user_id=auth.uid() or public.is_admin());
revoke insert,update,delete on public.hand_ready_players from anon,authenticated;

create table if not exists public.hand_player_states (
 hand_id uuid not null references public.hands(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 seat_no integer not null,
 committed bigint not null default 0,
 folded boolean not null default false,
 all_in boolean not null default false,
 acted boolean not null default false,
 primary key(hand_id,user_id)
);
alter table public.hand_player_states enable row level security;
create policy "players read hand state" on public.hand_player_states for select using (auth.uid() is not null);
revoke insert,update,delete on public.hand_player_states from anon,authenticated;
