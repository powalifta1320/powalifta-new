-- =====================================================================
-- migration-invite-program-2026-12-13.sql — POWALIFTA. A program written for a lifter who hasn't joined yet
-- (audit 9 Dec, WIDE-C05). STATUS-check row 105. Tested: test/invite-program-sql.test.mjs (PGlite).
--
-- Before: a coach could write nothing for a lifter until they signed up, which is exactly when an established coach
-- wants to prepare (moving 15 clients meant waiting for each one before writing a line).
-- Now: the coach writes a program against an invite they sent (the same builder, the same saves), and the program
-- becomes the lifter's own program in the same transaction that links them to the coach.
--
--   invite_programs: one draft per invite code (code is the key). The coach's own rows only: they read, write and
--     delete them (RLS, (select auth.uid())); writing needs the invite to be theirs, unused and still live
--     (powa_invite_live, the join page's 60 days). The lifter never reads a draft: not before joining, not after
--     (they get it as their program). lifter_name is the coach's own label ("Sam"), never shown to anyone else.
--     The landed_* / *_seen_at columns are written only by the functions below (column grants).
--   powa_invite_program_hand_over(): AFTER UPDATE OF used ON invites, when an invite goes from unused to used.
--     claim_invite (sign-up with the code, or typing it on the Coach tab) links the lifter and then marks the code
--     used, all in one transaction, as the lifter (auth.uid()). The trigger acts only when: the caller is signed in,
--     is not the coach, is now linked to that invite's coach (profiles.coach_id), and the draft hasn't landed
--     (landed_at, under a row lock): so exactly once, and only for the lifter who used that code. A coach marking
--     their own invite used, the service role or an admin moves nothing.
--     The lifter's own program is never overwritten: it is kept as their past block, theirs only (lifter_only,
--     moved_by, moved_row: the rule of migration-review-fixes-2026-12-10.sql, REV-S01), then the draft goes in as
--     their program. The block's own "your coach moved your program" note is marked seen: the lifter's note below
--     says both things at once. It never raises: a hand-over that fails leaves the join as it was and the draft
--     unlanded (a warning in the log); the coach then writes for the lifter as for anyone on the roster.
--   invite_programs_on_invite_delete: deleting (revoking) an invite deletes its draft, unless it already landed.
--     An expired invite's draft can't be written, never hands over, and the app deletes it on the coach's next open.
--   lifter_invite_programs() / invite_program_seen(code): the lifter's note on first open ("Your coach Nina wrote
--     you a program: Base block"), once; the coach's note that it landed ("Sam joined and has your program"), once.
--     The row goes when both have been told.
--
-- Seats are unchanged: a draft holds nothing; the invite holds the seat as before.
-- Needs rows 72 (powa_invite_live) and 103 (program_blocks.moved_row). Idempotent: safe to run twice.
-- ADDS A TABLE: run migration-mfa-aal2-2026-10-28.sql again afterwards (its powa_mfa_aal2 policy on every table;
-- STATUS row 60 reads false until then).
-- =====================================================================
begin;

do $$
begin
  if to_regprocedure('public.powa_invite_live(timestamptz)') is null then
    raise exception 'Run migration-invite-age-2026-12-09.sql (STATUS row 72) first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_blocks' and column_name = 'moved_row') then
    raise exception 'Run migration-review-fixes-2026-12-10.sql (STATUS row 103) first';
  end if;
end $$;

create table if not exists public.invite_programs (
  code           text primary key,
  coach_id       uuid not null references public.profiles(id) on delete cascade,
  lifter_name    text not null default '' check (char_length(lifter_name) <= 80),
  name           text not null default 'Program' check (char_length(name) <= 200),
  weeks          jsonb not null default '[]'::jsonb check (jsonb_typeof(weeks) = 'array' and pg_column_size(weeks) < 2000000),
  maxes          jsonb,
  set_fields     jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  landed_athlete uuid references public.profiles(id) on delete set null,
  landed_program uuid,
  landed_kept    text,
  landed_at      timestamptz,
  coach_seen_at  timestamptz,
  lifter_seen_at timestamptz
);
create index if not exists invite_programs_coach_idx on public.invite_programs (coach_id);
create index if not exists invite_programs_landed_idx on public.invite_programs (landed_athlete);

alter table public.invite_programs enable row level security;

