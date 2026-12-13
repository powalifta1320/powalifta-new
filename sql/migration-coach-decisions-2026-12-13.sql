-- =====================================================================
-- migration-coach-decisions-2026-12-13.sql — POWALIFTA. The owner's coach-side decisions of 13 Dec 2026
-- (docs/audit-2026-12-09/DECISIONS.md D14, D25, D26/D21). STATUS-check row 110.
-- Tested: test/coach-decisions-sql.test.mjs (PGlite).
--
-- D14 (the owner: "ask coach bro"): when a lifter leaves, the coach decides whether they keep the program.
--   Before: whoever ended the link, trg_programs_release_on_coach_change made the coach's program the lifter's own
--   copy (coach_id := the lifter). Always.
--   Now:
--   profiles.leaver_keeps_program (default true): the coach's standing choice, "When a lifter leaves, they keep my
--     program". It applies when the LIFTER ends the link (leaves, or joins another coach) and when an older app
--     removes a lifter without asking.
--   coach_release_lifter(p_athlete, p_keep): Remove from roster with the coach's answer for this one lifter (the app
--     asks in its confirm sheet). The one-argument version stays as it was (old app builds): the standing choice.
--   programs_release_on_coach_change() (the same trigger): keep → as before, the program becomes the lifter's copy.
--     Don't keep → the coach's program leaves the lifter's slot. What the lifter LOGGED is never removed: their
--     workout_logs (history, e1RM, PRs) aren't touched, and if any set in the program was lifted, the lifted sets
--     (and only those) are kept as the lifter's own past block (program_blocks, lifter_only), named after the
--     program. A program the lifter owns (coach_id = the lifter) is never touched. The answer for one removal is
--     honoured only from the old coach (or an admin) inside coach_release_lifter; anyone else gets the standing choice.
--   my_coach_leaver_keeps(): the lifter's current coach's standing choice (true / false; null with no coach), so
--     the lifter's Leave dialog says what they will keep before they confirm.
--
-- D25 (the owner: "Undo re-opens the request"): Approve, then Undo, puts the lifter's busy-week request back to
--   waiting. The coach's update policy only moves a pending request (schedule_requests_update), so going back goes
--   through reopen_schedule_request(p_id): security definer; only the lifter's current coach, only a request they
--   approved or declined in the last hour; status back to pending (the guard clears decided_at).
--
-- D26 / D21: a program written for an invited lifter (row 105) lands with a start date: the lifter's next training
--   day from their intake (the first of their days after today), else the coming Monday (today when it is Monday);
--   the app uses the same rule (app.js nextTrainingDayISO). powa_next_training_day(p_athlete, p_today) and a trigger
--   on invite_programs when it lands; only a program with no start date of its own. Made only when invite_programs
--   exists: if row 105 runs after this file, run this file again.
--
-- Needs rows 59 (coach_release_lifter), 103 (program_blocks.lifter_only) and the schedule_requests table.
-- One transaction. Idempotent: safe to run twice. Adds a column and functions, no table: row 60 needs no re-run.
-- =====================================================================
begin;

do $$
begin
  if to_regprocedure('public.coach_release_lifter(uuid)') is null or to_regprocedure('public.is_current_coach_of(uuid)') is null then
    raise exception 'Run migration-security-fixes-2026-10-28.sql (STATUS row 59) first. Nothing was changed.';
  end if;
  if to_regprocedure('public.programs_release_on_coach_change()') is null then
    raise exception 'Run migration-security-2026-10-22.sql first (trg_programs_release_on_coach_change). Nothing was changed.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_blocks' and column_name = 'lifter_only') then
    raise exception 'Run migration-review-fixes-2026-12-10.sql (STATUS row 103) first. Nothing was changed.';
  end if;
  if to_regclass('public.schedule_requests') is null then
    raise exception 'Run migration-schedule-requests-2026-10-28.sql first. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- D14. The coach's standing choice.
alter table public.profiles add column if not exists leaver_keeps_program boolean not null default true;

-- Two-factor, as every table's powa_mfa_aal2 policy asks (row 60): these functions skip RLS, so they ask themselves.
create or replace function public.powa_coach_decisions_mfa()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ok boolean;
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then
      raise exception 'aal2_required' using errcode = '42501';
    end if;
  end if;
end;
$$;
revoke all on function public.powa_coach_decisions_mfa() from public, anon, authenticated;

