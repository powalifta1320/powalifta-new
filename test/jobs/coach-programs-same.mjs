#!/usr/bin/env node
/*
 * Is the coach website's Programs page the same on two builds when ?solo=1 is not in the address?
 * For each state: the picture, the page's words and the browser-storage keys, on each build, each captured twice
 * (so a state that is not steady on ONE build is reported as noise, not as a difference).
 *
 *   CHROME_PATH=… node test/jobs/coach-programs-same.mjs <beforeRoot> <afterRoot> <outDir>
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright-core';
import { serve } from './lib.mjs';

const [BEFORE, AFTER, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const P = 'coach-preview/desk/programs.html';
const STATES = [
  ['library dark', P + '?theme=dark&reset=1'],
  ['library light', P + '?theme=light&reset=1'],
  ['week simple dark', P + '?theme=dark&reset=1#id=demo-d6&week=5'],
  ['week simple light', P + '?theme=light&reset=1#id=demo-d6&week=5'],
  ['week advanced dark', P + '?theme=dark&reset=1#id=demo-d6&week=5&view=week'],
  ['block advanced dark', P + '?theme=dark&reset=1#id=demo-d6&view=block'],
  ['block advanced light', P + '?theme=light&reset=1#id=demo-d6&view=block'],
  ['template dark', P + '?theme=dark&reset=1#tab=templates&tpl=tpl-strength-block'],
  ['fresh coach dark', P + '?theme=dark&reset=1&fresh=1'],
  ['start a block dark', P + '?theme=dark&reset=1#id=demo-d6&start=next'],
];
const exe = process.env.CHROME_PATH || undefined;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const sha = (b) => crypto.createHash('sha1').update(b).digest('hex').slice(0, 10);

async function capture(base, url, tourSeen) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route(/supabase\.co|plausible\.io/, (r) => r.abort('blockedbyclient'));
  if (tourSeen) await ctx.addInitScript(() => { try { ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1')); } catch (e) {} });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 140)));
  await page.goto(base + url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.fonts && document.fonts.status === 'loaded').catch(() => {});
  await page.waitForTimeout(2600);
  const png = await page.screenshot();
  const info = await page.evaluate(() => ({
    text: document.body.innerText,
    keys: Object.keys(localStorage).sort().join(' '),
    tour: document.querySelectorAll('.dtour').length,
    solo: document.documentElement.classList.contains('solo'),
    nodes: document.querySelectorAll('body *:not(script)').length,   // what a person can meet; script tags are compared by their list below
    scripts: [...document.scripts].map((s) => (s.getAttribute('src') || '').replace(/\?.*$/, '')).filter(Boolean).join(' '),
    path: location.pathname + location.search,
  }));
  await ctx.close();
  return { png, errs, ...info };
}

const b = await serve(BEFORE), a = await serve(AFTER);
let same = 0, differ = 0, noisy = 0;
const rows = [];
for (const tourSeen of [true, false]) {
  for (const [name, url] of (tourSeen ? STATES : STATES.slice(0, 1).concat(STATES.slice(2, 3)))) {
    const label = name + (tourSeen ? '' : ' (tour not seen)');
    const b1 = await capture(b.base, url, tourSeen), b2 = await capture(b.base, url, tourSeen);
    const a1 = await capture(a.base, url, tourSeen), a2 = await capture(a.base, url, tourSeen);
    const steady = sha(b1.png) === sha(b2.png) && sha(a1.png) === sha(a2.png);
    const pic = sha(b1.png) === sha(a1.png) || sha(b1.png) === sha(a2.png) || sha(b2.png) === sha(a1.png) || sha(b2.png) === sha(a2.png);
    const text = b1.text === a1.text, keys = b1.keys === a1.keys, tour = b1.tour === a1.tour, nodes = b1.nodes === a1.nodes;
    // the after build adds one script file (solo.js) and loads the tour through a small inline loader: compare the rest
    const strip = (s) => s.split(' ').filter((x) => !/solo\.js$/.test(x)).sort().join(' ');
    const scripts = strip(b1.scripts) === strip(a1.scripts);
    const ok = pic && text && keys && tour && nodes && !a1.solo;
    const errs = a1.errs.concat(b1.errs);
    if (ok) same++; else if (!steady && text && keys && tour && nodes) noisy++; else differ++;
    if (!ok) { fs.writeFileSync(path.join(OUT, label.replace(/[^a-z]+/gi, '-') + '-before.png'), b1.png); fs.writeFileSync(path.join(OUT, label.replace(/[^a-z]+/gi, '-') + '-after.png'), a1.png); }
    rows.push(`${ok ? 'same  ' : (!steady && text && keys && tour && nodes ? 'noise ' : 'DIFFER')} ${label}  picture:${pic ? 'same' : 'differs'}${steady ? '' : ' (not steady on one build)'} words:${text ? 'same' : 'differ'} storage:${keys ? 'same' : 'differ'} tour cards:${b1.tour}/${a1.tour} elements:${b1.nodes}/${a1.nodes} scripts:${scripts ? 'same' : 'differ'} solo class:${a1.solo}${errs.length ? ' ERRORS ' + errs[0] : ''}`);
    console.log(rows[rows.length - 1]);
  }
}
// And the solo address opened on its own, with no lifter page around it: where does it go?
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|plausible\.io/, (r) => r.abort('blockedbyclient'));
  const page = await ctx.newPage();
  await page.goto(a.base + P + '?solo=1', { waitUntil: 'load' }).catch(() => {});
  await page.waitForTimeout(2500);
  console.log('solo address on its own lands on: ' + (await page.evaluate(() => location.pathname + location.search)));
  await ctx.close();
}
console.log(`\n${same} states the same, ${noisy} noise, ${differ} different`);
await browser.close(); b.stop(); a.stop();
