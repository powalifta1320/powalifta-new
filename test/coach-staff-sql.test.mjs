// BETA assistant coaches and hand-overs (19 Dec 2026) in PGlite: sql/migration-coach-staff-2026-12-19.sql (STATUS row
// 114) and sql/migration-coach-handover-2026-12-19.sql (row 115), on the live shapes of the tables they touch (the
// policies and guards as production has them: programs_coach_live, msg_member_insert, the client ledger, coach_notes,
// form checks and their clip, the coach_id freeze, enforce_athlete_limit, the release trigger of row 110).
// What it proves:
//   staff: an assistant reads the lifter's training but never billing, private notes or health; view only writes
//          nothing; an assistant messages as themselves and edits the existing program only; outside their chosen
//          lifters they see nothing; removed (or the lifter moved) = access gone; nobody adds staff to someone
//          else's team; an assistant takes no seat.
//   hand-over: nobody accepts or confirms one meant for someone else; the lifter moves only after both yeses (either
//          order); the receiving coach's seat limit holds (on accept and at the move); the program moves with the
//          lifter, the old coach's notes and ledger don't; any of the three cancels while it waits.
// Run: node test/coach-staff-sql.test.mjs   (PGlite is found by test/need.mjs)
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('coach-staff-sql');

const SARAH = U.A, TOM = U.B, HEAD = U.C, DEV = U.D;   // Sarah and Tom lift for Nina (HEAD); Dev lifts alone
const ANSHUL = '000000e1-0000-4000-8000-000000000011';  // the assistant coach
const OTHER = '000000e2-0000-4000-8000-000000000012';   // a third coach (the hand-over's receiver)
const VIEWER = '000000e3-0000-4000-8000-000000000013';  // a view-only helper
const LIFTER2 = '000000e4-0000-4000-8000-000000000014'; // OTHER's own lifters, to fill a plan
const LIFTER3 = '000000e5-0000-4000-8000-000000000015';