drop policy if exists invite_programs_select on public.invite_programs;
create policy invite_programs_select on public.invite_programs
  for select to authenticated
  using (coach_id = (select auth.uid()));

drop policy if exists invite_programs_insert on public.invite_programs;
create policy invite_programs_insert on public.invite_programs
  for insert to authenticated
  with check (coach_id = (select auth.uid())
              and exists (select 1 from public.invites i
                           where i.code = invite_programs.code and i.coach_id = (select auth.uid())
                             and not coalesce(i.used, false) and public.powa_invite_live(i.created_at)));

drop policy if exists invite_programs_update on public.invite_programs;
create policy invite_programs_update on public.invite_programs
  for update to authenticated
  using (coach_id = (select auth.uid()) and landed_at is null)
  with check (coach_id = (select auth.uid()) and landed_at is null
              and exists (select 1 from public.invites i
                           where i.code = invite_programs.code and i.coach_id = (select auth.uid())
                             and not coalesce(i.used, false) and public.powa_invite_live(i.created_at)));

drop policy if exists invite_programs_delete on public.invite_programs;
create policy invite_programs_delete on public.invite_programs
  for delete to authenticated
  using (coach_id = (select auth.uid()));

-- Column by column: the coach writes the program, never when or to whom it landed.
revoke all on public.invite_programs from public, anon, authenticated;
grant select, delete on public.invite_programs to authenticated;
grant insert (code, coach_id, lifter_name, name, weeks, maxes, set_fields) on public.invite_programs to authenticated;
grant update (code, coach_id, lifter_name, name, weeks, maxes, set_fields) on public.invite_programs to authenticated;

create or replace function public.invite_programs_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.invite_programs_touch() from public, anon, authenticated;
drop trigger if exists invite_programs_touch on public.invite_programs;
create trigger invite_programs_touch before update on public.invite_programs
  for each row execute function public.invite_programs_touch();

-- ---------------------------------------------------------------------
-- The hand-over, inside claim_invite's transaction.
-- ---------------------------------------------------------------------
create or replace function public.powa_invite_program_hand_over()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_d    record;
  v_live record;
  v_prog uuid;
  v_kept text;
begin
  if v_uid is null or v_uid = new.coach_id then
    return new;
  end if;
  -- Only the lifter this claim just linked to the invite's coach.
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.coach_id = new.coach_id) then
    return new;
  end if;
  select d.code, d.name, d.weeks, d.maxes, d.set_fields into v_d
    from public.invite_programs d
   where d.code = new.code and d.coach_id = new.coach_id and d.landed_at is null
   for update;
  if not found then
    return new;
  end if;
  begin
    select p.id, p.coach_id, p.name, p.weeks, to_jsonb(p) as rowj
      into v_live from public.programs p where p.athlete_id = v_uid for update;
    if found then
      -- The lifter's program is never removed without a copy: their past block, theirs only (coach_take_program_slot's
      -- rule and columns). moved_seen_at is set: lifter_invite_programs() says both things in one note.
      insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, stats, started_on, ended_on, lifter_only, moved_by, moved_row, moved_seen_at)
      select v_uid,
             case when (v_live.rowj->>'coach_id')::uuid is distinct from v_uid then (v_live.rowj->>'coach_id')::uuid end,
             left(coalesce(nullif(btrim(v_live.name), ''), 'Program'), 120), w.all_weeks,
             case when jsonb_typeof(v_live.rowj->'maxes') = 'object' then v_live.rowj->'maxes' end,
             jsonb_build_object('sets', count(s.v), 'done', count(s.v) filter (where s.v->'completed' = 'true'::jsonb),
               'sessions', count(distinct (wk.v->>'number') || '|' || coalesce(d.v->>'name', '')) filter (where s.v->'completed' = 'true'::jsonb)),
             min(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
               filter (where s.v->'completed' = 'true'::jsonb),
             coalesce(max(case when coalesce(s.v->>'completedAt', '') ~ '^\d{4}-\d{2}-\d{2}' then left(s.v->>'completedAt', 10)::date end)
               filter (where s.v->'completed' = 'true'::jsonb), current_date),
             true, new.coach_id, v_live.rowj - 'weeks', now()
        from (select case when jsonb_typeof(v_live.weeks) = 'array' then v_live.weeks else '[]'::jsonb end as all_weeks) w
        left join jsonb_array_elements(w.all_weeks) wk(v) on true
        left join lateral jsonb_array_elements(case when jsonb_typeof(wk.v->'days') = 'array' then wk.v->'days' else '[]'::jsonb end) d(v) on true
        left join lateral jsonb_array_elements(case when jsonb_typeof(d.v->'exercises') = 'array' then d.v->'exercises' else '[]'::jsonb end) e(v) on true
        left join lateral jsonb_array_elements(case when jsonb_typeof(e.v->'sets') = 'array' then e.v->'sets' else '[]'::jsonb end) s(v) on true
       group by w.all_weeks;
      delete from public.programs where id = v_live.id;
      v_kept := left(coalesce(nullif(btrim(v_live.name), ''), 'Program'), 120);
    end if;

    insert into public.programs (athlete_id, coach_id, name, weeks)
    values (v_uid, new.coach_id, left(coalesce(nullif(btrim(v_d.name), ''), 'Program'), 200), v_d.weeks)
    returning id into v_prog;
    -- The later columns only where this database has them.
    if v_d.maxes is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'maxes') then
      execute 'update public.programs set maxes = $1 where id = $2' using v_d.maxes, v_prog;
    end if;
    if v_d.set_fields is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'set_fields') then
      execute 'update public.programs set set_fields = $1 where id = $2' using v_d.set_fields, v_prog;
    end if;

    update public.invite_programs
       set landed_athlete = v_uid, landed_program = v_prog, landed_kept = v_kept, landed_at = now(), weeks = '[]'::jsonb
     where code = v_d.code;
  exception when others then
    -- Never fail the join: the draft stays waiting (the block above is rolled back as a whole).
    raise warning 'invite program hand-over for % not done: %', new.code, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.powa_invite_program_hand_over() from public, anon, authenticated;
