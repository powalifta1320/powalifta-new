-- =====================================================================
-- migration-coach-takes-slot-2026-12-10.sql — POWALIFTA. A coach can give a program to a lifter who already has
-- one of their own (QA walk 2, 10 Dec: WALK2-F1).
--
-- programs.athlete_id is unique: a lifter has one program. A lifter's own program (one they built, picked from the
-- shelf, bought, kept when they left a coach, or the training log of sessions logged without a program) is a row with
-- coach_id = the lifter. Their coach can't see that row (programs_coach_live needs coach_id = the coach), so the
-- coach's save inserted a second row and was refused: 409 duplicate key "programs_athlete_id_key". Template apply
-- said "1 failed"; the desk said "Saved" while nothing reached the lifter.
--
-- coach_take_program_slot(p_athlete) makes room, for the caller's own lifter only (profiles.coach_id = the token's
-- user): when the lifter's one program is not the caller's, whatever was logged in it is kept as a past block in
-- program_blocks (the same thing the app's archiveProgramIfTrained does, and push_group_programs' replace), then that
-- row is removed. The coach's save then inserts. Logged sets in workout_logs are never touched. Nothing else: it
-- never touches a program the caller already coaches, never another coach's lifter, never reads or returns the
-- program's contents. Without program_blocks (migration-blocks not run) a program with anything logged in it is left
-- as it is ('needs_archive'): logged training is never dropped.
--
-- Returns jsonb: { status: 'free' | 'mine' | 'taken' | 'needs_archive', block_id? }.
-- The app (db.js upsertProgram) calls it only after the duplicate-key refusal, and before this runs it tells the coach
-- the truth instead of "Saved". No new table, no policy change (no powa_mfa_aal2 re-run needed). Idempotent.
-- Tested: test/coach-takes-slot-sql.test.mjs.
-- =====================================================================
begin;

create or replace function public.coach_take_program_slot(p_athlete uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_ok   boolean;
  v_live record;
  v_block uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- Two-factor (row 60) as every table's powa_mfa_aal2 policy has it: this function skips RLS, so it asks itself.
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then
      raise exception 'aal2_required' using errcode = '42501';
    end if;
  end if;
  -- Only the lifter's current coach (never the lifter themselves, never anyone else).
  if p_athlete is null or p_athlete = v_uid
     or not exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id = v_uid) then
    raise exception 'not your lifter' using errcode = '42501';
  end if;

  -- to_jsonb(p)->'maxes': programs.maxes only exists once migration-blocks has run.
  select p.id, p.athlete_id, p.coach_id, p.name, p.weeks, to_jsonb(p)->'maxes' as maxes
    into v_live from public.programs p where p.athlete_id = p_athlete for update;
  if not found then
    return jsonb_build_object('status', 'free');
  end if;
  if v_live.coach_id = v_uid then
    return jsonb_build_object('status', 'mine');
  end if;

  if jsonb_typeof(v_live.weeks) = 'array' and jsonb_path_exists(v_live.weeks,
       '$[*].days[*].exercises[*].sets[*] ? (@.completed == true || @.skipped == true || @.missed == true)', '{}', true) then
    if to_regclass('public.program_blocks') is null then
      return jsonb_build_object('status', 'needs_archive');
    end if;
    insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, stats, started_on, ended_on)
    select p_athlete,
           case when v_live.coach_id is distinct from p_athlete then v_live.coach_id end,   -- the lifter's own: no coach
           left(coalesce(nullif(btrim(v_live.name), ''), 'Block'), 120), v_live.weeks,
           case when jsonb_typeof(v_live.maxes) = 'object' then v_live.maxes end,
           jsonb_build_object('sets', count(s.v), 'done', count(s.v) filter (where s.v->'completed' = 'true'::jsonb),
             'sessions', count(distinct (w.v->>'number') || '|' || coalesce(d.v->>'name', '')) filter (where s.v->'completed' = 'true'::jsonb)),
           min(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
             filter (where s.v->'completed' = 'true'::jsonb),
           max(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
             filter (where s.v->'completed' = 'true'::jsonb)
      from jsonb_array_elements(v_live.weeks) w(v)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(w.v->'days') = 'array' then w.v->'days' else '[]'::jsonb end) d(v)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.v->'exercises') = 'array' then d.v->'exercises' else '[]'::jsonb end) e(v)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(e.v->'sets') = 'array' then e.v->'sets' else '[]'::jsonb end) s(v)
    returning id into v_block;
  end if;

  delete from public.programs where id = v_live.id;
  return jsonb_build_object('status', 'taken', 'block_id', v_block);
end;
$$;

revoke all on function public.coach_take_program_slot(uuid) from public, anon;
grant execute on function public.coach_take_program_slot(uuid) to authenticated;

commit;

-- Verify:
--   select has_function_privilege('authenticated', 'public.coach_take_program_slot(uuid)', 'execute');   -- true
--   select has_function_privilege('anon', 'public.coach_take_program_slot(uuid)', 'execute');            -- false
