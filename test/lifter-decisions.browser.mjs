// The owner's lifter decisions of 13 Dec 2026 in a real browser, on the demos in the iPhone app layout (html.native,
// 393 x 852, touch): D37 drag to reorder in the phone builder (real touch through CDP touch events: a hold, a drag, a
// drop; a mouse drag; the keyboard; a quick swipe on the grip does nothing; one save per drop), D34 swap an accessory
// with Undo (the coach's program keeps it as written), D29 "lbs" on the main screens of a pounds lifter, D36 the empty
// write-my-own program, D31 the delete dialog's zip, D30 Find a coach, D42 the board's link and noindex.
// Needs a server on the repo root and playwright-core with a Chromium:
//   python3 -m http.server 4941 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4941 NODE_PATH=… CHROME_PATH=… node test/lifter-decisions.browser.mjs
// SHOTS=/dir saves screenshots there.
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('lifter-decisions');
const BASE = (process.env.BASE || 'http://127.0.0.1:4941').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: SHOTS + '/' + name + '.png' }); };

async function openPage(path, { lbs = false, w = 393, h = 852, mobile = true, native = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', colorScheme: 'dark' });
  // cdnjs and Google Fonts refused too: the page's load event waited on the real network, and the suite timed out when it was slow.
  await ctx.route(/supabase\.co|127\.0\.0\.1:54321|plausible|sentry|googleapis|gstatic|cdnjs/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([nat, lb]) => {
    if (nat) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1');
      if (lb) localStorage.setItem('powa-unit', 'lbs');
    } catch (e) { /* none */ }
  }, [native, lbs]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.goto(BASE + path, { waitUntil: 'load' });
  await page.waitForTimeout(1600);
  return { ctx, page, errs };
}
const center = async (loc) => { const r = await loc.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
// Put an element in the middle of the screen (clear of the bar on top and the tab bar below).
const toMiddle = (loc) => loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));

