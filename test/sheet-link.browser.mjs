#!/usr/bin/env node
// "From a Google Sheets link" on the coach dashboard (coach.html, the laptop): the link goes to /api/sheet once, and the
// workbook that comes back takes the file import's own road (its tabs, its reader, the "Check the program" grid).
// /api/sheet is mocked by a route: neither Google nor the live site is ever asked. The real-coach runs load the demo
// roster and switch _demoMode off before the import opens; Supabase is refused, and nothing is saved.
//   BASE=http://127.0.0.1:<port> node test/sheet-link.browser.mjs       (SHOTS=dir for pictures)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { needChromium } from './need.mjs';
const chromium = await needChromium('sheet-link');
const BASE = (process.env.BASE || 'http://127.0.0.1:4750').replace(/\/$/, ''), HOST = new URL(BASE).host;
const SHOTS = process.env.SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LINK = 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?gid=7#gid=7';

// Real workbooks, written with the vendored SheetJS the page reads with.
const box = vm.createContext({ console }); box.window = box; box.self = box;
for (const f of ['import-lib-fflate.js', 'import-lib-xlsx.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), box, { filename: f });
const X = box.XLSX;
const book = (tabs) => { const wb = X.utils.book_new(); tabs.forEach(([n, rows]) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), n)); return Buffer.from(X.write(wb, { type: 'array', bookType: 'xlsx' })); };
const EVIL = '<img src=x onerror="window.__xss=1">Row';
const BLOCK = [['Exercise', 'Week 1', 'Week 2'], ['Day 1'], ['Squat', '1x3 @8, 3x5 75%', '1x2 @8.5, 3x4 78%'], [EVIL, '3x8 @8', '3x8 @8'], ['Day 2'], ['Bench', '4x5 @7', '4x5 @7.5']];
const ONE = book([['Block 4', BLOCK]]), MANY = book([[EVIL.slice(0, 31).replace(/[\\/?*[\]:]/g, ''), BLOCK], ['Maxes', [['Lift', 'Max'], ['Squat', 190]]], ['Old', BLOCK]]), EMPTY = book([['Sheet1', []]]);
const xlsx = (b) => ({ status: 200, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: b });
const err = (status, error) => ({ status, contentType: 'application/json', body: JSON.stringify({ error }) });

const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else fail++; console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  (' + String(x).slice(0, 200) + ')' : '')); };

