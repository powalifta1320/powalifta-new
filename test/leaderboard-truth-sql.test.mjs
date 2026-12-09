// sql/migration-leaderboard-truth-2026-12-09.sql in PGlite (STATUS-check row 67, audit TRUTH-03): the public board
// takes only what the lifter's own log backs up. On top of the real migration-leaderboard.sql: a forged row with no
// sets is refused; an honest row computed the way app.js computes it goes in (its DOTS within a hundredth); the name
// is the profile's, the bodyweight the latest weigh-in, the basis 'gym', the DOTS worked out here; a total above the
// log is refused (0.5 kg of rounding allowed), variations don't count, all three lifts are needed; lowering a row
// always works, raising it is checked; a profile rename follows onto the board; rows already there are brought down
// or removed when the file runs. The file runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/leaderboard-truth-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';

const { ok, done } = counter('leaderboard-truth-sql');
const BASE = read('sql/migration-leaderboard.sql');
const FILE = read('sql/migration-leaderboard-truth-2026-12-09.sql');

// app.js calcE1RM + dotsScore, as the app computes the row it sends (boardTotal: competition sets only).
const calcE1RM = (w, r, rpe) => {
  const reps = r <= 10 ? r : Math.min(12, 10 + (r - 10) / 2);
  const felt = Math.min(10, Math.max(6, rpe));
  const adj = Math.min(10, (reps - 1) + (10 - felt));
  return adj <= 0 ? w : w / (1 - adj * 0.0333);
};
const dotsScore = (total, bwKg, sex) => {
  const bw = Math.min(Math.max(bwKg, 40), sex === 'female' ? 150 : 210);
  const c = sex === 'female' ? [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288] : [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076];
  const d = c[0] * bw ** 4 + c[1] * bw ** 3 + c[2] * bw * bw + c[3] * bw + c[4];
  return Math.round((500 / d) * total * 100) / 100;
};
const INS = `insert into public.leaderboard_entries (user_id, display_name, sex, bodyweight_kg, total_kg, dots, basis, country_code)
             values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`;
const UPD = `update public.leaderboard_entries set total_kg = $2, dots = $3 where user_id = $1 returning *`;
const row = async (db, id) => (await db.query('select * from public.leaderboard_entries where user_id = $1', [id])).rows[0];

