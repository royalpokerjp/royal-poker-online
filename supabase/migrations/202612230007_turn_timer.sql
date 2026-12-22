alter table public.hand_player_state add column if not exists extensions_used integer not null default 0 check(extensions_used between 0 and 5);
create or replace function public.extend_hand_turn(p_hand_id uuid,p_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hands%rowtype; b public.hand_betting_state%rowtype; used integer;
begin
  if auth.uid() is null or auth.uid()<>p_user_id then raise exception 'Unauthorized'; end if;
  select * into h from public.hands where id=p_hand_id for update;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if not found or b.actor_user_id<>p_user_id or h.status not in ('preflop','flop','turn','river') then raise exception 'Not your active turn'; end if;
  select extensions_used into used from public.hand_player_state where hand_id=p_hand_id and user_id=p_user_id for update;
  if used>=5 then raise exception 'No extensions remaining'; end if;
  update public.hand_player_state set extensions_used=extensions_used+1 where hand_id=p_hand_id and user_id=p_user_id;
  update public.hands set deadline_at=greatest(coalesce(deadline_at,now()),now())+interval '20 seconds' where id=p_hand_id;
  return jsonb_build_object('ok',true,'extensions_remaining',4-used,'deadline_at',(select deadline_at from public.hands where id=p_hand_id));
end $$;
revoke all on function public.extend_hand_turn(uuid,uuid) from public,anon;
grant execute on function public.extend_hand_turn(uuid,uuid) to authenticated,service_role;

create or replace function public.timeout_fold_hand_turn(p_hand_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hands%rowtype; b public.hand_betting_state%rowtype; ps public.hand_player_state%rowtype; next_actor uuid; live_count integer; pending_count integer; winner uuid;
begin
  select * into h from public.hands where id=p_hand_id for update;
  if not found or h.status not in ('preflop','flop','turn','river') then raise exception 'Hand is not active'; end if;
  if h.deadline_at is null or h.deadline_at>now() then raise exception 'Turn has not expired'; end if;
  select * into b from public.hand_betting_state where hand_id=p_hand_id for update;
  if b.actor_user_id is null then raise exception 'No active actor'; end if;
  update public.hand_player_state set folded=true,acted=true where hand_id=p_hand_id and user_id=b.actor_user_id and not folded;
  insert into public.hand_actions(hand_id,user_id,action,amount) values(p_hand_id,b.actor_user_id,'fold',0);
  select count(*) into live_count from public.hand_player_state where hand_id=p_hand_id and not folded;
  if live_count=1 then
    select user_id into winner from public.hand_player_state where hand_id=p_hand_id and not folded limit 1;
    update public.hands set status='showdown',actor_user_id=null,deadline_at=null where id=p_hand_id;
    update public.hand_betting_state set actor_user_id=null,updated_at=now() where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'hand_complete',true,'winner_by_fold',winner);
  end if;
  select user_id into next_actor from public.hand_player_state where hand_id=p_hand_id and not folded and not all_in and not acted order by ((seat_no-b.dealer_seat+9)%9) limit 1;
  select count(*) into pending_count from public.hand_player_state where hand_id=p_hand_id and not folded and not all_in and (not acted or street_committed<b.current_bet);
  if pending_count=0 then
    update public.hands set actor_user_id=null,deadline_at=null where id=p_hand_id;
    update public.hand_betting_state set actor_user_id=null,updated_at=now() where hand_id=p_hand_id;
    return jsonb_build_object('ok',true,'street_complete',true);
  end if;
  if next_actor is null then select user_id into next_actor from public.hand_player_state where hand_id=p_hand_id and not folded and not all_in order by seat_no limit 1; end if;
  update public.hands set actor_user_id=next_actor,deadline_at=now()+interval '20 seconds' where id=p_hand_id;
  update public.hand_betting_state set actor_user_id=next_actor,updated_at=now() where hand_id=p_hand_id;
  return jsonb_build_object('ok',true,'next_actor',next_actor);
end $$;
revoke all on function public.timeout_fold_hand_turn(uuid) from public,anon,authenticated;
grant execute on function public.timeout_fold_hand_turn(uuid) to service_role;
