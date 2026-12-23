#!/usr/bin/env node
// The website bar's "Start free" on EVERY page in sitemap.xml (the owner, 15 Dec: "the start free button keeps going and
// coming back"). Each page is scrolled top to bottom and back at 393, 1000 and 1440, sampled every 40 px, and every change
// of the pill's visibility is recorded. The rule: at most one change per direction (the homepage's own: hidden above its
// opening's Start free, shown below it); an inside page keeps its pill in place, so none at all.
// Log in: the bar's rightmost, outlined pill from 880 px up; under that it lives in the menu, the bar's rightmost button.
//   BASE=http://127.0.0.1:<port>/ node test/bar-pill-pages.browser.mjs      (BAR_VERBOSE=1 prints every page's counts)
import fs from 'node:fs';
import { needChromium } from './need.mjs';
const chromium = await needChromium('bar-pill-pages.browser');
const BASE = (process.env.BASE || 'http://127.0.0.1:4951').replace(/\/*$/, '/');
const STEP = 40;
const map = fs.readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
const pages = [...map.matchAll(/<loc>https:\/\/www\.powalifta\.com\/([^<]*)<\/loc>/g)].map((m) => m[1]);
const fileOf = (p) => !p ? 'index.html' : /\.html$/.test(p) ? p : p + '.html';   // clean addresses are Vercel's
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
ok(pages.length >= 21, 'sitemap.xml lists the public pages (' + pages.length + ')');

// Scrolls inside the page, two frames a stop (the scroll handlers and any observer have run), reading what shows: the
// homepage by its state class (its hide waits out a short fade), the others by the computed style and box.
const trace = (step) => new Promise((done) => {
  const pill = document.querySelector('.bar .bar-pill[data-bar="cta"]'), bar = pill.closest('.bar');
  const home = document.body.classList.contains('home');
  const shown = () => {
    const c = getComputedStyle(pill), r = pill.getBoundingClientRect();
    if (c.display === 'none' || !r.width) return false;
    if (home) return bar.classList.contains('has-pill');
    return c.visibility === 'visible' && Number(c.opacity) > 0.5 && c.pointerEvents !== 'none' && r.bottom > 0 && r.top < innerHeight && r.right <= innerWidth + 1;
  };
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  (async () => {
    const out = { down: [], up: [], first: null, samples: 0 };
    let prev = null;
    const at = async (y, list) => {
      scrollTo({ top: y, behavior: 'instant' }); await frames();
      const s = shown(); out.samples++;
      if (prev === null) out.first = s; else if (s !== prev) list.push(Math.round(scrollY) + (s ? ' shown' : ' hidden'));
      prev = s;
    };
    const max = () => document.documentElement.scrollHeight - innerHeight;
    for (let y = 0; y < max(); y += step) await at(y, out.down);
    await at(max(), out.down);
    for (let y = max(); y > 0; y -= step) await at(y, out.up);
    await at(0, out.up);
    done(out);
  })();
});
const login = () => {
  const vis = (e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.display !== 'none' && c.visibility === 'visible' && r.width > 0; };
  const row = [...document.querySelectorAll('.bar .bar-r a, .bar .bar-r button')].filter(vis).map((e) => ({ e, r: e.getBoundingClientRect() })).sort((a, b) => a.r.right - b.r.right);
  const last = row[row.length - 1].e, c = getComputedStyle(last), r = last.getBoundingClientRect();
  const before = row.length > 1 ? row[row.length - 2].r : null;
  return { text: last.textContent.trim(), menu: last.classList.contains('bar-menu'), outlined: /inset/.test(c.boxShadow) && parseFloat(c.borderRadius) >= r.height / 2, clear: c.backgroundColor === 'rgba(0, 0, 0, 0)', fits: r.right <= innerWidth && (!before || before.right <= r.left + 13), inMenu: !!document.querySelector('.bar-panel [data-bar="login"]') };
};
const jobs = [];
for (const p of pages) for (const vp of [{ width: 393, height: 852 }, { width: 1000, height: 650 }, { width: 1440, height: 900 }]) jobs.push([p, vp]);
async function run() {   // six at a time: a long page is a few hundred stops
  for (let j; (j = jobs.shift());) {
    const [p, vp] = j;
    const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
    const res = await page.goto(BASE + fileOf(p), { waitUntil: 'load' });
    const tag = '/' + p + ' at ' + vp.width;
    ok(res.status() === 200, tag + ': opens');
    await page.waitForTimeout(400);
    const isHome = !p, t = await page.evaluate(trace, STEP);
    if (process.env.BAR_VERBOSE) console.log(tag + ': down ' + t.down.length + ', up ' + t.up.length + ' (' + t.samples + ' samples)');
    const most = isHome ? 1 : 0;
    ok(t.down.length <= most, tag + ': the pill changes ' + t.down.length + ' times going down: ' + t.down.join(', '));
    ok(t.up.length <= most, tag + ': the pill changes ' + t.up.length + ' times coming up: ' + t.up.join(', '));
    ok(t.first === !isHome, tag + ': at the top the pill is ' + (t.first ? 'shown' : 'hidden'));
    const l = await page.evaluate(login);
    if (vp.width >= 880) ok(l.text === 'Log in' && l.outlined && l.clear && l.fits, tag + ': Log in is the rightmost outlined pill: ' + JSON.stringify(l));
    else ok(l.menu && l.inMenu && l.fits, tag + ': the menu is rightmost and holds Log in: ' + JSON.stringify(l));
    await ctx.close();
  }
}
await Promise.all(Array.from({ length: 6 }, run));
await browser.close();
console.log('bar-pill-pages: ' + pass + ' passed, ' + fail + ' failed (' + pages.length + ' pages, 3 widths)');
process.exit(fail ? 1 : 0);