// ---------------------------------------------------------------- 1. the file, twice
const db = await world();
ok(!(await run(db, BASE)), 'migration-leaderboard.sql loads');
ok(await statusRow(db, 67) === false, 'row 67 says false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 67) === true, 'row 67 says true after');
const priv = (await db.query(`select has_function_privilege('authenticated', 'public.powa_board_total(uuid)', 'execute') a,
  has_function_privilege('anon', 'public.powa_dots(numeric,numeric,text)', 'execute') b`)).rows[0];
ok(!priv.a && !priv.b, 'the helpers are not callable from the API: ' + JSON.stringify(priv));

// ---------------------------------------------------------------- 2. the audit's forged #1: no sets, no weigh-in
const forged = await as(db, U.A, INS, [U.A, 'Ray Williams', 'male', 120, 1150, 700, 'meet', null]);
ok(forged.err && /leaderboard_unbacked/.test(forged.err), 'a row with no sets and no weigh-in is refused: ' + (forged.err || 'it went in'));
await as(db, U.A, `insert into public.bodyweight (athlete_id, date, weight) values ($1, '2026-11-01', 85), ($1, '2026-12-01', 83.04)`, [U.A]);
const forged2 = await as(db, U.A, INS, [U.A, 'Ray Williams', 'male', 120, 1150, 700, 'meet', null]);
ok(forged2.err && /leaderboard_unbacked/.test(forged2.err), 'with a weigh-in but no sets: still refused: ' + (forged2.err || 'it went in'));

// ---------------------------------------------------------------- 3. an honest row, as the app sends it
const sets = [['squat', null, 200, 3, 8], ['squat', 'Competition', 190, 5, 9], ['bench', '', 130, 5, 8.5], ['deadlift', null, 230, 2, 9],
  ['squat', 'Paused', 210, 3, 9], ['bench', 'Incline', 150, 1, 10]];   // the variations must not count
for (const [lift, variant, w, r, rpe] of sets)
  await as(db, U.A, `insert into public.workout_logs (athlete_id, lift, variant, weight, reps, rpe) values ($1, $2, $3, $4, $5, $6)`, [U.A, lift, variant, w, r, rpe]);
const best = (l) => Math.max(...sets.filter(s => s[0] === l && (!s[1] || s[1] === 'Competition')).map(s => calcE1RM(s[2], s[3], s[4])));
const total = Math.round((best('squat') + best('bench') + best('deadlift')) * 10) / 10;
const appRow = [U.A, 'Sarah Kim', 'male', 83, total, dotsScore(total, 83, 'male'), 'gym', 'gb'];
const honest = await as(db, U.A, INS, appRow);
const h = honest.rows && honest.rows[0];
ok(h && Number(h.total_kg) === total, 'the app\'s own row goes in unchanged (total ' + total + '): ' + (honest.err || JSON.stringify(h)));
ok(h && Math.abs(Number(h.dots) - dotsScore(total, 83, 'male')) < 0.02, 'its DOTS matches the app\'s within a hundredth: ' + (h && h.dots) + ' vs ' + dotsScore(total, 83, 'male'));
ok(h && Number(h.bodyweight_kg) === 83 && h.basis === 'gym' && h.country_code === 'GB' && h.display_name === 'Sarah Kim', 'bodyweight is the latest weigh-in, country GB: ' + JSON.stringify(h));

// ---------------------------------------------------------------- 4. what can't be typed in
const dressed = await as(db, U.A, `update public.leaderboard_entries set display_name = 'Ray Williams', dots = 700, bodyweight_kg = 40, basis = 'meet', country_code = 'GBR' where user_id = $1 returning *`, [U.A]);
const d = dressed.rows && dressed.rows[0];
ok(d && d.display_name === 'Sarah Kim' && Math.abs(Number(d.dots) - dotsScore(total, 83, 'male')) < 0.02 && Number(d.bodyweight_kg) === 83 && d.basis === 'gym' && d.country_code === null,
  'a typed name, DOTS, bodyweight, meet basis and a bad country are all replaced: ' + (dressed.err || JSON.stringify(d)));
const up = await as(db, U.A, UPD, [U.A, total + 10, 700]);
ok(up.err && /leaderboard_unbacked/.test(up.err), 'a total 10 kg over the log is refused: ' + (up.err || 'accepted'));
const round = await as(db, U.A, UPD, [U.A, total + 0.4, 1]);
ok(!round.err, 'rounding (0.4 kg) is allowed: ' + (round.err || 'ok'));
const lower = await as(db, U.A, UPD, [U.A, total - 50, 1]);
ok(!lower.err && Number(lower.rows[0].total_kg) === total - 50 && Number(lower.rows[0].dots) === Number(dotsScore(total - 50, 83, 'male').toFixed(2)) || Math.abs(Number(lower.rows[0].dots) - dotsScore(total - 50, 83, 'male')) < 0.02,
  'a lower total always goes in, with its DOTS worked out here: ' + (lower.err || JSON.stringify(lower.rows[0])));
const fem = await as(db, U.A, `update public.leaderboard_entries set sex = 'female' where user_id = $1 returning dots`, [U.A]);
ok(!fem.err && Math.abs(Number(fem.rows[0].dots) - dotsScore(total - 50, 83, 'female')) < 0.02, 'the sex on the row picks the DOTS curve: ' + (fem.err || fem.rows[0].dots));

// Two lifts only, or only variations: no total.
await as(db, U.B, `insert into public.bodyweight (athlete_id, date, weight) values ($1, '2026-12-01', 74)`, [U.B]);
await as(db, U.B, `insert into public.workout_logs (athlete_id, lift, variant, weight, reps, rpe) values ($1, 'squat', null, 150, 3, 8), ($1, 'bench', null, 100, 3, 8), ($1, 'deadlift', 'RDL', 180, 5, 8)`, [U.B]);
const two = await as(db, U.B, INS, [U.B, 'Tom Baker', 'male', 74, 300, 200, 'gym', null]);
ok(two.err && /leaderboard_unbacked/.test(two.err), 'a deadlift only as RDLs means no total yet: ' + (two.err || 'accepted'));
const other = await as(db, U.B, INS, [U.A, 'Tom Baker', 'male', 74, 1, 1, 'gym', null]);
ok(other.err, 'a row for someone else is still refused (RLS): ' + (other.err || 'accepted'));

// ---------------------------------------------------------------- 5. a rename follows onto the board
await as(db, U.A, `update public.profiles set name = 'Sarah K.' where id = $1`, [U.A]);
ok((await row(db, U.A)).display_name === 'Sarah K.', 'a profile rename shows on the board');
// The weigh-in can go; the row keeps its last bodyweight (a rename must never fail on the board).
await db.query(`delete from public.bodyweight where athlete_id = $1`, [U.A]);
const ren = await as(db, U.A, `update public.profiles set name = 'Sarah Kim' where id = $1 returning name`, [U.A]);
ok(!ren.err && (await row(db, U.A)).display_name === 'Sarah Kim' && Number((await row(db, U.A)).bodyweight_kg) === 83, 'with no weigh-in left a rename still works: ' + (ren.err || 'ok'));

// ---------------------------------------------------------------- 6. rows already on the board when the file runs
const db2 = await world();
await run(db2, BASE);
await db2.exec(`insert into public.bodyweight (athlete_id, date, weight) values ('${U.A}', '2026-12-01', 83);
  insert into public.workout_logs (athlete_id, lift, weight, reps, rpe) values ('${U.A}', 'squat', 200, 1, 10), ('${U.A}', 'bench', 120, 1, 10), ('${U.A}', 'deadlift', 220, 1, 10);
  insert into public.leaderboard_entries (user_id, display_name, total_kg, dots, sex) values
    ('${U.A}', 'Sarah Kim', 700, 470, 'male'), ('${U.B}', 'Ray Williams', 1150, 700, 'male'), ('${U.C}', 'Nina Park', 540, 380, 'male');
  insert into public.workout_logs (athlete_id, lift, weight, reps, rpe) values ('${U.C}', 'squat', 200, 1, 10), ('${U.C}', 'bench', 120, 1, 10), ('${U.C}', 'deadlift', 220, 1, 10);`);
const r3 = await run(db2, FILE);
const left = (await db2.query(`select user_id, total_kg from public.leaderboard_entries order by user_id`)).rows;
ok(!r3 && left.length === 2 && Number(left[0].total_kg) === 540 && left[1].user_id === U.C && Number(left[1].total_kg) === 540,
  'on its first run a total above the log comes down (700 → 540), a row with nothing behind it goes, an honest one stays: ' + (r3 || JSON.stringify(left)));

done();
