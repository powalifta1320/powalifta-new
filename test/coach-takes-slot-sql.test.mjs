// sql/migration-coach-takes-slot-2026-12-10.sql in PGlite (STATUS-check row 102; QA walk 2 WALK2-F1). On the live
// programs table (athlete_id unique, coach_id not null) with the live policies (programs_athlete_* as merged since
// migration-rls-perf-2026-10-28.sql, programs_coach_live, guard_program_coach) and program_blocks with its live
// policies: a coach's save for a lifter who has their own program (a training log, a shelf or bought program, a block
// kept from an old coach) is refused 23505 "programs_athlete_id_key", exactly as walk 2 saw; the coach can't see,
// change or delete that row. coach_take_program_slot keeps the program as a past block (the lifter's, no coach, readable by the lifter only),
// removes the row, and the coach's insert then lands; it does nothing for anyone but the lifter's current coach, is
// a no-op on the coach's own program, never drops logged training without program_blocks, and runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/coach-takes-slot-sql.test.mjs
import { isDeepStrictEqual } from 'node:util';
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('coach-takes-slot-sql');

const COACH = U.C, LOU = U.A, OTHER = U.B, STRANGER = U.D;   // Nina coaches Sarah ("Lou"); Tom is a solo lifter
const PROGRAMS = `
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null, weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), maxes jsonb, rev bigint not null default 0,
    starts_on date, meet_date date, constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create policy programs_admin_all on public.programs to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
  create policy programs_athlete_delete_own on public.programs for delete to authenticated
    using (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid())));
  create policy programs_athlete_insert on public.programs for insert to authenticated
    with check (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid())
      or coach_id = (select p.coach_id from public.profiles p where p.id = (select auth.uid()))));
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create policy programs_athlete_update on public.programs for update to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
  create policy programs_coach_live on public.programs to authenticated
    using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id))
    with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create function public.guard_program_coach() returns trigger language plpgsql set search_path = public as $$
  begin
    if current_user not in ('anon', 'authenticated') then return new; end if;
    if auth.uid() is not null and old.athlete_id = auth.uid() and new.coach_id is distinct from old.coach_id then new.coach_id := old.coach_id; end if;
    return new;
  end $$;
  create trigger programs_guard_coach before update on public.programs for each row execute function public.guard_program_coach();
`;
const BLOCKS = `
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now());
  alter table public.program_blocks enable row level security;
  create policy program_blocks_read on public.program_blocks for select to authenticated using (athlete_id = (select auth.uid())
    or exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())));
  create policy program_blocks_insert on public.program_blocks for insert to authenticated with check (
    (coach_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())))
    or (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid()))));
  create policy program_blocks_delete on public.program_blocks for delete to authenticated using (
    (coach_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())))
    or (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid()))));
`;
// A training log with one logged bench set and one open set (what "Log a session" writes), and a coach's block.
const LOG_WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Wed 10 Dec', log: true, exercises: [{ lift: 'bench', sets: [
  { weight: 80, reps: 5, completed: true, completedAt: '2026-12-10T18:02:00Z', actualRpe: 7 }, { weight: 80, reps: 5, completed: false }] }] }] }]);
const COACH_WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'bench', sets: [{ weight: 100, reps: 5, rpe: 7 }] }] }] }]);
const SAVE = `insert into public.programs (id, athlete_id, coach_id, name, weeks) values (gen_random_uuid(), $1, $2, 'Block 1', $3::jsonb)`;
const TAKE = `select public.coach_take_program_slot($1) as r`;

const db = await world(PROGRAMS + BLOCKS);
await db.exec(`update public.profiles set coach_id = '${COACH}' where id = '${LOU}'`);
await db.exec(`insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, e1rm, date) values ('${LOU}', 'bench', 80, 5, 7, 96, '2026-12-10')`);

// (b) Lou is coached, logged before having a program: the log is his own row (coach_id = Lou), allowed by his policies.
const lifterLog = await as(db, LOU, `insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $1, 'Training log', $2::jsonb)`, [LOU, LOG_WEEKS]);
ok(!lifterLog.err, 'the coached lifter writes his own training log row: ' + (lifterLog.err || 'ok'));

// The fault, with the real policies: the coach can't see the row, can't change it, can't delete it; the insert is 23505.
const sees = await as(db, COACH, `select id from public.programs where athlete_id = $1`, [LOU]);
ok(!sees.err && sees.rows.length === 0, 'the coach does not see the lifter\'s own program');
const upd = await as(db, COACH, `update public.programs set coach_id = $2 where athlete_id = $1`, [LOU, COACH]);
ok(!upd.err && upd.n === 0, 'the coach can\'t take it over by an update (0 rows)');
const del = await as(db, COACH, `delete from public.programs where athlete_id = $1`, [LOU]);
ok(!del.err && del.n === 0, 'the coach can\'t delete it (0 rows)');
const refused = await as(db, COACH, SAVE, [LOU, COACH, COACH_WEEKS]);
ok(refused.err && /programs_athlete_id_key/.test(refused.err), 'the coach\'s save is refused on programs_athlete_id_key: ' + (refused.err || 'it worked'));

// The migration.
ok(await statusRow(db, 102) === false, 'row 102 false before');
const r1 = await run(db, read('sql/migration-coach-takes-slot-2026-12-10.sql')), r2 = await run(db, read('sql/migration-coach-takes-slot-2026-12-10.sql'));
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 102) === true, 'row 102 true after');

