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
-- CORRECTED 10 Dec after the independent review (REV-S01, REV-S06, REV-C01; the live database gets the same through
-- migration-review-fixes-2026-12-10.sql): the lifter's program is ALWAYS kept as their past block, logged or not,
-- readable by the lifter only (program_blocks.lifter_only), and nothing is moved until the coach says Send
-- (coach_program_slot answers the question first); coach_give_back_program_slot is the coach's Undo; the lifter is
-- told on their next open (lifter_moved_blocks / lifter_moved_block_seen). The text below the line is the first
-- version's and is kept for history: where it says "whatever was logged" or "removed", read "kept, all of it".
-- ---------------------------------------------------------------------------------------------------------------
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

do $$
begin
  if to_regclass('public.program_blocks') is not null then
    alter table public.program_blocks add column if not exists lifter_only boolean not null default false;
    alter table public.program_blocks add column if not exists moved_by uuid references public.profiles(id) on delete set null;
    alter table public.program_blocks add column if not exists moved_row jsonb;
    alter table public.program_blocks add column if not exists moved_seen_at timestamptz;
    -- The lifter reads every block of theirs; their coach reads every block but the lifter's own kept ones.
    drop policy if exists program_blocks_read on public.program_blocks;
    create policy program_blocks_read on public.program_blocks
      for select to authenticated
      using (athlete_id = (select auth.uid())
             or (not lifter_only
                 and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid()))));
    -- Only these functions set the four columns: a write through the API that names them is refused.
    revoke insert, update on public.program_blocks from anon, authenticated;
    grant insert (id, athlete_id, coach_id, name, weeks, maxes, stats, started_on, ended_on, created_at) on public.program_blocks to authenticated;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_blocks' and column_name = 'import_key') then
      grant insert (import_key) on public.program_blocks to authenticated;
    end if;
  end if;
end $$;

create or replace function public.coach_slot_check(p_athlete uuid)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_ok  boolean;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- Two-factor (row 60) as every table's powa_mfa_aal2 policy has it: these functions skip RLS, so they ask themselves.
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
end;
$$;
revoke all on function public.coach_slot_check(uuid) from public, anon, authenticated;

