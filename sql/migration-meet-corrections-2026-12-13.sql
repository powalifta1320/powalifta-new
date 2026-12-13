-- migration-meet-corrections-2026-12-13.sql — POWALIFTA (editable meet attempts, 13 Dec 2026)
--
-- Two things the app now asks of the database:
--
--   1. A self-coached lifter writes their own attempt plan. meets.attempt_plan was the coach's only
--      (meets_attempt_plan_guard, migration-meet-day row 44): a lifter's write was silently put back, so a lifter
--      training alone could not plan an opener, second and third for their own meet. Now: the lifter's coach writes
--      it as before; the lifter writes it on their own meet while they have no coach. A coached lifter still cannot
--      overwrite (or clear) the coach's plan. Nothing else about the guard changes.
--
--   2. A finished meet's results can be corrected, on purpose. A finished meet day locks its attempts (every write
--      raises "this meet is finished"); a mis-tapped good lift or no lift stayed wrong in the lifter's meets. Now
--      correct_meet_day_attempt(day, lifter, lift, n, kg, status) changes one called attempt of a finished day and
--      rewrites that lifter's result (best good lift per discipline and the attempts in the notes) the same way
--      finish_meet_day wrote it. Only the meet day's coach, only for a lifter on their roster right now, only a
--      called attempt (good / no), only within 30 days of the meet, and only a result finish_meet_day wrote
--      (result_meet_id). The app reaches it through an explicit "Edit results" step on the finished board.
--
-- Run any time after migration-meet-day-2026-10-22.sql (row 44). Until it runs the app keeps a lifter's own plan on
-- their device and says so, and a correction after Finish says it needs this update (nothing changes). Idempotent;
-- one transaction. STATUS-check row 104.
begin;

-- 1 ------------------------------------------------------------------------------------
create or replace function public.meet_plan_is_mine(p_athlete uuid) returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$ select p_athlete = auth.uid() and exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is null) $$;
revoke all on function public.meet_plan_is_mine(uuid) from public, anon;
grant execute on function public.meet_plan_is_mine(uuid) to authenticated;

create or replace function public.meets_attempt_plan_guard() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    if new.attempt_plan is not null and not public.meet_is_my_athlete(new.athlete_id) and not public.meet_plan_is_mine(new.athlete_id) then
      new.attempt_plan := null;
    end if;
  elsif new.attempt_plan is distinct from old.attempt_plan
        and not public.meet_is_my_athlete(old.athlete_id) and not public.meet_plan_is_mine(old.athlete_id) then
    new.attempt_plan := old.attempt_plan;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_meets_attempt_plan_guard on public.meets;
create trigger trg_meets_attempt_plan_guard before insert or update on public.meets
  for each row execute function public.meets_attempt_plan_guard();

-- 2 ------------------------------------------------------------------------------------
-- Security definer: a finished day's attempts are locked for the API roles (meet_attempts_guard); who may correct
-- one is checked here. Returns { ok, attempt, meetId, squat, bench, deadlift, made, taken }.
create or replace function public.correct_meet_day_attempt(p_day uuid, p_lifter uuid, p_lift text, p_n int, p_kg numeric, p_status text) returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  d public.meet_days; l public.meet_day_lifters; a public.meet_attempts;
  v_kg numeric; v_sq numeric; v_bp numeric; v_dl numeric; v_taken int; v_made int; v_notes text;
begin
  select * into d from public.meet_days where id = p_day for update;
  if not found or d.coach_id is distinct from auth.uid() then raise exception 'not your meet day' using errcode = '42501'; end if;
  if d.status <> 'done' then raise exception 'the meet is not finished: change it on the board' using errcode = '22023'; end if;
  if d.meet_date < current_date - 30 then raise exception 'results older than 30 days are kept as they are' using errcode = '22023'; end if;
  if p_lift not in ('squat', 'bench', 'deadlift') or p_n not between 1 and 3 or p_status not in ('good', 'no') then
    raise exception 'bad attempt' using errcode = '22023';
  end if;
  v_kg := case when p_kg between 20 and 600 then round(p_kg * 2) / 2 end;
  if v_kg is null then raise exception 'a weight between 20 and 600 kg' using errcode = '22023'; end if;
  select * into l from public.meet_day_lifters where id = p_lifter and meet_day_id = p_day;
  if not found then raise exception 'not on this meet day' using errcode = '22023'; end if;
  if l.athlete_id is not null and not exists (select 1 from public.profiles p where p.id = l.athlete_id and p.coach_id = d.coach_id) then
    raise exception 'not on your roster' using errcode = '42501';
  end if;
  select * into a from public.meet_attempts where lifter_id = p_lifter and lift = p_lift and n = p_n for update;
  if not found or a.status not in ('good', 'no') then raise exception 'only a called attempt is corrected' using errcode = '22023'; end if;
  update public.meet_attempts x set kg = v_kg, status = p_status, changes = least(20, x.changes + 1),
         client_at = (extract(epoch from now()) * 1000)::bigint, updated_by = auth.uid()
   where x.id = a.id returning * into a;
  if l.result_meet_id is null then
    return jsonb_build_object('ok', true, 'attempt', public.meet_attempt_json(a), 'meetId', null);
  end if;
  select max(x.kg) filter (where x.lift = 'squat' and x.status = 'good'),
         max(x.kg) filter (where x.lift = 'bench' and x.status = 'good'),
         max(x.kg) filter (where x.lift = 'deadlift' and x.status = 'good'),
         count(*) filter (where x.status in ('good', 'no')),
         count(*) filter (where x.status = 'good')
    into v_sq, v_bp, v_dl, v_taken, v_made
    from public.meet_attempts x where x.lifter_id = l.id;
  select v_made || ' of ' || v_taken || ' made · ' || string_agg(t.part, ' · ' order by t.o) || ' kg · Meet day board' into v_notes
    from (select case x.lift when 'squat' then 1 when 'bench' then 2 else 3 end as o,
                 initcap(x.lift) || ' ' || string_agg((case when x.status = 'no' then 'x' else '' end) || trim_scale(x.kg)::text, ', ' order by x.n) as part
            from public.meet_attempts x where x.lifter_id = l.id and x.status in ('good', 'no') group by x.lift) t;
  update public.meets m set squat_kg = v_sq, bench_kg = v_bp, deadlift_kg = v_dl, notes = left(v_notes, 500)
   where m.id = l.result_meet_id and m.athlete_id = l.athlete_id and m.status = 'done';
  return jsonb_build_object('ok', true, 'attempt', public.meet_attempt_json(a), 'meetId', l.result_meet_id,
    'squat', v_sq, 'bench', v_bp, 'deadlift', v_dl, 'made', v_made, 'taken', v_taken, 'notes', left(v_notes, 500));
end;
$$;
revoke all on function public.correct_meet_day_attempt(uuid, uuid, text, int, numeric, text) from public, anon;
grant execute on function public.correct_meet_day_attempt(uuid, uuid, text, int, numeric, text) to authenticated;

commit;

-- Check (also STATUS-check row 104):
--   select to_regprocedure('public.correct_meet_day_attempt(uuid, uuid, text, integer, numeric, text)');   -- not null
--   select to_regprocedure('public.meet_plan_is_mine(uuid)');                                              -- not null
