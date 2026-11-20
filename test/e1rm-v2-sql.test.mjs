#!/usr/bin/env node
/*
 * sql/migration-e1rm-v2-2026-11-20.sql in PGlite (nothing leaves this machine): the SQL estimate matches app.js
 * calcE1RM / e1rmOfLog on every rep and RPE the app accepts, the old numbers are kept once in e1rm_comp_v1, an
 * estimate is only ever lowered, a set with no RPE is left alone, and a second run changes nothing.
 *     node test/e1rm-v2-sql.test.mjs        (needs @electric-sql/pglite; NODE_PATH=…/node_modules)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
let PGlite;
try { ({ PGlite } = await import('@electric-sql/pglite')); }
catch (e) {
  try { ({ PGlite } = await import(createRequire(path.join(process.env.NODE_PATH || '.', '..', 'x.js')).resolve('@electric-sql/pglite'))); }
  catch (e2) { console.log('e1rm-v2-sql: @electric-sql/pglite not installed'); process.exit(0); }
}
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// The app's own maths, from app.js (only the e1RM block, so no DOM is needed).
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const from = app.indexOf('const VARIANTS = {'), to = app.indexOf('function variantsFor(');
const e1From = app.indexOf('const E1RM_FULL_REPS'), e1To = app.indexOf('function calcCompE1RM(');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(app.slice(from, to) + 'function multiplierFor(l, v) { return VARIANTS[l] && VARIANTS[l][v] != null ? VARIANTS[l][v] : 1; }\n' +
  app.slice(e1From, e1To) + '\nthis.calcE1RM = calcE1RM; this.calcE1RMv1 = calcE1RMv1; this.e1rmOfLog = e1rmOfLog;', ctx);

const db = new PGlite();
await db.exec(`create table public.workout_logs (id text primary key, athlete_id text, lift text not null, variant text,
  weight numeric not null, reps integer not null, rpe numeric not null, e1rm numeric not null, e1rm_comp numeric not null, date date);
  create role anon;`);
// Every rep 1-20 at every RPE step 1-10, for each lift and variant, stored with the OLD estimate (as the server has them).
const rows = [];
const VAR = { squat: ['Competition', 'Paused', 'Tempo', 'Pin'], bench: ['Competition', 'Incline'], deadlift: ['Competition', 'RDL'], push: [''] };
let n = 0;
for (const [lift, vs] of Object.entries(VAR)) for (const variant of vs) for (let reps = 1; reps <= 20; reps++) for (let r2 = 2; r2 <= 20; r2++) {
  const rpe = r2 / 2, w = 100;
  const old = ctx.calcE1RMv1(w, reps, rpe);
  const mult = ['squat', 'bench', 'deadlift'].includes(lift) ? ({ Competition: 1, Paused: 1.07, Tempo: 1.12, Pin: 1.08, Incline: 1.12, RDL: 1.10 })[variant] : 1;
  rows.push({ id: 'r' + (n++), lift, variant, weight: w, reps, rpe, e1rm: Math.round(old * 10) / 10, e1rm_comp: Math.round(old * mult * 10) / 10 });
}
rows.push({ id: 'unrated', lift: 'squat', variant: 'Competition', weight: 180, reps: 3, rpe: 0, e1rm: 0, e1rm_comp: 0 });
rows.push({ id: 'imported-low', lift: 'squat', variant: 'Competition', weight: 100, reps: 8, rpe: 5, e1rm: 90, e1rm_comp: 90 });   // stricter already
for (const r of rows) await db.query('insert into public.workout_logs (id, lift, variant, weight, reps, rpe, e1rm, e1rm_comp) values ($1,$2,$3,$4,$5,$6,$7,$8)',
  [r.id, r.lift, r.variant || null, r.weight, r.reps, r.rpe, r.e1rm, r.e1rm_comp]);

const sql = fs.readFileSync(path.join(ROOT, 'sql/migration-e1rm-v2-2026-11-20.sql'), 'utf8');
await db.exec(sql);
const after = new Map((await db.query('select id, e1rm::float as e1rm, e1rm_comp::float as c, e1rm_comp_v1::float as v1, rpe::float as rpe from public.workout_logs')).rows.map(r => [r.id, r]));

let mismatch = 0, lowered = 0, raised = 0, kept = 0;
for (const r of rows) {
  const a = after.get(r.id);
  if (a.v1 === r.e1rm_comp) kept++;
  if (a.c > r.e1rm_comp + 1e-9) raised++;
  if (a.c < r.e1rm_comp - 1e-9) lowered++;
  if (r.rpe >= 1) {
    const js = ctx.e1rmOfLog({ lift: r.lift, variant: r.variant, weight: r.weight, reps: r.reps, rpe: r.rpe, e1rm: r.e1rm, e1rmComp: r.e1rm_comp });
    if (Math.abs(js.e1rmComp - a.c) > 0.11) { if (mismatch++ < 5) console.log('  mismatch', r, 'sql', a.c, 'js', js.e1rmComp); }
  }
}
ok(mismatch === 0, 'SQL matches app.js e1rmOfLog on ' + (rows.length - 1) + ' sets (every rep 1-20 at every RPE 1-10, each variant)');
ok(raised === 0, 'no estimate ever goes up');
ok(lowered > 0, lowered + ' estimates lowered (easy sets and long sets)');
ok(kept === rows.length, 'the stored number is kept in e1rm_comp_v1 for every set');
ok(after.get('unrated').c === 0 && after.get('unrated').v1 === 0, 'a set with no RPE is left alone');
ok(after.get('imported-low').c === 90, 'an estimate already below today\'s rules stays');
// Sets of 1-5 at RPE 6-10 (the everyday top sets) don't move.
const everyday = rows.filter(r => r.reps <= 5 && r.rpe >= 6 && r.variant === 'Competition');
ok(everyday.every(r => Math.abs(after.get(r.id).c - r.e1rm_comp) < 0.11), 'competition sets of 1-5 reps at RPE 6-10 are unchanged (' + everyday.length + ')');
const easy = after.get(rows.find(r => r.lift === 'squat' && r.variant === 'Competition' && r.reps === 8 && r.rpe === 5).id);
ok(Math.abs(easy.c - 100 / (1 - 10 * 0.0333)) < 0.11, '100 × 8 at RPE 5: ' + easy.c + ' (was ' + Math.round(ctx.calcE1RMv1(100, 8, 5) * 10) / 10 + ')');

// Run twice: nothing changes, v1 still the original.
await db.exec(sql);
const again = (await db.query('select id, e1rm_comp::float as c, e1rm_comp_v1::float as v1 from public.workout_logs')).rows;
ok(again.every(r => r.c === after.get(r.id).c && r.v1 === after.get(r.id).v1), 'a second run changes nothing');
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
