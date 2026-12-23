#!/usr/bin/env node
// site-trust (14 Dec 2026): the homepage's roster calculator, the funnel's Plausible events (track.js) and the
// POWALIFTA vs Google Sheets page. Supabase and Plausible's own script are refused; window.plausible is stubbed where
// the events are checked. Light theme (the website's), desk 1440 and phone 393.
//   BASE=http://127.0.0.1:<port>/ node test/site-trust.browser.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { needChromium } from './need.mjs';
const chromium = await needChromium('site-trust.browser');
const BASE = (process.env.BASE || 'http://127.0.0.1:4991').replace(/\/+$/, '') + '/';
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const GO = { waitUntil: 'domcontentloaded', timeout: 30000 };

async function ctxFor(vp, o = {}) {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', colorScheme: 'light', reducedMotion: o.motion ? 'no-preference' : 'reduce' });
  await ctx.route(/supabase\.co|plausible\.io|fonts\.g/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('powa-consent', 'all'); } catch (e) {} });
  return ctx;
}
// A page whose window.plausible records every call (name, props) and calls back at once, as Plausible does.
async function stubbed(ctx, url, o = {}) {
  const page = await ctx.newPage();
  const events = [];
  await page.exposeBinding('__rec', (_s, j) => events.push(JSON.parse(j)));
  await page.addInitScript((native) => {
    window.__powaTrackTest = true;
    if (native) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };   // the head's native-detect snippet then tags html.native, as in the app
    window.plausible = function (n, o) { window.__rec(JSON.stringify([n, (o && o.props) || null])); if (o && o.callback) o.callback(); };
  }, !!o.native);
  await page.goto(BASE + url, GO);
  await page.waitForFunction(() => typeof window.powaTrack === 'function' || document.documentElement.classList.contains('native'), null, { timeout: 15000 }).catch(() => {});
  return { page, events };
}
const named = (events, n) => events.filter((e) => e[0] === n);

// ---------------------------------------------------------------- 1. the roster calculator
{
  const want = {
    1: ['Free', '$0', '$0'], 3: ['Free', '$0', '$0'], 4: ['Basic', '$24.99', '$6.25'], 10: ['Basic', '$24.99', '$2.50'],
    11: ['Pro', '$49.99', '$4.54'], 25: ['Pro', '$49.99', '$2.00'], 26: ['Premium', '$99.99', '$3.85'], 60: ['Premium', '$99.99', '$1.67'],
  };
  for (const [label, vp] of [['1440', { width: 1440, height: 900 }], ['393', { width: 393, height: 852 }]]) {
    const ctx = await ctxFor(vp);
    const page = await ctx.newPage();
    await page.goto(BASE + 'index.html', GO);
    await page.locator('#scale').scrollIntoViewIfNeeded();
    ok(await page.locator('#pricing').count() === 1, label + ': #pricing kept');
    const box0 = await page.locator('#scale-cap').boundingBox();
    const heights = new Set();
    for (const n of Object.keys(want)) {
      await page.fill('#rcNum', String(n));
      const got = [await page.textContent('#rcPlan'), await page.textContent('#rcPrice'), await page.textContent('#rcPer')].map((s) => s.trim());
      ok(got.join('|') === want[n].join('|'), label + ': ' + n + ' lifters reads ' + want[n].join(', ') + ' (got ' + got.join(', ') + ')');
      const on = await page.$$eval('#scale .band', (b) => b.findIndex((x) => x.classList.contains('is-on')));
      ok(on === ['Free', 'Basic', 'Pro', 'Premium'].indexOf(want[n][0]), label + ': ' + n + ' lifters lights its band');
      ok(Number(await page.inputValue('#rcRange')) === Math.min(60, +n), label + ': the slider follows the typed count ' + n);
      heights.add(Math.round((await page.locator('#scale-cap').boundingBox()).height));
    }
    // The fee: the share of coaching income, and nothing moves as the numbers change.
    await page.fill('#rcNum', '20');
    await page.fill('#rcFee', '150');
    ok((await page.textContent('#rcShare')).includes('$49.99 of the $3,000 you take a month: 1.7%'), label + ': 20 lifters at $150 is 1.7%');
    await page.fill('#rcNum', '2');
    ok((await page.textContent('#rcShare')).includes('0%'), label + ': free plan takes 0%');
    await page.fill('#rcNum', '300');
    ok((await page.textContent('#rcNote')).includes('no upper limit'), label + ': past 25 says no upper limit');
    heights.add(Math.round((await page.locator('#scale-cap').boundingBox()).height));
    ok(heights.size === 1, label + ': the calculator keeps its height as values change (' + [...heights].join(', ') + ' vs first ' + Math.round(box0.height) + ')');
    // Keyboard: the slider's Home / End / arrows.
    await page.focus('#rcRange');
    await page.keyboard.press('Home');
    ok((await page.inputValue('#rcNum')) === '1' && (await page.textContent('#rcPlan')).trim() === 'Free', label + ': Home on the slider is 1 lifter, Free');
    await page.keyboard.press('End');
    ok((await page.inputValue('#rcNum')) === '60', label + ': End on the slider is 60');
    await page.keyboard.press('ArrowLeft');
    ok((await page.inputValue('#rcNum')) === '59', label + ': an arrow moves one lifter');
    ok(/Premium/.test(await page.getAttribute('#rcRange', 'aria-valuetext')), label + ': the slider says its plan to a screen reader');
    const tab = await page.$eval('#rcRange', (e) => getComputedStyle(e.closest('.rc').querySelector('#rcPrice')).fontVariantNumeric);
    ok(/tabular-nums/.test(tab), label + ': prices are tabular');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label + ': homepage has no sideways scroll');
    if (OUT) { await page.fill('#rcNum', '20'); await page.fill('#rcFee', '150'); await page.locator('#scale').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, 'pricing-' + label + '.png') }); }
    await ctx.close();
  }
}

