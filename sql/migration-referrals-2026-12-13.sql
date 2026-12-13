-- =====================================================================
-- migration-referrals-2026-12-13.sql — POWALIFTA. Referrals the admin checks, and rewards only after the admin approves.
-- STATUS-check.sql row 108. Decision D11 (owner, 13 Dec 2026): "how will we ensure referrals? we need to make sure
-- referred coaches are proper members, admin acc should be able to track all of that and only then approve /give free
-- subscribtion". Audit TRUTH-08: the reward ladder could be claimed, nobody was told, nothing could grant it, and any
-- sign-up through the link (a self-made account too) counted.
--
-- Needs: migration-referrals.sql, migration-referral-rewards.sql, migration-payments-2026-10-22.sql (powa_effective_tier,
-- admin_set_plan). Optional, used when present: apple_sandbox_grants (row 109), push_subscriptions, owner_alerts_sent.
-- No new table: it adds columns to referrals and referral_reward_claims and functions. Row 60 (two-factor) is not
-- affected; every admin function below asks for the second factor itself when that migration is in.
--
-- HOW IT WORKS
--   1. Every sign-up through a link is a referral row (as before). Its review_status starts 'pending'.
--   2. The admin (admin.html → Referrals) sees each referred account's live facts: coach or lifter, email confirmed,
--      account age, lifters linked and how many logged a set in the last 30 days, the plan in force and who pays for it
--      (App Store / web / a free gift / an Apple test purchase), last sign-in; and the same-person signals below.
--      "Qualified" is worked out from powa_referral_rule(), the ONE place the rule lives. It is a hint: nothing is granted
--      because of it.
--   3. The admin counts a referral (approve) or doesn't (decline, with a note). Only counted referrals reach a reward.
--      When the counted total reaches a step of the ladder, a reward request appears by itself ('requested').
--   4. The admin approves or declines each reward, with a note. Approve gives the plan through admin_set_plan (the same
--      path as admin.html's plan picker), with an end date for a time-limited reward. Once only: a second Approve
--      changes nothing. Revoke puts the plan back as it was, if nothing else changed it since.
--   5. The referrer sees their referrals as joined / looks qualified / counted / not counted (first names only), and
--      each reward as waiting for review / approved / not approved / withdrawn. Never "yours" before approval.
--
-- DECISIONS (documented here and in the admin screen)
--   A coach who PAYS (App Store or web, plan in force) keeps the paid plan untouched: the reward is approved and
--   "banked" (outcome 'banked_paying'); the admin applies it later with Apply (when they no longer pay). A coach who
--   already has a bigger or equal free plan: 'already_covered' (recorded, nothing changes). The same time-limited free
--   plan from an earlier reward: the new one is added on after it ('extended'). Otherwise 'granted' from today.
--   Lifetime Premium = a free plan with no end date (exactly what the plan picker's comp is).
--
-- SAME-PERSON SIGNALS (flags, never verdicts). Only data already stored; nothing new is collected:
--   same_email_root      the two emails' local parts match once lower-cased, "+tag" dropped, dots dropped on Gmail
--   same_name            the two names match, lower-cased and trimmed
--   same_web_customer    the same Lemon Squeezy customer id on both profiles
--   same_apple_purchase  the same Apple original transaction id on both profiles
--   same_push_device     the two accounts share a push subscription endpoint (a device token / browser push address)
--   referrer_is_their_coach  the referred account is (or was linked as) a lifter of the referrer
--
-- WHO READS WHAT
--   Admin: everything, through the admin_* functions (is_admin() and, with row 60 in, the second factor).
--   The referrer: my_referral_status() / my_referral_rewards() only: first name, when they joined, the status words,
--   the reward's state and end date. Never an email, a payment, activity numbers or the admin's notes.
--   Direct SELECT on referrals and referral_reward_claims is taken away from signed-in users (the app reads the two
--   functions; db.js falls back to the old read before this file runs).
--
-- Idempotent: safe to run twice. Tested in PGlite: test/referrals-sql.test.mjs.
-- =====================================================================
begin;

do $$
begin
  if to_regclass('public.referrals') is null or to_regclass('public.referral_reward_claims') is null then
    raise exception 'Run migration-referrals.sql and migration-referral-rewards.sql first. Nothing changed.';
  end if;
  if to_regprocedure('public.powa_effective_tier(text,timestamp with time zone)') is null
     or to_regprocedure('public.admin_set_plan(uuid,text)') is null then
    raise exception 'Run migration-payments-2026-10-22.sql first (powa_effective_tier, admin_set_plan). Nothing changed.';
  end if;
end $$;

-- ---------------------------------------------------------------- 1. columns
alter table public.referrals add column if not exists review_status text not null default 'pending';
alter table public.referrals add column if not exists review_note  text;
alter table public.referrals add column if not exists reviewed_by  uuid references public.profiles(id) on delete set null;
alter table public.referrals add column if not exists reviewed_at  timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'referrals_review_status_check') then
    alter table public.referrals add constraint referrals_review_status_check check (review_status in ('pending', 'approved', 'declined'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'referrals_review_note_len') then
    alter table public.referrals add constraint referrals_review_note_len check (review_note is null or char_length(review_note) <= 500);
  end if;
end $$;

alter table public.referral_reward_claims add column if not exists decided_by     uuid references public.profiles(id) on delete set null;
alter table public.referral_reward_claims add column if not exists decided_at     timestamptz;
alter table public.referral_reward_claims add column if not exists note           text;
alter table public.referral_reward_claims add column if not exists outcome        text;
alter table public.referral_reward_claims add column if not exists reward_plan    text;
alter table public.referral_reward_claims add column if not exists reward_months  int;
alter table public.referral_reward_claims add column if not exists applied        boolean not null default false;
alter table public.referral_reward_claims add column if not exists applied_at     timestamptz;
alter table public.referral_reward_claims add column if not exists granted_until  timestamptz;
alter table public.referral_reward_claims add column if not exists prior_plan     jsonb;
alter table public.referral_reward_claims add column if not exists revoked_by     uuid references public.profiles(id) on delete set null;
alter table public.referral_reward_claims add column if not exists revoked_at     timestamptz;
alter table public.referral_reward_claims add column if not exists revoke_note    text;
alter table public.referral_reward_claims add column if not exists plan_restored  boolean;
alter table public.referral_reward_claims add column if not exists referrer_seen_at timestamptz;
do $$ begin
  -- 'fulfilled' stays readable (the old by-hand state; production had 0 claims on 9 Dec); new decisions write the rest.
  alter table public.referral_reward_claims drop constraint if exists referral_reward_claims_status_check;
  alter table public.referral_reward_claims add constraint referral_reward_claims_status_check
    check (status in ('requested', 'approved', 'declined', 'revoked', 'fulfilled'));
  if not exists (select 1 from pg_constraint where conname = 'referral_reward_claims_outcome_check') then
    alter table public.referral_reward_claims add constraint referral_reward_claims_outcome_check
      check (outcome is null or outcome in ('badge', 'granted', 'extended', 'banked_paying', 'already_covered'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'referral_reward_claims_notes_len') then
    alter table public.referral_reward_claims add constraint referral_reward_claims_notes_len
      check ((note is null or char_length(note) <= 500) and (revoke_note is null or char_length(revoke_note) <= 500));
  end if;
end $$;
create index if not exists referral_reward_claims_status_idx on public.referral_reward_claims (status);

-- ---------------------------------------------------------------- 2. the rule and the ladder (the ONE place each lives)
-- "Qualified", as a default the owner changes here and nowhere else (admin.html reads it back and says it in words):
-- a coach, email confirmed, account at least 14 days old, at least 2 of their lifters logged a set in the last 30 days.
create or replace function public.powa_referral_rule()
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'coach_only', true,          -- only a coach account can qualify
    'email_confirmed', true,     -- the email address is confirmed
    'min_account_days', 14,      -- the account is at least this many days old
    'min_active_lifters', 2,     -- at least this many of their lifters logged a set...
    'active_window_days', 30)    -- ...in this many days
$$;

-- The ladder's grants. tier_at = how many COUNTED referrals reach it. plan null = a badge, no plan; months null = for
-- life. Keep the words in step with REFERRAL_TIERS in the shared library (the PGlite test compares the two).
create or replace function public.powa_referral_tiers()
returns table (tier_at int, plan text, months int, label text)
language sql immutable set search_path = public as $$
  values (1,  null::text, null::int, 'Founding Referrer badge'),
         (3,  'basic',    1,         '1 month of Basic'),
         (5,  'basic',    3,         '3 months of Basic'),
         (10, 'pro',      12,        '1 year of Pro'),
         (25, 'premium',  null,      'Lifetime Premium + featured spot')
$$;

create or replace function public.powa_tier_rank(p text)
returns int language sql immutable set search_path = public as $$
  select case p when 'premium' then 3 when 'pro' then 2 when 'basic' then 1 else 0 end
$$;

-- Email local part, normalised for the same-person signal: lower case, "+tag" dropped, dots dropped on Gmail.
create or replace function public.powa_email_root(p text)
returns text language sql immutable set search_path = public as $$
  select case when p is null or position('@' in p) = 0 then null else
    case when lower(split_part(p, '@', 2)) in ('gmail.com', 'googlemail.com')
         then replace(split_part(split_part(lower(btrim(p)), '@', 1), '+', 1), '.', '')
         else split_part(split_part(lower(btrim(p)), '@', 1), '+', 1) end end
$$;

-- ---------------------------------------------------------------- 3. the facts (internal: no client may call it)
-- Two optional tables, read through EXECUTE so a database without them still works (false, never an error).
create or replace function public.powa_is_sandbox_txn(p_txn text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if p_txn is null or to_regclass('public.apple_sandbox_grants') is null then return false; end if;
  execute 'select exists (select 1 from public.apple_sandbox_grants where original_transaction_id = $1)' into v using p_txn;
  return coalesce(v, false);
end $$;
revoke all on function public.powa_is_sandbox_txn(text) from public, anon, authenticated;

create or replace function public.powa_shared_push(p_a uuid, p_b uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if to_regclass('public.push_subscriptions') is null then return false; end if;
  execute 'select exists (select 1 from public.push_subscriptions p1 join public.push_subscriptions p2 on p2.endpoint = p1.endpoint
                           where p1.user_id = $1 and p2.user_id = $2)' into v using p_a, p_b;
  return coalesce(v, false);
end $$;
revoke all on function public.powa_shared_push(uuid, uuid) from public, anon, authenticated;

create or replace function public.powa_referral_facts()
returns table (
  referral_id uuid, referrer_id uuid, referrer_name text, referrer_email text,
  referred_id uuid, referred_name text, referred_email text, joined_at timestamptz,
  review_status text, review_note text, reviewed_at timestamptz, reviewer_name text,
  user_type text, email_confirmed boolean, account_days int, lifters_linked int, lifters_active int,
  plan_in_force text, billing_provider text, real_payment boolean, comped boolean, sandbox boolean,
  last_active timestamptz, qualified boolean, flags text[])
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r jsonb := public.powa_referral_rule();
  v_win int := coalesce((r ->> 'active_window_days')::int, 30);
begin
  return query
  with base as (
    select f.id as rid, f.referrer_id as a_id, f.referred_id as b_id, f.created_at as joined, f.review_status as rs, f.review_note as rn,
           f.reviewed_at as rat, rv.name as rvname,
           a.name as a_name, coalesce(ua.email, a.email) as a_email, a.ls_customer_id as a_ls, a.apple_original_transaction_id as a_ap,
           b.name as b_name, coalesce(ub.email, b.email) as b_email, b.ls_customer_id as b_ls, b.apple_original_transaction_id as b_ap,
           b.user_type as b_type, b.coach_id as b_coach, ub.email_confirmed_at as b_conf, ub.last_sign_in_at as b_last,
           b.created_at as b_created, b.subscription_tier as b_tier, b.subscription_period_end as b_end, b.billing_provider as b_prov,
           b.subscription_status as b_status
      from public.referrals f
      join public.profiles a on a.id = f.referrer_id
      join public.profiles b on b.id = f.referred_id
      left join auth.users ua on ua.id = a.id
      left join auth.users ub on ub.id = b.id
      left join public.profiles rv on rv.id = f.reviewed_by
  ), facts as (
    select base.*,
      (select count(*)::int from public.profiles l where l.coach_id = base.b_id) as n_linked,
      (select count(distinct w.athlete_id)::int from public.workout_logs w join public.profiles l on l.id = w.athlete_id
        where l.coach_id = base.b_id and w.date >= current_date - v_win) as n_active,
      public.powa_effective_tier(base.b_tier, base.b_end) as eff,
      public.powa_is_sandbox_txn(base.b_ap) as is_sandbox,
      public.powa_shared_push(base.a_id, base.b_id) as shared_push
    from base
  )
  select facts.rid, facts.a_id, facts.a_name, facts.a_email, facts.b_id, facts.b_name, facts.b_email, facts.joined,
         facts.rs, facts.rn, facts.rat, facts.rvname,
         facts.b_type, facts.b_conf is not null,
         greatest(0, (current_date - facts.b_created::date))::int,
         facts.n_linked, facts.n_active,
         facts.eff, facts.b_prov,
         (facts.eff <> 'free' and ((facts.b_prov = 'ls' and coalesce(facts.b_status, '') in ('active', 'on_trial', 'trialing', 'past_due', 'cancelled'))
                                   or (facts.b_prov = 'apple' and not facts.is_sandbox))),
         (facts.eff <> 'free' and facts.b_prov is null),
         facts.is_sandbox,
         facts.b_last,
         ((not coalesce((r ->> 'coach_only')::boolean, true) or facts.b_type = 'coach')
          and (not coalesce((r ->> 'email_confirmed')::boolean, true) or facts.b_conf is not null)
          and greatest(0, (current_date - facts.b_created::date)) >= coalesce((r ->> 'min_account_days')::int, 14)
          and facts.n_active >= coalesce((r ->> 'min_active_lifters')::int, 2)),
         array_remove(array[
           case when public.powa_email_root(facts.a_email) is not null and public.powa_email_root(facts.a_email) = public.powa_email_root(facts.b_email) then 'same_email_root' end,
           case when nullif(lower(btrim(facts.a_name)), '') = lower(btrim(facts.b_name)) then 'same_name' end,
           case when facts.a_ls is not null and facts.a_ls = facts.b_ls then 'same_web_customer' end,
           case when facts.a_ap is not null and facts.a_ap = facts.b_ap then 'same_apple_purchase' end,
           case when facts.shared_push then 'same_push_device' end,
           case when facts.b_coach = facts.a_id then 'referrer_is_their_coach' end
         ], null)
    from facts;
end $$;
revoke all on function public.powa_referral_facts() from public, anon, authenticated;

-- ---------------------------------------------------------------- 4. admin checks (is_admin + the second factor)
create or replace function public.powa_referral_admin_check()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
end $$;
revoke all on function public.powa_referral_admin_check() from public, anon, authenticated;

-- Every referral with its facts.
create or replace function public.admin_referrals()
returns table (
  referral_id uuid, referrer_id uuid, referrer_name text, referrer_email text,
  referred_id uuid, referred_name text, referred_email text, joined_at timestamptz,
  review_status text, review_note text, reviewed_at timestamptz, reviewer_name text,
  user_type text, email_confirmed boolean, account_days int, lifters_linked int, lifters_active int,
  plan_in_force text, billing_provider text, real_payment boolean, comped boolean, sandbox boolean,
  last_active timestamptz, qualified boolean, flags text[])
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.powa_referral_admin_check();
  return query select * from public.powa_referral_facts();
end $$;
revoke all on function public.admin_referrals() from public, anon;
grant execute on function public.admin_referrals() to authenticated;

-- Every reward request, with the referrer's counts.
create or replace function public.admin_referral_rewards()
returns table (
  claim_id uuid, referrer_id uuid, referrer_name text, tier_at int, label text, plan text, months int,
  status text, outcome text, applied boolean, granted_until timestamptz, decided_at timestamptz, decided_by_name text, note text,
  revoked_at timestamptz, revoke_note text, plan_restored boolean, created_at timestamptz,
  referred_count int, approved_count int, plan_in_force text, billing_provider text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.powa_referral_admin_check();
  return query
  select c.id, c.user_id, p.name, c.tier_at, t.label, coalesce(c.reward_plan, t.plan), coalesce(c.reward_months, t.months),
         c.status, c.outcome, c.applied, c.granted_until, c.decided_at, d.name, c.note,
         c.revoked_at, c.revoke_note, c.plan_restored, c.created_at,
         (select count(*)::int from public.referrals f where f.referrer_id = c.user_id),
         (select count(*)::int from public.referrals f where f.referrer_id = c.user_id and f.review_status = 'approved'),
         public.powa_effective_tier(p.subscription_tier, p.subscription_period_end), p.billing_provider
    from public.referral_reward_claims c
    join public.profiles p on p.id = c.user_id
    left join public.powa_referral_tiers() t on t.tier_at = c.tier_at
    left join public.profiles d on d.id = c.decided_by
   order by (c.status = 'requested') desc, c.created_at desc;
end $$;
revoke all on function public.admin_referral_rewards() from public, anon;
grant execute on function public.admin_referral_rewards() to authenticated;

-- ---------------------------------------------------------------- 5. the admin's verdict on one referral
-- p_verdict: 'approved' (count it) | 'declined' (don't) | 'pending' (undo). A note is kept with it.
-- Counting can open reward requests: every ladder step at or under the counted total gets one (once).
create or replace function public.admin_referral_review(p_referral uuid, p_verdict text, p_note text default null)
returns table (referral_id uuid, review_status text, approved_count int, opened_rewards int[])
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ref public.referrals;
  v_count int;
  v_opened int[];
begin
  perform public.powa_referral_admin_check();
  if p_verdict is null or p_verdict not in ('approved', 'declined', 'pending') then
    raise exception 'verdict must be approved, declined or pending' using errcode = '22023';
  end if;
  update public.referrals f
     set review_status = p_verdict,
         review_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
         reviewed_by = case when p_verdict = 'pending' then null else auth.uid() end,
         reviewed_at = case when p_verdict = 'pending' then null else now() end
   where f.id = p_referral
  returning f.* into v_ref;
  if v_ref.id is null then raise exception 'no such referral' using errcode = 'P0002'; end if;

  select count(*)::int into v_count from public.referrals f where f.referrer_id = v_ref.referrer_id and f.review_status = 'approved';
  with ins as (
    insert into public.referral_reward_claims (user_id, tier_at)
    select v_ref.referrer_id, t.tier_at from public.powa_referral_tiers() t where t.tier_at <= v_count
    on conflict (user_id, tier_at) do nothing
    returning tier_at
  ) select coalesce(array_agg(ins.tier_at order by ins.tier_at), '{}') into v_opened from ins;

  return query select v_ref.id, v_ref.review_status, v_count, v_opened;
end $$;
revoke all on function public.admin_referral_review(uuid, text, text) from public, anon;
grant execute on function public.admin_referral_review(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- 6. applying a reward's plan (internal)
-- Works out the outcome and, for 'granted' / 'extended', switches the plan on through admin_set_plan (the plan
-- picker's own path: a free plan nobody bills), then sets the end date. Records what the plan was before.
create or replace function public.powa_referral_apply(p_claim uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.referral_reward_claims;
  p public.profiles;
  v_plan text; v_months int;
  v_eff text; v_paying boolean;
  v_from timestamptz; v_until timestamptz;
  v_outcome text;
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
    v_outcome := 'banked_paying';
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

-- ---------------------------------------------------------------- 7. the admin's decision on a reward
-- p_decision 'approve' | 'decline'. Once only: a reward already approved returns as it is (nothing granted twice);
-- a declined or withdrawn one can't be approved. Approve needs as many COUNTED referrals as the step.
create or replace function public.admin_referral_reward_decide(p_claim uuid, p_decision text, p_note text default null)
returns table (claim_id uuid, status text, outcome text, granted_until timestamptz, changed boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.referral_reward_claims;
  v_count int;
begin
  perform public.powa_referral_admin_check();
  if p_decision is null or p_decision not in ('approve', 'decline') then
    raise exception 'decision must be approve or decline' using errcode = '22023';
  end if;
  select * into c from public.referral_reward_claims r where r.id = p_claim for update;
  if c.id is null then raise exception 'no such reward' using errcode = 'P0002'; end if;
  if c.status in ('approved', 'fulfilled') and p_decision = 'approve' then
    return query select c.id, c.status, c.outcome, c.granted_until, false; return;
  end if;
  if c.status = 'declined' and p_decision = 'decline' then
    return query select c.id, c.status, c.outcome, c.granted_until, false; return;
  end if;
  if c.status <> 'requested' then
    raise exception 'this reward was already decided (%)', c.status using errcode = '55000';
  end if;
  if p_decision = 'approve' then
    select count(*)::int into v_count from public.referrals f where f.referrer_id = c.user_id and f.review_status = 'approved';
    if v_count < c.tier_at then
      raise exception 'only % counted referrals; this reward needs %. Count the referrals first.', v_count, c.tier_at using errcode = '23514';
    end if;
  end if;
  update public.referral_reward_claims r
     set status = case when p_decision = 'approve' then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(),
         note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
         referrer_seen_at = null
   where r.id = p_claim;
  if p_decision = 'approve' then perform public.powa_referral_apply(p_claim); end if;
  select * into c from public.referral_reward_claims r where r.id = p_claim;
  return query select c.id, c.status, c.outcome, c.granted_until, true;
end $$;
revoke all on function public.admin_referral_reward_decide(uuid, text, text) from public, anon;
grant execute on function public.admin_referral_reward_decide(uuid, text, text) to authenticated;

-- A reward approved while the coach was paying ('banked_paying'): apply it now that they no longer pay.
create or replace function public.admin_referral_reward_apply(p_claim uuid)
returns table (claim_id uuid, outcome text, granted_until timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.referral_reward_claims; v_out text;
begin
  perform public.powa_referral_admin_check();
  select * into c from public.referral_reward_claims r where r.id = p_claim for update;
  if c.id is null then raise exception 'no such reward' using errcode = 'P0002'; end if;
  if c.status <> 'approved' or c.outcome is distinct from 'banked_paying' then
    raise exception 'only an approved reward kept while the coach paid can be applied' using errcode = '55000';
  end if;
  v_out := public.powa_referral_apply(p_claim);
  if v_out = 'banked_paying' then
    raise exception 'the coach still pays for a plan: the reward stays kept' using errcode = '55000';
  end if;
  update public.referral_reward_claims r set referrer_seen_at = null where r.id = p_claim;
  select * into c from public.referral_reward_claims r where r.id = p_claim;
  return query select c.id, c.outcome, c.granted_until;
end $$;
revoke all on function public.admin_referral_reward_apply(uuid) from public, anon;
grant execute on function public.admin_referral_reward_apply(uuid) to authenticated;

-- Revoke an approved reward. The plan goes back to what it was before, but only if the coach still has exactly what
-- this reward gave (same plan, nobody billing, same end date). If anything changed it since (they started paying,
-- the admin changed it, a later reward added on top), the plan is left alone and plan_restored says false.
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
         referrer_seen_at = null
   where r.id = p_claim;
  return query select c.id, 'revoked'::text, case when c.applied then v_restored else null end;
end $$;
revoke all on function public.admin_referral_reward_revoke(uuid, text) from public, anon;
grant execute on function public.admin_referral_reward_revoke(uuid, text) to authenticated;

-- ---------------------------------------------------------------- 8. what the referrer sees
-- Their referrals: first name, when, and one status word. joined = not reviewed and not (yet) qualified;
-- qualified = looks qualified, waiting for the admin; approved = counted; not_counted = the admin declined it.
create or replace function public.my_referral_status()
returns table (first_name text, joined_at timestamptz, status text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  if auth.uid() is null then return; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then return; end if;
  end if;
  return query
  select coalesce(nullif(split_part(btrim(coalesce(b.name, '')), ' ', 1), ''), 'Someone')::text,
         f.joined_at,
         case f.review_status when 'approved' then 'approved' when 'declined' then 'not_counted'
              else case when f.qualified then 'qualified' else 'joined' end end::text
    from public.powa_referral_facts() f
    join public.profiles b on b.id = f.referred_id
   where f.referrer_id = auth.uid()
   order by f.joined_at desc;
end $$;
revoke all on function public.my_referral_status() from public, anon;
grant execute on function public.my_referral_status() to authenticated;

-- Their rewards: the step, its state, until when; plus the counted total. No notes, no plan history.
create or replace function public.my_referral_rewards()
returns table (tier_at int, status text, outcome text, granted_until timestamptz, decided_at timestamptz, seen boolean, approved_count int)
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
         (select count(*)::int from public.referrals f where f.referrer_id = auth.uid() and f.review_status = 'approved')
    from public.referral_reward_claims c
   where c.user_id = auth.uid()
   order by c.tier_at;
end $$;
revoke all on function public.my_referral_rewards() from public, anon;
grant execute on function public.my_referral_rewards() to authenticated;

-- The referrer has seen the news (an approval, a decline, a withdrawal): the app stops telling them.
create or replace function public.my_referral_rewards_seen()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  update public.referral_reward_claims set referrer_seen_at = now()
   where user_id = auth.uid() and status <> 'requested' and referrer_seen_at is null;
end $$;
revoke all on function public.my_referral_rewards_seen() from public, anon;
grant execute on function public.my_referral_rewards_seen() to authenticated;

-- The old claim (the web card's button, still in older app bundles) now needs COUNTED referrals.
create or replace function public.claim_referral_reward(p_tier_at int)
returns public.referral_reward_claims
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
  v_row public.referral_reward_claims;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_tier_at is null or not exists (select 1 from public.powa_referral_tiers() t where t.tier_at = p_tier_at) then
    raise exception 'invalid tier';
  end if;
  select count(*) into v_count from public.referrals where referrer_id = v_uid and review_status = 'approved';
  if v_count < p_tier_at then
    raise exception 'reward not reached (% counted referrals, the step needs %)', v_count, p_tier_at using errcode = 'check_violation';
  end if;
  insert into public.referral_reward_claims (user_id, tier_at) values (v_uid, p_tier_at) on conflict (user_id, tier_at) do nothing;
  select * into v_row from public.referral_reward_claims where user_id = v_uid and tier_at = p_tier_at;
  return v_row;
end $$;
revoke all on function public.claim_referral_reward(int) from public, anon;
grant execute on function public.claim_referral_reward(int) to authenticated;

-- ---------------------------------------------------------------- 9. direct reads off; notes stay with the admin
-- The referrer could read the referred person's full name (referred_name) and, now, the admin's notes. The app reads
-- through the functions above; the policies stay (they decide nothing once SELECT is gone).
revoke select on public.referrals from anon, authenticated;
revoke select on public.referral_reward_claims from anon, authenticated;
revoke insert, update, delete on public.referrals from anon, authenticated;
revoke insert, update, delete on public.referral_reward_claims from anon, authenticated;

-- ---------------------------------------------------------------- 10. the owner's alert (send-weekly-digest owner-alerts.ts)
-- owner_alerts_sent may remember two more kinds once that module is taught them: 'referral' (ref = referrals.id, a
-- referral that looks qualified and waits for review) and 'reward' (ref = referral_reward_claims.id, a reward waiting).
-- What to list (service role): select * from public.powa_referral_waiting();
do $$ begin
  if to_regclass('public.owner_alerts_sent') is not null then
    alter table public.owner_alerts_sent drop constraint if exists owner_alerts_sent_kind_check;
    alter table public.owner_alerts_sent add constraint owner_alerts_sent_kind_check
      check (kind in ('report', 'listing', 'referral', 'reward', 'hold'));  -- 'hold': row 106 (purchase safety), whichever file runs last
  end if;
end $$;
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
$$;
revoke all on function public.powa_referral_waiting() from public, anon, authenticated;
grant execute on function public.powa_referral_waiting() to service_role;

commit;

-- Check (expect true, false, false):
--   select to_regprocedure('public.admin_referrals()') is not null,
--          has_table_privilege('authenticated', 'public.referrals', 'select'),
--          has_function_privilege('anon', 'public.my_referral_status()', 'execute');
-- The rule in force:  select public.powa_referral_rule();
-- To change it: edit powa_referral_rule() above (one place) and run this file again.
