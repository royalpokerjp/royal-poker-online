-- Keep timeout turn order clockwise from the player who timed out.
create or replace function public.timeout_fold_hand_turn(p_hand_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  h public.hands%rowtype;
  b public.hand_betting_state%rowtype;
  actor_seat integer;
  next_actor uuid;
  live_count integer;
  pending_count integer;
  winner uuid;
begin
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status not in ('preflop','flop','turn','river') then
    raise exception 'Hand is not active';
  end if;
  if h.deadline_at is null or h.deadline_at>now() then
    raise exception 'Turn has not expired';
  end if;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if b.actor_user_id is null then raise exception 'No active actor'; end if;
  select seat_no into actor_seat from public.hand_player_state
    where hand_id=p_hand_id and user_id=b.actor_user_id;
  update public.hand_player_state set folded=true,acted=true
    where hand_id=p_hand_id and user_id=b.actor_user_id and not folded;
  insert into public.hand_actions(hand_id,user_id,action,amount)
    values(p_hand_id,b.actor_user_id,'fold',0);
  select count(*) into live_count from public.hand_player_state
    where hand_id=p_hand_id and not folded;
  if live_count=1 then
    select user_id into winner from public.hand_player_state
      where hand_id=p_hand_id and not folded limit 1;
    update public.hands set status='showdown',actor_user_id=null,deadline_at=null
      where id=p_hand_id;
    update public.hand_betting_state set actor_user_id=null,updated_at=now()
      where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'hand_complete',true,'winner_by_fold',winner);
  end if;
  select user_id into next_actor from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in and (not acted or street_committed<b.current_bet)
    order by ((seat_no-actor_seat+9)%9) limit 1;
  select count(*) into pending_count from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in
      and (not acted or street_committed<b.current_bet);
  if pending_count=0 then
    update public.hands set actor_user_id=null,deadline_at=null where id=p_hand_id;
    update public.hand_betting_state set actor_user_id=null,updated_at=now()
      where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'street_complete',true);
  end if;
  if next_actor is null then
    select user_id into next_actor from public.hand_player_state
      where hand_id=p_hand_id and not folded and not all_in
      order by ((seat_no-actor_seat+9)%9) limit 1;
  end if;
  update public.hands set actor_user_id=next_actor,deadline_at=now()+interval '20 seconds'
    where id=p_hand_id;
  update public.hand_betting_state set actor_user_id=next_actor,updated_at=now()
    where hand_id=p_hand_id;
  return jsonb_build_object('ok',true,'next_actor',next_actor);
end $$;
revoke all on function public.timeout_fold_hand_turn(uuid) from public,anon,authenticated;
grant execute on function public.timeout_fold_hand_turn(uuid) to service_role;
