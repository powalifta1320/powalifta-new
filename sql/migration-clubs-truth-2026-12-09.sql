-- =====================================================================
-- migration-clubs-truth-2026-12-09.sql — POWALIFTA. Club boards and club posts show only lifts the member's own log
-- backs up (audit 9 Dec, TRUTH-04: a member with no sets set their board row to squat 400 / bench 300 / deadlift 400,
-- DOTS 690, and posted a "PR" of 600 kg x 3; the Terms promise no fake lifts).
--
-- The app works out each member's shared stats row (clubs.js myClubStats) and their posts from their own sets. The
-- database now checks both against workout_logs, with today's estimate (powa_e1rm_v2 x the variant multiplier,
-- = app.js calcCompE1RM; both live since migration-e1rm-v2-2026-11-20.sql and repeated here):
--
-- club_members (the boards): every number is held to what the log shows, never raised.
--   squat_kg / bench_kg / deadlift_kg  at most the best estimate of that lift (variations scaled, as the app does)
--   total_kg                           at most those three added up, and none until all three are there (WALK-01);
--                                      dots: worked out here (latest weigh-in, sex), 0 without a total
--   bodyweight_kg                      the latest weigh-in
--   week_sessions / week_tonnage_kg / week_hard_sets (RPE 7+)   at most the log's count for that week
--   week_prs                           at most the main lifts trained that week
--   week_points                        at most that week's ceiling (10 a session up to 5, 1 a hard set up to 30,
--                                      15 a main lift trained), = clubs.js POINTS
--   season_points / prev_season_points at most the sum of those ceilings over the season (8 weeks from 5 Jan 2026)
--   improve_pct                        not checked (it compares two of the lifter's own estimates; listed in the notes)
--   An honest row (what the app sends) is never changed: every limit is an upper bound the app's own numbers sit
--   under (the app keeps an estimate stored at the time when it is lower). A number above it comes down to it.
-- club_posts: a set or PR post must be a set in the poster's log (same lift, weight within 0.05 kg, same reps, same
--   RPE); its e1RM is at most that set's estimate; a "PR" that an earlier logged set of the lift beats is posted as a
--   plain set. A session post must match a day in the log with at least that many sets and that tonnage. A note
--   carries no numbers. Anything else is refused: post_unbacked.
--
-- What changes for real users: nothing for anyone using the app. A row or post written straight to the API with
-- lifts the log doesn't show is corrected or refused. The app copes before this runs.
-- Needs: the club migrations (rows 8-10, 15). Idempotent. Tested: test/clubs-truth-sql.test.mjs.
-- =====================================================================
begin;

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

-- DOTS, as app.js dotsScore (identical to migration-leaderboard-truth-2026-12-09.sql).
create or replace function public.powa_dots(p_total numeric, p_bw numeric, p_sex text)
returns numeric language sql immutable set search_path = '' as $$
  select case when p_total is null or p_total <= 0 or p_bw is null or p_bw <= 0 then 0 else (
    select case when d = 0 then 0 else round(500 / d * p_total, 2) end
      from (select case when p_sex = 'female'
                     then -0.0000010706 * b^4 + 0.0005158568 * b^3 - 0.1126655495 * b^2 + 13.6175032 * b - 57.96288
                     else -0.000001093 * b^4 + 0.0007391293 * b^3 - 0.1918759221 * b^2 + 24.0900756 * b - 307.75076 end as d
              from (select least(greatest(p_bw, 40), case when p_sex = 'female' then 150 else 210 end)::numeric as b) x) y
  ) end
$$;
revoke all on function public.powa_dots(numeric, numeric, text) from public, anon;

-- A set's competition-equivalent estimate (app.js calcCompE1RM).
create or replace function public.powa_log_comp(p_lift text, p_variant text, p_weight numeric, p_reps integer, p_rpe numeric)
returns numeric language sql immutable set search_path = '' as $$
  select public.powa_e1rm_v2(p_weight, p_reps, p_rpe)
       * case when p_lift in ('squat', 'bench', 'deadlift') then public.powa_variant_mult(p_lift, coalesce(nullif(p_variant, ''), 'Competition')) else 1.0 end
$$;
revoke all on function public.powa_log_comp(text, text, numeric, integer, numeric) from public, anon;

-- The most a week's points can be, from the log (clubs.js POINTS: 10 a session up to 5, 1 a hard set up to 30, 15 a PR,
-- and a PR needs the lift trained that week).
create or replace function public.powa_club_week_cap(p_user uuid, p_week date)
returns integer language sql stable security definer set search_path = '' as $$
  select (least(count(distinct l.date), 5) * 10
        + least(count(*) filter (where l.rpe >= 7 and l.weight > 0), 30)
        + 15 * count(distinct l.lift) filter (where l.lift in ('squat', 'bench', 'deadlift')))::integer
    from public.workout_logs l
   where l.athlete_id = p_user and l.date >= p_week and l.date < p_week + 7 and coalesce(l.lift, '') <> 'cardio'
