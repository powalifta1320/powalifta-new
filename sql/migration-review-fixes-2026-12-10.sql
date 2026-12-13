-- =====================================================================
-- migration-review-fixes-2026-12-10.sql — POWALIFTA. The independent review of 10 Dec (database, payments,
-- security: REV-S01..S08), for a database that already ran the 9-10 Dec files. Each section names its finding.
-- The original files are corrected too, so a fresh database built from them ends the same as one that runs this.
--
-- Run AFTER every 9-10 Dec migration (content-filter-names, train-like, coach-takes-slot, marketplace-checkout,
-- owner-alerts). Idempotent: safe to run twice. STATUS-check row 103. Tested: test/review-fixes-sql.test.mjs.
-- The app copes before and after it runs (each client change says how).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- REV-S03  A sign-up never fails over a name; real names are not slurs.
-- Before: the profile INSERT that sign-up makes (handle_new_user, from Google / Apple / the form) was refused when
-- the name matched the blocked list, and stems such as fagg*, slut*, nigg* matched surnames ("Federico Faggin",
-- "Irina Slutskaya", "Hans Nigg"), plus Kike (Enrique) and Coon: "Database error saving new user".
-- Now: whole words only, accents dropped first; those slurs are listed in full, never as stems; names, handles and
-- club display names use the name list (Kike and Coon pass there, not in posts or bios); the profile INSERT does
-- not check the name at all (a changed name is checked). Generated from app.js FILTER_BLOCKED / FILTER_NAME_OK /
-- FILTER_PHRASES (test/content-filter-sql.test.mjs checks they match).
-- ---------------------------------------------------------------------
create or replace function public.powa_text_fold(t text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  -- Accents dropped (both cases, one character for one), lower case, number swaps undone (the same reading as app.js
  -- _filterNorm). One character for one, so powa_text_mask can star in place.
  select translate(lower(translate(t, 'àÀáÁâÂãÃäÄåÅāĀăĂąĄçÇćĆĉĈčČďĎđĐèÈéÉêÊëËēĒĕĔėĖęĘěĚĝĜğĞġĠģĢĥĤìÌíÍîÎïÏĩĨīĪĭĬįĮıIĵĴķĶĺĹļĻľĽłŁñÑńŃņŅňŇòÒóÓôÔõÕöÖøØōŌŏŎőŐŕŔřŘśŚŝŜşŞšŠţŢťŤùÙúÚûÛüÜũŨūŪŭŬůŮűŰųŲŵŴýÝÿŸŷŶźŹżŻžŽ', 'aaaaaaaaaaaaaaaaaaccccccccddddeeeeeeeeeeeeeeeeeegggggggghhiiiiiiiiiiiiiiiiiijjkkllllllllnnnnnnnnoooooooooooooooooorrrrssssssssttttuuuuuuuuuuuuuuuuuuuuwwyyyyyyzzzzzz')), '013457@$', 'oieastas');
$fn$;

create or replace function public.powa_text_blocked(t text)
returns boolean
language sql
immutable
set search_path = public
as $fn$
  select coalesce(public.powa_text_fold(t) ~ '\m(?:(?:n+i+g+g+e+r+|n+i+g+g+e+r+s+|n+i+g+g+e+r+i+s+h+|n+i+g+g+a+|n+i+g+g+a+s+|n+i+g+g+a+z+|n+i+g+g+a+h+|n+i+g+g+a+h+s+|n+i+g+g+u+h+|s+a+n+d+n+i+g+g+[a-z]*|n+i+g+a+|n+i+g+a+s+|f+a+g+g+o+t+|f+a+g+g+o+t+s+|f+a+g+g+o+t+r+y+|f+a+g+g+y+|f+a+g+g+i+t+|f+a+g+g+i+t+s+|f+a+g+|f+a+g+s+|r+e+t+a+r+d+[a-z]*|t+r+a+n+n+y+|t+r+a+n+n+i+e+s+|k+i+k+e+|k+i+k+e+s+|s+p+i+c+|s+p+i+c+s+|c+h+i+n+k+|c+h+i+n+k+s+|g+o+o+k+|g+o+o+k+s+|w+e+t+b+a+c+k+[a-z]*|p+a+k+i+|p+a+k+i+s+|r+a+g+h+e+a+d+[a-z]*|t+o+w+e+l+h+e+a+d+[a-z]*|c+o+o+n+|c+o+o+n+s+|b+e+a+n+e+r+[a-z]*|c+u+n+t+|c+u+n+t+s+|c+u+n+t+y+|c+u+n+t+i+n+g+|s+l+u+t+|s+l+u+t+s+|s+l+u+t+t+y+|s+l+u+t+t+i+s+h+|w+h+o+r+e+|w+h+o+r+e+s+|w+h+o+r+e+d+|w+h+o+r+i+n+g+|w+h+o+r+i+s+h+|p+o+r+n+|p+o+r+n+s+|p+o+r+n+o+|p+o+r+n+o+s+|p+o+r+n+h+u+b+|p+o+r+n+s+t+a+r+[a-z]*|p+o+r+n+o+g+r+a+p+h+[a-z]*|n+u+d+e+s+|o+n+l+y+f+a+n+s+|b+l+o+w+j+o+b+[a-z]*|h+a+n+d+j+o+b+[a-z]*|d+i+l+d+o+[a-z]*|c+u+m+|c+u+m+s+h+o+t+[a-z]*|r+a+p+e+|r+a+p+e+d+|r+a+p+e+s+|r+a+p+i+n+g+|r+a+p+i+s+t+|r+a+p+i+s+t+s+|p+e+d+o+|p+e+d+o+s+|p+e+d+o+p+h+i+l+[a-z]*|p+a+e+d+o+|p+a+e+d+o+s+|p+a+e+d+o+p+h+i+l+[a-z]*|m+o+l+e+s+t+[a-z]*|k+y+s+)|k+i+l+l+\s+y+o+u+r+s+e+l+f+|k+i+l+l+\s+u+r+s+e+l+f+|k+i+l+l+\s+y+o+u+r+\s+s+e+l+f+|h+a+n+g+\s+y+o+u+r+s+e+l+f+|n+e+c+k+\s+y+o+u+r+s+e+l+f+|h+e+i+l+\s+h+i+t+l+e+r+|s+i+e+g+\s+h+e+i+l+)\M', false);
$fn$;

-- A name, a handle or a club display name: the same whole words minus the ones that are also real names (app.js
-- FILTER_NAME_OK: Kike, Coon).
create or replace function public.powa_name_blocked(t text)
returns boolean
language sql
immutable
set search_path = public
as $fn$
  select coalesce(public.powa_text_fold(t) ~ '\m(?:(?:n+i+g+g+e+r+|n+i+g+g+e+r+s+|n+i+g+g+e+r+i+s+h+|n+i+g+g+a+|n+i+g+g+a+s+|n+i+g+g+a+z+|n+i+g+g+a+h+|n+i+g+g+a+h+s+|n+i+g+g+u+h+|s+a+n+d+n+i+g+g+[a-z]*|n+i+g+a+|n+i+g+a+s+|f+a+g+g+o+t+|f+a+g+g+o+t+s+|f+a+g+g+o+t+r+y+|f+a+g+g+y+|f+a+g+g+i+t+|f+a+g+g+i+t+s+|f+a+g+|f+a+g+s+|r+e+t+a+r+d+[a-z]*|t+r+a+n+n+y+|t+r+a+n+n+i+e+s+|s+p+i+c+|s+p+i+c+s+|c+h+i+n+k+|c+h+i+n+k+s+|g+o+o+k+|g+o+o+k+s+|w+e+t+b+a+c+k+[a-z]*|p+a+k+i+|p+a+k+i+s+|r+a+g+h+e+a+d+[a-z]*|t+o+w+e+l+h+e+a+d+[a-z]*|b+e+a+n+e+r+[a-z]*|c+u+n+t+|c+u+n+t+s+|c+u+n+t+y+|c+u+n+t+i+n+g+|s+l+u+t+|s+l+u+t+s+|s+l+u+t+t+y+|s+l+u+t+t+i+s+h+|w+h+o+r+e+|w+h+o+r+e+s+|w+h+o+r+e+d+|w+h+o+r+i+n+g+|w+h+o+r+i+s+h+|p+o+r+n+|p+o+r+n+s+|p+o+r+n+o+|p+o+r+n+o+s+|p+o+r+n+h+u+b+|p+o+r+n+s+t+a+r+[a-z]*|p+o+r+n+o+g+r+a+p+h+[a-z]*|n+u+d+e+s+|o+n+l+y+f+a+n+s+|b+l+o+w+j+o+b+[a-z]*|h+a+n+d+j+o+b+[a-z]*|d+i+l+d+o+[a-z]*|c+u+m+|c+u+m+s+h+o+t+[a-z]*|r+a+p+e+|r+a+p+e+d+|r+a+p+e+s+|r+a+p+i+n+g+|r+a+p+i+s+t+|r+a+p+i+s+t+s+|p+e+d+o+|p+e+d+o+s+|p+e+d+o+p+h+i+l+[a-z]*|p+a+e+d+o+|p+a+e+d+o+s+|p+a+e+d+o+p+h+i+l+[a-z]*|m+o+l+e+s+t+[a-z]*|k+y+s+)|k+i+l+l+\s+y+o+u+r+s+e+l+f+|k+i+l+l+\s+u+r+s+e+l+f+|k+i+l+l+\s+y+o+u+r+\s+s+e+l+f+|h+a+n+g+\s+y+o+u+r+s+e+l+f+|n+e+c+k+\s+y+o+u+r+s+e+l+f+|h+e+i+l+\s+h+i+t+l+e+r+|s+i+e+g+\s+h+e+i+l+)\M', false);
$fn$;

create or replace function public.powa_text_mask(t text)
returns text
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  norm text;
  pos  int := 1;
  s    int;
  e    int;
  out_ text := t;
  pat  constant text := '\m(?:f+u+c+k+[a-z]*|m+o+t+h+e+r+f+u+c+k+[a-z]*|f+c+k+|f+c+k+i+n+g+|f+u+k+|f+u+k+s+|f+u+k+i+n+[a-z]*|f+k+i+n+g+|s+h+i+t+[a-z]*|b+u+l+l+s+h+i+t+[a-z]*|s+h+i+t+e+|b+i+t+c+h+[a-z]*|b+a+s+t+a+r+d+[a-z]*|a+s+s+h+o+l+e+[a-z]*|a+r+s+e+h+o+l+e+[a-z]*|d+i+c+k+|d+i+c+k+s+|d+i+c+k+h+e+a+d+[a-z]*|p+i+s+s+|p+i+s+s+e+d+|w+a+n+k+[a-z]*|t+w+a+t+[a-z]*|b+o+l+l+o+c+k+s+|p+r+i+c+k+|p+r+i+c+k+s+|p+u+s+s+y+|p+u+s+s+i+e+s+|t+i+t+s+|t+i+t+t+i+e+s+|c+o+c+k+|c+o+c+k+s+)\M';
begin
  if t is null or t = '' then return t; end if;
  -- The same normalising as powa_text_blocked (powa_text_fold: accents dropped, lower case, number swaps undone); one
  -- character for one, so a match's place is its place in the original text.
  norm := public.powa_text_fold(t);
  if char_length(norm) <> char_length(t) then return t; end if;
  loop
    s := regexp_instr(norm, pat, pos, 1, 0);
    exit when s = 0;
    e := regexp_instr(norm, pat, pos, 1, 1);
    out_ := overlay(out_ placing repeat('*', e - s - 1) from s + 1 for e - s - 1);
    pos := e;
  end loop;
  return out_;
end;
$fn$;

-- Blocked words in a handle or a changed name: refused (the name list: whole words, real names pass). Never on the
-- INSERT that sign-up makes: the sign-up trigger copies the name Google, Apple or the form gave, and a refusal there
-- fails the whole sign-up ("Database error saving new user"; review 10 Dec, REV-S03). Swearing in a bio: starred.
create or replace function public.powa_profile_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if tg_op = 'UPDATE' and new.name is distinct from old.name and public.powa_name_blocked(new.name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_name_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_name_blocked(new.tiktok)
     or (tg_op = 'INSERT' or new.bio is distinct from old.bio) and public.powa_text_blocked(new.bio) then
    raise exception 'content_blocked' using errcode = 'check_violation',
      hint = 'That has a word we don''t allow on POWALIFTA. Please change it.';
  end if;
  if tg_op = 'INSERT' or new.bio is distinct from old.bio then
    new.bio := public.powa_text_mask(new.bio);
  end if;
  return new;
end;
$fn$;

create or replace function public.powa_club_member_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) and public.powa_name_blocked(new.display_name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_name_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_name_blocked(new.tiktok) then
    raise exception 'content_blocked' using errcode = 'check_violation',
      hint = 'That has a word we don''t allow on POWALIFTA. Please change it.';
  end if;
  return new;
end;
$fn$;


-- (the triggers already call these functions by name: nothing to re-create)

-- ---------------------------------------------------------------------
-- REV-S01 + REV-S06 (+ REV-C01)  A lifter's own program is never deleted without a copy, never shown to the new
-- coach, and an Undo gives it back.
-- Before: coach_take_program_slot (migration-coach-takes-slot-2026-12-10.sql) deleted the lifter's own program with
-- no copy when nothing in it was logged, and the app called it on the coach's first save without asking anyone; when
-- something was logged, the copy went to program_blocks where the new coach could read all of it (a bought program
-- too); the template Undo then deleted the coach's program and left the lifter with none.
-- Now:
--   program_blocks gets four columns: lifter_only (only the lifter reads the block: the read policy below), moved_by
--   (the coach whose program took the slot), moved_row (the program row as it was, without its weeks, so it can be
--   put back exactly) and moved_seen_at (the lifter has been told).
--   coach_program_slot(p_athlete): what is in the lifter's slot, for the coach's question, moving nothing:
--     { status: 'free' | 'mine' | 'lifter_own', name? }  (only the program's name, never its contents).
--   coach_take_program_slot(p_athlete): ALWAYS keeps the lifter's program as their past block (logged or not),
--     lifter_only, then frees the slot. Without program_blocks it moves nothing ('needs_archive').
--     The app calls it only after the coach said Send in its own sheet.
--   coach_give_back_program_slot(p_block): the coach's Undo: their program leaves the slot (only if it is theirs and
--     nothing was logged in it) and the lifter's own program goes back exactly as it was; the kept block goes.
--   lifter_moved_blocks() / lifter_moved_block_seen(p_block): the lifter's note on their next open ("Your coach Nina
--     sent you a program. Your own program 'Base' is in your past blocks."), once.
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- REV-S07  A test-mode order is marked as a test: no payout owed, not counted as a sale.
-- ls-marketplace-webhook writes test_mode = true on a tester's test-mode order (while LS_ALLOW_TEST is set); admin
-- Payouts, the analytics and the coach's earnings leave those rows out, and sold_count is not raised for them.
-- REV-S08  A refund after the payout keeps that it was paid: refunded_at is set, paid_at stays, and admin Payouts
-- shows it as money to recover instead of dropping it from the totals.
-- ---------------------------------------------------------------------
alter table public.program_sales add column if not exists test_mode boolean not null default false;
alter table public.program_sales add column if not exists refunded_at timestamptz;

-- ---------------------------------------------------------------------
-- REV-S02  A buyer (or a coach) reads what a receipt needs, never the lifter's payout or the platform's fee.
-- Before: program_sales kept Supabase's table-wide SELECT, so a buyer of a "Train like" program read
-- lifter_payout_cents / amount_cents = the lifter's private share. Now authenticated reads only the columns below
-- (an allow-list, so a column added later stays private until named here); anon reads nothing; the admin reads every
-- column through admin_sales() (security definer, admins only). Policies are unchanged (who reads which ROWS).
-- The app selects named columns (db.js SALE_COLS); before this runs it still reads as before.
-- ---------------------------------------------------------------------
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'program_sales'
     and column_name in ('id', 'marketplace_program_id', 'buyer_id', 'coach_id', 'amount_cents', 'coach_payout_cents', 'payout_status',
                         'paid_at', 'ls_order_id', 'created_at', 'seller', 'featured_lifter_id', 'test_mode', 'refunded_at',
                         'provider', 'store_fee_bps', 'store_fee_cents');
  execute 'revoke select on public.program_sales from anon, authenticated';
  execute format('grant select (%s) on public.program_sales to authenticated', cols);
end $$;

create or replace function public.admin_sales()
returns setof public.program_sales language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ok boolean;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  return query select * from public.program_sales order by created_at desc;
end;
$$;
revoke all on function public.admin_sales() from public, anon;
grant execute on function public.admin_sales() to authenticated;

-- ---------------------------------------------------------------------
-- REV-S05  marketplace_programs: the public columns by name. migration-security-2026-10-20.sql granted "every column
-- but program_payload" from the live list, so running it again after the Train like file handed anon the lifter's
-- share (lifter_share_pct). That file now grants this same allow-list; this re-asserts it here.
-- ---------------------------------------------------------------------
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'marketplace_programs'
     and column_name in ('id', 'coach_id', 'title', 'description', 'tier', 'price_cents', 'week_count', 'status', 'ls_product_id',
                         'ls_variant_id', 'ls_checkout_url', 'sold_count', 'category', 'reference_1rms', 'created_at', 'updated_at',
                         'ls_test_mode', 'ls_price_cents', 'seller', 'featured_lifter_id', 'apple_product_id');
  execute 'revoke select on public.marketplace_programs from anon, authenticated';
  execute format('grant select (%s) on public.marketplace_programs to anon, authenticated', cols);
end $$;

-- ---------------------------------------------------------------------
-- Suspected in the review ("older logs with a stored e1RM but no RPE"): confirmed from the code. app.js counted
-- such a set at its stored estimate (_logE1), powa_board_total counted it as 0, so a lifter whose best (or only)
-- squat, bench or deadlift was logged without an RPE had "Publish to leaderboard" refused. Now both count it at RPE 10
-- (the lowest estimate its weight and reps allow), never above its stored estimate.
-- Only where migration-leaderboard-truth-2026-12-09.sql has run (powa_e1rm_v2 exists).
-- ---------------------------------------------------------------------
do $do$
begin
  if to_regprocedure('public.powa_e1rm_v2(numeric,integer,numeric)') is not null then
    execute $ddl$
create or replace function public.powa_board_total(p_user uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when count(*) = 3 and min(best) > 0 then sum(best) else 0 end
    from (
      select l.lift,
             max(case when l.rpe between 1 and 10 then public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, l.rpe::numeric)
                      when coalesce(l.e1rm_comp, 0) > 0 then least(l.e1rm_comp::numeric, public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, 10))
                      else public.powa_e1rm_v2(l.weight::numeric, l.reps::integer, 10) end) as best
        from public.workout_logs l
       where l.athlete_id = p_user
         and l.lift in ('squat', 'bench', 'deadlift')
         and coalesce(nullif(l.variant, ''), 'Competition') = 'Competition'
       group by l.lift
    ) b
$$;
    $ddl$;
    execute 'revoke all on function public.powa_board_total(uuid) from public, anon, authenticated';
  end if;
end $do$;

-- The new foreign key gets its index (STATUS row 73; added live on 13 Dec).
create index if not exists program_blocks_moved_by_idx on public.program_blocks (moved_by);

commit;

-- Check: run sql/STATUS-check.sql, row 103 says true.