const LIVE = `
  insert into auth.users values ('${ANSHUL}', 'anshul@example.com'), ('${OTHER}', 'otto@example.com'), ('${VIEWER}', 'vera@example.com'),
    ('${LIFTER2}', 'l2@example.com'), ('${LIFTER3}', 'l3@example.com');
  insert into public.profiles (id, name, user_type) values ('${ANSHUL}', 'Anshul Date', 'coach'), ('${OTHER}', 'Otto Lind', 'coach'),
    ('${VIEWER}', 'Vera Holm', 'coach'), ('${LIFTER2}', 'Lee Two', 'athlete'), ('${LIFTER3}', 'Lou Three', 'athlete');
  update public.profiles set coach_id = '${HEAD}' where id in ('${SARAH}', '${TOM}');
  update public.profiles set coach_id = '${OTHER}' where id in ('${LIFTER2}', '${LIFTER3}');
  create function public.powa_effective_tier(p_tier text, p_end timestamptz) returns text language sql immutable as $$
    select case when p_end is not null and p_end < now() - interval '3 days' then 'free' else coalesce(p_tier, 'free') end $$;
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create function public.powa_is_admin() returns boolean language sql stable security definer set search_path = public as $$ select public.is_admin() $$;
  -- profiles as live: own row, admin, a coach's lifters (row 55)
  drop policy profiles_select on public.profiles;
  create policy profiles_select on public.profiles for select to authenticated using (coach_id = (select auth.uid()) or (select public.powa_is_admin()) or id = (select auth.uid()));
  -- the coach_id freeze (row 59) and the plan's limit (payments)
  create function public.guard_profile_privileged_cols() returns trigger language plpgsql as $$
  begin
    if auth.uid() is null or public.is_admin() then return new; end if;
    if new.coach_id is distinct from old.coach_id and new.coach_id is not null and coalesce(current_setting('powa.link_ok', true), '') <> '1' then
      raise exception 'coach_id can only be set by claiming an invite or an accepted coach request' using errcode = '42501';
    end if;
    return new;
  end $$;
  create trigger trg_guard_profile_privileged_cols before update on public.profiles for each row execute function public.guard_profile_privileged_cols();
  create function public.guard_profiles_coach_detach() returns trigger language plpgsql as $$
  begin
    if auth.uid() is not null and auth.uid() <> old.id and auth.uid() = old.coach_id and (to_jsonb(new) - 'coach_id') is distinct from (to_jsonb(old) - 'coach_id') then
      raise exception 'A coach may only detach an athlete (clear coach_id), not edit their profile.';
    end if;
    return new;
  end $$;
  create trigger trg_guard_profiles_coach_detach before update on public.profiles for each row execute function public.guard_profiles_coach_detach();
  create function public.enforce_athlete_limit() returns trigger language plpgsql security definer set search_path = public as $$
  declare v_tier text; v_lim int; v_n int;
  begin
    if new.coach_id is null or (tg_op = 'UPDATE' and new.coach_id is not distinct from old.coach_id) then return new; end if;
    perform pg_advisory_xact_lock(hashtext(new.coach_id::text));
    select public.powa_effective_tier(subscription_tier, subscription_period_end) into v_tier from public.profiles where id = new.coach_id;
    v_lim := case v_tier when 'basic' then 10 when 'pro' then 25 when 'premium' then null else 3 end;
    if v_lim is null then return new; end if;
    select count(*) into v_n from public.profiles where coach_id = new.coach_id and id <> new.id;
    if v_n >= v_lim then raise exception 'ATHLETE_LIMIT_REACHED'; end if;
    return new;
  end $$;
  create trigger trg_enforce_athlete_limit before update of coach_id on public.profiles for each row execute function public.enforce_athlete_limit();
  alter table public.profiles add column leaver_keeps_program boolean not null default true;
  -- programs (row 43 + the lifter's own policies + guard_program_coach + the release trigger of row 110, "don't keep" branch)
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create policy programs_coach_live on public.programs to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id))
    with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create function public.guard_program_coach() returns trigger language plpgsql set search_path = public as $$
  begin
    if current_user not in ('anon', 'authenticated') then return new; end if;
    if auth.uid() is not null and old.athlete_id = auth.uid() and new.coach_id is distinct from old.coach_id then new.coach_id := old.coach_id; end if;
    return new;
  end $$;
  create trigger programs_guard_coach before update on public.programs for each row execute function public.guard_program_coach();
  create function public.programs_release_on_coach_change() returns trigger language plpgsql security definer set search_path = public as $$
  declare v_keep boolean;
  begin
    if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
      select coalesce(p.leaver_keeps_program, true) into v_keep from public.profiles p where p.id = old.coach_id;
      if v_keep then update public.programs set coach_id = new.id where athlete_id = new.id and coach_id = old.coach_id and coach_id <> new.id;
      else delete from public.programs where athlete_id = new.id and coach_id = old.coach_id and coach_id <> new.id; end if;
    end if;
    return null;
  end $$;
  create trigger trg_programs_release_on_coach_change after update of coach_id on public.profiles for each row execute function public.programs_release_on_coach_change();
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid, name text, lifter_only boolean not null default false);
  alter table public.program_blocks enable row level security;
  create table public.goals (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, total numeric);
  alter table public.goals enable row level security;
  create policy goals_athlete_all on public.goals for all to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
  create policy goals_coach_read on public.goals for select to authenticated using (athlete_id in (select id from public.profiles where coach_id = (select auth.uid())));
  create policy logs_coach_read on public.workout_logs for select to authenticated using (athlete_id in (select id from public.profiles where coach_id = (select auth.uid())));
  -- messages (rls-perf row 55 + row 59)
  create table public.messages (id uuid primary key default gen_random_uuid(), coach_id uuid not null, athlete_id uuid not null, sender_id uuid not null,
    body text not null check (length(btrim(body)) > 0), created_at timestamptz not null default now(), read_at timestamptz, meta jsonb);
  -- intake (row 48) and its live read policy
  create table public.intake (athlete_id uuid primary key, coach_id uuid, answers jsonb not null default '{}'::jsonb);
  alter table public.intake enable row level security;
  create policy intake_select on public.intake for select to authenticated using (athlete_id = (select auth.uid()) or public.is_current_coach_of(athlete_id));
  insert into public.intake values ('${TOM}', '${HEAD}', '{"phone":"+44 7700 900000","injuries":"left knee"}');
  -- two-factor (row 60): on when the test sets test.mfa = 'no'
  create function public.powa_mfa_ok() returns boolean language sql stable as $$ select coalesce(current_setting('test.mfa', true), '') <> 'no' $$;
  -- migration-security-2026-10-22.sql: program_set_numbers_ok, read from the file below (NUMBERS_OK)
  alter table public.messages enable row level security;
  create policy msg_member_insert on public.messages for insert to authenticated with check (sender_id = (select auth.uid())
    and ((select auth.uid()) = coach_id or (select auth.uid()) = athlete_id) and exists (select 1 from public.profiles p where p.id = messages.athlete_id and p.coach_id = messages.coach_id));
  create policy msg_member_read on public.messages for select to authenticated using ((select auth.uid()) = coach_id or (select auth.uid()) = athlete_id);
  -- the ledger and private notes (rows 47, 35)
  create table public.client_billing (id uuid primary key default gen_random_uuid(), coach_id uuid not null, athlete_id uuid not null, amount_cents int);
  create table public.client_payments (id uuid primary key default gen_random_uuid(), coach_id uuid not null, athlete_id uuid not null, amount_cents int);
  create table public.coach_notes (id uuid primary key default gen_random_uuid(), coach_id uuid not null, athlete_id uuid not null, body text);
  alter table public.client_billing enable row level security; alter table public.client_payments enable row level security; alter table public.coach_notes enable row level security;
  create policy cb_all on public.client_billing to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id)) with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create policy cp_all on public.client_payments to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id)) with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create policy coach_notes_select on public.coach_notes for select to authenticated using (coach_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = coach_notes.athlete_id and p.coach_id = (select auth.uid())));
  create table public.health_daily (athlete_id uuid not null, day date, steps int);
  alter table public.health_daily enable row level security;
  -- form checks and their clips (rows 84, 43, rls-hardening-3's guard)
  create table public.form_checks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null, storage_path text not null,
    lift text, note text, coach_reply text, coach_reply_at timestamptz, created_at timestamptz not null default now());
  alter table public.form_checks enable row level security;
  create policy fc_member_read on public.form_checks for select to authenticated using ((select auth.uid()) = athlete_id or ((select auth.uid()) = coach_id and public.is_current_coach_of(athlete_id)));
  create policy fc_member_update on public.form_checks for update to authenticated using ((select auth.uid()) = athlete_id or ((select auth.uid()) = coach_id and public.is_current_coach_of(athlete_id)))
    with check ((select auth.uid()) = athlete_id or ((select auth.uid()) = coach_id and public.is_current_coach_of(athlete_id)));
  create function public.guard_form_checks_update() returns trigger language plpgsql as $$
  begin
    if new.storage_path is distinct from old.storage_path or new.athlete_id is distinct from old.athlete_id or new.coach_id is distinct from old.coach_id then raise exception 'immutable'; end if;
    if auth.uid() = old.athlete_id then
      if (to_jsonb(new) - 'note' - 'lift') is distinct from (to_jsonb(old) - 'note' - 'lift') then raise exception 'athlete'; end if;
    elsif (to_jsonb(new) - 'coach_reply' - 'coach_reply_at') is distinct from (to_jsonb(old) - 'coach_reply' - 'coach_reply_at') then raise exception 'A coach may only write the reply on a form check.'; end if;
    return new;
  end $$;
  create trigger trg_guard_form_checks_update before update on public.form_checks for each row execute function public.guard_form_checks_update();
  create schema storage; grant usage on schema storage to authenticated, anon;
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  grant select on storage.objects to authenticated;
  alter table storage.objects enable row level security;
  create policy fc_obj_read on storage.objects for select to authenticated using (bucket_id = 'form-checks' and (split_part(name, '/', 1) = (auth.uid())::text
    or exists (select 1 from public.form_checks fc where fc.storage_path = objects.name and fc.coach_id = auth.uid() and public.is_current_coach_of(fc.athlete_id))));
  -- invites (seats) and coach pages (handles)
  create table public.invites (code text primary key, coach_id uuid not null, used boolean default false, created_at timestamptz not null default now());
  alter table public.invites enable row level security;
  create function public.powa_invite_live(c timestamptz) returns boolean language sql stable as $$ select c > now() - interval '60 days' $$;
  create table public.coach_pages (coach_id uuid primary key, handle text unique, published boolean not null default false);
  insert into public.coach_pages values ('${OTHER}', 'otto.lifts', true), ('${VIEWER}', 'vera.hidden', false);
  -- the edge rate limiter (row: edge-rate-limits)
  create table public.edge_rate_limits (bucket text, identity text, window_start timestamptz, count int, primary key (bucket, identity, window_start));
  create function public.rl_bump(p_bucket text, p_identity text, p_window_secs integer, p_limit integer)
  returns table (allowed boolean, cur integer, limit_val integer, reset_at timestamptz) language plpgsql security definer set search_path = public as $$
  declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_secs) * p_window_secs); n int;
  begin
    insert into public.edge_rate_limits values (p_bucket, p_identity, w, 1) on conflict (bucket, identity, window_start) do update set count = edge_rate_limits.count + 1 returning count into n;
    return query select n <= p_limit, n, p_limit, w + make_interval(secs => p_window_secs);
  end $$;
  -- seed rows
  insert into public.workout_logs (athlete_id, lift, weight, reps, rpe) values ('${SARAH}', 'squat', 140, 5, 8), ('${TOM}', 'bench', 100, 5, 8), ('${DEV}', 'deadlift', 200, 3, 8);
  insert into public.bodyweight (athlete_id, date, weight) values ('${SARAH}', current_date, 63.2);
  insert into public.goals (athlete_id, total) values ('${SARAH}', 400);
  insert into public.programs (athlete_id, coach_id, name) values ('${SARAH}', '${HEAD}', 'Sarah block'), ('${TOM}', '${HEAD}', 'Tom block');
  insert into public.messages (coach_id, athlete_id, sender_id, body) values ('${HEAD}', '${SARAH}', '${HEAD}', 'hi Sarah');
  insert into public.client_billing (coach_id, athlete_id, amount_cents) values ('${HEAD}', '${SARAH}', 15000);
  insert into public.client_payments (coach_id, athlete_id, amount_cents) values ('${HEAD}', '${SARAH}', 15000);
  insert into public.coach_notes (coach_id, athlete_id, body) values ('${HEAD}', '${SARAH}', 'private: knee');
  insert into public.health_daily values ('${SARAH}', current_date, 9000);
  insert into public.form_checks (id, athlete_id, coach_id, storage_path) values ('0000f000-0000-4000-8000-000000000001', '${SARAH}', '${HEAD}', '${SARAH}/clip.mp4');
  insert into storage.objects (bucket_id, name) values ('form-checks', '${SARAH}/clip.mp4');
`;