// ---------------------------------------------------------------- D37 drag to reorder
// Since 40a6273 (18 Dec) the phone's Program opens on the block table; the builder is one tap away, "Edit the program".
async function openBuilder(page) {
  await page.evaluate(() => document.getElementById('tab-program').click());
  await page.waitForTimeout(500);
  await page.locator('.ab-edit', { hasText: 'Edit the program' }).click();
  await page.waitForSelector('#sbMain .pb-day');
  await page.waitForTimeout(300);
}
async function soloBuilder() {
  const o = await openPage('/athlete.html?demo=1&solo=1');
  await openBuilder(o.page);
  // Count the saves the builder asks for (sbPersist → persistProgram).
  await o.page.evaluate(() => { window._saves = 0; const f = window.persistProgram; window.persistProgram = function () { window._saves++; return f.apply(this, arguments); }; });
  return o;
}
const dayOrder = (page, di) => page.evaluate((d) => { const wk = _sbView().weeks[_selfBuilderActiveWeek]; return wk.days[d].exercises.map((e) => e.id); }, di);
const dayNames = (page) => page.evaluate(() => _sbView().weeks[_selfBuilderActiveWeek].days.map((d) => d.id));
{
  const { ctx, page, errs } = await soloBuilder();
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  // A day with three or more exercises, in view.
  const di = await page.evaluate(() => _sbView().weeks[_selfBuilderActiveWeek].days.findIndex((d) => d.exercises.length >= 3));
  ok('the solo demo has a day with 3+ exercises', di >= 0, di);
  const dayEl = page.locator('#sbMain .pb-day').nth(di);
  await toMiddle(dayEl.locator('.pb-ex').nth(1));
  const before = await dayOrder(page, di);
  const grips = dayEl.locator('.pb-ex .pb-grip');
  ok('every exercise has a grip (44 pt tall)', (await grips.count()) === before.length && (await grips.first().boundingBox()).height >= 44);
  ok('touch-action: none on the grip only (the row still scrolls the page)', await page.evaluate(() => {
    const g = document.querySelector('#sbMain .pb-ex .pb-grip'), row = g.closest('.pb-ex');
    return getComputedStyle(g).touchAction === 'none' && getComputedStyle(row).touchAction !== 'none' && getComputedStyle(row.querySelector('.pb-ex-toggle')).touchAction !== 'none';
  }));
  // A quick swipe on the grip (no hold) moves nothing.
  let p0 = await center(grips.first()), p2 = await center(dayEl.locator('.pb-ex').nth(2));
  await touch('touchStart', p0.x, p0.y);
  for (let k = 1; k <= 6; k++) { await touch('touchMove', p0.x, p0.y + (p2.y + 30 - p0.y) * k / 6); await page.waitForTimeout(16); }
  await touch('touchEnd');
  await page.waitForTimeout(300);
  ok('a quick swipe on the grip (no hold) moves nothing', JSON.stringify(await dayOrder(page, di)) === JSON.stringify(before));
  // Hold, drag the first exercise below the third, drop.
  const saves0 = await page.evaluate(() => window._saves);
  p0 = await center(grips.first()); p2 = await center(dayEl.locator('.pb-ex').nth(2));
  await touch('touchStart', p0.x, p0.y);
  await page.waitForTimeout(340);
  const lifted = await page.evaluate(() => !!document.querySelector('.dr-ghost') && !!document.querySelector('.pb-ex.dr-lifted'));
  ok('holding the grip lifts the row (a copy follows the finger)', lifted);
  const steps = 12;
  for (let k = 1; k <= steps; k++) { await touch('touchMove', p0.x, p0.y + (p2.y + 24 - p0.y) * k / steps); await page.waitForTimeout(16); }
  const mid = await page.evaluate(() => {
    const g = document.querySelector('.dr-ghost');
    const sl = [...document.querySelectorAll('#sbMain .pb-ex')].filter((x) => x.style.transform).length;
    return { tf: g && g.style.transform, slid: sl, top: g && g.style.top };
  });
  ok('mid-drag: the copy moves by transform, siblings slide by transform', /translate3d/.test(mid.tf || '') && mid.slid >= 1, JSON.stringify(mid));
  await shot(page, 'd37-drag-mid');
  await touch('touchEnd');
  await page.waitForTimeout(400);
  const after = await dayOrder(page, di);
  ok('dropped below the third: the order follows', JSON.stringify(after) === JSON.stringify([before[1], before[2], before[0]].concat(before.slice(3))), JSON.stringify({ before, after }));
  const saves1 = await page.evaluate(() => window._saves);
  ok('one save for the drop', saves1 - saves0 === 1, saves1 - saves0);
  ok('the page drew the new order', await page.evaluate((ids) => [...document.querySelectorAll('#sbMain .pb-day')[ids.di].querySelectorAll('.pb-ex')].map((r) => r.getAttribute('data-ex')).join() === ids.order.join(), { di, order: after }));
  ok('nothing left lifted or shifted', await page.evaluate(() => !document.querySelector('.dr-ghost, .dr-lifted, .dr-line') && ![...document.querySelectorAll('#sbMain .pb-ex')].some((x) => x.style.transform)));
  // Across days: the first exercise of this day into the next day with exercises, by touch.
  const dj = await page.evaluate((d) => _sbView().weeks[_selfBuilderActiveWeek].days.findIndex((x, i) => i !== d && x.exercises.length >= 1), di);
  if (dj >= 0) {
    const fromIds = await dayOrder(page, di), toIds = await dayOrder(page, dj);
    const target = page.locator('#sbMain .pb-day').nth(dj).locator('.pb-ex').first();
    const srcGrip = page.locator('#sbMain .pb-day').nth(di).locator('.pb-ex .pb-grip').first();
    await toMiddle(srcGrip);
    p0 = await center(srcGrip);
    await touch('touchStart', p0.x, p0.y);
    await page.waitForTimeout(340);
    // Like a finger: towards the target; held near the bottom edge the page scrolls under it, then onto the target's top half.
    let y = p0.y;
    for (let i = 0; i < 80; i++) {
      const tt = await center(target);
      if (tt.y > 640) { y = Math.min(790, y + 40); await touch('touchMove', p0.x, y); await page.waitForTimeout(60); continue; }
      if (tt.y < 140) { y = Math.max(40, y - 40); await touch('touchMove', p0.x, y); await page.waitForTimeout(60); continue; }
      await touch('touchMove', p0.x, tt.y - 12); await page.waitForTimeout(80);
      const t3 = await center(target);
      if (t3.y > 140 && t3.y < 640) break;
    }
    const tt = await center(target);
    await touch('touchMove', p0.x, tt.y - 12); await page.waitForTimeout(40);
    const line = await page.evaluate(() => { const l = document.querySelector('.dr-line'); return !!l && l.style.display !== 'none'; });
    ok('over another day: a line marks the slot', line);
    await shot(page, 'd37-drag-across');
    await touch('touchEnd');
    await page.waitForTimeout(400);
    const f2 = await dayOrder(page, di), t2 = await dayOrder(page, dj);
    ok('moved into the other day, at its top', t2[0] === fromIds[0] && t2.length === toIds.length + 1 && f2.length === fromIds.length - 1, JSON.stringify({ t2, f2 }));
  }
  // Days within the week: drag the first day below the second (touch).
  const names0 = await dayNames(page);
  const dg = page.locator('#sbMain .pb-day-head .pb-grip').first();
  await dg.evaluate((e) => { const r = e.getBoundingClientRect(); window.scrollBy(0, r.top - 180); });
  p0 = await center(dg);
  await touch('touchStart', p0.x, p0.y);
  await page.waitForTimeout(340);
  // Down to the edge and held: the page scrolls under the finger until it passes day 2's middle (day 2 slides up).
  for (let y = p0.y; y < 790; y += 30) { await touch('touchMove', p0.x, y); await page.waitForTimeout(20); }
  for (let i = 0; i < 60; i++) {
    await touch('touchMove', p0.x, 790); await page.waitForTimeout(100);
    if (await page.evaluate(() => !!document.querySelectorAll('#sbMain .pb-day')[1].style.transform)) break;
  }
  await shot(page, 'd37-drag-day');
  await touch('touchEnd');
  await page.waitForTimeout(400);
  const names1 = await dayNames(page);
  ok('a day dragged below the next one (the page scrolled under the finger at the edge)', names1[0] === names0[1] && names1.indexOf(names0[0]) >= 1 && names1.length === names0.length, JSON.stringify({ names0, names1 }));
  // The menu path stays.
  ok('Move up / down and Move to another day stay in the menu', await page.evaluate(() => typeof sbMoveEx === 'function' && typeof sbAskMoveEx === 'function' && typeof sbMoveDay === 'function'));
  ok('no page errors (touch)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  // A mouse (an iPad trackpad, a laptop): press the grip, move 4 px and it lifts; no hold.
  const { ctx, page, errs } = await openPage('/athlete.html?demo=1&solo=1', { mobile: false });
  await openBuilder(page);
  const di = await page.evaluate(() => _sbView().weeks[_selfBuilderActiveWeek].days.findIndex((d) => d.exercises.length >= 3));
  const dayEl = page.locator('#sbMain .pb-day').nth(di);
  await toMiddle(dayEl.locator('.pb-ex').nth(1));
  const before = await dayOrder(page, di);
  const g = await center(dayEl.locator('.pb-ex .pb-grip').nth(2)), r0 = await center(dayEl.locator('.pb-ex').first());
  await page.mouse.move(g.x, g.y); await page.mouse.down();
  for (let k = 1; k <= 10; k++) { await page.mouse.move(g.x, g.y + (r0.y - 20 - g.y) * k / 10); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await dayOrder(page, di);
  ok('mouse: the third exercise dragged to the top', after[0] === before[2] && after.length === before.length, JSON.stringify({ before, after }));
  // Keyboard: Enter on a grip, ArrowDown, Enter.
  const before2 = await dayOrder(page, di);
  await dayEl.locator('.pb-ex .pb-grip').first().focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const after2 = await dayOrder(page, di);
  ok('keyboard: Enter, ArrowDown, Enter moves it one place down', after2[1] === before2[0] && after2[0] === before2[1], JSON.stringify({ before2, after2 }));
  ok('keyboard: the grip keeps focus after the drop', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('pb-grip')));
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok('keyboard: Escape puts it back', JSON.stringify(await dayOrder(page, di)) === JSON.stringify(after2));
  ok('no page errors (mouse, keyboard)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  // Reduced motion: siblings jump instead of sliding (no transition class).
  const { ctx, page } = await openPage('/athlete.html?demo=1&solo=1');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBuilder(page);
  const cdp = await ctx.newCDPSession(page);
  const di = await page.evaluate(() => _sbView().weeks[_selfBuilderActiveWeek].days.findIndex((d) => d.exercises.length >= 2));
  const dayEl = page.locator('#sbMain .pb-day').nth(di);
  await toMiddle(dayEl.locator('.pb-ex').first());
  const p0 = await center(dayEl.locator('.pb-ex .pb-grip').first());
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p0.x, y: p0.y, id: 1 }] });
  await page.waitForTimeout(340);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p0.x, y: p0.y + 60, id: 1 }] });
  ok('reduced motion: no sliding transition on the siblings', await page.evaluate(() => !!document.querySelector('.dr-ghost') && !document.querySelector('.dr-slide')));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.waitForTimeout(200);
  ok('a cancelled touch puts everything back', await page.evaluate(() => !document.querySelector('.dr-ghost, .dr-lifted')));
  await ctx.close();
}

