// The phone program builder for a lifter who trains alone (athlete.html renderSelfBuilder, 9 Dec audit WIDE-B), in a real
// browser on the solo demo in the iPhone app layout (html.native, 393 x 852, touch). It writes a week from nothing, copies
// it with a progression, deletes and undoes, taps fast, checks focus survives, protects logged sets, checks Train follows
// the program, the save queue (one at a time), the sheets' ghost-tap guard (a real tap at 50 ms is taken) and the tip.
// Needs a server on the repo root and playwright-core with a Chromium, like test/lifter-templates.browser.mjs:
//   python3 -m http.server 4320 --bind 127.0.0.1 &
//   CHROME_PATH=… node test/solo-builder.browser.mjs
import { needChromium } from './need.mjs';
const chromium = await needChromium('solo-builder');
const BASE = (process.env.BASE || 'http://127.0.0.1:4320').replace(/\/$/, '');
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

// Since 40a6273 (18 Dec) the phone's Program opens on the block table and "Edit the program" opens the builder; with
// nothing written yet it is the builder straight away.
async function openBuilder(page) {
  await page.evaluate(() => document.getElementById('tab-program').click());
  await page.waitForTimeout(500);
  const ed = page.locator('.ab-edit', { hasText: 'Edit the program' });
  if (await ed.count()) { await ed.first().tap(); await page.waitForTimeout(300); }
}
async function openPage({ noProgram = false, w = 393, h = 852 } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|127\.0\.0\.1:54321|plausible|sentry|googleapis|gstatic/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => {
    const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
    if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1');
    } catch (e) { /* none */ }
  });
  const page = await ctx.newPage();
  const errs = [], dialogs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await page.goto(BASE + '/athlete.html?demo=1&solo=1', { waitUntil: 'load' });
  await page.waitForSelector('#tab-program', { state: 'attached' });
  await page.waitForTimeout(1500);
  if (noProgram) await page.evaluate(() => { Store.update((s) => { s.programs = s.programs.filter((p) => p.athleteId !== user.id); }); window._sbDraft = null; populateDaySelect(); renderToday(); });
  await openBuilder(page);
  return { ctx, page, errs, dialogs };
}
const tapText = async (page, sel, text) => page.locator(sel, { hasText: text }).first().tap();
const tapRow = async (page, title) => page.locator('.aex-list .ui-row').filter({ has: page.locator('.ui-row-title', { hasText: title }) }).first().tap();

// ---------- 1. A week from nothing; Train follows ----------
{
  const { ctx, page, errs, dialogs } = await openPage({ noProgram: true });
  ok('opening the Program tab creates no program (LIFTER-18)', await page.evaluate(() => !Store.get().programs.some((p) => p.athleteId === user.id)));
  ok('the blank week is drawn (4 days)', await page.evaluate(() => document.querySelectorAll('#fullProgram .pb-day').length) === 4);
  ok('the laptop tip shows', await page.locator('#fullProgram .sb-tip').count() === 1);
  await page.locator('#fullProgram .pb-day').first().locator('.pb-add-ex2').tap();
  await page.waitForSelector('.aex-sheet.is-multi');
  await page.waitForTimeout(60);
  await tapRow(page, /^Squat$/);
  await tapRow(page, /^Bench$/);
  ok('two exercises ticked in one visit', await page.locator('.aex-list .ui-row.is-picked').count() === 2);
  await page.locator('.aex-add').tap();
  const after = await page.evaluate(() => ({ prog: !!sbProg(), n: sbProg() ? sbProg().weeks[0].days[0].exercises.length : 0, focus: document.activeElement && document.activeElement.getAttribute('aria-label') }));
  ok('the program exists once it has exercises; both added', after.prog && after.n === 2, JSON.stringify(after));
  ok('the caret is in the first load box on the same tap (no timer)', /^Load/.test(after.focus || ''), after.focus);
  await page.keyboard.type('140');
  await page.waitForTimeout(400);
  const train = await page.evaluate(() => ({ opts: document.querySelectorAll('#daySelect option').length, txt: document.getElementById('pane-today').textContent }));
  ok('Train shows the program written here, not the start card (B01)', train.opts > 0 && /Day 1/.test(train.txt) && !/How do you want to train/.test(train.txt), 'options ' + train.opts);
  ok('no browser dialogs, no page errors', !dialogs.length && !errs.length, dialogs.concat(errs).join(' | '));
  await ctx.close();
}

