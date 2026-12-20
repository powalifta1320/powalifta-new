-- migration-coach-staff-2026-12-19.sql  (BETA: assistant coaches; STATUS-check row 114)
--
-- A head coach lets another POWALIFTA coach account help with their lifters:
--   coach_staff          one row per head + helper: role 'assistant' (view everything, edit programs, message,
--                        reply to form checks) or 'viewer' (view only); all lifters or a chosen few; invited → active
--                        once the helper accepts. invited_as keeps what the head typed (an email or @handle), so the
--                        head's list never shows a name before the helper has said yes.
--   coach_staff_lifters  the chosen lifters when all_lifters is false.
--
-- Who sees what (every grant below is ADDITIVE: new permissive policies named <table>_staff_*, so nobody else's access
-- changes and the row-55 merged policies are left exactly as they are):
--   - Access is worked out per lifter by powa_staff_head(athlete, write): the lifter's CURRENT coach, when the caller is
--     an active helper of that coach, still a coach account, and the lifter is in their scope. Removing the helper,
--     taking the lifter out of their scope, the lifter leaving or being handed to another coach: access ends at once
--     (the next query), because nothing is copied.
--   - Read (both roles): workout_logs, bodyweight, goals, programs, program_blocks (not lifter_only), checkins,
--     session_notes, form_checks (+ the clip in storage), messages in the head's thread, pain_reports,
--     checkin_answers, meets. Not intake (a phone number, handles and injury history the lifter gave their coach).
--   - Never: intake, client_billing, client_payments (the ledger), coach_notes (the head's private notes), health_daily /
--     nutrition_daily (shared with "my coach" only), schedule_requests, invites, profiles rows (names come from the
--     RPCs below, never emails), plans and subscriptions (profiles columns), coach_staff of the head (only the head).
--   - Write (assistant only): a message in the head's thread signed as themselves (sender_id = the assistant);
--     the lifter's EXISTING program (update only: no insert, no delete, coach_id stays the head's);
--     a form-check reply through staff_reply_form_check(). A viewer writes nothing.
--   - Seats: helpers are not lifters, so nothing here touches seat counts; a lifter is never billed for a helper.
--   - Helpers can't invite, remove or archive lifters, change a plan or add staff: those paths all need
--     profiles.coach_id = auth.uid() (is_current_coach_of) or the head's own row, which a helper never has.
--
-- RPCs (SECURITY DEFINER, search_path public, signed in only, two-factor checked where row 60 is in):
--   staff_invite(who, role, all, athletes[])   the head (→ the row's id, or null: no coach by that email or handle); who = an email or @handle of a coach account (a published
--                                               coach page's handle). Re-inviting the same coach updates the row.
--   staff_update(row, role, all, athletes[])    the head
--   staff_accept(row)                           the invited coach
--   staff_remove(row)                           the head (remove) or the helper (decline / leave)
--   staff_overview()                            the caller's rows as head and as helper, with names (json)
--   my_coaches()                                a lifter: their head coach and the helpers who can see them (json)
--   staff_reply_form_check(id, reply)           an assistant's form-check reply
--
-- Idempotent. Needs: profiles, auth.users; uses coach_pages (row 112), rl_bump, powa_mfa_ok when they exist.
-- After this file: re-run migration-mfa-aal2-2026-10-28.sql (row 60) if it isn't installed yet; when it is, this
-- file adds powa_mfa_aal2 to its own two tables. Undo: drop the two tables and the functions named above.

begin;

create table if not exists public.coach_staff (
  id           uuid primary key default gen_random_uuid(),
  head_id      uuid not null references public.profiles(id) on delete cascade,
  staff_id     uuid not null references public.profiles(id) on delete cascade,
  role         text not null default 'assistant' check (role in ('assistant', 'viewer')),
  all_lifters  boolean not null default true,
  status       text not null default 'invited' check (status in ('invited', 'active')),
  invited_as   text check (invited_as is null or char_length(invited_as) <= 120),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  constraint coach_staff_pair unique (head_id, staff_id),
  constraint coach_staff_not_self check (head_id <> staff_id)
);
create index if not exists coach_staff_staff_idx on public.coach_staff (staff_id);

create table if not exists public.coach_staff_lifters (
  staff_row   uuid not null references public.coach_staff(id) on delete cascade,
  athlete_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (staff_row, athlete_id)
);
create index if not exists coach_staff_lifters_athlete_idx on public.coach_staff_lifters (athlete_id);

alter table public.coach_staff enable row level security;
alter table public.coach_staff_lifters enable row level security;
-- Nothing through the API: every read and write goes through the RPCs below, which decide what each person sees
-- (a helper's name only once they accepted; never an email). RLS on, no policy, no grants (review L1).
revoke all on public.coach_staff from anon, authenticated;
revoke all on public.coach_staff_lifters from anon, authenticated;
drop policy if exists coach_staff_select on public.coach_staff;
drop policy if exists coach_staff_lifters_select on public.coach_staff_lifters;

-- ------------------------------------------------------------------ the one access rule
-- The head (the lifter's current coach) when the caller may see this lifter as their helper; null otherwise.
-- p_write: only an assistant (never a viewer).
create or replace function public.powa_staff_head(p_athlete uuid, p_write boolean default false)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select a.coach_id
    from public.profiles a
    join public.coach_staff s on s.head_id = a.coach_id
    join public.profiles me on me.id = s.staff_id
   where a.id = p_athlete
     and a.coach_id is not null
     and s.staff_id = (select auth.uid())
     and s.staff_id <> a.id
     and s.status = 'active'
     and me.user_type in ('coach', 'admin')
     and (not coalesce(p_write, false) or s.role = 'assistant')
     and (s.all_lifters or exists (select 1 from public.coach_staff_lifters l where l.staff_row = s.id and l.athlete_id = p_athlete))
   limit 1
$$;
revoke all on function public.powa_staff_head(uuid, boolean) from public, anon;
grant execute on function public.powa_staff_head(uuid, boolean) to authenticated;

-- Is the caller anyone's active helper? Every staff policy asks this first, once per query (an initplan), so the
-- per-row check never runs for the head coaches and lifters who make nearly every read.
create or replace function public.powa_i_am_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.coach_staff s where s.staff_id = (select auth.uid()) and s.status = 'active')
$$;
revoke all on function public.powa_i_am_staff() from public, anon;
grant execute on function public.powa_i_am_staff() to authenticated;

-- Two-factor, as every other signed-in RPC (row 60): a no-op until it is installed.
create or replace function public.powa_staff_mfa()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    if not public.powa_mfa_ok() then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
end $$;
revoke all on function public.powa_staff_mfa() from public, anon, authenticated;

-- A coach account from what a coach typed: an email, or the handle of a published coach page (with or without @).
-- Rate limited (20 lookups an hour per caller) so it can't be used to test a list of emails. Null when nobody matches.
create or replace function public.powa_find_coach(p_who text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_who text := lower(btrim(coalesce(p_who, '')));
  v_id  uuid;
  v_ok  boolean := true;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if v_who = '' or char_length(v_who) > 120 then raise exception 'NO_COACH: Type a coach''s email or handle.'; end if;
  if to_regprocedure('public.rl_bump(text,text,integer,integer)') is not null then
    select r.allowed into v_ok from public.rl_bump('coach-lookup', auth.uid()::text, 3600, 20) r;
    if not coalesce(v_ok, true) then raise exception 'RATE_LIMIT: Too many tries. Wait an hour and try again.'; end if;
  end if;
  if position('@' in v_who) > 1 then
    select p.id into v_id from auth.users u join public.profiles p on p.id = u.id
     where lower(u.email) = v_who and p.user_type = 'coach' limit 1;
  else
    v_who := ltrim(v_who, '@');
    if to_regclass('public.coach_pages') is not null then
      execute 'select cp.coach_id from public.coach_pages cp join public.profiles p on p.id = cp.coach_id
                where cp.handle = $1 and cp.published and p.user_type = ''coach'' limit 1' into v_id using v_who;
    end if;
  end if;
  -- Not found is an answer, not an error: raising would roll back the rate limiter's count with it.
  return v_id;
end $$;
revoke all on function public.powa_find_coach(text) from public, anon, authenticated;

-- The chosen lifters, kept to the head's own roster.
create or replace function public.powa_staff_set_lifters(p_row uuid, p_head uuid, p_athletes uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.coach_staff_lifters where staff_row = p_row;
  insert into public.coach_staff_lifters (staff_row, athlete_id)
  select distinct p_row, p.id from public.profiles p
   where p.id = any(coalesce(p_athletes, '{}'::uuid[])) and p.coach_id = p_head
  on conflict do nothing;
end $$;
revoke all on function public.powa_staff_set_lifters(uuid, uuid, uuid[]) from public, anon, authenticated;

create or replace function public.staff_invite(p_who text, p_role text, p_all boolean, p_athletes uuid[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    uuid := auth.uid();
  v_staff uuid;
  v_row   uuid;
  v_n     int;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  if not exists (select 1 from public.profiles where id = v_me and user_type in ('coach', 'admin')) then
    raise exception 'NOT_COACH: Only a coach can add an assistant.' using errcode = '42501';
  end if;
  if p_role not in ('assistant', 'viewer') then raise exception 'BAD_ROLE: Pick Assistant or View only.'; end if;
  if not coalesce(p_all, false) and coalesce(cardinality(p_athletes), 0) = 0 then raise exception 'NO_LIFTERS: Pick at least one lifter, or all of them.'; end if;
  -- Every refusal before the lookup: an error after it would roll back the lookup's rate-limit count (review L2).
  perform pg_advisory_xact_lock(hashtext('coach_staff:' || v_me::text));
  select count(*) into v_n from public.coach_staff where head_id = v_me;
  if v_n >= 10 then raise exception 'STAFF_LIMIT: Up to 10 assistants for now (beta). Remove one, or change one with Save.'; end if;
  v_staff := public.powa_find_coach(p_who);
  if v_staff is null then return null; end if;   -- nobody by that email or handle (the app says so)
  if v_staff = v_me then return null; end if;    -- your own account: no row, and no error to undo the count
  select id into v_row from public.coach_staff where head_id = v_me and staff_id = v_staff;
  if v_row is null then
    insert into public.coach_staff (head_id, staff_id, role, all_lifters, invited_as)
    values (v_me, v_staff, p_role, coalesce(p_all, false), left(btrim(p_who), 120))
    returning id into v_row;
  else
    update public.coach_staff set role = p_role, all_lifters = coalesce(p_all, false) where id = v_row;
  end if;
  perform public.powa_staff_set_lifters(v_row, v_me, case when coalesce(p_all, false) then '{}'::uuid[] else p_athletes end);
  return v_row;
end $$;

create or replace function public.staff_update(p_row uuid, p_role text, p_all boolean, p_athletes uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  if not exists (select 1 from public.coach_staff where id = p_row and head_id = v_me) then
    raise exception 'NOT_HEAD: Only the head coach can change this.' using errcode = '42501';
  end if;
  if p_role not in ('assistant', 'viewer') then raise exception 'BAD_ROLE: Pick Assistant or View only.'; end if;
  if not coalesce(p_all, false) and coalesce(cardinality(p_athletes), 0) = 0 then raise exception 'NO_LIFTERS: Pick at least one lifter, or all of them.'; end if;
  update public.coach_staff set role = p_role, all_lifters = coalesce(p_all, false) where id = p_row and head_id = v_me;
  perform public.powa_staff_set_lifters(p_row, v_me, case when coalesce(p_all, false) then '{}'::uuid[] else p_athletes end);
end $$;

create or replace function public.staff_accept(p_row uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  if not exists (select 1 from public.profiles where id = v_me and user_type in ('coach', 'admin')) then
    raise exception 'NOT_COACH: Only a coach account can help another coach.' using errcode = '42501';
  end if;
  update public.coach_staff set status = 'active', accepted_at = now()
   where id = p_row and staff_id = v_me and status = 'invited';
  if not found then raise exception 'NOT_FOUND: That invitation is gone.' using errcode = '42501'; end if;
end $$;

create or replace function public.staff_remove(p_row uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  delete from public.coach_staff where id = p_row and (head_id = v_me or staff_id = v_me);
  if not found then raise exception 'NOT_FOUND: Nothing to remove.' using errcode = '42501'; end if;
end $$;

-- Everything the screens need, in one read. Names only (never an email); the helper's name shows to the head once
-- they have accepted (before that, what the head typed).
create or replace function public.powa_staff_overview_json()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'as_head', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'role', s.role, 'all', s.all_lifters, 'status', s.status, 'created_at', s.created_at, 'accepted_at', s.accepted_at,
        'name', case when s.status = 'active' then sp.name else null end, 'invited_as', s.invited_as,
        'staff_id', case when s.status = 'active' then s.staff_id else null end,
        'athletes', coalesce((select jsonb_agg(l.athlete_id) from public.coach_staff_lifters l join public.profiles a on a.id = l.athlete_id
                               where l.staff_row = s.id and a.coach_id = s.head_id), '[]'::jsonb)
      ) order by s.created_at)
      from public.coach_staff s join public.profiles sp on sp.id = s.staff_id
      where s.head_id = (select auth.uid())), '[]'::jsonb),
    'as_staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'role', s.role, 'all', s.all_lifters, 'status', s.status, 'created_at', s.created_at,
        'head_id', s.head_id, 'head_name', hp.name, 'team', nullif(btrim(coalesce(to_jsonb(hp) ->> 'brand_name', '')), ''),
        'lifters', case when s.status <> 'active' then '[]'::jsonb else coalesce((
          select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'avatar_url', a.avatar_url) order by a.name)
            from public.profiles a
           where a.coach_id = s.head_id and a.id <> s.staff_id
             and (s.all_lifters or exists (select 1 from public.coach_staff_lifters l where l.staff_row = s.id and l.athlete_id = a.id))), '[]'::jsonb) end
      ) order by s.created_at)
      from public.coach_staff s join public.profiles hp on hp.id = s.head_id
      where s.staff_id = (select auth.uid())
        and exists (select 1 from public.profiles me where me.id = s.staff_id and me.user_type in ('coach', 'admin'))), '[]'::jsonb)
  )
