-- Launch configuration: 20-second decisions, five default tables, rebuy increments.
alter table public.tables add column if not exists is_open boolean not null default false;
alter table public.game_settings
  alter column action_seconds set default 20,
  alter column extension_seconds set default 20,
  alter column extensions_per_hand set default 5;
update public.game_settings set action_seconds=20, extension_seconds=20 where id=true;
alter table public.rebuy_requests drop constraint if exists rebuy_requests_amount_check;
alter table public.rebuy_requests add constraint rebuy_requests_amount_check
  check (amount between 5000 and 50000 and amount % 5000 = 0);
insert into public.tables(name,max_players,status,is_open)
select 'ROYAL TABLE 0' || n,9,'waiting',false
from generate_series(1,5) n
where not exists (select 1 from public.tables t where t.name='ROYAL TABLE 0' || n);
