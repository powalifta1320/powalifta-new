// The lifter page's head on the laptop (23 Dec 2026): the toolbar's controls (the arrows, List | Table | Calendar, Contact,
// Message, the one crimson, the ... button) and the page's own head under it (the name, Everything, the tabs). A long
// crimson ("Bench 145 × 3 @8 next week (your rule)") once pushed Contact over Calendar at 1440 and hid the whole switch
// at 1000. Measured, not looked at: every visible control's box, and in each view
//   no two controls touch, none leaves the toolbar or the window, no label is cut, the page starts under the toolbar,
//   nothing scrolls sideways, one crimson at most.
// Lifters: all 20 of the demo's, Marcus also with the crimson taken out (no demo lifter lacks one), with a longer label
// than any the demo has, and with the Messages card open; Table and the brand-new coach's page too.
// Viewports 1000 x 650 (the owner's window), 1100, 1280, 1440 and 1920, dark and light. SHOTS=dir saves pictures.
//   BASE=http://127.0.0.1:4650 CHROME_PATH=... node test/lifter-head.browser.mjs     (VIEWS=1000x650:dark, VERBOSE=1)
import { needChromium, exitFor } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('lifter-head');
const BASE = (process.env.BASE || 'http://127.0.0.1:' + (process.env.PORT || 4650)).replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const TAG = process.env.TAG || 'after';
const VIEWS = (process.env.VIEWS || ['1000x650', '1100x700', '1280x800', '1440x900', '1920x1080'].flatMap(s => [s + ':dark', s + ':light']).join(',')).split(',').map(v => { const [wh, th] = v.split(':'); const [w, h] = wh.split('x').map(Number); return { w, h, th }; });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const table = [];

async function open(url, o) {
  const ctx = await b.newContext({ viewport: { width: o.w, height: o.h }, serviceWorkers: 'block', colorScheme: o.th });
  await ctx.route(/supabase\.co|plausible\.io/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript((th) => {
    localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-desk-theme', th);
    localStorage.setItem('powa-tour-coach-done', '1'); localStorage.setItem('powa-daily-quiet', '1');
    ['desk', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
    sessionStorage.setItem('powa-demo-bar', 'hidden');
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'; document.head.appendChild(st); });
  }, o.th);
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 160)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForSelector('#rosterArea .lf-tb', { state: 'visible', timeout: 15000 });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(700);
  return p;
}

function measure() {
  const out = { overlaps: [], other: [], controls: 0 };
  const tb = document.querySelector('#rosterArea .lf-tb'), T = tb.getBoundingClientRect();
  const shown = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && r.width > 0 && r.height > 0; };
  const name = (e) => (e.innerText || e.getAttribute('aria-label') || e.className).trim().replace(/\s+/g, ' ').slice(0, 44);
  const page = document.querySelector('#rosterArea .lf-page'), P = page.getBoundingClientRect();
  const head = page.querySelector('.lf-head-t');
  // the page's title, the toolbar, and the lifter's own head: its name, its buttons and its tabs
  const els = [...document.querySelectorAll('#rosterArea .lf-title h1, #rosterArea .lf-tb button, #rosterArea .lf-tb .lf-pos-n'), ...(head ? head.querySelectorAll('h1, h2, button') : []), ...page.querySelectorAll('[role="tab"]')].filter(shown);
  const box = els.map(e => ({ e, r: e.getBoundingClientRect() }));
  out.controls = box.length;
  for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) {
    const A = box[i], B = box[j]; if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
    const x = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), y = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (x > 0.5 && y > 0.5) out.overlaps.push(name(A.e) + ' x ' + name(B.e) + ' ' + Math.round(x) + ' px');
  }
  for (const { e, r } of box) {
    const C = tb.contains(e) ? T : page.contains(e) ? { left: P.left, right: P.right, top: -1e4, bottom: 1e4 } : { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
    if (r.left < C.left - .5 || r.right > C.right + .5 || r.top < C.top - .5 || r.bottom > C.bottom + .5 || r.right > innerWidth + .5) out.other.push('outside its container: ' + name(e));
    if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) out.other.push('label cut: ' + name(e));
  }
  const kids = [...tb.querySelectorAll('button')].filter(shown).map(e => e.getBoundingClientRect());
  if (shown(page) && kids.length && Math.max(...kids.map(r => r.bottom)) > P.top + .5) out.other.push('the page starts under the toolbar');
  if (document.documentElement.scrollWidth > innerWidth) out.other.push('the window scrolls sideways');
  if (shown(page) && page.scrollWidth > page.clientWidth + 1) out.other.push('the page scrolls sideways');
  if ([...tb.querySelectorAll('.is-primary')].filter(shown).length > 1) out.other.push('two crimsons');
  out.rows = new Set(kids.map(r => Math.round((r.top + r.bottom) / 2 / 10))).size;
  return out;
}

