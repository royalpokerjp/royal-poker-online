-- Durable ledger for rake retained by the platform.
create table if not exists public.hand_rake_ledger (
  hand_id uuid primary key references public.hands(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  gross_pot bigint not null check(gross_pot>=0),
  rake_basis_points integer not null check(rake_basis_points between 0 and 1000),
  rake_amount bigint not null check(rake_amount>=0),
  net_pot bigint not null check(net_pot>=0),
  recorded_at timestamptz not null default now()
);
alter table public.hand_rake_ledger enable row level security;
revoke all on public.hand_rake_ledger from anon,authenticated;

-- Finalize settled hands so the table can start the next hand, and persist the rake ledger atomically.
create or replace function public.apply_hand_payouts(p_hand_id uuid,p_payouts jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  h public.hands%rowtype;
  item record;
  n integer:=0;
  paid_total bigint:=0;
  rake_amount bigint:=0;
  rake_bps integer:=0;
begin
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status<>'showdown' then
    raise exception 'Hand is not ready for settlement';
  end if;
  if exists(select 1 from public.hand_settlements where hand_id=p_hand_id) then
    raise exception 'Hand already settled';
  end if;
  if jsonb_typeof(p_payouts)<>'object' then raise exception 'Invalid payouts'; end if;

  select coalesce(sum(value::bigint),0) into paid_total
    from jsonb_each_text(p_payouts);
  if paid_total<0 or paid_total>coalesce(h.pot,0) then
    raise exception 'Payout total exceeds the hand pot';
  end if;
  rake_amount:=coalesce(h.pot,0)-paid_total;
  select coalesce(s.rake_basis_points,0) into rake_bps
    from public.game_settings s where s.id=true;

  for item in select key,value from jsonb_each_text(p_payouts) loop
    if item.value::bigint<0 then raise exception 'Negative payout'; end if;
    update public.table_seats set stack=stack+item.value::bigint
      where table_id=h.table_id and user_id=item.key::uuid;
    if not found then raise exception 'Winner is not seated'; end if;
    n:=n+1;
  end loop;

  insert into public.hand_settlements(hand_id,payouts)
    values(p_hand_id,p_payouts);
  insert into public.hand_rake_ledger(hand_id,table_id,gross_pot,rake_basis_points,rake_amount,net_pot)
    values(p_hand_id,h.table_id,coalesce(h.pot,0),coalesce(rake_bps,0),rake_amount,paid_total);
  update public.hands
    set status='complete',ended_at=now(),actor_user_id=null,deadline_at=null
    where id=p_hand_id;
  return jsonb_build_object(
    'ok',true,'players_paid',n,'gross_pot',coalesce(h.pot,0),
    'rake',rake_amount,'net_pot',paid_total
  );
end $$;
revoke all on function public.apply_hand_payouts(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.apply_hand_payouts(uuid,jsonb) to service_role;
