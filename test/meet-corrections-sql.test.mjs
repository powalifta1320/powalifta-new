// sql/migration-meet-corrections-2026-12-13.sql in PGlite (STATUS-check row 109; editable meet attempts, 13 Dec).
// Builds the meets table as production has it, runs migration-meet-day-2026-10-22.sql (row 44), shows the two faults
// (a self-coached lifter's own attempt plan silently put back; a finished meet's attempt locked for good), then runs
// the new file twice and checks: the lifter's own plan kept, a coached lifter still can't touch the coach's plan, the
// coach still writes it; a finished day's called attempt corrected by its coach only, the result meet rewritten,
// never an uncalled attempt, another coach, a lifter who left, a bad weight or an old meet.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/meet-corrections-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('meet-corrections-sql');
const FILE = read('sql/migration-meet-corrections-2026-12-13.sql');
const MEET_DAY = read('sql/migration-meet-day-2026-10-22.sql');
// U.A Sarah (coached by U.C Nina), U.B Tom (training alone), U.D Dev (coached by U.C, then leaves).
const MEETS = `
  create table public.meets (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, name text not null default 'Meet',
    meet_date date not null, federation text, division text, weight_class text, bodyweight_kg numeric, squat_kg numeric, bench_kg numeric,
    deadlift_kg numeric, notes text, status text not null default 'done', created_at timestamptz not null default now(),
    constraint meets_status_check check (status in ('planned', 'done')),
    constraint meets_planned_no_result check (status <> 'planned' or (squat_kg is null and bench_kg is null and deadlift_kg is null)));
  alter table public.meets enable row level security;
  create policy meets_own on public.meets for all to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
  create policy meets_coach on public.meets for all to authenticated
    using (exists (select 1 from public.profiles p where p.id = athlete_id and p.coach_id = (select auth.uid())))
    with check (exists (select 1 from public.profiles p where p.id = athlete_id and p.coach_id = (select auth.uid())));
  update public.profiles set coach_id = '${U.C}' where id in ('${U.A}', '${U.D}');
  insert into public.meets (id, athlete_id, name, meet_date, status) values
    ('10000000-0000-4000-8000-000000000001', '${U.A}', 'City Open', current_date + 20, 'planned'),
    ('10000000-0000-4000-8000-000000000002', '${U.B}', 'Spring Classic', current_date + 30, 'planned');
`;
const PLAN = (kg) => JSON.stringify({ v: 1, strategy: 'standard', squat: [kg, kg + 7.5, kg + 15], src: 'lifter' });
const planOf = async (db, id) => (await db.query(`select attempt_plan from public.meets where id = $1`, [id])).rows[0].attempt_plan;

const db = await world(MEETS);
ok((await run(db, MEET_DAY)) === null, 'the meet-day file runs');
ok(await statusRow(db, 109) === false, 'row 109 false before the file runs');
// The faults, before.
await as(db, U.B, `update public.meets set attempt_plan = $1::jsonb where id = '10000000-0000-4000-8000-000000000002'`, [PLAN(140)]);
ok((await planOf(db, '10000000-0000-4000-8000-000000000002')) === null, 'before: a self-coached lifter\'s own plan is silently put back');

// A finished meet day with Sarah and Dev on it (their planned meet / a new result), written by finish_meet_day.
const DAY = '20000000-0000-4000-8000-000000000001', LA = '30000000-0000-4000-8000-000000000001', LD = '30000000-0000-4000-8000-000000000002';
await db.exec(`update public.meets set meet_date = current_date where id = '10000000-0000-4000-8000-000000000001'`);
let r = await as(db, U.C, `insert into public.meet_days (id, name, meet_date) values ('${DAY}', 'City Open', current_date)`);
ok(!r.err, 'the coach makes a board ' + (r.err || ''));
r = await as(db, U.C, `insert into public.meet_day_lifters (id, meet_day_id, athlete_id, meet_id, name) values
  ('${LA}', '${DAY}', '${U.A}', '10000000-0000-4000-8000-000000000001', 'Sarah'), ('${LD}', '${DAY}', '${U.D}', null, 'Dev')`);
ok(!r.err, 'lifters on the board ' + (r.err || ''));
const cells = JSON.stringify([
  { lifterId: LA, lift: 'squat', n: 1, kg: 100, status: 'good', at: 1 }, { lifterId: LA, lift: 'squat', n: 2, kg: 105, status: 'good', at: 2 },
  { lifterId: LA, lift: 'squat', n: 3, kg: 110, status: 'no', at: 3 }, { lifterId: LA, lift: 'bench', n: 1, kg: 60, status: 'planned', at: 4 },
  { lifterId: LD, lift: 'squat', n: 1, kg: 150, status: 'good', at: 5 }]);
r = await as(db, U.C, `select public.meet_day_sync('${DAY}', $1::jsonb, null) as j`, [cells]);
ok(!r.err, 'marks go up ' + (r.err || ''));
r = await as(db, U.C, `select public.finish_meet_day('${DAY}') as j`);
ok(!r.err && r.rows[0].j.ok, 'the meet is finished ' + (r.err || ''));
const resMeet = async () => (await db.query(`select squat_kg, notes from public.meets where id = '10000000-0000-4000-8000-000000000001'`)).rows[0];
ok(Number((await resMeet()).squat_kg) === 105, 'Sarah\'s result: squat 105 (the 110 was called no)');
r = await as(db, U.C, `select public.meet_day_sync('${DAY}', $1::jsonb, null)`, [JSON.stringify([{ lifterId: LA, lift: 'squat', n: 3, kg: 110, status: 'good', at: 9 }])]);
ok(/finished/.test(r.err || ''), 'before: a finished day\'s attempt is locked for good');

