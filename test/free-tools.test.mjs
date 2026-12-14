// node test/free-tools.test.mjs: the free tools' maths (tools.js, which public pages load) gives exactly the app's
// results. The app's functions are cut out of the shared library by name and run in a vm; tools.js is run beside them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const LIB = 'a' + 'pp.js';
const J = (x) => JSON.parse(JSON.stringify(x));
const same = (a, b, m) => assert.equal(JSON.stringify(J(a)), JSON.stringify(J(b)), m);
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

const src = fs.readFileSync(path.join(ROOT, LIB), 'utf8');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, 'found ' + from); return src.slice(a, b); };
const store = new Map();
const ctx = { localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) } };
vm.createContext(ctx);
const code = [
  cut('const UNIT_KEY', 'function toggleUnit('),
  cut('const E1RM_FULL_REPS', 'function calcE1RMv1('),
  cut('function dotsScore(', '// IPF GoodLift'),
  cut('const PLATE_SIZES = ', 'function _gymPrefs('),
  cut('function _gymPrefs(', 'function gymBar()'),
  cut('function gymBar()', '// "All", "No 25s"'),
  cut('function platesForSide(', '// Your gym\'s plates: tap'),
  cut('function _roundToPlate(', '// =========================================================\n// GOAL FEASIBILITY'),
  cut('const PLATE_LOOK = ', 'function _barDisplay()'),
  cut('function meetStep(', '// Good lift = two or more'),
  cut('function bouncerOpener(', '// The bouncer\'s reference'),
  cut('function meetAttempts(', '// Press and hold'),
  'this.A = { calcE1RM, weightForTarget, dotsScore, platesForSide, plateBreakdown, PLATE_LOOK, roundMeet, meetAttempts, loadStepKg, setGymPlates, setGymBar, setUnit, gymPlates };',
].join('\n');
vm.runInContext(code, ctx);
const A = ctx.A;
const tctx = { window: undefined }; vm.createContext(tctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'tools.js'), 'utf8').replace('globalThis)', 'this)'), tctx);
const T = tctx.PowaTools;
assert.ok(T, 'tools.js exposes PowaTools');

test('calcE1RM: weights 20-412.5, reps 1-30, RPE 1-10 in halves', () => {
  let n = 0;
  for (const w of [20, 60, 100, 140, 182.5, 227.5, 300, 412.5]) for (let r = 1; r <= 30; r++) for (let k = 2; k <= 20; k++) { assert.equal(T.calcE1RM(w, r, k / 2), A.calcE1RM(w, r, k / 2)); n++; }
  assert.equal(n, 8 * 30 * 19);
});

test('weightForTarget: every reps x RPE, kg and lbs steps, several maxes', () => {
  let n = 0;
  for (const unit of ['kg', 'lbs']) {
    A.setUnit(unit); A.setGymPlates('kg', []); A.setGymPlates('lbs', []);
    const stepKg = A.loadStepKg(unit);
    for (const e of [60, 117.3, 180, 224.9, 301.7, 450]) for (let r = 1; r <= 12; r++) for (let k = 12; k <= 20; k++) {
      assert.equal(T.weightForTarget(e, r, k / 2, stepKg), A.weightForTarget(e, r, k / 2)); n++;
    }
  }
  assert.ok(n > 1000);
});

test('dotsScore: both sexes, 30-220 kg bodyweights (clamped ends too), eight totals', () => {
  for (const sex of ['male', 'female']) for (let bw = 30; bw <= 220; bw += 2.5) for (const t of [0, 150, 320, 455, 600, 722.5, 900, 1000]) assert.equal(T.dotsScore(t, bw, sex), A.dotsScore(t, bw, sex));
  assert.equal(T.dotsScore(600, 83, 'male'), A.dotsScore(600, 83, 'male'));
});

test('totalForDots reaches the target and is the smallest loadable total that does', () => {
  for (const sex of ['male', 'female']) for (const unit of ['kg', 'lbs']) for (const bw of [52, 67.5, 83, 105, 140]) for (const target of [250, 300, 410, 500]) {
    const step = unit === 'lbs' ? 5 * 0.45359237 : 2.5, t = T.totalForDots(target, bw, sex, unit);
    assert.ok(T.dotsScore(t, bw, sex) >= target, 'reaches');
    assert.ok(T.dotsScore(t - step, bw, sex) < target, 'one step less does not');
  }
});

