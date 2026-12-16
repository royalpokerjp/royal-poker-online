-- Grant authenticated users table-level SELECT permission.
-- Row-level security still restricts profile rows to self or admin.
grant select on table public.profiles to authenticated;
