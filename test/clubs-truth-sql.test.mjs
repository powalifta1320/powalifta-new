// sql/migration-clubs-truth-2026-12-09.sql in PGlite (STATUS-check row 69, audit TRUTH-04): club boards and posts
// hold only lifts the member's own log backs up. The audit's case (no sets, squat 400 / bench 300 / deadlift 400, DOTS
// 690, a 600 x 3 "PR") is corrected or refused; the row clubs.js myClubStats computes, and the posts the share sheet
// makes, go in unchanged; week counts, points and season points are held to the log; a "PR" an earlier set beats, or
// one on a variation, is posted as a set; a session post needs a day in the log. Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/clubs-truth-sql.test.mjs
import { world, run, as, statusRow, counter, read, U, CLUB_TABLES } from './sql-world.mjs';
const { ok, done } = counter('clubs-truth-sql');
const FILE = read('sql/migration-clubs-truth-2026-12-09.sql');

// app.js calcE1RM, VARIANTS and dotsScore, as clubs.js uses them.
const calcE1RM = (w, r, rpe) => { const reps = r <= 10 ? r : Math.min(12, 10 + (r - 10) / 2); const adj = Math.min(10, (reps - 1) + (10 - Math.min(10, Math.max(6, rpe)))); return adj <= 0 ? w : w / (1 - adj * 0.0333); };
const MULT = { squat: { Paused: 1.07, Tempo: 1.12, Pin: 1.08 }, bench: { Paused: 1.06, 'Close Grip': 1.09, 'Pin Press': 1.08, Incline: 1.12 }, deadlift: { Paused: 1.07, Deficit: 1.06, RDL: 1.10 } };
const comp = (l) => calcE1RM(l.w, l.r, l.rpe) * ((MULT[l.lift] || {})[l.v] || 1);
const dotsScore = (total, bw) => { const c = [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076]; const d = c[0] * bw ** 4 + c[1] * bw ** 3 + c[2] * bw * bw + c[3] * bw + c[4]; return Math.round((500 / d) * total * 100) / 100; };
const r1 = (v) => Math.round(v * 10) / 10;

const db = await world(CLUB_TABLES);
const CLUB = '00000c1b-0000-4000-8000-000000000001';
await db.exec(`insert into public.clubs (id, name) values ('${CLUB}', 'Iron Temple');`);
for (const [u, n] of [[U.A, 'Sarah'], [U.B, 'Tom']]) await as(db, u, `insert into public.club_members (club_id, user_id, display_name) values ($1, $2, $3)`, [CLUB, u, n]);
ok(await statusRow(db, 69) === false, 'row 69 false before');
const r1_ = await run(db, FILE), r2_ = await run(db, FILE);
ok(!r1_ && !r2_, 'it runs twice: ' + (r1_ || r2_ || 'ok'));
ok(await statusRow(db, 69) === true, 'row 69 true after');

const SET = `update public.club_members set squat_kg = $2, bench_kg = $3, deadlift_kg = $4, total_kg = $5, dots = $6, bodyweight_kg = $7, sex = 'male',
  week_start = $8, week_sessions = $9, week_tonnage_kg = $10, week_points = $11, week_prs = $12, week_hard_sets = $13, season_id = $14, season_points = $15
  where user_id = $1 returning *`;
const mem = async (u) => (await db.query(`select * from public.club_members where user_id = $1`, [u])).rows[0];

// ---- 1. the audit's case: nothing logged
const fake = await as(db, U.B, SET, [U.B, 400, 300, 400, 1100, 690, 90, '2026-12-07', 7, 50000, 200, 3, 60, 12, 900]);
const f = fake.rows && fake.rows[0];
ok(f && Number(f.squat_kg) === 0 && Number(f.total_kg) === 0 && Number(f.dots) === 0 && f.week_sessions === 0 && f.week_points === 0 && f.week_prs === 0 && f.season_points === 0,
  'no sets: every number comes down to 0 (Strongest can\'t be won by typing): ' + (fake.err || JSON.stringify(f)));

// ---- 2. Sarah's real week, and the row the app works out from it
const WK = '2026-12-07';
const logs = [
  { lift: 'squat', v: null, w: 180, r: 3, rpe: 8, d: '2026-12-07' }, { lift: 'squat', v: 'Paused', w: 160, r: 3, rpe: 8, d: '2026-12-07' },
  { lift: 'bench', v: null, w: 110, r: 5, rpe: 8, d: '2026-12-08' }, { lift: 'deadlift', v: null, w: 210, r: 2, rpe: 9, d: '2026-12-08' },
  { lift: 'legs', v: null, w: 100, r: 10, rpe: 6, d: '2026-12-08' }, { lift: 'squat', v: null, w: 170, r: 3, rpe: 8, d: '2026-11-30' }];
