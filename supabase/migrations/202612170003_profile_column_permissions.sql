-- Prevent players from changing role or invitation state through direct table updates.
revoke update on table public.profiles from anon, authenticated;
grant update (display_name) on table public.profiles to authenticated;

-- Keep role and invitation activation server-controlled only.