$$;
revoke all on function public.powa_staff_overview_json() from public, anon, authenticated;
create or replace function public.staff_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  return public.powa_staff_overview_json();
end $$;

-- A lifter's Coach screen: who coaches them (the head first, then helpers who can see them). Names and photos only.
create or replace function public.my_coaches()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me   uuid := auth.uid();
  v_head uuid;
  v_out  jsonb;
begin
  if v_me is null then return '[]'::jsonb; end if;
  perform public.powa_staff_mfa();
  select coach_id into v_head from public.profiles where id = v_me;
  if v_head is null then return '[]'::jsonb; end if;
  select jsonb_build_array(jsonb_build_object('id', h.id, 'name', h.name, 'avatar_url', h.avatar_url, 'role', 'head')) into v_out
    from public.profiles h where h.id = v_head;
  return coalesce(v_out, '[]'::jsonb) || coalesce((
    select jsonb_agg(jsonb_build_object('id', sp.id, 'name', sp.name, 'avatar_url', sp.avatar_url, 'role', s.role) order by s.accepted_at)
      from public.coach_staff s join public.profiles sp on sp.id = s.staff_id
     where s.head_id = v_head and s.status = 'active' and sp.user_type in ('coach', 'admin') and sp.id <> v_me
       and (s.all_lifters or exists (select 1 from public.coach_staff_lifters l where l.staff_row = s.id and l.athlete_id = v_me))), '[]'::jsonb);