// Nobody but the lifter's current coach.
const anon = await as(db, null, TAKE, [LOU]);
ok(anon.err && /permission denied/i.test(anon.err), 'anon can\'t call it: ' + (anon.err || 'it ran'));
const self = await as(db, LOU, TAKE, [LOU]);
ok(self.err && /not your lifter/.test(self.err), 'the lifter can\'t call it on himself');
const stranger = await as(db, STRANGER, TAKE, [LOU]);
ok(stranger.err && /not your lifter/.test(stranger.err), 'another account can\'t call it on Lou');
const notMine = await as(db, COACH, TAKE, [OTHER]);
ok(notMine.err && /not your lifter/.test(notMine.err), 'the coach can\'t call it on a lifter who isn\'t theirs');
ok((await db.query(`select count(*)::int n from public.programs where athlete_id = $1`, [LOU])).rows[0].n === 1, 'nothing changed after the refused calls');

// The coach makes room: the log is kept as Lou's past block, the row goes, the coach's save lands.
const took = await as(db, COACH, TAKE, [LOU]);
const res = took.rows && took.rows[0] && took.rows[0].r;
ok(!took.err && res && res.status === 'taken' && res.block_id, 'the coach takes the slot: ' + (took.err || JSON.stringify(res)));
const blk = (await db.query(`select athlete_id, coach_id, name, weeks, stats, started_on::text, ended_on::text from public.program_blocks`)).rows;
ok(blk.length === 1 && blk[0].athlete_id === LOU && blk[0].coach_id === null && blk[0].name === 'Training log', 'the log is Lou\'s own past block: ' + JSON.stringify(blk.map(b => [b.coach_id, b.name])));
ok(blk[0] && isDeepStrictEqual(blk[0].weeks, JSON.parse(LOG_WEEKS)), 'the past block holds the log exactly as it was');
ok(blk[0] && blk[0].stats.sets === 2 && blk[0].stats.done === 1 && blk[0].stats.sessions === 1 && blk[0].started_on === '2026-12-10' && blk[0].ended_on === '2026-12-10',
  'its stats and dates are the app\'s blockFromProgram ones: ' + JSON.stringify(blk[0] && [blk[0].stats, blk[0].started_on, blk[0].ended_on]));
const louSees = await as(db, LOU, `select name from public.program_blocks`);
ok(!louSees.err && louSees.rows.length === 1, 'Lou sees his past block');
const coachSees = await as(db, COACH, `select name from public.program_blocks`);
// REV-S06 (review 10 Dec): the lifter's own program, kept, is the lifter's to read: never the new coach's.
ok(!coachSees.err && coachSees.rows.length === 0, 'his new coach does not read his own kept program: ' + (coachSees.err || coachSees.rows.length));
const coachDelBlk = await as(db, COACH, `delete from public.program_blocks`);
ok(!coachDelBlk.err && coachDelBlk.n === 0, 'the coach can\'t delete the lifter\'s own past block');
ok((await db.query(`select count(*)::int n from public.workout_logs where athlete_id = $1`, [LOU])).rows[0].n === 1, 'the logged set in workout_logs is untouched');
const saved = await as(db, COACH, SAVE, [LOU, COACH, COACH_WEEKS]);
ok(!saved.err, 'the coach\'s save now lands: ' + (saved.err || 'ok'));
const louProg = await as(db, LOU, `select coach_id, name from public.programs`);
ok(louProg.rows && louProg.rows.length === 1 && louProg.rows[0].coach_id === COACH, 'Lou\'s one program is now the coach\'s');

// Again: the coach's own program is never touched.
const mine = await as(db, COACH, TAKE, [LOU]);
ok(!mine.err && mine.rows[0].r.status === 'mine' && (await db.query(`select count(*)::int n from public.programs where athlete_id = $1`, [LOU])).rows[0].n === 1,
  'on the coach\'s own program it does nothing: ' + JSON.stringify(mine.rows && mine.rows[0]));

// (a)/(d) a solo lifter with a program and nothing logged joins: it is kept as a past block too (REV-S01, review
// 10 Dec: a lifter's program is never deleted without them choosing; the first version dropped it).
await db.exec(`insert into public.programs (athlete_id, coach_id, name, weeks) values ('${OTHER}', '${OTHER}', 'Strength base', '[{"number":1,"days":[{"name":"Day 1","exercises":[{"lift":"squat","sets":[{"weight":120,"reps":5,"completed":false}]}]}]}]')`);
await db.exec(`update public.profiles set coach_id = '${COACH}' where id = '${OTHER}'`);
const fresh = await as(db, COACH, TAKE, [OTHER]);
ok(!fresh.err && fresh.rows[0].r.status === 'taken' && fresh.rows[0].r.block_id, 'an untrained program of their own: kept as a past block, room made');
ok((await db.query(`select count(*)::int n from public.program_blocks where athlete_id = $1 and name = 'Strength base' and lifter_only`, [OTHER])).rows[0].n === 1, 'the untrained program is kept, the lifter\'s only');
const free = await as(db, COACH, TAKE, [OTHER]);
ok(!free.err && free.rows[0].r.status === 'free', 'nothing there: free');

// Without program_blocks a trained program is left as it is.
const db2 = await world(PROGRAMS);
await db2.exec(`update public.profiles set coach_id = '${COACH}' where id = '${LOU}'`);
await db2.exec(`insert into public.programs (athlete_id, coach_id, name, weeks) values ('${LOU}', '${LOU}', 'Training log', '${LOG_WEEKS}'::jsonb)`);
ok(!(await run(db2, read('sql/migration-coach-takes-slot-2026-12-10.sql'))), 'it loads without program_blocks');
const na = await as(db2, COACH, TAKE, [LOU]);
ok(!na.err && na.rows[0].r.status === 'needs_archive' && (await db2.query(`select count(*)::int n from public.programs`)).rows[0].n === 1,
  'no past blocks table: the trained program stays, needs_archive: ' + (na.err || JSON.stringify(na.rows[0].r)));
done();
