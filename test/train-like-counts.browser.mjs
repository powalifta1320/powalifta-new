// The shop and the lifter page with 1, 2, 3 and 8 lifters and 1, 3 and 12 programs (train-like.js siteRow, offerHtml).
// The site's demo has ONE made-up lifter; this harness swaps in more made-up ones in the browser only (nothing here
// ships: test/ is not published), so the layouts for a bigger roster can be seen and measured before real lifters exist.
// Checks: no sideways scroll; the row, its head and the program grid start on the page head's left edge and end on
// the same right edge; one crimson action at most; nothing overlaps; the picture keeps its frame.
// Screenshots (SHOTS=dir): shop-<lifters>l-<programs>p-<width>-<theme>.png and lifter-<n>p-<width>-<theme>.png.
//   python3 -m http.server 4760 --bind 127.0.0.1 &   BASE=http://127.0.0.1:4760 CHROME_PATH=… node test/train-like-counts.browser.mjs
import { needChromium } from './need.mjs';
import fs from 'node:fs';
import path from 'node:path';
const chromium = await needChromium('train-like-counts');
const BASE = (process.env.BASE || 'http://127.0.0.1:4760').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

// Made-up lifters for this harness only (invented names, no real person).
function fake({ nL, nP }) {
  const NAMES = ['Mara Quill', 'Tova Brask', 'Odile Fenn', 'Rafe Calder', 'Juno Penhallow', 'Kit Arlowe', 'Wren Halloway', 'Sable Morrow'];
  window.__tlFake = { nL, nP };
  Object.defineProperty(window, 'TrainLike', { configurable: true, get() { return this.__tl; }, set(TL) {
    const base = TL.DEMO_LIFTER;
    const lifters = Array.from({ length: nL }, (_, i) => i === 0 ? base : Object.assign({}, base, { id: 'fake-l' + i, slug: 'fake-' + i, name: NAMES[i],
      headline: ['Harness lifter · 63 kg class', 'Harness lifter · 93 kg class, raw', 'Harness lifter · 84+ kg', 'Harness lifter · 105 kg class'][i % 4],
      bests: { squat: 150 + i * 17.5, bench: 90 + i * 10, deadlift: 190 + i * 15, total: 430 + i * 42.5, unit: 'kg' } }));
    const one = TL.demoListings()[0];
    const titles = ['4-week strength block', '8-week peak for a meet', '6-week volume block', 'Bench specialist, 5 weeks'];
    const listings = Array.from({ length: nP }, (_, j) => { const l = lifters[j % nL]; return Object.assign({}, one, { id: j === 0 ? one.id : 'fake-p' + j, featuredLifterId: l.id,
      title: j === 0 ? one.title : 'Train like ' + l.name.split(' ')[0] + ': ' + titles[j % 4], priceCents: [4900, 3900, 5900, 2900][j % 4], weekCount: [4, 8, 6, 5][j % 4], tier: ['short', 'block', 'block', 'short'][j % 4] }); });
    TL.loadLifters = () => Promise.resolve(lifters);
    TL.lifters = () => lifters;
    TL.byId = (id) => lifters.find((l) => l.id === id) || null;
    TL.bySlug = (s) => lifters.find((l) => l.slug === s) || null;
    TL.demoListings = () => listings.map((x) => Object.assign({}, x));
    this.__tl = TL;
  } });
}

async function open(w, h, theme, nL, nP, q) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: theme, deviceScaleFactor: 1 });
  await ctx.route(/supabase\.co|plausible\.io/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(fake, { nL, nP });
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 200)));
  await p.goto(BASE + '/marketplace.html?demo=1' + (q || ''), { waitUntil: 'load' });
  await p.waitForSelector(q ? '.tl-hero h1' : '#train-like', { timeout: 20000 }).catch(() => {});   // the page asks the (refused) database first
  await p.waitForTimeout(900);
  return { p, ctx };
}
// Every box against the page head's edges.
const measure = (p) => p.evaluate(() => {
  const R = (s) => { const e = document.querySelector(s); if (!e || e.hidden || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10, t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width) }; };
  const head = R('.s-page-head h1');
  const primaries = [...document.querySelectorAll('main .btn-primary')].filter((e) => e.offsetParent).length;
  const cards = [...document.querySelectorAll('.tl-card, .tl-feat')].map((e) => e.getBoundingClientRect());
  let overlap = 0; for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) { const a = cards[i], c = cards[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) overlap++; }
  const pics = [...document.querySelectorAll('.tl-card-pic, .tl-feat-img')].map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); });
  const rowsTops = [...new Set(cards.map((c) => Math.round(c.top)))].length;
  return { sw: document.documentElement.scrollWidth, vw: innerWidth, head, row: R('#train-like'), rowHead: R('#tlRowH'), feat: R('.tl-feat'), grid: R('#train-like .tl-grid'),
    allH: R('#tlAllH'), mk: R('#mkGrid .mk-grid'), mkCards: document.querySelectorAll('#mkGrid .mk-card').length, primaries, overlap, pics, cards: cards.length, rowsTops };
});