// The real program_set_numbers_ok from its file (a set's numbers are numbers or short plain text).
const SEC = read('sql/migration-security-2026-10-22.sql');
const NUMBERS_OK = SEC.slice(SEC.indexOf('create or replace function public.program_set_numbers_ok'), SEC.indexOf('$$;', SEC.indexOf('create or replace function public.program_set_numbers_ok')) + 3);
const db = await world(LIVE + NUMBERS_OK);
ok(await statusRow(db, 114) === false, 'row 114 false before the staff file');
ok(await statusRow(db, 115) === false, 'row 115 false before the hand-over file');
ok(/Run migration-coach-staff/.test(String(await run(db, read('sql/migration-coach-handover-2026-12-19.sql')))), 'the hand-over file refuses to run before the staff file');
await db.exec('rollback');
let e = await run(db, read('sql/migration-coach-staff-2026-12-19.sql'));
if (e) await db.exec('rollback');
ok(!e, 'staff file loads: ' + e);
e = await run(db, read('sql/migration-coach-staff-2026-12-19.sql'));
ok(!e, 'staff file runs twice (idempotent): ' + e);
e = await run(db, read('sql/migration-coach-handover-2026-12-19.sql'));
ok(!e, 'hand-over file loads: ' + e);
e = await run(db, read('sql/migration-coach-handover-2026-12-19.sql'));
ok(!e, 'hand-over file runs twice: ' + e);
ok(await statusRow(db, 114) === true, 'row 114 true after');
ok(await statusRow(db, 115) === true, 'row 115 true after');

const n = async (who, q, p) => { const r = await as(db, who, q, p); return r.err ? 'ERR ' + r.err : r.rows.length; };
const val = async (who, q, p) => { const r = await as(db, who, q, p); if (r.err) return 'ERR ' + r.err; const row = r.rows[0]; return row ? Object.values(row)[0] : null; };
const err = async (who, q, p) => { const r = await as(db, who, q, p); return r.err || null; };

// ------------------------------------------------------------ staff: before anyone is added
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'a coach who is nobody\'s helper reads none of Sarah\'s sets');
ok(await err(ANSHUL, `insert into public.coach_staff (head_id, staff_id) values ($1, $2)`, [HEAD, ANSHUL]), 'nobody writes coach_staff directly (a helper can\'t add themselves)');

