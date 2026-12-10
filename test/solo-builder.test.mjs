// node test/solo-builder.test.mjs: the rules behind the phone program builder (solo-builder.js, 9 Dec audit WIDE-B):
// what a set box takes, the − / + steps, next week from this one, weeks by position, logged sets apart, last week's
// numbers, the forgiving exercise search.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const B = require('../solo-builder.js');
const S = require('../solo-start.js');

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

test('parseNum: a comma is a decimal point; blank is null; junk is NaN', () => {
  assert.equal(B.parseNum('102,5'), 102.5);
  assert.equal(B.parseNum(' 7.5 '), 7.5);
  assert.equal(B.parseNum('7.'), 7);
  assert.equal(B.parseNum(''), null);
  assert.ok(Number.isNaN(B.parseNum('5a')));
  assert.ok(Number.isNaN(B.parseNum('.')));
});

test('checkField (B11): reps 1 to 100, whole; 0, 5.5, -3 and 99999 refused with a reason', () => {
  assert.deepEqual(B.checkField('reps', '8'), { ok: true, value: 8, msg: '' });
  for (const bad of ['0', '5.5', '-3', '99999', '', 'x']) {
    const r = B.checkField('reps', bad);
    assert.equal(r.ok, false, bad);
    assert.match(r.msg, /1 to 100/);
  }
});

test('checkField: RPE 5 to 10 in halves, blank allowed; 7,5 is 7.5 not 75', () => {
  assert.equal(B.checkField('rpe', '7,5').value, 7.5);
  assert.equal(B.checkField('rpe', '').value, null);
  assert.equal(B.checkField('rpe', '').ok, true);
  for (const bad of ['11', '75', '0', '4.5', '7.3']) assert.equal(B.checkField('rpe', bad).ok, false, bad);
  assert.match(B.checkField('rpe', '11').msg, /5 to 10/);
});

test('checkField: load 0 to 600 kg or 1320 lbs; negative refused; blank is 0; 102,5 is 102.5', () => {
  assert.equal(B.checkField('load', '102,5', 'kg').value, 102.5);
  assert.equal(B.checkField('load', '', 'kg').value, 0);
  assert.equal(B.checkField('load', '-50', 'kg').ok, false);
  assert.equal(B.checkField('load', '99999', 'kg').ok, false);
  assert.equal(B.checkField('load', '700', 'kg').ok, false);
  assert.equal(B.checkField('load', '700', 'lbs').ok, true);
  assert.match(B.checkField('load', '9999', 'lbs').msg, /1320 lbs/);
});

test('checkField: sets 1 to 50; 0 refused (it used to become 1 without a word)', () => {
  assert.equal(B.checkField('sets', '0').ok, false);
  assert.equal(B.checkField('sets', '4').value, 4);
  assert.equal(B.checkField('sets', '51').ok, false);
});

test('stepField: load by the gym step, snapped; RPE by halves from 7; reps and sets by one; never past the limits', () => {
  assert.equal(B.stepField('load', 100, 1, { step: 2.5 }), 102.5);
  assert.equal(B.stepField('load', 101.3, 1, { step: 2.5 }), 102.5);
  assert.equal(B.stepField('load', 0, -1, { step: 2.5 }), 0);
  assert.equal(B.stepField('load', 225, 1, { step: 5, unit: 'lbs' }), 230);
  assert.equal(B.stepField('rpe', null, 1), 7);
  assert.equal(B.stepField('rpe', 9.5, 1), 10);
  assert.equal(B.stepField('rpe', 10, 1), 10);
  assert.equal(B.stepField('rpe', 5, -1), 5);
  assert.equal(B.stepField('reps', 1, -1), 1);
  assert.equal(B.stepField('sets', 3, 1), 4);
});

test('renumberWeeks (B09): Week 1, 3, 4 after a delete reads 1, 2, 3', () => {
  const w = [{ number: 1 }, { number: 3 }, { number: 4 }];
  assert.deepEqual(B.renumberWeeks(w).map(x => x.number), [1, 2, 3]);
});

test('progressSets (B08): + one load step on main lifts only, +0.5 RPE capped at 10, −1 rep floored at 1, same', () => {
  const mk = () => [{ weight: 140, reps: 5, rpe: 8 }, { weight: 125, reps: 1, rpe: 9.75 }, { weight: 0, reps: 5, rpe: null }];
  assert.deepEqual(B.progressSets(mk(), 'load', { main: true, stepKg: 2.5 }).map(s => s.weight), [142.5, 127.5, 0]);
  assert.deepEqual(B.progressSets(mk(), 'load', { main: false, stepKg: 2.5 }).map(s => s.weight), [140, 125, 0]);
  assert.deepEqual(B.progressSets(mk(), 'rpe', {}).map(s => s.rpe), [8.5, 10, null]);
  assert.deepEqual(B.progressSets(mk(), 'reps', {}).map(s => s.reps), [4, 1, 4]);
  assert.deepEqual(B.progressSets(mk(), 'same', {}), mk());
});

