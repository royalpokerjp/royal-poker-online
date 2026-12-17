-- ROYAL POKER: close schema gaps and make approvals transactional.
alter table public.tables
  add column if not exists is_open boolean not null default false;

alter table public.game_settings
  add column if not exists initial_stack bigint not null default 10000
    check (initial_stack between 1000 and 1000000);

alter table public.rebuy_requests
  drop constraint if exists rebuy_requests_amount_check;
alter table public.rebuy_requests
  add constraint rebuy_requests_amount_check
  check (amount between 5000 and 50000 and amount % 5000 = 0);

create table if not exists public.table_exit_logs (
  id bigint generated always as identity primary key,
  table_id uuid not null references public.tables(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  final_stack bigint not null check (final_stack >= 0),
  exited_at timestamptz not null default now()
);
alter table public.table_exit_logs enable row level security;
drop policy if exists "exit logs admin or owner" on public.table_exit_logs;
create policy "exit logs admin or owner" on public.table_exit_logs
  for select using (user_id = auth.uid() or public.is_admin());
revoke all on public.table_exit_logs from anon, authenticated;
grant select on public.table_exit_logs to authenticated;

create or replace function public.admin_decide_join(
  p_request_id uuid, p_accepted boolean, p_admin_id uuid
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.join_requests%rowtype;
  v_table public.tables%rowtype;
  v_seat integer;
  v_stack bigint;
begin
  if not exists (select 1 from public.profiles where id=p_admin_id and role='admin') then
    raise exception 'Admin only';
  end if;
  select * into v_req from public.join_requests where id=p_request_id for update;
  if not found or v_req.status <> 'pending' then raise exception 'Pending join request not found'; end if;
  select * into v_table from public.tables where id=v_req.table_id for update;
  if p_accepted then
    if v_table.is_open is not true then raise exception 'Table is closed'; end if;
    if exists(select 1 from public.table_seats where table_id=v_req.table_id and user_id=v_req.user_id) then
      raise exception 'Player already seated';
    end if;
    select n into v_seat
    from generate_series(1,v_table.max_players) n
    where not exists(select 1 from public.table_seats s where s.table_id=v_req.table_id and s.seat_no=n)
    order by n limit 1;
    if v_seat is null then raise exception 'Table is full'; end if;
    select initial_stack into v_stack from public.game_settings where id=true;
    insert into public.table_seats(table_id,user_id,seat_no,stack)
    values(v_req.table_id,v_req.user_id,v_seat,coalesce(v_stack,10000));
  end if;
  update public.join_requests
  set status=case when p_accepted then 'approved' else 'denied' end,
      decided_at=now(), decided_by=p_admin_id
  where id=p_request_id;
  insert into public.admin_audit_logs(admin_id,event_type,target_user_id,table_id,details)
  values(p_admin_id,'decide_join',v_req.user_id,v_req.table_id,
    jsonb_build_object('request_id',p_request_id,'accepted',p_accepted,'seat_no',case when p_accepted then v_seat else null end));
  return jsonb_build_object('ok',true,'accepted',p_accepted,'seat_no',case when p_accepted then v_seat else null end);
end;
$$;

create or replace function public.admin_decide_rebuy(
  p_request_id uuid, p_accepted boolean, p_admin_id uuid
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_req public.rebuy_requests%rowtype;
  v_new_stack bigint;
begin
  if not exists (select 1 from public.profiles where id=p_admin_id and role='admin') then
    raise exception 'Admin only';
  end if;
  select * into v_req from public.rebuy_requests where id=p_request_id for update;
  if not found or v_req.status <> 'pending' then raise exception 'Pending rebuy request not found'; end if;
  if p_accepted then
    update public.table_seats
    set stack=stack+v_req.amount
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
    jsonb_build_object('request_id',p_request_id,'accepted',p_accepted,'amount',v_req.amount,'new_stack',v_new_stack));
  return jsonb_build_object('ok',true,'accepted',p_accepted,'new_stack',v_new_stack);
end;
$$;

revoke all on function public.admin_decide_join(uuid,boolean,uuid) from public, anon, authenticated;
revoke all on function public.admin_decide_rebuy(uuid,boolean,uuid) from public, anon, authenticated;
grant execute on function public.admin_decide_join(uuid,boolean,uuid) to service_role;
grant execute on function public.admin_decide_rebuy(uuid,boolean,uuid) to service_role;
