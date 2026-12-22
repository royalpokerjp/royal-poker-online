-- Allow the administrator to approve a different free-chip amount from the player's request.
-- The requested amount remains unchanged; the approved amount is stored separately.
create or replace function public.admin_fund_queued_seat(
  p_request_id uuid, p_admin_id uuid, p_amount bigint
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.join_requests%rowtype;
begin
  if auth.uid() is not null and auth.uid() <> p_admin_id then
    raise exception 'Unauthorized';
  end if;
  if not exists(select 1 from public.profiles where id=p_admin_id and role='admin') then
    raise exception 'Admin only';
  end if;
  if p_amount < 5000 or p_amount > 50000 or p_amount % 5000 <> 0 then
    raise exception 'Approved chips must be 5,000-50,000 in 5,000 increments';
  end if;

  select * into v_req
  from public.join_requests
  where id=p_request_id
  for update;

  if not found or v_req.status <> 'queued' then
    raise exception 'Queued reservation not found';
  end if;

  update public.join_requests
  set status='funded',
      allocated_chips=p_amount,
      funded_by=p_admin_id,
      funded_at=now()
  where id=p_request_id;

  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(
    p_admin_id,
    'free_chips_granted',
    v_req.user_id,
    v_req.table_id,
    jsonb_build_object(
      'request_id',p_request_id,
      'requested_amount',v_req.requested_chips,
      'approved_amount',p_amount,
      'difference',p_amount-v_req.requested_chips,
      'seat_no',v_req.requested_seat_no
    )
  );

  return jsonb_build_object(
    'ok',true,
    'status','funded',
    'requested_amount',v_req.requested_chips,
    'approved_amount',p_amount,
    'seat_no',v_req.requested_seat_no
  );
end;
$$;

revoke all on function public.admin_fund_queued_seat(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.admin_fund_queued_seat(uuid,uuid,bigint) to service_role;
