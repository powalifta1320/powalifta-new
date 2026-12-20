#!/usr/bin/env node
/*
 * Headless runner for tests.html — no browser, no dependencies.
 *
 * Loads app.js + the tests.html assertion block in ONE vm context (so their
 * top-level const/function declarations share scope, exactly like two <script>
 * tags in a browser), against a Proxy-stubbed DOM + a real Map-backed
 * localStorage, plus a minimal real DOM (createElement) so the buildPager
 * element tests run too.
 *
 * Run:  node test/run-unit-tests.js
 * Exit: 0 = every test ran and passed (except the browser-only ones below),
 *       1 = a failure, 2/3 = load error, 4 = a function declared twice,
 *       5 = a test that should run here did not (POWA_ALLOW_SKIP=1 allows it).
 *
 * NOTE: the "importer (athlete.html)" group needs athlete.html in an iframe,
 * which only works in a browser — those cases are listed as "not run
 * headless", by design. Open tests.html in a browser for the full count.
 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const ROOT = path.join(__dirname, '..');

// ---- recursive no-op DOM stub (absorbs document.getElementById(...).foo chains) ----
function makeStub() {
  const f = function () { return P; };
  const P = new Proxy(f, {
    get(t, p) {
      if (p === Symbol.toPrimitive) return () => '';
      if (p === Symbol.iterator) return function* () {};
      if (p === 'length') return 0;
      if (p === 'nodeType') return 1;
      if (p === 'style' || p === 'classList') return P;
      if (p === 'dataset') return {};
      return P;
    },
    set() { return true; }, apply() { return P; }, has() { return true; },
  });
  return P;
}
const domStub = makeStub();

// ---- minimal REAL DOM (only what el()/buildPager + the pagination tests need) ----
class TextNode {
  constructor(t) { this.nodeType = 3; this._text = String(t); this.parentNode = null; }
  get textContent() { return this._text; }
}
function parseSel(sel) {
  const out = { tag: null, classes: [], attr: null, notClasses: [] };
  let s = sel.trim();
  const notM = s.match(/:not\(([^)]*)\)/);
  if (notM) { notM[1].split('.').filter(Boolean).forEach(c => out.notClasses.push(c.trim())); s = s.replace(notM[0], ''); }
  const attrM = s.match(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/);
  if (attrM) { out.attr = { name: attrM[1], val: attrM[2] == null ? null : attrM[2] }; s = s.replace(attrM[0], ''); }
  const parts = s.split('.');
  if (parts[0]) out.tag = parts[0].toUpperCase();
  parts.slice(1).filter(Boolean).forEach(c => out.classes.push(c));
  return out;
}
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.attributes = {}; this.className = ''; this.id = '';
    this.children = []; this.childNodes = []; this.parentNode = null;
    this.style = {}; this.dataset = {}; this._listeners = {};
    this.disabled = false; this._html = null;
  }
  appendChild(c) { c.parentNode = this; this.childNodes.push(c); if (c instanceof El) this.children.push(c); return c; }
  removeChild(c) { this.childNodes = this.childNodes.filter(x => x !== c); this.children = this.children.filter(x => x !== c); return c; }
  replaceChild(n, old) {   // PowaNotify.placeCoach puts the card where its spot was
    const i = this.childNodes.indexOf(old); if (i < 0) return old;
    n.parentNode = this; this.childNodes[i] = n; old.parentNode = null;
    this.children = this.childNodes.filter(x => x instanceof El);
    return old;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) { if (k === 'class') return this.className || null; return k in this.attributes ? this.attributes[k] : null; }
  hasAttribute(k) { return k === 'class' ? !!this.className : (k in this.attributes); }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
  removeEventListener(t, fn) { if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(f => f !== fn); }
  dispatchEvent(ev) { (this._listeners[(ev && ev.type) || ''] || []).forEach(f => f.call(this, ev || { type: '', target: this })); return true; }
  click() { if (!this.disabled) this.dispatchEvent({ type: 'click', target: this }); }
  focus() {} blur() {} scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 }; }
  cloneNode() { const c = new El(this.tagName); c.className = this.className; c.attributes = { ...this.attributes }; return c; }
  get classList() {
    const self = this;
    return {
      add: (...cs) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.add(c)); self.className = [...s].join(' '); },
      remove: (...cs) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); cs.forEach(c => s.delete(c)); self.className = [...s].join(' '); },
      contains: c => self.className.split(/\s+/).includes(c),
      toggle: c => { if (self.classList.contains(c)) { self.classList.remove(c); return false; } self.classList.add(c); return true; },
    };
  }
  set textContent(v) { this.childNodes = []; this.children = []; this._html = null; this.appendChild(new TextNode(v)); }
  get textContent() {
    if (this._html != null) return String(this._html).replace(/<[^>]*>/g, '');
    return this.childNodes.map(n => n instanceof El ? n.textContent : n._text).join('');
  }
  set innerHTML(v) { this._html = v; this.childNodes = []; this.children = []; }
  get innerHTML() { return this._html == null ? '' : this._html; }
  _matches(p) {
    if (p.tag && this.tagName !== p.tag) return false;
    if (p.classes.some(c => !this.classList.contains(c))) return false;
    if (p.notClasses.some(c => this.classList.contains(c))) return false;
    if (p.attr) { const v = this.getAttribute(p.attr.name); if (v == null) return false; if (p.attr.val != null && v !== p.attr.val) return false; }
    return true;
  }
  _walk(acc) { for (const c of this.children) { acc.push(c); c._walk(acc); } return acc; }
  querySelectorAll(sel) { const p = parseSel(sel); return this._walk([]).filter(n => n._matches(p)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { const p = parseSel(sel); let n = this; while (n) { if (n._matches && n._matches(p)) return n; n = n.parentNode; } return null; }
  contains(n) { return this._walk([]).includes(n); }
}

// ---- real localStorage --------------------------------------------------------
const store = new Map();
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(String(k), String(v)),
  removeItem: k => store.delete(k), clear: () => store.clear(),
  key: i => [...store.keys()][i] ?? null, get length() { return store.size; },
};

// ---- sandbox globals ----------------------------------------------------------
const sandbox = {};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
sandbox.addEventListener = () => {}; sandbox.removeEventListener = () => {}; sandbox.dispatchEvent = () => true;
sandbox.scrollTo = () => {}; sandbox.scrollY = 0; sandbox.innerWidth = 375; sandbox.innerHeight = 812;
sandbox.localStorage = localStorage;
sandbox.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
sandbox.console = console;
sandbox.document = new Proxy({}, {
  get(t, p) {
    if (p === 'documentElement' || p === 'body' || p === 'head') return domStub;
    if (p === 'cookie') return '';
    if (p === 'readyState') return 'complete';
    if (p === 'createElement') return tag => new El(tag);
    if (p === 'createTextNode') return txt => new TextNode(txt);
    if (p === 'createDocumentFragment') return () => new El('#fragment');
    return () => domStub;
  },
});
sandbox.navigator = { userAgent: 'node', language: 'en-US', onLine: true, vibrate: () => {}, serviceWorker: undefined };
sandbox.location = { href: 'http://localhost/tests.html', search: '', hash: '', pathname: '/tests.html', origin: 'http://localhost', reload() {} };
sandbox.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
sandbox.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0);
sandbox.cancelAnimationFrame = id => clearTimeout(id);
sandbox.setTimeout = setTimeout; sandbox.clearTimeout = clearTimeout;
sandbox.setInterval = () => 0; sandbox.clearInterval = () => {};
sandbox.fetch = () => Promise.reject(new Error('no network in test harness'));
sandbox.CustomEvent = function () { return {}; };
sandbox.Event = function () { return {}; };
sandbox.IntersectionObserver = function () { return { observe() {}, disconnect() {}, unobserve() {} }; };
sandbox.MutationObserver = function () { return { observe() {}, disconnect() {} }; };
sandbox.getComputedStyle = () => domStub;
sandbox.alert = () => {}; sandbox.confirm = () => true; sandbox.prompt = () => null;
sandbox.URL = URL; sandbox.URLSearchParams = URLSearchParams;
sandbox.Intl = Intl; sandbox.crypto = require('crypto').webcrypto;
sandbox.TextDecoder = TextDecoder; sandbox.TextEncoder = TextEncoder;   // IMPORTS: decoding a file's bytes (browsers have both)
sandbox.btoa = s => Buffer.from(s, 'binary').toString('base64');
sandbox.atob = s => Buffer.from(s, 'base64').toString('binary');
vm.createContext(sandbox);
// IMPORTS: the vendored file readers (SheetJS mini, fflate) as tests.html loads them, each in its own script so their
// minified code stays out of the duplicate-function check below. The app itself loads them only when a file needs them.
for (const lib of ['import-lib-xlsx.js', 'import-lib-fflate.js']) {
  if (fs.existsSync(path.join(ROOT, lib))) vm.runInContext(fs.readFileSync(path.join(ROOT, lib), 'utf8'), sandbox, { filename: lib });
}

// ---- assemble app.js + the tests.html assertion block -------------------------
// tests.html loads app.js then clubs.js; mirror that so the club helpers
// (rankClubMembers, weekChallenge, clubWeekScore, …) are defined here too.
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8') + '\n;\n' +
  fs.readFileSync(path.join(ROOT, 'clubs.js'), 'utf8') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'health.js')) ? fs.readFileSync(path.join(ROOT, 'health.js'), 'utf8') : '') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'switch-kit.js')) ? fs.readFileSync(path.join(ROOT, 'switch-kit.js'), 'utf8') : '') + '\n;\n' +
  // IMPORTS: the intake's parsers, recognisers, layout classifier and mapper (tests.html "imports (import-core.js)")
  (fs.existsSync(path.join(ROOT, 'import-core.js')) ? fs.readFileSync(path.join(ROOT, 'import-core.js'), 'utf8') : '') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'voice.js')) ? fs.readFileSync(path.join(ROOT, 'voice.js'), 'utf8') : '') + '\n;\n' +
  // VIDEO REVIEW hook: the review tool's pure geometry (tests.html "video review")
  (fs.existsSync(path.join(ROOT, 'video-review.js')) ? fs.readFileSync(path.join(ROOT, 'video-review.js'), 'utf8') : '') + '\n;\n' +
  // MEET DAY hook: the planner, lifting order and offline reconcile (tests.html "meet day (M8)")
  (fs.existsSync(path.join(ROOT, 'meetday.js')) ? fs.readFileSync(path.join(ROOT, 'meetday.js'), 'utf8') : '') + '\n;\n' +
  // SOCIAL SIGN-IN hook: the nonce hash, role routing and identity mapping (tests.html "social sign-in")
  (fs.existsSync(path.join(ROOT, 'social-auth.js')) ? fs.readFileSync(path.join(ROOT, 'social-auth.js'), 'utf8') : '') + '\n;\n' +
  // LIFTERS: the coach's groups, lines, answers and the block picture (tests.html "lifters")
  (fs.existsSync(path.join(ROOT, 'coach-lifters.js')) ? fs.readFileSync(path.join(ROOT, 'coach-lifters.js'), 'utf8') : '') + '\n;\n' +
  // THE COACH'S DAY ON THE LAPTOP: Training today, check-ins, the week's agenda, wins, a lifter's week, meet plan, readiness, history (tests.html "desk day (desk-day.js)")
  (fs.existsSync(path.join(ROOT, 'desk-day.js')) ? fs.readFileSync(path.join(ROOT, 'desk-day.js'), 'utf8') : '') + '\n;\n' +
  // PROGRAM FROM A PHOTO: the read -> draft -> weeks path and its checks (tests.html "program from a photo")
  (fs.existsSync(path.join(ROOT, 'program-photo.js')) ? fs.readFileSync(path.join(ROOT, 'program-photo.js'), 'utf8') : '') + '\n;\n' +
  // INTAKE: the lifter's questionnaire (tests.html "intake")
  (fs.existsSync(path.join(ROOT, 'intake.js')) ? fs.readFileSync(path.join(ROOT, 'intake.js'), 'utf8') : '') + '\n;\n' +
  // CLIENTS + INTAKE: the schedule, a client's status, the summary, money words, the intake lines (tests.html "clients (clients.js)")
  (fs.existsSync(path.join(ROOT, 'clients.js')) ? fs.readFileSync(path.join(ROOT, 'clients.js'), 'utf8') : '') + '\n;\n' +
  // GET PAID (beta): the coach's link check and the lifter's card (tests.html "pay links")
  (fs.existsSync(path.join(ROOT, 'pay-links.js')) ? fs.readFileSync(path.join(ROOT, 'pay-links.js'), 'utf8') : '') + '\n;\n' +
  // HOME: the fixes for a reason (tests.html "check-in nudge")
  (fs.existsSync(path.join(ROOT, 'coach-home.js')) ? fs.readFileSync(path.join(ROOT, 'coach-home.js'), 'utf8') : '') + '\n;\n' +
  // WEEKLY NOTE + SAVED REPLIES: the week's draft, who is due one, the replies' storage (tests.html "weekly note (weekly-note.js)")
  (fs.existsSync(path.join(ROOT, 'weekly-note.js')) ? fs.readFileSync(path.join(ROOT, 'weekly-note.js'), 'utf8') : '') + '\n;\n' +
  // ASK AI: the coach's prompt builder only, the panel switched off as tests.html does (tests.html "Ask AI: the coach prompt")
  'window.POWA_AI = { enabled: false };\n' +
  (fs.existsSync(path.join(ROOT, 'ai-chat.js')) ? fs.readFileSync(path.join(ROOT, 'ai-chat.js'), 'utf8') : '') + '\n;\n' +
  // BLOCK DNA: a block's fingerprint, two blocks compared in plain sentences (tests.html "block DNA (block-dna.js)")
  (fs.existsSync(path.join(ROOT, 'block-dna.js')) ? fs.readFileSync(path.join(ROOT, 'block-dna.js'), 'utf8') : '') + '\n;\n' +
  // CAREER: a lifter's PRs, meets, class moves, blocks and milestones, newest first (tests.html "career (career.js)")
  (fs.existsSync(path.join(ROOT, 'career.js')) ? fs.readFileSync(path.join(ROOT, 'career.js'), 'utf8') : '') + '\n;\n' +
  // COACH CHALLENGES: the values, the ranking and the words (tests.html "coach challenges (challenges.js)")
  (fs.existsSync(path.join(ROOT, 'challenges.js')) ? fs.readFileSync(path.join(ROOT, 'challenges.js'), 'utf8') : '') + '\n;\n' +
  // CAPACITY: the coach's hours against the work each lifter makes (tests.html "capacity (capacity.js)")
  (fs.existsSync(path.join(ROOT, 'capacity.js')) ? fs.readFileSync(path.join(ROOT, 'capacity.js'), 'utf8') : '') + '\n;\n' +
  // BUSY WEEKS: the days a lifter can train, the plan, applying it (tests.html "busy weeks (busy-week.js)")
  (fs.existsSync(path.join(ROOT, 'busy-week.js')) ? fs.readFileSync(path.join(ROOT, 'busy-week.js'), 'utf8') : '') + '\n;\n' +
  // COACH REPORT: the team's week, the Monday push and email, the Thursday check, and the in-app report's
  // markup (tests.html "coach alerts + Monday report (coach-report.js)")
  (fs.existsSync(path.join(ROOT, 'coach-report.js')) ? fs.readFileSync(path.join(ROOT, 'coach-report.js'), 'utf8') : '') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'coach-report-ui.js')) ? fs.readFileSync(path.join(ROOT, 'coach-report-ui.js'), 'utf8') : '') + '\n;\n' +
  // THE IPHONE APP'S COACH SCREENS: Home, Lifters, a lifter (coach-app.js) and Programs (coach-program.js):
  // their pure helpers (tests.html "coach app (coach-app.js)", "programs (coach-program.js)")
  (fs.existsSync(path.join(ROOT, 'coach-app.js')) ? fs.readFileSync(path.join(ROOT, 'coach-app.js'), 'utf8') : '') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'coach-program.js')) ? fs.readFileSync(path.join(ROOT, 'coach-program.js'), 'utf8') : '') + '\n;\n' +
  // THE DESK'S PROGRAM EDITOR: the week as a program, its edits, drafts, the team adapter (tests.html "desk program (desk-program.js)")
  (fs.existsSync(path.join(ROOT, 'desk-program.js')) ? fs.readFileSync(path.join(ROOT, 'desk-program.js'), 'utf8') : '') + '\n;\n' +
  // PROGRAM BUILDER: the solo lifter's editor on a laptop, its pure round trip (tests.html "lifter program (lifter-program.js)")
  (fs.existsSync(path.join(ROOT, 'lifter-program.js')) ? fs.readFileSync(path.join(ROOT, 'lifter-program.js'), 'utf8') : '') + '\n;\n' +
  // PROGRAM SHELF: the fixed programs a solo lifter picks from and the checker (tests.html "program shelf (program-shelf.js)")
  (fs.existsSync(path.join(ROOT, 'program-shelf.js')) ? fs.readFileSync(path.join(ROOT, 'program-shelf.js'), 'utf8') : '') + '\n;\n' +
  // A TEMPLATE FITTED TO THE LIFTER: scale its kilos, clear or keep, the changes and the loads over a max (tests.html "a template fitted to the lifter")
  (fs.existsSync(path.join(ROOT, 'coach-template-fit.js')) ? fs.readFileSync(path.join(ROOT, 'coach-template-fit.js'), 'utf8') : '') + '\n;\n' +
  // ALLOW NOTIFICATIONS: when to ask, what to say, what the device can do, the demo card (tests.html "allow notifications (notify.js)")
  (fs.existsSync(path.join(ROOT, 'notify.js')) ? fs.readFileSync(path.join(ROOT, 'notify.js'), 'utf8') : '') + '\n;\n' +
  // MORNING CHECK: the next step, once a day, the 7 reminder mornings (tests.html "daily check (daily-check.js)")
  (fs.existsSync(path.join(ROOT, 'daily-check.js')) ? fs.readFileSync(path.join(ROOT, 'daily-check.js'), 'utf8') : '') + '\n;\n' +
  // YOU AND THE FIRST RUN: Your plan's numbers and its status line (tests.html "you and the first run (coach-you.js)")
  (fs.existsSync(path.join(ROOT, 'coach-you.js')) ? fs.readFileSync(path.join(ROOT, 'coach-you.js'), 'utf8') : '') + '\n;\n' +
  // HOME SCREEN WIDGETS: the coach's block for the widgets (tests.html "Home Screen widgets")
  (fs.existsSync(path.join(ROOT, 'coach-widget.js')) ? fs.readFileSync(path.join(ROOT, 'coach-widget.js'), 'utf8') : '') + '\n;\n' +
  // FEEDBACK: a problem's details, the scrub, the words, the draft (tests.html "feedback (feedback.js)")
  (fs.existsSync(path.join(ROOT, 'feedback.js')) ? fs.readFileSync(path.join(ROOT, 'feedback.js'), 'utf8') : '') + '\n;\n' +
  // HOME: the lifter's week on a laptop, its pure parts (tests.html "lifter home (lifter-home.js)")
  (fs.existsSync(path.join(ROOT, 'lifter-home.js')) ? fs.readFileSync(path.join(ROOT, 'lifter-home.js'), 'utf8') : '') + '\n;\n' +
  // LIFTER DAILY: carry a set forward, the session's ending, next week from this one (tests.html "lifter daily (lifter-daily.js)")
  (fs.existsSync(path.join(ROOT, 'lifter-daily.js')) ? fs.readFileSync(path.join(ROOT, 'lifter-daily.js'), 'utf8') : '') + '\n;\n' +
  // BRING YOUR SPREADSHEET: the hand-off record and the reading side (tests.html "bring your spreadsheet")
  (fs.existsSync(path.join(ROOT, 'sheet-handoff.js')) ? fs.readFileSync(path.join(ROOT, 'sheet-handoff.js'), 'utf8') : '') + '\n;\n' +
  (fs.existsSync(path.join(ROOT, 'sheet-preview-core.js')) ? fs.readFileSync(path.join(ROOT, 'sheet-preview-core.js'), 'utf8') : '');
// ---- a function declared twice: the later one silently wins for the whole page ------------
// (27 Oct 2026: a second rpeLoadPct, a percent where the first was a fraction, made every
// RPE-only load suggestion 100× too heavy on the live site.) Top-level declarations only.
{
  const seen = {}, twice = [];
  const deskSrc = fs.existsSync(path.join(ROOT, 'desk.js')) ? fs.readFileSync(path.join(ROOT, 'desk.js'), 'utf8') : '';
  [appSrc, deskSrc].forEach(src => {
    for (const m of src.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) { if (seen[m[1]]) twice.push(m[1]); seen[m[1]] = 1; }
  });
  if (twice.length) { console.error('FUNCTION DECLARED TWICE (the later one wins everywhere): ' + twice.join(', ')); process.exit(4); }
}
const html = fs.readFileSync(path.join(ROOT, 'tests.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
let testSrc = scripts[scripts.length - 1];
const declared = (testSrc.match(/\btest\(['"]/g) || []).length; // test() calls in the file
// Alias the results object to a real global so counts survive a DOM-render-tail throw.
testSrc = testSrc.replace(/const T = \{[^}]*\};/, m => m + '\nglobalThis.__T = T;');

const combined =
  appSrc + '\n;\n' +
  'try {\n' + testSrc + '\n} catch (e) { globalThis.__LOAD_ERR = String(e && e.stack || e); }\n' +
  ';globalThis.__TESTOUT = (globalThis.__T) ? {pass:__T.pass, fail:__T.fail, skip:__T.skip, ' +
  'fails: __T.groups.flatMap(g=>g.cases.filter(c=>c.status==="fail").map(c=>g.name+" :: "+c.name+" — "+c.err)), ' +
  'skips: __T.groups.flatMap(g=>g.cases.filter(c=>c.status==="skip").map(c=>({ group: g.name, name: c.name, why: c.err || "" })))} : null;';

try {
  vm.runInContext(combined, sandbox, { filename: 'app+tests.js', timeout: 20000 });
} catch (e) {
  console.error('FATAL load error:', e && e.stack || e);
  process.exit(2);
}

const out = sandbox.__TESTOUT;
if (sandbox.__LOAD_ERR) console.error('Test-script error (post-parse):', sandbox.__LOAD_ERR);
if (!out) { console.error('No test output — T undefined (app.js threw at load).'); process.exit(3); }

const executed = out.pass + out.fail + out.skip;
const notRun = declared - executed;
// What did not run is said by name, and only what is browser-only BY DESIGN is allowed (audit TRUTH-32, 9 Dec 2026:
// a run that skipped tests used to look as green as one that ran them all):
//  - the "importer (athlete.html)" group: runImporterTests() needs athlete.html in an iframe; its test() count is
//    read from tests.html, so a test added anywhere else that fails to run is caught;
//  - a skip() whose reason starts "needs a real DOM" (the test has a headless twin or needs layout).
// Anything else (a file "not loaded", a group that threw before its tests) fails the run with exit 5, unless
// POWA_ALLOW_SKIP=1 says skips are fine for this run.
const ALLOW_SKIP = process.env.POWA_ALLOW_SKIP === '1';
const impFn = (testSrc.match(/function runImporterTests\([\s\S]*?\n\}/) || [''])[0];
const browserOnlyDeclared = (impFn.match(/\btest\(['"]/g) || []).length;
const byDesign = (k) => /^needs a real DOM/.test(k.why);
const badSkips = out.skips.filter(k => !byDesign(k));
const unexplained = notRun - browserOnlyDeclared;
console.log(`\nRESULT: ${out.pass} passed, ${out.fail} failed, ${out.skip} skipped, ${notRun} not run headless  (of ${declared} declared)`);
if (out.skips.length) {
  console.log('SKIPPED:');
  out.skips.forEach(k => console.log(`  ${byDesign(k) ? '•' : '✗'} ${k.group} :: ${k.name} — ${k.why}`));
}
if (notRun > 0) {
  console.log(`NOT RUN HEADLESS: ${Math.min(notRun, browserOnlyDeclared)} in "importer (athlete.html)" (browser-only by design: open tests.html in a browser for all ${declared})` +
    (unexplained > 0 ? `; ✗ ${unexplained} more that should have run here did not` : '') + '.');
}
if (out.fails.length) { console.log('\nFAILURES:'); out.fails.forEach(f => console.log('  ✗ ' + f)); }
if (out.fail > 0) process.exit(1);
if (badSkips.length || unexplained > 0 || sandbox.__LOAD_ERR) {
  const what = [badSkips.length && badSkips.length + ' skipped for a reason that is not browser-only', unexplained > 0 && unexplained + ' declared but never ran', sandbox.__LOAD_ERR && 'the test script stopped part way'].filter(Boolean).join('; ');
  console.log(`\nNOT ALL RAN: ${what}.` + (ALLOW_SKIP ? ' Allowed by POWA_ALLOW_SKIP=1.' : ' Exit 5 (POWA_ALLOW_SKIP=1 allows it).'));
  process.exit(ALLOW_SKIP ? 0 : 5);
}
process.exit(0);