async function check(p, o, who, soft) {
  const m = await p.evaluate(measure);
  // a label longer than its row ends in an ellipsis: allowed only where the check says so
  if (soft) m.other = m.other.filter(x => !x.startsWith('label cut'));
  const good = !m.overlaps.length && !m.other.length && m.controls > 0;
  if (good) pass++; else fail++;
  table.push({ view: o.w + ' ' + o.th, who, n: m.overlaps.length, other: m.other.length, rows: m.rows });
  if (!good || process.env.VERBOSE) console.log((good ? 'ok   ' : 'FAIL ') + o.w + 'x' + o.h + ' ' + o.th + ' ' + who + ': ' + m.overlaps.length + ' overlaps, ' + m.rows + ' row(s)' + (good ? '' : '  (' + m.overlaps.concat(m.other).join('; ') + ')'));
}
const shot = (p, o, n) => SHOTS ? p.screenshot({ path: SHOTS + '/' + TAG + '-' + n + '-' + o.w + '-' + o.th + '.png' }) : null;

for (const o of VIEWS) {
  const p = await open('coach.html?demo=1#roster', o);
  const seen = [];
  const n = await p.evaluate(() => document.querySelectorAll('#rosterArea .lf-r').length);
  const who = () => p.evaluate(() => document.querySelector('#rosterArea .lf-page .lf-head-t :is(h1, h2)').innerText.trim());
  const step = async (k) => { await p.evaluate((k) => document.querySelector('.lf-tb [data-lf="' + k + '"]').click(), k); await p.waitForTimeout(90); };
  for (let i = 0; i < Math.max(n, 20); i++) {
    const w = await who(); if (seen.includes(w)) break;
    seen.push(w); await check(p, o, w);
    if (/Marcus|Nina|Elena/.test(w)) await shot(p, o, w.split(' ')[0].toLowerCase());
    await step('next');   // stops at the last lifter
  }
  if (!seen.includes('Marcus Doyle') || seen.length < 10) { fail++; console.log('FAIL the demo lifters were not walked: ' + seen.join(', ')); }
  for (let i = 0; i < 25 && (await who()) !== 'Marcus Doyle'; i++) await step('prev');
  const label = (t) => p.evaluate((t) => { const f = document.querySelector('.lf-tb [data-lf="fix"]'); f.style.display = t ? '' : 'none'; if (t) f.textContent = t; }, t);
  await label(''); await check(p, o, '(Marcus, no crimson)');
  await label('Deadlift 227.5 × 3 @8.5 next week (your own rule)'); await check(p, o, '(Marcus, a longer label)', true);
  await label('Bench 145 × 3 @8 next week (your rule)');
  await p.evaluate(() => document.querySelector('.lf-tb [data-lf="msg"]').click()); await p.waitForTimeout(700);
  if (await p.evaluate(() => document.documentElement.matches('.ctx-show.ctx-card'))) { await check(p, o, '(Marcus, Messages open)', true); await shot(p, o, 'marcus-messages'); }
  else { fail++; console.log('FAIL ' + o.w + ' the Messages card did not open'); }
  await p.context().close();
  const q = await open('coach.html?demo=1#roster', o);
  await q.evaluate(() => document.querySelector('.lf-tb [data-lf="table"]').click()); await q.waitForTimeout(400);
  await check(q, o, '(Table)'); await shot(q, o, 'table');
  await q.context().close();
  const f = await open('coach.html?demo=1&fresh=1#roster', o);
  await check(f, o, '(a brand-new coach)');
  for (const e of [...p.errs, ...q.errs, ...f.errs]) { fail++; console.log('FAIL page error: ' + e); }
  await f.context().close();
}
await b.close();
const cols = [...new Set(table.map(r => r.view))], names = [...new Set(table.map(r => r.who))];
console.log('\noverlaps (+ other faults) / rows of controls\n' + ['lifter'.padEnd(26), ...cols.map(c => c.padEnd(11))].join(''));
for (const w of names) console.log([w.padEnd(26), ...cols.map(c => { const r = table.find(x => x.view === c && x.who === w); return (r ? r.n + (r.other ? '+' + r.other : '') + ' / ' + r.rows : '-').padEnd(11); })].join(''));
console.log('\nlifter-head: ' + pass + ' passed, ' + fail + ' failed');
process.exit(exitFor(fail));
