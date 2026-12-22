// The laptop's rows (22 Dec 2026): Settings, Club, a template in the builder, and several lifters at once in Programs.
// Every screen in its states, and in each: no control over another, no control or text outside its card, no cut words,
// a row's right end on one line, one crimson at most, nothing cut by the window. Then what the screens do: a template's
// edits land in the template (and a save that fails says so), Copy this week forward writes only empty weeks and undoes,
// Send says who got it, and a block the server refused is never announced.
// Viewports 1000 x 650 (the owner's window), 1280 x 800, 1440 x 900 and 1920 x 1080, dark and light. SHOTS=dir saves pictures.
//   BASE=http://127.0.0.1:4483 CHROME_PATH=... node test/desk-rows2.browser.mjs     (ONLY=club, VIEWS=1000x650:dark)
import { needChromium, exitFor } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('desk-rows2');
const BASE = (process.env.BASE || 'http://127.0.0.1:4483').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const VIEWS = (process.env.VIEWS || '1000x650:dark,1000x650:light,1280x800:dark,1280x800:light,1440x900:dark,1440x900:light,1920x1080:dark,1920x1080:light').split(',').map(v => { const [wh, th] = v.split(':'); const [w, h] = wh.split('x').map(Number); return { w, h, th }; });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; if (!cond || process.env.VERBOSE || !/^\d/.test(name)) console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(url, o) {
  const ctx = await b.newContext({ viewport: { width: o.w, height: o.h }, serviceWorkers: 'block', colorScheme: o.th });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => { p.net.push(r.request().method() + ' ' + r.request().url().slice(0, 90)); return r.abort('blockedbyclient'); });
  await ctx.addInitScript((th) => {
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-desk-theme', th);
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, o.th);
  const p = await ctx.newPage();
  p.net = []; p.errs = [];
  p.setDefaultTimeout(6000);
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 200)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForTimeout(1100);
  return p;
}

