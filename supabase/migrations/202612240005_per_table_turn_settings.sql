-- Per-table turn and extension duration choices configured by the administrator.
alter table public.tables
  add column if not exists turn_seconds integer not null default 20,
  add column if not exists extension_seconds integer not null default 20;

alter table public.tables
  drop constraint if exists tables_turn_seconds_check,
  drop constraint if exists tables_extension_seconds_check;
alter table public.tables
  add constraint tables_turn_seconds_check
    check (turn_seconds in (0,20,30,45,60)),
  add constraint tables_extension_seconds_check
    check (extension_seconds in (-1,0,5,10,20,30));

comment on column public.tables.turn_seconds is 'Per-turn duration in seconds; 0 means unlimited.';
comment on column public.tables.extension_seconds is 'Extension duration in seconds; 0 disables extension; -1 makes the current turn unlimited.';

create or replace function public.apply_table_turn_deadline(p_hand_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_turn_seconds integer;
  v_deadline timestamptz;
begin
  select t.turn_seconds into v_turn_seconds
  from public.hands h join public.tables t on t.id=h.table_id
  where h.id=p_hand_id and h.status in ('preflop','flop','turn','river') and h.actor_user_id is not null;
  if not found then
    update public.hands set deadline_at=null where id=p_hand_id;
    return null;
  end if;
  if v_turn_seconds=0 then
    update public.hands set deadline_at=null where id=p_hand_id returning deadline_at into v_deadline;
  else
    update public.hands set deadline_at=now()+make_interval(secs=>v_turn_seconds)
    where id=p_hand_id returning deadline_at into v_deadline;
  end if;
  return v_deadline;
end;
$$;
revoke all on function public.apply_table_turn_deadline(uuid) from public, anon, authenticated;
grant execute on function public.apply_table_turn_deadline(uuid) to service_role;

create or replace function public.extend_hand_turn(p_hand_id uuid,p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  h public.hands%rowtype;
  b public.hand_betting_state%rowtype;
  v_extension_seconds integer;
  used integer;
begin
  if auth.uid() is null or auth.uid()<>p_user_id then raise exception 'Unauthorized'; end if;
  select * into h from public.hands where id=p_hand_id for update;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if not found or b.actor_user_id<>p_user_id or h.status not in ('preflop','flop','turn','river') then
    raise exception 'Not your active turn';
  end if;
  select t.extension_seconds into v_extension_seconds
  from public.tables t where t.id=h.table_id;
  if v_extension_seconds=0 then raise exception 'Extensions are disabled for this table'; end if;
  select extensions_used into used from public.hand_player_state
  where hand_id=p_hand_id and user_id=p_user_id for update;
  if used>=5 then raise exception 'No extensions remaining'; end if;
  update public.hand_player_state set extensions_used=extensions_used+1
  where hand_id=p_hand_id and user_id=p_user_id;
  if v_extension_seconds=-1 then
    update public.hands set deadline_at=null where id=p_hand_id;
  else
    update public.hands
    set deadline_at=greatest(coalesce(deadline_at,now()),now())+make_interval(secs=>v_extension_seconds)
    where id=p_hand_id;
  end if;
  return jsonb_build_object(
    'ok',true,
    'extensions_remaining',4-used,
    'deadline_at',(select deadline_at from public.hands where id=p_hand_id),
    'unlimited',v_extension_seconds=-1
  );
end;
$$;
revoke all on function public.extend_hand_turn(uuid,uuid) from public,anon;
grant execute on function public.extend_hand_turn(uuid,uuid) to authenticated,service_role;
