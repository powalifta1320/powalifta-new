// Today's session table and the narrow labels beside it, on the demos in the app's layout, at 393 and 360 wide, kg and lbs:
//   - the table never runs past its column in any row state (as written, another RPE, other reps and load, partly logged,
//     skipped, a %, a range, a long name), and "written" shows only when the felt effort differs from the plan;
//   - Build from a goal: each lift's label fits its column; Pick who stays / Add an assistant: names as typed.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   BASE=http://127.0.0.1:5041 CHROME_PATH=… node test/today-table.browser.mjs     (SHOTS=<folder> TAG=after: pictures too)
import { needChromium } from './need.mjs';
const chromium = await needChromium('today-table');
const BASE = (process.env.BASE || 'http://127.0.0.1:5041').replace(/\/$/, ''), SHOTS = process.env.SHOTS, TAG = process.env.TAG || 'after';
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  (' + extra + ')' : '')); };

async function open(url, w, o = {}) {
  const theme = o.theme || 'dark';
  const ctx = await b.newContext({ viewport: { width: w, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: theme });
  await ctx.route(u => u.origin !== new URL(BASE).origin, r => r.abort());
  await ctx.addInitScript(([unit]) => {
    const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
    if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    localStorage.setItem('powa-unit', unit); localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
  }, [o.unit || 'kg']);
  const p = await ctx.newPage();
  p.on('pageerror', e => ok('no page error on ' + url, false, e.message.slice(0, 200)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load' });
  await p.waitForFunction(() => typeof Store !== 'undefined' && (Store.get().athletes || Store.get().programs));
  await p.waitForTimeout(2200);
  p.shot = async (n) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: SHOTS + '/' + n + '-' + w + '-' + theme + '-' + TAG + '.png' }); } };
  return p;
}
// What sticks out: the table past its host, a cell's words past the screen or into the next cell.
const measure = () => {
  const t = document.querySelector('.at-sess'), host = t.parentElement.getBoundingClientRect(), r = t.getBoundingClientRect(), out = [];
  if (r.right > host.right + 0.5) out.push('table ' + Math.round(r.right - host.right) + 'px past its column');
  t.querySelectorAll('tbody tr').forEach((tr, i) => [...tr.children].forEach((c, j) => {
    const box = c.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(c);
    [...g.getClientRects()].forEach(q => { if (q.width && (q.right > box.right + 1 || q.left < box.left - 9)) out.push('row ' + i + ' cell ' + j + ' ' + c.textContent.slice(0, 40)); });
  }));
  if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
  return [...new Set(out)].join('; ');
};
const states = () => {
  const cur = getCurrentDay(), day = cur.day, ex = day.exercises, base = ex[0].sets[0], today = todayISO();
  const S = (o) => Object.assign({}, base, { id: 's' + Math.random(), completed: false, skipped: false, actualRpe: null, rpeHi: null, pct: null, pctHi: null, weight: 182.5, reps: 3, rpe: 8.5 }, o);
  const done = (o) => S(Object.assign({ completed: true, completedAt: today, actualRpe: 8.5 }, o));
  const E = (lift, variant, name, sets) => Object.assign({}, ex[0], { id: 'e' + Math.random(), lift, variant, exerciseName: name, sets });
  day.exercises = [
    E('squat', 'Competition', '', [done({}), done({ actualRpe: 9.5 }), S({ weight: 152.5, reps: 5, rpe: 8 })]),
    E('bench', 'Close Grip', '', [done({ reps: 2, plannedReps: 4, weight: 107.5, plannedWeight: 112.5, actualRpe: 10, rpe: 7, rpeHi: 8 }), S({ skipped: true })]),
    E('deadlift', 'Competition', '', [S({ pct: 80, pctHi: 85, rpe: 7, rpeHi: 8, weight: 227.5 }), done({ pct: 80, pctHi: 85, rpe: 7, rpeHi: 8, weight: 227.5, actualRpe: 9 }), S({ pct: 75, rpe: null })]),
    E('deadlift', 'RDL', '', [S({ rpe: 7, rpeHi: 8, rir: true, weight: 318.75 }), done({ rir: true, rpe: 8, actualRpe: 9 })]),
    E('pull', '', 'Chest-supported single-arm dumbbell row with a pause', [done({ weight: 32.5, reps: 12, actualRpe: 9.5 }), S({ weight: 0, reps: 12 })])];
  renderToday();
};
for (const w of [393, 360]) {
  for (const unit of ['kg', 'lbs']) {
    const p = await open('athlete.html?demo=1', w, { unit });
    ok(`Today as written fits at ${w} (${unit})`, !(await p.evaluate(measure)), await p.evaluate(measure));
    await p.evaluate(states); await p.waitForTimeout(200);
    const m = await p.evaluate(measure);
    ok(`every row state fits at ${w} (${unit})`, !m, m);
    await p.evaluate(() => document.querySelector('.at-sess').scrollIntoView({ block: 'start' })); await p.evaluate(() => window.scrollBy(0, -70));
    if (unit === 'kg' || w === 360) await p.shot('5-today-states-' + unit);
    await p.context().close();
  }
  const g = await open('athlete.html?demo=1&solo=1', w);
  await g.evaluate(() => openGoalModal(user.id)); await g.waitForTimeout(500);
  const bad = await g.evaluate(() => [...document.querySelectorAll('.goal-lift')].filter(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right > e.nextElementSibling.getBoundingClientRect().left - 2 || parseFloat(getComputedStyle(e).fontSize) < 12; }).map(e => e.textContent).join());
  ok(`Build from a goal: every lift's label fits at ${w}`, !bad, bad);
  if (w === 393) await g.shot('6-goal');
  await g.context().close();
}
// The real taps: Log live, 9.5 on the slider, Log set, back to the table.
for (const theme of ['dark', 'light']) {
  const p = await open('athlete.html?demo=1', 393, { theme });
  await p.locator('.at-live').first().click(); await p.waitForTimeout(700);
  await p.locator('.tx-felt').first().click(); await p.waitForTimeout(700);
  const stop = await p.locator('.set-sheet .rpe-stop[data-v="9.5"]').boundingBox(), track = await p.locator('.set-sheet .rpe-track').boundingBox();
  await p.mouse.click(stop.x + stop.width / 2, track.y + track.height / 2); await p.waitForTimeout(400);
  if (!(await p.evaluate(() => getCurrentDay().day.exercises[0].sets[0].completed))) { await p.locator('.set-sheet .btn-primary').click(); await p.waitForTimeout(900); }
  await p.locator('.at-back').first().click(); await p.waitForTimeout(500);
  const said = await p.evaluate(() => (document.querySelector('.at-sess .at-eff') || {}).innerText || '');
  ok('logged live at 9.5: the row says both, ' + theme, /9\.5/.test(said) && /8\.5\s*written/.test(said), said.replace(/\s+/g, ' '));
  await p.evaluate(() => document.querySelector('.at-sess').scrollIntoView({ block: 'center' }));
  await p.shot('5-today');
  ok('one set at another RPE fits, ' + theme, !(await p.evaluate(measure)), await p.evaluate(measure));
  if (theme === 'light') { await p.evaluate(states); await p.evaluate(() => { document.querySelector('.at-sess').scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); }); await p.shot('5-today-states-kg');
    const g = await open('athlete.html?demo=1&solo=1', 393, { theme }); await g.evaluate(() => openGoalModal(user.id)); await g.waitForTimeout(500); await g.shot('6-goal'); await g.context().close(); }
  await p.context().close();
  const c = await open('coach.html?demo=1', 393, { theme });
  for (const [btn, sel, n] of [['Pick who stays', '.rt-pick span', '7-pick'], ['Add an assistant', '.cst-pick-n', '7-assistant']]) {
    await c.evaluate((b2) => { if (b2 === 'Pick who stays') PowaRetention.openPick(); else PowaStaff.openAdd(); }, btn).catch(e => ok(btn + ' opens', false, e.message.slice(0, 120)));
    await c.waitForTimeout(700);
    await c.evaluate(() => { const x = [...document.querySelectorAll('.cst-seg button')].pop(); if (x) x.click(); });
    const caps = await c.evaluate((s) => { const e = [...document.querySelectorAll(s)]; return e.length ? e.filter(x => getComputedStyle(x).textTransform !== 'none').length : -1; }, sel);
    ok(btn + ': names as typed, ' + theme, caps === 0, caps + ' in capitals');
    await c.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }); }, sel);
    await c.shot(n);
    await c.keyboard.press('Escape'); await c.waitForTimeout(500);
  }
  await c.context().close();
}
await b.close();
console.log(`today-table: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
