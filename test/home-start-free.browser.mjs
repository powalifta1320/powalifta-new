#!/usr/bin/env node
// D16 (owner, 13 Dec 2026): both homepage "Start free" buttons (the bar and the hero) open COACH sign-up, and a lifter
// still has an obvious way in (the sheet's Lifter tiles). Desk 1440 and phone 393; Supabase and Plausible refused.
// The calculator ids, the three modals, #nativeWelcome, #pricing and #marketplace-teaser stay on the page.
//   BASE=http://127.0.0.1:<port>/ node test/home-start-free.browser.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { needChromium } from './need.mjs';
const chromium = await needChromium('home-start-free.browser');
const BASE = (process.env.BASE || 'http://127.0.0.1:4951').replace(/\/*$/, '/');   // the runner gives it with no slash
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

for (const [label, vp] of [['desk-1440', { width: 1440, height: 900 }], ['phone-393', { width: 393, height: 852 }]]) {
  for (const which of ['bar', 'hero']) {
    const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.route(/supabase\.co|plausible\.io/, (r) => r.abort());
    await page.goto(BASE + 'index.html', { waitUntil: 'load' });
    for (const id of ['loginModal', 'signupModal', 'forgotModal', 'nativeWelcome', 'pricing', 'marketplace-teaser', 'e1rm'])
      ok(await page.locator('#' + id).count() === 1, label + ': #' + id + ' still on the page');
    const sel = which === 'bar' ? 'a.bar-pill[data-bar="cta"]' : '#heroCta a.act-btn';
    const btn = page.locator(sel);
    ok(await btn.getAttribute('href') === '/index.html#signup-coach', label + ' ' + which + ': href is #signup-coach');
    ok((await btn.textContent()).trim() === 'Start free', label + ' ' + which + ': still says Start free');
    // The bar's pill shows once the hero's own button has scrolled away (home.css .bar.has-pill).
    if (which === 'bar') { await page.mouse.wheel(0, 1600); await page.waitForSelector('.bar.has-pill', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400); }
    if (!(await btn.isVisible())) { ok(which === 'bar', label + ': the hero button must be visible'); console.log('note:', label, which, 'not visible at this width (bar collapsed)'); await ctx.close(); continue; }
    await btn.click();
    await page.waitForSelector('#signupModal.open', { timeout: 15000 }).catch(() => {});
    ok(await page.locator('#signupModal.open').count() === 1, label + ' ' + which + ': the sign-up sheet opens');
    ok(await page.inputValue('#signupType') === 'coach', label + ' ' + which + ': coach is chosen');
    ok((await page.textContent('#signupTitle')).trim() === 'Create your coach account', label + ' ' + which + ': coach title');
    if (OUT && which === 'hero') await page.screenshot({ path: path.join(OUT, 'start-free-' + label + '.png') });
    // The lifter's way in: the Lifter tile, on the same sheet.
    const lifter = page.locator('.auth-seg[data-for="signupType"] button[data-v="solo"]');
    ok(await lifter.isVisible(), label + ': the Lifter tile is visible on the sheet');
    await lifter.click();
    ok(await page.inputValue('#signupType') === 'solo', label + ': tapping Lifter switches to lifter sign-up');
    ok((await page.textContent('#signupTitle')).trim() === 'Create your account', label + ': lifter title');
    await ctx.close();
  }
}
// The bar's Start free stays put while the page scrolls (the owner, 15 Dec: "the start free button keeps going and
// coming back"). Until then it hid whenever any page Start button was on screen: five changes in one pass down. Now it
// may change only at the opening's own Start free: once going down, once coming back up, whatever the speed, with
// motion or without. The opening's Start free keeps its crimson the whole way (it went ink and back under Log set).
async function barTrace(vp, opts) {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  await page.route(/supabase\.co|plausible\.io/, (r) => r.abort());
  await page.goto(BASE + 'index.html', { waitUntil: 'load' });
  await page.waitForTimeout(600);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const ys = [];
  const up = (a, b, s) => { for (let y = a; y <= b; y += s) ys.push(y); };
  const down = (a, b, s) => { for (let y = a; y >= b; y -= s) ys.push(y); };
  if (opts.pattern === 'updown') { up(0, maxY * 0.6, opts.step); down(Math.round(maxY * 0.6), maxY * 0.25, opts.step); up(Math.round(maxY * 0.25), maxY, opts.step); down(maxY, 0, opts.step); ys.push(0); }
  else { up(0, maxY, opts.step); ys.push(maxY); down(maxY, 0, opts.step); ys.push(0); }
  let prev = null, flips = 0, heroQuiet = 0;
  const where = [];
  for (const y of ys) {
    if (opts.jump) await page.evaluate((y) => scrollTo(0, y), y);
    else await page.mouse.wheel(0, y - await page.evaluate(() => scrollY));
    await page.waitForTimeout(opts.wait);
    const s = await page.evaluate(() => {
      const b = document.querySelector('.bar [data-bar="cta"]'), cs = getComputedStyle(b);
      const h = document.querySelector('#heroCta .act-btn'), hb = h.getBoundingClientRect();
      // The page's own state (home.js paintPill), not the computed visibility: hiding waits out a short fade, so a quick
      // sample would miss the change it is counting. That the class really hides it is checked at rest, below.
      return { shown: b.closest('.bar').classList.contains('has-pill') && cs.display !== 'none', vis: cs.visibility, heroQuiet: hb.bottom > 0 && hb.top < innerHeight && h.classList.contains('is-quiet'), y: Math.round(scrollY) };
    });
    if (s.heroQuiet) heroQuiet++;
    if (prev !== null && s.shown !== prev) { flips++; where.push(s.y + (s.shown ? ' shown' : ' hidden')); }
    prev = s.shown;
  }
  // At rest at the top the pill is really hidden; at rest below the opening it is really there.
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(700);
  const topVis = await page.evaluate(() => getComputedStyle(document.querySelector('.bar [data-bar="cta"]')).visibility);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight * 0.5)); await page.waitForTimeout(700);
  const midVis = await page.evaluate(() => getComputedStyle(document.querySelector('.bar [data-bar="cta"]')).visibility);
  await ctx.close();
  return { flips, heroQuiet, where, rest: topVis === 'hidden' && midVis === 'visible' };
}
for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 393, height: 852 }]) {
  const tag = vp.width + 'x' + vp.height;
  const runs = [['slow', { step: 50, wait: 90 }], ['fast', { step: 450, wait: 40, jump: true }], ['up mid-page', { step: 80, wait: 70, pattern: 'updown' }]];
  if (vp.width === 1440 || vp.width === 393) runs.push(['reduced motion', { step: 100, wait: 60, reduced: true }]);
  for (const [name, o] of runs) {
    const r = await barTrace(vp, o);
    // A plain pass (down then up) crosses the opening's button twice: two changes. Up mid-page turns below it: still two.
    ok(r.flips === 2, tag + ' ' + name + ': the bar\'s Start free changes ' + r.flips + ' times (exactly 2: hidden at the top, shown below the opening): ' + r.where.join(', '));
    ok(r.rest, tag + ' ' + name + ': at rest the pill is hidden at the top and shown mid-page');
    ok(r.heroQuiet === 0, tag + ' ' + name + ': the opening\'s Start free keeps its crimson (' + r.heroQuiet + ' samples ink)');
  }
}
// Inside the iPhone app (html.native) the website is an inert template: no Start free is drawn; the welcome stays.
{
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 POWALIFTA-iOS' });
  const page = await ctx.newPage();
  await page.route(/supabase\.co|plausible\.io/, (r) => r.abort());
  await page.addInitScript(() => { document.documentElement.classList.add('native'); });
  await page.goto(BASE + 'index.html', { waitUntil: 'load' }).catch(() => {});
  ok(await page.locator('#nativeWelcome').count() === 1, 'app: #nativeWelcome present');
  console.log('note: app check is a smoke test only (html.native forced by a script, not the real shell)');
  await ctx.close();
}
await browser.close();
console.log('home-start-free: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