-- Only the sets that were lifted (completed), in their weeks, days and exercises; everything else goes.
-- '[]' when nothing was lifted. Pure.
create or replace function public.powa_logged_only(p_weeks jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(w.v || jsonb_build_object('days', dd.days) order by w.i), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p_weeks) = 'array' then p_weeks else '[]'::jsonb end) with ordinality w(v, i)
    cross join lateral (
      select coalesce(jsonb_agg(d.v || jsonb_build_object('exercises', ee.exs) order by d.i), '[]'::jsonb) as days
        from jsonb_array_elements(case when jsonb_typeof(w.v->'days') = 'array' then w.v->'days' else '[]'::jsonb end) with ordinality d(v, i)
        cross join lateral (
          select coalesce(jsonb_agg(e.v || jsonb_build_object('sets', ss.sets) order by e.i), '[]'::jsonb) as exs
            from jsonb_array_elements(case when jsonb_typeof(d.v->'exercises') = 'array' then d.v->'exercises' else '[]'::jsonb end) with ordinality e(v, i)
            cross join lateral (
              select jsonb_agg(s.v order by s.i) as sets
                from jsonb_array_elements(case when jsonb_typeof(e.v->'sets') = 'array' then e.v->'sets' else '[]'::jsonb end) with ordinality s(v, i)
               where s.v->'completed' = 'true'::jsonb
            ) ss
           where ss.sets is not null
        ) ee
       where jsonb_array_length(ee.exs) > 0
    ) dd
   where jsonb_array_length(dd.days) > 0;
$$;
revoke all on function public.powa_logged_only(jsonb) from public, anon, authenticated;

-- The trigger behind every end of a link (a lifter leaving, joining another coach, a coach removing them).
create or replace function public.programs_release_on_coach_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_keep  boolean;
  v_say   text := coalesce(current_setting('powa.release_keep', true), '');
  v_prog  record;
  v_kept  jsonb;
begin
  if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
    -- The old coach's answer for this one removal (coach_release_lifter's p_keep), honoured only from that coach
    -- or an admin; otherwise the old coach's standing choice; else (no row) keep, as before.
    if v_say in ('on', 'off') and (auth.uid() = old.coach_id or public.is_admin()) then
      v_keep := v_say = 'on';
    else
      select coalesce(p.leaver_keeps_program, true) into v_keep from public.profiles p where p.id = old.coach_id;
      v_keep := coalesce(v_keep, true);
    end if;
    if v_keep then
      -- migration-security-2026-10-22.sql: the program becomes the lifter's own copy.
      update public.programs
         set coach_id = new.id, updated_at = now()
       where athlete_id = new.id
         and coach_id = old.coach_id
         and coach_id <> new.id;         -- already the athlete's own
    else
      -- D14: the coach's program leaves the slot; what was lifted in it stays the lifter's (a past block of the
      -- lifted sets only). The lifter's own program (coach_id = the lifter) is never touched.
      select p.id, p.name, p.weeks, to_jsonb(p) as rowj into v_prog from public.programs p
       where p.athlete_id = new.id and p.coach_id = old.coach_id and p.coach_id <> new.id for update;
      if found then
        v_kept := public.powa_logged_only(v_prog.weeks);
        if jsonb_array_length(v_kept) > 0 then
          insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, stats, started_on, ended_on, lifter_only)
          select new.id, old.coach_id, left(coalesce(nullif(btrim(v_prog.name), ''), 'Program'), 120), v_kept,
                 case when jsonb_typeof(v_prog.rowj->'maxes') = 'object' then v_prog.rowj->'maxes' end,
                 jsonb_build_object('sets', count(s.v), 'done', count(s.v),
                   'sessions', count(distinct (w.v->>'number') || '|' || coalesce(d.v->>'name', ''))),
                 min(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end),
                 coalesce(max(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end), current_date),
                 true
            from jsonb_array_elements(v_kept) w(v)
            cross join lateral jsonb_array_elements(w.v->'days') d(v)
            cross join lateral jsonb_array_elements(d.v->'exercises') e(v)
            cross join lateral jsonb_array_elements(e.v->'sets') s(v);
        end if;
        delete from public.programs where id = v_prog.id;
      end if;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.programs_release_on_coach_change() from public, anon, authenticated;
drop trigger if exists trg_programs_release_on_coach_change on public.profiles;
create trigger trg_programs_release_on_coach_change
  after update of coach_id on public.profiles
  for each row execute function public.programs_release_on_coach_change();

