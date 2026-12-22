-- Atomic hand reservation. The Edge Function still creates the shuffled secret deck,
-- but this RPC serializes starts and guarantees one active hand per table.
create or replace function public.reserve_hand_start(p_table_id uuid)
returns table(hand_id uuid, hand_no bigint, player_ids uuid[], seat_numbers integer[])
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hand_id uuid;
  v_hand_no bigint;
  v_ids uuid[];
  v_seats integer[];
  v_count integer;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Server/admin only';
  end if;
  perform 1 from public.tables where id=p_table_id and is_open=true for update;
  if not found then raise exception 'Table is offline or missing'; end if;

  -- Activate already-funded queued players at the hand boundary.
  perform public.activate_queued_seats(p_table_id);

  select array_agg(s.user_id order by s.seat_no),
         array_agg(s.seat_no order by s.seat_no),
         count(*)
    into v_ids,v_seats,v_count
  from public.hand_ready_players r
  join public.table_seats s on s.table_id=r.table_id and s.user_id=r.user_id
  where r.table_id=p_table_id and s.stack>0;
  if coalesce(v_count,0)<2 then raise exception 'At least two ready seated players are required'; end if;

  if exists(select 1 from public.hands where table_id=p_table_id
      and status in ('dealing','preflop','flop','turn','river','showdown')) then
    raise exception 'An active hand already exists';
  end if;

  select coalesce(max(h.hand_no),0)+1 into v_hand_no
  from public.hands h where h.table_id=p_table_id;

  insert into public.hands(table_id,hand_no,status,community_cards)
  values(p_table_id,v_hand_no,'dealing','[]'::jsonb)
  returning id into v_hand_id;

  insert into public.hand_player_states(hand_id,user_id,seat_no)
  select v_hand_id, unnest(v_ids), unnest(v_seats);

  delete from public.hand_ready_players where table_id=p_table_id;
  return query select v_hand_id,v_hand_no,v_ids,v_seats;
end;
$$;
revoke all on function public.reserve_hand_start(uuid) from public, anon, authenticated;
grant execute on function public.reserve_hand_start(uuid) to service_role;