async function open(o = {}) {
  const theme = o.theme || 'dark';
  const ctx = await b.newContext({ viewport: { width: o.w || 1000, height: o.h || 650 }, serviceWorkers: 'block', colorScheme: theme });
  const net = { api: [], google: 0, writes: 0, answers: o.answers || [] };
  await ctx.route((u) => u.host !== HOST, (r) => { const q = r.request(); if (/google/.test(new URL(q.url()).host) && !/^fonts\./.test(new URL(q.url()).host)) net.google++; if (q.method() !== 'GET' && /supabase/.test(q.url()) && !/rpc\/coach_roster_state/.test(q.url())) {   // that one is the desk's own read, once _demoMode is off
      net.writes++; net.last = q.method() + ' ' + q.url().replace(/\?.*/, ''); } return r.abort('blockedbyclient'); });
  await ctx.route(/\/api\/sheet$/, async (r) => {
    net.api.push({ method: r.request().method(), body: r.request().postData(), url: r.request().url() });
    const a = net.answers.shift(); if (!a) return r.abort('failed');
    if (a.wait) await new Promise((z) => setTimeout(z, a.wait));
    return r.fulfill(a).catch(() => {});
  });
  await ctx.addInitScript((theme) => { try { localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme); localStorage.setItem('powa-desk-theme', theme); ['desk', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1')); localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden'); } catch (e) { /* none */ } }, theme);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.net = net; p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(BASE + '/coach.html?demo=1#programs', { waitUntil: 'load' });
  await p.waitForFunction(() => typeof Store !== 'undefined' && (Store.get().athletes || []).length && typeof openSheetImport === 'function');
  await p.waitForTimeout(900);
  if (!o.demo) await p.evaluate(() => { window._demoMode = false; });
  await p.evaluate((a) => openSheetImport(a), o.athlete || null);
  await p.waitForSelector('.imp-sheet .pp-pick.is-link'); await p.waitForTimeout(450);
  return p;
}
const send = async (p, link, where = '.imp-sheet') => { await p.fill(where + ' .imp-link input', link); await p.keyboard.press('Enter'); };
const title = (p) => p.evaluate(() => { const h = [...document.querySelectorAll('.im-h, .pp-h')].pop(); return h ? h.textContent : ''; });
const body = (p) => p.evaluate(() => { const s = [...document.querySelectorAll('.im-sheet, .pp-sheet')].pop(); return s ? s.innerText : ''; });
const until = (p, t) => p.waitForFunction((t) => { const h = [...document.querySelectorAll('.im-h, .pp-h')].pop(); return h && h.textContent === t; }, t).then(() => true, () => false);
const shot = async (p, n) => { if (SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
// Nothing sticks out of the dialog, no two buttons overlap, one crimson action at most.
const tidy = async (p, n) => {
  const r = await p.evaluate(() => {
    const s = [...document.querySelectorAll('.im-sheet, .pp-sheet, .imp-sheet')].pop(), sr = s.getBoundingClientRect(), out = [];
    const vis = [...s.querySelectorAll('button, input, textarea, p, b')].filter((e) => e.offsetParent && getComputedStyle(e).position !== 'absolute');
    vis.forEach((e) => { const q = e.getBoundingClientRect(); if (q.left < sr.left - 1 || q.right > sr.right + 1) out.push('out: ' + e.textContent.slice(0, 30)); });
    const bs = vis.filter((e) => /BUTTON|INPUT/.test(e.tagName) && !e.closest('.imp-acts, .im-foot'));
    bs.forEach((a, i) => bs.slice(i + 1).forEach((c) => { const x = a.getBoundingClientRect(), y = c.getBoundingClientRect(); if (!a.contains(c) && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) out.push('overlap: ' + a.textContent + ' / ' + c.textContent); }));
    if (sr.bottom > innerHeight + 1 || sr.top < -1) out.push('taller than the window');
    return { out, red: vis.filter((e) => e.classList.contains('btn-primary')).length };
  });
  ok(n + ': nothing clipped or overlapping, one crimson action at most', !r.out.length && r.red <= 1, r.out.join(' | ') + ' red ' + r.red);
};

// ---- the real coach's import: one tab → the same check a file gets
{
  const p = await open({ answers: [xlsx(ONE)] });
  await tidy(p, 'Bring a program in at 1000x650'); await shot(p, 'item3-entry-1000-dark');
  await send(p, LINK);
  ok('one tab: straight to Check the program', await until(p, 'Check the program'), await title(p));
  ok('one tab: asked once, by POST, with the id alone', p.net.api.length === 1 && p.net.api[0].method === 'POST' && p.net.api[0].body === '{"id":"1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"}' && !/1Bxi/.test(p.net.api[0].url), JSON.stringify(p.net.api));
  const vals = await p.evaluate(() => [...document.querySelectorAll('.pp-sheet input, .pp-sheet textarea')].map((i) => i.value).join(' | '));
  ok('one tab: the cells are the sheet\'s', /3x5 75%/.test(vals) && /4x5 @7\.5/.test(vals), vals);
  ok('one tab: named after its tab', /Block 4/.test(vals), vals);
  ok('a cell with HTML in it stays text', !(await p.evaluate(() => window.__xss || document.querySelector('.pp-sheet img[src="x"]'))));
  ok('nothing written, Google never asked', p.net.writes === 0 && p.net.google === 0, JSON.stringify([p.net.writes, p.net.google, p.net.last]));
  await tidy(p, 'the check'); await shot(p, 'item3-check-1000-dark');
  ok('no page errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
}
// ---- several tabs: pick one, the first is the default
{
  const p = await open({ answers: [xlsx(MANY)] });
  await send(p, LINK); await until(p, 'Which tab?');
  const t = await body(p);
  ok('several tabs: each is listed', /3 tabs/.test(t) && /Maxes/.test(t) && /Old/.test(t), t);
  ok('a tab name with HTML in it stays text', !(await p.evaluate(() => window.__xss || document.querySelector('.im-sheet .ui-list img'))));
  await tidy(p, 'the tabs'); await shot(p, 'item3-tabs-1000-dark');
  await p.click('.im-foot .btn-primary');
  ok('several tabs: the red button reads the first', await until(p, 'Check the program'), await title(p));
  await p.context().close();
  const q = await open({ answers: [xlsx(MANY)], athlete: 'demo-a1' });
  await send(q, LINK); await until(q, 'Which tab?'); await q.click('.im-sheet .ui-list >> text=Old');
  ok('several tabs: another tab can be picked', await until(q, 'Check the program') && /Old/.test(await q.evaluate(() => [...document.querySelectorAll('.pp-sheet input')].map((i) => i.value).join('|'))));
  await q.context().close();
}
// ---- what can go wrong
{
  const p = await open({ answers: [err(403, 'private'), xlsx(ONE)] });
  await send(p, LINK);
  ok('private: said, with how to share it', await until(p, 'That sheet is private') && /Anyone with the link can view/.test(await body(p)), await body(p));
  await tidy(p, 'private'); await shot(p, 'item3-private-1000-dark');
  await p.click('.im-foot >> text=Try again');
  ok('private: Try again reads the same link once it is shared', await until(p, 'Check the program') && p.net.api.length === 2 && p.net.api[0].body === p.net.api[1].body);
  await p.context().close();
}
{
  const p = await open({ answers: [xlsx(ONE)] });
  for (const [bad, re] of [['https://example.com/?u=' + LINK, /isn't a Google Sheets link/], ['https://drive.google.com/file/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74/view', /Google Drive/], ['', /Paste the sheet's link first/]]) {
    await send(p, bad, await p.locator('.im-sheet').count() ? '.im-sheet' : '.imp-sheet');
    await p.waitForSelector('.im-sheet .imp-link-err'); await p.waitForTimeout(500);   // a sheet swallows clicks (Enter's too) for its first 400 ms
    ok('not a sheet (' + (bad.slice(0, 26) || 'nothing') + '): said under the box, link kept', re.test(await p.textContent('.im-sheet .imp-link-err')) && await p.inputValue('.im-sheet .imp-link input') === bad);
  }
  await send(p, 'https://example.com/a', '.im-sheet'); await p.waitForTimeout(300);
  ok('not a sheet: nothing was asked', p.net.api.length === 0);
  await tidy(p, 'not a sheet'); await shot(p, 'item3-notalink-1000-dark');
  await send(p, LINK, '.im-sheet');
  ok('a good link from there reads', await until(p, 'Check the program')); await p.context().close();
}
for (const [name, a, t, retry] of [['an empty sheet', xlsx(EMPTY), 'That sheet is empty', true], ['no such sheet', err(404, 'missing'), 'No sheet at that link', true], ['Google slow', err(504, 'slow'), 'Google took too long', true], ['Google\'s own error', err(502, 'upstream'), 'Google didn\'t send the sheet', true],
  ['too big', err(413, 'big'), 'That sheet is too big', false], ['too many', err(429, 'busy'), 'Too many sheets this hour', false], ['no network', null, 'Couldn\'t reach the sheet', true], ['a page in its place', { status: 200, contentType: 'text/html', body: '<html>hi</html>' }, 'Couldn\'t reach the sheet', true]]) {
  const p = await open({ answers: a ? [a] : [] });
  await send(p, LINK);
  const got = await until(p, t), again = await p.locator('.im-foot >> text=Try again').count();
  ok(name + ': "' + t + '"' + (retry ? ' and Try again' : ', no retry'), got && !!again === retry, await title(p));
  await p.click('.im-foot >> text=Use another link'); await p.waitForTimeout(350);
  ok(name + ': Use another link keeps the link', await p.inputValue('.im-sheet .imp-link input') === LINK);
  await p.context().close();
}
{
  // Cancel while it reads: a late answer changes nothing
  const p = await open({ answers: [Object.assign({ wait: 1200 }, xlsx(ONE))] });
  await send(p, LINK); await until(p, 'Reading your sheet'); await shot(p, 'item3-reading-1000-dark');
  await p.click('.im-foot >> text=Cancel'); await p.waitForTimeout(1600);
  ok('Cancel: back at the link, the late answer is ignored', (await title(p)) === 'Bring a program in' && await p.locator('.pp-sheet').count() === 0, await title(p));
  ok('Cancel: no page errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
}
{
  // The page's own limit: Google never answers and neither does the function
  const p = await open({ answers: [Object.assign({ wait: 60000 }, xlsx(ONE))] });
  await p.clock.install(); await send(p, LINK); await until(p, 'Reading your sheet');
  await p.clock.runFor(20500);
  ok('no answer in 20 s: said, with Try again', await until(p, 'Google took too long')); await p.context().close();
}
// ---- the demo: a built-in sheet, nothing fetched, nothing written
{
  const p = await open({ demo: true });
  const was = await p.evaluate(() => JSON.stringify([Store.get().programs, Store.get().programTemplates]));
  await tidy(p, 'the demo'); await shot(p, 'item3-entry-demo-1000-dark');
  await send(p, LINK); await until(p, 'Which tab?');
  await p.click('.im-foot .btn-primary');
  ok('demo: the sample sheet reaches the check', await until(p, 'Check the program'), await title(p));
  ok('demo: nothing fetched, nothing written', p.net.api.length === 0 && p.net.google === 0 && p.net.writes === 0 && was === await p.evaluate(() => JSON.stringify([Store.get().programs, Store.get().programTemplates])));
  ok('demo: no page errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
}
// ---- the other sizes and the light theme
for (const [w, h, theme] of [[1000, 650, 'light'], [1280, 800, 'dark'], [1280, 800, 'light'], [1440, 900, 'dark'], [1440, 900, 'light']]) {
  const p = await open({ w, h, theme, answers: [xlsx(MANY), err(403, 'private')] }), tag = w + '-' + theme;
  await tidy(p, 'entry ' + tag); await shot(p, 'item3-entry-' + tag);
  await send(p, LINK); await until(p, 'Which tab?'); await tidy(p, 'tabs ' + tag); await shot(p, 'item3-tabs-' + tag);
  await p.click('.im-back'); await p.waitForTimeout(350); await tidy(p, 'intake ' + tag); await shot(p, 'item3-intake-' + tag);
  await send(p, LINK, '.im-sheet'); await until(p, 'That sheet is private'); await tidy(p, 'private ' + tag); await shot(p, 'item3-private-' + tag);
  await p.context().close();
}
// ---- the phone keeps what it had (the laptop's feature)
{
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await ctx.route((u) => u.host !== HOST, (r) => r.abort());
  await p.goto(BASE + '/coach.html?demo=1'); await p.waitForFunction(() => typeof openSheetImport === 'function' && (Store.get().athletes || []).length); await p.waitForTimeout(600);
  await p.evaluate(() => openSheetImport(null)); await p.waitForSelector('.imp-sheet .pp-pick');
  ok('the phone: no link box', await p.locator('.imp-link').count() === 0); await ctx.close();
}
await b.close();
console.log('sheet-link: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
