-- =====================================================================
-- migration-retention-2026-12-14.sql — POWALIFTA. Three things that stop a coach feeling cheated or leaving
-- (the owner approved them on 14 Dec 2026). STATUS-check.sql row 113. Tested: test/retention-sql.test.mjs (PGlite).
--
-- Needs: migration-payments-2026-10-22.sql (powa_effective_tier, admin_set_plan), migration-referrals-2026-12-13.sql
-- (row 108: powa_referral_apply and the admin referral functions), migration-coach-decisions-2026-12-13.sql (row 110:
-- leaver_keeps_program, powa_coach_decisions_mfa, the release trigger), migration-security-fixes-2026-10-28.sql
-- (row 59: is_current_coach_of, guard_invite_seats). Optional, used when present: invites, programs, program_blocks,
-- coach_notes, session_notes, meets, client_billing, client_payments, referral_reward_claims.emails_sent (row 106),
-- pg_cron.
--
-- ONE NEW TABLE (coach_archives): run migration-mfa-aal2-2026-10-28.sql again after this file (row 60 reads false
-- until then). Idempotent: safe to run twice. One transaction.
--
-- 1. A REFERRAL REWARD FOR A COACH WHO ALREADY PAYS = CASH BACK (the owner's choice, 14 Dec).
--    Before: a paying coach's reward was approved and "kept for later" (outcome banked_paying), applied when they
--    stopped paying. Now, at Approve:
--      - Pays on the web (Lemon Squeezy) and the reward has a length (1 month, 3 months, 1 year): outcome
--        'credit_refund'. The cash value is worked out once, here, and stored with its working:
--          the reward's months x the coach's current monthly price (a yearly payer: the yearly price / 12),
--          capped at the reward's months x the reward plan's monthly price. US dollars, the prices the checkout charges
--          (powa_plan_prices(), the same numbers as TIER_PRICES / TIER_PRICES_YEARLY in the shared library; the PGlite
--          test compares them). "Yearly" = the paid period ends more than 40 days from now (no monthly period does);
--          the working says that is how it was told.
--        The owner refunds that much by hand in Lemon Squeezy's dashboard (no money moves in the app, no API call) and
--        records it: admin_referral_refund_mark(claim, amount in cents, date, Lemon Squeezy reference). Once only (a
--        second Mark changes nothing); undo with admin_referral_refund_undo (entered by mistake). Who and when are kept,
--        and every mark and undo is appended to refund_log.
--      - Pays through Apple: the owner cannot refund an App Store payment, so the old path stays: 'banked_paying',
--        Apply when they stop paying. Also a reward with no end (Lifetime Premium): there is no cash value.
--    The coach reads: Approved: $X is being refunded to your card -> Refunded on <date> (my_referral_rewards).
--    The email hook (send-referral-reward) accepts decision 'refunded' and reads the amount, currency and date from
--    the claim; referral_reward_email_claim (row 106) learns 'refunded'.
--
-- 2. ARCHIVE A LIFTER: the coach keeps a read-only record; the seat is free at once.
--    coach_archive_lifter(p_athlete). THE RULE FOR THE LIFTER: archiving ENDS the coaching link exactly as Remove from
--    roster does (coach_id := null, the same trigger), so no coach ever keeps reading a lifter's new training. The
--    lifter keeps everything they logged; the program the coach wrote follows the coach's standing "when a lifter
--    leaves" choice (leaver_keeps_program), except while the coach is over their plan (item 3): then the lifter always
--    keeps it, because nobody loses a program over billing. The lifter is not told "removed": my_coach_news() gives
--    their app one kind line ("coaching has ended for now; everything you logged is yours").
--    THE RECORD is a frozen snapshot taken in the same transaction, before the link ends (coach_archives.snapshot):
--    the program and past blocks as the coach wrote them, the coach's notes, the session notes, the sets logged up to
--    that moment (the latest 3,000), meet results, and the Clients ledger (package and payments). After the archive
--    the coach reads only this snapshot: every live table's coach policy needs a live link, and the snapshot is never
--    written again (no client can write coach_archives at all). So nothing the lifter logs after the archive date
--    reaches the coach.
--    RESTORE: coach_archive_invite(archive) makes an ordinary invite (it needs a seat: guard_invite_seats) and keeps
--    its code on the record; the lifter sees "<coach> invited you back" (my_coach_news) and joins as with any invite
--    (claim_invite, the athlete limit applies). When that same person links to that coach again, the record is marked
--    restored and the coach reads their live history again (it was never deleted).
--    FORGET ME: deleting the account removes the lifter (auth.users -> profiles cascade). coach_archives.athlete_id is
--    ON DELETE SET NULL, and that update scrubs the record (trg_coach_archives_scrub): the name, the sets, meets,
--    session notes and the coach's notes go (the notes are about the person, often their health); what stays is only
--    what the coach authored as work: the program and blocks as written (prescriptions only: weights, reps, RPE,
--    tempo...; nothing the lifter entered; renamed "Program" / "Block 1..", since names often carry the person's), and the ledger's amounts and dates (the coach's own bookkeeping, no name,
--    no phone, no notes). Shown as "A former lifter". The re-invite code is dropped.
--
-- 3. GRACE WHEN A ROSTER IS OVER ITS PLAN.
--    Ways a coach ends up over: a downgrade or lapse written by a webhook (Lemon Squeezy, Apple) or the admin's plan
--    picker (admin_set_plan), a referral reward revoked; a time-limited plan running out with no write at all (a free
--    reward's end date, a paid period that ended more than 3 days ago: powa_effective_tier). Accepted invites cannot
--    race past the limit (enforce_athlete_limit takes a per-coach lock). Before this file nothing happened to anyone
--    when a coach went over: the trigger only refuses NEW links; existing lifters kept working, silently over.
--    The rule now: nobody already on the roster is locked out or loses a program because of billing.
--      - profiles.roster_over_since: when the server first saw this coach over their plan (server clock). Set and
--        cleared by powa_roster_mark(): a trigger on subscription_tier / subscription_period_end (every tier-change
--        path), every link change, the coach's dashboard (coach_roster_state) and a daily sweep (pg_cron, when there).
--      - 14 days of grace (powa_roster_grace_days()): everything keeps working; adding NEW lifters is refused as
--        before (the athlete limit). The dashboard says it once (roster_seen_at) with the three ways out: upgrade,
--        archive some lifters, or pick who stays (coach_roster_keep).
--      - After the grace, if the coach did not choose: the earliest-joined lifters up to the limit stay (coach_linked_at,
--        set by the server when a link is made; links older than this file count as earliest, then account age); the
--        rest are ARCHIVED (item 2), the program always kept by the lifter; roster_auto_at / roster_auto_count tell the
--        coach once. Nothing is deleted.
--    The plan in force stays powa_effective_tier() (= effectiveTier() in the shared library); the limits are
--    powa_plan_limit(), the same numbers as enforce_athlete_limit and TIER_LIMITS. The new profiles columns are frozen
--    against client writes (trg_powa_retention_guard).
-- =====================================================================
begin;

do $$
begin
  if to_regprocedure('public.powa_effective_tier(text,timestamp with time zone)') is null or to_regprocedure('public.admin_set_plan(uuid,text)') is null then
    raise exception 'Run migration-payments-2026-10-22.sql first. Nothing changed.';
  end if;
  if to_regprocedure('public.powa_referral_apply(uuid)') is null or to_regprocedure('public.powa_referral_admin_check()') is null then
    raise exception 'Run migration-referrals-2026-12-13.sql (STATUS row 108) first. Nothing changed.';
  end if;
  if to_regprocedure('public.powa_coach_decisions_mfa()') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'leaver_keeps_program') then
    raise exception 'Run migration-coach-decisions-2026-12-13.sql (STATUS row 110) first. Nothing changed.';
  end if;
  if to_regprocedure('public.is_current_coach_of(uuid)') is null then
    raise exception 'Run migration-security-fixes-2026-10-28.sql (STATUS row 59) first. Nothing changed.';
  end if;
end $$;

-- ================================================================= 0. plans: limits and prices (one place each, here)
-- The athlete limit per plan in force: enforce_athlete_limit's numbers (null = unlimited).
create or replace function public.powa_plan_limit(p_tier text)
returns int language sql immutable set search_path = public as $$
  select case coalesce(p_tier, 'free') when 'basic' then 10 when 'pro' then 25 when 'premium' then null else 3 end
$$;

-- What each plan costs, in US cents, as the checkout and the App Store charge it (TIER_PRICES / TIER_PRICES_YEARLY).
create or replace function public.powa_plan_prices()
returns table (plan text, monthly_cents int, yearly_cents int, currency text)
language sql immutable set search_path = public as $$
  values ('basic', 2499, 24999, 'USD'), ('pro', 4999, 49999, 'USD'), ('premium', 9999, 99999, 'USD')
$$;

create or replace function public.powa_money(p_cents int)
returns text language sql immutable set search_path = public as $$
  select '$' || to_char(coalesce(p_cents, 0) / 100.0, 'FM999999990.00')
$$;

create or replace function public.powa_plan_label(p text)
returns text language sql immutable set search_path = public as $$
  select case p when 'basic' then 'Basic' when 'pro' then 'Pro' when 'premium' then 'Premium' else 'Free' end
$$;

-- ================================================================= 1. referral reward = cash back for a coach who pays
alter table public.referral_reward_claims add column if not exists credit_cents     int;
alter table public.referral_reward_claims add column if not exists credit_currency  text;
alter table public.referral_reward_claims add column if not exists credit_working   text;
alter table public.referral_reward_claims add column if not exists credit_provider  text;
alter table public.referral_reward_claims add column if not exists refund_state     text;
alter table public.referral_reward_claims add column if not exists refunded_cents   int;
alter table public.referral_reward_claims add column if not exists refunded_on      date;
alter table public.referral_reward_claims add column if not exists refund_ref       text;
alter table public.referral_reward_claims add column if not exists refunded_by      uuid references public.profiles(id) on delete set null;
alter table public.referral_reward_claims add column if not exists refunded_at      timestamptz;
alter table public.referral_reward_claims add column if not exists refund_log       jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.referral_reward_claims drop constraint if exists referral_reward_claims_outcome_check;
  alter table public.referral_reward_claims add constraint referral_reward_claims_outcome_check
    check (outcome is null or outcome in ('badge', 'granted', 'extended', 'banked_paying', 'already_covered', 'credit_refund'));
  if not exists (select 1 from pg_constraint where conname = 'referral_reward_claims_refund_state_check') then
    alter table public.referral_reward_claims add constraint referral_reward_claims_refund_state_check
      check (refund_state is null or refund_state in ('due', 'refunded'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'referral_reward_claims_refund_ref_len') then
    alter table public.referral_reward_claims add constraint referral_reward_claims_refund_ref_len
      check ((refund_ref is null or char_length(refund_ref) <= 200) and (refunded_cents is null or refunded_cents between 1 and 10000000));
  end if;
end $$;

-- The cash value of p_months of p_plan for this coach, worked out and said. → { cents, currency, yearly, working }.
create or replace function public.powa_referral_credit(p_user uuid, p_plan text, p_months int)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  p public.profiles;
  v_cur text;
  v_yearly boolean;
  c_m int; c_y int; r_m int;
  v_month int; v_raw int; v_cap int; v_val int;
  v_mtxt text;
begin
  select * into p from public.profiles where id = p_user;
  v_cur := public.powa_effective_tier(p.subscription_tier, p.subscription_period_end);
  select monthly_cents, yearly_cents into c_m, c_y from public.powa_plan_prices() where plan = v_cur;
  select monthly_cents into r_m from public.powa_plan_prices() where plan = p_plan;
  if c_m is null or r_m is null or p_months is null or p_months < 1 then return null; end if;
  v_yearly := p.subscription_period_end is not null and p.subscription_period_end > now() + interval '40 days';
  v_month := case when v_yearly then round(c_y / 12.0)::int else c_m end;
  v_raw := p_months * v_month;
  v_cap := p_months * r_m;
  v_val := least(v_raw, v_cap);
  v_mtxt := p_months || case when p_months = 1 then ' month' else ' months' end;
  return jsonb_build_object('cents', v_val, 'currency', 'USD', 'yearly', v_yearly,
    'working',
      v_mtxt || ' x ' || public.powa_money(v_month) || ' a month (' || public.powa_plan_label(v_cur) || ', ' ||
      case when v_yearly then 'billed yearly: ' || public.powa_money(c_y) || ' / 12; told from their paid period, which runs to '
                              || to_char(p.subscription_period_end, 'FMDD Mon YYYY') || ', more than 40 days away'
           else 'billed monthly' end
      || ') = ' || public.powa_money(v_raw) || '. Cap: ' || v_mtxt || ' of ' || public.powa_plan_label(p_plan) || ' at '
      || public.powa_money(r_m) || ' a month = ' || public.powa_money(v_cap) || '. Cash value: the smaller, '
      || public.powa_money(v_val) || ' USD.');
end $$;
revoke all on function public.powa_referral_credit(uuid, text, int) from public, anon, authenticated;

-- Row 108's apply, with the cash-back branch. Everything else is as it was.
create or replace function public.powa_referral_apply(p_claim uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.referral_reward_claims;
  p public.profiles;
  v_plan text; v_months int;
  v_eff text; v_paying boolean;
  v_from timestamptz; v_until timestamptz;
  v_outcome text;
  v_credit jsonb;
begin
  select * into c from public.referral_reward_claims where id = p_claim for update;
  select t.plan, t.months into v_plan, v_months from public.powa_referral_tiers() t where t.tier_at = c.tier_at;
  if v_plan is null then
    update public.referral_reward_claims set outcome = 'badge', reward_plan = null, reward_months = null where id = p_claim;
    return 'badge';
  end if;
  select * into p from public.profiles where id = c.user_id for update;
  v_eff := public.powa_effective_tier(p.subscription_tier, p.subscription_period_end);
  v_paying := p.billing_provider in ('apple', 'ls') and v_eff <> 'free';
  if v_paying then
    -- 14 Dec: a web payer with a reward that has a length gets its cash value back; Apple (no refunds from here) and a
    -- reward with no end stay kept for when they stop paying.
    if p.billing_provider = 'ls' and v_months is not null then
      v_credit := public.powa_referral_credit(c.user_id, v_plan, v_months);
    end if;
    if v_credit is not null and coalesce((v_credit ->> 'cents')::int, 0) > 0 then
      v_outcome := 'credit_refund';
      update public.referral_reward_claims
         set credit_cents = (v_credit ->> 'cents')::int, credit_currency = v_credit ->> 'currency',
             credit_working = v_credit ->> 'working', credit_provider = p.billing_provider, refund_state = 'due'
       where id = p_claim;
    else
      v_outcome := 'banked_paying';
      update public.referral_reward_claims set credit_provider = p.billing_provider where id = p_claim;
    end if;
  elsif public.powa_tier_rank(v_eff) > public.powa_tier_rank(v_plan)
        or (v_eff = v_plan and p.billing_provider is null and p.subscription_period_end is null) then
    v_outcome := 'already_covered';
  else
    if v_eff = v_plan and p.billing_provider is null and p.subscription_period_end is not null and p.subscription_period_end > now() then
      v_outcome := 'extended'; v_from := p.subscription_period_end;
    else
      v_outcome := 'granted'; v_from := now();
    end if;
    v_until := case when v_months is null then null else v_from + make_interval(months => v_months) end;
    update public.referral_reward_claims
       set prior_plan = jsonb_build_object('tier', p.subscription_tier, 'status', p.subscription_status,
                                           'provider', p.billing_provider, 'period_end', p.subscription_period_end)
     where id = p_claim;
    perform public.admin_set_plan(c.user_id, v_plan);
    update public.profiles set subscription_period_end = v_until where id = c.user_id;
  end if;
  update public.referral_reward_claims
     set outcome = v_outcome, reward_plan = v_plan, reward_months = v_months,
         applied = v_outcome in ('granted', 'extended'),
         applied_at = case when v_outcome in ('granted', 'extended') then now() else applied_at end,
         granted_until = case when v_outcome in ('granted', 'extended') then v_until else granted_until end
   where id = p_claim;
  return v_outcome;
end $$;
revoke all on function public.powa_referral_apply(uuid) from public, anon, authenticated;

-- The admin's list, with the cash-back columns (a new return shape: dropped and made again).
drop function if exists public.admin_referral_rewards();
create function public.admin_referral_rewards()
returns table (
  claim_id uuid, referrer_id uuid, referrer_name text, tier_at int, label text, plan text, months int,
  status text, outcome text, applied boolean, granted_until timestamptz, decided_at timestamptz, decided_by_name text, note text,
  revoked_at timestamptz, revoke_note text, plan_restored boolean, created_at timestamptz,
  referred_count int, approved_count int, plan_in_force text, billing_provider text,
  credit_cents int, credit_currency text, credit_working text, credit_provider text,
  refund_state text, refunded_cents int, refunded_on date, refund_ref text, refunded_at timestamptz, refunded_by_name text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.powa_referral_admin_check();
  return query
  select c.id, c.user_id, p.name, c.tier_at, t.label, coalesce(c.reward_plan, t.plan), coalesce(c.reward_months, t.months),
         c.status, c.outcome, c.applied, c.granted_until, c.decided_at, d.name, c.note,
         c.revoked_at, c.revoke_note, c.plan_restored, c.created_at,
         (select count(*)::int from public.referrals f where f.referrer_id = c.user_id),
         (select count(*)::int from public.referrals f where f.referrer_id = c.user_id and f.review_status = 'approved'),
         public.powa_effective_tier(p.subscription_tier, p.subscription_period_end), p.billing_provider,
         c.credit_cents, c.credit_currency, c.credit_working, c.credit_provider,
         c.refund_state, c.refunded_cents, c.refunded_on, c.refund_ref, c.refunded_at, rb.name
    from public.referral_reward_claims c
    join public.profiles p on p.id = c.user_id
    left join public.powa_referral_tiers() t on t.tier_at = c.tier_at
    left join public.profiles d on d.id = c.decided_by
    left join public.profiles rb on rb.id = c.refunded_by
   order by (c.status = 'requested') desc, (c.status = 'approved' and c.refund_state = 'due') desc, c.created_at desc;
end $$;
revoke all on function public.admin_referral_rewards() from public, anon;
grant execute on function public.admin_referral_rewards() to authenticated;

-- Mark refunded: the owner refunded by hand in Lemon Squeezy and records it here. Once only.
create or replace function public.admin_referral_refund_mark(p_claim uuid, p_amount_cents int, p_refunded_on date, p_ref text, p_note text default null)
returns table (claim_id uuid, refund_state text, refunded_cents int, refunded_on date, changed boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.referral_reward_claims; v_ref text := nullif(left(btrim(coalesce(p_ref, '')), 200), '');
begin
  perform public.powa_referral_admin_check();
  select * into c from public.referral_reward_claims r where r.id = p_claim for update;
  if c.id is null then raise exception 'no such reward' using errcode = 'P0002'; end if;
  if c.status not in ('approved', 'fulfilled') or c.outcome is distinct from 'credit_refund' then
    raise exception 'only an approved cash-back reward can be marked refunded' using errcode = '55000';
  end if;
  if c.refund_state = 'refunded' then
    return query select c.id, c.refund_state, c.refunded_cents, c.refunded_on, false; return;
  end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > coalesce(c.credit_cents, 0) then
    raise exception 'the amount must be between 1 cent and the cash value (%)', public.powa_money(c.credit_cents) using errcode = '22023';
  end if;
  if p_refunded_on is null or p_refunded_on > current_date + 1 or p_refunded_on < coalesce(c.decided_at::date, current_date) - 1 then
    raise exception 'the refund date must be between the approval and today' using errcode = '22023';
  end if;
  if v_ref is null then raise exception 'add the Lemon Squeezy order or refund reference' using errcode = '22023'; end if;
  update public.referral_reward_claims r
     set refund_state = 'refunded', refunded_cents = p_amount_cents, refunded_on = p_refunded_on, refund_ref = v_ref,
         refunded_by = auth.uid(), refunded_at = now(), referrer_seen_at = null,
         refund_log = coalesce(r.refund_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('act', 'refunded', 'cents', p_amount_cents,
           'on', p_refunded_on, 'ref', v_ref, 'by', auth.uid(), 'at', now(), 'note', nullif(left(btrim(coalesce(p_note, '')), 500), '')))
   where r.id = p_claim;
  return query select p_claim, 'refunded'::text, p_amount_cents, p_refunded_on, true;
end $$;
revoke all on function public.admin_referral_refund_mark(uuid, int, date, text, text) from public, anon;
grant execute on function public.admin_referral_refund_mark(uuid, int, date, text, text) to authenticated;

-- Undo a Mark refunded entered by mistake: back to due; the log keeps both.
create or replace function public.admin_referral_refund_undo(p_claim uuid, p_note text default null)
returns table (claim_id uuid, refund_state text, changed boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.referral_reward_claims;
begin
  perform public.powa_referral_admin_check();
  select * into c from public.referral_reward_claims r where r.id = p_claim for update;
  if c.id is null then raise exception 'no such reward' using errcode = 'P0002'; end if;
  if c.refund_state is distinct from 'refunded' then
    return query select c.id, c.refund_state, false; return;
  end if;
  update public.referral_reward_claims r
     set refund_state = 'due', refunded_cents = null, refunded_on = null, refund_ref = null, refunded_by = null, refunded_at = null,
         referrer_seen_at = null,
         refund_log = coalesce(r.refund_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('act', 'undone', 'by', auth.uid(), 'at', now(),
           'was', jsonb_build_object('cents', c.refunded_cents, 'on', c.refunded_on, 'ref', c.refund_ref),
           'note', nullif(left(btrim(coalesce(p_note, '')), 500), '')))
   where r.id = p_claim;
  -- A "refunded" email may go again once it is marked again.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'referral_reward_claims' and column_name = 'emails_sent') then
    execute 'update public.referral_reward_claims set emails_sent = array_remove(emails_sent, ''refunded'') where id = $1' using p_claim;
  end if;
  return query select p_claim, 'due'::text, true;
end $$;
revoke all on function public.admin_referral_refund_undo(uuid, text) from public, anon;
grant execute on function public.admin_referral_refund_undo(uuid, text) to authenticated;

-- Row 108's revoke, refusing a cash-back reward already refunded (undo the mark first), and closing the refund due.
create or replace function public.admin_referral_reward_revoke(p_claim uuid, p_note text default null)
returns table (claim_id uuid, status text, plan_restored boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.referral_reward_claims;
  p public.profiles;
  v_restored boolean := false;
begin
  perform public.powa_referral_admin_check();
  select * into c from public.referral_reward_claims r where r.id = p_claim for update;
  if c.id is null then raise exception 'no such reward' using errcode = 'P0002'; end if;
  if c.status = 'revoked' then return query select c.id, c.status, c.plan_restored; return; end if;
  if c.status <> 'approved' then raise exception 'only an approved reward can be revoked' using errcode = '55000'; end if;
  if c.refund_state = 'refunded' then
    raise exception 'this reward was refunded: undo Mark refunded first if that was a mistake' using errcode = '55000';
  end if;
  if c.applied and c.prior_plan is not null then
    select * into p from public.profiles where id = c.user_id for update;
    if p.subscription_tier = c.reward_plan and p.billing_provider is null
       and p.subscription_period_end is not distinct from c.granted_until then
      perform public.admin_set_plan(c.user_id, coalesce(c.prior_plan ->> 'tier', 'free'));
      update public.profiles
         set subscription_status = c.prior_plan ->> 'status',
             billing_provider = c.prior_plan ->> 'provider',
             subscription_period_end = (c.prior_plan ->> 'period_end')::timestamptz
       where id = c.user_id;
      v_restored := true;
    end if;
  end if;
  update public.referral_reward_claims r
     set status = 'revoked', revoked_by = auth.uid(), revoked_at = now(),
         revoke_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
         plan_restored = case when c.applied then v_restored else null end,
         refund_state = case when c.refund_state = 'due' then null else c.refund_state end,
         referrer_seen_at = null
   where r.id = p_claim;
  return query select c.id, 'revoked'::text, case when c.applied then v_restored else null end;
end $$;
revoke all on function public.admin_referral_reward_revoke(uuid, text) from public, anon;
grant execute on function public.admin_referral_reward_revoke(uuid, text) to authenticated;

-- What the referrer reads, with the cash back (a new return shape: dropped and made again).
drop function if exists public.my_referral_rewards();
create function public.my_referral_rewards()
returns table (tier_at int, status text, outcome text, granted_until timestamptz, decided_at timestamptz, seen boolean, approved_count int,
               credit_cents int, credit_currency text, refund_state text, refunded_cents int, refunded_on date)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  if auth.uid() is null then return; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then return; end if;
  end if;
  return query
  select c.tier_at, case when c.status = 'fulfilled' then 'approved' else c.status end, c.outcome, c.granted_until, c.decided_at,
         (c.status = 'requested' or c.referrer_seen_at is not null),
         (select count(*)::int from public.referrals f where f.referrer_id = auth.uid() and f.review_status = 'approved'),
         c.credit_cents, c.credit_currency, c.refund_state, c.refunded_cents, c.refunded_on
    from public.referral_reward_claims c
   where c.user_id = auth.uid()
   order by c.tier_at;
end $$;
revoke all on function public.my_referral_rewards() from public, anon;
grant execute on function public.my_referral_rewards() to authenticated;

-- Row 106's once-per-decision email claim learns 'refunded' (where that column exists).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'referral_reward_claims' and column_name = 'emails_sent') then
    execute $f$
      create or replace function public.referral_reward_email_claim(p_claim uuid, p_decision text, p_undo boolean default false)
      returns boolean language plpgsql volatile security definer set search_path = public, pg_temp as $b$
      declare v_id uuid;
      begin
        if p_decision not in ('approved', 'declined', 'revoked', 'refunded') then return false; end if;
        if p_undo then
          update public.referral_reward_claims set emails_sent = array_remove(emails_sent, p_decision) where id = p_claim;
          return true;
        end if;
        update public.referral_reward_claims set emails_sent = array_append(emails_sent, p_decision)
         where id = p_claim and not (p_decision = any(emails_sent)) returning id into v_id;
        return v_id is not null;
      end; $b$
    $f$;
    execute 'revoke all on function public.referral_reward_email_claim(uuid, text, boolean) from public, anon, authenticated';
    execute 'grant execute on function public.referral_reward_email_claim(uuid, text, boolean) to service_role';
  end if;
end $$;

-- Row 108's owner-alert list, plus a refund waiting to be done by hand (kind 'refund', ref = the claim).
create or replace function public.powa_referral_waiting()
returns table (kind text, ref text, referrer_name text, detail text, since timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'reward'::text, c.id::text, p.name, coalesce(t.label, 'Step ' || c.tier_at), c.created_at
    from public.referral_reward_claims c join public.profiles p on p.id = c.user_id
    left join public.powa_referral_tiers() t on t.tier_at = c.tier_at
   where c.status = 'requested'
  union all
  select 'referral'::text, f.referral_id::text, f.referrer_name, 'looks qualified: ' || coalesce(split_part(btrim(f.referred_name), ' ', 1), 'someone'), f.joined_at
    from public.powa_referral_facts() f
   where f.review_status = 'pending' and f.qualified
  union all
  select 'refund'::text, c.id::text, p.name, 'refund ' || public.powa_money(c.credit_cents) || ' by hand in Lemon Squeezy, then Mark refunded', c.decided_at
    from public.referral_reward_claims c join public.profiles p on p.id = c.user_id
   where c.status = 'approved' and c.refund_state = 'due'
$$;
revoke all on function public.powa_referral_waiting() from public, anon, authenticated;
grant execute on function public.powa_referral_waiting() to service_role;

-- ================================================================= 2 + 3. profiles columns (frozen against clients)
alter table public.profiles add column if not exists coach_linked_at   timestamptz;  -- when the current coach link was made (server)
alter table public.profiles add column if not exists roster_over_since timestamptz;  -- grace start: first seen over the plan (server)
alter table public.profiles add column if not exists roster_seen_at    timestamptz;  -- the coach was told (the grace sheet, the auto-pick line)
alter table public.profiles add column if not exists roster_auto_at    timestamptz;  -- the server kept the earliest-joined after the grace
alter table public.profiles add column if not exists roster_auto_count int;          -- how many it archived then

create or replace function public.powa_retention_guard()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- A link made or ended: the server's clock says when (a link is only ever made by claim_invite / accept_coach_request).
  if tg_op = 'UPDATE' and new.coach_id is distinct from old.coach_id then
    new.coach_linked_at := case when new.coach_id is null then null else now() end;
  end if;
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    new.coach_linked_at := null; new.roster_over_since := null; new.roster_seen_at := null;
    new.roster_auto_at := null; new.roster_auto_count := null;
  else
    if new.coach_id is not distinct from old.coach_id then new.coach_linked_at := old.coach_linked_at; end if;
    new.roster_over_since := old.roster_over_since; new.roster_seen_at := old.roster_seen_at;
    new.roster_auto_at := old.roster_auto_at; new.roster_auto_count := old.roster_auto_count;
  end if;
  return new;
end $$;
revoke all on function public.powa_retention_guard() from public, anon, authenticated;
drop trigger if exists trg_powa_retention_guard on public.profiles;
create trigger trg_powa_retention_guard before insert or update on public.profiles
  for each row execute function public.powa_retention_guard();

-- ================================================================= 2. the archive
create table if not exists public.coach_archives (
  id             uuid primary key default gen_random_uuid(),
  coach_id       uuid not null references public.profiles(id) on delete cascade,
  athlete_id     uuid references public.profiles(id) on delete set null,
  athlete_name   text check (athlete_name is null or char_length(athlete_name) <= 120),
  reason         text not null default 'coach' check (reason in ('coach', 'grace_pick', 'grace_auto')),
  program_kept   boolean,
  archived_at    timestamptz not null default now(),
  cutoff_date    date not null default current_date,
  snapshot       jsonb not null default '{}'::jsonb check (jsonb_typeof(snapshot) = 'object'),
  reinvite_code  text,
  reinvite_at    timestamptz,
  restored_at    timestamptz,
  lifter_seen_at timestamptz,
  scrubbed_at    timestamptz
);
create index if not exists coach_archives_coach_idx on public.coach_archives (coach_id, archived_at desc);
create index if not exists coach_archives_athlete_idx on public.coach_archives (athlete_id);
create unique index if not exists coach_archives_one_open on public.coach_archives (coach_id, athlete_id)
  where restored_at is null and athlete_id is not null;
alter table public.coach_archives enable row level security;
-- The coach reads their own records; nobody else (the lifter reads my_coach_news). No client writes at all.
drop policy if exists coach_archives_select on public.coach_archives;
create policy coach_archives_select on public.coach_archives for select to authenticated
  using (coach_id = (select auth.uid()));
revoke all on public.coach_archives from anon;
revoke insert, update, delete, truncate on public.coach_archives from authenticated;
grant select on public.coach_archives to authenticated;
-- Row 60's RESTRICTIVE two-factor policy arrives when migration-mfa-aal2-2026-10-28.sql runs again (see the header).

-- Is this invite still open (unused, live, this coach's)? Read dynamically: false when the table isn't there. Internal.
create or replace function public.powa_invite_open(p_code text, p_coach uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if p_code is null or to_regclass('public.invites') is null then return false; end if;
  execute 'select exists (select 1 from public.invites i where i.code = $1 and i.coach_id = $2 and not coalesce(i.used, false)'
          || case when to_regprocedure('public.powa_invite_live(timestamp with time zone)') is not null then ' and public.powa_invite_live(i.created_at)' else '' end || ')'
    into v using p_code, p_coach;
  return coalesce(v, false);
end $$;
revoke all on function public.powa_invite_open(text, uuid) from public, anon, authenticated;

-- Prescriptions only: the program as the coach wrote it, nothing the lifter entered (completed, the weight they did,
-- their RPE, their notes). Weeks → days → exercises → sets, each with an allow-list of keys. Pure.
create or replace function public.powa_rx_only(p_weeks jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(
    (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(w.v) x(k, v) where k in ('number', 'name', 'id'))
    || jsonb_build_object('days', coalesce((
      select jsonb_agg(
        (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(d.v) x(k, v) where k in ('name', 'id', 'dayName'))
        || jsonb_build_object('exercises', coalesce((
          select jsonb_agg(
            (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(e.v) x(k, v) where k in ('lift', 'variant', 'exerciseName', 'name', 'note'))
            || jsonb_build_object('sets', coalesce((
              select jsonb_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(s.v) x(k, v)
                                 where k in ('weight', 'reps', 'rpe', 'rpeHi', 'rir', 'pct', 'pctHi', 'weightHi', 'tempo', 'pause', 'pauseAt',
                                             'acc', 'accTxt', 'accKg', 'cx', 'extra', 'attempt')) order by s.i)
                from jsonb_array_elements(case when jsonb_typeof(e.v->'sets') = 'array' then e.v->'sets' else '[]'::jsonb end) with ordinality s(v, i)
               where jsonb_typeof(s.v) = 'object'), '[]'::jsonb)) order by e.i)
            from jsonb_array_elements(case when jsonb_typeof(d.v->'exercises') = 'array' then d.v->'exercises' else '[]'::jsonb end) with ordinality e(v, i)
           where jsonb_typeof(e.v) = 'object'), '[]'::jsonb)) order by d.i)
        from jsonb_array_elements(case when jsonb_typeof(w.v->'days') = 'array' then w.v->'days' else '[]'::jsonb end) with ordinality d(v, i)
       where jsonb_typeof(d.v) = 'object'), '[]'::jsonb)) order by w.i), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_weeks) = 'array' then p_weeks else '[]'::jsonb end) with ordinality w(v, i)
   where jsonb_typeof(w.v) = 'object'
$$;
revoke all on function public.powa_rx_only(jsonb) from public, anon, authenticated;

-- Rows of an optional table as a JSON array ('[]' when the table or a column isn't there). Internal.
create or replace function public.powa_archive_rows(p_sql text, p_coach uuid, p_athlete uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  execute 'select coalesce(jsonb_agg(to_jsonb(x) - ''athlete_id''), ''[]''::jsonb) from (' || p_sql || ') x' into v using p_coach, p_athlete;
  return coalesce(v, '[]'::jsonb);
exception when undefined_table or undefined_column then
  return '[]'::jsonb;
end $$;
revoke all on function public.powa_archive_rows(text, uuid, uuid) from public, anon, authenticated;

-- The frozen record of one lifter for one coach, as it stands now. Internal.
create or replace function public.powa_archive_snapshot(p_coach uuid, p_athlete uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_prog jsonb;
begin
  v_prog := public.powa_archive_rows('select * from public.programs where athlete_id = $2 and coach_id = $1 limit 1', p_coach, p_athlete) -> 0;
  return jsonb_build_object(
    'v', 1,
    'taken_at', now(),
    'cutoff', current_date,
    'program', v_prog,
    'blocks', public.powa_archive_rows('select * from public.program_blocks where athlete_id = $2 and coach_id = $1 order by ended_on desc nulls last limit 24', p_coach, p_athlete),
    'coach_notes', public.powa_archive_rows('select id, body, created_at, updated_at from public.coach_notes where coach_id = $1 and athlete_id = $2 order by created_at desc limit 500', p_coach, p_athlete),
    'session_notes', public.powa_archive_rows('select * from public.session_notes where athlete_id = $2 and date <= current_date order by date desc limit 500', p_coach, p_athlete),
    'sessions', public.powa_archive_rows('select * from public.workout_logs where athlete_id = $2 and date <= current_date order by date desc, id limit 3000', p_coach, p_athlete),
    'meets', public.powa_archive_rows('select * from public.meets where athlete_id = $2 and meet_date <= current_date order by meet_date desc limit 100', p_coach, p_athlete),
    'billing', public.powa_archive_rows('select * from public.client_billing where coach_id = $1 and athlete_id = $2 limit 1', p_coach, p_athlete) -> 0,
    'payments', public.powa_archive_rows('select * from public.client_payments where coach_id = $1 and athlete_id = $2 order by paid_on desc limit 500', p_coach, p_athlete));
end $$;
revoke all on function public.powa_archive_snapshot(uuid, uuid) from public, anon, authenticated;

-- Archive one lifter of one coach: snapshot, then end the link the way Remove from roster does. p_force_keep: the
-- lifter keeps the coach's program whatever the standing choice (over the plan). Internal. → the record's id.
create or replace function public.powa_archive_one(p_coach uuid, p_athlete uuid, p_reason text, p_force_keep boolean)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  a public.profiles;
  v_had boolean := false;
  v_keep boolean;
  v_id uuid;
begin
  select * into a from public.profiles where id = p_athlete for update;
  if a.id is null or a.coach_id is distinct from p_coach then
    raise exception 'not this coach''s lifter' using errcode = '42501';
  end if;
  if to_regclass('public.programs') is not null then
    execute 'select exists (select 1 from public.programs where athlete_id = $1 and coach_id = $2)' into v_had using p_athlete, p_coach;
  end if;
  select coalesce(c.leaver_keeps_program, true) into v_keep from public.profiles c where c.id = p_coach;
  v_keep := coalesce(p_force_keep, false) or coalesce(v_keep, true);
  insert into public.coach_archives (coach_id, athlete_id, athlete_name, reason, program_kept, snapshot)
  values (p_coach, p_athlete, left(coalesce(nullif(btrim(a.name), ''), 'Lifter'), 120), p_reason,
          case when v_had then v_keep end, public.powa_archive_snapshot(p_coach, p_athlete))
  returning id into v_id;
  if v_had and coalesce(p_force_keep, false) then
    -- The keep path of the release trigger, done here so it holds whatever the coach's standing choice is.
    execute 'update public.programs set coach_id = $1, updated_at = now() where athlete_id = $1 and coach_id = $2' using p_athlete, p_coach;
  end if;
  perform set_config('powa.release_keep', '', true);   -- the release trigger uses the standing choice
  update public.profiles set coach_id = null where id = p_athlete and coach_id = p_coach;
  return v_id;
end $$;
revoke all on function public.powa_archive_one(uuid, uuid, text, boolean) from public, anon, authenticated;

-- Is this coach over their plan right now? Internal.
create or replace function public.powa_roster_is_over(p_coach uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.powa_plan_limit(public.powa_effective_tier(c.subscription_tier, c.subscription_period_end))
                  < (select count(*) from public.profiles l where l.coach_id = c.id), false)
    from public.profiles c where c.id = p_coach
$$;
revoke all on function public.powa_roster_is_over(uuid) from public, anon, authenticated;

-- The coach archives a lifter (the app's Archive). → the record, and whether the lifter kept the program.
create or replace function public.coach_archive_lifter(p_athlete uuid)
returns table (archive_id uuid, program_kept boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_coach_decisions_mfa();
  if p_athlete is null or not public.is_current_coach_of(p_athlete) then
    raise exception 'Only this lifter''s coach can archive them' using errcode = '42501';
  end if;
  v_id := public.powa_archive_one(auth.uid(), p_athlete, 'coach', public.powa_roster_is_over(auth.uid()));
  return query select a.id, a.program_kept from public.coach_archives a where a.id = v_id;
end $$;
revoke all on function public.coach_archive_lifter(uuid) from public, anon;
grant execute on function public.coach_archive_lifter(uuid) to authenticated;

-- Invite back from the archive: an ordinary invite (it needs a seat), kept on the record so the lifter is shown it.
-- The same live code again if one is out. → the code.
create or replace function public.coach_archive_invite(p_archive uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.coach_archives;
  v_code text;
  v_try int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_coach_decisions_mfa();
  select * into r from public.coach_archives where id = p_archive for update;
  if r.id is null or r.coach_id is distinct from auth.uid() then raise exception 'not your record' using errcode = '42501'; end if;
  if r.athlete_id is null then raise exception 'This lifter deleted their account' using errcode = '55000'; end if;
  if r.restored_at is not null or exists (select 1 from public.profiles where id = r.athlete_id and coach_id = auth.uid()) then
    raise exception 'They are on your roster again' using errcode = '55000';
  end if;
  if to_regclass('public.invites') is null then raise exception 'invites are not set up' using errcode = '55000'; end if;
  if public.powa_invite_open(r.reinvite_code, auth.uid()) then return r.reinvite_code; end if;
  loop
    v_code := upper(substr(translate(replace(gen_random_uuid()::text, '-', ''), '01', ''), 1, 6));
    exit when char_length(v_code) = 6 and not exists (select 1 from public.invites where code = v_code);
    v_try := v_try + 1;
    if v_try > 20 then raise exception 'could not make a code; try again' using errcode = '55000'; end if;
  end loop;
  -- guard_invite_seats counts the seat under the per-coach lock (INVITE_LIMIT_REACHED when the plan is full).
  insert into public.invites (code, coach_id, used) values (v_code, auth.uid(), false);
  update public.coach_archives set reinvite_code = v_code, reinvite_at = now(), lifter_seen_at = null where id = p_archive;
  return v_code;
end $$;
revoke all on function public.coach_archive_invite(uuid) from public, anon;
grant execute on function public.coach_archive_invite(uuid) to authenticated;

-- What the lifter's app says when a coach archived them: who, when, why in kind words (the app words it), whether
-- they kept the program, and the invite back while it is live and they have no coach.
create or replace function public.my_coach_news()
returns table (archive_id uuid, coach_name text, ended_at timestamptz, reason text, program_kept boolean, invite_code text, seen boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ok boolean; v_has_coach boolean;
begin
  if auth.uid() is null then return; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then return; end if;
  end if;
  select coach_id is not null into v_has_coach from public.profiles where id = auth.uid();
  return query
  select a.id, coalesce(nullif(btrim(c.name), ''), 'Your coach'), a.archived_at, a.reason, a.program_kept,
         case when not coalesce(v_has_coach, false) and public.powa_invite_open(a.reinvite_code, a.coach_id) then a.reinvite_code end,
         a.lifter_seen_at is not null
    from public.coach_archives a join public.profiles c on c.id = a.coach_id
   where a.athlete_id = auth.uid() and a.restored_at is null and a.archived_at > now() - interval '180 days'
   order by a.archived_at desc;
end $$;
revoke all on function public.my_coach_news() from public, anon;
grant execute on function public.my_coach_news() to authenticated;

create or replace function public.my_coach_news_seen()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.coach_archives set lifter_seen_at = now() where athlete_id = auth.uid() and lifter_seen_at is null;
end $$;
revoke all on function public.my_coach_news_seen() from public, anon;
grant execute on function public.my_coach_news_seen() to authenticated;

-- Forget me: the lifter's account is gone (athlete_id set null by the foreign key). Keep only what the coach authored.
create or replace function public.powa_coach_archives_scrub()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare s jsonb := old.snapshot;
begin
  if old.athlete_id is not null and new.athlete_id is null then
    new.athlete_name := null;
    new.reinvite_code := null;
    new.scrubbed_at := now();
    new.snapshot := jsonb_build_object(
      'v', 1, 'scrubbed', true, 'taken_at', s->'taken_at', 'cutoff', s->'cutoff',
      'program', case when jsonb_typeof(s->'program') = 'object'
                      then jsonb_build_object('name', 'Program', 'weeks', public.powa_rx_only(s->'program'->'weeks')) end,
      'blocks', coalesce((select jsonb_agg(jsonb_build_object('name', 'Block ' || b.i, 'started_on', b.v->'started_on', 'ended_on', b.v->'ended_on',
                                                               'weeks', public.powa_rx_only(b.v->'weeks')) order by b.i)
                            from jsonb_array_elements(case when jsonb_typeof(s->'blocks') = 'array' then s->'blocks' else '[]'::jsonb end) with ordinality b(v, i)
                           where not coalesce((b.v->>'lifter_only')::boolean, false)), '[]'::jsonb),
      'billing', case when jsonb_typeof(s->'billing') = 'object'
                      then jsonb_build_object('package', s->'billing'->'package', 'amount_cents', s->'billing'->'amount_cents',
                                              'currency', s->'billing'->'currency', 'cadence', s->'billing'->'cadence',
                                              'started_on', s->'billing'->'started_on') end,
      'payments', coalesce((select jsonb_agg(jsonb_build_object('amount_cents', p->'amount_cents', 'currency', p->'currency',
                                                                 'paid_on', p->'paid_on', 'period', p->'period'))
                              from jsonb_array_elements(case when jsonb_typeof(s->'payments') = 'array' then s->'payments' else '[]'::jsonb end) p), '[]'::jsonb));
  end if;
  return new;
end $$;
revoke all on function public.powa_coach_archives_scrub() from public, anon, authenticated;
drop trigger if exists trg_coach_archives_scrub on public.coach_archives;
create trigger trg_coach_archives_scrub before update of athlete_id on public.coach_archives
  for each row execute function public.powa_coach_archives_scrub();

-- ================================================================= 3. grace when over the plan
create or replace function public.powa_roster_grace_days()
returns int language sql immutable set search_path = public as $$ select 14 $$;

-- Set or clear the grace start for one coach (never archives). Internal.
create or replace function public.powa_roster_mark(p_coach uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_over boolean; v_since timestamptz;
begin
  if p_coach is null then return; end if;
  select roster_over_since into v_since from public.profiles where id = p_coach;
  if not found then return; end if;
  v_over := public.powa_roster_is_over(p_coach);
  if v_over and v_since is null then
    update public.profiles set roster_over_since = now() where id = p_coach;
  elsif not v_over and v_since is not null then
    update public.profiles set roster_over_since = null where id = p_coach;
  end if;
end $$;
revoke all on function public.powa_roster_mark(uuid) from public, anon, authenticated;

-- Mark, and when the grace is over and nobody chose: keep the earliest-joined up to the limit, archive the rest
-- (the lifter keeps the program), tell the coach once. Internal. → how many were archived.
create or replace function public.powa_roster_enforce(p_coach uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.profiles;
  v_lim int;
  v_n int := 0;
  r record;
begin
  perform public.powa_roster_mark(p_coach);
  select * into c from public.profiles where id = p_coach for update;
  if c.roster_over_since is null or c.roster_over_since > now() - make_interval(days => public.powa_roster_grace_days()) then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext(p_coach::text));
  v_lim := public.powa_plan_limit(public.powa_effective_tier(c.subscription_tier, c.subscription_period_end));
  if v_lim is null then return 0; end if;
  for r in select l.id from public.profiles l where l.coach_id = p_coach
            order by l.coach_linked_at asc nulls first, l.created_at asc nulls last, l.id
            offset v_lim loop
    perform public.powa_archive_one(p_coach, r.id, 'grace_auto', true);
    v_n := v_n + 1;
  end loop;
  update public.profiles set roster_over_since = null, roster_auto_at = case when v_n > 0 then now() else roster_auto_at end,
         roster_auto_count = case when v_n > 0 then v_n else roster_auto_count end
   where id = p_coach;
  return v_n;
end $$;
revoke all on function public.powa_roster_enforce(uuid) from public, anon, authenticated;

-- Every tier-change path writes one of these two columns: mark the grace start (or clear it) at once.
create or replace function public.powa_roster_on_plan()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.subscription_tier is distinct from old.subscription_tier or new.subscription_period_end is distinct from old.subscription_period_end then
    perform public.powa_roster_mark(new.id);
  end if;
  return null;
end $$;
revoke all on function public.powa_roster_on_plan() from public, anon, authenticated;
drop trigger if exists trg_powa_roster_on_plan on public.profiles;
create trigger trg_powa_roster_on_plan after update of subscription_tier, subscription_period_end on public.profiles
  for each row execute function public.powa_roster_on_plan();

-- A link made or ended: a record restored (the same person, the same coach), the old coach's grace re-checked.
create or replace function public.powa_retention_on_link()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.coach_id is not null and new.coach_id is distinct from old.coach_id then
    update public.coach_archives set restored_at = now()
     where coach_id = new.coach_id and athlete_id = new.id and restored_at is null;
  end if;
  if old.coach_id is not null and old.coach_id is distinct from new.coach_id then
    perform public.powa_roster_mark(old.coach_id);
  end if;
  return null;
end $$;
revoke all on function public.powa_retention_on_link() from public, anon, authenticated;
drop trigger if exists trg_powa_retention_on_link on public.profiles;
create trigger trg_powa_retention_on_link after update of coach_id on public.profiles
  for each row execute function public.powa_retention_on_link();

-- The coach's dashboard asks this on load: it settles the grace first (the server's clock), then says where things
-- stand. archived = their open records (for the Archived row).
create or replace function public.coach_roster_state()
returns table (plan text, roster_limit int, active int, over boolean, grace_started_at timestamptz, grace_ends_at timestamptz,
               days_left int, auto_at timestamptz, auto_count int, seen_at timestamptz, archived int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.profiles; v_eff text; v_lim int; v_n int;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_coach_decisions_mfa();
  perform public.powa_roster_enforce(auth.uid());
  select * into c from public.profiles where id = auth.uid();
  v_eff := public.powa_effective_tier(c.subscription_tier, c.subscription_period_end);
  v_lim := public.powa_plan_limit(v_eff);
  select count(*)::int into v_n from public.profiles l where l.coach_id = auth.uid();
  return query select v_eff, v_lim, v_n, coalesce(v_lim < v_n, false), c.roster_over_since,
    c.roster_over_since + make_interval(days => public.powa_roster_grace_days()),
    case when c.roster_over_since is null then null
         else greatest(0, ceil(extract(epoch from (c.roster_over_since + make_interval(days => public.powa_roster_grace_days()) - now())) / 86400.0)::int) end,
    c.roster_auto_at, c.roster_auto_count, c.roster_seen_at,
    (select count(*)::int from public.coach_archives a where a.coach_id = auth.uid() and a.restored_at is null);
end $$;
revoke all on function public.coach_roster_state() from public, anon;
grant execute on function public.coach_roster_state() to authenticated;

-- Pick who stays (while over the plan): every current lifter not in p_keep is archived (they keep the program).
-- p_keep may hold at most the plan's limit; ids that aren't the coach's lifters are ignored.
create or replace function public.coach_roster_keep(p_keep uuid[])
returns table (archived int, active int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.profiles; v_lim int; v_keep uuid[]; v_n int := 0; r record;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_coach_decisions_mfa();
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select * into c from public.profiles where id = auth.uid();
  v_lim := public.powa_plan_limit(public.powa_effective_tier(c.subscription_tier, c.subscription_period_end));
  if not public.powa_roster_is_over(auth.uid()) then
    raise exception 'Your roster is within your plan' using errcode = '55000';
  end if;
  select coalesce(array_agg(l.id), '{}') into v_keep from public.profiles l where l.coach_id = auth.uid() and l.id = any(coalesce(p_keep, '{}'));
  if cardinality(v_keep) > v_lim then
    raise exception 'Your plan has room for % lifters; you picked %', v_lim, cardinality(v_keep) using errcode = '22023';
  end if;
  for r in select l.id from public.profiles l where l.coach_id = auth.uid() and not (l.id = any(v_keep)) loop
    perform public.powa_archive_one(auth.uid(), r.id, 'grace_pick', true);
    v_n := v_n + 1;
  end loop;
  perform public.powa_roster_mark(auth.uid());
  return query select v_n, (select count(*)::int from public.profiles l where l.coach_id = auth.uid());
end $$;
revoke all on function public.coach_roster_keep(uuid[]) from public, anon;
grant execute on function public.coach_roster_keep(uuid[]) to authenticated;

-- The coach saw the grace sheet / the auto-pick line.
create or replace function public.coach_roster_seen()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.profiles set roster_seen_at = now() where id = auth.uid();
end $$;
revoke all on function public.coach_roster_seen() from public, anon;
grant execute on function public.coach_roster_seen() to authenticated;

-- Daily, for coaches who never open the dashboard (service role / pg_cron). → coaches settled.
create or replace function public.powa_roster_sweep()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_n int := 0;
begin
  for r in select c.id from public.profiles c
            where c.roster_over_since is not null
               or (select count(*) from public.profiles l where l.coach_id = c.id) > 3 loop
    perform public.powa_roster_enforce(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.powa_roster_sweep() from public, anon, authenticated;
grant execute on function public.powa_roster_sweep() to service_role;

-- Coaches already over the plan when this runs start their 14 days today.
do $$
declare r record;
begin
  for r in select c.id from public.profiles c where (select count(*) from public.profiles l where l.coach_id = c.id) > 3 loop
    perform public.powa_roster_mark(r.id);
  end loop;
end $$;

-- The daily sweep, where pg_cron is installed (otherwise the dashboard settles it on load; schedule it by hand:
--   select cron.schedule('powa-roster-grace-daily', '17 4 * * *', $c$ select public.powa_roster_sweep(); $c$); ).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('powa-roster-grace-daily', '17 4 * * *', 'select public.powa_roster_sweep();');
    exception when others then raise notice 'pg_cron schedule skipped: %', sqlerrm;
    end;
  end if;
end $$;

commit;

-- Check (STATUS-check.sql row 113):
--   select to_regclass('public.coach_archives'), to_regprocedure('public.coach_archive_lifter(uuid)'),
--          to_regprocedure('public.coach_roster_state()'), to_regprocedure('public.admin_referral_refund_mark(uuid, integer, date, text, text)');
-- Then run migration-mfa-aal2-2026-10-28.sql again (row 60).
