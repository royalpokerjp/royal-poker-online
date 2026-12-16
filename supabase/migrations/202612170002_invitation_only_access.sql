-- ROYAL POKER: invitation-only registration foundation.
-- Invite codes are stored as SHA-256 hashes, never in plaintext.
create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists invite_accepted_at timestamptz;
grant select on table public.profiles to authenticated;

create table if not exists public.invitation_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  max_uses integer not null default 1 check (max_uses between 1 and 100),
  uses integer not null default 0 check (uses >= 0 and uses <= max_uses),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.invitation_redemptions (
  id bigint generated always as identity primary key,
  invitation_id uuid not null references public.invitation_codes(id),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  redeemed_at timestamptz not null default now()
);

-- Enforce invitation codes at the Auth database boundary, not only in the app UI.
-- The first/admin account already exists; every subsequent signup must carry a valid code.
create or replace function public.require_invitation_for_signup()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $
declare
  v_code text := upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
  v_invitation_id uuid;
begin
  if v_code = '' then
    raise exception 'An invitation code is required to register.';
  end if;

  update public.invitation_codes
  set uses = uses + 1
  where code_hash = encode(digest(v_code, 'sha256'), 'hex')
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and uses < max_uses
  returning id into v_invitation_id;

  if v_invitation_id is null then
    raise exception 'The invitation code is invalid, expired, revoked, or already used.';
  end if;

  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_code';
  new.raw_app_meta_data := jsonb_set(
    coalesce(new.raw_app_meta_data, '{}'::jsonb),
    '{royal_invitation_id}',
    to_jsonb(v_invitation_id::text),
    true
  );
  return new;
end;
$;

drop trigger if exists royal_require_invitation_before_signup on auth.users;
create trigger royal_require_invitation_before_signup
before insert on auth.users
for each row execute function public.require_invitation_for_signup();

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $function$
declare
  v_invitation_id uuid;
begin
  v_invitation_id := nullif(new.raw_app_meta_data->>'royal_invitation_id', '')::uuid;
  insert into public.profiles(id, display_name, role, invite_accepted_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', 'Player'),
    'player',
    case when v_invitation_id is not null then now() else null end
  )
  on conflict (id) do nothing;

  if v_invitation_id is not null then
    insert into public.invitation_redemptions(invitation_id, user_id)
    values (v_invitation_id, new.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$function$;

alter table public.invitation_codes enable row level security;
alter table public.invitation_redemptions enable row level security;

-- Clients cannot read or write invitation records directly.
revoke all on public.invitation_codes from anon, authenticated;
revoke all on public.invitation_redemptions from anon, authenticated;

create or replace function public.redeem_invitation(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user uuid := auth.uid();
  v_invitation public.invitation_codes%rowtype;
begin
  if v_user is null or p_code is null or length(trim(p_code)) < 8 then
    return false;
  end if;

  if exists (
    select 1 from public.profiles
    where id = v_user and (role = 'admin' or invite_accepted_at is not null)
  ) then
    return true;
  end if;

  select * into v_invitation
  from public.invitation_codes
  where code_hash = encode(digest(upper(trim(p_code)), 'sha256'), 'hex')
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and uses < max_uses
  for update;

  if not found then
    return false;
  end if;

  update public.invitation_codes
  set uses = uses + 1
  where id = v_invitation.id;

  insert into public.invitation_redemptions(invitation_id, user_id)
  values (v_invitation.id, v_user)
  on conflict (user_id) do nothing;

  update public.profiles
  set invite_accepted_at = coalesce(invite_accepted_at, now())
  where id = v_user;

  return true;
end;
$$;

revoke all on function public.redeem_invitation(text) from public;
grant execute on function public.redeem_invitation(text) to authenticated;

create or replace function public.has_app_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and (role = 'admin' or invite_accepted_at is not null)
  );
$$;

revoke all on function public.has_app_access() from public;
grant execute on function public.has_app_access() to authenticated;

-- Require an accepted invitation for all ordinary signed-in app data.
drop policy if exists "settings readable" on public.game_settings;
create policy "settings readable" on public.game_settings for select
using (public.has_app_access());

drop policy if exists "tables visible to signed-in users" on public.tables;
create policy "tables visible to invited users" on public.tables for select
using (public.has_app_access());

drop policy if exists "seats visible to signed-in users" on public.table_seats;
create policy "seats visible to invited users" on public.table_seats for select
using (public.has_app_access());

drop policy if exists "hands visible to signed-in users" on public.hands;
create policy "hands visible to invited users" on public.hands for select
using (public.has_app_access());

drop policy if exists "players read only own hole cards" on public.hand_private_cards;
create policy "invited players read own hole cards" on public.hand_private_cards for select
using (user_id = auth.uid() and public.has_app_access());

drop policy if exists "actions visible to signed-in users" on public.hand_actions;
create policy "actions visible to invited users" on public.hand_actions for select
using (public.has_app_access());

drop policy if exists "own join requests or admin" on public.join_requests;
create policy "own join requests or admin" on public.join_requests for select
using (public.has_app_access() and (user_id = auth.uid() or public.is_admin()));

drop policy if exists "own rebuy requests or admin" on public.rebuy_requests;
create policy "own rebuy requests or admin" on public.rebuy_requests for select
using (public.has_app_access() and (user_id = auth.uid() or public.is_admin()));

drop policy if exists "own terms consents or admin" on public.terms_consents;
create policy "own terms consents or admin" on public.terms_consents for select
using (public.has_app_access() and (user_id = auth.uid() or public.is_admin()));

drop policy if exists "audit logs admin only" on public.admin_audit_logs;
create policy "audit logs admin only" on public.admin_audit_logs for select
using (public.is_admin());
