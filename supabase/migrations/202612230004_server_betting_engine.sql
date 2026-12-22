-- Authoritative betting state for each hand. The browser never supplies stacks, pot, or turn ownership.
create table if not exists public.hand_betting_state (
  hand_id uuid primary key references public.hands(id) on delete cascade,
  dealer_seat integer not null,
  small_blind integer not null,
  big_blind integer not null,
  current_bet bigint not null default 0,
  min_raise bigint not null,
  actor_user_id uuid,
  street text not null default 'preflop',
  updated_at timestamptz not null default now()
);
create table if not exists public.hand_player_state (
  hand_id uuid not null references public.hands(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seat_no integer not null,
  street_committed bigint not null default 0,
  total_committed bigint not null default 0,
  folded boolean not null default false,
  all_in boolean not null default false,
  acted boolean not null default false,
  primary key(hand_id,user_id),
  unique(hand_id,seat_no)
);
create table if not exists public.hand_actions (
  id bigint generated always as identity primary key,
  hand_id uuid not null references public.hands(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check(action in ('fold','check','call','bet','raise','all_in')),
  amount bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.hand_betting_state enable row level security;
alter table public.hand_player_state enable row level security;
alter table public.hand_actions enable row level security;
revoke all on public.hand_betting_state,public.hand_player_state,public.hand_actions from anon,authenticated;
grant select on public.hand_betting_state,public.hand_player_state to authenticated;

create or replace function public.initialize_hand_betting(p_hand_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  h public.hands%rowtype;
  n integer;
  dealer integer;
  sb integer;
  bb integer;
  sb_user uuid;
  bb_user uuid;
  first_actor uuid;
  p record;
  posted bigint;
  seat_stack bigint;
begin
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status <> 'dealing' then raise exception 'Hand is not awaiting initialization'; end if;
  if exists(select 1 from public.hand_betting_state where hand_id=p_hand_id) then raise exception 'Hand already initialized'; end if;
  select small_blind,big_blind into sb,bb from public.game_settings where id=true;
  if sb is null or bb is null or sb<1 or bb<=sb then raise exception 'Invalid blind settings'; end if;
  insert into public.hand_player_state(hand_id,user_id,seat_no)
    select p_hand_id,s.user_id,s.seat_no from public.table_seats s
    join public.hand_private_cards c on c.hand_id=p_hand_id and c.user_id=s.user_id
    where s.table_id=h.table_id order by s.seat_no;
  select count(*) into n from public.hand_player_state where hand_id=p_hand_id;
  if n<2 or n>9 then raise exception 'Hand requires 2-9 seated players'; end if;
  -- Rotate dealer deterministically by hand number over the current occupied seats.
  select seat_no into dealer from public.hand_player_state where hand_id=p_hand_id
    order by seat_no offset ((h.hand_no-1)%n) limit 1;
  select user_id into sb_user from public.hand_player_state where hand_id=p_hand_id
    and seat_no=(select seat_no from public.hand_player_state where hand_id=p_hand_id and seat_no>dealer order by seat_no limit 1);
  if sb_user is null then select user_id into sb_user from public.hand_player_state where hand_id=p_hand_id order by seat_no limit 1; end if;
  select user_id into bb_user from public.hand_player_state where hand_id=p_hand_id
    and seat_no=(select seat_no from public.hand_player_state where hand_id=p_hand_id and seat_no>(select seat_no from public.hand_player_state where hand_id=p_hand_id and user_id=sb_user) order by seat_no limit 1);
  if bb_user is null then select user_id into bb_user from public.hand_player_state where hand_id=p_hand_id and user_id<>sb_user order by seat_no limit 1; end if;
  -- Heads-up: dealer posts small blind; otherwise the next occupied seat does.
  if n=2 then sb_user := (select user_id from public.hand_player_state where hand_id=p_hand_id and seat_no=dealer); bb_user := (select user_id from public.hand_player_state where hand_id=p_hand_id and user_id<>sb_user); end if;
  for p in select user_id from public.hand_player_state where hand_id=p_hand_id and user_id in (sb_user,bb_user) loop
    posted := case when p.user_id=sb_user then sb else bb end;
    select stack into seat_stack from public.table_seats where table_id=h.table_id and user_id=p.user_id for update;
    posted := least(posted,seat_stack);
    update public.table_seats set stack=stack-posted where table_id=h.table_id and user_id=p.user_id;
    update public.hand_player_state set street_committed=posted,total_committed=posted,all_in=(seat_stack-posted=0)
      where hand_id=p_hand_id and user_id=p.user_id;
  end loop;
  -- First actor is the first player with chips who is clockwise after the big blind.
  -- This also handles a short-stacked blind being all-in.
  select user_id into first_actor from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in
    order by ((seat_no-(select seat_no from public.hand_player_state
      where hand_id=p_hand_id and user_id=bb_user)+9)%9) limit 1;
  if first_actor is null then
    raise exception 'No player can act after blind posting';
  end if;
  insert into public.hand_betting_state(hand_id,dealer_seat,small_blind,big_blind,current_bet,min_raise,actor_user_id)
    values(p_hand_id,dealer,sb,bb,(select street_committed from public.hand_player_state where hand_id=p_hand_id and user_id=bb_user),bb,first_actor);
  update public.hands set status='preflop',actor_user_id=first_actor,pot=(select coalesce(sum(street_committed),0) from public.hand_player_state where hand_id=p_hand_id),deadline_at=now()+interval '20 seconds' where id=p_hand_id;
  return jsonb_build_object('ok',true,'dealer_seat',dealer,'small_blind',sb,'big_blind',bb,'actor_user_id',first_actor);
end $$;

create or replace function public.submit_hand_action(
  p_hand_id uuid,p_user_id uuid,p_action text,p_amount bigint default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  h public.hands%rowtype;
  b public.hand_betting_state%rowtype;
  ps public.hand_player_state%rowtype;
  seat_stack bigint;
  to_call bigint;
  paid bigint:=0;
  target bigint;
  raise_by bigint;
  next_actor uuid;
  round_done boolean;
  live_count integer;
  pending_count integer;
begin
  if auth.uid() is null or auth.uid()<>p_user_id then raise exception 'Unauthorized'; end if;
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status not in ('preflop','flop','turn','river') then raise exception 'Hand is not accepting actions'; end if;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if not found or b.actor_user_id<>p_user_id then raise exception 'Not your turn'; end if;
  select * into ps from public.hand_player_state where hand_id=p_hand_id and user_id=p_user_id for update;
  select stack into seat_stack from public.table_seats where table_id=h.table_id and user_id=p_user_id for update;
  if ps.folded or ps.all_in or seat_stack is null then raise exception 'Player cannot act'; end if;
  to_call:=greatest(0,b.current_bet-ps.street_committed);
  if ps.acted and b.current_bet>ps.street_committed and p_action in ('bet','raise') then raise exception 'Betting was not reopened by the short all-in'; end if;
  if p_action='fold' then update public.hand_player_state set folded=true,acted=true where hand_id=p_hand_id and user_id=p_user_id;
  elsif p_action='check' then
    if to_call<>0 then raise exception 'Cannot check facing a bet'; end if;
    update public.hand_player_state set acted=true where hand_id=p_hand_id and user_id=p_user_id;
  elsif p_action='call' then
    if to_call=0 then raise exception 'Nothing to call'; end if;
    paid:=least(seat_stack,to_call);
    update public.table_seats set stack=stack-paid where table_id=h.table_id and user_id=p_user_id;
    update public.hand_player_state set street_committed=street_committed+paid,total_committed=total_committed+paid,all_in=(seat_stack-paid=0),acted=true where hand_id=p_hand_id and user_id=p_user_id;
  elsif p_action in ('bet','raise') then
    if p_amount<=b.current_bet or p_amount<=ps.street_committed then raise exception 'Raise target must exceed current bet'; end if;
    target:=least(p_amount,ps.street_committed+seat_stack);
    raise_by:=target-b.current_bet;
    if target<b.current_bet+b.min_raise and target<ps.street_committed+seat_stack then raise exception 'Raise is below minimum'; end if;
    paid:=target-ps.street_committed;
    update public.table_seats set stack=stack-paid where table_id=h.table_id and user_id=p_user_id;
    update public.hand_player_state set street_committed=target,total_committed=total_committed+paid,all_in=(seat_stack-paid=0),acted=true where hand_id=p_hand_id and user_id=p_user_id;
    if raise_by>=b.min_raise then
      update public.hand_betting_state set current_bet=target,min_raise=raise_by where hand_id=p_hand_id;
      update public.hand_player_state set acted=false where hand_id=p_hand_id and user_id<>p_user_id and not folded and not all_in;
    end if;
  elsif p_action='all_in' then
    paid:=seat_stack; target:=ps.street_committed+paid; raise_by:=target-b.current_bet;
    update public.table_seats set stack=0 where table_id=h.table_id and user_id=p_user_id;
    update public.hand_player_state set street_committed=target,total_committed=total_committed+paid,all_in=true,acted=true where hand_id=p_hand_id and user_id=p_user_id;
    if target>b.current_bet then
      update public.hand_betting_state set current_bet=target,min_raise=case when raise_by>=b.min_raise then raise_by else min_raise end where hand_id=p_hand_id;
      if raise_by>=b.min_raise then update public.hand_player_state set acted=false where hand_id=p_hand_id and user_id<>p_user_id and not folded and not all_in; end if;
    end if;
  else raise exception 'Unsupported action'; end if;
  insert into public.hand_actions(hand_id,user_id,action,amount) values(p_hand_id,p_user_id,p_action,paid);
  update public.hands set pot=coalesce(pot,0)+paid where id=p_hand_id;
  select count(*) into live_count from public.hand_player_state where hand_id=p_hand_id and not folded;
  if live_count=1 then
    select user_id into next_actor from public.hand_player_state where hand_id=p_hand_id and not folded limit 1;
    update public.hands set actor_user_id=null,deadline_at=null,status='showdown' where id=p_hand_id;
    return jsonb_build_object('ok',true,'paid',paid,'hand_complete',true,'winner_by_fold',next_actor);
  end if;
  select user_id into next_actor from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in and (not acted or street_committed<(select current_bet from public.hand_betting_state where hand_id=p_hand_id))
    order by ((seat_no-(select seat_no from public.hand_player_state where hand_id=p_hand_id and user_id=p_user_id)+9)%9) limit 1;
  select count(*) into pending_count from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in and (not acted or street_committed<(select current_bet from public.hand_betting_state where hand_id=p_hand_id));
  round_done:=pending_count=0;
  if round_done then
    update public.hands set actor_user_id=null,deadline_at=null where id=p_hand_id;
  else
    if next_actor is null then
      select user_id into next_actor from public.hand_player_state where hand_id=p_hand_id and not folded and not all_in order by seat_no limit 1;
    end if;
    update public.hands set actor_user_id=next_actor,deadline_at=now()+interval '20 seconds' where id=p_hand_id;
  end if;
  update public.hand_betting_state set actor_user_id=case when round_done then null else next_actor end,updated_at=now() where hand_id=p_hand_id;
  return jsonb_build_object('ok',true,'paid',paid,'stack_remaining',(select stack from public.table_seats where table_id=h.table_id and user_id=p_user_id),'street_complete',round_done,'next_actor',next_actor,'pot',(select pot from public.hands where id=p_hand_id));
end $$;
revoke all on function public.initialize_hand_betting(uuid) from public,anon,authenticated;
grant execute on function public.initialize_hand_betting(uuid) to service_role;
revoke all on function public.submit_hand_action(uuid,uuid,text,bigint) from public,anon;
grant execute on function public.submit_hand_action(uuid,uuid,text,bigint) to authenticated,service_role;
