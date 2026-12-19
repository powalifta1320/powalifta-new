-- migration-coach-handover-2026-12-19.sql  (BETA: hand a lifter to another coach; STATUS-check row 115)
-- Run AFTER migration-coach-staff-2026-12-19.sql (it uses powa_find_coach and powa_staff_mfa from there).
--
-- coach_handovers: one row per hand-over. The lifter's current coach starts it (to another coach by email or the
-- handle of a published coach page); the receiving coach accepts (only with a free seat on their plan) and the lifter
-- confirms, in either order. The second yes moves profiles.coach_id. Any of the three can cancel while it waits.
-- At most one waits per lifter.
--
-- What moves and what stays:
--   - The lifter's own history stays with the lifter and so reaches the new coach: workout_logs, bodyweight, goals,
--     meets, session notes, check-ins, intake and past blocks are read by whoever is the current coach.
--   - The program they were given moves with them (programs.coach_id becomes the new coach's), never deleted or
--     stripped, whatever the old coach's "When a lifter leaves" choice says.
--   - The old coach's private notes (coach_notes), Clients ledger (client_billing, client_payments), the old message
--     thread, pain reports, form checks and schedule requests keep the old coach's id: the new coach never sees them.
--   - The old coach's assistants lose this lifter at once (staff access follows the current coach).
--   - Everything a coach change already does still happens (health sharing switches off, team groups and a live
--     meet-day board let go of them, the coach page's "coached until"): the same triggers as any change of coach.
--
-- Seats (the receiving coach's plan, as the database counts them everywhere): linked lifters + unused invites under
-- 60 days + other hand-overs they have already accepted that haven't completed. Checked on accept and again when the
-- move happens (under the same advisory lock enforce_athlete_limit takes), and enforce_athlete_limit still runs.
--
-- RPCs (SECURITY DEFINER, search_path public, signed in, two-factor where row 60 is in):
--   handover_start(athlete, to, note) → id    the lifter's current coach (null: no coach by that email or handle)
--   handover_accept(id) → status               the receiving coach
--   handover_confirm(id) → status              the lifter
--   handover_cancel(id)                        any of the three, while it waits
--   handover_list() → json                     every hand-over the caller is part of, with names (never emails)
-- Idempotent. Undo: drop table coach_handovers and the functions above.

begin;

do $$
begin
  if to_regprocedure('public.powa_find_coach(text)') is null or to_regprocedure('public.powa_staff_mfa()') is null then
    raise exception 'Run migration-coach-staff-2026-12-19.sql first.';
  end if;
end $$;

create table if not exists public.coach_handovers (
  id            uuid primary key default gen_random_uuid(),
  athlete_id    uuid not null references public.profiles(id) on delete cascade,
  from_coach    uuid not null references public.profiles(id) on delete cascade,
  to_coach      uuid not null references public.profiles(id) on delete cascade,
  to_as         text check (to_as is null or char_length(to_as) <= 120),
  note          text check (note is null or char_length(note) <= 280),
  status        text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  coach_ok_at   timestamptz,
  lifter_ok_at  timestamptz,
  created_at    timestamptz not null default now(),
  closed_at     timestamptz,
  closed_by     uuid,
  constraint coach_handovers_two_coaches check (from_coach <> to_coach and athlete_id <> to_coach and athlete_id <> from_coach)
);
create index if not exists coach_handovers_athlete_idx on public.coach_handovers (athlete_id);
create index if not exists coach_handovers_from_idx on public.coach_handovers (from_coach);
create index if not exists coach_handovers_to_idx on public.coach_handovers (to_coach);
create unique index if not exists coach_handovers_one_waiting on public.coach_handovers (athlete_id) where status = 'pending';

alter table public.coach_handovers enable row level security;
revoke insert, update, delete, truncate on public.coach_handovers from anon, authenticated;
revoke all on public.coach_handovers from anon;
drop policy if exists coach_handovers_select on public.coach_handovers;
create policy coach_handovers_select on public.coach_handovers for select to authenticated
  using (from_coach = (select auth.uid()) or to_coach = (select auth.uid()) or athlete_id = (select auth.uid()));

-- Seats a coach has free right now (null = no limit). p_skip: a hand-over not to count as holding a seat.
create or replace function public.powa_handover_room(p_coach uuid, p_skip uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tier  text;
  v_limit integer;
  v_used  integer;
  v_inv   integer := 0;
begin
  select public.powa_effective_tier(p.subscription_tier, p.subscription_period_end) into v_tier from public.profiles p where p.id = p_coach;
  v_limit := case coalesce(v_tier, 'free') when 'basic' then 10 when 'pro' then 25 when 'premium' then null else 3 end;
  if v_limit is null then return null; end if;
  select count(*) into v_used from public.profiles where coach_id = p_coach;
  if to_regclass('public.invites') is not null then
    if to_regprocedure('public.powa_invite_live(timestamptz)') is not null then
      execute 'select count(*) from public.invites i where i.coach_id = $1 and not coalesce(i.used, false) and public.powa_invite_live(i.created_at)' into v_inv using p_coach;
    else
      execute 'select count(*) from public.invites i where i.coach_id = $1 and not coalesce(i.used, false) and i.created_at > now() - interval ''60 days''' into v_inv using p_coach;
    end if;
  end if;
  v_used := v_used + v_inv + (select count(*) from public.coach_handovers h
                               where h.to_coach = p_coach and h.status = 'pending' and h.coach_ok_at is not null and h.id is distinct from p_skip);
  return greatest(v_limit - v_used, 0);
end $$;
revoke all on function public.powa_handover_room(uuid, uuid) from public, anon, authenticated;

-- The move, once both have said yes. Called inside accept / confirm with the row locked.
create or replace function public.powa_handover_complete(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  h      record;
  v_room integer;
begin
  select * into h from public.coach_handovers where id = p_id and status = 'pending' for update;
  if h.id is null then raise exception 'NOT_FOUND: That hand-over is no longer waiting.'; end if;
  if h.coach_ok_at is null or h.lifter_ok_at is null then return 'pending'; end if;
  if not exists (select 1 from public.profiles where id = h.athlete_id and coach_id = h.from_coach) then
    update public.coach_handovers set status = 'cancelled', closed_at = now(), closed_by = null where id = p_id;
    return 'cancelled';
  end if;
  perform pg_advisory_xact_lock(hashtext(h.to_coach::text));
  v_room := public.powa_handover_room(h.to_coach, p_id);
  if v_room is not null and v_room < 1 then
    raise exception 'ATHLETE_LIMIT_REACHED: The new coach has no free seat on their plan.';
  end if;
  -- The program goes with the lifter to the new coach (before the link moves, so the release trigger finds nothing of
  -- the old coach's to strip). A definer's update: the lifter-edit guard steps aside (it runs for anon/authenticated).
  if to_regclass('public.programs') is not null then
    update public.programs set coach_id = h.to_coach, updated_at = now() where athlete_id = h.athlete_id and coach_id = h.from_coach;
  end if;
  perform set_config('powa.link_ok', '1', true);
  update public.profiles set coach_id = h.to_coach where id = h.athlete_id and coach_id = h.from_coach;
  perform set_config('powa.link_ok', '', true);
  -- The old team's helpers let go of this lifter (access already followed the link; this tidies the chosen lists).
  if to_regclass('public.coach_staff_lifters') is not null then
    delete from public.coach_staff_lifters l using public.coach_staff s where l.staff_row = s.id and s.head_id = h.from_coach and l.athlete_id = h.athlete_id;
  end if;
  update public.coach_handovers set status = 'done', closed_at = now(), closed_by = auth.uid() where id = p_id;
  return 'done';
end $$;
revoke all on function public.powa_handover_complete(uuid) from public, anon, authenticated;

create or replace function public.handover_start(p_athlete uuid, p_to text, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_to uuid;
  v_id uuid;
  v_n  int;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  if p_athlete is null or not exists (select 1 from public.profiles where id = p_athlete and coach_id = v_me) then
    raise exception 'NOT_YOUR_LIFTER: Only this lifter''s coach can hand them over.' using errcode = '42501';
  end if;
  select count(*) into v_n from public.coach_handovers where from_coach = v_me and created_at > now() - interval '1 day';
  if v_n >= 20 then raise exception 'RATE_LIMIT: That''s a lot of hand-overs today. Try again tomorrow.'; end if;
  v_to := public.powa_find_coach(p_to);
  if v_to is null or v_to = p_athlete then return null; end if;   -- nobody by that email or handle (the app says so)
  if v_to = v_me then raise exception 'SELF: That is your own account.'; end if;
  if exists (select 1 from public.coach_handovers where athlete_id = p_athlete and status = 'pending') then
    raise exception 'HANDOVER_WAITING: A hand-over for this lifter is already waiting. Cancel it first.';
  end if;
  insert into public.coach_handovers (athlete_id, from_coach, to_coach, to_as, note)
  values (p_athlete, v_me, v_to, left(btrim(p_to), 120), nullif(left(btrim(coalesce(p_note, '')), 280), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.handover_accept(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid := auth.uid();
  h      record;
  v_room integer;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  select * into h from public.coach_handovers where id = p_id for update;
  if h.id is null or h.to_coach is distinct from v_me then raise exception 'NOT_FOUND: That hand-over isn''t for you.' using errcode = '42501'; end if;
  if h.status <> 'pending' then raise exception 'NOT_FOUND: That hand-over is no longer waiting.'; end if;
  if not exists (select 1 from public.profiles where id = v_me and user_type in ('coach', 'admin')) then
    raise exception 'NOT_COACH: Only a coach account can take a lifter.' using errcode = '42501';
  end if;
  if h.coach_ok_at is null then
    perform pg_advisory_xact_lock(hashtext(v_me::text));
    v_room := public.powa_handover_room(v_me, p_id);
    if v_room is not null and v_room < 1 then
      raise exception 'ATHLETE_LIMIT_REACHED: Your plan has no free seat. Free one or upgrade, then accept.';
    end if;
    update public.coach_handovers set coach_ok_at = now() where id = p_id;
  end if;
  return public.powa_handover_complete(p_id);
end $$;

create or replace function public.handover_confirm(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  h    record;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.powa_staff_mfa();
  select * into h from public.coach_handovers where id = p_id for update;
  if h.id is null or h.athlete_id is distinct from v_me then raise exception 'NOT_FOUND: That hand-over isn''t for you.' using errcode = '42501'; end if;
  if h.status <> 'pending' then raise exception 'NOT_FOUND: That hand-over is no longer waiting.'; end if;
  if h.lifter_ok_at is null then update public.coach_handovers set lifter_ok_at = now() where id = p_id; end if;
  return public.powa_handover_complete(p_id);
end $$;

create or replace function public.handover_cancel(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.coach_handovers set status = 'cancelled', closed_at = now(), closed_by = v_me
   where id = p_id and status = 'pending' and v_me in (from_coach, to_coach, athlete_id);
  if not found then raise exception 'NOT_FOUND: That hand-over is no longer waiting.' using errcode = '42501'; end if;
end $$;

-- Every hand-over the caller is part of (waiting ones, and those closed in the last 30 days), names only.
create or replace function public.handover_list()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id, 'status', h.status, 'note', h.note, 'created_at', h.created_at, 'closed_at', h.closed_at,
    'coach_ok', h.coach_ok_at is not null, 'lifter_ok', h.lifter_ok_at is not null,
    'cancelled_by', case when h.status = 'cancelled' then case h.closed_by when h.from_coach then 'from' when h.to_coach then 'to' when h.athlete_id then 'lifter' else null end end,
    'me', case (select auth.uid()) when h.from_coach then 'from' when h.to_coach then 'to' else 'lifter' end,
    'athlete_id', h.athlete_id, 'athlete_name', a.name,
    'from_id', h.from_coach, 'from_name', f.name,
    'to_id', h.to_coach, 'to_name', t.name, 'to_as', case when (select auth.uid()) = h.from_coach then h.to_as end
  ) order by h.created_at desc), '[]'::jsonb)
  from public.coach_handovers h
  join public.profiles a on a.id = h.athlete_id
  join public.profiles f on f.id = h.from_coach
  join public.profiles t on t.id = h.to_coach
  where (select auth.uid()) in (h.from_coach, h.to_coach, h.athlete_id)
    and (h.status = 'pending' or h.closed_at > now() - interval '30 days')
$$;

do $$
declare f text;
begin
  foreach f in array array['handover_start(uuid, text, text)', 'handover_accept(uuid)', 'handover_confirm(uuid)', 'handover_cancel(uuid)', 'handover_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  if to_regprocedure('public.powa_mfa_ok()') is not null
     and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_handovers' and policyname = 'powa_mfa_aal2') then
    execute 'create policy powa_mfa_aal2 on public.coach_handovers as restrictive for all to authenticated using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()))';
  end if;
end $$;

commit;
