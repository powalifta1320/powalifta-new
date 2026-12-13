// sql/migration-coach-decisions-2026-12-13.sql in PGlite (STATUS-check row 110; the owner's decisions of 13 Dec 2026).
//   D14: when a lifter leaves, the coach decides whether they keep the program. The coach's standing choice
//        (profiles.leaver_keeps_program) when the lifter ends it; the coach's answer for one lifter through
//        coach_release_lifter(p_athlete, p_keep). "Don't keep" takes the coach's program out of the slot and keeps the
//        lifted sets only as the lifter's own past block; workout_logs and a program the lifter owns are never touched.
//   D25: reopen_schedule_request: Undo after Approve puts the request back to waiting (the lifter's current coach,
//        an answer from the last hour).
//   D26/D21: an invite's program lands with a start date (the lifter's next training day, else the coming Monday).
// On the live shapes: programs (athlete_id unique, starts_on), program_blocks with row 103's columns and read policy,
// schedule_requests with its guard and policies (its own migration file), intake, the row-59 release function and the
// 22 Oct trigger as live has them.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/coach-decisions-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('coach-decisions-sql');

const COACH = U.C, SARAH = U.A, TOM = U.B, DEV = U.D, ADMIN = U.ADMIN;
const LIVE = `
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null, weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), maxes jsonb, rev bigint not null default 0,
    starts_on date, meet_date date, constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create policy programs_coach_live on public.programs to authenticated
    using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id))
    with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now(), lifter_only boolean not null default false, moved_by uuid, moved_row jsonb, moved_seen_at timestamptz);
  alter table public.program_blocks enable row level security;
  create policy program_blocks_read on public.program_blocks for select to authenticated using (athlete_id = (select auth.uid())
    or (not lifter_only and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid()))));
  create table public.intake (athlete_id uuid primary key, coach_id uuid, answers jsonb not null default '{}'::jsonb);
  -- 22 Oct (migration-security-2026-10-22.sql): the program becomes the lifter's copy, always
  create function public.programs_release_on_coach_change() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
  begin
    if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
      update public.programs set coach_id = new.id, updated_at = now() where athlete_id = new.id and coach_id = old.coach_id and coach_id <> new.id;
    end if;
    return null;
  end $$;
  create trigger trg_programs_release_on_coach_change after update of coach_id on public.profiles for each row execute function public.programs_release_on_coach_change();
  -- row 59
  create function public.coach_release_lifter(p_athlete uuid) returns void language plpgsql security definer set search_path = public as $$
  begin
    if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
    if p_athlete is null or not (public.is_current_coach_of(p_athlete) or public.is_admin()) then
      raise exception 'Only this lifter''s coach can take them off the roster' using errcode = '42501';
    end if;
    update public.profiles set coach_id = null where id = p_athlete and coach_id is not null;
  end $$;
  revoke all on function public.coach_release_lifter(uuid) from public, anon;
  grant execute on function public.coach_release_lifter(uuid) to authenticated;
  -- row 105's table, the columns the trigger reads
  create table public.invite_programs (code text primary key, coach_id uuid not null, weeks jsonb not null default '[]'::jsonb,
    landed_athlete uuid, landed_program uuid, landed_kept text, landed_at timestamptz);
`;
// A block with a lifted squat set, an open one, and a whole day not lifted.
const WEEKS = JSON.stringify([
  { number: 1, days: [
    { name: 'Squat day', exercises: [{ lift: 'squat', sets: [
      { weight: 140, reps: 5, rpe: 8, completed: true, completedAt: '2026-12-08T18:00:00Z', actualRpe: 8 },
      { weight: 140, reps: 5, rpe: 8, completed: false }] },
      { lift: 'other', exerciseName: 'Row', sets: [{ weight: 60, reps: 10, completed: false }] }] },
    { name: 'Bench day', exercises: [{ lift: 'bench', sets: [{ weight: 100, reps: 5, completed: false }] }] }] },
  { number: 2, days: [{ name: 'Squat day', exercises: [{ lift: 'squat', sets: [{ weight: 145, reps: 5, completed: false }] }] }] }]);
