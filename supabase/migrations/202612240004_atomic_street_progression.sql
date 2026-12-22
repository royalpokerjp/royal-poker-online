-- Advance one betting street atomically and reject stale/concurrent progression requests.
create or replace function public.advance_hand_street(p_hand_id uuid,p_expected_status text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  h public.hands%rowtype;
  b public.hand_betting_state%rowtype;
  next_status text;
  visible_count integer;
  board jsonb;
  next_actor uuid;
begin
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status<>p_expected_status or h.status not in ('preflop','flop','turn','river') then
    raise exception 'Hand status changed; refresh before advancing';
  end if;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if not found or b.actor_user_id is not null then
    raise exception 'Betting round is not complete';
  end if;
  select board_cards into board from public.hand_server_secrets where hand_id=p_hand_id;
  if board is null or jsonb_array_length(board)<>5 then
    raise exception 'Server board is missing or invalid';
  end if;

  if h.status='preflop' then next_status:='flop'; visible_count:=3;
  elsif h.status='flop' then next_status:='turn'; visible_count:=4;
  elsif h.status='turn' then next_status:='river'; visible_count:=5;
  else next_status:='showdown'; visible_count:=5;
  end if;

  update public.hand_player_state set street_committed=0,acted=false
    where hand_id=p_hand_id and not folded and not all_in;
  if next_status='showdown' then
    update public.hands set status='showdown',community_cards=board,
      actor_user_id=null,deadline_at=null where id=p_hand_id;
    update public.hand_betting_state set street='showdown',current_bet=0,
      actor_user_id=null,updated_at=now() where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'status','showdown','communityCards',board);
  end if;

  select user_id into next_actor from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in
    order by ((seat_no-b.dealer_seat+9)%9) limit 1;
  update public.hand_betting_state set street=next_status,current_bet=0,
    min_raise=b.big_blind,actor_user_id=next_actor,updated_at=now()
    where hand_id=p_hand_id;
  update public.hands set status=next_status,
    community_cards=(select jsonb_agg(value order by ordinality)
      from jsonb_array_elements(board) with ordinality where ordinality<=visible_count),
    actor_user_id=next_actor,
    deadline_at=case when next_actor is null then null else now()+interval '20 seconds' end
    where id=p_hand_id;
  return jsonb_build_object('ok',true,'status',next_status,
    'communityCards',(select jsonb_agg(value order by ordinality)
      from jsonb_array_elements(board) with ordinality where ordinality<=visible_count),
    'betting',jsonb_build_object('next_actor',next_actor));
end $$;
revoke all on function public.advance_hand_street(uuid,text) from public,anon,authenticated;
grant execute on function public.advance_hand_street(uuid,text) to service_role;