for (const l of logs) await as(db, U.A, `insert into public.workout_logs (athlete_id, lift, variant, weight, reps, rpe, date) values ($1, $2, $3, $4, $5, $6, $7)`, [U.A, l.lift, l.v, l.w, l.r, l.rpe, l.d]);
await as(db, U.A, `insert into public.bodyweight (athlete_id, date, weight) values ($1, '2026-12-08', 82.6)`, [U.A]);
const best = (lift) => Math.max(...logs.filter(l => l.lift === lift).map(comp));
const sq = best('squat'), bn = best('bench'), dl = best('deadlift');
const week = logs.filter(l => l.d >= WK);
const sessions = new Set(week.map(l => l.d)).size, ton = Math.round(week.reduce((a, l) => a + l.w * l.r, 0)), hard = week.filter(l => l.rpe >= 7).length;
const points = Math.min(sessions, 5) * 10 + Math.min(hard, 30) + 1 * 15;   // one PR (the squat beat last week's)
const app = [U.A, r1(sq), r1(bn), r1(dl), r1(sq + bn + dl), r1(dotsScore(sq + bn + dl, 82.6)), 82.6, WK, sessions, ton, points, 1, hard, 7, points];
const honest = await as(db, U.A, SET, app);
const h = honest.rows && honest.rows[0];
ok(h && Number(h.squat_kg) === r1(sq) && Number(h.total_kg) === r1(sq + bn + dl) && Number(h.dots) === r1(dotsScore(sq + bn + dl, 82.6))
  && h.week_sessions === sessions && Number(h.week_tonnage_kg) === ton && h.week_points === points && h.week_prs === 1 && h.week_hard_sets === hard && h.season_points === points,
  'the app\'s own row goes in unchanged (the paused squat counts scaled, as the app does): ' + (honest.err || JSON.stringify(h)));

// ---- 3. typed numbers above the log
const up = await as(db, U.A, SET, [U.A, 400, r1(bn), r1(dl), 1100, 690, 60, WK, 7, 99999, 300, 3, 60, 7, 5000]);
const u = up.rows && up.rows[0];
ok(u && Number(u.squat_kg) === r1(sq) && Number(u.total_kg) === r1(sq + bn + dl) && Number(u.bodyweight_kg) === 82.6 && Number(u.dots) <= r1(dotsScore(sq + bn + dl, 82.6)) + 0.5,
  'squat, total, bodyweight and DOTS come down to the log: ' + (up.err || JSON.stringify(u && [u.squat_kg, u.total_kg, u.bodyweight_kg, u.dots])));
ok(u && u.week_sessions === sessions && Number(u.week_tonnage_kg) <= ton + 1 && u.week_prs === 3 && u.week_hard_sets === hard && u.week_points === Math.min(sessions, 5) * 10 + hard + 45,
  'week counts come down to the log (PRs to the 3 lifts trained, points to the week\'s ceiling): ' + JSON.stringify(u && [u.week_sessions, u.week_tonnage_kg, u.week_prs, u.week_hard_sets, u.week_points]));
ok(u && u.season_points <= 3 * 0 + (await db.query(`select public.powa_club_season_cap($1, 7, $2) c`, [U.A, WK])).rows[0].c, 'season points to the season\'s ceiling: ' + (u && u.season_points));
const future = await as(db, U.A, SET, [U.A, null, null, null, null, null, null, '2027-06-07', 5, 1000, 80, 1, 10, 7, 80]);
const fu = future.rows && future.rows[0];
ok(fu && fu.week_sessions === 0 && fu.week_points === 0 && fu.squat_kg === null, 'a made-up week has nothing in it; a null stays null: ' + (future.err || JSON.stringify(fu && [fu.week_sessions, fu.week_points, fu.squat_kg])));

// ---- 4. posts
const POST = `insert into public.club_posts (club_id, user_id, kind, lift, weight_kg, reps, rpe, e1rm_kg, sets_count, tonnage_kg, caption)
              values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`;
