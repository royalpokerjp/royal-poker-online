-- Store the player's requested free-play stack with the seat reservation.
alter table public.join_requests
  add column if not exists requested_chips bigint
  check (requested_chips between 5000 and 50000 and requested_chips % 5000 = 0);

-- Replace the earlier three-argument reservation RPC with an amount-aware version.
drop function if exists public.enqueue_table_seat(uuid, uuid, integer);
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
  if p_chips < 5000 or p_chips > 50000 or p_chips % 5000 <> 0 then
    raise exception 'Chip amount must be 5,000-50,000 in 5,000 increments';
  end if;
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

-- Approval grants exactly the amount the player requested; the admin cannot silently change it.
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
  select * into v_req from public.join_requests where id=p_request_id for update;
  if not found or v_req.status <> 'queued' then raise exception 'Queued reservation not found'; end if;
  if v_req.requested_chips is null or p_amount <> v_req.requested_chips then
    raise exception 'Approved amount must match the player's requested amount';
  end if;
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
