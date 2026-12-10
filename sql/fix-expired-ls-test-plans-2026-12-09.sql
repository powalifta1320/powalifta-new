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
-- An admin account is never touched (and not p.is_admin, review 10 Dec REV-S09).
--
-- HOW TO RUN (review 10 Dec, REV-S09: the old step 2 was begin/update/commit in one block, so a whole-file paste
-- committed whatever the count was):
--   Step 1 is read only: paste it alone. It lists who would change and, last, how many.
--   Step 2 is the change, in its own paste. It does nothing until you type step 1's count into v_expected; if the
--   update touches any other number of rows it raises and NOTHING is changed. Pasting the whole file is safe too:
--   step 2 stops at its empty v_expected.
-- ============================================================

-- ====================================================================================================== STEP 1
-- READ ONLY: who would change, then how many. Run this alone first and look at the list.
select p.id,
       p.email,
       p.subscription_tier,
       p.subscription_status,
       p.ls_subscription_id,
       p.subscription_updated_at,
       (select count(*) from public.profiles a where a.coach_id = p.id) as lifters
  from public.profiles p
 where p.ls_subscription_id is not null
   and p.subscription_status = 'expired'
   and p.billing_provider is null
   and p.subscription_period_end is null
   and p.subscription_tier is distinct from 'free'
   and p.apple_original_transaction_id is null
   and not p.is_admin
 order by p.subscription_updated_at;

select count(*) as would_change
  from public.profiles p
 where p.ls_subscription_id is not null
   and p.subscription_status = 'expired'
   and p.billing_provider is null
   and p.subscription_period_end is null
   and p.subscription_tier is distinct from 'free'
   and p.apple_original_transaction_id is null
   and not p.is_admin;

-- ====================================================================================================== STEP 2
-- THE CORRECTION. A separate paste, only after step 1. Type step 1's would_change into v_expected below (to keep one
-- of them on a paid plan on purpose, set that row's plan from admin.html first, then run step 1 again for the count).
-- It moves each row to Free, dates the end of the plan to its last Lemon Squeezy event, and stamps the change so an
-- older Lemon Squeezy event replayed later can't bring the plan back (ls-webhook refuses older events).
-- One statement, one transaction: a count that differs from v_expected raises, and nothing is changed.
-- Safe to run twice: the second run finds 0 rows (set v_expected to 0, or don't run it).
do $$
declare
  v_expected int := null;   -- ← type step 1's would_change here (six on 9 Dec)
  v_changed  int;
begin
  if v_expected is null then
    raise exception 'Step 2 not run: type step 1''s would_change count into v_expected first. Nothing was changed.';
  end if;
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
     and not p.is_admin;
  get diagnostics v_changed = row_count;
  if v_changed <> v_expected then
    raise exception 'Step 2 would change % rows, not the % you typed. Nothing was changed: run step 1 again.', v_changed, v_expected;
  end if;
  raise notice 'Moved % coach(es) to Free.', v_changed;
end $$;

-- ====================================================================================================== STEP 3
-- READ ONLY, after: step 1 again returns no rows (would_change 0).
