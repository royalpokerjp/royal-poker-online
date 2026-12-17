-- ROYAL POKER: public registration and player-selected seat queue.
-- Account creation is open; table availability remains exclusively admin-controlled.
drop trigger if exists royal_require_invitation_before_signup on auth.users;

create or replace function public.has_app_access()
returns boolean language sql stable security definer
set search_path = public
as $$
  select auth.uid() is not null;
$$;
revoke all on function public.has_app_access() from public;
grant execute on function public.has_app_access() to authenticated;

-- Replace invitation-gated read policies with authenticated-user access.
drop policy if exists "settings readable" on public.game_settings;
create policy "settings readable" on public.game_settings for select using (auth.uid() is not null);
drop policy if exists "tables visible to invited users" on public.tables;
drop policy if exists "tables visible to signed-in users" on public.tables;
create policy "tables visible to signed-in users" on public.tables for select using (auth.uid() is not null);
drop policy if exists "seats visible to invited users" on public.table_seats;
drop policy if exists "seats visible to signed-in users" on public.table_seats;
create policy "seats visible to signed-in users" on public.table_seats for select using (auth.uid() is not null);
drop policy if exists "hands visible to invited users" on public.hands;
drop policy if exists "hands visible to signed-in users" on public.hands;
create policy "hands visible to signed-in users" on public.hands for select using (auth.uid() is not null);
drop policy if exists "invited players read own hole cards" on public.hand_private_cards;
create policy "players read own hole cards" on public.hand_private_cards for select
using (user_id = auth.uid());
drop policy if exists "actions visible to invited users" on public.hand_actions;
drop policy if exists "actions visible to signed-in users" on public.hand_actions;
create policy "actions visible to signed-in users" on public.hand_actions for select using (auth.uid() is not null);
drop policy if exists "own join requests or admin" on public.join_requests;
drop policy if exists "own rebuy requests or admin" on public.rebuy_requests;
drop policy if exists "own terms consents or admin" on public.terms_consents;
create policy "own join requests or admin" on public.join_requests for select
using (user_id = auth.uid() or public.is_admin());
create policy "own rebuy requests or admin" on public.rebuy_requests for select
using (user_id = auth.uid() or public.is_admin());
create policy "own terms consents or admin" on public.terms_consents for select
using (user_id = auth.uid() or public.is_admin());

-- Keep legacy invitation tables/functions for historical audit only; they no longer gate signup.
alter table public.join_requests
  drop constraint if exists join_requests_status_check;
alter table public.join_requests
  add constraint join_requests_status_check
  check (status in ('pending','approved','denied','queued','funded','seated'));
alter table public.join_requests
  add column if not exists requested_seat_no integer check (requested_seat_no between 1 and 9),
  add column if not exists allocated_chips bigint check (allocated_chips between 1000 and 1000000),
  add column if not exists funded_by uuid references public.profiles(id),
  add column if not exists funded_at timestamptz;

create unique index if not exists one_active_seat_request_per_user_table
on public.join_requests(table_id,user_id)
where status in ('pending','queued');

create or replace function public.enqueue_table_seat(
  p_table_id uuid, p_user_id uuid, p_seat_no integer
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_table public.tables%rowtype;
  v_request_id uuid;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then raise exception 'Unauthorized'; end if;
  if p_seat_no < 1 or p_seat_no > 9 then raise exception 'Invalid seat'; end if;
  select * into v_table from public.tables where id=p_table_id for update;
  if not found then raise exception 'Table not found'; end if;
  if v_table.is_open is not true then raise exception 'Table is offline'; end if;
  if p_seat_no > v_table.max_players then raise exception 'Seat does not exist'; end if;
  if exists(select 1 from public.table_seats where table_id=p_table_id and user_id=p_user_id) then
    raise exception 'Already seated at this table';
  end if;
  if exists(select 1 from public.table_seats where table_id=p_table_id and seat_no=p_seat_no) then
    raise exception 'That position is already occupied';
  end if;
  if exists(select 1 from public.join_requests where table_id=p_table_id and user_id=p_user_id and status in ('pending','queued')) then
    raise exception 'You already have a pending seat request';
  end if;
  insert into public.join_requests(user_id,table_id,status,requested_seat_no)
  values(p_user_id,p_table_id,'queued',p_seat_no)
  returning id into v_request_id;
  return jsonb_build_object('ok',true,'request_id',v_request_id,'seat_no',p_seat_no,'status','queued_for_next_hand');
end;
$$;
revoke all on function public.enqueue_table_seat(uuid,uuid,integer) from public, anon;
grant execute on function public.enqueue_table_seat(uuid,uuid,integer) to authenticated;

-- Called only by trusted server-side game progression after a hand completes
-- and before the next hand starts. Occupied/claimed seats are rechecked atomically.
create or replace function public.activate_queued_seats(p_table_id uuid)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  v_req record;
  v_stack bigint;
  v_added integer := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Server/admin only'; end if;
  select initial_stack into v_stack from public.game_settings where id=true;
  for v_req in
    select * from public.join_requests
    where table_id=p_table_id and status='funded'
    order by requested_at, id
    for update
  loop
    if not exists(select 1 from public.table_seats where table_id=p_table_id and seat_no=v_req.requested_seat_no)
       and not exists(select 1 from public.table_seats where table_id=p_table_id and user_id=v_req.user_id) then
      insert into public.table_seats(table_id,user_id,seat_no,stack)
      values(p_table_id,v_req.user_id,v_req.requested_seat_no,coalesce(v_req.allocated_chips,v_stack,10000));
      update public.join_requests set status='seated', decided_at=now()
      where id=v_req.id;
      v_added := v_added + 1;
    else
      update public.join_requests set status='denied', decided_at=now()
      where id=v_req.id;
    end if;
  end loop;
  return v_added;
end;
$$;
revoke all on function public.activate_queued_seats(uuid) from public, anon, authenticated;
grant execute on function public.activate_queued_seats(uuid) to service_role;


-- Admin grants free-play chips to a queued seat reservation. The reservation
-- remains queued until the next-hand activation routine seats the funded player.
create or replace function public.admin_fund_queued_seat(
  p_request_id uuid, p_admin_id uuid, p_amount bigint
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.join_requests%rowtype;
begin
  if auth.uid() is not null and auth.uid() <> p_admin_id then raise exception 'Unauthorized'; end if;
  if not exists(select 1 from public.profiles where id=p_admin_id and role='admin') then
    raise exception 'Admin only';
  end if;
  if p_amount < 1000 or p_amount > 1000000 then raise exception 'Chip amount must be 1,000-1,000,000'; end if;
  select * into v_req from public.join_requests where id=p_request_id for update;
  if not found or v_req.status <> 'queued' then raise exception 'Queued reservation not found'; end if;
  update public.join_requests
  set status='funded', allocated_chips=p_amount, funded_by=p_admin_id, funded_at=now()
  where id=p_request_id;
  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(p_admin_id,'free_chips_granted',v_req.user_id,v_req.table_id,
    jsonb_build_object('request_id',p_request_id,'amount',p_amount,'seat_no',v_req.requested_seat_no));
  return jsonb_build_object('ok',true,'status','funded','amount',p_amount,'seat_no',v_req.requested_seat_no);
end;
$$;
revoke all on function public.admin_fund_queued_seat(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.admin_fund_queued_seat(uuid,uuid,bigint) to service_role;
