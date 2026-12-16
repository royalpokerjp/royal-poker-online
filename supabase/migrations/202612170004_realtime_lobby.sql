-- ROYAL POKER realtime lobby foundation.
-- Enable realtime row events for public table state (private cards are deliberately excluded).
do $$
begin
  alter publication supabase_realtime add table public.tables;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.table_seats;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.hands;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.hand_actions;
exception when duplicate_object then null;
end $$;

-- Invited players may see display names of people seated at the same private table.
drop policy if exists "profiles read self or admin" on public.profiles;
create policy "profiles read invited table members" on public.profiles
for select using (
  id = auth.uid()
  or public.is_admin()
  or (
    public.has_app_access()
    and exists (
      select 1
      from public.table_seats mine
      join public.table_seats theirs on theirs.table_id = mine.table_id
      where mine.user_id = auth.uid()
        and theirs.user_id = profiles.id
    )
  )
);

insert into public.tables(name, max_players, status)
select 'ROYAL TABLE 01', 9, 'waiting'
where not exists (select 1 from public.tables);

