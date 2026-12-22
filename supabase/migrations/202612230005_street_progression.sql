create or replace function public.reset_hand_betting_street(p_hand_id uuid,p_next_street text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hands%rowtype; b public.hand_betting_state%rowtype; next_actor uuid;
begin
  if p_next_street not in ('flop','turn','river','showdown') then raise exception 'Invalid street'; end if;
  select * into h from public.hands where id=p_hand_id for update;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if not found or b.actor_user_id is not null then raise exception 'Betting round is not complete'; end if;
  update public.hand_player_state set street_committed=0,acted=false
    where hand_id=p_hand_id and not folded and not all_in;
  if p_next_street='showdown' then
    update public.hands set status='showdown',actor_user_id=null,deadline_at=null where id=p_hand_id;
    update public.hand_betting_state set street='showdown',current_bet=0,actor_user_id=null,updated_at=now() where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'status','showdown');
  end if;
  select user_id into next_actor from public.hand_player_state
    where hand_id=p_hand_id and not folded and not all_in
    order by ((seat_no-b.dealer_seat+9)%9) limit 1;
  update public.hand_betting_state set street=p_next_street,current_bet=0,min_raise=b.big_blind,
    actor_user_id=next_actor,updated_at=now() where hand_id=p_hand_id;
  update public.hands set status=p_next_street,actor_user_id=next_actor,deadline_at=case when next_actor is null then null else now()+interval '20 seconds' end where id=p_hand_id;
  return jsonb_build_object('ok',true,'status',p_next_street,'next_actor',next_actor);
end $$;
revoke all on function public.reset_hand_betting_street(uuid,text) from public,anon,authenticated;
grant execute on function public.reset_hand_betting_street(uuid,text) to service_role;