-- Remove from roster, with the coach's answer for this lifter. The one-argument version (row 59) is unchanged.
create or replace function public.coach_release_lifter(p_athlete uuid, p_keep boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  perform public.powa_coach_decisions_mfa();
  if p_athlete is null or not (public.is_current_coach_of(p_athlete) or public.is_admin()) then
    raise exception 'Only this lifter''s coach can take them off the roster' using errcode = '42501';
  end if;
  perform set_config('powa.release_keep', case when p_keep is false then 'off' else 'on' end, true);
  update public.profiles
     set coach_id = null
   where id = p_athlete
     and coach_id is not null;
  perform set_config('powa.release_keep', '', true);
end;
$$;
revoke all on function public.coach_release_lifter(uuid, boolean) from public, anon;
grant execute on function public.coach_release_lifter(uuid, boolean) to authenticated;

-- The lifter's current coach's standing choice: true, false, or null with no coach.
create or replace function public.my_coach_leaver_keeps()
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(c.leaver_keeps_program, true)
    from public.profiles me join public.profiles c on c.id = me.coach_id
   where me.id = auth.uid();
$$;
revoke all on function public.my_coach_leaver_keeps() from public, anon;
grant execute on function public.my_coach_leaver_keeps() to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- D25. Undo after Approve (or Keep the week): the request waits again.
create or replace function public.reopen_schedule_request(p_id uuid)
returns public.schedule_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.schedule_requests;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  perform public.powa_coach_decisions_mfa();
  select * into v_req from public.schedule_requests where id = p_id for update;
  if not found or v_req.coach_id is distinct from auth.uid() or v_req.athlete_id = auth.uid()
     or not public.is_current_coach_of(v_req.athlete_id) then
    raise exception 'not your lifter''s request' using errcode = '42501';
  end if;
  if v_req.status = 'pending' then
    return v_req;                               -- already waiting: nothing to do
  end if;
  if v_req.decided_at is null or v_req.decided_at < now() - interval '1 hour' then
    raise exception 'This answer is over an hour old: message them instead' using errcode = '22023';
  end if;
  update public.schedule_requests set status = 'pending' where id = p_id returning * into v_req;   -- the guard clears decided_at
  return v_req;
end;
$$;
revoke all on function public.reopen_schedule_request(uuid) from public, anon;
grant execute on function public.reopen_schedule_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- D26 / D21. The lifter's next training day: the first of their intake days after p_today (within a week), else the
-- coming Monday (p_today when it is a Monday). The app's nextTrainingDayISO is the same rule.
create or replace function public.powa_next_training_day(p_athlete uuid, p_today date)
returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select min(g.d::date)
       from generate_series(p_today + 1, p_today + 7, interval '1 day') g(d)
      where exists (select 1 from public.intake i
                      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(i.answers->'days') = 'array' then i.answers->'days' else '[]'::jsonb end) dd(v)
                     where i.athlete_id = p_athlete
                       and dd.v = (array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[extract(isodow from g.d)::int])),
    p_today + ((8 - extract(isodow from p_today)::int) % 7));
$$;
revoke all on function public.powa_next_training_day(uuid, date) from public, anon, authenticated;

do $$
begin
  if to_regclass('public.invite_programs') is not null and to_regclass('public.intake') is not null
     and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'starts_on') then
    execute $f$
      create or replace function public.powa_invite_program_landed_start()
      returns trigger language plpgsql security definer set search_path = public, pg_temp as $b$
      begin
        if old.landed_at is null and new.landed_at is not null and new.landed_program is not null and new.landed_athlete is not null then
          update public.programs
             set starts_on = public.powa_next_training_day(new.landed_athlete, current_date)
           where id = new.landed_program and athlete_id = new.landed_athlete and starts_on is null;
        end if;
        return null;
      end $b$
    $f$;
    execute 'revoke all on function public.powa_invite_program_landed_start() from public, anon, authenticated';
    execute 'drop trigger if exists invite_program_landed_start on public.invite_programs';
    execute 'create trigger invite_program_landed_start after update of landed_at on public.invite_programs
               for each row execute function public.powa_invite_program_landed_start()';
  end if;
end $$;

commit;

-- Check (STATUS-check.sql row 110):
--   select column_name from information_schema.columns where table_name = 'profiles' and column_name = 'leaver_keeps_program';
--   select to_regprocedure('public.coach_release_lifter(uuid, boolean)'), to_regprocedure('public.reopen_schedule_request(uuid)');
