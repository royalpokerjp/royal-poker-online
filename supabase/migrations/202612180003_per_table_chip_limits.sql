-- Per-table limits for initial free-play entry and rebuy requests.
alter table public.tables
  add column if not exists max_entry_chips bigint not null default 50000,
  add column if not exists max_rebuy_chips bigint not null default 50000;

alter table public.tables
  drop constraint if exists tables_max_entry_chips_check,
  drop constraint if exists tables_max_rebuy_chips_check;
alter table public.tables
  add constraint tables_max_entry_chips_check
    check (max_entry_chips between 5000 and 50000 and max_entry_chips % 5000 = 0),
  add constraint tables_max_rebuy_chips_check
    check (max_rebuy_chips between 5000 and 50000 and max_rebuy_chips % 5000 = 0);

-- The selected entry amount must not exceed the table's configured ceiling.
create or replace function public.enqueue_table_seat(
  p_table_id uuid, p_user_id uuid, p_seat_no integer, p_chips bigint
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
  if p_chips < 5000 or p_chips > v_table.max_entry_chips or p_chips % 5000 <> 0 then
    raise exception 'Entry amount exceeds this table limit';
  end if;
  if p_seat_no > v_table.max_players then raise exception 'Seat does not exist'; end if;
  if exists(select 1 from public.table_seats where table_id=p_table_id and user_id=p_user_id) then
    raise exception 'Already seated at this table';
  end if;
  if exists(select 1 from public.table_seats where table_id=p_table_id and seat_no=p_seat_no) then
    raise exception 'That position is already occupied';
  end if;
  if exists(select 1 from public.join_requests where table_id=p_table_id and user_id=p_user_id and status in ('pending','queued','funded')) then
    raise exception 'You already have an active seat request';
  end if;
  insert into public.join_requests(user_id,table_id,status,requested_seat_no,requested_chips)
  values(p_user_id,p_table_id,'queued',p_seat_no,p_chips)
  returning id into v_request_id;
  return jsonb_build_object('ok',true,'request_id',v_request_id,'seat_no',p_seat_no,'chips',p_chips,'status','awaiting_admin_free_chip_approval');
end;
$$;
revoke all on function public.enqueue_table_seat(uuid,uuid,integer,bigint) from public, anon;
grant execute on function public.enqueue_table_seat(uuid,uuid,integer,bigint) to authenticated;

-- Final admin approval rechecks the current per-table ceiling.
create or replace function public.admin_fund_queued_seat(
  p_request_id uuid, p_admin_id uuid, p_amount bigint
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.join_requests%rowtype;
  v_cap bigint;
begin
  if auth.uid() is not null and auth.uid() <> p_admin_id then raise exception 'Unauthorized'; end if;
  if not exists(select 1 from public.profiles where id=p_admin_id and role='admin') then raise exception 'Admin only'; end if;
  select * into v_req from public.join_requests where id=p_request_id for update;
  if not found or v_req.status <> 'queued' then raise exception 'Queued reservation not found'; end if;
  select max_entry_chips into v_cap from public.tables where id=v_req.table_id;
  if v_req.requested_chips is null or p_amount <> v_req.requested_chips or p_amount > v_cap then
    raise exception 'Requested amount does not meet the current table limit';
  end if;
  update public.join_requests
  set status='funded', allocated_chips=p_amount, funded_by=p_admin_id, funded_at=now()
  where id=p_request_id;
  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(p_admin_id,'free_chips_granted',v_req.user_id,v_req.table_id,
    jsonb_build_object('request_id',p_request_id,'amount',p_amount,'seat_no',v_req.requested_seat_no,'table_limit',v_cap));
  return jsonb_build_object('ok',true,'status','funded','amount',p_amount,'seat_no',v_req.requested_seat_no);
end;
$$;
revoke all on function public.admin_fund_queued_seat(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.admin_fund_queued_seat(uuid,uuid,bigint) to service_role;

-- A pending rebuy cannot be approved above the table's current rebuy ceiling.
create or replace function public.admin_decide_rebuy(
  p_request_id uuid, p_accepted boolean, p_admin_id uuid
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.rebuy_requests%rowtype;
  v_new_stack bigint;
  v_cap bigint;
begin
  if not exists (select 1 from public.profiles where id=p_admin_id and role='admin') then raise exception 'Admin only'; end if;
  select * into v_req from public.rebuy_requests where id=p_request_id for update;
  if not found or v_req.status <> 'pending' then raise exception 'Pending rebuy request not found'; end if;
  if p_accepted then
    select max_rebuy_chips into v_cap from public.tables where id=v_req.table_id;
    if v_req.amount > coalesce(v_cap,50000) then raise exception 'Rebuy amount exceeds this table limit'; end if;
    update public.table_seats set stack=stack+v_req.amount
    where table_id=v_req.table_id and user_id=v_req.user_id
    returning stack into v_new_stack;
    if v_new_stack is null then raise exception 'Player is not seated at this table'; end if;
  end if;
  update public.rebuy_requests
  set status=case when p_accepted then 'approved' else 'denied' end,
      decided_at=now(), decided_by=p_admin_id
  where id=p_request_id;
  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(p_admin_id,'decide_rebuy',v_req.user_id,v_req.table_id,
    jsonb_build_object('request_id',p_request_id,'accepted',p_accepted,'amount',v_req.amount,'new_stack',v_new_stack,'table_limit',v_cap));
  return jsonb_build_object('ok',true,'accepted',p_accepted,'new_stack',v_new_stack);
end;
$$;
revoke all on function public.admin_decide_rebuy(uuid,boolean,uuid) from public, anon, authenticated;
grant execute on function public.admin_decide_rebuy(uuid,boolean,uuid) to service_role;