// the head invites by email; Anshul accepts
const row = await val(HEAD, `select public.staff_invite('Anshul@Example.com', 'assistant', true, '{}')`);
ok(typeof row === 'string' && !row.startsWith('ERR'), 'the head invites a coach by email: ' + row);
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'invited but not accepted: still nothing');
let ov = await val(HEAD, `select public.staff_overview()`);
ok(ov.as_head.length === 1 && ov.as_head[0].name === null && ov.as_head[0].invited_as === 'Anshul@Example.com', 'the head sees what they typed, not a name, until the invite is accepted');
ok(/NOT_FOUND/.test(await err(OTHER, `select public.staff_accept($1)`, [row])), 'another coach can\'t accept an invite meant for Anshul');
ok(!(await err(ANSHUL, `select public.staff_accept($1)`, [row])), 'Anshul accepts');
ov = await val(ANSHUL, `select public.staff_overview()`);
ok(ov.as_staff.length === 1 && ov.as_staff[0].head_name === 'Nina Park' && ov.as_staff[0].lifters.map((l) => l.name).sort().join() === 'Sarah Kim,Tom Baker', 'Anshul\'s list: Nina\'s team, Sarah and Tom');
ok(!JSON.stringify(ov).includes('@example.com'), 'no email in the helper\'s overview');
ov = await val(HEAD, `select public.staff_overview()`);
ok(ov.as_head[0].name === 'Anshul Date' && ov.as_head[0].status === 'active', 'the head sees Anshul Date, active');

// ------------------------------------------------------------ staff: what an assistant reads
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 1, 'assistant reads Sarah\'s sets');
ok(await n(ANSHUL, `select * from public.bodyweight where athlete_id = $1`, [SARAH]) === 1, 'assistant reads Sarah\'s weigh-ins');
ok(await n(ANSHUL, `select * from public.goals where athlete_id = $1`, [SARAH]) === 1, 'assistant reads Sarah\'s goals');
ok(await n(ANSHUL, `select * from public.programs where athlete_id = $1`, [SARAH]) === 1, 'assistant reads Sarah\'s program');
ok(await n(ANSHUL, `select * from public.messages where athlete_id = $1`, [SARAH]) === 1, 'assistant reads the head\'s thread with Sarah');
ok(await n(ANSHUL, `select * from public.form_checks where athlete_id = $1`, [SARAH]) === 1, 'assistant reads Sarah\'s form checks');
ok(await n(ANSHUL, `select * from storage.objects where name = $1`, [SARAH + '/clip.mp4']) === 1, 'assistant can open the clip');
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [DEV]) === 0, 'assistant reads nothing of a lifter outside the team');
// never billing, notes, health, profiles
ok(await n(ANSHUL, `select * from public.client_billing`) === 0, 'assistant can\'t read client_billing');
ok(await n(ANSHUL, `select * from public.client_payments`) === 0, 'assistant can\'t read client_payments');
ok(await n(ANSHUL, `select * from public.coach_notes`) === 0, 'assistant can\'t read the head\'s private notes');
ok(await n(ANSHUL, `select * from public.health_daily`) === 0, 'assistant can\'t read health data');
ok(await n(ANSHUL, `select * from public.profiles where id = $1`, [SARAH]) === 0, 'assistant can\'t read Sarah\'s profile row (her email)');
ok(await n(ANSHUL, `update public.client_billing set amount_cents = 0 returning id`) === 0, 'assistant can\'t change billing');
ok(await err(ANSHUL, `insert into public.client_payments (coach_id, athlete_id, amount_cents) values ($1, $2, 1)`, [HEAD, SARAH]), 'assistant can\'t record a payment');

// ------------------------------------------------------------ staff: what an assistant writes
ok(!(await err(ANSHUL, `insert into public.messages (coach_id, athlete_id, sender_id, body) values ($1, $2, $3, 'Anshul here')`, [HEAD, SARAH, ANSHUL])), 'assistant messages Sarah in the head\'s thread');
ok(await val(SARAH, `select sender_id from public.messages where body = 'Anshul here'`) === ANSHUL, 'Sarah sees the message, signed by Anshul');
ok(await err(ANSHUL, `insert into public.messages (coach_id, athlete_id, sender_id, body) values ($1, $2, $3, 'as Nina')`, [HEAD, SARAH, HEAD]), 'assistant can\'t sign a message as the head');
ok(await err(ANSHUL, `insert into public.messages (coach_id, athlete_id, sender_id, body) values ($1, $2, $3, 'own thread')`, [ANSHUL, SARAH, ANSHUL]), 'assistant can\'t open a thread of their own with Sarah');
ok(await n(ANSHUL, `update public.messages set read_at = now() returning id`) === 0, 'assistant can\'t mark the head\'s messages read');
const EDITED = JSON.stringify([{ days: [{ name: 'Edited by Anshul', exercises: [{ lift: 'squat', sets: [{ weight: 150, reps: 3, rpe: 8 }] }] }] }]);
ok(await n(ANSHUL, `update public.programs set weeks = $2::jsonb where athlete_id = $1 returning id`, [SARAH, EDITED]) === 1, 'assistant edits Sarah\'s program (its sets)');
ok(await val(SARAH, `select coach_id from public.programs where athlete_id = $1`, [SARAH]) === HEAD, 'the program stays the head\'s');
ok(await err(ANSHUL, `update public.programs set coach_id = $2 where athlete_id = $1`, [SARAH, ANSHUL]), 'assistant can\'t take the program over');
ok(await n(ANSHUL, `delete from public.programs where athlete_id = $1 returning id`, [SARAH]) === 0, 'assistant can\'t delete a program');
ok(await err(ANSHUL, `insert into public.programs (athlete_id, coach_id, name) values ($1, $2, 'x')`, [DEV, HEAD]), 'assistant can\'t insert a program');
ok(!(await err(ANSHUL, `select public.staff_reply_form_check($1, 'Brace harder')`, ['0000f000-0000-4000-8000-000000000001'])), 'assistant replies to a form check');
ok(await val(SARAH, `select coach_reply from public.form_checks`) === 'Brace harder', 'Sarah sees the reply');
// can't invite, remove or archive lifters, nor add staff to the head's team
ok(await err(ANSHUL, `update public.profiles set coach_id = null where id = $1`, [SARAH]) === null && await val(HEAD, `select count(*)::int from public.profiles where coach_id = $1`, [HEAD]) === 2, 'assistant can\'t remove a lifter (no row reached)');
ok(await err(ANSHUL, `select public.staff_update($1, 'assistant', true, '{}')`, [row]), 'assistant can\'t change their own role or scope');
const own = await val(ANSHUL, `select public.staff_invite('vera@example.com', 'assistant', true, '{}')`);
ok(typeof own === 'string' && !own.startsWith('ERR') && (await db.query(`select count(*)::int c from public.coach_staff where head_id = '${HEAD}' and staff_id = '${VIEWER}'`)).rows[0].c === 0, 'an assistant\'s own invite only ever makes them a head of their own team, never adds to Nina\'s');
await as(db, ANSHUL, `select public.staff_remove($1)`, [own]);
ok(await err(ANSHUL, `insert into public.invites (code, coach_id) values ('ABC123', $1)`, [HEAD]), 'assistant can\'t make an invite for the head');