// ---------------------------------------------------------------- 2. the funnel's events
{
  const ctx = await ctxFor({ width: 1440, height: 900 });
  await ctx.route(/\/coach\.html\?demo=1/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>demo</p>' }));
  // Demo opened, from the hero, with its role.
  let { page, events } = await stubbed(ctx, 'index.html');
  ok(named(events, 'pageview').length === 1, 'the pageview still goes (count ' + named(events, 'pageview').length + ')');
  await page.click('#heroCta .demo-pick a[aria-label="Try the demo as a coach"]');
  await page.waitForURL(/\/coach\.html\?demo=1/, { timeout: 5000 }).catch(() => {});
  const demo = named(events, 'Demo opened');
  ok(demo.length === 1 && demo[0][1].role === 'coach' && demo[0][1].source === 'hero', 'Demo opened {role: coach, source: hero} (' + JSON.stringify(demo) + ')');
  // (the real app's demo since 48fcc02, 18 Dec; it was /coach-preview)
  ok(/\/coach\.html\?demo=1/.test(page.url()), 'the demo link still goes to the demo after the event (' + page.url() + ')');
  await page.close();

  // Signup started, from the hero's Start free; Pricing used; Signup completed's sanitising and once-only.
  ({ page, events } = await stubbed(ctx, 'index.html'));
  await page.click('#heroCta a.act-btn');
  await page.waitForTimeout(400);
  let st = named(events, 'Signup started');
  ok(st.length === 1 && st[0][1].role === 'coach' && st[0][1].source === 'hero', 'Signup started {role: coach, source: hero} (' + JSON.stringify(st) + ')');
  await page.waitForSelector('#signupModal.open', { timeout: 20000 }).catch(() => {});
  ok(await page.isVisible('#signupCoachNote'), 'the coach path shows its commitment line');
  await page.click('.auth-seg[data-for="signupType"] button[data-v="solo"]');
  ok(!(await page.isVisible('#signupCoachNote')), 'the lifter path hides the coach line');
  st = named(events, 'Signup started');
  ok(st.length === 2 && st[1][1].role === 'lifter' && st[1][1].kind === 'solo' && st[1][1].source === 'switch', 'switching to Lifter counts a lifter start (' + JSON.stringify(st[1] || null) + ')');
  await page.evaluate(() => { document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open')); });
  await page.fill('#rcFee', '175');
  await page.fill('#rcNum', '12');
  const pu = named(events, 'Pricing used');
  ok(pu.length === 2 && pu.some((e) => e[1].action === 'fee') && pu.some((e) => e[1].action === 'roster'), 'Pricing used, once for the fee and once for the count (' + JSON.stringify(pu) + ')');
  ok(!JSON.stringify(events).includes('175'), 'the fee typed is never sent');
  const r = await page.evaluate(() => {
    const a = powaTrack('T clean', { role: 'Coach', email: 'sam@example.com', source: 'a@b', plan: '123456789', name: 'Sam' });
    const k1 = powaTrackOnce('Signup completed', 'email:sam@example.com', { role: 'coach', method: 'email' });
    const k2 = powaTrackOnce('Signup completed', 'email:SAM@example.com ', { role: 'coach', method: 'email' });
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('powa-ev:'));
    return { a, k1, k2, keys };
  });
  const clean = named(events, 'T clean');
  ok(r.a && clean.length === 1 && JSON.stringify(clean[0][1]) === '{"role":"coach"}', 'props are an allow-list of plain words (' + JSON.stringify(clean) + ')');
  ok(r.k1 === true && r.k2 === false && named(events, 'Signup completed').length === 1, 'a milestone fires once per account');
  ok(r.keys.length === 1 && !/sam|example|@/.test(r.keys[0]), 'the once-flag holds a hash, never the email (' + r.keys.join() + ')');
  ok(!events.some((e) => /@/.test(JSON.stringify(e[1] || {}))), 'no event carries an email');
  await page.close();

  // In a demo: milestones are silent, a demo's own event goes.
  ({ page, events } = await stubbed(ctx, 'index.html?demo=1'));
  const d = await page.evaluate(() => [powaTrack('Signup completed', { role: 'coach' }), powaTrack('Program created', { role: 'coach' }), powaTrack('Demo action', { role: 'coach', action: 'log-set' }, { demo: true })]);
  ok(d[0] === false && d[1] === false && d[2] === true, 'in ?demo=1 only the demo\'s own event fires (' + d.join() + ')');
  ok(!named(events, 'Signup completed').length && named(events, 'Demo action').length === 1, 'nothing but Demo action was sent from the demo');
  await page.close();
  await ctx.close();
}
// Silent without Plausible, off the real host, and inside the app.
{
  const ctx = await ctxFor({ width: 1440, height: 900 });
  const page = await ctx.newPage();
  const sent = [];
  page.on('request', (q) => { if (/plausible\.io\/api\/event/.test(q.url())) sent.push(q.url()); });
  await page.goto(BASE + 'index.html', GO);
  await page.waitForFunction(() => typeof window.powaTrack === 'function', null, { timeout: 15000 });
  const r = await page.evaluate(() => {
    const local = powaTrack('Demo opened', { role: 'coach' });            // localhost: not powalifta.com
    window.__powaTrackTest = true; const keep = window.plausible; delete window.plausible;
    let none; try { none = powaTrack('Demo opened', { role: 'coach' }); } catch (e) { none = 'threw'; }
    let cb = false; powaTrack('Demo opened', null, { callback: () => { cb = true; } });
    localStorage.setItem('plausible_ignore', 'true'); window.plausible = keep;
    const out = powaTrack('Demo opened', { role: 'coach' });
    localStorage.removeItem('plausible_ignore');
    return { local, none, cb, out, q: (window.plausible.q || []).filter((a) => a[0] !== 'pageview').length };
  });
  ok(r.local === false, 'off powalifta.com nothing is sent');
  ok(r.none === false, 'with no Plausible on the page, nothing and no error');
  ok(r.cb === true, 'a link waiting on an event still goes when Plausible is missing');
  ok(r.out === false, '"Essential only" (plausible_ignore) sends nothing');
  ok(r.q === 0 && sent.length === 0, 'no custom event queued or requested (' + r.q + ', ' + sent.length + ')');
  await ctx.close();
}
{
  const ctx = await ctxFor({ width: 393, height: 852 });
  const { page, events } = await stubbed(ctx, 'index.html', { native: true });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({
    fn: typeof window.powaTrack === 'function' ? powaTrack('Demo opened', { role: 'coach' }) : 'no-track',
    pricing: !!(document.getElementById('pricing') && document.getElementById('pricing').offsetParent),
    price: /\$24\.99|\$49\.99|\$99\.99|first 3 lifters/i.test(document.body.innerText),
  }));
  ok(r.fn === false || r.fn === 'no-track', 'inside the app (html.native) track.js sends nothing (' + r.fn + ')');
  ok(!named(events, 'Demo opened').length, 'no Demo opened from the app');
  ok(!r.pricing && !r.price, 'html.native shows no pricing and no price line');
  await ctx.close();
  // The Sheets page inside the app: its price row and price lines are .web-only.
  const ctx2 = await ctxFor({ width: 393, height: 852 });
  const p2 = await ctx2.newPage();
  await p2.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }; });
  await p2.goto(BASE + 'vs-google-sheets.html', GO);
  await p2.waitForTimeout(600);
  ok(!/\$24\.99|first 3 lifters|Free for 3 lifters/i.test(await p2.evaluate(() => document.body.innerText)), 'the Sheets page in the app shows no prices');
  await ctx2.close();
}

