// The lifter review's suspected items and regression pass (10 Dec), in a real browser on the demos:
//   1. Train's weight box: "102,5" logs 102.5; an emptied box never logs an invisible load (the carried load goes back
//      into the box first); text that is not a weight is said, not logged.
//   2. Sheets: the click of the gesture that opened a sheet is dropped (at once, and as the finger-up of a long hold);
//      a quick second tap with its own press is taken; a menu's destructive row is never first; a keyboard click works.
//   3. The program checker passes every meet plan and peaking block the app builds (new per-set limits).
//   4. Regression after the Train changes: Log set, the rest timer starts and Skip stops it, Finish session skips
//      what is left, plate math, meet mode opens and closes.
// Needs a static server on the repo root (python3 -m http.server 4850 --bind 127.0.0.1) and playwright-core:
//   BASE=http://127.0.0.1:4850 CHROME_PATH=… node test/review-lifter.browser.mjs
import { needChromium } from './need.mjs';
const chromium = await needChromium('review-lifter');
const BASE = (process.env.BASE || 'http://127.0.0.1:4850').replace(/\/$/, '');
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function open(q) {
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|127\.0\.0\.1:54321|plausible|sentry|googleapis|gstatic/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => {
    const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
    if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-unit', 'kg'); localStorage.setItem('powa-daily-quiet', '1');
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
    } catch (e) { /* none */ }
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  await page.goto(BASE + '/athlete.html?' + q, { waitUntil: 'load' });
  await page.waitForSelector('#tab-today', { state: 'attached' });
  await page.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) {   // the morning check, answered "Not now"
    const nn = page.locator('.ui-sheet-veil button', { hasText: 'Not now' });
    if (await nn.count()) { await nn.first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(500); } else break;
  }
  // The set-by-set screen (where the load box is) is one tap from Today's table since f1b906f (18 Dec).
  const live = page.locator('[data-pane=today] .at-live', { hasText: 'Log live, set by set' });
  if (await live.count()) { await live.first().tap(); await page.waitForTimeout(600); }
  return { ctx, page, errs };
}
// The first open set on Train whose load box the lifter writes.
const firstBox = (page) => page.evaluate(() => { const i = document.querySelector('#todayArea input.tx-w-input:not(.tx-r-input)'); if (!i) return null; const m = i.id.match(/^wt_(.+)_(\d+)$/); return m ? { id: i.id, ex: m[1], si: +m[2], type: i.type, dec: i.hasAttribute('data-dec'), value: i.value } : null; });
const setOf = (page, ex, si) => page.evaluate(([ex, si]) => { const p = getProgram(); for (const w of p.weeks) for (const d of w.days) for (const e of d.exercises) if (String(e.id) === String(ex)) { const s = e.sets[si]; return { w: s.weight, done: !!s.completed }; } return null; }, [ex, si]);