function audit() {
  const W = innerWidth, H = innerHeight, out = [];
  const say = (k, t) => out.push(k + ': ' + t);
  const LAYER = '.dk-menu, .dk-veil, .ui-sheet-veil, .modal-backdrop.open, .toast, .dk-tip';
  const name = (e) => e.tagName.toLowerCase() + '.' + String(e.className && e.className.baseVal === undefined ? e.className : '').trim().split(/\s+/).slice(0, 2).join('.') + '"' + (e.getAttribute('aria-label') || e.innerText || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"';
  const shown = (e) => { let a = e; while (a && a !== document.documentElement) { const c = getComputedStyle(a); if (a.hidden || c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) === 0) return false; a = a.parentElement; } const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const vis = (e) => { let r = e.getBoundingClientRect(), x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom, a = e.parentElement; while (a && a !== document.documentElement) { const c = getComputedStyle(a); if (/(hidden|auto|scroll|clip)/.test(c.overflowX + c.overflowY)) { const q = a.getBoundingClientRect(); x0 = Math.max(x0, q.left); y0 = Math.max(y0, q.top); x1 = Math.min(x1, q.right); y1 = Math.min(y1, q.bottom); } if (c.position === 'fixed') break; a = a.parentElement; } x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1); return x1 - x0 > 1 && y1 - y0 > 1 ? { left: x0, top: y0, right: x1, bottom: y1 } : null; };
  const pane = [...document.querySelectorAll('[data-pane]')].find(x => !x.classList.contains('hidden') && shown(x));
  const top = [...document.querySelectorAll('.dk-veil, .ui-sheet-veil, .modal-backdrop.open')].filter(shown).pop();
  const scope = top || pane;
  if (!scope) return ['no screen'];
  // a control over another (a menu, a dialog and the docked foot are layers of their own)
  const foot = (e) => e.closest('.po-batch, .ui-sheet-acts, .dk-modal-actions');
  const C = [...scope.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')].filter(shown).map(e => ({ e, r: vis(e) })).filter(x => x.r);
  for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) {
    const A = C[i], B = C[j];
    if (A.e.contains(B.e) || B.e.contains(A.e) || foot(A.e) !== foot(B.e) || A.e.closest(LAYER) !== B.e.closest(LAYER)) continue;
    if (A.e.closest('.bs-scroll') || B.e.closest('.bs-scroll')) continue;   // the sheet's cells: programs-states checks them
    const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (ix > 1 && iy > 1) say('overlap', name(A.e) + ' x ' + name(B.e));
    else if (iy > 8 && ix > -4 && ix <= 1 && !A.e.closest('.dk-seg, .ui-seg, .ui-stepper, .dp-wks, .dp-weeks, .pg-find') && !B.e.closest('.dk-seg, .ui-seg, .ui-stepper, .dp-wks, .dp-weeks, .pg-find') && !A.e.matches('.po-main') && !B.e.matches('.po-main') && !A.e.closest('.dp-week') && !B.e.closest('.dp-week')) say('touch', name(A.e) + ' and ' + name(B.e) + ' are ' + Math.round(-ix) + ' px apart');
  }
  // words cut, or outside what holds them; text over text
  const T = [...scope.querySelectorAll('*')].filter(e => ![...e.childNodes].every(n => n.nodeType !== 3 || !n.textContent.trim()) && shown(e) && vis(e) && !e.closest('.bs-scroll, .dp-week'));
  T.forEach(e => {
    const cs = getComputedStyle(e);
    if (/(hidden|clip)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1 && !e.matches('input, textarea') && !(e.title || e.closest('[title], [data-tip]'))) say('cut', name(e) + ' ' + e.scrollWidth + ' > ' + e.clientWidth);
    if (/(hidden|clip)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 3 && cs.webkitLineClamp !== 'none') say('cut', name(e) + ' loses a line');
  });
  const rects = T.map(e => { const g = document.createRange(); const n = [...e.childNodes].find(x => x.nodeType === 3 && x.textContent.trim()); g.selectNodeContents(n); const q = g.getClientRects(); const v = vis(e); return { e, q: [...q].filter(x => v && x.top >= v.top - 2 && x.bottom <= v.bottom + 2) }; });
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const A = rects[i], B = rects[j]; if (A.e.contains(B.e) || B.e.contains(A.e) || foot(A.e) !== foot(B.e) || A.e.closest(LAYER) !== B.e.closest(LAYER)) continue;
    if (A.q.some(x => B.q.some(y => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 5))) say('text', name(A.e) + ' over ' + name(B.e));
  }
  // rows: every row's right end on one line, buttons one height
  [['.dk-set-row', '.dk-btn, .dk-seg, .dk-set-end'], ['.club-dir-row', '.cd-act'], ['.cb-t tbody tr', '.is-key'], ['.chl-desk .chl-row', '.chl-val'], ['.po-list.is-wide .po-row', ':scope > .po-act:not(.is-open)']].forEach(([row, end]) => {
    const R = [...scope.querySelectorAll(row)].filter(shown).map(r => { const k = [...r.querySelectorAll(end)].filter(shown).pop(); return k && !r.querySelector('.dk-set-more') ? { r, k } : null; }).filter(Boolean);
    const xs = R.map(x => Math.round(x.k.getBoundingClientRect().right)), hs = R.filter(x => x.k.matches('button')).map(x => Math.round(x.k.getBoundingClientRect().height));
    if (xs.length && Math.max(...xs) - Math.min(...xs) > 1) say('edge', row + ' right ends ' + [...new Set(xs)].join('/'));
    if (hs.length && Math.max(...hs) - Math.min(...hs) > 1) say('height', row + ' buttons ' + [...new Set(hs)].join('/'));
    R.forEach(x => { const a = x.r.getBoundingClientRect(), q = x.k.getBoundingClientRect(); if (Math.abs(a.top + a.height / 2 - q.top - q.height / 2) > 2) say('centre', name(x.k) + ' off its row by ' + Math.round(a.top + a.height / 2 - q.top - q.height / 2)); });
  });
  // Programs' rows: a cell's words never run up to the next cell's
  scope.querySelectorAll('.po-row').forEach(row => { if (!shown(row)) return; const q = [...row.querySelectorAll('.po-t, .po-bn, .po-tw, .po-nx, .po-out, :scope > .po-act:not(.is-open)')].filter(shown).map(e => { const g = document.createRange(); g.selectNodeContents(e); const t = e.matches('.po-act') ? e.getBoundingClientRect() : g.getBoundingClientRect(); return { e, l: t.left, r: t.right }; }); for (let i = 1; i < q.length; i++) if (q[i].l - q[i - 1].r < 8) say('cells', name(q[i - 1].e) + ' and ' + name(q[i].e) + ' are ' + Math.round(q[i].l - q[i - 1].r) + ' px apart'); });
  // a template's exercises: a line breaks between names, never inside one
  scope.querySelectorAll('.po-row.is-prog .po-rs').forEach(e => { const n = e.firstChild; if (!shown(e) || !n || e.closest('[data-group="starters"]')) return; n.textContent.split(/, | (?=\+)/).reduce((at, x) => { const i = n.textContent.indexOf(x, at), g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + x.length); if (x.length <= 26 && new Set([...g.getClientRects()].map(t => Math.round(t.top))).size > 1) say('split', x); return i + x.length; }, 0); });
  // a pick dialog: whole rows at rest, its list scrolls inside, its buttons in view
  scope.querySelectorAll('.ds-pick').forEach(d => { const L = d.querySelector('.ds-pick-list'), a = d.querySelector('.dk-modal-actions').getBoundingClientRect(), t = d.getBoundingClientRect(); if (shown(L)) { const b = L.getBoundingClientRect().bottom; [...L.children].forEach(x => { const q = x.getBoundingClientRect(); if (q.top < b - 1 && q.bottom > b + 1) say('half', name(x)); }); } if (a.bottom > Math.min(innerHeight, t.bottom) + 1 || d.scrollHeight > d.clientHeight + 1) say('dialog', 'its buttons are out of view'); if ([...d.querySelectorAll('.ds-pick-row input')].length && ![...d.querySelectorAll('.ds-pick-row input')].some(x => !x.disabled)) say('dialog', 'a list nobody can be picked from'); });
  // one crimson at most; no filled pill as a row's button
  const red = [...scope.querySelectorAll('button, a')].filter(e => shown(e) && vis(e) && !e.disabled && /220, 38, 55|196, 26, 44/.test(getComputedStyle(e).backgroundImage + getComputedStyle(e).backgroundColor));
  if (red.length > 1) say('crimson', red.map(name).join(' + '));
  scope.querySelectorAll('.dk-set-row > .dk-btn, .club-dir-row .cd-act').forEach(e => { if (shown(e) && parseFloat(getComputedStyle(e).borderTopLeftRadius) > 14) say('pill', name(e)); });
  // layers whole in the window; no sideways scroll
  document.querySelectorAll('.dk-menu, .dk-modal, .ui-sheet, .toast').forEach(e => { if (!shown(e)) return; const r = e.getBoundingClientRect(); if (r.left < 0 || r.top < 0 || r.right > W + 1 || r.bottom > H + 1) say('window', name(e) + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); });
  scope.querySelectorAll('.dk-tsplit-main, #programArea').forEach(e => { if (e.scrollWidth > e.clientWidth + 2) say('sideways', name(e) + ' ' + e.scrollWidth + ' > ' + e.clientWidth); });
  return out;
}