$$;
revoke all on function public.powa_club_week_cap(uuid, date) from public, anon, authenticated;

create or replace function public.powa_club_season_cap(p_user uuid, p_season int, p_upto date)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(public.powa_club_week_cap(p_user, w.wk)), 0)::integer
    from (select (date '2026-01-05' + ((p_season - 1) * 56 + i * 7))::date as wk from generate_series(0, 7) i) w
   where p_season >= 1 and (p_upto is null or w.wk <= p_upto)
$$;
revoke all on function public.powa_club_season_cap(uuid, int, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. The boards: club_members' shared stats row
create or replace function public.guard_club_member_stats()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sq numeric; v_bn numeric; v_dl numeric; v_bw numeric;
  v_sess int; v_ton numeric; v_hard int; v_lifts int;
  cap_ numeric;
begin
  select max(public.powa_log_comp(l.lift, l.variant, l.weight::numeric, l.reps::integer, l.rpe::numeric)) filter (where l.lift = 'squat'),
         max(public.powa_log_comp(l.lift, l.variant, l.weight::numeric, l.reps::integer, l.rpe::numeric)) filter (where l.lift = 'bench'),
         max(public.powa_log_comp(l.lift, l.variant, l.weight::numeric, l.reps::integer, l.rpe::numeric)) filter (where l.lift = 'deadlift')
    into v_sq, v_bn, v_dl
    from public.workout_logs l
   where l.athlete_id = new.user_id and l.lift in ('squat', 'bench', 'deadlift');
  v_sq := coalesce(v_sq, 0); v_bn := coalesce(v_bn, 0); v_dl := coalesce(v_dl, 0);

  -- A number above the log comes down to it (+0.5 kg of rounding); a null stays null; nothing is raised.
  if new.squat_kg    > v_sq + 0.5 then new.squat_kg    := round(v_sq, 1); end if;
  if new.bench_kg    > v_bn + 0.5 then new.bench_kg    := round(v_bn, 1); end if;
  if new.deadlift_kg > v_dl + 0.5 then new.deadlift_kg := round(v_dl, 1); end if;
  cap_ := coalesce(new.squat_kg, 0) + coalesce(new.bench_kg, 0) + coalesce(new.deadlift_kg, 0);
  if new.total_kg > least(v_sq + v_bn + v_dl, cap_) + 0.5 then new.total_kg := round(least(v_sq + v_bn + v_dl, cap_), 1); end if;
  -- A total is all three lifts (app.js currentTotal): with one of them missing there is no total, so no DOTS either.
  if not (coalesce(new.squat_kg, 0) > 0 and coalesce(new.bench_kg, 0) > 0 and coalesce(new.deadlift_kg, 0) > 0) then
    new.total_kg := null;
  end if;

  select b.weight into v_bw from public.bodyweight b
   where b.athlete_id = new.user_id and b.weight > 0 order by b.date desc, b.weight desc limit 1;
  if v_bw is not null and new.bodyweight_kg is not null then new.bodyweight_kg := round(v_bw::numeric, 1); end if;
  if new.dots is not null then
    new.dots := case when new.total_kg > 0 and new.bodyweight_kg > 0
                     then least(new.dots, round(public.powa_dots(new.total_kg, new.bodyweight_kg, new.sex), 1) + 0.5)
                     else 0 end;
  end if;

  if new.week_start is not null then
    select 0, 0,
           count(*) filter (where l.rpe >= 7 and l.weight > 0),
           count(distinct l.lift) filter (where l.lift in ('squat', 'bench', 'deadlift'))
      into v_sess, v_ton, v_hard, v_lifts
      from public.workout_logs l
     where l.athlete_id = new.user_id and l.date >= new.week_start and l.date < new.week_start + 7 and coalesce(l.lift, '') <> 'cardio';
    -- week_sessions and tonnage count every set the app does (cardio too: clubs.js myClubStats), so count again.
    select count(distinct l.date), coalesce(sum(coalesce(l.weight, 0) * coalesce(l.reps, 0)), 0) into v_sess, v_ton
      from public.workout_logs l
     where l.athlete_id = new.user_id and l.date >= new.week_start;
    new.week_sessions   := least(coalesce(new.week_sessions, 0), v_sess);
    new.week_tonnage_kg := least(coalesce(new.week_tonnage_kg, 0), ceil(v_ton));
    if new.week_hard_sets is not null then new.week_hard_sets := least(new.week_hard_sets, v_hard); end if;
    if new.week_prs is not null then new.week_prs := least(new.week_prs, v_lifts); end if;
    if new.week_points is not null then new.week_points := least(new.week_points, public.powa_club_week_cap(new.user_id, new.week_start)); end if;
    if new.season_points is not null and new.season_id is not null then
      new.season_points := least(new.season_points, public.powa_club_season_cap(new.user_id, new.season_id, new.week_start));
    end if;
    if new.prev_season_points is not null and new.season_id is not null then
      new.prev_season_points := least(new.prev_season_points, public.powa_club_season_cap(new.user_id, new.season_id - 1, null));
    end if;
  else
    new.week_sessions := 0; new.week_tonnage_kg := 0;
    new.week_hard_sets := null; new.week_prs := null; new.week_points := null;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_club_member_stats() from public, anon, authenticated;

drop trigger if exists trg_guard_club_member_stats on public.club_members;
create trigger trg_guard_club_member_stats
  before insert or update on public.club_members
  for each row execute function public.guard_club_member_stats();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Club posts
create or replace function public.guard_club_post_lifts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_log record;
  v_better boolean;
begin
  if new.kind = 'note' then
    new.lift := null; new.weight_kg := null; new.reps := null; new.rpe := null; new.e1rm_kg := null;
    new.sets_count := null; new.tonnage_kg := null;
    return new;
  end if;

  if new.kind = 'session' then
    new.weight_kg := null; new.reps := null; new.rpe := null; new.e1rm_kg := null;
    if not exists (
      select 1 from public.workout_logs l where l.athlete_id = new.user_id
       group by l.date
      having count(*) >= coalesce(new.sets_count, 0)
         and coalesce(sum(coalesce(l.weight, 0) * coalesce(l.reps, 0)), 0) >= coalesce(new.tonnage_kg, 0) - 1) then
      raise exception 'post_unbacked: no day in your log has that session' using errcode = 'check_violation',
        hint = 'Share a session from your log.';
    end if;
    return new;
  end if;

  -- 'set' or 'pr': one set from the poster's own log, the best-estimating one if several match.
  new.sets_count := null; new.tonnage_kg := null;
  select l.lift, l.variant, l.date, public.powa_log_comp(l.lift, l.variant, l.weight::numeric, l.reps::integer, l.rpe::numeric) as comp
    into v_log
    from public.workout_logs l
   where l.athlete_id = new.user_id
     and new.weight_kg is not null and new.reps is not null
     and abs(l.weight - new.weight_kg) <= 0.05 and l.reps = new.reps
     and (new.rpe is null or abs(coalesce(l.rpe, 0) - new.rpe) <= 0.05)
     and (new.lift is null or new.lift = 'other' or l.lift = new.lift)
   order by 4 desc
   limit 1;
  if not found then
    raise exception 'post_unbacked: that set is not in your log' using errcode = 'check_violation',
      hint = 'Share a set from your log.';
  end if;
  if new.e1rm_kg is not null and new.e1rm_kg > round(v_log.comp, 1) + 0.5 then
    new.e1rm_kg := round(v_log.comp, 1);
  end if;
  if new.kind = 'pr' then
    -- A PR is set on the competition lift, and nothing logged on an earlier day beats it (app.js _prCounts).
    select exists (
      select 1 from public.workout_logs l
       where l.athlete_id = new.user_id and l.lift = v_log.lift and l.date < v_log.date
         and coalesce(nullif(l.variant, ''), 'Competition') = 'Competition'
         and public.powa_log_comp(l.lift, l.variant, l.weight::numeric, l.reps::integer, l.rpe::numeric) >= v_log.comp + 0.5)
      into v_better;
    if v_better or (v_log.lift in ('squat', 'bench', 'deadlift') and coalesce(nullif(v_log.variant, ''), 'Competition') <> 'Competition') then
      new.kind := 'set';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_club_post_lifts() from public, anon, authenticated;

drop trigger if exists trg_guard_club_post_lifts on public.club_posts;
create trigger trg_guard_club_post_lifts
  before insert or update of kind, lift, weight_kg, reps, rpe, e1rm_kg, sets_count, tonnage_kg on public.club_posts
  for each row execute function public.guard_club_post_lifts();

commit;

-- Check (expect true, true):
--   select exists (select 1 from pg_trigger where tgname = 'trg_guard_club_member_stats'),
--          exists (select 1 from pg_trigger where tgname = 'trg_guard_club_post_lifts');