create or replace function public.coach_program_slot(p_athlete uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_live record;
begin
  perform public.coach_slot_check(p_athlete);
  select p.coach_id, p.name into v_live from public.programs p where p.athlete_id = p_athlete;
  if not found then
    return jsonb_build_object('status', 'free');
  end if;
  if v_live.coach_id = auth.uid() then
    return jsonb_build_object('status', 'mine');
  end if;
  return jsonb_build_object('status', 'lifter_own', 'name', left(coalesce(nullif(btrim(v_live.name), ''), 'Program'), 120));
end;
$$;
revoke all on function public.coach_program_slot(uuid) from public, anon;
grant execute on function public.coach_program_slot(uuid) to authenticated;

create or replace function public.coach_take_program_slot(p_athlete uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := auth.uid();
  v_live  record;
  v_block uuid;
begin
  perform public.coach_slot_check(p_athlete);
  -- to_jsonb(p): programs.maxes and the later columns are read only if they exist.
  select p.id, p.athlete_id, p.coach_id, p.name, p.weeks, to_jsonb(p) as rowj
    into v_live from public.programs p where p.athlete_id = p_athlete for update;
  if not found then
    return jsonb_build_object('status', 'free');
  end if;
  if v_live.coach_id = v_uid then
    return jsonb_build_object('status', 'mine');
  end if;
  -- The lifter's program is never removed without a copy (the owner, 9 Dec: never deleted without them choosing).
  if to_regclass('public.program_blocks') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_blocks' and column_name = 'moved_row') then
    return jsonb_build_object('status', 'needs_archive');
  end if;

  execute $q$
    insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, stats, started_on, ended_on, lifter_only, moved_by, moved_row)
    select $1,
           case when ($2->>'coach_id')::uuid is distinct from $1 then ($2->>'coach_id')::uuid end,   -- the lifter's own: no coach
           left(coalesce(nullif(btrim($2->>'name'), ''), 'Program'), 120), $3,
           case when jsonb_typeof($2->'maxes') = 'object' then $2->'maxes' end,
           jsonb_build_object('sets', count(s.v), 'done', count(s.v) filter (where s.v->'completed' = 'true'::jsonb),
             'sessions', count(distinct (w.v->>'number') || '|' || coalesce(d.v->>'name', '')) filter (where s.v->'completed' = 'true'::jsonb)),
           min(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
             filter (where s.v->'completed' = 'true'::jsonb),
           coalesce(max(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
             filter (where s.v->'completed' = 'true'::jsonb), current_date),
           true, $4, $2 - 'weeks'
      from (select 1) one
      left join jsonb_array_elements(case when jsonb_typeof($3) = 'array' then $3 else '[]'::jsonb end) w(v) on true
      left join lateral jsonb_array_elements(case when jsonb_typeof(w.v->'days') = 'array' then w.v->'days' else '[]'::jsonb end) d(v) on true
      left join lateral jsonb_array_elements(case when jsonb_typeof(d.v->'exercises') = 'array' then d.v->'exercises' else '[]'::jsonb end) e(v) on true
      left join lateral jsonb_array_elements(case when jsonb_typeof(e.v->'sets') = 'array' then e.v->'sets' else '[]'::jsonb end) s(v) on true
    returning id
  $q$ into v_block using p_athlete, v_live.rowj, case when jsonb_typeof(v_live.weeks) = 'array' then v_live.weeks else '[]'::jsonb end, v_uid;

  delete from public.programs where id = v_live.id;
  return jsonb_build_object('status', 'taken', 'block_id', v_block);
end;
$$;
revoke all on function public.coach_take_program_slot(uuid) from public, anon;
grant execute on function public.coach_take_program_slot(uuid) to authenticated;

create or replace function public.coach_give_back_program_slot(p_block uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_b    record;
  v_cur  record;
begin
  select b.id, b.athlete_id, b.weeks, b.moved_by, b.moved_row into v_b from public.program_blocks b where b.id = p_block for update;
  if not found or v_b.moved_row is null then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.coach_slot_check(v_b.athlete_id);
  if v_b.moved_by is distinct from v_uid then
    raise exception 'not your lifter' using errcode = '42501';
  end if;
  select p.id, p.coach_id, p.weeks into v_cur from public.programs p where p.athlete_id = v_b.athlete_id for update;
  if found then
    if v_cur.coach_id is distinct from v_uid then
      return jsonb_build_object('status', 'slot_taken');   -- someone else's program is there now: nothing changes
    end if;
    if jsonb_typeof(v_cur.weeks) = 'array' and jsonb_path_exists(v_cur.weeks,
         '$[*].days[*].exercises[*].sets[*] ? (@.completed == true || @.skipped == true || @.missed == true)', '{}', true) then
      return jsonb_build_object('status', 'logged');       -- the lifter already trained on the coach's program
    end if;
    delete from public.programs where id = v_cur.id;
  end if;
  -- the row as it was; its lifter is the block's own, whatever moved_row says
  insert into public.programs select * from jsonb_populate_record(null::public.programs,
    v_b.moved_row || jsonb_build_object('weeks', v_b.weeks, 'athlete_id', v_b.athlete_id));
  delete from public.program_blocks where id = v_b.id;
  return jsonb_build_object('status', 'restored', 'program_id', v_b.moved_row->>'id');
end;
$$;
revoke all on function public.coach_give_back_program_slot(uuid) from public, anon;
grant execute on function public.coach_give_back_program_slot(uuid) to authenticated;

-- The lifter's own notes: the programs their coach moved to their past blocks that they haven't been told about.
create or replace function public.lifter_moved_blocks()
returns table (id uuid, name text, coach_name text) language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ok boolean;
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then return; end if;
  end if;
  return query
    select b.id, b.name, coalesce(nullif(btrim(c.name), ''), 'Your coach')
      from public.program_blocks b left join public.profiles c on c.id = b.moved_by
     where b.athlete_id = auth.uid() and b.moved_by is not null and b.moved_seen_at is null
     order by b.created_at;
end;
$$;
revoke all on function public.lifter_moved_blocks() from public, anon;
grant execute on function public.lifter_moved_blocks() to authenticated;

create or replace function public.lifter_moved_block_seen(p_block uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ok boolean;
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  update public.program_blocks set moved_seen_at = now()
   where id = p_block and athlete_id = auth.uid() and moved_seen_at is null;
end;
$$;
revoke all on function public.lifter_moved_block_seen(uuid) from public, anon;
grant execute on function public.lifter_moved_block_seen(uuid) to authenticated;

commit;

-- Verify:
--   select has_function_privilege('authenticated', 'public.coach_take_program_slot(uuid)', 'execute');   -- true
--   select has_function_privilege('anon', 'public.coach_take_program_slot(uuid)', 'execute');            -- false
