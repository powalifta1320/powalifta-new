// Overview, the laptop coach's first screen (coach-lifters.js renderToday / renderFirstRun, desk-overview.css; 14 Dec 2026),
// in a real browser on coach.html?demo=1:
//   1. the demo: the title, Needs you first (pain first, the jobs' own order), one crimson (the top row's fix), every row
//      action does its thing, Today beside it agrees with the day's data, the band on top (its parts add up; 1c: the
//      default five, Customise on/off/order/reset, the choice kept over a reload, ten in two rows), the seats said
//      apart (lifters and invites), no ringed initials, lift names in their colours
//   2. a new coach (&fresh=1): Getting started with the invite link in place (Copy makes one invite, the QR shows it), one
//      crimson, the Example marked and inert
//   3. a roster of one and of three: a line per lifter, no five-number strip
//   4. the theme: Auto follows prefers-color-scheme; an explicit pick sticks; a stored 'dark' from before 14 Dec is Auto
//   5. the keyboard reaches the rows, their actions and the tabs; no sideways scroll at 1100
//   6. the demo's dates hold on every weekday (Tom's week 2 stays in week 2: two sessions never merge)
//   7. first paint from the loaded data, timed on the 20-lifter demo (budget 200 ms)
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 5020 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5020 CHROME_PATH=… node test/overview.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium, exitFor } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('overview');
const BASE = (process.env.BASE || 'http://127.0.0.1:5020').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(url, o = {}) {
  const ctx = await b.newContext({ viewport: { width: o.w || 1440, height: o.h || 900 }, serviceWorkers: 'block', colorScheme: o.scheme || 'dark' });
  if (o.time) await ctx.clock.setFixedTime(new Date(o.time));
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript((ls) => {
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
      if (!sessionStorage.getItem('ov-ls-done')) { Object.keys(ls || {}).forEach(k => localStorage.setItem(k, ls[k])); sessionStorage.setItem('ov-ls-done', '1'); }
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, o.ls || {});
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => { const h = document.getElementById('deskToday'); return h && h.querySelector('.ov'); }, null, { timeout: 30000 });
  await p.waitForTimeout(700);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
const visCrimson = (p) => p.evaluate(() => [...document.querySelectorAll('#deskToday .is-primary, #deskToday .cl-btn.red')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 0).map(e => e.innerText.trim()));

// ---------- 1. the demo ----------
{
  const p = await page('coach.html?demo=1');
  const s = await p.evaluate(() => {
    const M = CoachLifters.model({ reuse: true });
    const rows = [...document.querySelectorAll('.cl-yl .ov-row')];
    const rail = (document.querySelector('.dk-nav [data-screen="today"], .dk-nav .dk-item') || {}).innerText || '';
    return { title: document.querySelector('.ov h1').innerText.trim(), rail, keys: rows.map(r => r.dataset.job), open: M.open.slice(0, rows.length).map(it => it.key),
      firstPain: /Pain/.test(rows[0].querySelector('.ov-k').innerText), needTop: Math.round(document.querySelector('.ov-need').getBoundingClientRect().top),
      bandTop: Math.round(document.querySelector('.ov-band').getBoundingClientRect().top), team: !!document.querySelector('.ov-team'), shown: rows.length, all: M.open.length,
      tabAll: (document.querySelector('.ov-tabs .cl-tab[data-tab=""] em') || {}).innerText };
  });
  ok('demo: the page is called Overview, and so is its place on the rail', s.title === 'Overview' && /Overview/.test(await p.evaluate(() => [...document.querySelectorAll('.dk-nav button')].map(x => x.innerText + ' ' + (x.getAttribute('aria-label') || '')).join('|'))), s.title);
  ok('demo: Needs you lists the open jobs in the jobs\' own order (pain first)', s.keys.join() === s.open.join() && s.firstPain, s.keys.slice(0, 3).join(', '));
  ok('demo: Needs you shows 8, the All tab counts every open job', s.shown === 8 && Number(s.tabAll) === s.all, s.shown + ' of ' + s.all);
  ok('demo: the band on top, Needs you right under it, no second strip of the same numbers', s.bandTop < 200 && s.needTop > s.bandTop && s.needTop < 480 && !s.team, s.bandTop + ' / ' + s.needTop);
  const red = await visCrimson(p);
  ok('demo: one crimson on the screen, the top row\'s fix', red.length === 1 && await p.evaluate(() => !!document.querySelector('.cl-yl .ov-row:first-child .ov-fix.is-primary')), red.join(' | '));
  ok('demo: no ringed initials anywhere on Overview', await p.evaluate(() => !document.querySelector('.ov .cl-face[class*="ring-"], .ov .ui-av[class*="ring-"]')));
  ok('demo: lift names wear their colours', await p.evaluate(() => { const e = document.querySelector('.ov [data-lift="bench"]'); return !!e && getComputedStyle(e).color !== getComputedStyle(e.parentNode.closest('b, span:not(.ov-lift)') || document.body).color; }));
  // Today beside it: the same lists as the day's data.
  const tt = await p.evaluate(() => { const D = DeskDay.todayData(CoachLifters.model({ reuse: true }).rows).tt; const n = (k) => Number((document.querySelector('.ov-day .ov-tl.k-' + k + ' .ov-tl-n') || {}).innerText); return ['live', 'done', 'todo', 'missed'].every(k => n(k) === D[k].length); });
  ok('demo: Today beside it counts the same lifters as the day\'s data (lifting now, done, to come, missed)', tt);
  const hl = await p.evaluate(() => { const segk = [...document.querySelectorAll('.ov-band .k-health .ov-segk b')].map(b => +b.innerText); return { sum: segk.reduce((a, b) => a + b, 0), n: Store.get().athletes.length, big: +document.querySelector('.ov-band .k-health .ov-bt-n b').innerText, pain: segk[0] }; });
  ok('demo: Health\'s parts add up to the roster, the number is the pain part', hl.sum === hl.n && hl.big === hl.pain, JSON.stringify(hl));
  const seats = await p.evaluate(() => { const t = (document.querySelector('.cl-biz-p.k-seats') || {}).innerText || ''; const m = /(\d+) of (\d+) seats \((\d+) lifters?, (\d+) invites?\)/.exec(t); return { t, ok: !!m && +m[1] === +m[3] + +m[4] && +m[3] === Store.get().athletes.length }; });
  ok('demo: the seats say lifters and invites apart, and add up', seats.ok, seats.t);
  ok('demo: the sub line\'s lifter count is the roster\'s', await p.evaluate(() => new RegExp(Store.get().athletes.length + ' lifters').test(document.querySelector('.ov-head .cl-sub').innerText)));
  await shot(p, 'demo-1440-dark');
  ok('demo: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 1c. the band's library: the default five, Customise, the choice kept, ten in two rows ----------
{
  const DEF = 'health,week,stalled,prs,ending';
  const ids = (p) => p.evaluate(() => [...document.querySelectorAll('.ov-band .ov-bt')].map(t => t.dataset.tile).join(','));
  const p = await page('coach.html?demo=1');
  ok('band: the default five, in order (Roster health, Done vs due, Stalled, PRs this month, Running out)', await ids(p) === DEF, await ids(p));
  // Effort and Health still add up when the coach turns Effort on.
  await p.evaluate(() => document.querySelector('[data-ov="customise"]').click());
  await p.waitForTimeout(200);
  const dlg = await p.evaluate(() => { const d = document.querySelector('.ov-chooser[role="dialog"]'); return d ? { rows: d.querySelectorAll('.ov-ch').length, on: d.querySelectorAll('.ov-ch-sw:checked').length, groups: [...d.querySelectorAll('.ov-ch-g')].map(h => h.innerText.split(' ·')[0]).join('|'), focus: document.activeElement && document.activeElement.className } : null; });
  ok('band: Customise opens a sheet listing all 16 tiles, 5 on, by group, focus inside', !!dlg && dlg.rows === 16 && dlg.on === 5 && /Health\|Training\|Strength\|Work and meets/.test(dlg.groups) && /ov-ch-sw/.test(dlg.focus || ''), JSON.stringify(dlg));
  await p.evaluate(() => { const s = document.querySelector('.ov-ch-sw[data-id="effort"]'); s.checked = true; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(150);
  ok('band: switching a tile on adds it at the end, at once', await ids(p) === DEF + ',effort', await ids(p));
  await p.evaluate(() => { const s = document.querySelector('.ov-ch-sw[data-id="stalled"]'); s.checked = false; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.waitForTimeout(150);
  ok('band: switching one off takes it away', await ids(p) === 'health,week,prs,ending,effort', await ids(p));
  await p.evaluate(() => document.querySelector('.ov-ch-b[data-ch="up"][data-id="effort"]').click());
  await p.waitForTimeout(150);
  ok('band: up moves a tile one place left', await ids(p) === 'health,week,prs,effort,ending', await ids(p));
  const eff = await p.evaluate(() => { const t = document.querySelector('.ov-band .k-effort').innerText; const pct = +(/(\d+)%/.exec(t) || [])[1]; const m = /(\d+) of (\d+) sets/.exec(t); const n = (w) => +(new RegExp('(\\d+) ' + w).exec(t) || [])[1]; return { pct, on: m && +m[1], total: m && +m[2], easier: n('easier'), harder: n('harder') }; });
  ok('band Effort: easier + as written + harder = the sets; share = as written / sets', eff.easier + eff.on + eff.harder === eff.total && Math.round(eff.on / eff.total * 100) === eff.pct, JSON.stringify(eff));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(150);
  ok('band: Escape closes the sheet and focus goes back to Customise', await p.evaluate(() => !document.querySelector('.ov-chooser') && document.activeElement && document.activeElement.dataset.ov === 'customise'));
  await p.reload({ waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('#deskToday .ov-band'), null, { timeout: 30000 });
  await p.waitForTimeout(500);
  ok('band: a reload keeps the choice and the order', await ids(p) === 'health,week,prs,effort,ending', await ids(p));
  // Ten on: two rows of five, each row on shared lines.
  await p.evaluate(() => document.querySelector('[data-ov="customise"]').click());
  await p.waitForTimeout(150);
  for (const id of ['readiness', 'quiet', 'sleep', 'attendance', 'sets', 'missed']) {
    await p.evaluate((id) => { const s = document.querySelector('.ov-ch-sw[data-id="' + id + '"]'); if (s && !s.disabled) { s.checked = true; s.dispatchEvent(new Event('change', { bubbles: true })); } }, id);
    await p.waitForTimeout(80);
  }
  const ten = await p.evaluate(() => {
    const ts = [...document.querySelectorAll('.ov-band .ov-bt')], top = (t, s) => Math.round(t.querySelector(s).getBoundingClientRect().top);
    const rows = {}; ts.forEach(t => { const k = Math.round(t.getBoundingClientRect().top); (rows[k] = rows[k] || []).push(t); });
    const aligned = Object.values(rows).every(r => ['.ov-bt-h', '.ov-bt-f'].every(s => new Set(r.map(t => top(t, s))).size === 1));
    const off = [...document.querySelectorAll('.ov-ch-sw:not(:checked)')].every(s => s.disabled);
    return { n: ts.length, rows: Object.keys(rows).length, perRow: Object.values(rows).map(r => r.length).join('+'), aligned, off };
  });
  ok('band: ten tiles sit in two rows of five, each row\'s titles and names on one line', ten.n === 10 && ten.rows === 2 && ten.perRow === '5+5' && ten.aligned, JSON.stringify(ten));
  ok('band: at ten, the rest can\'t be switched on', ten.off);
  await shot(p, 'band-ten-chooser');
  await p.evaluate(() => document.querySelector('[data-ch="reset"]').click());
  await p.waitForTimeout(150);
  ok('band: Reset to default brings back the five', await ids(p) === DEF, await ids(p));
  // The last one on can't go: a band of none is not a choice.
  await p.evaluate(() => { ['health', 'week', 'stalled', 'prs'].forEach(id => { const s = document.querySelector('.ov-ch-sw[data-id="' + id + '"]'); s.checked = false; s.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await p.waitForTimeout(150);
  ok('band: one tile left stays, its switch can\'t go off', await ids(p) === 'ending' && await p.evaluate(() => document.querySelector('.ov-ch-sw[data-id="ending"]').disabled), await ids(p));
  ok('band: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
  const f = await page('coach.html?demo=1&fresh=1');
  ok('band: a new coach has no band and no Customise', await f.evaluate(() => !document.querySelector('.ov-band') && !document.querySelector('[data-ov="customise"]')));
  await f.context().close();
}

// ---------- 1a. more jobs than the list shows: Show all N opens the rest (lost 18 to 23 Dec: `more` was declared twice) ----------
{
  const p = await page('coach.html?demo=1');
  const st = () => p.evaluate(() => ({ open: CoachLifters.model({ reuse: true }).open.length, rows: document.querySelectorAll('.cl-yl .ov-row[data-job]:not(.is-done)').length, more: (document.querySelector('.cl-yl [data-ylmore]') || {}).innerText || '' }));
  const s0 = await st();
  ok('Needs you: with more jobs than rows, Show all says how many', s0.open > s0.rows && s0.more === 'Show all ' + s0.open, JSON.stringify(s0));
  await p.evaluate(() => { const m = document.querySelector('.cl-yl [data-ylmore]'); if (m) m.click(); });
  await p.waitForTimeout(300);
  const s1 = await st();
  ok('Needs you: Show all shows every job, and the button goes', s1.rows === s1.open && !s1.more, JSON.stringify(s1));
  await p.context().close();
}

// ---------- 1b. every kind of row action does its thing ----------
{
  const labels = [['Message', 'pain'], ['Approve', 'busy'], ['Reply', 'message'], ['Open meet day', 'meetday'], ['Apply rule', 'overshoot'], ['See the cut plan', 'weight'], ['Review', 'formcheck']];
  for (const [label, type] of labels) {
    const p = await page('coach.html?demo=1');
    await p.evaluate(() => { const b0 = document.querySelector('[data-ylmore]'); if (b0) b0.click(); });
    await p.waitForTimeout(300);
    const key = await p.evaluate((type) => { const M = CoachLifters.model({ reuse: true }); const it = M.open.find(x => x.type === type); return it ? it.key : null; }, type);
    if (!key) { ok('action ' + label + ': a ' + type + ' job is in the demo', false); await p.context().close(); continue; }
    const before = await p.evaluate(() => ({ hash: location.hash, modals: document.querySelectorAll('.dk-modal, .ui-sheet, .modal-backdrop.open, .dk-sesm, body > .vr').length }));
    const btn = p.locator('.cl-yl .ov-row[data-job="' + key + '"] .ov-fix');
    const txt = (await btn.innerText()).trim();
    await p.evaluate((k) => document.querySelector('.cl-yl .ov-row[data-job="' + k + '"] .ov-fix').click(), key);   // a DOM click: the desk's hash moves can hold Playwright's own
    await p.waitForTimeout(900);
    const after = await p.evaluate(() => ({ hash: location.hash, modals: document.querySelectorAll('.dk-modal, .ui-sheet, .modal-backdrop.open, .dk-sesm, body > .vr').length, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '), screen: typeof _dk !== 'undefined' ? _dk.screen : '', card: document.documentElement.classList.contains('ctx-card') && !!document.querySelector('.dk-ctx.is-in') }));
    // a message opens the side card with the thread (the desk's composer), everything else a toast, a sheet or a screen
    const did = after.hash !== before.hash || after.modals > before.modals || !!after.toast || after.screen !== 'today' || after.card;
    ok('action ' + txt + ' (' + type + ') does its thing', did && txt.indexOf(label.split(' ')[0]) === 0, JSON.stringify({ hash: after.hash, modals: after.modals, toast: after.toast.slice(0, 60), screen: after.screen, card: after.card }));
    if (p.errs.length) ok('action ' + txt + ': no page errors', false, p.errs.join(' | '));
    await p.context().close();
  }
}

// ---------- 2. a new coach ----------
for (const scheme of ['dark', 'light']) {
  const p = await page('coach.html?demo=1&fresh=1', { scheme });
  const f = await p.evaluate(() => ({ title: document.querySelector('.ov h1').innerText, steps: document.querySelectorAll('.ov-gs .ov-step').length, n: (document.querySelector('.ov-gs .ov-sh2 span') || {}).innerText,
    ex: !!document.querySelector('.dk-ex .dk-ex-k b') && /Example/.test(document.querySelector('.dk-ex-k').innerText), inert: document.querySelector('.dk-ex-body').hasAttribute('inert') && document.querySelector('.dk-ex-body').getAttribute('aria-hidden') === 'true',
    inv: !!document.querySelector('.ov-inv [data-ov="copy"]'), sub: document.querySelector('.ov-head .cl-sub').innerText, invites: Store.get().invites.length }));
  const red = await visCrimson(p);
  ok('[' + scheme + '] fresh: Overview, Getting started 0 of 5 with the invite link in step 1', f.title === 'Overview' && f.steps === 5 && /0 of 5/.test(f.n) && f.inv, JSON.stringify(f));
  ok('[' + scheme + '] fresh: one crimson, Add your first lifter…', red.length === 1 && /^Add your first lifter/.test(red[0]), red.join(' | '));
  ok('[' + scheme + '] fresh: the plan says its own seats (Free, 0 of 3 lifters)', /Free, 0 of 3 lifters/.test(f.sub), f.sub);
  ok('[' + scheme + '] fresh: the Example is marked and inert', f.ex && f.inv && f.inert);
  ok('[' + scheme + '] fresh: opening the page makes no invite (an invite holds a seat)', f.invites === 0);
  if (scheme === 'dark') {
    await p.click('.ov-inv [data-ov="copy"]'); await p.waitForTimeout(500);
    const c = await p.evaluate(() => ({ n: Store.get().invites.length, url: document.querySelector('.ov-inv-url').innerText, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ') }));
    ok('fresh: Copy link makes one invite and shows its link in place', c.n === 1 && /powalifta\.com\/j\/[A-Z0-9]+/.test(c.url), JSON.stringify(c));
    await p.click('.ov-inv [data-ov="qr"]'); await p.waitForTimeout(300);
    const q = await p.evaluate(() => ({ n: Store.get().invites.length, svg: !!document.querySelector('.ov-inv-qr svg') }));
    ok('fresh: Show QR code shows the same link as a code, no second invite', q.n === 1 && q.svg, JSON.stringify(q));
    ok('fresh: step 1 now reads as done and the crimson says Add a lifter…', await p.evaluate(() => document.querySelector('.ov-step').classList.contains('is-done') && /^Add a lifter/.test(document.querySelector('.ov-cta').innerText)));
    await shot(p, 'fresh-after-copy-1440-dark');
  }
  ok('[' + scheme + '] fresh: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3. a roster of one and of three ----------
for (const n of [1, 3]) {
  const p = await page('coach.html?demo=1');
  await p.evaluate((n) => { Store.update(s => { const keep = s.athletes.slice(0, n).map(a => a.id); s.athletes = s.athletes.filter(a => keep.indexOf(a.id) >= 0); s.invites = []; }); deskGo('roster'); deskGo('today'); }, n);
  await p.waitForTimeout(800);
  const r = await p.evaluate(() => ({ lines: document.querySelectorAll('.ov-few .ov-fr').length, strip: !!document.querySelector('.ov-strip'), sub: document.querySelector('.ov-head .cl-sub').innerText, need: document.querySelectorAll('.cl-yl .ov-row').length }));
  ok(n + ' lifter' + (n > 1 ? 's' : '') + ': a line each under Your team, no five-number strip', r.lines === n && !r.strip, JSON.stringify(r));
  ok(n + ' lifter' + (n > 1 ? 's' : '') + ': the head counts them', new RegExp('\\b' + n + ' lifters?\\b').test(r.sub), r.sub);
  await shot(p, 'roster-' + n + '-1440-dark');
  ok(n + ': no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 4. the theme ----------
{
  const t = async (o) => { const p = await page('coach.html?demo=1', o); const v = await p.evaluate(() => ({ th: document.documentElement.getAttribute('data-theme'), mode: deskThemeMode() })); return { p, v }; };
  let r = await t({ scheme: 'light' });
  ok('theme: nothing chosen, a light Mac gets the light desk (Auto)', r.v.th === 'light' && r.v.mode === 'auto', JSON.stringify(r.v));
  await r.p.context().close();
  r = await t({ scheme: 'dark' });
  ok('theme: nothing chosen, a dark Mac gets the dark desk', r.v.th === 'dark', JSON.stringify(r.v));
  // Preferences: Auto / Light / Dark; a pick sticks across a reload whatever the Mac says.
  await r.p.evaluate(() => deskGo('settings', { sec: 'prefs' })); await r.p.waitForTimeout(600);
  const seg = await r.p.evaluate(() => [...document.querySelectorAll('[aria-label="Theme"] .dk-seg-btn')].map(x => x.innerText + (x.getAttribute('aria-checked') === 'true' ? '*' : '')).join(','));
  ok('theme: Preferences offers Auto, Light and Dark, Auto chosen', seg === 'Auto*,Light,Dark', seg);
  await r.p.evaluate(() => { const b0 = [...document.querySelectorAll('[aria-label="Theme"] .dk-seg-btn')].find(x => x.innerText === 'Light'); b0.click(); });
  await r.p.waitForTimeout(300);
  ok('theme: picking Light turns the desk light on a dark Mac', await r.p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'light'));
  await r.p.reload({ waitUntil: 'load' }); await r.p.waitForTimeout(1500);
  ok('theme: the pick sticks after a reload', await r.p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'light' && deskThemeMode() === 'light'));
  await r.p.evaluate(() => setDeskThemeMode('auto')); await r.p.reload({ waitUntil: 'load' }); await r.p.waitForTimeout(1500);
  ok('theme: back on Auto, it follows the Mac again (dark)', await r.p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark' && deskThemeMode() === 'auto'));
  await r.p.emulateMedia({ colorScheme: 'light' }); await r.p.waitForTimeout(300);
  ok('theme: on Auto, the desk turns when the Mac does', await r.p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'light'));
  await r.p.context().close();
  r = await t({ scheme: 'light', ls: { 'powa-desk-theme': 'dark' } });
  ok('theme: a stored "dark" from before 14 Dec (written on every load, never chosen) counts as Auto', r.v.th === 'light' && r.v.mode === 'auto', JSON.stringify(r.v));
  await r.p.context().close();
  r = await t({ scheme: 'light', ls: { 'powa-desk-theme': 'dark', 'powa-desk-theme-set': '1' } });
  ok('theme: a chosen Dark stays dark on a light Mac', r.v.th === 'dark' && r.v.mode === 'dark', JSON.stringify(r.v));
  await r.p.context().close();
}

// ---------- 5. the keyboard; no sideways scroll ----------
{
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); const h1 = document.querySelector('.ov h1'); h1.tabIndex = -1; h1.focus(); });
  const seen = [];
  for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); seen.push(await p.evaluate(() => { const e = document.activeElement; return (e.className || '').toString().split(' ')[0] + ':' + (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 20); })); }
  ok('keys: Tab reaches the tabs, a row and its action', seen.some(x => /^cl-tab/.test(x)) && seen.some(x => /^ov-main/.test(x)) && seen.some(x => /^dk-btn/.test(x)), seen.join(' > '));
  await p.focus('.ov-tabs .cl-tab.on'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200);
  ok('keys: the arrows move along the tabs and pick one', await p.evaluate(() => document.activeElement.classList.contains('cl-tab') && document.activeElement.getAttribute('data-tab') === 'answer' && [...document.querySelectorAll('.cl-yl .ov-row')].every(r => r.classList.contains('k-answer') || r.classList.contains('k-busy'))));
  await p.context().close();
  for (const [w, h] of [[1100, 800], [1280, 720]]) {
    for (const url of ['coach.html?demo=1', 'coach.html?demo=1&fresh=1']) {
      const q = await page(url, { w, h });
      const x = await q.evaluate(() => { const t = document.getElementById('deskToday'); const over = [...t.querySelectorAll('.ov *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > t.getBoundingClientRect().right + 1; }).length; return { doc: document.documentElement.scrollWidth - innerWidth, host: t.scrollWidth - t.clientWidth, over }; });
      ok(w + 'x' + h + ' ' + (/fresh/.test(url) ? 'fresh' : 'demo') + ': no sideways scroll, nothing past the window', x.doc <= 0 && x.host <= 0 && x.over === 0, JSON.stringify(x));
      await q.context().close();
    }
  }
}

// ---------- 6. the demo's dates hold on every weekday ----------
for (const day of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']) {
  const p = await page('coach.html?demo=1', { time: day + 'T10:00:00' });
  const r = await p.evaluate(() => {
    const pr = Store.get().programs.find(x => x.athleteId === 'demo-a3');
    const dates = (w) => [...new Set(pr.weeks[w].days.flatMap(d => d.exercises.flatMap(e => e.sets.filter(s => s.completedAt).map(s => String(s.completedAt).slice(0, 10)))))];
    const add = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const w2 = add(pr.startsOn, 7), w3 = add(pr.startsOn, 14), t = todayISO();
    const d1 = dates(0), d2 = dates(1);
    return { today: t, inWeek2: d2.every(d => d >= w2 && d < w3), apart: !d2.some(d => d1.indexOf(d) >= 0), meetWeek: t >= w3 && t < add(w3, 7), d2: d2.join(',') };
  });
  ok('weekday ' + r.today + ': Tom\'s week 2 inside week 2, apart from week 1, the meet in week 3', r.inWeek2 && r.apart && r.meetWeek, JSON.stringify(r));
  await p.context().close();
}

// ---------- 7. first paint from the loaded data ----------
{
  const p = await page('coach.html?demo=1');
  const t = await p.evaluate(() => {
    const host = document.getElementById('deskToday'), out = [];
    for (let i = 0; i < 6; i++) { const t0 = performance.now(); CoachLifters.renderToday(host, { reuse: true }); out.push(performance.now() - t0); }
    out.shift();
    const t1 = performance.now(); CoachLifters.renderToday(host, { reuse: false }); const fresh = performance.now() - t1;
    return { median: out.sort((a, b) => a - b)[2], fresh, lifters: Store.get().athletes.length };
  });
  console.log('     paint: ' + t.median.toFixed(1) + ' ms (median of 5, rows reused), ' + t.fresh.toFixed(1) + ' ms with the rows worked out again, ' + t.lifters + ' lifters');
  ok('paint: Overview draws in under 200 ms from the loaded data on the ' + t.lifters + '-lifter demo', t.median < 200 && t.fresh < 200, t.median.toFixed(1) + ' / ' + t.fresh.toFixed(1) + ' ms');
  await p.context().close();
}

await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(exitFor(fail));
