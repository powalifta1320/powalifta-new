-- ============================================================
-- POWALIFTA: coaches who kept a paid plan from an EXPIRED Lemon Squeezy (test) subscription
-- (9 Dec 2026 audit PAY-06). NOT a schema migration and NOT applied: the owner runs it, step by step.
--
-- Before migration-payments-2026-10-22.sql the subscription webhook kept the tier on an expired subscription and
-- stored no period end. powa_effective_tier() only lapses a plan when subscription_period_end is set, so these rows
-- keep Basic / Pro / Premium for ever, and Plan & billing calls them "Complimentary". On 9 Dec production had six
-- (basic 1, pro 3, premium 2), all status 'expired', billing_provider null, period end null, last written 7 Aug to
-- 4 Sep 2026; one premium coach has 4 lifters.
--
-- A plan an admin gave on purpose (admin comp) has NO ls_subscription_id, so it is not touched here.
-- Lifters already on a coach's roster stay when the plan drops: the database only refuses new links over the limit.
-- ============================================================

-- 1. READ ONLY: who they are (run this first and look at the list).
select p.id,
       p.email,
       p.subscription_tier,
       p.subscription_status,
       p.ls_subscription_id,
       p.subscription_updated_at,
       (select count(*) from public.profiles a where a.coach_id = p.id) as lifters,
       p.is_admin
  from public.profiles p
 where p.ls_subscription_id is not null
   and p.subscription_status = 'expired'
   and p.billing_provider is null
   and p.subscription_period_end is null
   and p.subscription_tier is distinct from 'free'
   and p.apple_original_transaction_id is null
 order by p.subscription_updated_at;

-- 2. THE CORRECTION (run only after checking step 1; to keep one of them on a paid plan on purpose, take its id out
--    of the list below, or leave the update out and set that row's plan from admin.html instead).
--    It moves each row to Free, dates the end of the plan to its last Lemon Squeezy event, and stamps the change so
--    an older Lemon Squeezy event replayed later can't bring the plan back (ls-webhook refuses older events).
--    Safe to run twice: the second run finds nothing.
begin;
update public.profiles p
   set subscription_tier = 'free',
       subscription_period_end = coalesce(p.subscription_updated_at, now()),
       subscription_updated_at = now()
 where p.ls_subscription_id is not null
   and p.subscription_status = 'expired'
   and p.billing_provider is null
   and p.subscription_period_end is null
   and p.subscription_tier is distinct from 'free'
   and p.apple_original_transaction_id is null
returning p.id, p.subscription_tier;
-- Six rows expected (the count from step 1). Anything else: rollback; and look again.
commit;

-- 3. READ ONLY, after: step 1 again returns no rows.