// ---------------------------------------------------------------- D34 swap an accessory (coached demo)
{
  const { page, errs, ctx } = await openPage('/athlete.html?demo=1');
  const acc = await page.evaluate(() => { const c = getCurrentDay(); const e = c.day.exercises.find((x) => !MAIN_LIFTS.includes(x.lift) && x.lift !== 'cardio'); return e ? { id: e.id, name: e.exerciseName } : null; });
  ok('the coached demo has an accessory today', !!acc, acc && acc.name);
  // The menu is on the set-by-set screen, one tap from Today's table since f1b906f (18 Dec).
  await page.locator('[data-pane=today] .at-live', { hasText: 'Log live, set by set' }).tap();
  await page.waitForTimeout(700);
  const card = page.locator('.tx-card, .ex-card, [data-ex-id]').filter({ hasText: acc.name }).first();
  const more = page.locator('button.tx-more[aria-label="More for ' + acc.name + '"]');
  await more.scrollIntoViewIfNeeded();
  await more.tap();
  await page.waitForTimeout(500);
  const item = page.locator('text=Swap for another exercise');
  ok('the accessory\'s menu offers Swap for another exercise', (await item.count()) > 0);
  const mainMenu = await page.evaluate(() => { const c = getCurrentDay(); const m = c.day.exercises.find((x) => MAIN_LIFTS.includes(x.lift)); return m ? canAccSwap(m) : null; });
  ok('a main lift never can be (canAccSwap false)', mainMenu === false);
  await shot(page, 'd34-menu');
  await item.first().tap();
  await page.waitForTimeout(700);
  const sheetTitle = await page.evaluate(() => { const s = [...document.querySelectorAll('.aex-sheet')].pop(); return s ? s.textContent : ''; });
  ok('the picker says what it swaps and that the coach keeps theirs', /Swap Leg Press|Swap/.test(sheetTitle) && /Your coach sees the swap/.test(sheetTitle), sheetTitle.slice(0, 120));
  const noMain = await page.evaluate(() => { const s = [...document.querySelectorAll('.aex-sheet')].pop(); return ![...s.querySelectorAll('.ui-row')].some((r) => /Competition Squat|Paused Bench|Running/.test(r.textContent)); });
  ok('the picker lists no main lift and no cardio', noMain);
  await shot(page, 'd34-picker');
  await page.locator('.aex-sheet .ui-row', { hasText: 'Hack Squat' }).first().tap();
  await page.waitForTimeout(700);
  const st = await page.evaluate((id) => { const c = getCurrentDay(); const e = c.day.exercises.find((x) => x.id === id); const p = getProgram(); const w = exAsWritten(e);
    return { name: e.exerciseName, swap: e.swap, written: w.exerciseName, line: swapLine(e), cardLine: (document.querySelector('.tx-swap') || {}).textContent || '' }; }, acc.id);
  ok('swapped: today says Hack Squat, the swap recorded (from, when)', st.name === 'Hack Squat' && st.swap && st.swap.kind === 'acc' && st.swap.from === acc.name && !!st.swap.at && !!st.swap.on, JSON.stringify(st.swap));
  ok('the coach\'s program as written still says ' + acc.name, st.written === acc.name);
  ok('the coach reads "Swapped leg press for hack squat"', st.line === 'Swapped ' + acc.name.toLowerCase() + ' for hack squat', st.line);
  ok('the card says Swapped from … with Undo', /Swapped/.test(st.cardLine) && /Undo/.test(st.cardLine), st.cardLine);
  await shot(page, 'd34-swapped');
  await page.locator('.tx-swap-undo').first().tap();
  await page.waitForTimeout(500);
  const back = await page.evaluate((id) => { const e = getCurrentDay().day.exercises.find((x) => x.id === id); return { name: e.exerciseName, swap: !!e.swap }; }, acc.id);
  ok('Undo puts it back as written', back.name === acc.name && !back.swap, JSON.stringify(back));
  ok('no page errors (swap)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- D29 lbs on the main screens
{
  const { page, errs, ctx } = await openPage('/athlete.html?demo=1', { lbs: true });
  const bad = [];
  const sweep = async (label) => {
    await page.waitForTimeout(600);
    const t = await page.evaluate(() => document.body.innerText);
    const m = t.match(/[^\n]{0,30}\blb\b(?!s)[^\n]{0,20}/g);
    if (m) bad.push(label + ': ' + m.slice(0, 3).join(' / '));
    return t;
  };
  const txt = await sweep('Train');
  // Today's table names the unit once, over its Load column (f1b906f, 18 Dec), so the numbers are checked too: each set
  // row's load is that set's kilos in pounds, rounded to the 5 lbs a bar can be loaded in (402.3 reads 400).
  const loads = await page.evaluate(() => { const ex = getCurrentDay().day.exercises; return { head: [...document.querySelectorAll('#atToday thead th')].map((t) => t.textContent).join('|'),
    shown: [...document.querySelectorAll('#atToday .at-kg')].map((e) => parseFloat(e.innerText)), kg: ex.flatMap((e) => e.sets.map((x) => Number(x.weight))), want: ex.flatMap((e) => e.sets.map((x) => kgToDisplay(x.weight))) }; });
  ok('a pounds lifter: Today\'s table says lbs and shows pounds', /Load · lbs/.test(loads.head) && !/\bkg\b/.test(loads.head) && loads.shown.length >= 3 && loads.shown.every((v) => v % 5 === 0 && loads.want.some((x) => Math.abs(x - v) <= 2.5)), JSON.stringify(loads));
  await page.evaluate(() => document.querySelector('[data-pane=today] .at-live').click());
  ok('a pounds lifter: the set-by-set screen says lbs beside the load', /\d\s?lbs\b/.test(await sweep('Log live')));
  await shot(page, 'd29-train-lbs');
  for (const tab of ['progress', 'club', 'coach', 'you']) {
    await page.evaluate((t) => { const el = document.getElementById('tab-' + t); if (el) el.click(); }, tab);
    await sweep(tab);
  }
  await page.evaluate(() => document.getElementById('tab-progress').click());
  await page.waitForTimeout(500);
  await shot(page, 'd29-progress-lbs');
  ok('no "lb" without the s on Train, Progress, Club, Coach, You', bad.length === 0, bad.join(' | '));
  ok('no page errors (lbs sweep)', errs.length === 0, errs.join(' | '));
  await ctx.close();
  const s2 = await openPage('/athlete.html?demo=1&solo=1', { lbs: true });
  await s2.page.evaluate(() => document.getElementById('tab-program').click());
  await s2.page.waitForTimeout(600);
  const t1 = await s2.page.evaluate(() => document.body.innerText);
  ok('solo block table (pounds): no bare "lb"', !/\blb\b(?!s)/.test(t1));
  await openBuilder(s2.page);
  const t2 = await s2.page.evaluate(() => document.body.innerText);
  ok('solo builder (pounds): no bare "lb"', !/\blb\b(?!s)/.test(t2), (t2.match(/[^\n]{0,20}\blb\b(?!s)[^\n]{0,10}/) || [''])[0]);
  await s2.ctx.close();
}

// ---------------------------------------------------------------- D36 the empty write-my-own program
{
  const { page, errs, ctx } = await openPage('/athlete.html?demo=1&solo=1');
  await page.evaluate(() => {
    Store.update((s) => { s.programs = s.programs.filter((p) => p.athleteId !== user.id); });
    window._sbDraft = null; populateDaySelect(); renderToday();
    document.getElementById('tab-program').click();
  });
  await page.waitForTimeout(700);
  const st = await page.evaluate(() => {
    const lead = [...document.querySelectorAll('#sbMain .pb-add-ex2.is-lead')];
    const goal = document.querySelector('#sbHead .pb-goal');
    // The crimson is whatever --crimson is (refresh.css made it #d42233 on 19 Dec), as long as it is a red.
    const probe = document.body.appendChild(document.createElement('i')); probe.style.background = 'var(--crimson)';
    const red = getComputedStyle(probe).backgroundImage; probe.remove();
    const isCrimson = (b) => red !== 'none' && getComputedStyle(b).backgroundImage === red;
    const crimson = [...document.querySelectorAll('#fullProgram button')].filter((b) => b.offsetParent && isCrimson(b));
    return { red, lead: lead.length, leadBg: lead[0] ? getComputedStyle(lead[0]).backgroundImage : '', goal: goal ? goal.className + ' | ' + goal.textContent : '', crimson: crimson.map((b) => b.textContent.trim()) };
  });
  ok('empty program: one Add exercise leads (the first day)', st.lead === 1, JSON.stringify(st));
  ok('…in the crimson', st.leadBg === st.red && /rgb\((1[89]\d|2\d\d), [1-4]?\d, [1-6]?\d\)/.test(st.red), st.leadBg);
  ok('Pick a program is the quiet secondary', /ui-btn-soft/.test(st.goal) && !/btn-primary/.test(st.goal), st.goal);
  ok('one crimson button on the screen', st.crimson.length === 1, JSON.stringify(st.crimson));
  await shot(page, 'd36-empty-program');
  ok('no page errors (D36)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- D31, D30, D42
{
  const { page, errs, ctx } = await openPage('/athlete.html?demo=1&solo=1');
  const zip = await page.evaluate(() => { ensureDeleteAccountModal(); const m = document.getElementById('deleteAccountModal'); return { zip: !!document.getElementById('delAcctZip'), text: m.textContent }; });
  ok('D31: the delete dialog offers Download everything (the zip), not two exports', zip.zip && /Download everything/.test(zip.text) && !/Export JSON/.test(zip.text));
  await page.evaluate(() => { document.getElementById('deleteAccountModal').classList.add('open'); });
  await page.waitForTimeout(300);
  await shot(page, 'd31-delete-dialog');
  await page.evaluate(() => { document.getElementById('deleteAccountModal').classList.remove('open'); });
  // D30: the demo coach is listed (bio + switch); switched off, the empty state says what to do.
  await page.evaluate(() => { document.getElementById('tab-coach').click(); });
  await page.waitForTimeout(700);
  const listed = await page.evaluate(() => document.getElementById('pane-coach').innerText);
  ok('D30: Find a coach lists the coach with a bio who said yes', /Available coaches/.test(listed) && /Sam Ellis/.test(listed));
  await page.evaluate(() => { Store.update((s) => { (s.coaches || []).forEach((c) => { c.directoryListed = false; }); }); });
  await page.evaluate(() => { const t = document.getElementById('tab-you'); t && t.click(); });
  await page.evaluate(() => { document.getElementById('tab-coach').click(); });
  await page.waitForTimeout(700);
  const empty = await page.evaluate(() => document.getElementById('pane-coach').innerText);
  ok('D30: nobody said yes: "No coaches listed yet" and what to do instead', /No coaches listed yet/.test(empty) && /invite code/.test(empty), empty.slice(0, 200));
  await shot(page, 'd30-find-a-coach-empty');
  ok('no page errors (D31, D30)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
{
  const g = await openPage('/guide-dots.html', { native: false, mobile: false, w: 1280, h: 900 });
  const st = await g.page.evaluate(() => ({ links: [...document.querySelectorAll('[data-board-link]')].map((a) => getComputedStyle(a).display), lb: [...document.querySelectorAll('a[href*="leaderboard"]')].filter((a) => a.offsetParent).length }));
  ok('D42: the DOTS guide hides the board links while the count can\'t say 10 (fail closed)', st.links.length === 2 && st.links.every((d) => d === 'none') && st.lb === 0, JSON.stringify(st));
  await g.ctx.close();
  const l = await openPage('/leaderboard.html', { native: false, mobile: false, w: 1280, h: 900 });
  const meta = await l.page.evaluate(() => { const m = document.querySelector('meta[name="robots"]'); return m ? m.content : null; });
  ok('D42: the board page says noindex while under 10 (and still opens)', meta === 'noindex' && /Leaderboard/i.test(await l.page.title()));
  // With 10 on the board, the noindex goes.
  const gone = await l.page.evaluate(async () => { localStorage.setItem('powa-board-count', JSON.stringify({ n: 12, at: Date.now() })); await gateLeaderboardLinks(); return !document.querySelector('meta[name="robots"]'); });
  ok('D42: at 10+ the noindex goes', gone);
  await l.ctx.close();
  const g2 = await openPage('/guide-dots.html', { native: false, mobile: false, w: 1280, h: 900 });
  await g2.page.evaluate(async () => { localStorage.setItem('powa-board-count', JSON.stringify({ n: 12, at: Date.now() })); await gateLeaderboardLinks(); });
  ok('D42: at 10+ the guide shows its links', await g2.page.evaluate(() => [...document.querySelectorAll('[data-board-link]')].every((a) => getComputedStyle(a).display !== 'none')));
  await g2.ctx.close();
}
const sm = fs.readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
ok('D42: sitemap.xml has no leaderboard URL', !/<loc>[^<]*leaderboard/.test(sm));

await b.close();
console.log(`\nlifter-decisions: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