// ---------------------------------------------------------------- 3. the Sheets page
for (const [label, vp] of [['1440', { width: 1440, height: 900 }], ['393', { width: 393, height: 852 }]]) {
  const ctx = await ctxFor(vp);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + 'vs-google-sheets.html', GO);
  await page.waitForTimeout(1200);
  const r = await page.evaluate(() => {
    const crimson = [...document.querySelectorAll('body *')].filter((e) => {
      const cs = getComputedStyle(e), b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && /220, 38, 55|dc2637/i.test(cs.backgroundImage + ' ' + cs.backgroundColor);
    }).map((e) => e.textContent.trim());
    const text = document.body.innerText;
    const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { JSON.parse(s.textContent); return true; } catch (e) { return false; } });
    return {
      over: document.documentElement.scrollWidth - window.innerWidth, crimson,
      h1: [...document.querySelectorAll('h1')].length, dash: /—/.test(text), ld,
      table: !!document.querySelector('table.vs-table'), imgs: [...document.querySelectorAll('main img')].map((i) => i.getAttribute('src')),
      cta: document.querySelector('.s-actions .btn-primary') && document.querySelector('.s-actions .btn-primary').getAttribute('href'),
    };
  });
  ok(r.over <= 0, label + ': no sideways scroll (' + r.over + ')');
  ok(r.crimson.length === 1 && r.crimson[0] === 'Start free', label + ': one crimson action, Start free (' + JSON.stringify(r.crimson) + ')');
  ok(r.cta === '/index.html#signup-coach', label + ': Start free opens coach sign-up');
  ok(r.h1 === 1 && !r.dash, label + ': one h1, no em dashes');
  ok(r.ld.length === 1 && r.ld.every(Boolean), label + ': JSON-LD parses');
  ok(r.imgs.length === 2 && r.imgs.every((s) => /^\/site-img\/home\//.test(s)), label + ': real captures from site-img only');
  ok(!errors.length, label + ': no page errors (' + errors.join(' | ') + ')');
  if (OUT) await page.screenshot({ path: path.join(OUT, 'vs-google-sheets-' + label + '.png'), fullPage: true });
  await ctx.close();
}
// ---------------------------------------------------------------- 4. the coaches' page (for-coaches.html, 23 Dec)
for (const [label, vp] of [['1440', { width: 1440, height: 900 }], ['1000', { width: 1000, height: 650 }], ['393', { width: 393, height: 852 }]]) {
  const ctx = await ctxFor(vp);
  const page = await ctx.newPage();
  const errors = [], missing = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (q) => { if (q.status() >= 400 && q.url().startsWith(BASE)) missing.push(q.url()); });
  await page.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
  await page.goto(BASE + 'for-coaches.html', GO);
  await page.waitForTimeout(1000);
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } await new Promise((r) => setTimeout(r, 400)); });
  const r = await page.evaluate(() => {
    const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const text = document.body.innerText, imgs = [...document.querySelectorAll('main img')];
    return {
      over: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll('h1').length, text,
      asks: [...document.querySelectorAll('main .btn-primary')].filter(vis).map((e) => e.innerText.trim() + ' ' + e.getAttribute('href')),
      demo: !!document.querySelector('main a[href="/coach.html?demo=1"]'), sheet: !!document.querySelector('main a[href="/bring-your-spreadsheet.html"]'),
      prices: [...document.querySelectorAll('.s-co-plans > div')].map((d) => d.innerText.replace(/\s+/g, ' ').trim()).join(' | '),
      imgs: imgs.map((i) => [i.currentSrc, i.naturalWidth > 0, !!i.alt, i.hasAttribute('width') && i.hasAttribute('height')]),
      eager: imgs.filter((i) => i.loading !== 'lazy').length,
      small: [...document.querySelectorAll('main a')].filter((a) => vis(a) && a.getBoundingClientRect().height < 44).map((a) => a.innerText),
      cls: window.__cls, ld: [...document.querySelectorAll('script[type="application/ld+json"]')].every((s) => { try { JSON.parse(s.textContent); return true; } catch (e) { return false; } }),
    };
  });
  const n = 'for-coaches ' + label;
  ok(r.over <= 0, n + ': no sideways scroll (' + r.over + ')');
  ok(r.h1 === 1 && !/[\u2014\u{1F300}-\u{1FAFF}]/u.test(r.text), n + ': one h1, no em dashes, no emoji');
  ok(r.asks.length === 2 && r.asks[0] === 'Open the coach demo /coach.html?demo=1' && r.asks[1] === 'Try it free with 3 lifters /index.html#signup-coach', n + ': try it first: the demo on top, coach sign-up at the end (' + JSON.stringify(r.asks) + ')');
  ok(r.demo && r.sheet, n + ': the demo and Bring your spreadsheet are linked');
  ok(r.prices === 'Up to 3 lifters Free | 4 to 10 lifters $24.99 a month | 11 to 25 lifters $49.99 a month | 26 lifters or more $99.99 a month', n + ': the homepage\'s prices (' + r.prices + ')');
  ok(/It is new/.test(r.text), n + ': says it is new');
  ok(r.imgs.length === 9 && r.imgs.every((i) => /\/site-img\/coaches(-light)?\//.test(i[0]) && i[1] && i[2] && i[3]) && r.eager === 1, n + ': nine real screens, each loaded, described and sized, all but the first lazy');
  ok(vp.width >= 760 || r.imgs.every((i) => /-ph-|today-/.test(i[0])), n + ': a phone gets the phone\'s screens');
  ok(r.cls < 0.001, n + ': nothing moves as the pictures arrive (' + r.cls + ')');
  ok(!r.small.length, n + ': every link in the page is 44 px to tap (' + r.small.join(', ') + ')');
  ok(r.ld && !errors.length && !missing.length, n + ': JSON-LD parses, no page errors, nothing missing (' + errors.concat(missing).join(' | ') + ')');
  await ctx.close();
}
{
  // Inside the iPhone app: no price, no plan talk (Apple 3.1.1), and no pictures (its bundle has no site-img/).
  const ctx = await ctxFor({ width: 393, height: 852 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }; });
  await page.goto(BASE + 'for-coaches.html', GO);
  await page.waitForTimeout(600);
  const t = await page.evaluate(() => ({ main: document.querySelector('main').innerText, imgs: [...document.querySelectorAll('main img')].filter((i) => i.offsetParent).length, ask: [...document.querySelectorAll('main .btn-primary')].filter((b) => b.offsetParent)[0].innerText.trim() }));
  ok(!/\$\d|3 lifters|roster size|\bplan\b|No card|time limit/i.test(t.main.replace(/Plan attempts/g, '')), 'for-coaches in the app: no price and no plan talk');
  ok(t.imgs === 0 && t.ask === 'Start coaching', 'for-coaches in the app: no pictures, and the ask reads Start coaching (' + t.ask + ')');
  await ctx.close();
}
// The homepage at both sizes, light, for the report.
if (OUT) for (const [label, vp] of [['1440', { width: 1440, height: 900 }], ['393', { width: 393, height: 852 }]]) {
  const ctx = await ctxFor(vp);
  const page = await ctx.newPage();
  await page.goto(BASE + 'index.html', GO);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, 'home-hero-' + label + '.png') });
  await page.goto(BASE + 'index.html#signup-coach', GO);
  await page.waitForSelector('#signupModal.open', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'signup-coach-' + label + '.png') });
  await ctx.close();
}
await browser.close();
console.log('site-trust: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