// my_coaches for the lifter
const mc = await val(SARAH, `select public.my_coaches()`);
ok(Array.isArray(mc) && mc.length === 2 && mc[0].role === 'head' && mc[0].name === 'Nina Park' && mc[1].name === 'Anshul Date' && mc[1].role === 'assistant', 'Sarah\'s Coach screen: Nina (head) and Anshul (assistant)');
ok(!JSON.stringify(mc).includes('@'), 'no email in my_coaches');
ok(JSON.stringify(await val(DEV, `select public.my_coaches()`)) === '[]', 'a lifter without a coach: nobody');

// ------------------------------------------------------------ view only
const vrow = await val(HEAD, `select public.staff_invite('@vera.hidden', 'viewer', true, '{}')`);
ok(vrow === null, 'an unpublished handle finds nobody (null)');
const vrow2 = await val(HEAD, `select public.staff_invite('vera@example.com', 'viewer', false, $1::uuid[])`, ['{' + TOM + '}']);
await as(db, VIEWER, `select public.staff_accept($1)`, [vrow2]);
ok(await n(VIEWER, `select * from public.workout_logs where athlete_id = $1`, [TOM]) === 1, 'view only reads Tom (chosen)');
ok(await n(VIEWER, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'view only reads nothing of Sarah (not chosen)');
ok(await err(VIEWER, `insert into public.messages (coach_id, athlete_id, sender_id, body) values ($1, $2, $3, 'hi')`, [HEAD, TOM, VIEWER]), 'view only can\'t message');
ok(await n(VIEWER, `update public.programs set name = 'x' where athlete_id = $1 returning id`, [TOM]) === 0, 'view only can\'t edit the program');
ok(await err(VIEWER, `select public.staff_reply_form_check($1, 'x')`, ['0000f000-0000-4000-8000-000000000001']), 'view only can\'t reply to a form check');
const mcTom = await val(TOM, `select public.my_coaches()`);
ok(mcTom.length === 3 && mcTom.some((c) => c.name === 'Vera Holm' && c.role === 'viewer'), 'Tom sees Vera (view only) too');
ok(!(await val(SARAH, `select public.my_coaches()`)).some((c) => c.name === 'Vera Holm'), 'Sarah does not see Vera (not chosen for her)');

// ------------------------------------------------------------ seats: an assistant takes none
await db.exec(`insert into public.invites (code, coach_id) values ('SEAT01', '${HEAD}')`);   // Nina on Free: 2 lifters + 1 invite = full
ok(await val(HEAD, `select public.powa_handover_room($1, null)`, [HEAD]) === 'ERR permission denied for function powa_handover_room', 'the seat counter is not callable from the API');
ok((await db.query(`select public.powa_handover_room('${HEAD}', null) as r`)).rows[0].r === 0, 'Nina: 2 lifters + 1 invite on Free = 0 free; her two helpers count for nothing');
await db.exec(`delete from public.invites where code = 'SEAT01'`);

// ------------------------------------------------------------ removed = access gone
ok(!(await err(HEAD, `select public.staff_remove($1)`, [row])), 'the head removes Anshul');
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'removed: Anshul reads none of Sarah\'s sets');
ok(await n(ANSHUL, `select * from public.messages where athlete_id = $1`, [SARAH]) === 0, 'removed: nor the thread');
ok(await n(ANSHUL, `select * from storage.objects`) === 0, 'removed: nor the clip');
ok(await err(ANSHUL, `insert into public.messages (coach_id, athlete_id, sender_id, body) values ($1, $2, $3, 'still here?')`, [HEAD, SARAH, ANSHUL]), 'removed: can\'t message');
ok(await n(ANSHUL, `update public.programs set name = 'late edit' where athlete_id = $1 returning id`, [SARAH]) === 0, 'removed: can\'t edit the program');
ok((await val(SARAH, `select public.my_coaches()`)).length === 1, 'Sarah\'s Coach screen drops Anshul');
ok(await err(OTHER, `select public.staff_remove($1)`, [vrow2]), 'a stranger can\'t remove someone else\'s helper');