const D = 'coach.html?demo=1', F = 'coach.html?demo=1&fresh=1';
const LONG = 'Alexandria Montgomery-Featherstonehaugh';
const pick = (re) => async (p) => { await p.click('.cb-list .cb-lrow:has-text("' + re + '")'); await p.waitForTimeout(200); };
const tick = async (p, n) => { const c = await p.$$('#programArea .po-row .dk-cb'); for (const x of c.slice(0, n)) await x.click(); await p.waitForTimeout(150); };
const longNames = (p) => p.evaluate((L) => { Store.update(s => { s.athletes.forEach((a, i) => { if (i % 2) a.name = L + ' ' + i; }); s.programs.forEach((x, i) => { if (i % 3 === 0) x.name = 'Off-season volume block for returning lifters ' + i; }); }); _dk.rows = null; dkRowsFresh(); }, LONG);
const openTpl = async (p) => { await p.click('#programArea .po-row >> nth=0 >> .po-main'); await p.waitForTimeout(400); };

const STATES = [
  ...['profile', 'plan', 'checkins', 'rules', 'week', 'brand', 'market', 'athletes', 'prefs', 'keys', 'help', 'staff', 'handovers'].map(s => ['set-' + s, D + '#settings?sec=' + s]),
  ...['profile', 'plan', 'checkins', 'rules', 'week', 'brand', 'market', 'athletes'].map(s => ['set-fresh-' + s, F + '#settings?sec=' + s]),
  ['set-find', D + '#settings', async p => { await p.fill('.dk-set-find input', 'zzz'); }],
  ['set-week-end', D + '#settings?sec=week', async p => { await p.evaluate(() => { document.querySelector('.dk-set-main').scrollTop = 1e6; }); }],
  ['set-invite-menu', D + '#settings?sec=athletes', async p => { await p.click('.dk-set-more'); }],
  ['set-long', D + '#settings?sec=profile', async p => { await p.evaluate((L) => { Store.update(s => { const c = (s.coaches || []).find(x => x.id === user.id); if (c) { c.name = L; c.instagram = 'a_very_long_instagram_handle_1234'; } }); user.name = L; user.instagram = 'a_very_long_instagram_handle_1234'; user.email = 'alexandria.montgomery-featherstonehaugh@example.com'; deskGo('settings', { sec: 'profile' }); }, LONG); }],
  ['club-feed', D + '#club'],
  ['club-feed-end', D + '#club', async p => { await p.evaluate(() => { document.querySelector('.cb-main').scrollTop = 1e6; }); }],
  ['club-board', D + '#club', pick('Board')],
  ['club-improved', D + '#club', async p => { await pick('Board')(p); await p.click('.cb-tabs >> text=Most improved'); }],
  ['club-strongest', D + '#club', async p => { await pick('Board')(p); await p.click('.cb-tabs >> text=Strongest'); }],
  ['club-about', D + '#club', pick('Iron Temple')],
  ['club-about-end', D + '#club', async p => { await pick('Iron Temple')(p); await p.evaluate(() => { document.querySelector('.cb-main').scrollTop = 1e6; }); }],
  ['club-challenge', D + '#club', pick('December')],
  ['club-past', D + '#club', pick('November')],
  ['club-new-challenge', D + '#club', async p => { await p.click('.cb-lnew'); await p.waitForTimeout(500); }],
  ['club-new-dates', D + '#club', async p => { await p.click('.cb-lnew'); await p.waitForTimeout(700); await p.click('.chl-when-seg button >> text=Pick dates'); await p.waitForTimeout(200); }],
  ['club-find', F + '#club'],
  ['club-find-none', F + '#club', async p => { await p.fill('.cb-search input', 'zzzz'); await p.waitForTimeout(500); }],
  ['club-challenges-none', F + '#club', pick('Challenges')],
  ['tpl-list', D + '#programs?section=templates'],
  ['tpl-block', D + '#programs?section=templates', openTpl],
  ['tpl-week', D + '#programs?section=templates', async p => { await openTpl(p); await p.click('.dp-vseg >> text=Week'); await p.waitForTimeout(300); }],
  ['tpl-menu', D + '#programs?section=templates', async p => { await openTpl(p); await p.click('.dp-more'); await p.waitForTimeout(150); }],
  ['tpl-long', D + '#programs?section=templates', async p => { await openTpl(p); await p.fill('.dp-bname', 'Off-season volume block for returning lifters, 4 days'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); }],
  ['tpl-use', D + '#programs?section=templates', async p => { await openTpl(p); await p.click('.dp-cta'); await p.waitForTimeout(200); }],
  ['tpl-starter', D + '#programs?section=templates', async p => { await p.click('#programArea .po-g[data-group="starters"] .po-act >> nth=0'); await p.waitForTimeout(700); }],
  ['batch-none', D + '#programs'],
  ['batch-one', D + '#programs', async p => { await tick(p, 1); }],
  ['batch-many', D + '#programs', async p => { await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); }],
  ['batch-end', D + '#programs', async p => { await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); await p.evaluate(() => { document.getElementById('programArea').scrollTop = 1e6; }); }],
  ['batch-long', D + '#programs', async p => { await longNames(p); await p.evaluate(() => { loadProgram(); }); await tick(p, 3); }],
  ['batch-copy', D + '#programs', async p => { await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); await p.click('.po-batch >> text=Copy this week forward'); await p.waitForTimeout(150); }],
  ['batch-send-many', D + '#programs', async p => { await p.evaluate(() => { Store.update(s => { s.programs.forEach((x, i) => { if (i) x.weeks[x.weeks.length - 1].draft = true; }); }); loadProgram(); }); await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); await p.click('.po-batch >> text=Send'); await p.waitForTimeout(150); }],
  ['batch-copy-some', D + '#programs', async p => { await p.evaluate(() => { const ids = Store.get().athletes.filter(a => ['Dev Patel', 'Grace Liu', 'Ines Duarte'].includes(a.name)).map(a => a.id); Store.update(s => ids.forEach(i => { const x = s.programs.find(q => q.athleteId === i); x.weeks = x.weeks.slice(0, dkPbNow(x, dkPbStarts(x)).now + 1); })); loadProgram(); }); await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); await p.click('.po-batch >> text=Copy this week forward'); await p.waitForTimeout(150); }],
  ['list-unsent', D + '#programs', async p => { await p.evaluate(() => { const ids = Store.get().programs.slice(2, 6); ids.forEach(x => dkPbSnap(x)); Store.update(s => { ids.forEach(x => { const w = s.programs.find(q => q.id === x.id).weeks; w[w.length - 1].days[0].exercises[0].sets[0].reps = 7; }); }); loadProgram(); }); await p.click('.po-sort-b >> nth=2'); }],
  ['tpl-list-long', D + '#programs?section=templates', async p => { await p.evaluate(() => { Store.update(s => { const t = s.programTemplates[0], c = (n, xs) => { const y = JSON.parse(JSON.stringify(t)); y.id = 't' + n; y.name = n; y.payload.weeks.forEach(w => { w.days.forEach((d, i) => { d.exercises.forEach((e, k) => { e.lift = 'accessory'; e.exerciseName = xs[(i * 2 + k) % xs.length]; }); }); }); s.programTemplates.push(y); }; c('Hypertrophy for lifters coming back from a long break', ['Bulgarian Split Squat', 'Single-arm Dumbbell Row', 'Leg Press']); c('One lift', ['Safety Bar Squat with a three second pause']); }); loadProgram(); }); }],
  ['batch-send', D + '#programs', async p => { await p.click('.po-sort-b >> nth=2'); await p.click('.po-tick-all'); await p.click('.po-batch >> text=Send'); await p.waitForTimeout(150); }],
  ['batch-fresh', F + '#programs'],
];
for (const V of VIEWS) for (const [nm, url, drive] of STATES) {
  if (ONLY && !ONLY.test(nm)) continue;
  const p = await page(url, V);
  let err = '';
  try { if (drive) await drive(p); await p.waitForTimeout(200); } catch (e) { err = String(e.message || e).split('\n')[0].slice(0, 200); }
  const found = err ? ['drove: ' + err] : await p.evaluate(audit);
  ok(`${V.w}x${V.h} ${V.th} ${nm}`, !found.length && !p.errs.length, found.concat(p.errs.map(x => 'error: ' + x)).slice(0, 6).join(' | '));
  if (SHOTS && (V.th === 'dark' || V.w === 1000)) await p.screenshot({ path: `${SHOTS}/${nm}-${V.w}-${V.th}.png` });
  await p.context().close();
}

