// The owner's coach-side decisions of 13 Dec 2026 (docs/audit-2026-12-09/DECISIONS.md), in a real browser on
// coach.html?demo=1 (the laptop desk at 1440 / 1280 / 1100, the phone in the iPhone app's layout, html.native):
//   D23  Block and Week, each a sheet: real keyboard and clipboard (type, Enter, Tab, arrows, Shift ranges, ⌘C, a
//        tab-separated paste from a spreadsheet, ⌘D fill down, Delete, ⌘Z / ⇧⌘Z, a cell that doesn't read says why in
//        place and keeps the text, Escape); the previous editor and "Change it set by set" are gone; input delay on a
//        12-week, 5-day block measured (Event Timing) and printed.
//   D24  one body size on Meets, Teams and Messages (15 px), nothing spilling at 1440, 1280, 1100.
//   D22  a template's accessories keep their kilos; the review says so.
//   D25  Undo after Approve: the program back and the request waiting again (demo; and against a stubbed server:
//        landed, not ready).
//   D14  Remove from roster asks "Let <name> keep the program you wrote?" (laptop and phone), the answer reaches the
//        server call; the standing choice in phone You and laptop Settings, saved only when it lands; nothing offered
//        before the server can do it.
//   D26  each lifter's block starts on their next training day in the review (changeable); a midweek start keeps
//        the desk's weeks right.
//   D21  no "Now" on an invite's week 1; a tab left open when the lifter joins carries the edit over.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 4960 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4960 CHROME_PATH=… node test/coach-decisions.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('coach-decisions');
const BASE = (process.env.BASE || 'http://127.0.0.1:4960').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const ONLY = process.env.ONLY || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const run = (k) => !ONLY || ONLY.split(',').includes(k);
const MOD = 'ControlOrMeta';

async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: o.theme || 'dark' }
    : { viewport: { width: o.w || 1440, height: o.h || 900 }, serviceWorkers: 'block', colorScheme: o.theme || 'dark' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([theme, phone]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme); localStorage.setItem('powa-desk-theme', theme);
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [o.theme || 'dark', phone]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length >= 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name, full) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: !!full }); };
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' || '));
const close = async (p) => { await p.context().close(); };

