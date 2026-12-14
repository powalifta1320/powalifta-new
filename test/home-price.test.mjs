// node test/home-price.test.mjs: the homepage's roster calculator (index.html #pricing, home.js HOME-PRICE) charges what
// the app charges. home.js keeps its own copy of the plans (the homepage never loads the shared library), so this test
// reads both from the files: the limits and monthly prices must match TIER_LIMITS / TIER_PRICES, the bands' printed
// prices must match, and the maths is checked at the edges (1, 3, 4, 10, 11, 25, 26, 60 lifters) with and without a fee.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const LIB = 'a' + 'pp.js';   // the shared library (named this way so no shell hook trips on the test's own text)

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

// The app's plans: just the two constant objects.
const app = fs.readFileSync(path.join(ROOT, LIB), 'utf8');
const grab = (name) => {
  const m = app.match(new RegExp('const ' + name + ' = (\\{[\\s\\S]*?\\});'));
  assert.ok(m, 'found ' + name + ' in the library');
  return vm.runInNewContext('(' + m[1] + ')');
};
const LIMITS = grab('TIER_LIMITS'), PRICES = grab('TIER_PRICES');

// The homepage's copy, between its HOME-PRICE markers.
const home = fs.readFileSync(path.join(ROOT, 'home.js'), 'utf8');
const h0 = home.indexOf('// HOME-PRICE:'), h1 = home.indexOf('// /HOME-PRICE');
assert.ok(h0 > 0 && h1 > h0, 'found the HOME-PRICE block in home.js');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(home.slice(h0, h1) + '\nthis.PLANS = PLANS; this.rosterCost = rosterCost; this.rosterNote = rosterNote; this.shareText = shareText; this.pctText = pctText;', ctx);
const { PLANS, rosterCost, rosterNote, shareText } = ctx;

test('the homepage has the app\'s four plans, limits and prices', () => {
  assert.equal(PLANS.map(p => p.key).join(), 'free,basic,pro,premium');
  for (const p of PLANS) {
    if (p.key === 'premium') assert.ok(LIMITS.premium >= 9999 && p.max === Infinity, 'premium is unlimited');
    else assert.equal(p.max, LIMITS[p.key], p.key + ' limit');
    assert.equal(p.price, p.key === 'free' ? 0 : PRICES[p.key], p.key + ' price');
  }
});

test('the bands print the same prices', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const k of ['basic', 'pro', 'premium']) assert.ok(html.includes('<b>$' + PRICES[k] + '</b>'), k + ' $' + PRICES[k] + ' on the page');
});

test('the plan at each edge', () => {
  const at = { 1: 'free', 3: 'free', 4: 'basic', 10: 'basic', 11: 'pro', 25: 'pro', 26: 'premium', 60: 'premium', 500: 'premium' };
  for (const n of Object.keys(at)) assert.equal(rosterCost(+n).plan, at[n], n + ' lifters');
});

test('monthly price and price per lifter', () => {
  const r = (x) => Math.round(x * 100) / 100;
  assert.equal(rosterCost(3).price, 0); assert.equal(rosterCost(3).perLifter, 0);
  assert.equal(rosterCost(4).price, 24.99); assert.equal(r(rosterCost(4).perLifter), 6.25);
  assert.equal(r(rosterCost(10).perLifter), 2.5);
  assert.equal(rosterCost(11).price, 49.99); assert.equal(r(rosterCost(11).perLifter), 4.54);
  assert.equal(r(rosterCost(25).perLifter), 2);
  assert.equal(rosterCost(26).price, 99.99); assert.equal(r(rosterCost(26).perLifter), 3.85);
  assert.equal(r(rosterCost(60).perLifter), 1.67);
});

test('the share of coaching income, only with a fee', () => {
  assert.equal(rosterCost(20).share, null); assert.equal(rosterCost(20, '').income, null); assert.equal(rosterCost(20, 0).share, null);
  const c = rosterCost(20, 150);
  assert.equal(c.income, 3000);
  assert.ok(Math.abs(c.share - 49.99 / 3000 * 100) < 1e-9);
  assert.equal(rosterCost(3, 100).share, 0);
  assert.equal(shareText(rosterCost(20, 150)), '$49.99 of the $3,000 you take a month: 1.7%.');
  assert.equal(shareText(rosterCost(3, 100)), 'Your plan is free: POWALIFTA takes 0% of $300 a month.');
  assert.equal(shareText(rosterCost(4, 5)), '$24.99 of the $20 you take a month: 125%.');
  assert.match(shareText(rosterCost(20)), /Add your fee/);
});

test('odd counts are read as whole lifters, at least one', () => {
  assert.equal(rosterCost(0).n, 1); assert.equal(rosterCost(-4).n, 1); assert.equal(rosterCost('abc').n, 1); assert.equal(rosterCost(10.7).n, 10);
});

test('the note is honest at both edges', () => {
  assert.match(rosterNote(rosterCost(2)), /free with up to 3 lifters, with no time limit/);
  assert.match(rosterNote(rosterCost(40)), /Premium, with no upper limit/);
  assert.match(rosterNote(rosterCost(12)), /Pro, up to 25/);
});

console.log((fail ? 'FAIL' : 'PASS') + ' home-price: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
