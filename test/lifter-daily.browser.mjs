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
  // cdnjs refused too: the page's load event waited on the real network, and the suite timed out when it was slow.
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|cdnjs\.cloudflare\.com|fonts\.gstatic\.com/, (r) => r.abort('blockedbyclient'));
  // Archivo from the repo's own file, so what is measured (L23) has the app's real type, whatever the network does.
  await ctx.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ contentType: 'text/css', body: "@font-face{font-family:Archivo;font-weight:100 900;font-stretch:62% 125%;src:url(" + BASE + "/fonts/archivo-tw.woff2) format('woff2')}" }));
  await ctx.addInitScript(([theme, unit]) => {
    const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
    if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme); localStorage.setItem('powa-unit', unit);
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [o.theme || 'dark', o.unit || 'kg']);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: o.h === 667 ? 20 : 59, topMax: o.h === 667 ? 20 : 59, bottom: o.h === 667 ? 0 : 34, bottomMax: o.h === 667 ? 0 : 34, left: 0, leftMax: 0, right: 0, rightMax: 0 } }).catch(() => {});
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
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

// ---------- 2. the session's ending (coached and solo) ----------
// Since f1b906f (18 Dec) Today opens on the session's table; the set-by-set screen is one tap away, "Log live, set by set".
const goLive = async (p) => { await tap(p, '[data-pane=today] .at-live', /^Log live, set by set$/); };
const logAll = async (p, rate) => {
  for (let g = 0; g < 40; g++) {
    const b = await visBtn(p, '[data-pane=today] .tdh-log', 'Log set'); if (!b) break;
    await b.tap(); await p.waitForTimeout(450);
    if (rate) { const a = await visBtn(p, '.tx-ask'); if (a) { await a.getByText(String(rate), { exact: true }).first().tap().catch(() => {}); await p.waitForTimeout(350); } }
    for (let k = 0; k < 2; k++) { const m = await visBtn(p, '.pr-moment, .pr-toast'); if (m) { await p.mouse.click(10, 10); await p.waitForTimeout(400); } }
  }
};
for (const [nm, url] of [['coached', 'athlete.html?demo=1'], ['solo', 'athlete.html?demo=1&solo=1']]) {
  const p = await page(url);
  ok(nm + ' Today opens on the table, one crimson: Log the session', await p.evaluate(() => { const r = [...document.querySelectorAll('[data-pane=today] .btn-primary')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.innerText.trim()); return r.length === 1 && r[0] === 'Log the session' && !!document.querySelector('[data-pane=today] .at-kg'); }));
  await goLive(p);
  await logAll(p, 8);
  await p.waitForTimeout(2600);   // the old note sheet came 0.26 to 1.3 s after the last set
  ok(nm + ' L02: no note sheet on top of the summary', !(await p.evaluate(() => document.getElementById('noteModal').classList.contains('open'))));
  await p.evaluate(() => document.scrollingElement.scrollTo(0, 0));
  const txt = (await p.locator('[data-pane=today] .tx-hero.is-done').innerText()).replace(/\n+/g, ' | ');
  ok(nm + ' L02: the week count is on the summary', (nm === 'solo' ? /Week \d of \d+ · session \d of \d/ : /Week 3 of 4 · session \d of \d/).test(txt), txt.slice(0, 160));
  ok(nm + ' L02: what is next', /Next \| Bench( Day)?/.test(txt), txt.slice(0, 400));
  ok(nm + ' L02: the note is asked inside the summary', await p.locator('[data-pane=today] .tx-hero.is-done textarea').count() === 1);
  const prim = await p.evaluate(() => [...document.querySelectorAll('[data-pane=today] .btn-primary')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.innerText.trim()));
  ok(nm + ' L02: one crimson action, the next step', prim.length === 1 && prim[0] === (nm === 'coached' ? 'Send to coach' : 'Done'), prim.join('|'));
  ok(nm + ' L02: the main lift and its top set', /Squat \| 1\d\d(\.\d)? × \d/.test(txt), txt.slice(0, 300));
  await shot(p, 'L02-' + nm + '-end');
  if (nm === 'solo') {
    await p.locator('[data-pane=today] .tx-hero.is-done textarea').fill('Felt quick off the floor');
    await tap(p, '[data-pane=today] .btn-primary', 'Done', 900);
    ok('solo L02: Done keeps the note with the session', await p.evaluate(() => (Store.get().sessionNotes || []).some(n => n.athleteId === user.id && n.note === 'Felt quick off the floor')));
    ok('solo L02: after Done the summary shows the note, no crimson left', (await p.locator('[data-pane=today] .tx-done-said').count()) === 1 && (await p.locator('[data-pane=today] .tx-hero.is-done .btn-primary').count()) === 0);
    await shot(p, 'L02-solo-after-done');
  }
  ok(nm + ' no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3. a coached lifter with no program can log ----------
{
  const p = await page('athlete.html?demo=1');
  await p.evaluate(EMPTY);
  await p.waitForTimeout(500);
  const t = await p.locator('[data-pane=today]').innerText();
  ok('L03: Train says the coach is on it and offers Log a session', /Your coach is on it/.test(t) && (await visBtn(p, '[data-pane=today] .btn-primary', 'Log a session')) != null, t.slice(0, 200));
  await shot(p, 'L03-coached-empty');
  await tap(p, '[data-pane=today] .btn-primary', 'Log a session');
  await tap(p, '[data-pane=today] button', /Add exercise/);
  await tap(p, '.ui-sheet-veil .ui-row', /^S\s*Comp(etition)? Squat$|^S\s*Squat$/);
  const w0 = p.locator('[data-pane=today] input[id^=wt_]').first();
  await w0.tap(); await p.keyboard.type('90'); await p.evaluate(() => document.activeElement.blur());
  await tap(p, '[data-pane=today] .tdh-log', /Log set/);
  ok('L03: the set is logged', (await myLogs(p)).includes('90x5'), (await myLogs(p)).join());
  // The coach's program arrives: it is Train's, and the logged set stays in the logs.
  await p.evaluate(() => { Store.update(s => { s.programs.push({ id: 'coach-prog', athleteId: user.id, coachId: user.coachId, name: 'Block 1', weeks: [{ id: 'w1', number: 1, days: [{ id: 'd1', name: 'Squat Day', exercises: [{ id: 'x1', lift: 'squat', variant: 'Competition', sets: [{ id: 's1', weight: 100, reps: 5, rpe: 7, completed: false }] }] }] }] }); }); populateDaySelect(); renderToday(); });
  ok('L03: the coach\'s program becomes Train\'s; the logged set stays', await p.evaluate(() => getProgram().id === 'coach-prog' && Store.get().workoutLogs.some(l => l.athleteId === user.id && l.weight === 90)));
  await shot(p, 'L03-coached-logged');
  ok('L03 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 4. next week follows what was logged (solo, a program with loads) ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  // This week: every day but the first already done at its target; the first (the shelf's Squat) is today's.
  await p.evaluate(() => { Store.update(s => { const pr = s.programs.find(x => x.athleteId === user.id); const w = pr.weeks.find(x => String(x.id) === String(getCurrentDay().week.id)); w.days.filter((d, di) => di > 0).forEach(d => d.exercises.forEach(e => e.sets.forEach(st => { st.completed = true; st.actualRpe = st.rpe || 7; st.completedAt = _addDaysISO(todayISO(), -1); }))); }); renderToday(); });
  const w4before = await p.evaluate(() => { const w = getProgram().weeks.find(x => x.number === getCurrentDay().week.number + 1); return w.days.flatMap(d => d.exercises.filter(e => e.lift === 'squat' && (e.variant || 'Competition') === 'Competition').flatMap(e => e.sets.map(s => s.weight))); });
  await goLive(p);
  // Every squat set at its target or under: rate each a point under.
  await logAll(p, 6);
  // The set that ended the session had no question left to ask it on the card: the summary's quiet "Rate it".
  ok('L02: the summary asks about the sets left unrated', (await p.locator('[data-pane=today] .tx-done-rate').count()) === 1);
  await p.evaluate(() => { const cur = getCurrentDay(); LifterDaily.unratedSets(cur.day.exercises).forEach(u => rateLoggedSet({ exId: u.exId, si: u.si, weekId: cur.week.id, dayId: cur.day.id, logId: cur.day.exercises.find(e => e.id === u.exId).sets[u.si].lastLogId }, 6)); });
  await p.waitForTimeout(400);
  for (let k = 0; k < 3; k++) { if (await visBtn(p, '.pr-moment, .pr-toast')) { await p.mouse.click(8, 300); await p.waitForTimeout(500); } }
  ok('L02: rating from the summary clears its ask', (await p.locator('[data-pane=today] .tx-done-rate').count()) === 0, await p.evaluate(() => JSON.stringify(LifterDaily.unratedSets(getCurrentDay().day.exercises))));
  await p.evaluate(() => document.scrollingElement.scrollTo(0, 0));
  const offer = await p.locator('[data-pane=today] .tx-done-nw').count();
  ok('next week: the offer is on the summary', offer === 1, String(offer));
  if (offer) {
    const t = (await p.locator('[data-pane=today] .tx-done-nw').innerText()).replace(/\n+/g, ' | ');
    ok('next week: squat moves up a step', /^Next week, from this one \| Squat \| [\d.]+ kg → [\d.]+ kg/.test(t), t);
    await shot(p, 'next-week-offer');
    await tap(p, '[data-pane=today] .tx-done-nw-go', 'Review next week', 900);
    await shot(p, 'next-week-sheet');
    await tap(p, '.ui-sheet-veil .btn-primary', 'Apply to next week', 900);
    const w4after = await p.evaluate(() => { const w = getProgram().weeks.find(x => x.number === getCurrentDay().week.number + 1); return w.days.flatMap(d => d.exercises.filter(e => e.lift === 'squat' && (e.variant || 'Competition') === 'Competition').flatMap(e => e.sets.map(s => s.weight))); });
    ok('next week: applied, every loaded squat set +2.5', w4after.every((v, i) => !(w4before[i] > 0) || Math.abs(v - w4before[i] - 2.5) < 0.01) && w4after.some((v, i) => v !== w4before[i]), w4before.join() + ' -> ' + w4after.join());
    ok('next week: asked once (gone from the summary)', (await p.locator('[data-pane=today] .tx-done-nw').count()) === 0);
    await tap(p, '.toast .ta-btn', 'Undo', 700);
    const w4undo = await p.evaluate(() => { const w = getProgram().weeks.find(x => x.number === getCurrentDay().week.number + 1); return w.days.flatMap(d => d.exercises.filter(e => e.lift === 'squat' && (e.variant || 'Competition') === 'Competition').flatMap(e => e.sets.map(s => s.weight))); });
    ok('next week: Undo puts the loads back', w4undo.join() === w4before.join(), w4undo.join());
  }
  ok('next week: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 5. week x of y ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  const eb = await p.locator('#todayEyebrow').innerText();
  ok('Goal-gradient: Train\'s header says the week of its program', /Week \d of \d+/.test(eb), eb);
  await goLive(p);
  const lab = await p.locator('[data-pane=today] .tx-sets-done').first().innerText();
  ok('Goal-gradient: the session counts its sets', /^0 of \d+ sets$/.test(lab), lab);
  await p.evaluate(EMPTY);
  await tap(p, '[data-pane=today] button', /Log a session/);
  const eb2 = await p.locator('#todayEyebrow').innerText();
  ok('a training log has no week count', !/Week/.test(eb2), eb2);
  await p.context().close();
}

// ---------- 6. the NOW card's numbers, warm-up and last time; a logged set edited where it was logged ----------
{
  const p = await page('athlete.html?demo=1');
  await goLive(p);
  await tap(p, '[data-pane=today] .tx-hero .tdh-presc', '', 900);
  const st = (await p.locator('.ui-sheet-veil').last().innerText()).replace(/\n+/g, ' | ');
  ok('L04: the NOW card\'s numbers open the set sheet', /Set 1 · /.test(st), st.slice(0, 120));
  ok('L06: the first working set shows its warm-up ramp', /Warm-up/.test(st) && await p.locator('.ui-sheet-veil .warmup-row').count() >= 3, st.slice(0, 300));
  ok('L06: and last time\'s sets', /Last time/.test(st), st.slice(0, 600));
  await shot(p, 'L04-L06-set-sheet');
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelectorAll('.ui-sheet-veil').forEach(v => v.remove()));
  await tap(p, '[data-pane=today] .tdh-log', /Log set/);
  const firstTick = p.locator('[data-pane=today] .tx-check.on').first();
  await firstTick.scrollIntoViewIfNeeded(); await firstTick.tap(); await p.waitForTimeout(700);
  ok('L05: a logged set offers Edit this set', await p.locator('.ui-sheet-veil', { hasText: 'Edit this set' }).count() === 1);
  await tap(p, '.ui-sheet-veil button', 'Edit this set', 1100);
  const reps = p.locator('.ui-sheet-veil input[id^=ss_reps]').last();
  await reps.tap(); await p.keyboard.type('4'); await p.waitForTimeout(200);
  await tap(p, '.ui-sheet-veil button', 'Save changes', 800);
  const lg = await p.evaluate(() => { const c = getCurrentDay(); const st = c.day.exercises[0].sets[0]; const l = Store.get().workoutLogs.find(x => x.id === st.lastLogId); return [st.reps, l && l.reps].join(); });
  ok('L05: the edit lands on the set and its log', lg === '4,4', lg);
  ok('L04-L06 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 7. every exercise: replace, skip, remove (solo); a solo pain note; History as sessions ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  await goLive(p);
  const acc = await p.evaluate(() => { const c = getCurrentDay(); const e = c.day.exercises.find(x => !MAIN_LIFTS.includes(x.lift) && x.lift !== 'cardio'); return e ? e.id : null; });
  ok('L07: the solo day has an accessory to test with', !!acc);
  if (acc) {
    const more = p.locator('#tx_' + acc + ' .tx-more');
    await more.scrollIntoViewIfNeeded(); await more.tap(); await p.waitForTimeout(600);
    const menu = (await p.locator('.ui-sheet-veil').last().innerText()).replace(/\n+/g, ' | ');
    ok('L07: an accessory offers replace, skip and remove', /Replace exercise/.test(menu) && /Skip this exercise/.test(menu) && /Remove from this session/.test(menu), menu);
    await shot(p, 'L07-accessory-menu');
    await tap(p, '.ui-sheet-veil button', 'Skip this exercise', 700);
    ok('L07: skip marks what is left of it skipped', await p.evaluate((id) => getCurrentDay().day.exercises.find(x => x.id === id).sets.every(s => s.skipped || s.completed), acc));
    await p.evaluate((id) => removeExerciseToday(id), acc);
    await p.waitForTimeout(300);
    ok('L07: remove takes it off the day', await p.evaluate((id) => !getCurrentDay().day.exercises.some(x => x.id === id), acc));
    await tap(p, '.toast .ta-btn', 'Undo', 600);
    ok('L07: Undo puts it back', await p.evaluate((id) => getCurrentDay().day.exercises.some(x => x.id === id), acc));
  }
  // a solo pain note: kept, then shown at the next session's start
  await p.evaluate(() => submitPainReport(buildPainReport({ athleteId: user.id, coachId: null, day: _addDaysISO(todayISO(), -2), bodyPart: 'knee', side: 'left', severity: 4, phase: 'top', lift: 'squat' })));
  await p.waitForTimeout(300);
  await p.evaluate(() => renderToday());
  const row = await p.locator('[data-pane=today] .tn-pain').count();
  ok('pain (solo): last time\'s note leads the next session', row === 1 && /Last time: L knee 4\/10/.test(await p.locator('[data-pane=today] .tn-pain').innerText()));
  await shot(p, 'pain-solo-train');
  // History: sessions, a filter, a day opens, no "RPE 0"
  await p.evaluate(() => { Store.update(s => s.workoutLogs.push({ id: 'unr1', athleteId: user.id, lift: 'squat', variant: 'Competition', exerciseName: '', weight: 150, reps: 3, rpe: 0, e1rm: 0, e1rmComp: 0, date: _addDaysISO(todayISO(), -1) })); document.getElementById('tab-progress').click(); });
  await p.waitForTimeout(800);
  const hb = await visBtn(p, '[data-pane=progress] button, [data-pane=progress] [role=tab]', /^History$/);
  if (hb) { await hb.tap(); await p.waitForTimeout(800); }
  const pt = await p.locator('[data-pane=progress]').innerText();
  ok('L08: History lists sessions with a lift filter', /Sessions/.test(pt) && await p.locator('[data-pane=progress] .hist-seg button').count() === 5, pt.slice(0, 200));
  ok('L09: no "RPE 0" anywhere in History', !/RPE 0\b/.test(pt));
  await shot(p, 'L08-history');
  const firstRow = p.locator('[data-pane=progress] .ui-list .ui-row', { hasText: ' sets' }).first();
  await firstRow.scrollIntoViewIfNeeded(); await firstRow.tap(); await p.waitForTimeout(800);
  const day = (await p.locator('.ui-sheet-veil').last().innerText()).replace(/\n+/g, ' | ');
  ok('L08: a session opens with its sets; an unrated one says No RPE', /No RPE/.test(day), day.slice(0, 300));
  await shot(p, 'L08-session-sheet');
  ok('7 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 8. Train's order: the session or the rest card first, words that follow the date; the toast on a small phone ----------
{
  const p = await page('athlete.html?demo=1');
  const lead = await p.evaluate(() => [...document.querySelectorAll('[data-pane=today] > *')].filter(e => e.getBoundingClientRect().height > 0).map(e => e.id || e.className));
  ok('L16: the session\'s table is right under the title (no banner above it)', /today-head/.test(lead[0] || '') && lead[1] === 'atToday', lead.join(' / '));
  await goLive(p);
  // (the set-by-set screen starts with its way back to the table, .at-back: not a card)
  const firstKids = () => p.evaluate(() => [...document.getElementById('todayArea').children].filter(e => e.getBoundingClientRect().height > 0 && !e.classList.contains('at-back')).slice(0, 2).map(e => e.className));
  const k1 = await firstKids();
  ok('L16: the session card leads Train (the year banner is lower)', /tx-hero/.test(k1[0] || '') || /meet/.test(k1[0] || ''), k1.join(' / '));
  ok('L16: one check-in on Train', (await p.locator('[data-pane=today] .tn-checkin:not(.ik-row)').count()) <= 1);
  await p.evaluate(() => toggleRestDay());
  await p.waitForTimeout(600);
  const k2 = await firstKids();
  ok('L12: on a rest day the rest card comes first', /rest-day-card/.test(k2[0] || ''), k2.join(' / '));
  ok('L12: it says what is next', /Next/.test(await p.locator('[data-pane=today] .rest-day-card').innerText()));
  ok('L12: the rest-day toast carries its Undo', /Undo/.test(await p.locator('.toast').innerText().catch(() => '')));
  await shot(p, 'L12-rest');
  await p.evaluate(() => toggleRestDay());
  await p.waitForTimeout(400);
  await p.evaluate(() => { const i = document.getElementById('sessionDate'); i.value = _addDaysISO(todayISO(), -1); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(800);
  const t = await p.locator('[data-pane=today]').innerText();
  ok('L13: logging yesterday never says "today"', !/Train it today|Resting today/.test(t), t.slice(0, 300));
  ok('L13: a visible Back to today', (await visBtn(p, '[data-pane=today] .ts-back', 'Back to today')) != null || !/Nothing logged|Ready to train/.test(t));
  await shot(p, 'L13-yesterday');
  await p.context().close();
}
{
  const p = await page('athlete.html?demo=1', { w: 375, h: 667 });
  await goLive(p);
  await tap(p, '[data-pane=today] .tdh-log', /Log set/, 500);
  const ov = await p.evaluate(() => { const t = document.querySelector('.toast'), b = document.querySelector('[data-pane=today] .tdh-log'); if (!t || !b) return 'none'; const a = t.getBoundingClientRect(), c = b.getBoundingClientRect(); return a.bottom <= c.top || a.top >= c.bottom ? 'clear' : 'over ' + Math.round(a.top) + '-' + Math.round(a.bottom) + ' on ' + Math.round(c.top) + '-' + Math.round(c.bottom); });
  ok('L17: at 375x667 the Logged toast is clear of Log set', ov === 'clear' || ov === 'none', ov);
  await shot(p, 'L17-375-toast');
  await p.context().close();
}

// ---------- 9. goals on Progress with one measure; the week looked back (solo); Ask AI in the lifter's unit ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  await p.evaluate(() => { Store.update(s => { s.goals = (s.goals || []).filter(g => g.athleteId !== user.id); s.goals.push({ id: user.id, athleteId: user.id, squat: 260, bench: null, deadlift: null, total: null, bodyweight: null, bwDirection: 'maintain' }); }); document.getElementById('tab-progress').click(); });
  await p.waitForTimeout(900);
  const pt = await p.locator('[data-pane=progress]').innerText();
  ok('L10: goals on Progress\'s first view, with kg to go', /Goals/.test(pt) && /\d+ kg to go/.test(pt), (pt.match(/Goals[\s\S]{0,120}/) || [''])[0].replace(/\n/g, ' | '));
  ok('L10: one measure per goal (est. now), no "best single" beside it', !/in reach: best single/.test(pt));
  ok('item 8: last week looked back (solo)', /Last week/.test(pt), (pt.match(/Last week[\s\S]{0,120}/) || ['none'])[0].replace(/\n/g, ' | '));
  const g = p.locator('[data-pane=progress] .lg-goals .ui-row').first();
  await g.scrollIntoViewIfNeeded(); await shot(p, 'L10-goals');
  await g.tap(); await p.waitForTimeout(800);
  ok('L10: the goals editor is a sheet (not the old modal)', await p.locator('.ui-sheet-veil', { hasText: 'Your goals' }).count() === 1 && !(await p.evaluate(() => document.getElementById('goalsModal').classList.contains('open'))));
  await shot(p, 'L10-goals-sheet');
  ok('9 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
{
  const p = await page('athlete.html?demo=1&solo=1', { unit: 'lbs' });
  await p.evaluate(() => window.PowaAI && PowaAI.open('ask'));
  await p.waitForTimeout(700);
  const inp = p.locator('.ai-panel .ai-input');
  if (await inp.count()) {
    await inp.fill('What is my total?'); await p.locator('.ai-panel .ai-send').click(); await p.waitForTimeout(2500);
    const ans = (await p.locator('.ai-panel').innerText()).replace(/\n+/g, ' | ');
    ok('item 8: Ask AI answers a pounds lifter in lbs (D29)', / lbs\b/.test(ans) && !/\d kg\b/.test(ans.split('What is my total?')[1] || ''), (ans.split('What is my total?')[1] || ans).slice(0, 200));
  } else ok('item 8: Ask AI panel found', false);
  await p.context().close();
}

// ---------- 10. a block ends (solo): the block looked back; a typo of 55 reps asks first; a moment has Done ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  await p.evaluate(() => { Store.update(s => { const pr = s.programs.find(x => x.athleteId === user.id); let n = 0; pr.weeks.forEach(w => w.days.forEach(d => d.exercises.forEach(e => e.sets.forEach(st => { if (!st.completed) { st.completed = true; st.actualRpe = st.rpe || 7; st.completedAt = _addDaysISO(todayISO(), -2); } })))); pr.weeks.forEach(w => w.days.forEach(d => { if (d.scheduledDate === todayISO()) delete d.scheduledDate; d.exercises.forEach(e => e.sets.forEach(st => { if (String(st.completedAt || '').slice(0, 10) === todayISO()) st.completedAt = _addDaysISO(todayISO(), -2); })); })); }); populateDaySelect(); renderToday(); });
  await p.waitForTimeout(700);
  const t = (await p.locator('[data-pane=today]').innerText()).replace(/\n+/g, ' | ');
  ok('item 8: the block\'s end shows its review (sessions, each lift\'s estimate)', /Block complete/.test(t) && /Sessions/.test(t) && /Squat est\./.test(t), t.slice(0, 400));
  await shot(p, 'block-review');
  const cmp = await visBtn(p, '[data-pane=today] .block-review .ts-link', 'Compare');
  if (cmp) { await cmp.tap(); await p.waitForTimeout(900); ok('item 8: Compare opens the blocks', await p.locator('.bd-sheet, .bd-root').count() > 0); await shot(p, 'block-compare'); }
  ok('10 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
{
  const p = await page('athlete.html?demo=1&solo=1');
  await p.evaluate(EMPTY);
  await tap(p, '[data-pane=today] button', /Log a session/);
  await tap(p, '[data-pane=today] button', /Add exercise/);
  await tap(p, '.ui-sheet-veil .ui-row', /^S\s*Comp(etition)? Squat$|^S\s*Squat$/);
  const w0 = p.locator('[data-pane=today] input[id^=wt_]').first(); await w0.tap(); await p.waitForTimeout(150); await p.keyboard.type('100');
  const r0 = p.locator('[data-pane=today] input[id^=rp_]').first(); await r0.tap(); await p.waitForTimeout(150); await p.keyboard.type('55');
  await p.evaluate(() => document.activeElement.blur());
  await tap(p, '[data-pane=today] .tdh-log', /Log set/, 800);
  ok('L14: 55 reps asks before it is saved', await p.locator('.ui-sheet-veil', { hasText: '55 reps at' }).count() === 1 && (await myLogs(p)).length === 0, (await myLogs(p)).join());
  await shot(p, 'L14-reps-question');
  await tap(p, '.ui-sheet-veil button', 'Yes, log 55 reps', 1200);
  ok('L14: confirmed, it logs', (await myLogs(p)).includes('100x55'));
  const m = await visBtn(p, '.pr-toast.plate-moment, .pr-toast.bw-moment');
  if (m) { ok('L14: the moment has a Done', await p.locator('.pr-toast .pr-done').count() === 1); await shot(p, 'L14-moment-done'); }
  await p.context().close();
}

// ---------- 11. measured steps: the title's chevron rides with the last word; Finish session in the title sheet ----------
{
  const p = await page('athlete.html?demo=1');
  await goLive(p);
  for (const t of ['Squat Day', 'Ready to train?']) {
    const m = await p.evaluate((t) => { renderTodayHeader(null, todayISO(), t); const h = document.getElementById('todayTitle'); const r = document.createRange(); r.selectNodeContents(h); const rs = [...r.getClientRects()]; const last = rs[rs.length - 1]; const c = document.querySelector('.th-chev-in').getBoundingClientRect(); return { gap: Math.round(c.left - last.right), dy: Math.abs((c.top + c.height / 2) - (last.top + last.height / 2)) }; }, t);
    ok('L23: "' + t + '": the chevron 8 px after the last word, centred on its line', m.gap >= 6 && m.gap <= 10 && m.dy <= 1, JSON.stringify(m));
  }
  await p.evaluate(() => renderToday());
  ok('L23: one chevron on the title', await p.evaluate(() => [...document.querySelectorAll('.today-head .th-chev')].filter(e => e.getBoundingClientRect().width > 0).length) === 1);
  await tap(p, '[data-pane=today] .tdh-log', /Log set/, 600);
  await p.evaluate(() => openSessionPicker());
  await p.waitForTimeout(700);
  ok('L20: Finish session is in the session sheet', await p.locator('.ui-sheet-veil .ui-row', { hasText: 'Finish session' }).count() === 1);
  await p.context().close();
}

// ---------- 12. WALK2-F3: a load typed in the next set's row shows on the NOW card, and that is what Log set logs ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  await goLive(p);
  const key = await p.evaluate(() => { const pr = document.querySelector('[data-pane=today] .tx-hero .tdh-presc'); return pr && pr.dataset.set; });
  const box = key && p.locator('#wt_' + key);
  if (!box || !(await box.count())) ok('F3: the next set has a weight box', false, key);
  else {
    await box.scrollIntoViewIfNeeded(); await box.tap(); await p.waitForTimeout(150); await box.fill('137.5'); await p.keyboard.press('Tab'); await p.waitForTimeout(400);
    const card = await p.evaluate(() => document.querySelector('[data-pane=today] .tx-hero .tdh-presc').textContent);
    ok('F3: the card says the typed load', /^137\.5kg×/.test(card), card);
    await shot(p, 'F3-card-follows-row');
    const n0 = (await myLogs(p)).length;
    await tap(p, '[data-pane=today] .tdh-log', /Log set/, 900);
    const logs = await myLogs(p);
    ok('F3: Log set logs what the card said', logs.length === n0 + 1 && /^137\.5x/.test(logs[logs.length - 1]), logs.slice(-1).join());
  }
  await p.context().close();
}

// ---------- 13. WALK2-N1: a day opened (pinned) yesterday and not trained is trained today, unless chosen ----------
{
  const p = await page('athlete.html?demo=1&solo=1');
  const r = await p.evaluate(() => {
    const prog = getProgram(), y = _addDaysISO(todayISO(), -1);
    let pick = null;
    prog.weeks.forEach(w => (w.days || []).forEach(d => { if (!pick && (d.exercises || []).length && !(d.exercises || []).some(e => (e.sets || []).some(s => s.completed))) pick = { w, d }; }));
    if (!pick) return { err: 'no untrained day' };
    pick.d.scheduledDate = y;   // opened yesterday from Today's session, not trained
    const sel = document.getElementById('daySelect');
    populateDaySelect();
    sel.value = _dayKey(pick.w, pick.d); sel.dispatchEvent(new Event('change'));
    const auto = getSessionDate();
    // The lifter chooses yesterday in this session (back-dating it): that stays.
    document.getElementById('sessionDate').value = y; pinDayToDate();
    sel.value = _dayKey(pick.w, pick.d); sel.dispatchEvent(new Event('change'));
    return { today: todayISO(), y, auto, chosen: getSessionDate() };
  });
  ok('N1: yesterday\'s untrained pin opens on today', r.auto === r.today, JSON.stringify(r));
  ok('N1: a date the lifter chose this session stays', r.chosen === r.y, JSON.stringify(r));
  ok('N1: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await b.close();
process.exit(fail ? 1 : 0);