test('splitByDone (B06): a block of logged and open sets becomes two blocks, each marked', () => {
  const sets = [{ completed: true }, { completed: true }, { completed: false }, { completed: false }];
  const out = B.splitByDone([{ startIdx: 0, count: 4, reps: 5 }], sets);
  assert.deepEqual(out.map(b => [b.startIdx, b.count, b.done, b.reps]), [[0, 2, true, 5], [2, 2, false, 5]]);
  assert.equal(B.loggedCount(sets), 2);
});

test('matchPrev: last week\'s same exercise, same day first, then anywhere in that week', () => {
  const sq = { lift: 'squat', variant: 'Competition', exerciseName: '' };
  const prev = { days: [{ exercises: [{ lift: 'bench', variant: 'Competition', sets: [] }] }, { exercises: [Object.assign({ id: 'p1' }, sq)] }] };
  assert.equal(B.matchPrev(prev, 0, sq).id, 'p1');
  assert.equal(B.matchPrev(prev, 0, { lift: 'pull', variant: '', exerciseName: 'Barbell Row' }), null);
  assert.equal(B.matchPrev(null, 0, sq), null);
});

test('looseFilter (B18): ohp, quat and benhc find their lifts; nonsense finds nothing', () => {
  const items = S.exerciseChoices({ variants: { squat: ['Competition', 'Paused'], bench: ['Competition'], deadlift: ['Competition', 'Romanian'] },
    accessories: { push: ['Overhead Press'], pull: ['Barbell Row'] }, cardio: ['Running'] });
  const titles = (q) => B.looseFilter(items, q).map(i => i.title);
  assert.ok(titles('ohp').includes('Overhead Press'), titles('ohp').join());
  assert.ok(titles('quat').some(t => /Squat/.test(t)), titles('quat').join());
  assert.ok(titles('benhc').some(t => /Bench/.test(t)), titles('benhc').join());
  assert.deepEqual(titles('zzzz'), []);
  assert.deepEqual(titles(''), []);
});

test('tipKey: one per lifter', () => {
  assert.notEqual(B.tipKey('a'), B.tipKey('b'));
});

test('REV-L02 planCopy: next week gets the plan, never the day (no extra sets, no PR attempts, no outcome)', () => {
  const day = [
    { id: 'a', weight: 142.5, plannedWeight: 140, reps: 4, plannedReps: 5, rpe: 8, rpeHi: 8.5, tempo: '3-1-0', completed: true, actualRpe: 9, completedAt: '2026-12-01', lastLogId: 'l1', note: 'felt slow' },
    { id: 'b', weight: 140, reps: 5, rpe: 8, skipped: true, completed: false },
    { id: 'c', weight: 200, reps: 1, rpe: null, extra: true, attempt: true, missed: true, skipped: true },
    { id: 'd', weight: 100, reps: 8, rpe: 7, extra: true, completed: true, actualRpe: 7 },
    { id: 'e', weight: 120, reps: 3, rpe: 7, attempt: true, completed: true }
  ];
  const mk = (w, r, rpe, t, s) => ({ weight: Number(w) || 0, reps: Number(r) || 0, rpe: rpe == null ? null : Number(rpe), tempo: t || '', completed: false, rpeHi: s.rpeHi });
  const out = B.planCopy(day, mk);
  assert.equal(out.length, 2, 'the extra set and both attempts stay on their day');
  assert.deepEqual(out[0], { weight: 140, reps: 5, rpe: 8, tempo: '3-1-0', completed: false, rpeHi: 8.5 }, 'planned load and reps, prescription kept');
  assert.deepEqual(out[1], { weight: 140, reps: 5, rpe: 8, tempo: '', completed: false, rpeHi: undefined }, 'a skipped planned set is copied open');
  for (const k of ['missed', 'skipped', 'extra', 'attempt', 'actualRpe', 'completedAt', 'lastLogId', 'plannedReps', 'plannedWeight']) assert.ok(!out.some(x => x[k]), k);
  assert.deepEqual(B.planCopy(null, mk), []);
});

console.log('solo-builder: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