end $$;

create or replace function public.staff_reply_form_check(p_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_fc record;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  select id, athlete_id, coach_id into v_fc from public.form_checks where id = p_id;
  if v_fc.id is null or v_fc.coach_id is distinct from public.powa_staff_head(v_fc.athlete_id, true) then
    raise exception 'NOT_ALLOWED: Only an assistant on this lifter''s team can reply.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reply, '')), '') is null then raise exception 'EMPTY: Write a reply first.'; end if;
  update public.form_checks set coach_reply = left(btrim(p_reply), 2000), coach_reply_at = now() where id = p_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['staff_invite(text, text, boolean, uuid[])', 'staff_update(uuid, text, boolean, uuid[])', 'staff_accept(uuid)',
                           'staff_remove(uuid)', 'staff_overview()', 'my_coaches()', 'staff_reply_form_check(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ the additive policies
do $$
declare t text;
begin
  -- read: a table whose rows belong to a lifter (athlete_id)
  -- intake is not here (review M2): its answers hold a phone number, social handles and injury history the lifter
  -- gave their coach, not the coach's team. pain_reports are (training: what hurts and when), as the head sees them.
  if to_regclass('public.intake') is not null then drop policy if exists intake_staff_select on public.intake; end if;
  foreach t in array array['workout_logs', 'bodyweight', 'goals', 'programs', 'checkins', 'session_notes', 'meets'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_staff_select', t);
      execute format('create policy %I on public.%I for select to authenticated using ((select public.powa_i_am_staff()) and public.powa_staff_head(athlete_id) is not null)', t || '_staff_select', t);
    end if;
  end loop;
  -- read: rows filed with the coach they were for: only the current coach's (the head's)
  foreach t in array array['form_checks', 'messages', 'pain_reports', 'checkin_answers'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_staff_select', t);
      execute format('create policy %I on public.%I for select to authenticated using ((select public.powa_i_am_staff()) and coach_id = public.powa_staff_head(athlete_id))', t || '_staff_select', t);
    end if;
  end loop;
  if to_regclass('public.program_blocks') is not null then
    drop policy if exists program_blocks_staff_select on public.program_blocks;
    execute 'create policy program_blocks_staff_select on public.program_blocks for select to authenticated
               using ((select public.powa_i_am_staff()) and not lifter_only and public.powa_staff_head(athlete_id) is not null)';
  end if;
  -- write (assistant): a message in the head's thread, signed as themselves
  if to_regclass('public.messages') is not null then
    drop policy if exists messages_staff_insert on public.messages;
    execute 'create policy messages_staff_insert on public.messages for insert to authenticated
               with check ((select public.powa_i_am_staff()) and sender_id = (select auth.uid()) and coach_id = public.powa_staff_head(athlete_id, true))';
  end if;
  -- write (assistant): the lifter's existing program, which stays the head's
  if to_regclass('public.programs') is not null then
    drop policy if exists programs_staff_update on public.programs;
    execute 'create policy programs_staff_update on public.programs for update to authenticated
               using ((select public.powa_i_am_staff()) and coach_id = public.powa_staff_head(athlete_id, true))
               with check ((select public.powa_i_am_staff()) and coach_id = public.powa_staff_head(athlete_id, true))';
  end if;
  -- the form-check clip (private bucket): readable while the check is readable
  if to_regclass('storage.objects') is not null and to_regclass('public.form_checks') is not null then
    drop policy if exists fc_obj_staff_read on storage.objects;
    execute 'create policy fc_obj_staff_read on storage.objects for select to authenticated
               using (bucket_id = ''form-checks'' and (select public.powa_i_am_staff()) and exists (select 1 from public.form_checks fc
                        where fc.storage_path = objects.name and fc.coach_id = public.powa_staff_head(fc.athlete_id)))';
  end if;
  -- row 60: the new tables get the restrictive two-factor policy too
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    foreach t in array array['coach_staff', 'coach_staff_lifters'] loop
      if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'powa_mfa_aal2') then
        execute format('create policy powa_mfa_aal2 on public.%I as restrictive for all to authenticated using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()))', t);
      end if;
    end loop;
  end if;
end $$;

-- ------------------------------------------------------------------ guards on what an assistant writes
-- Programs (review M1, L5): a writer who is neither the lifter nor the program's coach (an assistant; an admin and the
-- server are not held) changes the sets only (weeks; rev and updated_at move with any save), never athlete_id,
-- coach_id, set_fields, the name, the maxes or the dates, and every set number must be a number or short plain text,
-- the rule the lifter's own saves already follow (program_set_numbers_ok).
create or replace function public.guard_program_staff()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if auth.uid() is null or auth.uid() = old.athlete_id or auth.uid() is not distinct from old.coach_id or public.is_admin() then return new; end if;
  if (to_jsonb(new) - 'weeks' - 'rev' - 'updated_at') is distinct from (to_jsonb(old) - 'weeks' - 'rev' - 'updated_at') then
    raise exception 'An assistant coach can change the sets of a program, nothing else.' using errcode = '42501';
  end if;
  if new.weeks is distinct from old.weeks then
    if jsonb_typeof(new.weeks) is distinct from 'array' then raise exception 'weeks must be a list' using errcode = '22023'; end if;
    if to_regprocedure('public.program_set_numbers_ok(jsonb)') is null then
      raise exception 'Run migration-security-2026-10-22.sql first (program_set_numbers_ok).' using errcode = '42501';
    end if;
    if not public.program_set_numbers_ok(new.weeks) then
      raise exception 'a set''s weight, reps and RPE must be numbers or plain text' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_program_staff() from public, anon, authenticated;
do $$
begin
  if to_regclass('public.programs') is not null then
    drop trigger if exists programs_guard_staff on public.programs;
    create trigger programs_guard_staff before update on public.programs for each row execute function public.guard_program_staff();
  end if;
end $$;

-- Messages (review L8): an assistant's message is stamped by the server (now, unread) and carries no card meta
-- (no fake set, session, voice note or weekly note). Only rows whose writer is neither the lifter nor the thread's coach.
create or replace function public.guard_message_staff()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if new.sender_id is distinct from new.athlete_id and new.sender_id is distinct from new.coach_id then
    new.created_at := now();
    new.read_at := null;
    if to_jsonb(new) ? 'meta' then new := jsonb_populate_record(new, jsonb_build_object('meta', null)); end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_message_staff() from public, anon, authenticated;
do $$
begin
  if to_regclass('public.messages') is not null then
    drop trigger if exists messages_guard_staff on public.messages;
    create trigger messages_guard_staff before insert on public.messages for each row execute function public.guard_message_staff();
  end if;
end $$;

-- A lifter who leaves or changes coach drops out of every helper's chosen list of the old team (review L4).
-- (Access already followed the link: this only keeps the lists true.) The hand-over file adds its own part.
create or replace function public.powa_staff_on_coach_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
    delete from public.coach_staff_lifters l using public.coach_staff s
     where l.staff_row = s.id and l.athlete_id = new.id and s.head_id = old.coach_id;
  end if;
  return null;
end $$;
revoke all on function public.powa_staff_on_coach_change() from public, anon, authenticated;
drop trigger if exists trg_powa_staff_on_coach_change on public.profiles;
create trigger trg_powa_staff_on_coach_change after update of coach_id on public.profiles
  for each row execute function public.powa_staff_on_coach_change();

commit;
