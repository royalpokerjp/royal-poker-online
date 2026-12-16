-- Admin-controlled table availability and auditable player exits.
alter table public.tables
  add column if not exists is_open boolean not null default false;

create table if not exists public.table_exit_logs (
  id bigint generated always as identity primary key,
  table_id uuid not null references public.tables(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  chips_at_exit bigint not null check (chips_at_exit >= 0),
  exited_at timestamptz not null default now()
);

alter table public.table_exit_logs enable row level security;
create policy "players read own exit history or admin"
  on public.table_exit_logs for select
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.leave_table(p_table_id uuid, p_user_id uuid)
returns table(chips_at_exit bigint, exited_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stack bigint;
  v_exited_at timestamptz := now();
begin
  select stack into v_stack
  from public.table_seats
  where table_id = p_table_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Player is not seated at this table';
  end if;

  insert into public.table_exit_logs(table_id, user_id, chips_at_exit, exited_at)
  values (p_table_id, p_user_id, v_stack, v_exited_at);

  delete from public.table_seats
  where table_id = p_table_id and user_id = p_user_id;

  return query select v_stack, v_exited_at;
end;
$$;

revoke all on function public.leave_table(uuid, uuid) from public, anon, authenticated;
grant execute on function public.leave_table(uuid, uuid) to service_role;