// ---------- what they do ----------
const V0 = { w: 1000, h: 650, th: 'dark' };
if (!ONLY || ONLY.test('does-template')) {
  const p = await page(D + '#programs?section=templates', V0);
  const t0 = () => p.evaluate(() => { const t = Store.get().programTemplates[0]; return { name: t.name, w: t.payload.weeks.length, kg: t.payload.weeks[0].days[0].exercises[0].sets[1].weight, ids: /"id"|"completed"|"draft"/.test(JSON.stringify(t.payload)), copies: Store.get().programs.filter(x => isTplAid(x.athleteId)).length, sel: document.getElementById('progAthlete').value }; });
  const a = await t0();
  await openTpl(p);
  await p.click('#programArea .bs-row >> nth=1 >> input.dp-cell[data-col="l"] >> nth=0'); await p.keyboard.type('157.5'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  const c = await t0();
  ok('template: a cell typed in the sheet lands in the template', a.kg === 155 && c.kg === 157.5 && !c.ids, a.kg + ' > ' + c.kg);
  await p.keyboard.press('Escape'); await p.evaluate(() => dkPbUndo()); await p.waitForTimeout(200);
  ok('template: undo puts it back', (await t0()).kg === 155);
  await p.fill('.dp-bname', 'Base block'); await p.keyboard.press('Enter'); await p.click('.dp-wk-add'); await p.waitForTimeout(250);
  const d = await t0();
  ok('template: renamed in its title, a week added, no draft and no builder ids saved', d.name === 'Base block' && d.w === a.w + 1 && !d.ids, JSON.stringify(d));
  await p.click('.dp-back'); await p.waitForTimeout(300);
  const e = await t0();
  ok('template: Templates leads back to the list, which has the new name; the working copy is gone, the lifter picked before is back', /section=templates/.test(await p.evaluate(() => location.hash)) && /Base block/.test(await p.innerText('#programArea .po-row >> nth=0')) && e.copies === 0 && e.sel === a.sel, JSON.stringify(e));
  await openTpl(p);
  await p.evaluate(() => deskGo('today')); await p.waitForTimeout(300);
  ok('template: leaving Programs leaves no copy among the lifters\' programs', (await t0()).copies === 0);
  ok('template: the demo sent nothing', !p.net.some(x => /POST|PATCH|DELETE/.test(x)), p.net.join(', '));
  await p.evaluate(() => deskGo('programs')); await p.waitForTimeout(400);
  // the save itself, against a stand-in for the server
  const live = await p.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms)), out = {}, st = () => document.querySelector('.dp-state').innerText.replace(/\s+/g, ' ').trim(), tools = () => [...document.querySelectorAll('.dp-hact button')].map(x => x.getAttribute('aria-label')).join(',');
    window._demoMode = false; const calls = []; let bad = false;
    const up = DB.upsertProgram; let progs = 0; DB.upsertProgram = async () => { progs++; return {}; };
    DB.updateTemplate = async (id, x) => { calls.push([id, x.name, x.payload.weeks.length]); if (bad) throw new Error('refused'); };
    out.t0 = tools();
    document.querySelector('.dp-wk-add').click(); out.s0 = st(); await wait(1000); out.s1 = st(); out.t1 = tools();
    bad = true; document.querySelector('.dp-wk-add').click(); await wait(1000); out.s2 = st();
    bad = false; [...document.querySelectorAll('.dp-state-again')][0].click(); await wait(1000); out.s3 = st();
    out.calls = calls; out.progs = progs; out.id = Store.get().programTemplates[0].id; window._demoMode = true; DB.upsertProgram = up; return out;
  });
  ok('template: Saving…, then Saved, through the template\'s own row and never the programs table', /^Saving/.test(live.s0) && live.s1 === 'Saved' && live.progs === 0 && live.calls[0][0] === live.id, JSON.stringify(live));
  ok('template: a save the server turned down says Not saved and Save again; pressing it saves', /^Not saved/.test(live.s2) && /Save again/.test(live.s2) && live.s3 === 'Saved');
  ok('the head keeps its tools after a save lands (‹ back, Full screen)', live.t0 === live.t1 && /Full screen/.test(live.t1), live.t0 + ' > ' + live.t1);
  await p.context().close();
}
if (!ONLY || ONLY.test('does-batch')) {
  const p = await page(D + '#programs', V0);
  const names = ['Dev Patel', 'Grace Liu', 'Ines Duarte'];
  await p.evaluate((names) => { window.__ids = Store.get().athletes.filter(a => names.includes(a.name)).map(a => a.id); Store.update(s => __ids.forEach(i => { const x = s.programs.find(q => q.athleteId === i); x.weeks = x.weeks.slice(0, dkPbNow(x, dkPbStarts(x)).now + 1); })); loadProgram(); }, names);
  await p.waitForTimeout(300);
  const all = () => p.evaluate(() => JSON.stringify(Store.get().programs.map(x => [x.athleteId, x.weeks])));
  const lens = () => p.evaluate(() => __ids.map(i => { const x = Store.get().programs.find(q => q.athleteId === i), w = x.weeks[x.weeks.length - 1]; return x.weeks.length + (w.draft ? ' draft ' : ' ') + w.days.reduce((n, d) => n + d.exercises.length, 0); }).join(' | '));
  const everyone = async () => { await p.click('.po-sort-b >> nth=2').catch(() => {}); await p.click('.po-tick-all'); await p.waitForTimeout(150); };
  { const q = await page(D + '#programs', V0); await q.click('.po-sort-b >> nth=2'); await q.click('.po-tick-all'); await q.click('.po-batch >> text=Send'); await q.waitForTimeout(150);
    const n = await q.evaluate(() => ({ rows: document.querySelectorAll('.ds-pick-row').length, btns: [...document.querySelectorAll('.ds-pick button')].map(x => x.innerText), txt: document.querySelector('.ds-pick').innerText.replace(/\s+/g, ' ') }));
    ok('batch send, nothing new: the sentence and Close, no list', n.rows === 0 && n.btns.join() === 'Close' && /Nobody you selected has anything new to send/.test(n.txt), JSON.stringify(n)); await q.context().close(); }
  const before = await all(), l0 = await lens();
  await everyone();
  ok('batch: the count is said', /19 selected/.test(await p.innerText('.po-batch')), await p.innerText('.po-batch'));
  await p.click('.po-batch >> text=Copy this week forward'); await p.waitForTimeout(150);
  const dlg = await p.evaluate(() => ({ on: [...document.querySelectorAll('.ds-pick-row:not(.is-off)')].map(r => r.innerText.replace(/\s+/g, ' ')), rest: (document.querySelector('.ds-pick-rest') || {}).innerText, go: document.querySelector('.ds-pick .is-primary').innerText }));
  ok('batch copy: names who gets it, and why the rest do not', dlg.on.length === 3 && names.every(n => dlg.on.some(x => x.includes(n))) && dlg.go === 'Copy for 3 lifters' && /^\d+ others already have next week written/.test(dlg.rest) && dlg.rest.match(/\d+/g).reduce((n, x) => n + Number(x), 0) === 16, JSON.stringify(dlg));
  await p.click('.ds-pick .is-primary'); await p.waitForTimeout(300);
  const l1 = await lens(), after = JSON.parse(await all()), was = JSON.parse(before);
  ok('batch copy: next week is written for the three, as drafts', /(draft \d+ \| ){2}\d+ draft/.test(l1) || l1.split(' | ').every(x => / draft [1-9]/.test(x)), l0 + ' > ' + l1);
  const ids = await p.evaluate(() => __ids);
  ok('batch copy: nobody else\'s program changed', after.every((x, i) => ids.includes(x[0]) || JSON.stringify(x) === JSON.stringify(was[i])));
  await p.click('.ta-btn'); await p.waitForTimeout(300);
  ok('batch copy: Undo puts all three back', (await all()) === before);
  await everyone(); await p.click('.po-batch >> text=Copy this week forward'); await p.click('.ds-pick .is-primary'); await p.waitForTimeout(250);
  // one of them trains before the undo: what they logged is never undone
  await p.evaluate(() => { Store.update(s => { const x = s.programs.find(q => q.athleteId === __ids[0]); const st = x.weeks[x.weeks.length - 2].days.flatMap(d => d.exercises).flatMap(e => e.sets).find(z => !z.completed); st.completed = true; st.actualRpe = 8; st.completedAt = new Date().toISOString(); }); });
  await p.click('.ta-btn'); await p.waitForTimeout(300);
  ok('batch copy: Undo leaves the lifter who has logged since, and says so', /^2 of 3 undone/.test(await p.innerText('.toast')) && (await lens()).split(' | ').filter(x => /draft/.test(x)).length === 1, await p.innerText('.toast'));
  // Send, against a stand-in: one block the server refused
  await everyone(); await p.click('.po-batch >> text=Copy this week forward'); await p.click('.ds-pick .is-primary'); await p.waitForTimeout(250);
  const sent = await p.evaluate(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    window._demoMode = false; const told = []; const was = window.programSaveState;
    DB.upsertProgram = async (pr) => { if (pr.athleteId === __ids[1]) { const e = new Error('no'); e.code = '42501'; throw e; } return {}; };
    DB.sendPush = async (x) => { told.push(x.toUserId); return {}; };
    const rf = window.fetch; window.fetch = async (u, o) => /send-program-assigned/.test(String(u)) ? new Response('{}', { status: 200 }) : rf(u, o);
    document.querySelector('.po-tick-all').click(); await wait(100);
    [...document.querySelectorAll('.po-batch button')].find(x => /^Send/.test(x.innerText)).click(); await wait(150);
    const go = document.querySelector('.ds-pick .is-primary').innerText, rows = [...document.querySelectorAll('.ds-pick-row:not(.is-off)')].map(r => r.innerText.replace(/\s+/g, ' '));
    document.querySelector('.ds-pick .is-primary').click(); await wait(4500);
    const r = { go, rows, told, ids: __ids, toast: (document.querySelector('.toast') || {}).innerText, bar: document.querySelector('.po-batch').innerText.replace(/\s+/g, ' ') };
    window._demoMode = true; window.fetch = rf; return r;
  });
  ok('batch send: names who and what', sent.go === 'Send to 3 lifters' && sent.rows.every(x => /now a draft/.test(x)), JSON.stringify(sent.rows));
  ok('batch send: the block the server refused gets no heads-up; the other two do', !sent.told.includes(sent.ids[1]) && sent.told.length === 2, JSON.stringify(sent.told));
  ok('batch send: says who got it and who did not, and keeps the one that did not selected', /^Sent to .+ Not sent to /.test(sent.toast || '') && /^1 selected/.test(sent.bar), sent.toast + ' / ' + sent.bar);
  ok('batch: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
if (!ONLY || ONLY.test('does-settings')) {
  const p = await page(D + '#settings?sec=rules', V0);
  const n = () => p.evaluate(() => document.querySelectorAll('.prg-rule').length);
  const n0 = await n(); await p.click('.dk-set-head .is-primary'); await p.waitForTimeout(200);
  ok('settings: the head\'s Add a rule adds one', (await n()) === n0 + 1);
  await p.click('.dk-set-row2[data-sec="week"]'); await p.waitForTimeout(250);
  ok('settings: Your coaching week opens its own page and lights its own row', /sec=week/.test(await p.evaluate(() => location.hash)) && await p.evaluate(() => !!document.querySelector('.dk-set-row2[data-sec="week"].is-sel') && !!document.querySelector('.dk-set-main .cap-hero')));
  await p.click('.dk-set-row2[data-sec="prefs"]'); await p.click('.dk-set-main .dk-seg-btn >> text=Compact'); await p.waitForTimeout(200);
  ok('settings: Rows › Compact applies', await p.evaluate(() => document.documentElement.getAttribute('data-density') === 'compact'));
  await p.click('.dk-set-row2[data-sec="athletes"]'); await p.click('.dk-set-head .is-primary'); await p.waitForTimeout(300);
  ok('settings: Invite a lifter opens the invite', await p.evaluate(() => !!document.querySelector('.modal-backdrop.open, .dk-veil, .ui-sheet')));
  await p.context().close();
}
await b.close();
console.log(`desk-rows2 browser: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));