const p600 = await as(db, U.B, POST, [CLUB, U.B, 'pr', 'squat', 600, 3, 6, 700, null, null, 'easy']);
ok(p600.err && /post_unbacked/.test(p600.err), 'the audit\'s 600 x 3 PR with no sets: refused: ' + (p600.err || 'accepted'));
const real = await as(db, U.A, POST, [CLUB, U.A, 'pr', 'squat', 180, 3, 8, r1(comp(logs[0])), null, null, 'new best']);
ok(real.rows && real.rows[0].kind === 'pr' && Number(real.rows[0].e1rm_kg) === r1(comp(logs[0])), 'a real PR goes in as sent: ' + (real.err || JSON.stringify(real.rows[0])));
const puffed = await as(db, U.A, POST, [CLUB, U.A, 'set', 'bench', 110, 5, 8, 300, null, null, null]);
ok(puffed.rows && Number(puffed.rows[0].e1rm_kg) === r1(comp(logs[2])), 'a real set with a puffed e1RM: the e1RM comes down: ' + (puffed.err || puffed.rows[0].e1rm_kg));
const old = await as(db, U.A, POST, [CLUB, U.A, 'pr', 'squat', 170, 3, 8, null, null, null, null]);
ok(!old.err && old.rows[0].kind === 'pr', 'last week\'s set had nothing earlier to beat: still a PR');
await as(db, U.A, `insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, date) values ($1, 'deadlift', 250, 1, 10, '2026-10-01')`, [U.A]);
const beaten = await as(db, U.A, POST, [CLUB, U.A, 'pr', 'deadlift', 210, 2, 9, null, null, null, null]);
ok(!beaten.err && beaten.rows[0].kind === 'set', 'a "PR" an earlier set beats is posted as a set: ' + (beaten.err || beaten.rows[0].kind));
const paused = await as(db, U.A, POST, [CLUB, U.A, 'pr', 'squat', 160, 3, 8, null, null, null, null]);
ok(!paused.err && paused.rows[0].kind === 'set', 'a PR on a variation is posted as a set (PRs are on the competition lift)');
const wrongReps = await as(db, U.A, POST, [CLUB, U.A, 'set', 'squat', 180, 8, 8, null, null, null, null]);
ok(wrongReps.err && /post_unbacked/.test(wrongReps.err), 'a real weight with made-up reps: refused');
const sess = await as(db, U.A, POST, [CLUB, U.A, 'session', null, null, null, null, null, 3, 1550, 'leg day']);
ok(!sess.err, 'a session that matches a logged day goes in: ' + (sess.err || 'ok'));
const bigSess = await as(db, U.A, POST, [CLUB, U.A, 'session', null, null, null, null, null, 17, 9400, null]);
ok(bigSess.err && /post_unbacked/.test(bigSess.err), 'a session bigger than any logged day: refused');
const note = await as(db, U.B, POST, [CLUB, U.B, 'note', 'squat', 600, 3, 6, 700, 20, 10000, 'hello']);
ok(!note.err && note.rows[0].weight_kg === null && note.rows[0].e1rm_kg === null && note.rows[0].sets_count === null, 'a note carries no numbers');

// ---- 5. WALK-01: squat and bench logged, no deadlift: no total and no DOTS (a total is all three lifts)
for (const l of [{ lift: 'squat', w: 120, r: 5, rpe: 8 }, { lift: 'bench', w: 80, r: 5, rpe: 8 }])
  await as(db, U.B, `insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, date) values ($1, $2, $3, $4, $5, '2026-12-08')`, [U.B, l.lift, l.w, l.r, l.rpe]);
await as(db, U.B, `insert into public.bodyweight (athlete_id, date, weight) values ($1, '2026-12-08', 90)`, [U.B]);
const bsq = r1(calcE1RM(120, 5, 8)), bbn = r1(calcE1RM(80, 5, 8));
const two = await as(db, U.B, SET, [U.B, bsq, bbn, null, r1(bsq + bbn), r1(dotsScore(bsq + bbn, 90)), 90, WK, 1, 1000, 27, 2, 2, 7, 27]);
const t2 = two.rows && two.rows[0];
ok(t2 && Number(t2.squat_kg) === bsq && Number(t2.bench_kg) === bbn && t2.total_kg === null && Number(t2.dots) === 0,
  'two lifts only (an old app sending a two-lift "total"): squat and bench stay, no total, DOTS 0: ' + (two.err || JSON.stringify(t2 && [t2.squat_kg, t2.bench_kg, t2.total_kg, t2.dots])));
done();
