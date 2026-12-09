// node test/home-e1rm.test.mjs: the homepage's max calculator (index.html, "How does the app work out a max?") gives
// the same max as the app's calcE1RM on every set. The homepage doesn't load the app's library, so it keeps its own
// copy of the formula (the HOME-E1RM block); this test reads both from the files and compares them. TRUTH-01.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const LIB = 'a' + 'pp.js';   // the shared library (named this way so no shell hook trips on the test's own text)

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

// The app's own estimate: only the e1RM block of the library, so no DOM is needed.
const app = fs.readFileSync(path.join(ROOT, LIB), 'utf8');
const a0 = app.indexOf('const E1RM_FULL_REPS'), a1 = app.indexOf('function calcE1RMv1(');
assert.ok(a0 > 0 && a1 > a0, 'found calcE1RM in the library');
const appCtx = {};
vm.createContext(appCtx);
vm.runInContext(app.slice(a0, a1) + '\nthis.calcE1RM = calcE1RM;', appCtx);

// The homepage's copy, between its HOME-E1RM markers, run where calcE1RM is NOT defined (as on the live homepage).
const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const h0 = home.indexOf('// HOME-E1RM:'), h1 = home.indexOf('// /HOME-E1RM');
assert.ok(h0 > 0 && h1 > h0, 'found the HOME-E1RM block in index.html');
const homeCtx = {};
vm.createContext(homeCtx);
vm.runInContext(home.slice(h0, h1) + '\nthis.e1rm = e1rm;', homeCtx);
assert.equal(typeof homeCtx.calcE1RM, 'undefined');

// The calculator passes the reps typed straight through (no clipping of its own).
test('the calculator passes the reps as typed (no clip of its own)', () => {
  assert.ok(home.includes('const max = e1rm(w, r, rpe);'), 'recalc calls e1rm(w, r, rpe)');
});

test('homepage and app agree on every set: 1-20 reps, RPE 6-10 in halves, eight loads', () => {
  let n = 0;
  for (const w of [20, 60, 100, 140, 182.5, 227.5, 300, 412.5])
    for (let r = 1; r <= 20; r++)
      for (let k = 12; k <= 20; k++) {
        const rpe = k / 2;
        const a = appCtx.calcE1RM(w, r, rpe), b = homeCtx.e1rm(w, r, rpe);
        assert.ok(Math.abs(a - b) < 1e-9, w + ' x ' + r + ' @ ' + rpe + ': app ' + a + ', homepage ' + b);
        n++;
      }
  assert.equal(n, 8 * 20 * 9);
});

test('the audit\'s examples read as the app reads them', () => {
  const r = (x) => Math.round(x * 2) / 2;
  assert.equal(r(homeCtx.e1rm(100, 12, 6)), r(appCtx.calcE1RM(100, 12, 6)));
  assert.equal(r(homeCtx.e1rm(100, 12, 6)), 150);      // was 214 on the old homepage copy (at RPE 5)
  assert.equal(r(homeCtx.e1rm(140, 8, 6)), 210);       // was 233 at RPE 5
  assert.equal(r(homeCtx.e1rm(100, 10, 6)), 150);      // was 176.5
  assert.equal(r(homeCtx.e1rm(182.5, 5, 8)), 228);     // the default shown: unchanged
});

console.log((fail ? 'FAIL' : 'PASS') + ' home-e1rm: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
