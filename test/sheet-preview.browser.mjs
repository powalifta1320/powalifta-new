// /bring-your-spreadsheet in a real browser (13 Dec 2026): the five layouts and a messy sheet pasted through the real
// clipboard (Ctrl/Cmd+V on the page, nothing focused), a .csv and an .xlsx opened, a cell fixed in place, proof that
// no request carries what was pasted, the hand-off written for sign-up and taken by a stubbed dashboard, a 12-week
// 6-day block timed, and 1440 / 393 wide with no sideways scroll.
// Needs a server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 5003 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5003 CHROME_PATH=… NODE_PATH=… node test/sheet-preview.browser.mjs [outDir for pictures]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { needChromium } from './need.mjs';
const chromium = await needChromium('sheet-preview');
const OUT = process.argv[2] || ''; if (OUT) fs.mkdirSync(OUT, { recursive: true });
const BASE = (process.env.BASE || 'http://127.0.0.1:5003').replace(/\/$/, '');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = BASE + '/bring-your-spreadsheet.html';
const HOST = new URL(BASE).host;

// A real workbook, written with the vendored SheetJS the page reads with: a Maxes tab and the block's tab.
const sandbox = vm.createContext({ console }); sandbox.window = sandbox; sandbox.self = sandbox;
for (const f of ['import-lib-fflate.js', 'import-lib-xlsx.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
const X = sandbox.XLSX, wb = X.utils.book_new();
X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Lift', 'Max (kg)'], ['Squat', 190], ['Bench', 125]]), 'Maxes');
X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Exercise', 'Week 1', 'Week 2', 'Week 3'], ['Day 1'], ['Squat', '3x5 @7', '3x5 @7.5', '3x4 @8'], ['Bench', '4x6 72.5%', '4x5 75%', '4x4 80%'], ['Day 2'], ['Deadlift', '3x3 @8', '3x3 @8.5', '2x3 @9']]), 'Block 3');
const XLSX_BYTES = Buffer.from(X.write(wb, { type: 'array', bookType: 'xlsx' }));

// A marker no request may ever carry: it is only in what the coach pastes.
const MARK = 'Zercher7731';
const L = {
  across: ['Exercise\tWeek 1\tWeek 2\tWeek 3\tWeek 4', 'Day 1', 'Squat\t3x5 @7\t3x5 @7.5\t3x4 @8\t3x3 @8.5', 'Paused Squat\t3x4 70%\t3x4 72.5%\t3x3 75%\t2x3 77.5%', 'Day 2', 'Bench\t4x5 @7\t4x5 @7.5\t4x4 @8\t3x3 @8.5', MARK + ' squat\t3x8 @7\t3x8 @7\t3x6 @7.5\t3x6 @8'].join('\n'),
  acrossCsvAsTabs: ['Exercise\tWeek 1\tWeek 2\tWeek 3', 'Squat\t3x5 @7\t3x5 @7.5\t3x4 @8', 'Bench\t4x5 @7\t4x5 @7.5\t4x4 @8'].join('\n'),
  tables: 'Week 1\nDay 1\nExercise\tSets\tReps\tLoad\tRPE\nSquat\t3\t5\t140\t7\nLeg Press\t3\t10\t\t8\nDay 2\nExercise\tSets\tReps\tLoad\tRPE\nBench\t4\t5\t100\t7\nWeek 2\nDay 1\nExercise\tSets\tReps\tLoad\tRPE\nSquat\t3\t5\t142.5\t7.5\nLeg Press\t3\t10\t\t8\nDay 2\nExercise\tSets\tReps\tLoad\tRPE\nBench\t4\t5\t102.5\t7.5',
  lines: 'Week 1\nDay 1\nSquat 3x5 @7\nPaused squat 3x4 70%\nDay 2\nBench 4x5 @7\nWeek 2\nDay 1\nSquat 3x5 @7.5\nPaused squat 3x4 72.5%\nDay 2\nBench 4x5 @7.5',
  long: 'Week\tDay\tExercise\tSets\tReps\tLoad\tRPE\tBar\tVolume\n1\t1\tSquat\t3\t5\t140\t7\tSSB\t2100\n1\t2\tBench\t4\t5\t100\t7\t\t2000\n2\t1\tSquat\t3\t5\t142.5\t7.5\tSSB\t2137\n2\t2\tBench\t4\t5\t102.5\t7.5\t\t2050',
  messy: ['Day\tExercise\tWeek 1\tWeek 2\tNotes', 'Day 1\tSquat\t3x5 315lbs\t3x5 325 lbs\tbelt', '\tBench\t4x5 =B3*0.9\t4x6 @7,5\t', '\tLeg press\t3x8-10\t3x10\t', 'Day 2\tDeadlift\t3x3 405 lbs\t3x2 415 lbs\t', '\tNotes\tgo easy\t\t', '\tCurl\t<img src=x onerror="window.__xss=1">\t3x12\t', '\tRow\t<script>window.__xss=2</script>\t3x10\t'].join('\n')
};

const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function open(width, height, scheme) {
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: OUT ? 2 : 1, serviceWorkers: 'block', colorScheme: scheme || 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  const reqs = [];
  ctx.on('request', (r) => reqs.push({ url: r.url(), method: r.method(), body: r.postData() || '', at: Date.now() }));
  await ctx.route((u) => u.host !== HOST, (r) => r.abort('blockedbyclient'));   // the page is checked offline from everything but itself
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 300)); });
  await p.goto(PAGE, { waitUntil: 'load' }); await p.waitForTimeout(500);
  // The cookie banner is the site's own; out of the pictures' way.
  await p.evaluate(() => { const c = document.querySelector('.cc-banner, #cookieConsent, .cookie-consent'); if (c) c.remove(); });
  return { ctx, p, reqs, errs };
}
// The real clipboard: written by the browser, pasted with the keyboard on the page with nothing focused.
let realPaste = true, firstPaste = 0;
async function paste(p, text) {
  if (!firstPaste) firstPaste = Date.now();
  await p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); window.scrollTo(0, 0); });
  await p.evaluate((t) => navigator.clipboard.writeText(t), text);
  await p.locator('h1').click();
  await p.keyboard.press('ControlOrMeta+V');
  await p.waitForTimeout(350);
  const got = await p.locator('#spPaste').inputValue();
  if (got !== text.replace(/\r/g, '')) {
    realPaste = false;   // a headless build without a system clipboard: the same paste event, built by hand
    await p.evaluate((t) => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
    await p.waitForTimeout(350);
  }
}
const sum = (p) => p.locator('#spSummary').innerText();
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (p, name, full) => { if (OUT) await p.screenshot({ path: path.join(OUT, name), fullPage: !!full }); };