drop trigger if exists invite_program_hand_over on public.invites;
create trigger invite_program_hand_over after update of used on public.invites
  for each row when (coalesce(old.used, false) = false and coalesce(new.used, false) = true)
  execute function public.powa_invite_program_hand_over();

-- A revoked (deleted) invite takes its draft with it; one that already landed is only a note and stays until read.
create or replace function public.powa_invite_program_on_delete()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.invite_programs where code = old.code and coach_id = old.coach_id and landed_at is null;
  return old;
end;
$$;
revoke all on function public.powa_invite_program_on_delete() from public, anon, authenticated;
drop trigger if exists invite_programs_on_invite_delete on public.invites;
create trigger invite_programs_on_invite_delete after delete on public.invites
  for each row execute function public.powa_invite_program_on_delete();

-- ---------------------------------------------------------------------
-- The notes: the lifter's on first open, the coach's once it landed.
-- ---------------------------------------------------------------------
create or replace function public.lifter_invite_programs()
returns table (code text, name text, coach_name text, kept text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ok boolean;
begin
  if auth.uid() is null then return; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then return; end if;
  end if;
  return query
    select d.code, left(coalesce(nullif(btrim(p.name), ''), 'Program'), 200), coalesce(nullif(btrim(c.name), ''), 'Your coach'), d.landed_kept
      from public.invite_programs d
      join public.programs p on p.id = d.landed_program and p.athlete_id = auth.uid()
      left join public.profiles c on c.id = d.coach_id
     where d.landed_athlete = auth.uid() and d.landed_at is not null and d.lifter_seen_at is null
     order by d.landed_at;
end;
$$;
revoke all on function public.lifter_invite_programs() from public, anon;
grant execute on function public.lifter_invite_programs() to authenticated;

create or replace function public.invite_program_seen(p_code text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_ok  boolean;
begin
  if v_uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  update public.invite_programs set lifter_seen_at = coalesce(lifter_seen_at, now())
   where code = p_code and landed_athlete = v_uid and landed_at is not null;
  update public.invite_programs set coach_seen_at = coalesce(coach_seen_at, now())
   where code = p_code and coach_id = v_uid and landed_at is not null;
  -- Both told (or the lifter's account is gone): nothing left to say.
  delete from public.invite_programs
   where code = p_code and landed_at is not null and coach_seen_at is not null
     and (lifter_seen_at is not null or landed_athlete is null);
end;
$$;
revoke all on function public.invite_program_seen(text) from public, anon;
grant execute on function public.invite_program_seen(text) to authenticated;

commit;

-- Then: run migration-mfa-aal2-2026-10-28.sql again (the new table gets powa_mfa_aal2), and sql/STATUS-check.sql
-- (rows 60 and 105 say true).