const shopCases = [[1, 1], [1, 3], [2, 3], [3, 3], [3, 12], [8, 12]];
for (const [w, h] of [[1440, 900], [393, 852]]) for (const theme of ['dark', 'light']) for (const [nL, nP] of shopCases) {
  if (theme === 'light' && ![[1, 1], [3, 3], [8, 12]].some(([a, c]) => a === nL && c === nP)) continue;
  const { p, ctx } = await open(w, h, theme, nL, nP);
  const m = await measure(p);
  const tag = `shop ${nL} lifter${nL > 1 ? 's' : ''}, ${nP} program${nP > 1 ? 's' : ''}, ${w} ${theme}`;
  ok(tag + ': no sideways scroll, no errors', m.sw <= m.vw && !p.errs.length, m.sw + ' ' + (p.errs[0] || ''));
  ok(tag + ': the row starts and ends on the page edges', m.row && Math.abs(m.row.l - m.head.l) < 1 && (!m.mk || (Math.abs(m.mk.l - m.row.l) < 1 && Math.abs(m.mk.r - m.row.r) < 1)), JSON.stringify({ head: m.head && m.head.l, row: m.row, mk: m.mk }));
  ok(tag + ': at most one crimson action', m.primaries <= 1, m.primaries);
  ok(tag + ': nothing overlaps', m.overlap === 0, m.overlap);
  const twice = nL <= 2 && nP <= 3 * nL;   // the features list them in full already
  ok(tag + (twice ? ': the programs the features show are not listed twice' : ': All programs lists every program (6 a page)'), twice ? (!m.allH && m.mkCards === 0) : (!!m.allH && m.mkCards === Math.min(6, nP)), JSON.stringify({ allH: !!m.allH, mkCards: m.mkCards }));
  if (nL === 1 && w === 1440) ok(tag + ': one lifter is a wide feature, not a lone card', m.feat && m.feat.w > 1000, JSON.stringify(m.feat));
  if (nL >= 3 && w === 1440) ok(tag + ': lifters in rows of ' + (nL === 3 ? 3 : 4), m.rowsTops === Math.ceil(nL / (nL === 3 ? 3 : 4)), m.rowsTops + ' rows, pics ' + m.pics.slice(0, 2).join(','));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `shop-${nL}l-${nP}p-${w}-${theme}.png`), fullPage: true });
  await ctx.close();
}
for (const [w, h] of [[1440, 900], [393, 852]]) for (const nP of [1, 3]) {
  const { p, ctx } = await open(w, h, 'dark', 1, nP, '&lifter=mara-quill');
  await p.waitForSelector('.tl-hero h1');
  const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth, primaries: [...document.querySelectorAll('main .btn-primary')].filter((e) => e.offsetParent).length,
    offer: !!document.querySelector('.tl-hero .tl-offer'), cards: document.querySelectorAll('.mk-grid .mk-card').length,
    back: Math.round(document.querySelector('.mk-detail-back').getBoundingClientRect().left), pic: Math.round(document.querySelector('.tl-hero-pic').getBoundingClientRect().left) }));
  const tag = `lifter page, ${nP} program${nP > 1 ? 's' : ''}, ${w}`;
  ok(tag + ': no sideways scroll, picture on the back link\'s edge', m.sw <= m.vw && m.back === m.pic, JSON.stringify(m));
  ok(tag + (nP === 1 ? ': the program and one crimson action in the head' : ': the programs as cards, no crimson'), nP === 1 ? (m.offer && m.primaries === 1 && m.cards === 0) : (!m.offer && m.primaries === 0 && m.cards === 3), JSON.stringify(m));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `lifter-${nP}p-${w}-dark.png`), fullPage: true });
  await ctx.close();
}
await b.close();
console.log(`\ntrain-like-counts: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
