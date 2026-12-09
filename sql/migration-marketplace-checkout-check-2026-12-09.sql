-- ============================================================
-- POWALIFTA: a marketplace listing sells only through a checked LIVE checkout at its own price
-- (9 Dec 2026 audit PAY-08; STATUS-check row 100)
--
-- The one published listing pointed at a Lemon Squeezy TEST checkout ("marketplace test 1", $79.99) while the
-- listing said $79.00: a real card can't pay in test mode, and the price shown was not the price charged. A
-- checkout link doesn't say whether it is test or live, so the admin records it when wiring the listing:
--   ls_test_mode   true = the link is a Lemon Squeezy test-mode checkout, false = checked live, null = not checked
--   ls_price_cents what that checkout charges, in USD cents (before tax), as Lemon Squeezy shows it
-- On powalifta.com marketplace.html shows Buy program only when ls_test_mode is false and ls_price_cents equals
-- price_cents (app.js marketCheckoutState). Until this file runs, and for a listing nobody has checked, it shows
-- "Not on sale right now" instead.
-- Like the other ls_* fields only an admin (or the service role) may set them: a coach can't mark their own
-- listing as checked.
-- Idempotent: safe to run twice. Run it in the Supabase SQL Editor; nothing else depends on it.
-- ============================================================

alter table public.marketplace_programs add column if not exists ls_test_mode boolean;
alter table public.marketplace_programs add column if not exists ls_price_cents integer;

-- migration-security-2026-10-20.sql took the table-wide SELECT away from anon and authenticated and gave it back
-- column by column (every column but program_payload, as the table stood then). A column added later is unreadable
-- until it is granted: without this line the shop's read and the admin list fail with "permission denied".
grant select (ls_test_mode, ls_price_cents) on public.marketplace_programs to anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_ls_price_cents_check') then
    alter table public.marketplace_programs
      add constraint marketplace_programs_ls_price_cents_check check (ls_price_cents is null or ls_price_cents > 0);
  end if;
end $$;

comment on column public.marketplace_programs.ls_test_mode is
  'true = ls_checkout_url is a Lemon Squeezy test-mode checkout; false = checked live; null = not checked. Admin only.';
comment on column public.marketplace_programs.ls_price_cents is
  'What ls_checkout_url charges, USD cents before tax. Buy shows only when it equals price_cents. Admin only.';

create or replace function public.mp_guard_checkout_check()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Admin / service role (the webhook, the SQL editor) may set them.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.ls_test_mode is not null or new.ls_price_cents is not null then
      raise exception 'These fields are managed by admin / webhook only.';
    end if;
  elsif new.ls_test_mode is distinct from old.ls_test_mode or new.ls_price_cents is distinct from old.ls_price_cents then
    raise exception 'These fields are managed by admin / webhook only.';
  end if;
  return new;
end;
$$;

revoke all on function public.mp_guard_checkout_check() from public, anon, authenticated;

drop trigger if exists mp_guard_checkout_check_trig on public.marketplace_programs;
create trigger mp_guard_checkout_check_trig
  before insert or update on public.marketplace_programs
  for each row execute function public.mp_guard_checkout_check();
