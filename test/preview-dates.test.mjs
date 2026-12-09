// The coach preview's demo follows today (audit COACH-13, LOOK-09): coach-preview/kit/data.js moves every date in
// window.DEMO on by whole weeks, to the latest Tuesday on or before the visit, words included, and a visit keeps
// its week. Loads data.js in a sandbox with a fixed clock. Run: node test/preview-dates.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'coach-preview/kit/data.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null ? '  (' + extra + ')' : '')); };

function load(nowIso, store, search) {
  const RealDate = Date, fixed = new RealDate(nowIso).getTime();
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
  const ss = store || new Map();
  const sessionStorage = { getItem: (k) => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)), removeItem: (k) => ss.delete(k) };
  const window = { location: { search: search || '' }, sessionStorage };
  vm.runInNewContext(SRC, { window, Date: FakeDate, URLSearchParams, JSON, Math, String, Object, Array, RegExp, Number });
  return { D: window.DEMO, ss };
}
const flat = (o, out = []) => { if (Array.isArray(o)) o.forEach((v) => flat(v, out)); else if (o && typeof o === 'object') Object.values(o).forEach((v) => flat(v, out)); else if (typeof o === 'string') out.push(o); return out; };

// on the export day nothing moves
let r = load('2026-11-10T09:00:00');
ok('export day: today stays 2026-11-10', r.D.today === '2026-11-10', r.D.today);
ok('export day: shift 0', r.D.shiftDays === 0);
const base = flat(Object.assign({}, r.D, { made0: null }));

// a Wednesday four weeks later: the latest Tuesday on or before it
r = load('2026-12-09T09:00:00');
ok('9 Dec 2026: today is Tuesday 8 Dec', r.D.today === '2026-12-08', r.D.today);
ok('9 Dec 2026: shift is 28 days', r.D.shiftDays === 28);
ok('the clock keeps its time of day', r.D.made === '2026-12-08T07:20', r.D.made);
ok('the export time is kept as made0', r.D.made0 === '2026-11-10T07:20');
ok('a Tuesday', new Date(r.D.today + 'T12:00:00Z').getUTCDay() === 2);
const moved = flat(Object.assign({}, r.D, { made0: null }));
ok('same number of strings', moved.length === base.length, base.length + ' vs ' + moved.length);
// every ISO day moved by exactly 28 days, nothing else in those strings changed
let isoBad = 0, isoN = 0;
base.forEach((s, i) => { const a = s.match(/\d{4}-\d{2}-\d{2}/g) || []; const b = moved[i].match(/\d{4}-\d{2}-\d{2}/g) || []; a.forEach((d, j) => { isoN++; const diff = (Date.parse(b[j] + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 864e5; if (diff !== 28) isoBad++; }); });
ok('every ISO date moved 28 days (' + isoN + ')', isoN > 1000 && isoBad === 0, isoBad);
// words
const has = (re) => moved.some((s) => re.test(s));
ok('"Answered Wed 4 Nov" reads "Answered Wed 2 Dec"', has(/^Answered Wed 2 Dec$/));
ok('"Last trained Thu, Oct 29" reads "Thu, Nov 26"', has(/^Last trained Thu, Nov 26$/));
ok('"last month is November" reads December', has(/last month is December\./));
ok('no word date left from the export month pair', !moved.some((s, i) => s !== base[i] && /\b10 Nov\b/.test(s)));
ok('a string with no date is untouched', base.every((s, i) => /\d{4}-\d{2}-\d{2}|\b(Sep|Oct|Nov|Dec|Jan|Feb)\b|ember|January|February/.test(s) || s === moved[i]));

// the visit keeps its week across a Monday midnight
const store = new Map();
r = load('2026-12-14T23:59:00', store);
ok('Mon 14 Dec: still Tuesday 8 Dec', r.D.today === '2026-12-08', r.D.today);
r = load('2026-12-15T08:00:00', store);
ok('the same visit on Tue 15 Dec keeps 8 Dec', r.D.today === '2026-12-08', r.D.today);
r = load('2026-12-15T08:00:00');
ok('a new visit on Tue 15 Dec opens on 15 Dec', r.D.today === '2026-12-15', r.D.today);

// the fresh desk moves too
r = load('2026-12-09T09:00:00', null, '?fresh=1');
ok('fresh desk: today follows', r.D.fresh === true && r.D.today === '2026-12-08', r.D.today);
ok('fresh desk: its week days follow', (r.D.week.days || []).every((d) => !d.iso || d.iso >= '2026-12-07'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
