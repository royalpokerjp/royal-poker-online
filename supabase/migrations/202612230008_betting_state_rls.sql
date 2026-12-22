drop policy if exists hand_betting_state_read on public.hand_betting_state;
create policy hand_betting_state_read on public.hand_betting_state for select to authenticated
using (exists(select 1 from public.hand_private_cards c where c.hand_id=hand_betting_state.hand_id and c.user_id=auth.uid())
  or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));
drop policy if exists hand_player_state_read_own on public.hand_player_state;
create policy hand_player_state_read_own on public.hand_player_state for select to authenticated
using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'));