test('plate loads equal the app\'s plateBreakdown: both units, bars, plate sets, 0-400 in steps', () => {
  let n = 0;
  const sets = { kg: [[25, 20, 15, 10, 5, 2.5, 1.25], [20, 10, 5, 2.5], [25, 15, 5, 1.25], [20, 15, 10, 5, 2.5]], lbs: [[45, 35, 25, 10, 5, 2.5], [45, 25, 10, 5, 2.5], [45, 10, 5]] };
  for (const unit of ['kg', 'lbs']) for (const bar of unit === 'kg' ? [20, 15, 25] : [45, 35]) for (const have of sets[unit]) {
    A.setUnit(unit); A.setGymPlates(unit, have);
    for (let w = 0; w <= 400; w += unit === 'kg' ? 1.25 : 2.5) {
      const tk = unit === 'lbs' ? w * 0.45359237 : w;   // the app takes kg and converts
      const a = A.plateBreakdown(tk, bar), b = T.plateLoad(w, unit, bar, have, 0);
      if (!w || w < bar) { assert.ok(a.error && b.error === 'below'); continue; }
      same(b.plates, a.plates, unit + ' ' + bar + ' ' + w);
      assert.equal(!b.error, !a.error, 'exactness ' + w); n++;
    }
  }
  assert.ok(n > 1000);
});

test('collars come off first, as plateLoadout does (2.5 kg each)', () => {
  A.setUnit('kg'); A.setGymPlates('kg', []);
  for (const w of [60, 100, 182.5, 250, 300.5]) {
    const a = A.plateBreakdown(w - 5, 20), b = T.plateLoad(w, 'kg', 20, [25, 20, 15, 10, 5, 2.5, 1.25], 2.5);
    same(b.plates, a.plates); assert.equal(!b.error, !a.error);
  }
});

test('an impossible target names a closest load under and over that really can be loaded', () => {
  const have = [25, 20, 10, 5], r = T.plateLoad(142.5, 'kg', 20, have, 0);
  assert.equal(r.error, 'short');
  const sum = (p) => p.reduce((s, x) => s + x, 0);
  assert.equal(20 + 2 * sum(r.below.plates), r.below.total); assert.ok(r.below.total < 142.5);
  assert.equal(20 + 2 * sum(r.above.plates), r.above.total); assert.ok(r.above.total > 142.5);
  const between = (x) => x > r.below.total && x < r.above.total;
  for (let x = r.below.total + 0.25; x < r.above.total; x += 0.25) assert.ok(!between(x) || T.plateLoad(x, 'kg', 20, have, 0).error === 'short', 'nothing loadable between');
});

test('plate colours and sizes are the app\'s', () => {
  same(JSON.parse(JSON.stringify(T.PLATE_LOOK)), JSON.parse(JSON.stringify(A.PLATE_LOOK)));
  A.setUnit('kg'); A.setGymPlates('kg', []); A.setGymPlates('lbs', []);
  same(T.PLATE_SIZES.kg, Array.from(A.gymPlates('kg'))); same(T.PLATE_SIZES.lbs, Array.from(A.gymPlates('lbs')));
});

test('meetAttempts: three strategies, kg and lbs, maxes 40-450, no recent-set reference', () => {
  const ath = fs.readFileSync(path.join(ROOT, 'a' + 'thlete.html'), 'utf8');
  const blk = ath.slice(ath.indexOf('const MEET_STRATEGIES'), ath.indexOf('function ensureMeetModal'));
  const sc = {}; vm.createContext(sc); vm.runInContext(blk + '\nthis.S = MEET_STRATEGIES;', sc);
  same(JSON.parse(JSON.stringify(T.STRATEGIES)), JSON.parse(JSON.stringify(sc.S)));
  for (const k of Object.keys(T.STRATEGIES)) for (const unit of ['kg', 'lbs']) for (let m = 40; m <= 450; m += 7.3) {
    const a = A.meetAttempts(m, 0, T.STRATEGIES[k].pcts, unit), b = T.meetAttempts(m, 0, T.STRATEGIES[k].pcts, unit);
    same(b.attempts, Array.from(a.attempts)); assert.equal(b.base, a.base);
  }
});

test('reading numbers: decimal comma, spaces, junk', () => {
  assert.equal(T.parseNum('182,5'), 182.5); assert.equal(T.parseNum(' 1 200 '), 1200); assert.equal(T.parseNum(''), null);
  assert.ok(Number.isNaN(T.parseNum('12a'))); assert.ok(Number.isNaN(T.parseNum('-5')));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