// ------------------------------------------------------------ the 19 Dec review's fixes (staff)
// re-add Anshul (also to check the old team's helpers lose a lifter who moves)
const row2 = await val(HEAD, `select public.staff_invite('anshul@example.com', 'assistant', true, '{}')`);
await as(db, ANSHUL, `select public.staff_accept($1)`, [row2]);
// M1: an assistant's program save follows the lifter's numbers rule
const XSS = JSON.stringify([{ days: [{ exercises: [{ sets: [{ weight: 100, reps: '<img src=x onerror=alert(1)>', rpe: 8 }] }] }] }]);
const FINE = JSON.stringify([{ days: [{ exercises: [{ sets: [{ weight: 102.5, reps: 'AMRAP', rpe: 8.5 }] }] }] }]);
ok(/numbers or plain text/.test(await err(ANSHUL, `update public.programs set weeks = $2::jsonb where athlete_id = $1`, [TOM, XSS])), 'M1: an assistant can\'t write markup into a set');
ok(await n(ANSHUL, `update public.programs set weeks = $2::jsonb where athlete_id = $1 returning id`, [TOM, FINE]) === 1, 'M1: numbers and short words still save');
ok(await n(HEAD, `update public.programs set weeks = $2::jsonb where athlete_id = $1 returning id`, [TOM, FINE]) === 1, 'M1: the head coach is not held by the assistant guard');
// L5: only the sets
ok(/nothing else/.test(await err(ANSHUL, `update public.programs set athlete_id = $2 where athlete_id = $1`, [TOM, SARAH])), 'L5: an assistant can\'t move a program to another lifter');
ok(/nothing else/.test(await err(ANSHUL, `update public.programs set name = 'Renamed' where athlete_id = $1`, [TOM])), 'L5: nor rename it (sets only)');
ok(await val(HEAD, `select name from public.programs where athlete_id = $1`, [TOM]) === 'Tom block', 'L5: the program is as it was');
// M2: intake stays between the lifter and their coach
ok(await n(HEAD, `select * from public.intake where athlete_id = $1`, [TOM]) === 1, 'M2: the head reads Tom\'s intake');
ok(await n(ANSHUL, `select * from public.intake where athlete_id = $1`, [TOM]) === 0, 'M2: an assistant never reads intake (phone, handles, injuries)');
// L1: nothing of the staff tables through the API
ok(/permission denied/.test(await err(HEAD, `select * from public.coach_staff`)), 'L1: the head can\'t select coach_staff (staff_id of an invite stays hidden)');
ok(/permission denied/.test(await err(ANSHUL, `select * from public.coach_staff_lifters`)), 'L1: nor coach_staff_lifters');
// L8: an assistant's message is stamped by the server and carries no card
ok(!(await err(ANSHUL, `insert into public.messages (coach_id, athlete_id, sender_id, body, created_at, read_at, meta) values ($1, $2, $3, 'backdated', '2020-01-01', now(), '{"type":"set","pr":true}')`, [HEAD, TOM, ANSHUL])), 'L8: the insert goes through');
const bd = (await db.query(`select created_at > now() - interval '1 minute' as fresh, read_at, meta from public.messages where body = 'backdated'`)).rows[0];
ok(bd.fresh && bd.read_at === null && bd.meta === null, 'L8: created_at is now, read_at empty, meta dropped: ' + JSON.stringify(bd));
ok(!(await err(TOM, `insert into public.messages (coach_id, athlete_id, sender_id, body, meta) values ($1, $2, $3, 'my set', '{"type":"set"}')`, [HEAD, TOM, TOM])) &&
  (await db.query(`select meta from public.messages where body = 'my set'`)).rows[0].meta?.type === 'set', 'L8: the lifter\'s own set cards are untouched');
// L4: a lifter who leaves drops out of the chosen lists
const pick = await val(HEAD, `select public.staff_invite('otto@example.com', 'viewer', false, $1::uuid[])`, ['{' + TOM + ',' + SARAH + '}']);
ok((await db.query(`select count(*)::int c from public.coach_staff_lifters where staff_row = '${pick}'`)).rows[0].c === 2, 'L4: Otto was chosen for Tom and Sarah');
await db.exec(`insert into auth.users values ('000000e6-0000-4000-8000-000000000016', 'p6@example.com');
  insert into public.profiles (id, name, user_type) values ('000000e6-0000-4000-8000-000000000016', 'Pat Six', 'athlete');
  update public.profiles set coach_id = '${HEAD}' where id = '000000e6-0000-4000-8000-000000000016'`);
await as(db, HEAD, `select public.staff_update($1, 'viewer', false, $2::uuid[])`, [pick, '{' + TOM + ',000000e6-0000-4000-8000-000000000016}']);
await db.exec(`update public.profiles set coach_id = null where id = '000000e6-0000-4000-8000-000000000016'`);
ok((await db.query(`select count(*)::int c from public.coach_staff_lifters where staff_row = '${pick}' and athlete_id = '000000e6-0000-4000-8000-000000000016'`)).rows[0].c === 0, 'L4: Pat left: their row in the chosen list is gone');
await as(db, HEAD, `select public.staff_remove($1)`, [pick]);
// L7: two-factor on every staff RPC
await db.exec(`select set_config('test.mfa', 'no', false)`);
for (const [q, args, who] of [[`select public.staff_remove($1)`, [row2], HEAD], [`select public.staff_overview()`, [], HEAD], [`select public.my_coaches()`, [], TOM], [`select public.handover_list()`, [], HEAD], [`select public.handover_cancel($1)`, ['00000000-0000-4000-8000-000000000000'], HEAD]])
  ok(/aal2_required/.test(String(await err(who, q, args))), 'L7: ' + q.replace('select public.', '') + ' asks for the code when two-factor is on');
await db.exec(`select set_config('test.mfa', '', false)`);
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [TOM]) === 1, 'L7: Anshul still helps (the refused removal changed nothing)');