// A 12-week, 5-day block for Arjun (demo-a1), nothing logged: the block the sheet must type in without lag.
const BIG = () => {
  const lifts = [['squat', 'Competition'], ['bench', 'Competition'], ['other', null, 'Barbell row'], ['deadlift', 'Competition'], ['other', null, 'Leg press']];
  const weeks = [];
  for (let w = 1; w <= 12; w++) {
    const days = [];
    for (let d = 0; d < 5; d++) days.push({ id: 'd' + w + '_' + d, name: 'Day ' + (d + 1), exercises: lifts.map((l, i) => ({ id: 'e' + w + '_' + d + '_' + i, lift: l[0], variant: l[1] || undefined, exerciseName: l[2],
      sets: [0, 1, 2, 3].map(k => ({ id: 's' + w + '_' + d + '_' + i + '_' + k, weight: 100 + w * 2.5, reps: 5, rpe: 8, completed: false })) })) });
    weeks.push({ id: 'w' + w, number: w, days });
  }
  return weeks;
};
async function openEditor(p, view, weeks, aid) {
  await p.evaluate(([view, weeks, aid]) => {
    if (weeks) Store.update(s => { const pr = s.programs.find(x => x.athleteId === aid); pr.weeks = weeks; delete pr.meetDate; delete pr.startsOn; });
    deskSetPbView(view); deskGo('programs');
    document.getElementById('progAthlete').value = aid;
    DeskProgram.forLifter(aid); loadProgram();
  }, [view, weeks || null, aid || 'demo-a1']);
  await p.waitForTimeout(900);
}
const prog1 = (p) => p.evaluate(() => JSON.parse(JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a1'))));
let AID = 'demo-a1';   // the lifter cellText reads (the Block's keys run on Sarah: Arjun lifts live in the demo, his sets land mid-check)
const cellText = (p, wi, di, ei) => p.evaluate(([wi, di, ei, aid]) => { const pr = Store.get().programs.find(x => x.athleteId === aid); const ex = pr.weeks[wi].days[di].exercises[ei]; return ex ? gridCellText({ sets: ex.sets.filter(s => !s.extra) }) : null; }, [wi, di, ei, AID]);

// =====================================================================================================================
// D23: Block and Week as sheets
// =====================================================================================================================
if (run('d23')) {
  const p = await page('coach.html?demo=1');
  await openEditor(p, 'progress', BIG());
  // The old ways are gone.
  await p.evaluate(() => { const m = document.querySelector('#programArea .dp-hact .dp-more, #programArea .dp-more'); if (m) m.click(); });
  await p.waitForTimeout(300);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"], .dk-menu button')].map(x => x.innerText.trim()).join(' | '));
  ok('D23: ⋯ has no "Change it set by set" and no "Use the previous editor"', menu.length > 0 && !/set by set|previous editor/i.test(menu), menu.slice(0, 160));
  ok('D23: ⋯ keeps the rest-day piece (critical fix #1) and Save as a template', /Add a rest day/.test(menu) && /Save as a template/.test(menu));
  await p.keyboard.press('Escape');
  const q = await page('coach.html?demo=1&pb=v1');
  await openEditor(q, 'progress');
  ok('D23: ?pb=v1 no longer brings the previous editor back', await q.evaluate(() => !!document.querySelector('#programArea .bs-t') && !document.querySelector('#programArea .dk-pbtools')));
  await close(q);

  AID = 'demo-a2'; await openEditor(p, 'progress', BIG(), 'demo-a2');
  // ---- Block: type in place (15 Dec, third pass: the Block is the Week's cells across the weeks, one value a cell)
  const C = (r, wk, col) => `#programArea .bs-t tbody tr.bs-row >> nth=${r} >> input.dp-cell[data-wk="${wk}"][data-col="${col}"]`;
  // A week past the sheet's edge is hidden whole since 7188095 (18 Dec): the coach brings it in with its tab in the strip,
  // then picks the cell.
  const pick = async (r, wk, col) => {
    const out = await p.evaluate((w) => getComputedStyle(document.querySelector('#programArea .bs-t th.bs-wk[data-c="' + w + '"]')).visibility === 'hidden', wk);
    if (out) { await p.click(`#programArea .dp-wk[data-wi="${wk}"]`); await p.waitForTimeout(450); }
    await p.click(C(r, wk, col));
  };
  const act = () => p.evaluate(() => { const a = document.activeElement; const tr = a && a.closest('tr.bs-row'); return a && tr ? { r: [...document.querySelectorAll('#programArea .bs-t tbody tr.bs-row')].indexOf(tr), wk: a.getAttribute('data-wk'), col: a.getAttribute('data-col'), v: a.value, bad: a.classList.contains('is-bad'), inv: a.getAttribute('aria-invalid') } : null; });
  await pick(0, 0, 'n');
  await p.keyboard.type('3');
  ok('D23 Block: typing on a picked cell replaces its value (type to replace)', (await act()).v === '3');
  await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  ok('D23 Block: Enter writes the cell, through the Week sheet\'s own parsers', /^3x5 /.test(await cellText(p, 0, 0, 0)), await cellText(p, 0, 0, 0));
  const a1 = await act();
  ok('D23 Block: Enter moves down a row', a1 && a1.r === 1 && a1.wk === '0' && a1.col === 'n', JSON.stringify(a1));
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowUp');
  const a2 = await act();
  ok('D23 Block: arrows move between cells', a2 && a2.r === 0 && a2.col === 'e' && a2.wk === '0', JSON.stringify(a2));
  await p.keyboard.press('Tab');
  ok('D23 Block: Tab moves right', (await act()).col === 'l');
  const was0 = await cellText(p, 0, 0, 0);
  await p.keyboard.type('999'); await p.keyboard.press('Escape');
  ok('D23 Block: Escape leaves the cell as it was', (await cellText(p, 0, 0, 0)) === was0 && (await act()).v !== '999');
  await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Shift+Tab');
  await p.keyboard.type('three'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  const bad = await act();
  ok('D23 Block: a cell that can\'t be read keeps the typed text, marked, and says why', bad.bad && bad.v === 'three' && bad.inv === 'true', JSON.stringify(bad));
  await shot(p, 'after-d23-block-why');
  await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(150);
  ok('D23 Block: nothing lost on blur: the unread text is still there', await p.evaluate(() => [...document.querySelectorAll('#programArea .bs input.dp-cell.is-bad')].some(i => i.value === 'three')));
  await pick(0, 0, 'r'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');

  // ---- Block: → and Tab carry on into a week past the sheet's edge (stuck at the last one in view from 18 to 23 Dec)
  const lastIn = await p.evaluate(() => [...document.querySelectorAll('#programArea .bs-t th.bs-wk')].filter(h => getComputedStyle(h).visibility !== 'hidden').map(h => +h.dataset.c).pop());
  for (const key of ['ArrowRight', 'Tab']) {
    await pick(2, lastIn, 'l'); await p.keyboard.press(key); await p.waitForTimeout(400);
    const e = await p.evaluate(() => { const a = document.activeElement, td = a.closest('td'); return { wk: a.dataset.wk, col: a.dataset.col, seen: !!td && getComputedStyle(td).visibility !== 'hidden' && getComputedStyle(a).opacity !== '0' }; });
    ok('D23 Block: ' + key + ' from the last week in view goes into the next, brought into view', e.wk === String(lastIn + 1) && e.col === 'n' && e.seen, JSON.stringify([lastIn, e]));
    await pick(4, 0, 'n'); await p.waitForTimeout(400);
  }

  // ---- Block: Shift range, ⌘C, paste a tab-separated range from a spreadsheet, ⌘D fill down, Delete, undo, redo
  await pick(0, 0, 'n');
  await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowDown');
  ok('D23 Block: Shift with the arrows picks a range (2 × 2)', await p.evaluate(() => document.querySelectorAll('#programArea .bs input.dp-cell.is-in').length === 4));
  await p.keyboard.press(MOD + '+c');
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  ok('D23 Block: ⌘C copies the range as tab-separated text (2 rows × 2 cells)', clip.split('\n').length === 2 && clip.split('\n').every(l => l.split('\t').length === 2 && l.split('\t').every(Boolean)), JSON.stringify(clip));
  await p.evaluate(() => navigator.clipboard.writeText('5\t6\n4\t7\n'));
  await pick(2, 4, 'n');
  await p.keyboard.press(MOD + '+v');
  await p.waitForTimeout(300);
  const pasted = [await cellText(p, 4, 0, 2), await cellText(p, 4, 0, 3)];
  ok('D23 Block: a tab-separated range pasted from Sheets/Excel fills the cells from the picked one', /^5x6 /.test(pasted[0]) && /^4x7 /.test(pasted[1]), pasted.join('|'));
  const undoN = await p.evaluate(() => (_dk.pbUndo || []).length);
  // 120, not 150: since f6501bc (18 Dec) a load past 1.6x a main lift's max asks first, and Sarah's bench max is 84.
  await pick(0, 6, 'l');
  await p.keyboard.type('120'); await p.keyboard.press('Enter'); await p.waitForTimeout(150); await p.keyboard.press('ArrowUp');
  const undoN2 = await p.evaluate(() => (_dk.pbUndo || []).length);
  await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowDown');
  await p.keyboard.press(MOD + '+d');
  await p.waitForTimeout(400);
  const filled = [await cellText(p, 6, 0, 0), await cellText(p, 6, 0, 1), await cellText(p, 6, 0, 2), await cellText(p, 6, 0, 3)];
  ok('D23 Block: ⌘D fills the range down from its top row', filled.every(x => /120kg/.test(x)), filled.join('|'));
  ok('D23 Block: a fill is one undo', await p.evaluate(() => (_dk.pbUndo || []).length) === undoN2 + 1, undoN + ' / ' + undoN2);
  await p.keyboard.press('Delete');
  await p.waitForTimeout(400);
  const cleared = [await cellText(p, 6, 0, 1), await cellText(p, 6, 0, 3)];
  ok('D23 Block: Delete clears the picked cells (sets and reps stay)', cleared.every(x => !/120kg/.test(x) && /^4x5/.test(x)), JSON.stringify(cleared));
  await p.keyboard.press(MOD + '+z');
  await p.waitForTimeout(300);
  ok('D23 Block: ⌘Z brings the cleared cells back', /120kg/.test(await cellText(p, 6, 0, 1)));
  await p.keyboard.press(MOD + '+z');
  await p.waitForTimeout(300);
  ok('D23 Block: ⌘Z again undoes the fill (the row below has its own again)', !/120kg/.test(await cellText(p, 6, 0, 1)) && /120kg/.test(await cellText(p, 6, 0, 0)), (await cellText(p, 6, 0, 0)) + ' / ' + (await cellText(p, 6, 0, 1)));
  await p.keyboard.press(MOD + '+Shift+z');
  await p.waitForTimeout(300);
  ok('D23 Block: ⇧⌘Z redoes it', /120kg/.test(await cellText(p, 6, 0, 1)));
  // ⌘R fills right, Progress a step a week (15 Dec, third pass)
  await pick(1, 2, 'l'); await p.keyboard.type('120'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  await pick(1, 2, 'l'); await p.keyboard.press(MOD + '+r'); await p.waitForTimeout(500);
  ok('D23 Block: ⌘R fills right into every week after', /120kg/.test(await cellText(p, 3, 0, 1)) && /120kg/.test(await cellText(p, 11, 0, 1)), (await cellText(p, 3, 0, 1)) + ' / ' + (await cellText(p, 11, 0, 1)));
  // 50 undo steps, on Sarah (Arjun is lifting live in the demo: his sets land while the coach types; see the report)
  await openEditor(p, 'progress', BIG(), 'demo-a2');
  await pick(4, 8, 'n');
  const cellA2 = () => p.evaluate(() => { const ex = Store.get().programs.find(x => x.athleteId === 'demo-a2').weeks[8].days[0].exercises[4]; return gridCellText({ sets: ex.sets.filter(s => !s.extra) }); });
  const before50 = await cellA2();
  const u0 = await p.evaluate(() => (_dk.pbUndo || []).length);
  const seq = [];
  for (let i = 0; i < 52; i++) { await p.keyboard.type(String(i % 9 + 1)); await p.keyboard.press('Enter'); await p.keyboard.press('ArrowUp'); seq.push(await cellA2()); }
  const missed = seq.map((v, i) => new RegExp('^' + (i % 9 + 1) + 'x5 ').test(v) ? null : i + ':' + v).filter(Boolean);
  if (missed.length) console.log('     edits that did not land as typed:', JSON.stringify(missed));
  const u1 = await p.evaluate(() => (_dk.pbUndo || []).length);
  console.log('     undo entries before / after 52 edits:', u0, u1);
  for (let i = 0; i < 52; i++) { await p.keyboard.press(MOD + '+z'); await p.waitForTimeout(40); }
  await p.waitForTimeout(200);
  console.log('     undo entries after 52 undos:', await p.evaluate(() => (_dk.pbUndo || []).length));
  ok('D23 Block: at least 50 cell edits undo one by one, back to how it was', (await cellA2()) === before50, (await cellA2()) + ' vs ' + before50);

  AID = 'demo-a1';
  // ---- input delay on the 12 × 5 block (Event Timing: processing of each keydown)
  await openEditor(p, 'progress', BIG());
  const lat = async (view) => {
    await p.evaluate(() => { window._et = []; window._etObs && window._etObs.disconnect(); window._etObs = new PerformanceObserver((l) => l.getEntries().forEach(e => { if (e.name === 'keydown') window._et.push(e.processingEnd - e.processingStart); })); window._etObs.observe({ type: 'event', durationThreshold: 16, buffered: false }); });
    const keys = [];
    if (view === 'progress') await p.click('#programArea .bs-t input.dp-cell[data-col="l"] >> nth=13'); else await p.click('input.dp-cell[data-col="l"] >> nth=3');
    for (const ch of '4x5 @8') { const t0 = Date.now(); await p.keyboard.press(ch === ' ' ? 'Space' : ch); keys.push(Date.now() - t0); }
    await p.keyboard.press('Enter');
    for (const ch of '160') await p.keyboard.press(ch);
    await p.keyboard.press('Tab');
    await p.waitForTimeout(400);
    const et = (await p.evaluate(() => window._et)).map(x => Math.round(x)).sort((a, c) => a - c);
    return et;
  };
  const etB = await lat('progress');
  console.log('     12-week x 5-day block, Block sheet: keydown processing (ms, sorted, keys over 16 ms of total duration only):', JSON.stringify(etB));
  ok('D23 perf: the Block sheet\'s worst keystroke takes under 50 ms of work on a 12-week, 5-day block', etB.length === 0 || etB[etB.length - 1] < 50, 'worst ' + (etB[etB.length - 1] || 0) + ' ms');
  await openEditor(p, 'sessions');
  const etW = await lat('sessions');
  console.log('     12-week x 5-day block, Week sheet: keydown processing (ms):', JSON.stringify(etW));
  ok('D23 perf: the Week sheet\'s worst keystroke under 50 ms of work', etW.length === 0 || etW[etW.length - 1] < 50, 'worst ' + (etW[etW.length - 1] || 0) + ' ms');

  // ---- Week: the same keys
  await openEditor(p, 'sessions', BIG());
  const wkv = (col, n) => p.evaluate(([col, n]) => { const i = document.querySelectorAll('input.dp-cell[data-col="' + col + '"]')[n]; return i ? i.value : null; }, [col, n]);
  await p.click('input.dp-cell[data-col="r"] >> nth=0');
  await p.keyboard.type('6');
  await p.keyboard.press('Enter');
  ok('D23 Week: a cell takes what is typed over its value, Enter writes it', (await prog1(p)).weeks[0].days[0].exercises[0].sets.every(s => s.reps === 6));
  await p.keyboard.press('ArrowUp');
  ok('D23 Week: ↑ moves up the column', await p.evaluate(() => { const a = document.activeElement; return a.matches('input.dp-cell[data-col="r"]') && a === document.querySelectorAll('input.dp-cell[data-col="r"]')[0]; }));
  await p.keyboard.press('ArrowRight');
  ok('D23 Week: → moves to the next cell when the value is all picked', await p.evaluate(() => document.activeElement.getAttribute('data-col') === 'e'));
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
  ok('D23 Week: ← moves back along the row', await p.evaluate(() => document.activeElement.getAttribute('data-col') === 'n'));
  // a bad value says why in place and keeps the text
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
  await p.keyboard.type('hard');
  await p.keyboard.press('Enter');
  const wbad = await p.evaluate(() => { const a = document.querySelector('input.dp-cell.is-bad'); const w = a && a.parentNode.querySelector('.dp-why'); return { v: a && a.value, why: w && w.innerText }; });
  ok('D23 Week: an RPE that doesn\'t read keeps the text and says why in place', wbad.v === 'hard' && !!wbad.why, JSON.stringify(wbad));
  await shot(p, 'after-d23-week-why');
  await p.keyboard.press('Escape');
  // range, copy, paste, fill down, delete, undo
  await p.click('input.dp-cell[data-col="e"] >> nth=0');
  await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowRight');
  ok('D23 Week: Shift with the arrows picks a range', await p.evaluate(() => document.querySelectorAll('input.dp-cell.is-in').length === 4));
  await p.keyboard.press(MOD + '+c');
  const wclip = await p.evaluate(() => navigator.clipboard.readText());
  ok('D23 Week: ⌘C copies it tab-separated', /\t/.test(wclip) && wclip.split('\n').length === 2, JSON.stringify(wclip));
  await p.evaluate(() => navigator.clipboard.writeText('7\t150\n7.5\t155\n8\t160'));
  await p.click('input.dp-cell[data-col="e"] >> nth=2');
  await p.keyboard.press(MOD + '+v');
  await p.waitForTimeout(300);
  const wp = await prog1(p);
  const ex = (d, e) => wp.weeks[0].days[d].exercises[e];
  const got = [ex(0, 2).sets[0].rpe, ex(0, 2).sets[0].weight, ex(0, 3).sets[0].rpe, ex(0, 3).sets[0].weight, ex(0, 4).sets[0].rpe, ex(0, 4).sets[0].weight];
  ok('D23 Week: a tab-separated paste fills RPE and Load down three rows', got.join('|') === '7|150|7.5|155|8|160', got.join('|'));
  const wUndo = await p.evaluate(() => (_dk.pbUndo || []).length);
  await p.click('input.dp-cell[data-col="l"] >> nth=2');
  await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowDown');
  await p.keyboard.press(MOD + '+d');
  await p.waitForTimeout(300);
  const wf = await prog1(p);
  ok('D23 Week: ⌘D fills the range down from its top cell', [2, 3, 4].every(e => wf.weeks[0].days[0].exercises[e].sets[0].weight === 150), [2, 3, 4].map(e => wf.weeks[0].days[0].exercises[e].sets[0].weight).join('|'));
  ok('D23 Week: the fill is one undo', await p.evaluate(() => (_dk.pbUndo || []).length) === wUndo + 1);
  await p.keyboard.press('Delete');
  await p.waitForTimeout(300);
  const wd = await prog1(p);
  ok('D23 Week: Delete clears the picked loads', [2, 3, 4].every(e => !(Number(wd.weeks[0].days[0].exercises[e].sets[0].weight) > 0)), [2, 3, 4].map(e => wd.weeks[0].days[0].exercises[e].sets[0].weight).join('|'));
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press(MOD + '+z');
  await p.waitForTimeout(300);
  ok('D23 Week: ⌘Z brings the loads back', (await prog1(p)).weeks[0].days[0].exercises[3].sets[0].weight === 150);
  await shot(p, 'after-d23-week-sheet');
  ok('D23: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await close(p);
}

// =====================================================================================================================
// D24: one body size on the desk
// =====================================================================================================================
if (run('d24')) {
  for (const w of [1440, 1280, 1100]) for (const theme of ['dark', 'light']) {
    const p = await page('coach.html?demo=1', { w, theme });
    for (const s of ['meets', 'teams', 'messages']) {
      await p.evaluate(s => deskGo(s), s); await p.waitForTimeout(600);
      const r = await p.evaluate((s) => {
        const pane = [...document.querySelectorAll('[data-pane]')].find(x => !x.classList.contains('hidden') && x.offsetParent);
        const sel = { meets: '.md-meet-meta, .md-meet-season', teams: '.ds-tlist-note, .dp-sub, .dp-rest', messages: '.dk-msg-prev' }[s];
        const els = [...pane.querySelectorAll(sel)].filter(e => e.offsetParent);
        return { sizes: [...new Set(els.map(e => getComputedStyle(e).fontSize))], n: els.length, sx: document.documentElement.scrollWidth > innerWidth + 1 };
      }, s);
      ok('D24 ' + s + ' at ' + w + ' ' + theme + ': body text 15 px, no sideways scroll', r.n > 0 && r.sizes.length === 1 && r.sizes[0] === '15px' && !r.sx, JSON.stringify(r));
    }
    await close(p);
  }
}

// =====================================================================================================================
// D22: accessories as written
// =====================================================================================================================
if (run('d22')) {
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => {
    const S = (w, r, rpe) => ({ weight: w, reps: r, rpe, completed: false });
    Store.update(s => { s.programTemplates.push({ id: 'tpl-acc', coachId: Store.get().programTemplates[0].coachId, name: 'Acc test', payload: { reference1RMs: { squat: 200, bench: 140, deadlift: 240 },
      weeks: [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', variant: 'Competition', sets: [S(160, 5, 8)] }, { lift: 'bench', variant: 'Close-grip', sets: [S(100, 6, 8)] }, { lift: 'other', exerciseName: 'DB row', sets: [S(32, 10, 8), S(32, 10, 8)] }] }] }] } }); });
    applyTemplateToLifters(Store.get().programTemplates.find(t => t.id === 'tpl-acc'), ['demo-a2']);
  });
  await p.waitForTimeout(800);
  const lead = await p.evaluate(() => (document.querySelector('.tf-modal') || {}).innerText || '');
  ok('D22: the review says accessories keep the kilos as written, in one line', /Accessories keep the kilos you wrote/.test(lead), (lead.match(/Accessories[^\n]*/) || [''])[0]);
  ok('D22: the review lists the squat and the close-grip as worked out, not the row', /Squat: 160 kg/.test(lead) && /Close-grip bench|Close-Grip bench|Close grip bench/i.test(lead) && !/DB row:/.test(lead), lead.replace(/\n+/g, ' / ').slice(0, 300));
  await shot(p, 'after-d22-review');
  await p.evaluate(() => { const go = document.querySelector('.tf-modal .is-primary'); go.click(); });
  await p.waitForTimeout(800);
  const pr = await p.evaluate(() => Store.get().programs.find(x => x.athleteId === 'demo-a2'));
  const exs = pr.weeks[0].days[0].exercises;
  ok('D22: sent: the squat is fitted to Sarah\'s max, the row keeps 32 kg on both sets', exs[0].sets[0].weight !== 160 && exs[2].sets.every(s => s.weight === 32), exs.map(e => e.sets[0].weight).join('|'));
  ok('D22: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await close(p);
}

// =====================================================================================================================
// D25: Undo re-opens the request
// =====================================================================================================================
if (run('d25')) {
  const p = await page('coach.html?demo=1');
  const before = await p.evaluate(() => JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a4').weeks));
  await p.evaluate(() => [...document.querySelectorAll('button')].find(b => /^Approve/.test(b.textContent.trim())).click());
  await p.waitForTimeout(600);
  ok('D25: Approve says what it did, with Undo', /Approved\./.test(await toastText(p)) && await p.evaluate(() => !!document.querySelector('.toast .ta-btn')));
  await p.evaluate(() => document.querySelector('.toast .ta-btn').click());
  await p.waitForTimeout(500);
  const st = await p.evaluate(() => Store.get().scheduleRequests.find(r => r.athleteId === 'demo-a4'));
  ok('D25 (demo): Undo puts the request back to waiting', st.status === 'pending' && !st.decidedAt);
  ok('D25 (demo): and the program back as it was', before === await p.evaluate(() => JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a4').weeks)));
  ok('D25 (demo): the toast says both, truthfully', /back as it was, and the request is waiting for you again/.test(await toastText(p)), await toastText(p));
  ok('D25: the Approve job is back in the list', await p.evaluate(() => [...document.querySelectorAll('button')].some(b => /^Approve/.test(b.textContent.trim()))));
  // Against a stubbed server: landed, then not ready.
  for (const mode of ['landed', 'notReady', 'offline']) {
    const r = await p.evaluate(async (mode) => {
      const req = Object.assign({}, Store.get().scheduleRequests.find(r => r.athleteId === 'demo-a4'), { id: 'srv-1', local: false, status: 'approved', decidedAt: new Date().toISOString() });
      const calls = [];
      const keep = { demo: window._demoMode, save: window.saveProgramNow, re: DB.reopenScheduleRequest, push: DB.sendPush };
      window._demoMode = false;
      window.saveProgramNow = async (p) => { calls.push('save:' + p.id); return mode === 'offline' ? { ok: false, queued: true } : { ok: true }; };
      DB.reopenScheduleRequest = async (id) => { calls.push('reopen:' + id); if (mode === 'notReady') return { ok: false, notReady: true }; if (mode === 'offline') return { ok: false, error: new Error('fetch') }; return { ok: true, request: Object.assign({}, req, { status: 'pending', decidedAt: null }) }; };
      DB.sendPush = async (x) => { calls.push('push:' + x.title); };
      const progId = Store.get().programs.find(x => x.athleteId === 'demo-a4').id;
      const weeks0 = JSON.parse(JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a4').weeks));
      await BusyWeek.reopen(req, progId, weeks0, Promise.resolve({ ok: true }));
      const out = { calls, status: Store.get().scheduleRequests.find(r => r.athleteId === 'demo-a4').status, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' ') };
      window._demoMode = keep.demo; window.saveProgramNow = keep.save; DB.reopenScheduleRequest = keep.re; DB.sendPush = keep.push;
      return out;
    }, mode);
    if (mode === 'landed') ok('D25 (server): the program saves and the request re-opens; the lifter is told the coach is still deciding', r.calls.some(c => c.startsWith('save:')) && r.calls.includes('reopen:srv-1') && r.calls.some(c => /still deciding/.test(c)) && r.status === 'pending' && /waiting for you again/.test(r.toast), JSON.stringify(r));
    if (mode === 'notReady') ok('D25 (server, before row 110): the program goes back, the request is said to stay approved', /stays approved \(re-opening it needs the latest server update\)/.test(r.toast), r.toast);
    if (mode === 'offline') ok('D25 (offline): kept on this device, the request couldn\'t be re-opened: both said', /on this device/.test(r.toast) && /couldn’t be re-opened/.test(r.toast), r.toast);
  }
  ok('D25: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await close(p);
}

// =====================================================================================================================
// D14: the coach decides what a leaving lifter keeps
// =====================================================================================================================
if (run('d14')) {
  const p = await page('coach.html?demo=1');
  // Against a stubbed server: the answer reaches coach_release_lifter.
  for (const pick of ['keep', 'drop']) {
    await p.evaluate(() => { window._relCalls = []; window._keepDemo = window._demoMode; window._demoMode = false; _leaver = { ready: true, keep: true }; DB.releaseLifter = async (id, keep) => { window._relCalls.push([id, keep]); }; });
    const done = p.evaluate(() => removeAthleteFromRoster('demo-a3', 'Tom Boyle'));
    await p.waitForTimeout(500);
    const ask = await p.evaluate(() => (document.querySelector('.ui-sheet') || {}).innerText || '');
    if (pick === 'keep') ok('D14 laptop: the remove ask carries "Let Tom keep the program you wrote?" Keep it / Don\'t keep it', /Let Tom keep the program you wrote\?/.test(ask) && /Keep it/.test(ask) && /Don’t keep it/.test(ask), ask.replace(/\n+/g, ' / '));
    if (pick === 'drop') { await p.evaluate(() => [...document.querySelectorAll('.rm-keep-seg button')][1].click()); await p.waitForTimeout(100); }
    const sub = await p.evaluate(() => document.querySelector('.ui-sheet-ask').innerText);
    if (pick === 'drop') ok('D14 laptop: Don\'t keep it changes the words: their logs stay theirs', /Your program leaves Tom’s account. Everything they logged stays theirs/.test(sub), sub);
    await p.evaluate(() => [...document.querySelectorAll('.ui-sheet button.danger')][0].click());
    await done;
    const calls = await p.evaluate(() => window._relCalls);
    ok('D14 laptop: ' + pick + ': the server is asked with the coach\'s answer', calls.length === 1 && calls[0][0] === 'demo-a3' && calls[0][1] === (pick === 'keep'), JSON.stringify(calls));
    ok('D14 laptop: ' + pick + ': the toast says what happened', pick === 'keep' ? /keeps your program/.test(await toastText(p)) : /Your program left their account; what they logged stays theirs/.test(await toastText(p)), await toastText(p));
    await p.evaluate(() => { window._demoMode = window._keepDemo; });
    await p.reload(); await p.waitForTimeout(1500);
  }
  // Before the migration: nothing offered.
  await p.evaluate(() => { window._demoMode = false; _leaver = { ready: false, keep: true }; DB.releaseLifter = async () => {}; });
  p.evaluate(() => removeAthleteFromRoster('demo-a3', 'Tom Boyle'));
  await p.waitForTimeout(500);
  ok('D14: before row 110 the ask is as before (no choice)', await p.evaluate(() => !document.querySelector('.rm-keep-seg') && /including the program you wrote/.test(document.querySelector('.ui-sheet-ask').innerText)));
  await p.keyboard.press('Escape');
  await p.evaluate(() => { window._demoMode = true; _leaver = null; });
  // The standing choice on the laptop.
  await p.evaluate(() => deskGo('settings', { sec: 'athletes' })); await p.waitForTimeout(600);
  ok('D14 laptop Settings: "When a lifter leaves" with They keep it / Remove it', /When a lifter leaves/.test(await p.evaluate(() => (document.querySelector('.dk-leaver-row') || {}).innerText || '')));
  await p.evaluate(() => [...document.querySelectorAll('.dk-leaver-seg button')][1].click()); await p.waitForTimeout(200);
  ok('D14 laptop Settings: picking Remove it saves it (demo: this device) and says so', await p.evaluate(() => localStorage.getItem('powa-demo-leaver-keeps') === 'off') && /Saved/.test(await toastText(p)));
  await shot(p, 'after-d14-settings-saved');
  await p.evaluate(() => { window._demoMode = false; _leaver = { ready: true, keep: false }; DB.setLeaverKeeps = async () => ({ ok: false, error: new Error('fetch') }); deskGo('settings', { sec: 'athletes' }); });
  await p.waitForTimeout(500);
  await p.evaluate(() => [...document.querySelectorAll('.dk-leaver-seg button')][0].click()); await p.waitForTimeout(200);
  ok('D14 laptop Settings: a save that didn\'t land says Not saved and the pick goes back', /Not saved/.test(await toastText(p)) && await p.evaluate(() => [...document.querySelectorAll('.dk-leaver-seg button')][1].classList.contains('on') && _leaver.keep === false));
  ok('D14: no page errors (laptop)', p.errs.length === 0, p.errs.join(' | '));
  await close(p);
  // The phone.
  for (const theme of ['dark', 'light']) {
    const ph = await page('coach.html?demo=1', { phone: true, theme });
    await ph.evaluate(() => openRemoveLifterSheet('demo-a2', 'Sarah Kim')); await ph.waitForTimeout(600);
    const t = await ph.evaluate(() => (document.querySelector('.rm-sheet') || {}).innerText || '');
    ok('[' + theme + '] D14 phone: the remove sheet asks about the program; its way out says Cancel', /Let Sarah keep the program you wrote\?/.test(t) && /Cancel/.test(t) && !/Keep Sarah/.test(t), t.replace(/\n+/g, ' / '));
    const al = await ph.evaluate(() => { const s = document.querySelector('.rm-keep-seg'), go = document.querySelector('.rm-go'); const a = s.getBoundingClientRect(), b = go.getBoundingClientRect(); return { l: Math.round(a.left - b.left), r: Math.round(a.right - b.right), h: Math.round(s.querySelector('button').getBoundingClientRect().height) }; });
    ok('[' + theme + '] D14 phone: the pair sits on the red button\'s edges, 44 pt tall', al.l === 0 && al.r === 0 && al.h >= 44, JSON.stringify(al));
    await shot(ph, 'after-d14-phone-remove-' + theme);
    await ph.keyboard.press('Escape'); await ph.waitForTimeout(300);
    await ph.evaluate(() => document.getElementById('tab-you').click()); await ph.waitForTimeout(1200);
    ok('[' + theme + '] D14 phone You: the "When a lifter leaves" row', /When a lifter leaves\s*They keep it/.test(await ph.evaluate(() => (document.getElementById('youLeaver') || {}).innerText || '')));
    await ph.evaluate(() => document.getElementById('youLeaver').click()); await ph.waitForTimeout(700);
    await ph.evaluate(() => [...document.querySelectorAll('.rm-keep-sheet .rm-keep-seg button')][1].click()); await ph.waitForTimeout(300);
    ok('[' + theme + '] D14 phone: picking Remove it saves and says Saved; the row follows', /Saved/.test(await ph.evaluate(() => document.querySelector('.rm-keep-status').innerText)) && /Remove it/.test(await ph.evaluate(() => document.querySelector('#youLeaver').innerText)));
    await shot(ph, 'after-d14-phone-setting-' + theme);
    ok('[' + theme + '] D14: no page errors (phone)', ph.errs.length === 0, ph.errs.join(' | '));
    await close(ph);
  }
}

// =====================================================================================================================
// D26 + D21
// =====================================================================================================================
if (run('d26')) {
  const p = await page('coach.html?demo=1');
  const want = await p.evaluate(() => ({ nina: nextTrainingDayISO(['Mon', 'Wed', 'Fri'], todayISO()), mon: nextMondayISO(todayISO()) }));
  await p.evaluate(() => applyTemplateToLifters(Store.get().programTemplates[0], ['demo-a4', 'demo-a2']));
  await p.waitForTimeout(800);
  const starts = await p.evaluate(() => [...document.querySelectorAll('.tf-modal .rb-who')].map(c => ({ v: c.querySelector('.tf-start-in').value, why: c.querySelector('.tf-start-why').innerText })));
  ok('D26: Nina starts on her next training day (her intake: Mon, Wed, Fri)', starts[0] && starts[0].v === want.nina && /next training day \(Mon, Wed, Fri\)/.test(starts[0].why), JSON.stringify(starts[0]));
  ok('D26: Sarah (no training days yet) on the coming Monday, and it says why', starts[1] && starts[1].v === want.mon && /coming Monday/.test(starts[1].why), JSON.stringify(starts[1]));
  const al = await p.evaluate(() => { const c = document.querySelector('.tf-modal .rb-who'); const s = c.querySelector('.tf-start').getBoundingClientRect(), t = c.querySelector('.rb-tops').getBoundingClientRect(); return Math.round(s.left - t.left); });
  ok('D26: the start sits on the card\'s text edge', al === 0, al + ' px');
  await p.evaluate(() => { const i = document.querySelectorAll('.tf-modal .tf-start-in')[0]; i.value = '2027-01-06'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  ok('D26: a date the coach picks says so', /the day you picked/.test(await p.evaluate(() => document.querySelector('.tf-modal .tf-start-why').innerText)));
  await shot(p, 'after-d26-review');
  await p.evaluate(() => document.querySelector('.tf-modal .is-primary').click());
  await p.waitForTimeout(800);
  const sent = await p.evaluate(() => ({ nina: Store.get().programs.find(x => x.athleteId === 'demo-a4').startsOn, sarah: Store.get().programs.find(x => x.athleteId === 'demo-a2').startsOn }));
  ok('D26: each block is sent with its own start', sent.nina === '2027-01-06' && sent.sarah === want.mon, JSON.stringify(sent));
  // Midweek start: the desk's weeks (dkPbStarts / dkPbNow) with a stubbed today.
  const mw = await p.evaluate(() => {
    const real = window.todayISO;
    const pr = Store.get().programs.find(x => x.athleteId === 'demo-a4');
    pr.startsOn = '2026-12-16'; pr.weeks.forEach(w => w.days.forEach(d => d.exercises.forEach(e => e.sets.forEach(s => { s.completed = false; delete s.completedAt; }))));
    const out = {};
    window.todayISO = () => '2026-12-17'; out.thu = dkPbNow(pr, dkPbStarts(pr)).now; out.starts = dkPbStarts(pr).slice(0, 2);
    window.todayISO = () => '2026-12-21'; out.nextMonBehind = dkPbNow(pr, dkPbStarts(pr)).now;
    pr.weeks[0].days.forEach(d => d.exercises.forEach(e => e.sets.forEach(s => { s.completed = true; s.completedAt = '2026-12-18T18:00:00Z'; })));
    out.nextMonDone = dkPbNow(pr, dkPbStarts(pr)).now;
    window.todayISO = () => '2026-12-15'; pr.weeks[0].days.forEach(d => d.exercises.forEach(e => e.sets.forEach(s => { s.completed = false; delete s.completedAt; }))); out.tueBefore = dkPbNow(pr, dkPbStarts(pr)).now;
    window.todayISO = real;
    return out;
  });
  ok('D26 week maths on the desk: a Wednesday start is week 1 that week (Monday weeks)', mw.thu === 0 && mw.starts[0] === '2026-12-14' && mw.starts[1] === '2026-12-21', JSON.stringify(mw));
  ok('D26 week maths: on the next Monday with week 1 not finished, the desk still says week 1', mw.nextMonBehind === 0, JSON.stringify(mw));
  ok('D26 week maths: week 1 finished: the next Monday is week 2', mw.nextMonDone === 1, JSON.stringify(mw));
  ok('D26 week maths: the Tuesday before a Wednesday start: week 1 is this week', mw.tueBefore === 0, JSON.stringify(mw));
  // D21: an invite's week 1 has no "Now".
  await p.evaluate(() => { const code = (Store.get().invites || []).find(i => /DEMO42/.test(i.code)); deskSetPbView('progress'); deskGo('programs'); openInviteProgram('DEMO42'); });
  await p.waitForTimeout(900);
  const nowB = await p.evaluate(() => ({ aid: document.getElementById('progAthlete').value, now: [...document.querySelectorAll('#programArea .bs-wk-s.is-now, #programArea .bg-wk-st.is-now, #programArea .dp-bs-w.is-now, #programArea .is-now .bg-wk-st, #programArea .dp-phead .dp-wk.is-now')].map(x => x.innerText) }));
  ok('D21: the laptop editor shows no "Now / This week" on an invite\'s week 1 (Block)', /^invite:/.test(nowB.aid) && nowB.now.length === 0, JSON.stringify(nowB));
  await p.evaluate(() => { deskSetPbView('sessions'); loadProgram(); }); await p.waitForTimeout(600);
  ok('D21: nor in the Week view', await p.evaluate(() => !/This week|\bNow\b/.test([...document.querySelectorAll('#programArea .dp-bs-w, #programArea .dp-wkst, #programArea .dp-week-head, #programArea .dp-phead .dp-wks')].map(x => x.innerText).join(' '))));
  // D21: a tab left open when the lifter joins: the refused save carries the edit to their program.
  const moved = await p.evaluate(async () => {
    const draft = Store.get().programs.find(x => x.athleteId === 'invite:DEMO42');
    const keep = { demo: window._demoMode, list: DB.listInviteDrafts, reload: window.reloadRoster, save: window.saveProgramNow, seen: DB.inviteProgramSeen };
    window._demoMode = false;
    const calls = [];
    DB.listInviteDrafts = async () => ({ ready: true, drafts: [], landed: [{ code: 'DEMO42', athleteId: 'new-lifter', programId: 'p-landed', lifterName: 'Jordan', name: draft.name }] });
    DB.inviteProgramSeen = async (c) => { calls.push('seen:' + c); };
    window.reloadRoster = async () => { Store.update(s => { s.athletes.push({ id: 'new-lifter', name: 'Jordan Reyes', coachId: user.id }); s.programs.push({ id: 'p-landed', athleteId: 'new-lifter', coachId: user.id, name: draft.name, weeks: JSON.parse(JSON.stringify(draft.weeks)).slice(0, 1), rev: 1 }); }); return true; };
    window.saveProgramNow = async (pr) => { calls.push('save:' + pr.id + ':' + pr.weeks.length); return { ok: true }; };
    draft.weeks.push(JSON.parse(JSON.stringify(draft.weeks[0])));   // the coach's newer edit (one more week) that the refused save carried
    const e = new Error('The invite is no longer open'); e.inviteGone = true;
    const r = await _programSaveFailed(draft, e);
    const out = { r, calls, landedWeeks: Store.get().programs.find(x => x.id === 'p-landed').weeks.length, draftGone: !Store.get().programs.some(x => x.athleteId === 'invite:DEMO42'), toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' ') };
    window._demoMode = keep.demo; DB.listInviteDrafts = keep.list; window.reloadRoster = keep.reload; window.saveProgramNow = keep.save; DB.inviteProgramSeen = keep.seen;
    return out;
  });
  ok('D21: a tab left open when the lifter joins: the edit goes onto their program, saved, and it says so', moved.r && moved.r.moved && moved.calls.some(c => /^save:p-landed:/.test(c)) && moved.draftGone && /joined while you were writing: the program is theirs now, with your latest edit/.test(moved.toast), JSON.stringify(moved));
  ok('D26/D21: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await close(p);
}

console.log(`\ncoach-decisions: ${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