// ---------- 2. Fast taps, focus, limits, keybar, + Add sets ----------
{
  const { ctx, page, errs } = await openPage();
  await page.evaluate(() => { const p = sbProg(); p.weeks.forEach((w) => w.days.forEach((d) => d.exercises.forEach((e) => e.sets.forEach((s) => { s.completed = false; })))); _selfBuilderActiveWeek = 0; renderSelfBuilder(); });
  await page.locator('#fullProgram .pb-ex-toggle').first().tap();
  const ex0 = await page.evaluate(() => document.querySelector('#fullProgram .pb-ex.is-open').getAttribute('data-ex'));
  const box = (f, i = 0) => page.locator(`#fullProgram .pb-ex[data-ex="${ex0}"] .sb-num[data-field="${f}"]`).nth(i);
  await box('sets').tap(); await page.keyboard.type('6');
  await box('reps').tap();   // the tap that used to be lost (B03)
  const f1 = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label'));
  ok('tap Reps right after typing Sets: Reps has the caret (B03)', f1 === 'Reps', f1);
  await page.keyboard.type('8');
  const st = await page.evaluate((id) => { const f = sbFindEx(sbProg(), id); return { n: f.ex.sets.length, reps: [...new Set(f.ex.sets.map((s) => s.reps))].join() }; }, ex0);
  ok('6 sets of 8 stored', st.n >= 6 && st.reps.split(',').includes('8'), JSON.stringify(st));
  ok('the box under the finger is the same node after a set count change (no rebuild)', await page.evaluate(() => document.activeElement.isConnected && document.activeElement.classList.contains('sb-num')));
  ok('typing over a value replaces it (5 then 5 is 5, not 55)', await page.evaluate(() => document.activeElement.value) === '8');
  await page.locator('.sb-keybar [data-k="1"]').tap();
  ok('+ on the bar steps reps by one, caret kept', await page.evaluate(() => document.activeElement.value) === '9');
  await page.locator('.sb-keybar .sb-kb-next').tap();
  ok('Next walks to the load box', /^Load/.test(await page.evaluate(() => document.activeElement.getAttribute('aria-label'))));
  await page.locator('.sb-keybar .sb-kb-next').tap();
  await page.keyboard.type('11');
  const bad = await page.evaluate(() => ({ cls: document.activeElement.className, msg: document.querySelector('.sb-kb-msg').textContent }));
  ok('RPE 11 refused, the bar says why (B11)', /is-bad/.test(bad.cls) && /5 to 10/.test(bad.msg), JSON.stringify(bad));
  await page.locator('#fullProgram .pb-name').tap();
  ok('leaving a refused box puts back the last good value', await box('rpe').inputValue() !== '11');
  const t0 = Date.now();
  await page.locator(`#fullProgram .pb-ex[data-ex="${ex0}"] .pb-add-block`).tap();
  const add1 = await page.evaluate(() => ({ f: document.activeElement.getAttribute('aria-label'), rows: document.querySelector('#fullProgram .pb-ex.is-open').querySelectorAll('.uniform-row').length }));
  await page.locator(`#fullProgram .pb-ex[data-ex="${ex0}"] .pb-add-block`).tap();
  const rows2 = await page.evaluate(() => document.querySelector('#fullProgram .pb-ex.is-open').querySelectorAll('.uniform-row').length);
  ok('+ Add sets: caret in the new load box at once (B20)', /^Load/.test(add1.f), (Date.now() - t0) + ' ms incl. two taps');
  ok('+ Add sets twice makes two rows (B23)', rows2 === add1.rows + 1, add1.rows + ' then ' + rows2);
  // a day renamed, then an exercise tapped: it opens (B03)
  const d2 = page.locator('#fullProgram .pb-day').nth(1);
  await d2.locator('.pb-day-name').tap(); await page.keyboard.type(' heavy');
  await d2.locator('.pb-ex-toggle').first().tap();
  ok('rename a day then tap an exercise: it opens at once (B03)', await d2.locator('.pb-ex.is-open').count() === 1);
  // the lit week chip stays in view (B10)
  await page.evaluate(() => { for (let i = 0; i < 5; i++) sbAddWeek(sbProg().weeks[sbProg().weeks.length - 1].id, 'same'); });
  await page.locator('#fullProgram .week-tab:not(.week-add)').last().scrollIntoViewIfNeeded();
  await page.locator('#fullProgram .week-tab:not(.week-add)').last().tap();
  const lit = await page.evaluate(() => { const n = document.querySelector('#fullProgram .week-nav'), a = n.querySelector('.week-tab.active'); const r = a.getBoundingClientRect(), nr = n.getBoundingClientRect(); return r.left >= nr.left - 1 && r.right <= nr.right + 1; });
  ok('the lit week chip is in view after choosing the last week (B10)', lit);
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 3. Copy with progression, numbering, delete + undo, logged sets ----------
{
  const { ctx, page, errs, dialogs } = await openPage();
  await page.evaluate(() => {
    Store.update((s) => {
      s.programs = s.programs.filter((p) => p.athleteId !== user.id);
      const w = newWeek(1, 2);
      const sq = newExercise('squat', 'Competition', ''); sq.sets = [newSet(140, 5, 8), newSet(125, 5, null), newSet(125, 5, null)];
      const row = newExercise('pull', '', 'Barbell Row'); row.sets = [newSet(60, 10, 8)];
      w.days[0].exercises.push(sq, row);
      s.programs.push({ id: uid('prog'), athleteId: user.id, coachId: user.id, name: 'Mine', weeks: [w] });
    });
    window._sbDraft = null; window._sbWeekChosen = true; _selfBuilderActiveWeek = 0; renderSelfBuilder();
  });
  await page.locator('#fullProgram .pb-week-head .ui-icon-btn').tap();
  await page.waitForSelector('.ui-sheet');
  await page.waitForTimeout(50);
  await tapText(page, '.ui-sheet button', 'Copy to the next week');
  await page.waitForTimeout(250);
  await tapText(page, '.ui-sheet-veil:not(.leaving) .ui-sheet button', 'Squat, bench and deadlift +');
  const cp = await page.evaluate(() => { const p = sbProg(); return { nums: p.weeks.map((w) => w.number).join(), sq: p.weeks[1].days[0].exercises[0].sets.map((s) => s.weight).join(), row: p.weeks[1].days[0].exercises[1].sets[0].weight, active: _selfBuilderActiveWeek }; });
  ok('Copy week + one load step: squat 142.5/127.5, the row unchanged, weeks 1,2 (B08)', cp.sq === '142.5,127.5,127.5' && cp.row === 60 && cp.nums === '1,2', JSON.stringify(cp));
  await page.locator('#fullProgram .pb-ex-toggle').first().tap();
  ok('last week\'s numbers under the row in week 2', /Week 1: 1 × 5 · 140 kg · RPE 8/.test(await page.locator('#fullProgram .sb-prev').first().textContent()));
  // REV-L02: a missed PR attempt and an extra set on the day, a set lifted for fewer reps than planned: the copy is
  // the plan (the attempt and the extra set stay on their day; the short set goes over as written, open).
  const l02 = await page.evaluate(() => {
    Store.update((s) => {
      const p = s.programs.find((x) => x.athleteId === user.id);
      const e = p.weeks[0].days[0].exercises[0];
      e.sets[0] = Object.assign(e.sets[0], { reps: 3, plannedReps: 5, completed: true, actualRpe: 9, completedAt: '2026-12-01', cx: { Bar: 'SSB' } });
      e.sets.push({ id: 'xa', weight: 200, reps: 1, rpe: null, attempt: true, extra: true, missed: true, skipped: true, completed: false });
      e.sets.push({ id: 'xe', weight: 100, reps: 8, rpe: 7, extra: true, completed: true, actualRpe: 7, completedAt: '2026-12-01' });
    });
    const n = sbProg().weeks.length;
    sbAddWeek(sbProg().weeks[0].id, 'same');
    const p = sbProg(), src = p.weeks[0].days[0].exercises[0].sets[0], c = p.weeks[1].days[0].exercises[0].sets;
    const out = { weeks: p.weeks.length - n, n: c.length, first: c[0].weight + 'x' + c[0].reps + '@' + c[0].rpe, open: c.every((s) => !s.completed && !s.actualRpe && !s.missed && !s.skipped && !s.extra && !s.attempt && s.plannedReps == null),
      cx: c[0].cx && c[0].cx.Bar, cxShared: c[0].cx === src.cx };
    // put week 1 back as it was for the checks below
    Store.update((s) => { const q = s.programs.find((x) => x.athleteId === user.id); q.weeks.splice(1, 1); SoloBuilder.renumberWeeks(q.weeks); const e = q.weeks[0].days[0].exercises[0]; e.sets = e.sets.filter((x) => !x.extra); Object.assign(e.sets[0], { reps: 5, completed: false, actualRpe: null, completedAt: null }); delete e.sets[0].plannedReps; delete e.sets[0].cx; });
    renderSelfBuilder();
    return out;
  });
  ok('REV-L02: Copy to the next week copies the plan: 3 sets, no attempt or extra set, all open', l02.weeks === 1 && l02.n === 3 && l02.open, JSON.stringify(l02));
  ok('REV-L02: a set lifted short goes over as planned (140 x 5 @ 8), its own columns copied, not shared', l02.first === '140x5@8' && l02.cx === 'SSB' && !l02.cxShared, JSON.stringify(l02));
  // a copy of week 1 lands after week 1, numbers close up after a delete (B09)
  await page.evaluate(() => { sbAddWeek(sbProg().weeks[0].id, 'rpe'); });
  const ins = await page.evaluate(() => sbProg().weeks.map((w) => w.number + ':' + w.days[0].exercises[0].sets[0].rpe).join());
  ok('a copy sits after its week and RPE + 0.5 applied', ins === '1:8,2:8.5,3:8', ins);
  await page.evaluate(() => { _selfBuilderActiveWeek = 1; renderSelfBuilder(); });
  await page.locator('#fullProgram .pb-week-head .ui-icon-btn').tap();
  await page.waitForSelector('.ui-sheet'); await page.waitForTimeout(50);
  await tapText(page, '.ui-sheet button', 'Remove week');
  await page.waitForTimeout(250);
  const del = await page.evaluate(() => ({ nums: sbProg().weeks.map((w) => w.number).join(), chips: [...document.querySelectorAll('#fullProgram .week-tab:not(.week-add)')].map((c) => c.textContent).join(''), toast: (document.querySelector('.toast') || {}).textContent }));
  ok('remove week: Week 1, Week 2 (not 1, 3), Undo offered (B05, B09)', del.nums === '1,2' && del.chips === 'Week 1Week 2' && /Undo/.test(del.toast || ''), JSON.stringify(del));
  await page.locator('.toast .ta-btn').tap();
  ok('Undo puts the week back', await page.evaluate(() => sbProg().weeks.length) === 3);
  // delete a day, undo
  const days0 = await page.evaluate(() => sbProg().weeks[_selfBuilderActiveWeek].days.length);
  await page.locator('#fullProgram .pb-day .pb-day-head .ui-icon-btn').first().tap();
  await page.waitForSelector('.ui-sheet'); await page.waitForTimeout(50);
  await tapText(page, '.ui-sheet button', 'Delete day');
  await page.waitForTimeout(100);
  const days1 = await page.evaluate(() => sbProg().weeks[_selfBuilderActiveWeek].days.length);
  await page.locator('.toast .ta-btn').tap();
  const days2 = await page.evaluate(() => sbProg().weeks[_selfBuilderActiveWeek].days.length);
  ok('delete day, then Undo (B05)', days1 === days0 - 1 && days2 === days0, [days0, days1, days2].join(' → '));
  // logged sets: marked, read-only, asked before a delete (B06)
  await page.evaluate(() => { _selfBuilderActiveWeek = 0; const ex = sbProg().weeks[0].days[0].exercises[0]; ex.sets[0].completed = true; ex.sets[0].completedAt = todayISO(); window._sbOpen = new Set([ex.id]); renderSelfBuilder(); });
  const lg = await page.evaluate(() => { const r = document.querySelector('#fullProgram .pb-ex.is-open'); return { done: r.querySelectorAll('.sb-blk.is-done').length, ro: r.querySelector('.sb-blk.is-done .sb-num').readOnly, mark: r.querySelector('.sb-done') && r.querySelector('.sb-done').getAttribute('aria-label') }; });
  ok('a logged set is marked Logged and read-only', lg.done === 1 && lg.ro && lg.mark === 'Logged', JSON.stringify(lg));
  await page.locator('#fullProgram .sb-blk.is-done .sb-num[data-field="reps"]').tap();
  await page.waitForTimeout(80);
  ok('tapping a logged box asks first, in the app\'s sheet', /logged/i.test(await page.locator('.ui-sheet-title').last().textContent()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await page.evaluate(() => sbDeleteExercise(sbProg().weeks[0].days[0].exercises[0].id));
  await page.waitForTimeout(80);
  ok('removing a logged exercise asks first (says how many logged)', /1 logged set/.test(await page.locator('.ui-sheet-title').last().textContent()));
  ok('the exercise is still there until the lifter says so', await page.evaluate(() => sbProg().weeks[0].days[0].exercises.length) === 2);
  ok('never a browser confirm()', !dialogs.length, dialogs.join(' | '));
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 4. Train drops a deleted day (B02) ----------
{
  const { ctx, page, errs } = await openPage();
  const r = await page.evaluate(async () => {
    const cd = getCurrentDay();
    if (!cd) return { skip: true };
    const name = cd.day.exercises[0] && exTitleOf ? null : null;
    const before = document.getElementById('daySelect').value;
    sbDeleteDay(cd.day.id);
    await new Promise((res) => setTimeout(res, 120));
    const sheet = document.querySelector('.ui-sheet-veil:not(.leaving) .ui-sheet button.danger');
    if (sheet) sheet.click();   // the day had logged sets: say yes
    await new Promise((res) => setTimeout(res, 450));
    const opts = [...document.querySelectorAll('#daySelect option')].map((o) => o.value);
    return { before, still: opts.includes(before), name };
  });
  ok('a deleted day is gone from Train\'s day picker (B02)', r.skip || !r.still, JSON.stringify(r));
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 5. One save at a time, Saved said (B21) ----------
{
  const { ctx, page, errs } = await openPage();
  const r = await page.evaluate(async () => {
    window._demoMode = false;
    let inFlight = 0, maxIn = 0, calls = 0;
    const real = DB.upsertProgram;
    DB.upsertProgram = () => { calls++; inFlight++; maxIn = Math.max(maxIn, inFlight); return new Promise((res) => setTimeout(() => { inFlight--; res(); }, 1500)); };
    const states = [];
    window.addEventListener('powa:program-save', (e) => states.push(e.detail.state));
    const id = sbProg().id;
    persistProgram(id, { delay: 50 });
    await new Promise((res) => setTimeout(res, 200));   // the first save is out
    persistProgram(id, { delay: 50 }); await new Promise((res) => setTimeout(res, 120));
    persistProgram(id, { delay: 50 }); await new Promise((res) => setTimeout(res, 120));
    persistProgram(id, { delay: 50 });
    await new Promise((res) => setTimeout(res, 3800));
    DB.upsertProgram = real; window._demoMode = true;
    return { calls, maxIn, last: states[states.length - 1], tick: (document.querySelector('#fullProgram .sb-save') || {}).textContent };
  });
  ok('four edits during a slow save: two saves, never two at once', r.calls === 2 && r.maxIn === 1, JSON.stringify(r));
  ok('the builder says Saved', r.last === 'saved' && r.tick === 'Saved', JSON.stringify(r));
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 6. Sheets: the ghost click is dropped, a real tap at 50 ms is taken (B04) ----------
{
  const { ctx, page, errs } = await openPage();
  const days0 = await page.evaluate(() => sbProg().weeks[_selfBuilderActiveWeek].days.length);
  await page.locator('#fullProgram .pb-week-head .ui-icon-btn').tap();
  const ghost = await page.evaluate(() => { const b = [...document.querySelectorAll('.ui-sheet button')].find((x) => /Add day/.test(x.textContent)); b.click(); return !!document.querySelector('.ui-sheet-veil:not(.leaving)'); });
  ok('a click with no press of its own in the first 400 ms is dropped (the opening tap\'s ghost)', ghost);
  // a real tap: measured in the page from the sheet's opening to the click it took
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const at = {}; await page.evaluate(() => {
    document.querySelector('#fullProgram .pb-week-head .ui-icon-btn').click();
    const sh = document.querySelector('.ui-sheet-veil:not(.leaving) .ui-sheet');
    const btn = [...sh.querySelectorAll('button')].find((x) => /Add day/.test(x.textContent));
    window.__tapAt = null;
    btn.addEventListener('click', () => { window.__tapAt = Date.now() - sh._presentAt; });
    window.__btn = btn;
  });
  // where a finger would be once the sheet has slid up (it settles by about 250 ms), then the tap at once
  await page.waitForTimeout(200);
  const at2 = await page.evaluate(() => { const r = window.__btn.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const hit = document.elementFromPoint(x, y); return { x, y, hit: hit && (hit.className || hit.tagName) + ':' + (hit.textContent || '').slice(0, 20), open: Date.now() - window.__btn.closest('.ui-sheet')._presentAt }; });
  Object.assign(at, at2);
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(80);
  const took = await page.evaluate(() => window.__tapAt);
  ok('a real tap well inside the old 400 ms is taken', took != null && took < 400 && await page.evaluate(() => sbProg().weeks[_selfBuilderActiveWeek].days.length) === days0 + 1, 'taken ' + took + ' ms after the sheet opened');
  // the brief's 50 ms: a press on the sheet then its click, 50 ms after it opened (pointer events as a finger sends them)
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const at50 = await page.evaluate(() => new Promise((res) => {
    const n0 = sbProg().weeks[_selfBuilderActiveWeek].days.length;
    document.querySelector('#fullProgram .pb-week-head .ui-icon-btn').click();
    const sh = document.querySelector('.ui-sheet-veil:not(.leaving) .ui-sheet');
    const btn = [...sh.querySelectorAll('button')].find((x) => /Add day/.test(x.textContent));
    setTimeout(() => {
      const r = btn.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10, pointerType: 'touch', isPrimary: true };
      btn.dispatchEvent(new PointerEvent('pointerdown', o));
      btn.dispatchEvent(new PointerEvent('pointerup', o));
      const ms = Date.now() - sh._presentAt;
      btn.click();
      setTimeout(() => res({ ms, added: sbProg().weeks[_selfBuilderActiveWeek].days.length === n0 + 1 }), 30);
    }, 50);
  }));
  ok('a tap with its own press 50 ms after the sheet opened is taken', at50.added, at50.ms + ' ms');
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- 7. The tip: once, then gone for this lifter ----------
{
  const { ctx, page } = await openPage();
  ok('tip shown', await page.locator('#fullProgram .sb-tip').count() === 1);
  await page.locator('#fullProgram .sb-tip-ok').tap();
  await page.evaluate(() => renderSelfBuilder());
  ok('Got it: gone, and stays gone after a redraw', await page.locator('#fullProgram .sb-tip').count() === 0);
  ok('the tip has no link (nothing leaves the app)', await page.evaluate(() => !document.querySelector('.sb-tip a')));
  await page.reload(); await page.waitForTimeout(1500);
  await openBuilder(page);
  ok('still gone after a reload', await page.locator('#fullProgram .sb-tip').count() === 0);
  await ctx.close();
}

await b.close();
console.log(`solo-builder browser: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
