# Backend setup (Supabase)

This repository now contains the first backend foundation, but is not yet a deployed or production-ready multiplayer service.

## 1. Create a Supabase project
Create a project in Supabase, then apply `supabase/migrations/202612160001_initial_schema.sql` using the SQL Editor or Supabase CLI.

## 2. Configure Edge Function secrets
Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` as function secrets. Never put the service-role key in browser code or GitHub.

Deploy `supabase/functions/manage/index.ts` as function `manage`.

## 3. Promote exactly one admin
After the owner has registered, set that account's profile role to admin using the SQL editor, after verifying its auth user UUID:
```sql
update public.profiles set role = 'admin' where id = '<verified-auth-user-uuid>';
```
Do not expose an admin promotion endpoint to players.

## Current limitations that must be closed before real launch
- The migration creates profiles automatically on auth signup using a database trigger; verify this after applying the migration.
- Replace approval recording with atomic SQL RPCs that allocate seats and credit free-play chips exactly once. The current function only records the decision; it does not yet allocate seats or chips.
- Implement a complete server-authoritative Hold'em state machine, deck/shuffle, hand evaluation, side pots, showdown and equity calculations. Current demo client must never determine cards, winners or chip balances.
- Ensure admin hole-card inspection requires the disclosed consent and writes an audit log on every view.
- Add transaction ledger and rake accounting in free-play chips only; define and test rake cap/rounding.
- Implement leave-table reset, hand history, realtime broadcast, reconnect recovery, timeout handling and idempotency.
- Add rate limits, abuse protection, backups, monitoring and 50-player load tests.
- Complete legal review for operator and player jurisdictions before public operation.

The existing web page is a visual prototype. It does not become a working multiplayer game merely by deploying the static files.