const UNLIFTED = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'bench', sets: [{ weight: 100, reps: 5, completed: false }] }] }] }]);
const progOf = async (db, who) => (await db.query(`select coach_id, name, weeks, starts_on::text from public.programs where athlete_id = $1`, [who])).rows[0] || null;
const blocksOf = async (db, who) => (await db.query(`select coach_id, name, weeks, stats, started_on::text, ended_on::text, lifter_only from public.program_blocks where athlete_id = $1`, [who])).rows;
const logsOf = async (db, who) => (await db.query(`select count(*)::int n from public.workout_logs where athlete_id = $1`, [who])).rows[0].n;
const link = async (db, who, coach, weeks, owner) => {
  await db.exec(`update public.profiles set coach_id = '${coach}' where id = '${who}'`);
  await db.query(`delete from public.programs where athlete_id = $1`, [who]);
  await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'Base block', $3::jsonb)`, [who, owner || coach, weeks || WEEKS]);
  await db.query(`insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, e1rm, date) values ($1, 'squat', 140, 5, 8, 163, '2026-12-08')`, [who]);
};

const db = await world(LIVE);
ok(!(await run(db, read('sql/migration-schedule-requests-2026-10-28.sql'))), 'schedule_requests loads (its own file)');

// ---------- before ----------
ok(await statusRow(db, 110) === false, 'row 110 reads false before');
await link(db, SARAH, COACH);
await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
ok((await progOf(db, SARAH)).coach_id === SARAH, 'before: leaving makes the program the lifter\'s copy (today\'s behaviour)');

// ---------- the migration ----------
const r1 = await run(db, read('sql/migration-coach-decisions-2026-12-13.sql')), r2 = await run(db, read('sql/migration-coach-decisions-2026-12-13.sql'));
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 110) === true, 'row 110 reads true after');
ok((await db.query(`select leaver_keeps_program from public.profiles where id = $1`, [COACH])).rows[0].leaver_keeps_program === true, 'the standing choice defaults to keep');

// ---------- D14: the lifter leaves; the standing choice ----------
await link(db, SARAH, COACH);
const left = await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
ok(!left.err && (await progOf(db, SARAH)).coach_id === SARAH && (await blocksOf(db, SARAH)).length === 0, 'default (keep): the program stays as the lifter\'s copy, nothing else moves');

const set = await as(db, COACH, `update public.profiles set leaver_keeps_program = false where id = $1 returning leaver_keeps_program`, [COACH]);
ok(!set.err && set.rows[0].leaver_keeps_program === false, 'the coach sets "they don\'t keep my program" on their own profile');
const other = await as(db, DEV, `update public.profiles set leaver_keeps_program = true where id = $1`, [COACH]);
ok(!other.err && other.n === 0, 'nobody else can change the coach\'s choice');

await link(db, SARAH, COACH);
const sees = await as(db, SARAH, `select public.my_coach_leaver_keeps() as k`);
ok(!sees.err && sees.rows[0].k === false, 'the lifter reads their coach\'s choice before leaving (my_coach_leaver_keeps: false)');
const noCoach = await as(db, TOM, `select public.my_coach_leaver_keeps() as k`);
ok(!noCoach.err && noCoach.rows[0].k === null, 'a lifter with no coach reads null');
const anonK = await as(db, null, `select public.my_coach_leaver_keeps() as k`);
ok(anonK.err && /permission denied/i.test(anonK.err), 'anon can\'t read it');

const left2 = await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
ok(!left2.err && (await progOf(db, SARAH)) === null, 'don\'t keep: the coach\'s program leaves the lifter\'s slot when they leave');
const kept = await blocksOf(db, SARAH);
const kw = kept[0] && kept[0].weeks;
ok(kept.length === 1 && kept[0].lifter_only === true && kept[0].name === 'Base block' && kept[0].coach_id === COACH, 'what they lifted is kept as their own past block: ' + JSON.stringify(kept.map(b => [b.name, b.lifter_only])));
ok(kw && kw.length === 1 && kw[0].days.length === 1 && kw[0].days[0].exercises.length === 1 && kw[0].days[0].exercises[0].sets.length === 1
  && kw[0].days[0].exercises[0].sets[0].weight === 140 && kw[0].days[0].exercises[0].sets[0].completed === true,
  'only the lifted set: no open set, no unlifted day, no week 2: ' + JSON.stringify(kw));
ok(kept[0] && kept[0].stats.done === 1 && kept[0].started_on === '2026-12-08' && kept[0].ended_on === '2026-12-08', 'its stats and dates: ' + JSON.stringify(kept[0] && [kept[0].stats, kept[0].started_on]));
ok(await logsOf(db, SARAH) >= 2, 'workout_logs untouched (history, e1RM, PRs)');
const coachReads = await as(db, COACH, `select id from public.program_blocks where athlete_id = $1`, [SARAH]);
ok(!coachReads.err && coachReads.rows.length === 0, 'the old coach reads none of it');

// nothing lifted: no block at all
await db.query(`delete from public.program_blocks`);
await link(db, SARAH, COACH, UNLIFTED);
await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
ok((await progOf(db, SARAH)) === null && (await blocksOf(db, SARAH)).length === 0, 'don\'t keep, nothing lifted: the program goes, no empty past block');

// the lifter's own program is never touched
await link(db, SARAH, COACH, WEEKS, SARAH);
await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
const own = await progOf(db, SARAH);
ok(own && own.coach_id === SARAH && own.weeks.length === 2, 'a program the lifter owns stays exactly as it was');

// joining another coach is leaving too
await db.query(`delete from public.program_blocks`);
await link(db, SARAH, COACH);
await db.exec(`update public.profiles set coach_id = '${ADMIN}' where id = '${SARAH}'`);
ok((await progOf(db, SARAH)) === null && (await blocksOf(db, SARAH)).length === 1, 'switching to another coach follows the old coach\'s choice');

// a lifter can't force "keep" by setting the switch themselves
await db.query(`delete from public.program_blocks`);
await link(db, SARAH, COACH);
const forced = await as(db, SARAH, `select set_config('powa.release_keep', 'on', true), (select 1 from (select 1) x) as y`);
await as(db, SARAH, `update public.profiles set coach_id = null where id = $1`, [SARAH]);
ok((await progOf(db, SARAH)) === null, 'a release_keep setting from anyone but the old coach is ignored' + (forced.err ? ' (' + forced.err + ')' : ''));

// ---------- D14: the coach removes, with an answer for this lifter ----------
const REL = `select public.coach_release_lifter($1, $2)`;
await db.exec(`update public.profiles set leaver_keeps_program = false where id = '${COACH}'`);
await db.query(`delete from public.program_blocks`);
await link(db, SARAH, COACH);
const keepOne = await as(db, COACH, REL, [SARAH, true]);
ok(!keepOne.err && (await progOf(db, SARAH)).coach_id === SARAH, 'Remove with Keep: the lifter keeps it, whatever the standing choice: ' + (keepOne.err || 'ok'));
await db.exec(`update public.profiles set leaver_keeps_program = true where id = '${COACH}'`);
await link(db, SARAH, COACH);
const dropOne = await as(db, COACH, REL, [SARAH, false]);
ok(!dropOne.err && (await progOf(db, SARAH)) === null && (await blocksOf(db, SARAH)).length === 1, 'Remove with Don\'t keep: the program goes, the lifted set stays theirs: ' + (dropOne.err || 'ok'));
ok((await db.query(`select coach_id from public.profiles where id = $1`, [SARAH])).rows[0].coach_id === null, 'and they are off the roster');
ok(await logsOf(db, SARAH) >= 1, 'workout_logs untouched');
const guc = (await db.query(`select coalesce(current_setting('powa.release_keep', true), '') v`)).rows[0].v;
ok(guc === '', 'the answer doesn\'t outlive the call');

await link(db, SARAH, COACH);
const strangerRel = await as(db, DEV, REL, [SARAH, false]);
ok(strangerRel.err && /Only this lifter/.test(strangerRel.err) && (await progOf(db, SARAH)).coach_id === COACH, 'another account can\'t remove them');
const selfRel = await as(db, SARAH, REL, [SARAH, false]);
ok(selfRel.err && (await progOf(db, SARAH)).coach_id === COACH, 'the lifter can\'t call it');
const anonRel = await as(db, null, REL, [SARAH, false]);
ok(anonRel.err && /permission denied/i.test(anonRel.err), 'anon can\'t call it');
const oneArg = await as(db, COACH, `select public.coach_release_lifter($1)`, [SARAH]);
ok(!oneArg.err && (await progOf(db, SARAH)).coach_id === SARAH, 'the one-argument version (old app builds) still works, with the standing choice (keep)');
const adminRel = await (async () => { await link(db, SARAH, COACH); return as(db, ADMIN, REL, [SARAH, false]); })();
ok(!adminRel.err && (await progOf(db, SARAH)) === null, 'an admin can release with an answer too');

// ---------- D25: re-open ----------
await link(db, SARAH, COACH);
const mon = (await db.query(`select (date_trunc('week', current_date))::date::text d`)).rows[0].d;
const filed = await as(db, SARAH, `insert into public.schedule_requests (athlete_id, week_start, days) values ($1, $2, '{Fri}') returning id`, [SARAH, mon]);
ok(!filed.err, 'the lifter files a busy week: ' + (filed.err || 'ok'));
const rid = filed.rows && filed.rows[0].id;
const appr = await as(db, COACH, `update public.schedule_requests set status = 'approved' where id = $1 and status = 'pending' returning status, decided_at`, [rid]);
ok(!appr.err && appr.rows[0].status === 'approved' && appr.rows[0].decided_at, 'the coach approves');
const back = await as(db, COACH, `update public.schedule_requests set status = 'pending' where id = $1 returning status`, [rid]);
ok(!back.err && back.n === 0, 'before: a plain update can\'t put it back (the policy only moves pending)');
const REOPEN = `select (r).status, (r).decided_at from (select public.reopen_schedule_request($1) as r) x`;
const lifterTry = await as(db, SARAH, REOPEN, [rid]);
ok(lifterTry.err, 'the lifter can\'t re-open it');
const devTry = await as(db, DEV, REOPEN, [rid]);
ok(devTry.err && /not your lifter/.test(devTry.err), 'another account can\'t');
const anonTry = await as(db, null, REOPEN, [rid]);
ok(anonTry.err && /permission denied/i.test(anonTry.err), 'anon can\'t');
const re = await as(db, COACH, REOPEN, [rid]);
ok(!re.err && re.rows[0].status === 'pending' && re.rows[0].decided_at === null, 'the coach\'s Undo: waiting again, no decided time: ' + (re.err || JSON.stringify(re.rows)));
const lifterSees = await as(db, SARAH, `select status from public.schedule_requests where id = $1`, [rid]);
ok(lifterSees.rows[0].status === 'pending', 'the lifter sees it waiting');
const again = await as(db, COACH, REOPEN, [rid]);
ok(!again.err && again.rows[0].status === 'pending', 'twice: nothing more happens');
const appr2 = await as(db, COACH, `update public.schedule_requests set status = 'approved' where id = $1 and status = 'pending' returning status`, [rid]);
ok(!appr2.err && appr2.rows[0].status === 'approved', 'it can be approved again');
await db.exec(`alter table public.schedule_requests disable trigger trg_schedule_requests_guard`);
await db.query(`update public.schedule_requests set decided_at = now() - interval '2 hours' where id = $1`, [rid]);
await db.exec(`alter table public.schedule_requests enable trigger trg_schedule_requests_guard`);
const old = await as(db, COACH, REOPEN, [rid]);
ok(old.err && /over an hour/.test(old.err), 'an answer over an hour old is not re-opened: ' + (old.err || 'it was'));
await db.query(`update public.schedule_requests set decided_at = now() where id = $1`, [rid]);
await db.exec(`update public.profiles set coach_id = null where id = '${SARAH}'`);
const gone = await as(db, COACH, REOPEN, [rid]);
ok(gone.err, 'a lifter who left: not re-opened');

// ---------- D26 / D21: next training day, and an invite's program landing ----------
const NEXT = `select public.powa_next_training_day($1, $2::date)::text as d`;
await db.query(`insert into public.intake (athlete_id, answers) values ($1, '{"days":["Mon","Wed","Fri"]}')`, [TOM]);
const n1 = (await db.query(NEXT, [TOM, '2026-12-15'])).rows[0].d;   // a Tuesday
ok(n1 === '2026-12-16', 'Tue, trains Mon/Wed/Fri: Wednesday (' + n1 + ')');
const n2 = (await db.query(NEXT, [TOM, '2026-12-19'])).rows[0].d;   // a Saturday
ok(n2 === '2026-12-21', 'Sat: the Monday after (' + n2 + ')');
const n3 = (await db.query(NEXT, [TOM, '2026-12-16'])).rows[0].d;   // a Wednesday (trains today): the next one
ok(n3 === '2026-12-18', 'Wed, a training day: Friday, the next one (' + n3 + ')');
const n4 = (await db.query(NEXT, [DEV, '2026-12-17'])).rows[0].d;   // no intake, a Thursday
ok(n4 === '2026-12-21', 'no intake: the coming Monday (' + n4 + ')');
const n5 = (await db.query(NEXT, [DEV, '2026-12-14'])).rows[0].d;   // no intake, a Monday
ok(n5 === '2026-12-14', 'no intake, on a Monday: today (' + n5 + ')');
const callNext = await as(db, TOM, NEXT, [TOM, '2026-12-15']);
ok(callNext.err && /permission denied/i.test(callNext.err), 'nobody calls it through the API');

await db.query(`delete from public.programs where athlete_id = $1`, [DEV]);
const pid = (await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'Invite block', '[]') returning id`, [DEV, COACH])).rows[0].id;
await db.query(`insert into public.invite_programs (code, coach_id) values ('ABC123', $1)`, [COACH]);
await db.query(`update public.invite_programs set landed_athlete = $1, landed_program = $2, landed_at = now() where code = 'ABC123'`, [DEV, pid]);
const expect = (await db.query(`select public.powa_next_training_day($1, current_date)::text d`, [DEV])).rows[0].d;
ok((await progOf(db, DEV)).starts_on === expect, 'a landed invite program gets its start date: ' + (await progOf(db, DEV)).starts_on + ' = ' + expect);
await db.query(`update public.programs set starts_on = '2027-01-04' where id = $1`, [pid]);
await db.query(`insert into public.invite_programs (code, coach_id, landed_athlete, landed_program) values ('XYZ789', $1, $2, $3)`, [COACH, DEV, pid]);
await db.query(`update public.invite_programs set landed_at = now() where code = 'XYZ789'`);
ok((await progOf(db, DEV)).starts_on === '2027-01-04', 'a program with its own start keeps it');

// without invite_programs it loads, and row 110 still reads true
const db2 = await world(LIVE.replace(/create table public\.invite_programs[\s\S]*?\);\n/, ''));
await run(db2, read('sql/migration-schedule-requests-2026-10-28.sql'));
ok(!(await run(db2, read('sql/migration-coach-decisions-2026-12-13.sql'))), 'it loads where invites carry no program (row 105 not run)');
ok(await statusRow(db2, 110) === true, 'row 110 true there too');

// before row 103: it stops with nothing changed
const db3 = await world(LIVE.replace('lifter_only boolean not null default false,', '').replace('(not lifter_only and ', '(true and '));
await run(db3, read('sql/migration-schedule-requests-2026-10-28.sql'));
const stop = await run(db3, read('sql/migration-coach-decisions-2026-12-13.sql'));
await run(db3, 'rollback');
ok(stop && /row 103/.test(stop) && !(await db3.query(`select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'leaver_keeps_program'`)).rows.length,
  'without row 103 it stops, nothing changed: ' + (stop || 'it ran'));

done();