// ------------------------------------------------------------ hand-over
ok(/NOT_YOUR_LIFTER/.test(await err(OTHER, `select public.handover_start($1, 'anshul@example.com', null)`, [SARAH])), 'only the current coach starts a hand-over');
ok(/NOT_YOUR_LIFTER/.test(await err(ANSHUL, `select public.handover_start($1, 'otto@example.com', null)`, [SARAH])), 'an assistant can\'t hand a lifter over');
ok(await val(HEAD, `select public.handover_start($1, 'tom@example.com', null)`, [SARAH]) === null && (await db.query(`select count(*)::int c from public.coach_handovers`)).rows[0].c === 0, 'a lifter\'s email is not a coach (null, nothing made)');
// L2: a lookup that finds someone is counted
const rl = async () => (await db.query(`select coalesce(sum(count), 0)::int c from public.edge_rate_limits where bucket = 'coach-lookup' and identity = '${HEAD}'`)).rows[0].c;
const before = await rl();
const hid = await val(HEAD, `select public.handover_start($1, '@otto.lifts', 'Moving cities')`, [SARAH]);
ok(typeof hid === 'string' && !hid.startsWith('ERR'), 'the head hands Sarah to Otto by handle: ' + hid);
ok(await rl() === before + 1, 'L2: the lookup that found Otto counted against the limit');
const before2 = await rl();
ok(/HANDOVER_WAITING/.test(await err(HEAD, `select public.handover_start($1, 'anshul@example.com', null)`, [SARAH])), 'one waiting hand-over per lifter');
ok(await rl() === before2, 'L2: refused before any lookup (nothing learnt, nothing counted)');
ok(await val(HEAD, `select public.handover_start($1, 'nina@example.com', null)`, [TOM]) === null && await rl() === before2 + 1, 'L2: your own email: null, and still counted');
// L1: names only once the receiver accepts; the lifter isn't asked before that
let lst = await val(HEAD, `select public.handover_list()`);
ok(lst.length === 1 && lst[0].to_name === null && lst[0].to_id === null && lst[0].to_as === '@otto.lifts', 'L1: before Otto accepts, Nina sees what she typed, not his name');
ok(JSON.stringify(await val(SARAH, `select public.handover_list()`)) === '[]', 'L1: Sarah sees nothing until Otto accepts');
ok((await val(OTHER, `select public.handover_list()`))[0].me === 'to', 'Otto sees it as the receiver');
ok(/permission denied/.test(await err(SARAH, `select * from public.coach_handovers`)), 'L1: nobody selects coach_handovers directly (to_as stays hidden)');
ok(/permission denied/.test(await err(HEAD, `update public.coach_handovers set coach_ok_at = now(), lifter_ok_at = now()`)), 'nobody writes coach_handovers directly');
// nobody accepts or confirms someone else's; the lifter can't confirm before the coach accepted
ok(/isn't for you/.test(await err(ANSHUL, `select public.handover_accept($1)`, [hid])), 'Anshul can\'t accept a hand-over meant for Otto');
ok(/isn't for you/.test(await err(HEAD, `select public.handover_accept($1)`, [hid])), 'the sending coach can\'t accept for Otto');
ok(/isn't for you/.test(await err(SARAH, `select public.handover_accept($1)`, [hid])), 'Sarah can\'t accept as the coach');
ok(/isn't for you/.test(await err(SARAH, `select public.handover_confirm($1)`, [hid])), 'Sarah can\'t confirm before Otto accepted');
ok(/NOT_FOUND/.test(await err(SARAH, `select public.handover_cancel($1)`, [hid])), 'nor cancel what she hasn\'t been shown');
ok(/isn't for you/.test(await err(TOM, `select public.handover_confirm($1)`, [hid])), 'Tom can\'t confirm Sarah\'s hand-over');
ok(/isn't for you/.test(await err(OTHER, `select public.handover_confirm($1)`, [hid])), 'Otto can\'t confirm for Sarah');
// seats: Otto on Free with 2 lifters + 1 invite = full
await db.exec(`insert into public.invites (code, coach_id) values ('OTTO01', '${OTHER}')`);
ok(/ATHLETE_LIMIT_REACHED/.test(await err(OTHER, `select public.handover_accept($1)`, [hid])), 'Otto\'s full plan: accept refused');
await db.exec(`delete from public.invites where code = 'OTTO01'`);
ok(await val(OTHER, `select public.handover_accept($1)`, [hid]) === 'pending', 'Otto accepts (a free seat): Sarah is asked');
ok(await val(SARAH, `select coach_id from public.profiles where id = $1`, [SARAH]) === HEAD, 'one yes: Sarah is still Nina\'s');
lst = await val(SARAH, `select public.handover_list()`);
ok(lst.length === 1 && lst[0].to_name === 'Otto Lind' && lst[0].me === 'lifter' && lst[0].to_as === null, 'Sarah now sees Nina handing her to Otto (never the email Nina typed)');
ok((await val(HEAD, `select public.handover_list()`))[0].to_name === 'Otto Lind', 'L1: and Nina sees Otto\'s name now he accepted');
// the seat Otto promised is held at the move
await db.exec(`insert into public.invites (code, coach_id) values ('OTTO02', '${OTHER}')`);
ok(/ATHLETE_LIMIT_REACHED/.test(await err(SARAH, `select public.handover_confirm($1)`, [hid])), 'the plan filled meanwhile: the move is refused, nothing changes');
ok(await val(HEAD, `select coach_id from public.profiles where id = $1`, [SARAH]) === HEAD && (await db.query(`select status from public.coach_handovers where id = '${hid}'`)).rows[0].status === 'pending', 'still Nina\'s, still waiting');
await db.exec(`delete from public.invites where code = 'OTTO02'`);
// L6: a receiver who is no longer a coach account can't take her
await db.exec(`update public.profiles set user_type = 'athlete' where id = '${OTHER}'`);
ok(/NOT_COACH/.test(await err(SARAH, `select public.handover_confirm($1)`, [hid])), 'L6: the new coach stopped being a coach: refused');
await db.exec(`update public.profiles set user_type = 'coach' where id = '${OTHER}'`);
// the lifter says yes: it moves
ok(await val(SARAH, `select public.handover_confirm($1)`, [hid]) === 'done', 'Sarah confirms: done');
ok(await val(SARAH, `select coach_id from public.profiles where id = $1`, [SARAH]) === OTHER, 'Sarah is Otto\'s now');
ok(/Edited by Anshul/.test(JSON.stringify(await val(OTHER, `select weeks from public.programs where athlete_id = $1`, [SARAH]))), 'Otto sees the program she was given (with the assistant\'s edit)');
ok(await val(OTHER, `select coach_id from public.programs where athlete_id = $1`, [SARAH]) === OTHER, 'the program is Otto\'s to edit');
ok(await n(OTHER, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 1, 'Otto sees her logged sets');
ok(await n(OTHER, `select * from public.goals where athlete_id = $1`, [SARAH]) === 1, 'Otto sees her goals');
ok(await n(OTHER, `select * from public.client_billing`) === 0 && await n(OTHER, `select * from public.client_payments`) === 0, 'Otto never sees Nina\'s ledger');
ok(await n(OTHER, `select * from public.coach_notes`) === 0, 'Otto never sees Nina\'s private notes');
ok(await n(OTHER, `select * from public.messages where athlete_id = $1`, [SARAH]) === 0, 'Otto doesn\'t see Nina\'s thread');
ok((await db.query(`select count(*)::int c from public.coach_notes where coach_id = '${HEAD}'`)).rows[0].c === 1 && (await db.query(`select count(*)::int c from public.client_billing where coach_id = '${HEAD}'`)).rows[0].c === 1, 'Nina\'s notes and ledger rows are still Nina\'s (nothing moved or deleted)');
ok(await n(ANSHUL, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'Nina\'s assistant loses Sarah at once');
ok(await n(HEAD, `select * from public.workout_logs where athlete_id = $1`, [SARAH]) === 0, 'Nina no longer reads Sarah');
ok(/no longer waiting/.test(await err(OTHER, `select public.handover_cancel($1)`, [hid])), 'a finished hand-over can\'t be cancelled');

// a hand-over with leaver_keeps_program off still keeps the program
await db.exec(`update public.profiles set leaver_keeps_program = false where id = '${HEAD}'`);
const h2 = await val(HEAD, `select public.handover_start($1, 'otto@example.com', null)`, [TOM]);
ok(/ATHLETE_LIMIT_REACHED/.test(await err(OTHER, `select public.handover_accept($1)`, [h2])), 'Otto is full (3 of 3 on Free): refused');
await db.exec(`update public.profiles set subscription_tier = 'basic' where id = '${OTHER}'`);
ok(await val(OTHER, `select public.handover_accept($1)`, [h2]) === 'pending', 'Otto upgrades and accepts');
ok(await val(TOM, `select public.handover_confirm($1)`, [h2]) === 'done', 'Tom confirms: done');
ok(await val(OTHER, `select name from public.programs where athlete_id = $1`, [TOM]) === 'Tom block', 'Tom\'s program moved with him though Nina\'s leaver choice is "remove it"');

// cancel: each of the three, while it waits; then nobody can finish it
for (const [who, label] of [[OTHER, 'the sending coach'], [LIFTER2, 'the lifter'], [VIEWER, 'the receiving coach']]) {
  const h = await val(OTHER, `select public.handover_start($1, 'vera@example.com', null)`, [LIFTER2]);
  if (who === LIFTER2) await as(db, VIEWER, `select public.handover_accept($1)`, [h]);   // the lifter is asked once Vera accepted
  ok(!(await err(who, `select public.handover_cancel($1)`, [h])), label + ' cancels');
  ok(/no longer waiting/.test(await err(VIEWER, `select public.handover_accept($1)`, [h])) && /no longer waiting|isn't for you/.test(await err(LIFTER2, `select public.handover_confirm($1)`, [h])), 'after ' + label + ' cancels nobody can finish it');
}
const h3 = await val(OTHER, `select public.handover_start($1, 'vera@example.com', null)`, [LIFTER2]);
ok(/NOT_FOUND/.test(await err(HEAD, `select public.handover_cancel($1)`, [h3])), 'a coach outside it can\'t cancel');
// L3: the lifter leaves meanwhile: what waited is cancelled at once (and a new coach isn't blocked)
await as(db, VIEWER, `select public.handover_accept($1)`, [h3]);
await db.exec(`update public.profiles set coach_id = null where id = '${LIFTER2}'`);
ok((await db.query(`select status from public.coach_handovers where id = '${h3}'`)).rows[0].status === 'cancelled', 'L3: a change of coach cancels the waiting hand-over');
ok(/no longer waiting/.test(await err(LIFTER2, `select public.handover_confirm($1)`, [h3])) && await val(LIFTER2, `select coach_id from public.profiles where id = $1`, [LIFTER2]) === null, 'a lifter who already left is not moved');
// L3: 21 days and it lapses
const h4 = await val(OTHER, `select public.handover_start($1, 'vera@example.com', null)`, [LIFTER3]);
await db.exec(`update public.coach_handovers set created_at = now() - interval '22 days' where id = '${h4}'`);
ok((await val(OTHER, `select public.handover_list()`)).find((x) => x.id === h4).status === 'cancelled', 'L3: a hand-over older than 21 days reads cancelled');
ok(typeof (await val(OTHER, `select public.handover_start($1, 'vera@example.com', null)`, [LIFTER3])) === 'string', 'L3: and a new one can start');

// anon gets nothing
ok(/permission denied/.test(await err(null, `select public.handover_list()`)), 'anon can\'t call handover_list');
ok(/permission denied/.test(await err(null, `select public.staff_overview()`)), 'anon can\'t call staff_overview');
ok(/permission denied/.test(await err(SARAH, `select public.powa_find_coach('otto@example.com')`)), 'the coach finder is not callable from the API');
// lookups are rate limited
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = /RATE_LIMIT/.test(String(await err(HEAD, `select public.staff_invite('nobody${i}@example.com', 'viewer', true, '{}')`)));
ok(limited, 'email lookups are rate limited (20 an hour)');

done();
