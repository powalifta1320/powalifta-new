-- =====================================================================
-- TIGHTER e1RM ESTIMATES (20 Nov 2026). Mirrors app.js calcE1RM / e1rmOfLog.
--
-- The owner: "correct and cap unrealistic e1RM estimates. Accuracy matters more than preserving inflated PRs.
-- Preserve historical lifting records, distinguish actual lifts from estimates."
--
-- Two limits on the estimate (the RPE-percentage formula is unchanged otherwise):
--   * an RPE below 6 counts as 6 (past four reps in reserve a lifter is guessing);
--   * no set estimates more than 1.5 x its weight (reps-to-failure capped at 10; it was 2.5 x).
-- What was lifted (weight, reps, rpe) is never touched. The estimate stored at the time is kept, once, in
-- e1rm_comp_v1 / e1rm_v1 before e1rm_comp / e1rm are lowered. An estimate is only ever lowered (least()), so an
-- older stricter number or an imported one stays. Sets saved with no RPE (rpe 0, the lifter skipped the
-- question) have no estimate and are left alone.
--
-- Who reads the stored number: send-weekly-digest (best per lift), the coach alerts' "during / before" bests
-- (migration-coach-alerts-2026-10-28.sql). The apps already recalculate on read, so until this runs the email and
-- the alerts can show the old, higher number. Measured before writing this (read-only, 20 Nov): 78 sets, 9 lowered,
-- for 2 lifters; the biggest drop 41.9 kg.
--
-- Idempotent: safe to run twice (the copies are taken only where empty; least() of a lowered value is itself).
-- =====================================================================

alter table public.workout_logs add column if not exists e1rm_comp_v1 numeric;
alter table public.workout_logs add column if not exists e1rm_v1 numeric;
comment on column public.workout_logs.e1rm_comp_v1 is 'e1rm_comp as stored before the tighter estimates of 2026-11-20 (migration-e1rm-v2). History only.';
comment on column public.workout_logs.e1rm_v1 is 'e1rm as stored before the tighter estimates of 2026-11-20 (migration-e1rm-v2). History only.';

-- The estimate under today's rules.
create or replace function public.powa_e1rm_v2(p_weight numeric, p_reps integer, p_rpe numeric)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when p_weight is null or p_weight <= 0 or p_reps is null or p_reps <= 0 or p_rpe is null or p_rpe < 1 or p_rpe > 10 then 0
    else (
      select case when adj <= 0 then p_weight else p_weight / (1 - adj * 0.0333) end
      from (select least(10,
                     (case when p_reps <= 10 then p_reps::numeric else least(12, 10 + (p_reps - 10) / 2.0) end - 1)
                     + (10 - least(10, greatest(6, p_rpe)))) as adj) a
    )
  end
$$;

-- Competition-equivalent: app.js VARIANTS (competition = 1.0).
create or replace function public.powa_variant_mult(p_lift text, p_variant text)
returns numeric language sql immutable set search_path = '' as $$
  select case p_lift
    when 'squat'    then case p_variant when 'Paused' then 1.07 when 'Tempo' then 1.12 when 'Pin' then 1.08 else 1.0 end
    when 'bench'    then case p_variant when 'Paused' then 1.06 when 'Close Grip' then 1.09 when 'Pin Press' then 1.08 when 'Incline' then 1.12 else 1.0 end
    when 'deadlift' then case p_variant when 'Paused' then 1.07 when 'Deficit' then 1.06 when 'RDL' then 1.10 else 1.0 end
    else 1.0 end
$$;
revoke all on function public.powa_e1rm_v2(numeric, integer, numeric) from public, anon;
revoke all on function public.powa_variant_mult(text, text) from public, anon;

-- Keep what was stored, once.
update public.workout_logs set e1rm_comp_v1 = e1rm_comp where e1rm_comp_v1 is null;
update public.workout_logs set e1rm_v1 = e1rm where e1rm_v1 is null;

-- Lower to today's rules (never raise). Main lifts are scaled by their variant; the rest are the plain estimate.
with v as (
  select id,
         round(public.powa_e1rm_v2(weight, reps, rpe), 1) as raw,
         round(public.powa_e1rm_v2(weight, reps, rpe) *
               (case when lift in ('squat', 'bench', 'deadlift') then public.powa_variant_mult(lift, coalesce(variant, 'Competition')) else 1.0 end), 1) as comp
    from public.workout_logs
   where weight > 0 and reps > 0 and rpe between 1 and 10
)
update public.workout_logs w
   set e1rm = least(w.e1rm, v.raw), e1rm_comp = least(w.e1rm_comp, v.comp)
  from v
 where w.id = v.id and (w.e1rm > v.raw or w.e1rm_comp > v.comp);
