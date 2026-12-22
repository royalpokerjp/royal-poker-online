-- Let the administrator adjust a requested rebuy amount before approval.
-- The original request amount is retained; the approved amount and difference are audited.
create or replace function public.admin_decide_rebuy(
  p_request_id uuid,
  p_accepted boolean,
  p_admin_id uuid,
  p_approved_amount bigint default null
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.rebuy_requests%rowtype;
  v_new_stack bigint;
  v_max_rebuy bigint;
  v_amount bigint;
begin
  if auth.uid() is not null and auth.uid() <> p_admin_id then
    raise exception 'Unauthorized';
  end if;
  if not exists(select 1 from public.profiles where id=p_admin_id and role='admin') then
    raise exception 'Admin only';
  end if;

  select * into v_req
  from public.rebuy_requests
  where id=p_request_id
  for update;

  if not found or v_req.status <> 'pending' then
    raise exception 'Pending rebuy request not found';
  end if;

  if p_accepted then
    select coalesce(max_rebuy_chips,50000) into v_max_rebuy
    from public.tables where id=v_req.table_id;
    v_amount := p_approved_amount;
    if v_amount is null or v_amount < 5000 or v_amount > least(coalesce(v_max_rebuy,50000),50000) or v_amount % 5000 <> 0 then
      raise exception 'Approved rebuy must be within table limit, 5,000-50,000 in 5,000 increments';
    end if;
    update public.table_seats
    set stack=stack+v_amount
    where table_id=v_req.table_id and user_id=v_req.user_id
    returning stack into v_new_stack;
    if v_new_stack is null then
      raise exception 'Player is not seated at this table';
    end if;
  else
    v_amount := null;
  end if;

  update public.rebuy_requests
  set status=case when p_accepted then 'approved' else 'denied' end,
      decided_at=now(),
      decided_by=p_admin_id
  where id=p_request_id;

  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(
    p_admin_id,
    'decide_rebuy',
    v_req.user_id,
    v_req.table_id,
    jsonb_build_object(
      'request_id',p_request_id,
      'accepted',p_accepted,
      'requested_amount',v_req.amount,
      'approved_amount',v_amount,
      'difference',case when p_accepted then v_amount-v_req.amount else null end,
      'new_stack',v_new_stack
    )
  );

  return jsonb_build_object(
    'ok',true,
    'accepted',p_accepted,
    'requested_amount',v_req.amount,
    'approved_amount',v_amount,
    'new_stack',v_new_stack
  );
end;
$$;

revoke all on function public.admin_decide_rebuy(uuid,boolean,uuid) from public, anon, authenticated;
revoke all on function public.admin_decide_rebuy(uuid,boolean,uuid,bigint) from public, anon, authenticated;
grant execute on function public.admin_decide_rebuy(uuid,boolean,uuid,bigint) to service_role;
