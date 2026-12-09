-- =====================================================================
-- migration-owner-alerts-2026-12-09.sql — POWALIFTA. What the owner has already been told about (audit 9 Dec,
-- TRUTH-06: nothing told anyone when a club report or a marketplace submission arrived).
--
-- send-weekly-digest runs every hour; its owner-alerts step (supabase/functions/send-weekly-digest/owner-alerts.ts)
-- emails every admin one message with the new club reports and the marketplace programs waiting for review, then
-- writes one row here per thing told, so nothing is told twice. kind 'report' → ref = club_reports.id; kind 'listing'
-- → ref = marketplace_programs.id@updated_at (a resubmission is told again).
-- Only the service role touches it: RLS on, no policy, nothing granted to anon or signed-in users.
--
-- What changes for real users: none. The owner gets an email within an hour of a report or a submission (the first
-- run tells them about the two programs waiting since May). Order: run this, then deploy send-weekly-digest.
-- Before this runs the deployed step does nothing. Idempotent. Tested: test/owner-alerts.test.mjs.
-- =====================================================================
begin;

create table if not exists public.owner_alerts_sent (
  kind     text not null check (kind in ('report', 'listing')),
  ref      text not null check (char_length(ref) <= 200),
  sent_at  timestamptz not null default now(),
  primary key (kind, ref)
);
alter table public.owner_alerts_sent enable row level security;
revoke all on table public.owner_alerts_sent from anon, authenticated;
create index if not exists owner_alerts_sent_at_idx on public.owner_alerts_sent (sent_at);

commit;

-- Check (expect true, false):
--   select to_regclass('public.owner_alerts_sent') is not null, has_table_privilege('authenticated', 'public.owner_alerts_sent', 'select');
