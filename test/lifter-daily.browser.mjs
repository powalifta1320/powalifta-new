// The lifter's day in a real browser (lifter-daily.js + athlete.html Train), app layout (html.native), 393x852:
//   1. free logging carries weight and reps forward (WIDE-L01), a typed box replaces its value (5 then 5 is 5, WIDE-L15),
//      a new exercise starts from last time, never 0 kg;
//   2. the session's ending is one summary: what you did, what beat last time, the week count, what is next, the note
//      inside it, and no note sheet on top (WIDE-L02); one crimson action;
//   3. a coached lifter with no program can log a session (WIDE-L03);
//   4. next week follows what was logged: the offer, accept, Undo (solo program with loads);
//   5. "Week x of y" in Train's header for a program, none for a training log.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   node <staging>/serve.mjs --root . --port 4730 &
//   BASE=http://127.0.0.1:4730 CHROME_PATH=… node test/lifter-daily.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('lifter-daily');
const BASE = (process.env.BASE || 'http://127.0.0.1:4730').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

export async function page(url, o = {}) {
  const ctx = await b.newContext({ viewport: { width: o.w || 393, height: o.h || 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: o.theme || 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([theme]) => {
    const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
    if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme); localStorage.setItem('powa-unit', 'kg');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [o.theme || 'dark']);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34, left: 0, leftMax: 0, right: 0, rightMax: 0 } }).catch(() => {});
  await p.goto(BASE + '/' + url, { waitUntil: 'load' });
  await p.waitForFunction(() => typeof Store !== 'undefined' && document.querySelector('[data-tab]'), null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
const EMPTY = () => { Store.update(s => { const id = user.id; s.programs = s.programs.filter(p => p.athleteId !== id); ['workoutLogs', 'bodyweight', 'meets', 'sessionNotes', 'restDays', 'checkins', 'goals'].forEach(k => { if (Array.isArray(s[k])) s[k] = s[k].filter(x => x.athleteId !== id); }); }); document.getElementById('tab-today').click(); renderToday(); };
const visBtn = async (p, sel, text) => { const l = p.locator(sel, { hasText: text }); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); return null; };
const tap = async (p, sel, text, wait = 700) => { const e = await visBtn(p, sel, text); if (!e) throw new Error('not found: ' + sel + ' ' + (text || '')); await e.scrollIntoViewIfNeeded(); await e.tap(); await p.waitForTimeout(wait); };
const logBtnBox = (p) => p.evaluate(() => { document.scrollingElement.scrollTo(0, 0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); const e = document.querySelector('[data-pane=today] .tdh-log'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; });
const mySets = (p) => p.evaluate(() => Store.get().workoutLogs.filter(l => l.athleteId === user.id).map(l => l.exerciseName || l.lift).map((n, i, a) => n).length);
const myLogs = (p) => p.evaluate(() => Store.get().workoutLogs.filter(l => l.athleteId === user.id).map(l => l.weight + 'x' + l.reps));

// ---------- 1. free logging, solo, first run ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  await p.evaluate(EMPTY);
  await p.waitForTimeout(500);
  // Seed last time's squat so a new squat starts from it.
  await p.evaluate(() => { Store.update(s => { const d = _addDaysISO(todayISO(), -3); s.workoutLogs.push({ id: 'lt1', athleteId: user.id, lift: 'squat', variant: 'Competition', exerciseName: '', weight: 120, reps: 5, rpe: 8, e1rm: 145, e1rmComp: 145, date: d }, { id: 'lt2', athleteId: user.id, lift: 'squat', variant: 'Competition', exerciseName: '', weight: 125, reps: 5, rpe: 8.5, e1rm: 152, e1rmComp: 152, date: d }); }); renderToday(); });
  await tap(p, '[data-pane=today] button', /Log a session/);
  await tap(p, '[data-pane=today] button', /Add exercise/);
  await tap(p, '.ui-sheet-veil .ui-row', /^S\s*Comp(etition)? Squat$|^S\s*Squat$/);
  const vals = await p.evaluate(() => [...document.querySelectorAll('[data-pane=today] input[id^=wt_]')].map(i => i.value));
  ok('L01: a new squat starts from last time (120, 125, 125), not 0 kg', vals.join() === '120,125,125', vals.join());
  ok('L01: the first box says where its number came from', await p.locator('[data-pane=today] .tx-set-sub', { hasText: 'Last time' }).count() > 0);
  await shot(p, 'L01-after-add');
  // Type 100 in set 1 (the box selects its value on focus: the 1 replaces 120), reps 5 then 5 must stay 5.
  const w0 = p.locator('[data-pane=today] input[id^=wt_]').first();
  await w0.tap(); await p.waitForTimeout(150); await p.keyboard.type('100');
  const r0 = p.locator('[data-pane=today] input[id^=rp_]').first();
  await r0.tap(); await p.waitForTimeout(150); await p.keyboard.type('5');
  ok('L15: the reps box holding 5, typed 5, reads 5 (not 55)', (await r0.inputValue()) === '5', await r0.inputValue());
  ok('L01: the weight box typed 100 over 120 reads 100', (await w0.inputValue()) === '100', await w0.inputValue());
  const hit = await p.evaluate(() => { const r = document.querySelector('[data-pane=today] input[id^=wt_]').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  ok('L01 Fitts: the weight box is at least 44 wide', hit[0] >= 44, hit.join('x'));
  await p.evaluate(() => document.activeElement.blur());
  await p.waitForTimeout(300);
  const before = await logBtnBox(p);
  await tap(p, '[data-pane=today] .tdh-log', /Log set/);
  // set 2: the card and the box carry 100 × 5
  const vals2 = await p.evaluate(() => [...document.querySelectorAll('[data-pane=today] input[id^=wt_]')].map(i => i.value));
  ok('L01: set 2 starts from the set just logged (100)', vals2[0] === '100', vals2.join());
  const presc = await p.locator('[data-pane=today] .tdh-presc').first().innerText();
  ok('L01: the NOW card shows 100 × 5 for set 2', /100\s*kg\s*×\s*5/.test(presc.replace(/\n/g, ' ')), presc.replace(/\n/g, ' '));
  // Skip the rating ask, log set 2 straight from the shown load (no "Enter the weight" refusal).
  await tap(p, '[data-pane=today] .tdh-log', /Log set/);
  ok('L01: Log set takes the shown load', (await myLogs(p)).slice(-2).join() === '100x5,100x5', (await myLogs(p)).join());
  const after = await logBtnBox(p);
  ok('Log set does not move between sets', before && after && before[0] === after[0], JSON.stringify([before, after]));
  await shot(p, 'L01-set3');
  ok('no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await b.close();
process.exit(fail ? 1 : 0);