// The file, twice.
ok((await run(db, FILE)) === null, 'the file runs');
ok((await run(db, FILE)) === null, 'and runs again (idempotent)');
ok(await statusRow(db, 109) === true, 'row 109 true after it');

// 1. Plans.
r = await as(db, U.B, `update public.meets set attempt_plan = $1::jsonb where id = '10000000-0000-4000-8000-000000000002' returning attempt_plan`, [PLAN(140)]);
ok(!r.err && r.rows[0].attempt_plan && r.rows[0].attempt_plan.squat[0] === 140, 'a self-coached lifter\'s own plan is kept ' + (r.err || ''));
r = await as(db, U.B, `update public.meets set attempt_plan = null where id = '10000000-0000-4000-8000-000000000002' returning attempt_plan`);
ok(!r.err && r.rows[0].attempt_plan === null, 'and they can clear it back to the strategy');
await db.exec(`update public.meets set attempt_plan = '{"v":1,"squat":[90,95,100]}' where id = '10000000-0000-4000-8000-000000000001'`);
await as(db, U.A, `update public.meets set attempt_plan = $1::jsonb, name = 'City Open 2026' where id = '10000000-0000-4000-8000-000000000001'`, [PLAN(120)]);
const sp = (await db.query(`select attempt_plan, name from public.meets where id = '10000000-0000-4000-8000-000000000001'`)).rows[0];
ok(sp.attempt_plan.squat[0] === 90 && sp.name === 'City Open 2026', 'a coached lifter still can\'t overwrite the coach\'s plan (their other edits land)');
r = await as(db, U.C, `update public.meets set attempt_plan = $1::jsonb where id = '10000000-0000-4000-8000-000000000001' returning attempt_plan`, [PLAN(95)]);
ok(!r.err && r.rows[0].attempt_plan.squat[0] === 95, 'the coach still writes the plan');
r = await as(db, U.A, `insert into public.meets (athlete_id, name, meet_date, status, attempt_plan) values ('${U.A}', 'Later', current_date + 90, 'planned', $1::jsonb) returning attempt_plan`, [PLAN(80)]);
ok(!r.err && r.rows[0].attempt_plan === null, 'a coached lifter\'s new meet comes without a plan of their own');
r = await as(db, U.B, `insert into public.meets (athlete_id, name, meet_date, status, attempt_plan) values ('${U.B}', 'Later', current_date + 90, 'planned', $1::jsonb) returning attempt_plan`, [PLAN(80)]);
ok(!r.err && r.rows[0].attempt_plan && r.rows[0].attempt_plan.squat[0] === 80, 'a self-coached lifter\'s new meet keeps their plan');

// 2. Corrections.
const fix = (who, lifter, lift, n, kg, st) => as(db, who, `select public.correct_meet_day_attempt($1, $2, $3, $4, $5, $6) as j`, [DAY, lifter, lift, n, kg, st]);
r = await fix(U.C, LA, 'squat', 3, 110, 'good');
ok(!r.err && r.rows[0].j.ok && Number(r.rows[0].j.squat) === 110 && r.rows[0].j.made === 3, 'the coach corrects a mis-tapped no lift: the result moves to 110 ' + (r.err || JSON.stringify(r.rows && r.rows[0].j)));
const rm = await resMeet();
ok(Number(rm.squat_kg) === 110 && /3 of 3 made · Squat 100, 105, 110 kg/.test(rm.notes), 'the lifter\'s result meet says so: ' + rm.notes);
r = await fix(U.C, LA, 'squat', 2, 107.5, 'good');
ok(!r.err && (await db.query(`select kg from public.meet_attempts where lifter_id = '${LA}' and lift = 'squat' and n = 2`)).rows[0].kg == 107.5, 'a mis-entered weight is corrected too');
r = await fix(U.C, LA, 'bench', 1, 60, 'good');
ok(/only a called attempt/.test(r.err || ''), 'never an attempt that was not called');
r = await fix(U.C, LA, 'squat', 1, 700, 'good');
ok(/between 20 and 600/.test(r.err || ''), 'never a weight off the bar');
r = await fix(U.C, LA, 'squat', 1, 100, 'declared');
ok(/bad attempt/.test(r.err || ''), 'a correction is a call: good or no');
r = await fix(U.B, LA, 'squat', 1, 100, 'no');
ok(/not your meet day/.test(r.err || ''), 'nobody but the meet day\'s coach');
r = await fix(null, LA, 'squat', 1, 100, 'no');
ok(!!r.err, 'never signed out');
await db.exec(`update public.profiles set coach_id = null where id = '${U.D}'`);
r = await fix(U.C, LD, 'squat', 1, 152.5, 'good');
ok(/not on your roster/.test(r.err || ''), 'never a lifter who has left the coach');
await db.exec(`update public.meet_days set meet_date = current_date - 31 where id = '${DAY}'`);
r = await fix(U.C, LA, 'squat', 1, 100, 'no');
ok(/older than 30 days/.test(r.err || ''), 'a result older than 30 days stays as it is');
await db.exec(`update public.meet_days set meet_date = current_date where id = '${DAY}'`);
const DAY2 = '20000000-0000-4000-8000-000000000002';
await as(db, U.C, `insert into public.meet_days (id, name, meet_date) values ('${DAY2}', 'Not finished', current_date)`);
r = await as(db, U.C, `select public.correct_meet_day_attempt('${DAY2}', '${LA}', 'squat', 1, 100, 'no')`);
ok(/not finished/.test(r.err || ''), 'a meet still running is changed on the board, not here');
r = await as(db, U.C, `update public.meet_attempts set status = 'no' where lifter_id = '${LA}' and lift = 'squat' and n = 1 returning id`);
ok(/finished/.test(r.err || ''), 'the finished day stays locked to plain writes');
done();
