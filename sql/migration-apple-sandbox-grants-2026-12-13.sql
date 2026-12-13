-- =====================================================================
-- migration-apple-sandbox-grants-2026-12-13.sql — POWALIFTA. Which coach plans came from a free Apple test purchase.
-- STATUS-check.sql row 111. Decision D8 (owner, 13 Dec 2026): "yes, for the review account only".
--
-- A TestFlight / App Review / Xcode purchase is a Sandbox transaction: Apple charges nothing. apple-iap switches a
-- coach plan on for one only when the account is listed in the APPLE_SANDBOX_UIDS secret (unset = nobody, since
-- 13 Dec: _shared/billing.ts sandboxAllowed). Each such grant is now written here by apple-iap (service role), keyed by
-- Apple's original transaction id. A coach's plan is "Sandbox" while profiles.apple_original_transaction_id is one of
-- these ids (renewals keep the same id; a real App Store purchase later has a different one, so the mark goes by itself).
--
-- Who reads it: admins only (admin.html → Coaches shows "Sandbox" next to the plan). Nothing granted to anon; signed-in
-- users read only through the admin policy; only the service role writes. No personal data beyond the user id.
-- What changes for real users: none. Before this runs, apple-iap logs a warning and the plan still switches on.
-- Idempotent: safe to run twice.
-- ADDS A TABLE: run migration-mfa-aal2-2026-10-28.sql again afterwards (STATUS row 60 reads false until then).
-- =====================================================================
begin;

create table if not exists public.apple_sandbox_grants (
  original_transaction_id text primary key check (char_length(original_transaction_id) between 1 and 64),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  product_id  text not null check (char_length(product_id) <= 120),
  environment text not null default 'Sandbox' check (char_length(environment) <= 20),
  granted_at  timestamptz not null default now()
);
create index if not exists apple_sandbox_grants_user_idx on public.apple_sandbox_grants (user_id);

alter table public.apple_sandbox_grants enable row level security;
revoke all on table public.apple_sandbox_grants from anon, authenticated;
grant select on table public.apple_sandbox_grants to authenticated;

drop policy if exists apple_sandbox_grants_select on public.apple_sandbox_grants;
create policy apple_sandbox_grants_select on public.apple_sandbox_grants
  for select to authenticated
  using ((select public.is_admin()));

commit;

-- Check (expect true, false, false):
--   select to_regclass('public.apple_sandbox_grants') is not null,
--          has_table_privilege('anon', 'public.apple_sandbox_grants', 'select'),
--          has_table_privilege('authenticated', 'public.apple_sandbox_grants', 'insert');
-- Which plans are Sandbox right now:
--   select p.id, p.name, p.subscription_tier, g.granted_at from public.profiles p
--     join public.apple_sandbox_grants g on g.original_transaction_id = p.apple_original_transaction_id;
