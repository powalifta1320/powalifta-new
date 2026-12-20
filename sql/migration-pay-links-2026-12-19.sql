-- migration-pay-links-2026-12-19.sql — POWALIFTA. "Get paid" (BETA): the coach's own payment link, the lifter's
-- due card and "I've paid". STATUS-check.sql row 114.
--
-- POWALIFTA never touches the money. The coach saves their own link (a Stripe payment link, PayPal.me, Wise,
-- Revolut: any https URL) and/or a short "How to pay me" text, for every lifter or for one. When a lifter's next
-- payment (client_billing.next_due, the coach's ledger) is 3 days away or less, the lifter's Coach screen shows
-- "{Coach} · {package} · {amount} due {date}" with Pay (the coach's link, a new tab) and "I've paid". "I've paid"
-- leaves a claim for the coach; the coach confirms with one tap, which writes the ledger's client_payments row and
-- moves next_due one period on, as Mark paid does.
--
-- What it adds:
--   coach_pay_links         one row per coach for every lifter (athlete_id null) and at most one per coach + lifter.
--                           url: https only (checked here, not just in the app), at most 500 characters, no spaces,
--                           quotes or angle brackets, no user@ part. how_to: at most 500 characters. One of the two.
--                           The coach reads their own rows; writes go through coach_save_pay_link only.
--   client_payment_claims   "I've paid" for one due date: one per coach + lifter + due date. The coach reads and
--                           deletes (Not yet) their own; nobody inserts or updates directly (the lifter goes through
--                           lifter_claim_payment, the coach confirms through coach_confirm_payment_claim).
--   my_payment_due()        the signed-in lifter's own due card, and only its fields: coach name, package, amount,
--                           currency, next due, the pay link and text (the lifter's own over the coach's usual one),
--                           whether they already said they paid. Nothing for another lifter, never the coach's note,
--                           phone or timezone. Empty unless the billing row is active, its coach is the lifter's
--                           current coach, it has an amount, and it is due within 3 days (or overdue).
--   lifter_claim_payment()  the lifter says they paid the payment my_payment_due shows. Idempotent.
--   coach_confirm_payment_claim(claim, method)   the claim's coach only, while the lifter is theirs: the payment is
--                           recorded (paid on the day they said so), next_due moves one period on if it is still the
--                           date claimed, the claim goes. A lifter can never confirm their own.
--   coach_save_pay_link(athlete, url, how_to)    save, change or (both empty) remove a link.
--   powa_next_due(date, cadence, due_day)        clients.js nextDueAfter in SQL.
-- SECURITY DEFINER functions all have search_path = public, pg_temp, check two-factor themselves (row 60's
-- powa_mfa_ok, when it is there) and are executable by authenticated only.
--
-- Apple 3.1.1: the iPhone app never shows the link, the text or Pay: the lifter sees at most "Payment due {date},
-- see your coach". That is the app's job (pay-links.js, _inRealApp); the data is the same.
--
-- Run after migration-clients-2026-10-27.sql (client_billing, client_payments) and migration-security-2026-10-22.sql
-- (is_current_coach_of). IT ADDS TABLES: when row 60 (two-factor) is in, this file gives each its powa_mfa_aal2
-- itself; before row 60, run migration-mfa-aal2-2026-10-28.sql after this file, as usual (always safe to re-run).
-- Until it runs, the feature hides: the coach sees no "How lifters pay you", the lifter no card.
-- Idempotent; one transaction. Tested in PGlite: test/pay-links-sql.test.mjs.
-- Undo (by hand): drop function public.my_payment_due(); drop function public.lifter_claim_payment();
--   drop function public.coach_confirm_payment_claim(uuid, text); drop function public.coach_save_pay_link(uuid, text, text);
--   drop function public.powa_next_due(date, text, smallint); drop function public.powa_pay_check();
--   drop table public.client_payment_claims; drop table public.coach_pay_links;
begin;

do $$
begin
  if to_regclass('public.client_billing') is null or to_regclass('public.client_payments') is null then
    raise exception 'Run migration-clients-2026-10-27.sql first: it creates client_billing and client_payments.';
  end if;
  if to_regprocedure('public.is_current_coach_of(uuid)') is null then
    raise exception 'Run migration-security-2026-10-22.sql first: it creates public.is_current_coach_of(uuid).';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
create table if not exists public.coach_pay_links (
  id          uuid primary key default gen_random_uuid(),
  coach_id    uuid not null references public.profiles(id) on delete cascade,
  athlete_id  uuid references public.profiles(id) on delete cascade,   -- null: every lifter
  url         text,
  how_to      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- The rules, by name, so a re-run puts the current ones in place.
alter table public.coach_pay_links drop constraint if exists coach_pay_links_url_https;
alter table public.coach_pay_links add constraint coach_pay_links_url_https check (
  url is null or (char_length(url) between 12 and 500
    and url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:]<>"''`\\]*)?$'));
alter table public.coach_pay_links drop constraint if exists coach_pay_links_how_to_len;
alter table public.coach_pay_links add constraint coach_pay_links_how_to_len check (how_to is null or char_length(how_to) between 1 and 500);
alter table public.coach_pay_links drop constraint if exists coach_pay_links_something;
alter table public.coach_pay_links add constraint coach_pay_links_something check (url is not null or how_to is not null);
create unique index if not exists coach_pay_links_usual on public.coach_pay_links (coach_id) where athlete_id is null;
create unique index if not exists coach_pay_links_lifter on public.coach_pay_links (coach_id, athlete_id) where athlete_id is not null;
create index if not exists coach_pay_links_coach_idx on public.coach_pay_links (coach_id);
create index if not exists coach_pay_links_athlete_idx on public.coach_pay_links (athlete_id);

create table if not exists public.client_payment_claims (
  id            uuid primary key default gen_random_uuid(),
  coach_id      uuid not null references public.profiles(id) on delete cascade,
  athlete_id    uuid not null references public.profiles(id) on delete cascade,
  due_on        date not null,
  amount_cents  integer not null check (amount_cents between 1 and 100000000),
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  claimed_at    timestamptz not null default now(),
  unique (coach_id, athlete_id, due_on)
);
create index if not exists client_payment_claims_athlete_idx on public.client_payment_claims (athlete_id);

alter table public.coach_pay_links enable row level security;
alter table public.client_payment_claims enable row level security;

-- The coach reads their own links; the lifter has no policy (my_payment_due gives them only theirs).
drop policy if exists coach_pay_links_select on public.coach_pay_links;
create policy coach_pay_links_select on public.coach_pay_links
  for select to authenticated using (coach_id = (select auth.uid()));

-- The coach reads and clears ("Not yet") the claims of their current lifters; the lifter has no policy.
drop policy if exists client_payment_claims_select on public.client_payment_claims;
create policy client_payment_claims_select on public.client_payment_claims
  for select to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
drop policy if exists client_payment_claims_delete on public.client_payment_claims;
create policy client_payment_claims_delete on public.client_payment_claims
  for delete to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));

revoke all on public.coach_pay_links from anon, authenticated;
revoke all on public.client_payment_claims from anon, authenticated;
grant select on public.coach_pay_links to authenticated;
grant select, delete on public.client_payment_claims to authenticated;

-- ---------------------------------------------------------------------
-- 2. Functions
-- ---------------------------------------------------------------------
-- clients.js nextDueAfter: weekly +7, fortnightly +14, 4-weekly +28; monthly / quarterly / yearly +1 / 3 / 12 months on
-- due_day (else the date's own day), clamped to the month's last day; one-off (or anything else) → null.
create or replace function public.powa_next_due(p_due date, p_cadence text, p_day smallint)
returns date language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_months int;
  v_first date;
  v_day int;
  v_last int;
begin
  if p_due is null then return null; end if;
  if p_cadence = 'weekly' then return p_due + 7; end if;
  if p_cadence = 'fortnightly' then return p_due + 14; end if;
  if p_cadence = '4-weekly' then return p_due + 28; end if;
  v_months := case p_cadence when 'monthly' then 1 when 'quarterly' then 3 when 'yearly' then 12 else null end;
  if v_months is null then return null; end if;
  v_first := (date_trunc('month', p_due) + make_interval(months => v_months))::date;
  v_last := extract(day from (v_first + interval '1 month' - interval '1 day'))::int;
  v_day := case when p_day between 1 and 31 then p_day else extract(day from p_due)::int end;
  return v_first + (least(v_day, v_last) - 1);
end $$;
revoke all on function public.powa_next_due(date, text, smallint) from public, anon;
grant execute on function public.powa_next_due(date, text, smallint) to authenticated;

-- Signed in, and past two-factor when row 60 is in. Returns the caller.
create or replace function public.powa_pay_check()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_ok  boolean;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then
      raise exception 'aal2_required' using errcode = '42501';
    end if;
  end if;
  return v_uid;
end $$;
revoke all on function public.powa_pay_check() from public, anon, authenticated;

-- The lifter's own due card: only these fields, only their row, only while it is due within 3 days.
create or replace function public.my_payment_due()
returns table (coach_name text, package text, amount_cents integer, currency text, next_due date,
               pay_url text, how_to text, claimed_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_uid uuid := public.powa_pay_check();
begin
  return query
  select coalesce(nullif(btrim(c.name), ''), 'Your coach')::text, b.package, b.amount_cents, b.currency, b.next_due,
         l.url, l.how_to, cl.claimed_at
    from public.client_billing b
    join public.profiles me on me.id = b.athlete_id and me.coach_id = b.coach_id
    join public.profiles c on c.id = b.coach_id
    left join lateral (
      select x.url, x.how_to from public.coach_pay_links x
       where x.coach_id = b.coach_id and (x.athlete_id = b.athlete_id or x.athlete_id is null)
       order by (x.athlete_id is null) limit 1) l on true
    left join public.client_payment_claims cl on cl.coach_id = b.coach_id and cl.athlete_id = b.athlete_id and cl.due_on = b.next_due
   where b.athlete_id = v_uid and b.status = 'active' and b.amount_cents > 0
     and b.next_due is not null and b.next_due <= current_date + 3
   limit 1;
end $$;
revoke all on function public.my_payment_due() from public, anon;
grant execute on function public.my_payment_due() to authenticated;

-- "I've paid": a claim on the payment my_payment_due shows. A second tap changes nothing. → when it was claimed.
create or replace function public.lifter_claim_payment()
returns timestamptz language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.powa_pay_check();
  b public.client_billing%rowtype;
  v_at timestamptz;
begin
  select x.* into b from public.client_billing x
    join public.profiles me on me.id = x.athlete_id and me.coach_id = x.coach_id
   where x.athlete_id = v_uid and x.status = 'active' and x.amount_cents > 0
     and x.next_due is not null and x.next_due <= current_date + 3
   limit 1;
  if not found then
    raise exception 'no payment due' using errcode = 'P0002';
  end if;
  insert into public.client_payment_claims (coach_id, athlete_id, due_on, amount_cents, currency)
  values (b.coach_id, b.athlete_id, b.next_due, b.amount_cents, b.currency)
  on conflict (coach_id, athlete_id, due_on) do nothing;
  select claimed_at into v_at from public.client_payment_claims
   where coach_id = b.coach_id and athlete_id = b.athlete_id and due_on = b.next_due;
  return v_at;
end $$;
revoke all on function public.lifter_claim_payment() from public, anon;
grant execute on function public.lifter_claim_payment() to authenticated;

-- The coach confirms: the ledger's payment, the next due date one period on (only if it is still the date claimed, so
-- a Mark paid in between never moves it twice), the claim gone. Only the claim's coach, while the lifter is theirs.
create or replace function public.coach_confirm_payment_claim(p_claim uuid, p_method text default null)
returns table (payment_id uuid, paid_on date, amount_cents integer, currency text, next_due date, due_day smallint)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_uid uuid := public.powa_pay_check();
  c public.client_payment_claims%rowtype;
  b public.client_billing%rowtype;
  v_pay uuid;
  v_day smallint;
  v_next date;
begin
  select * into c from public.client_payment_claims where id = p_claim for update;
  if not found or c.coach_id <> v_uid or c.athlete_id = v_uid or not public.is_current_coach_of(c.athlete_id) then
    raise exception 'not your claim' using errcode = '42501';
  end if;
  insert into public.client_payments (coach_id, athlete_id, amount_cents, currency, paid_on, method, note)
  values (c.coach_id, c.athlete_id, c.amount_cents, c.currency, (c.claimed_at at time zone 'UTC')::date,
          case when p_method in ('bank', 'card', 'paypal', 'cash', 'other') then p_method else null end,
          'Lifter said they paid')
  returning id into v_pay;
  select * into b from public.client_billing where coach_id = c.coach_id and athlete_id = c.athlete_id for update;
  if found then
    v_day := b.due_day;
    v_next := b.next_due;
    if b.next_due = c.due_on then
      if v_day is null and b.cadence in ('monthly', 'quarterly', 'yearly') then v_day := extract(day from b.next_due)::smallint; end if;
      v_next := public.powa_next_due(b.next_due, b.cadence, v_day);
      update public.client_billing set next_due = v_next, due_day = v_day where id = b.id;
    end if;
  end if;
  delete from public.client_payment_claims where id = c.id;
  return query select v_pay, (c.claimed_at at time zone 'UTC')::date, c.amount_cents, c.currency, v_next, v_day;
end $$;
revoke all on function public.coach_confirm_payment_claim(uuid, text) from public, anon;
grant execute on function public.coach_confirm_payment_claim(uuid, text) to authenticated;

-- Save (or, with both empty, remove) the coach's usual link (p_athlete null) or one lifter's. → the row id, or null when
-- removed. A link that is not https is refused by the table's check.
create or replace function public.coach_save_pay_link(p_athlete uuid, p_url text, p_how text)
returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.powa_pay_check();
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
  v_how text := nullif(btrim(coalesce(p_how, '')), '');
  v_id uuid;
begin
  if not exists (select 1 from public.profiles where id = v_uid and user_type = 'coach') then
    raise exception 'coaches only' using errcode = '42501';
  end if;
  if p_athlete is not null and (p_athlete = v_uid or not public.is_current_coach_of(p_athlete)) then
    raise exception 'not your lifter' using errcode = '42501';
  end if;
  if v_url is not null and v_url !~ '^https://' then
    raise exception 'pay link must start with https://' using errcode = '23514';
  end if;
  if v_url is null and v_how is null then
    delete from public.coach_pay_links where coach_id = v_uid and athlete_id is not distinct from p_athlete;
    return null;
  end if;
  update public.coach_pay_links set url = v_url, how_to = v_how, updated_at = now()
   where coach_id = v_uid and athlete_id is not distinct from p_athlete
  returning id into v_id;
  if v_id is null then
    insert into public.coach_pay_links (coach_id, athlete_id, url, how_to) values (v_uid, p_athlete, v_url, v_how)
    returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.coach_save_pay_link(uuid, text, text) from public, anon;
grant execute on function public.coach_save_pay_link(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Two-factor on the new tables, when row 60 is in.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    drop policy if exists powa_mfa_aal2 on public.coach_pay_links;
    create policy powa_mfa_aal2 on public.coach_pay_links as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
    drop policy if exists powa_mfa_aal2 on public.client_payment_claims;
    create policy powa_mfa_aal2 on public.client_payment_claims as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
  end if;
end $$;

commit;

-- Verify:
--   select policyname, cmd from pg_policies where tablename in ('coach_pay_links', 'client_payment_claims') order by 1;
--   select has_function_privilege('anon', 'public.my_payment_due()', 'execute');   -- false