// ---------------------------------------------------------------- 1440: the layouts, the messy sheet, the files
{
  const { ctx, p, reqs, errs } = await open(1440, 900, 'light');
  ok('the page opens with the paste box, a file and the sample; nothing read yet', await p.locator('#spPaste').count() === 1 && await p.locator('#spOut').isHidden());
  ok('one crimson action on the page, and it is the keep button', await p.locator('.btn-primary').count() === 1 && await p.locator('#spKeepBtn.btn-primary').count() === 1);
  await shot(p, 'sp-1440-empty.png');
  const bootReqs = reqs.length;

  await paste(p, L.across);
  ok('1. exercises down, weeks across (tabs): 4 weeks, 8 days', /^Read 4 weeks, 8 days, \d+ sets\. Every cell read\.$/.test(await sum(p)), await sum(p));
  ok('   said how it was read', /one column per week/.test(await p.locator('#spHow').innerText()));
  ok('   the phone shows day 1 in Train\'s own cards', await p.frameLocator('#spPhone').locator('#todayArea .tx-card').count() === 2 && /Competition Squat/.test(await p.frameLocator('#spPhone').locator('#todayArea').innerText()));
  const dayCards = await p.locator('#spDays .sp-day').count();
  await p.locator('#spWeeks .sp-wk').nth(2).click();
  ok('   the weeks switch; week 3 squat is 3 × 4 · RPE 8', /3 × 4 · RPE 8/.test(await p.locator('#spDays').innerText()) && dayCards === 2);
  await shot(p, 'sp-1440-across.png', true);
  await paste(p, L.acrossCsvAsTabs);
  ok('2. a second sheet replaces the first: 3 weeks', /^Read 3 weeks/.test(await sum(p)), await sum(p));
  await paste(p, L.tables);
  ok('3. tables with Week and Day lines between them: 2 weeks, 4 days', /^Read 2 weeks, 4 days, 20 sets\./.test(await sum(p)), await sum(p));
  await paste(p, L.lines);
  ok('4. written lines: 2 weeks, 4 days', /^Read 2 weeks, 4 days, 20 sets\./.test(await sum(p)), await sum(p));
  await paste(p, L.long);
  ok('5. one long table with Week and Day columns: 2 weeks, 4 days', /^Read 2 weeks, 4 days, 14 sets\./.test(await sum(p)), await sum(p));
  const notes5 = await p.locator('#spNotes').innerText();
  ok('   Bar is kept as the coach\'s own column, Volume said as not brought in', /own columns on every set: Bar/.test(notes5) && /column I \(Volume\)/.test(notes5), notes5.replace(/\n/g, ' | '));

  await paste(p, L.messy);
  const s6 = await sum(p);
  ok('6. a messy sheet: read, with the cells to look at counted', /^Read 2 weeks, 4 days, \d+ sets\. \d+ cells need a look\.$/.test(s6), s6);
  const issues = await p.locator('#spIssList .sp-iss').allInnerTexts();
  ok('   the Day column with merged-looking blanks became the days', /Day column was read as days/.test(await p.locator('#spNotes').innerText()) && (await p.locator('#spDays h4').allInnerTexts()).join('|') === 'Day 1|Day 2');
  ok('   lbs read as lbs: 315 is 142.88 kg (shown as 142.88 kg in a kg view)', /142\.88 kg/.test(await p.locator('#spDays').innerText()));
  ok('   a formula string is listed with its own text, never worked out', issues.some((t) => /=B3\*0\.9/.test(t)));
  ok('   the rep range is listed', issues.some((t) => /3x8-10/.test(t)));
  ok('   the notes row is listed as left out', issues.some((t) => /notes row/i.test(t)));
  ok('   the Notes column is said as not brought in', /column E \(Notes\)/.test(await p.locator('#spNotes').innerText()));
  const fixVals = await p.locator('#spIssList .sp-fix').evaluateAll((els) => els.map((e) => e.value));
  ok('   the HTML in two cells is shown as text in its fix box', fixVals.some((v) => /<img src=x/.test(v)) && fixVals.some((v) => /<script>/.test(v)), fixVals.join(' | '));
  const xss = await p.evaluate(() => ({ x: window.__xss || 0, img: document.querySelectorAll('img[src="x"]').length, ph: (() => { const d = document.getElementById('spPhone').contentDocument; return d.querySelectorAll('img[src="x"], #todayArea script').length; })() }));
  ok('   nothing in a cell runs or renders as HTML (page and phone)', xss.x === 0 && xss.img === 0 && xss.ph === 0, JSON.stringify(xss));
  ok('   the decimal comma @7,5 reads as RPE 7.5', /RPE 7\.5/.test(await p.locator('#spDays').innerText()) || await p.evaluate(() => SheetPreview.state.read.parsed.weeks[1].days[0].exercises[1].sets[0].rpe === 7.5));
  await shot(p, 'sp-1440-messy.png', true);

  // The fix in place: Leg press 3x8-10 → 3x8.
  const before = await p.locator('#spIssList .sp-iss').count();
  const box = p.locator('#spIssList .sp-fix').filter({ has: p.locator('xpath=self::*[@value="3x8-10"]') });
  ok('   the rep range has its own box holding the original text', await box.count() === 1);
  await box.fill('3x8'); await box.press('Enter'); await p.waitForTimeout(300);
  const after = await p.locator('#spIssList .sp-iss').count();
  const legNote = await p.evaluate(() => { const ex = SheetPreview.state.read.parsed.weeks[0].days[0].exercises.find((e) => /leg press/i.test(e.exerciseName)); return ex ? [ex.sets.length, ex.sets[0].reps, ex.note || ''] : null; });
  ok('fixed in place: one fewer to look at, read as 3 × 8 with no doubt left in its note', after === before - 1 && legNote && legNote[0] === 3 && legNote[1] === 8 && !/As written/.test(legNote[2]), before + ' → ' + after + ' ' + JSON.stringify(legNote));
  ok('   the summary says it, and a screen reader hears it', /need a look|Every cell read/.test(await p.locator('#spLive').innerText()));
  await shot(p, 'sp-1440-fixed.png');

  // Files: a .csv with semicolons and decimal commas, then the workbook.
  await p.locator('#spFile').setInputFiles({ name: 'Block 4.csv', mimeType: 'text/csv', buffer: Buffer.from('Exercise;Week 1;Week 2\nDay 1;;\nSquat;3x5 72,5%;3x5 75%\nBench;4x5 @7,5;4x5 @8\n', 'utf8') });
  await p.waitForTimeout(900);
  ok('a .csv opens: 2 weeks, read from the file, named after it', /^Read 2 weeks, 2 days, 14 sets/.test(await sum(p)) && /Block 4\.csv/.test(await p.locator('#spNotes').innerText()) && await p.locator('#spName').inputValue() === 'Block 4', await sum(p));
  await p.locator('#spFile').setInputFiles({ name: 'Season.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX_BYTES });
  await p.waitForFunction(() => /Season\.xlsx/.test(document.getElementById('spNotes').innerText), null, { timeout: 8000 }).catch(() => {});
  ok('an .xlsx opens through the vendored reader; the block\'s tab is picked over Maxes', /^Read 3 weeks, 6 days/.test(await sum(p)) && /tab Block 3 of Season\.xlsx/.test(await p.locator('#spNotes').innerText()), await sum(p));
  ok('   and the other tab can be chosen', await p.locator('#spTab option').count() === 2);
  await p.locator('#spFile').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await p.waitForTimeout(200);
  ok('a file it does not read is refused in words', /isn't read here/.test(await p.locator('#spErr').innerText()));

  // No request carries the program: after boot, only the page's own static files (import-core.js, the worker, the
  // vendored readers) were fetched, and no request anywhere holds the marker or any pasted text.
  const after1 = reqs.slice(bootReqs);
  const carry = reqs.filter((r) => (r.url + ' ' + r.body).includes(MARK) || /3x8-10|=B3\*0\.9|Season|Block%204|Block 4/.test(r.url + ' ' + r.body));
  // app.js's boot on every public page asks Supabase for the public coach list (and the shop): GETs with no body, sent
  // before anything was pasted. Every other request after load is a GET of the site's own files.
  const foreign = reqs.filter((r) => new URL(r.url).host !== HOST);
  ok('the only requests off this site are the public lists app.js loads at boot (and the page count), before the first paste, GETs with no body',
    // (supabase-js retries a refused boot read later on its own; the address is fixed and carries nothing of the sheet)
    foreign.every((r) => (r.method === 'GET' && !r.body && /supabase\.co\/rest\/v1\/(profiles\?select=\*&user_type=eq\.coach|marketplace_programs\?select=category)|plausible\.io\/js\//.test(r.url) || r.method === 'POST' && r.at < firstPaste && /rpc\/list_public_coaches$/.test(r.url) && r.body.length < 40)),
    foreign.filter((r) => !(r.at < firstPaste)).map((r) => r.method + ' ' + r.url.slice(0, 90) + ' ' + r.body.slice(0, 60)).join(', ') + ' | before the paste: ' + foreign.length);
  const notStatic = after1.filter((r) => new URL(r.url).host === HOST).filter((r) => r.method !== 'GET' ||!/\.(js|css|html|woff2|png|svg|ico)(\?|$)/.test(new URL(r.url).pathname + new URL(r.url).search) || r.body);
  ok('no request carries what was pasted or opened', carry.length === 0, carry.map((r) => r.url).join(' '));
  ok('after the page loaded, every request was a GET of the site\'s own files with no body', notStatic.length === 0, after1.map((r) => r.method + ' ' + r.url.replace(BASE, '')).join(', '));
  ok('no page error', errs.length === 0, errs.join(' | '));
  ok('1440 wide: no sideways scroll', await overflow(p) <= 0, String(await overflow(p)));
  await ctx.close();
}

// ---------------------------------------------------------------- 12 weeks, 6 days: timed
{
  const { ctx, p, errs } = await open(1440, 900, 'dark');
  const ex = ['Squat', 'Bench', 'Deadlift', 'Paused bench', 'Barbell row', 'Leg press'];
  const rows = [['Exercise'].concat(Array.from({ length: 12 }, (x, i) => 'Week ' + (i + 1))).join('\t')];
  for (let d = 1; d <= 6; d++) { rows.push('Day ' + d); ex.forEach((e, k) => rows.push([e + (k > 2 ? ' ' + d : '')].concat(Array.from({ length: 12 }, (x, w) => '1x3 @8, ' + (3 + (w % 3)) + 'x5 ' + (70 + w) + '%')).join('\t'))); }
  const big = rows.join('\n');
  await p.evaluate(() => { window.__long = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: false }); } catch (e) {} });
  const t0 = Date.now();
  await paste(p, big);
  await p.waitForFunction(() => /Read 12 weeks/.test(document.getElementById('spSummary').innerText), null, { timeout: 8000 }).catch(() => {});
  const wall = Date.now() - t0;
  await p.waitForTimeout(1200);
  const m = await p.evaluate(() => ({ read: Math.round(SheetPreview.state.readMs), long: window.__long, unused: SheetPreview.state.unused }));
  ok('a 12-week, 6-day block reads: 12 weeks, 72 days', /^Read 12 weeks, 72 days, \d+ sets/.test(await sum(p)), await sum(p));
  const longest = Math.max(0, ...(m.long || []));
  ok('read and drawn without a long freeze (the longest main-thread task under 200 ms)', longest < 200, 'read ' + m.read + ' ms, paste to summary ' + wall + ' ms, long tasks ' + JSON.stringify(m.long) + ', unused check ' + (m.unused === null ? 'skipped (too big)' : 'ran'));
  console.log('     timing: read ' + m.read + ' ms; long tasks ' + JSON.stringify(m.long));
  ok('no page error (big block)', errs.length === 0, errs.join(' | '));
  await shot(p, 'sp-1440-12weeks-dark.png');
  await ctx.close();
}

// ---------------------------------------------------------------- 393: the sample, the phone, the hand-off
{
  const { ctx, p, reqs, errs } = await open(393, 852, 'dark');
  await p.locator('#spSample').click(); await p.waitForTimeout(500);
  ok('393: the sample reads: 4 weeks, 16 days, 2 cells to look at', /^Read 4 weeks, 16 days, 154 sets\. 2 cells need a look\.$/.test(await sum(p)), await sum(p));
  ok('393: no sideways scroll', await overflow(p) <= 0, String(await overflow(p)));
  await shot(p, 'sp-393-sample.png', true);
  await p.locator('#spName').fill('Spring block');
  const n0 = reqs.length;
  await p.locator('#spKeepBtn').click();
  await p.waitForURL(/index\.html#signup-coach/, { timeout: 8000 }).catch(() => {});
  ok('Start free and keep this program opens coach sign-up', /index\.html#signup-coach$/.test(p.url()), p.url());
  await p.waitForTimeout(600);
  ok('   the coach sign-up is what opens', await p.evaluate(() => { const m = document.getElementById('signupModal'); return !!m && getComputedStyle(m).display !== 'none'; }).catch(() => false));
  const raw = await p.evaluate((k) => localStorage.getItem(k), 'powa-sheet-handoff');
  ok('   the record is in this browser\'s storage when sign-up opens', !!raw && raw.length > 1000);
  await p.goto(PAGE, { waitUntil: 'load' }); await p.waitForTimeout(300);
  const rec = await p.evaluate(() => { const r = SheetHandoff.peek(); return r.ok ? { name: r.record.name, weeks: r.record.stats.weeks, sets: r.record.stats.sets, days: Math.round((r.record.expiresAt - r.record.savedAt) / 86400000), shape: Object.keys(r.record.payload.weeks[0].days[0].exercises[0].sets[1]).sort().join(',') } : r; });
  ok('   the program waits in this browser: its name, 154 sets, 7 days, the template payload\'s set shape', rec.name === 'Spring block' && rec.sets === 154 && rec.weeks === 4 && rec.days === 7 && /pct/.test(rec.shape) && /reps/.test(rec.shape) && /weight/.test(rec.shape), JSON.stringify(rec));
  ok('   keeping it sent nothing (no request holds it)', !reqs.slice(n0).some((r) => /Spring block|Squat/.test(r.url + r.body)));
  // The dashboard's side, with the save stubbed: saved once, then gone; a failed save keeps it; one saved already is not saved twice.
  const take = await p.evaluate(async () => {
    const coach = { userType: 'coach', id: 'c1' }, out = [], saved = [];
    const keepJson = localStorage.getItem(SheetHandoff.KEY);
    out.push((await SheetHandoff.take({ user: { userType: 'athlete' }, save: () => ({}) })).status);
    out.push((await SheetHandoff.take({ user: coach, demo: true, save: () => ({}) })).status);
    out.push((await SheetHandoff.take({ user: coach, templates: () => [], save: () => null })).status);
    out.push(!!localStorage.getItem(SheetHandoff.KEY));
    out.push((await SheetHandoff.take({ user: coach, templates: () => [], save: (w, name, sf, forAthlete) => { saved.push({ name, weeks: w.length, forAthlete }); return { id: 'tpl1', payload: { weeks: w } }; } })).status);
    out.push(!!localStorage.getItem(SheetHandoff.KEY));
    out.push((await SheetHandoff.take({ user: coach, templates: () => [], save: () => ({}) })).status);
    localStorage.setItem(SheetHandoff.KEY, keepJson);
    out.push((await SheetHandoff.take({ user: coach, templates: () => [{ payload: JSON.parse(JSON.stringify({ weeks: saved.length ? JSON.parse(keepJson).payload.weeks : [] })) }], save: () => { throw new Error('should not save'); } })).status);
    return { out, saved };
  });
  ok('the stubbed dashboard: skip a lifter and the demo; a failed save keeps it; saved once and cleared; nothing twice', JSON.stringify(take.out) === JSON.stringify(['skip', 'skip', 'failed', true, 'saved', false, 'none', 'already']) && take.saved.length === 1 && take.saved[0].name === 'Spring block' && take.saved[0].forAthlete === false, JSON.stringify(take));
  ok('no page error (393)', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
// ---------------------------------------------------------------- inside the iPhone app
{
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block' });
  await ctx.route((u) => u.host !== HOST, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true }; });
  const p = await ctx.newPage();
  await p.goto(PAGE, { waitUntil: 'load' }); await p.waitForTimeout(400);
  const t = await p.evaluate(() => ({ btn: document.getElementById('spKeepBtn').textContent, pricing: [...document.querySelectorAll('a[href*="pricing"]')].filter((a) => a.offsetParent).length }));
  ok('in the app: no pricing link shown, the keep button does not say free', t.pricing === 0 && !/free/i.test(t.btn), JSON.stringify(t));
  await ctx.close();
}
await b.close();
console.log('\n' + (realPaste ? 'Pasted through the real clipboard (Ctrl/Cmd+V).' : 'NOTE: this browser had no system clipboard: pastes were dispatched as paste events.'));
console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