// ---------- 1. the weight box ----------
{
  const { ctx, page, errs } = await open('demo=1&solo=1');
  const bx = await firstBox(page);
  ok('solo Train has a load box the lifter writes', !!bx, JSON.stringify(bx));
  if (bx) {
    ok('the box is a text box with the decimal keypad (a number box empties "102,5" on a comma phone)', bx.type === 'text' && bx.dec);
    await page.fill('#' + bx.id, '102,5');
    ok('a decimal comma reads as a point while typed', await page.inputValue('#' + bx.id) === '102.5', await page.inputValue('#' + bx.id));
    await page.evaluate(([ex, si]) => toggleSet(ex, si, true, { rpe: 8 }), [bx.ex, bx.si]);
    await page.waitForTimeout(500);
    const s1 = await setOf(page, bx.ex, bx.si);
    ok('Log set logs 102.5 kg', s1 && s1.done && s1.w === 102.5, JSON.stringify(s1));
    const b2 = await firstBox(page);
    if (b2) {
      await page.fill('#' + b2.id, 'abc');
      await page.evaluate(([ex, si]) => toggleSet(ex, si, true, { rpe: 8 }), [b2.ex, b2.si]);
      await page.waitForTimeout(300);
      const t = await page.evaluate(() => (document.querySelector('.toast') || {}).textContent || '');
      ok('text that is not a weight is said, never logged', !(await setOf(page, b2.ex, b2.si)).done && /Type the weight as a number/.test(t), t);
      await page.fill('#' + b2.id, '');
      await page.evaluate(([ex, si]) => toggleSet(ex, si, true, { rpe: 8 }), [b2.ex, b2.si]);
      await page.waitForTimeout(300);
      const after = await page.evaluate((id) => ({ v: (document.getElementById(id) || {}).value, t: (document.querySelector('.toast') || {}).textContent || '' }), b2.id);
      ok('an emptied box: the first Log set puts the carried load in the box and logs nothing', !(await setOf(page, b2.ex, b2.si)).done && Number(after.v) > 0 && /is in the box/.test(after.t), JSON.stringify(after));
      await page.evaluate(([ex, si]) => toggleSet(ex, si, true, { rpe: 8 }), [b2.ex, b2.si]);
      await page.waitForTimeout(400);
      const s2 = await setOf(page, b2.ex, b2.si);
      ok('the next Log set logs the load the box shows', s2 && s2.done && Math.abs(s2.w - Number(after.v)) < 0.01, JSON.stringify(s2) + ' box ' + after.v);
    }
  }
  ok('no page errors (weight box)', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 2. the sheet guard, with synthetic pointer sequences ----------
{
  const { ctx, page, errs } = await open('demo=1&solo=1');
  const r = await page.evaluate(async () => {
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const hit = {};
    const openMenu = () => { document.querySelectorAll('.ui-sheet-veil').forEach((v) => v.remove()); uiActionSheet('Squat', [{ label: 'Swap', icon: ICONS.check, onClick: () => { hit.swap = (hit.swap || 0) + 1; } }, { label: 'Skip', icon: ICONS.x, onClick: () => { hit.skip = (hit.skip || 0) + 1; } }, { label: 'Remove', icon: ICONS.trash, danger: true, onClick: () => { hit.rm = (hit.rm || 0) + 1; } }]);
      const bs = [...document.querySelectorAll('.ui-sheet-veil:not(.leaving) .ui-sheet button')]; return { swap: bs[0], skip: bs[1], rm: bs[2] }; };
    const ptr = (elx, type) => { const rc = elx.getBoundingClientRect(); elx.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rc.left + 8, clientY: rc.top + 8, pointerType: 'touch', isPrimary: true })); };
    const clk = (elx, detail) => elx.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
    const out = {};
    // the opening tap's own click, at once (no press on the sheet)
    let m = openMenu(); clk(m.swap, 1); out.ghost = !hit.swap;
    // a long press held: the finger-up click a second after the sheet opened, no press of its own
    m = openMenu(); await wait(1000); clk(m.swap, 1); out.held = !hit.swap;
    // a quick second tap 120 ms after opening, with its own press: taken
    m = openMenu(); await wait(120); ptr(m.skip, 'pointerdown'); ptr(m.skip, 'pointerup'); clk(m.skip, 1); out.second = hit.skip === 1;
    // a menu whose destructive row comes first: it moves below the first safe row (where a double tap's second tap lands)
    document.querySelectorAll('.ui-sheet-veil').forEach((v) => v.remove());
    uiActionSheet('Week 1', [{ label: 'Remove week', icon: ICONS.trash, danger: true, onClick: () => {} }, { label: 'Copy', icon: ICONS.check, onClick: () => {} }]);
    const first = document.querySelector('.ui-sheet-veil:not(.leaving) .ui-sheet button');
    out.dangerNotFirst = first && !first.classList.contains('danger') && /Copy/.test(first.textContent);
    // a deliberate tap on a destructive row is taken
    m = openMenu(); await wait(120); ptr(m.rm, 'pointerdown'); ptr(m.rm, 'pointerup'); clk(m.rm, 1); out.dangerTap = hit.rm === 1;
    // a press that started on another row does not fire this one
    m = openMenu(); await wait(500); ptr(m.skip, 'pointerdown'); clk(m.swap, 1); out.otherRow = !hit.swap;
    // keyboard (a click with no pointer) after 400 ms: taken
    m = openMenu(); await wait(450); clk(m.swap, 0); out.keyboard = hit.swap === 1;
    document.querySelectorAll('.ui-sheet-veil').forEach((v) => v.remove());
    return out;
  });
  ok('sheet: the opening tap\'s click is dropped', r.ghost);
  ok('sheet: the finger-up of a long press held 1 s is dropped', r.held);
  ok('sheet: a quick second tap at 120 ms with its own press is taken', r.second);
  ok('sheet: a menu\'s destructive row is never its first row', r.dangerNotFirst);
  ok('sheet: a real tap on a destructive row is taken', r.dangerTap);
  ok('sheet: a press on one row never fires another', r.otherRow);
  ok('sheet: a keyboard click after 400 ms is taken', r.keyboard);
  // a real finger tap through Playwright still works
  await page.evaluate(() => { window.__t = 0; uiActionSheet('Test', [{ label: 'Do it', icon: ICONS.check, onClick: () => { window.__t++; } }]); });
  await page.waitForTimeout(450);
  await page.locator('.ui-sheet-veil:not(.leaving) .ui-sheet button', { hasText: 'Do it' }).tap();
  await page.waitForTimeout(250);
  ok('sheet: a real tap is taken', await page.evaluate(() => window.__t) === 1);
  ok('no page errors (sheets)', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 3. every meet plan and peaking block the app builds passes the checker ----------
{
  const { ctx, page, errs } = await open('demo=1&solo=1');
  const r = await page.evaluate(() => {
    const bad = []; let n = 0;
    const maxes = [[60, 40, 80], [100, 70, 120], [180, 120, 220], [300, 200, 350], [140, 0, 180]];
    maxes.forEach((m) => {
      const e1 = { squat: m[0], bench: m[1], deadlift: m[2] };
      for (let w = 8; w <= 16; w++) { n++; const p = generateMeetPrep({ weeks: w, e1rms: e1, unit: 'kg', athleteId: user.id, coachId: user.id, meetDate: '2027-06-01' }); const pr = programProblems(p, { e1rms: e1 }); if (pr.length) bad.push('meet ' + w + 'w ' + m.join('/') + ': ' + pr[0].msg); }
      for (let w = 2; w <= 8; w++) for (let d = 2; d <= 4; d++) { n++; const p = generatePeakingBlock({ weeks: w, daysPerWeek: d, e1rms: e1, athleteId: user.id, coachId: user.id }); const pr = programProblems(p, { e1rms: e1 }); if (pr.length) bad.push('peak ' + w + 'w ' + d + 'd ' + m.join('/') + ': ' + pr[0].msg); }
    });
    return { n, bad };
  });
  ok('every meet plan and peaking block passes the checker (' + r.n + ' built)', r.bad.length === 0, r.bad.slice(0, 3).join(' | '));
  ok('no page errors (generators)', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 4. regression: Log set, rest timer, Finish session, plate math, meet mode ----------
{
  const { ctx, page, errs } = await open('demo=1');
  const hero = page.locator('[data-pane=today] .btn-primary', { hasText: 'Log set' }).first();
  ok('coached Train shows Log set', await hero.count() === 1);
  const y0 = (await hero.boundingBox() || {}).y;
  await hero.tap();
  await page.waitForTimeout(900);
  const rest = await page.evaluate(() => { const w = document.getElementById('restTimerEl'); return w ? { cls: w.className, txt: w.textContent.slice(0, 60) } : null; });
  ok('a logged set starts the rest timer', rest && /rest-timer/.test(rest.cls) && !/hidden/.test(rest.cls), JSON.stringify(rest));
  const skip = page.locator('#restTimerEl button', { hasText: 'Skip' });
  if (await skip.count()) { await skip.first().tap(); await page.waitForTimeout(500); }
  ok('Skip stops the rest timer', await page.evaluate(() => /hidden/.test(document.getElementById('restTimerEl').className)));
  const y1 = (await hero.boundingBox().catch(() => null) || {}).y;
  ok('Log set has not moved after a set', y0 != null && y1 != null && Math.abs(y1 - y0) <= 1, y0 + ' → ' + y1);
  await page.evaluate(() => { startRestTimer(90, 'Squat'); });
  await page.waitForTimeout(200);
  await page.evaluate(() => confirmFinishSession());
  await page.waitForTimeout(500);
  await page.locator('.ui-sheet-veil:not(.leaving) .ui-sheet button', { hasText: 'Finish session' }).first().tap();
  await page.waitForTimeout(700);
  const fin = await page.evaluate(() => { const c = getCurrentDay(); const all = c ? c.day.exercises.flatMap((e) => e.sets) : []; return { open: all.filter(setOpen).length, skipped: all.filter((s) => s.skipped).length, rest: /hidden/.test(document.getElementById('restTimerEl').className) }; });
  ok('Finish session skips every set left and ends the rest timer', fin.open === 0 && fin.skipped > 0 && fin.rest, JSON.stringify(fin));
  await page.evaluate(() => setSessionSkipped(false));
  await page.waitForTimeout(400);
  ok('Resume puts the sets back', await page.evaluate(() => getCurrentDay().day.exercises.flatMap((e) => e.sets).some(setOpen)));
  await page.evaluate(() => openPlateSheet(140));
  await page.waitForTimeout(500);
  const pm = await page.evaluate(() => { const s = document.querySelector('.ui-sheet-veil:not(.leaving) .ui-sheet'); return s ? { chips: s.querySelectorAll('.pm-chips > *').length, txt: s.textContent.replace(/\s+/g, ' ').slice(0, 120) } : null; });
  ok('plate math opens for 140 kg with the plates', pm && pm.chips > 0, JSON.stringify(pm));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.evaluate(() => openMeetMode());
  await page.waitForTimeout(700);
  ok('meet mode opens', await page.locator('.meet-mode').count() > 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const closeBtn = page.locator('.meet-mode button[aria-label*="Close"], .meet-mode .mm-close');
  if (await page.locator('.meet-mode').count() && await closeBtn.count()) { await closeBtn.first().tap(); await page.waitForTimeout(400); }
  ok('meet mode closes', await page.locator('.meet-mode').count() === 0);
  ok('no page errors (regression)', !errs.length, errs.join(' | '));
  await ctx.close();
}

await b.close();
console.log('\nreview-lifter: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
