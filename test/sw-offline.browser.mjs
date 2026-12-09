#!/usr/bin/env node
/*
 * sw.js offline (audit 9 Dec PROD-10, PROD-11), Playwright on a local static server (nothing leaves this machine;
 * Supabase and every other site are refused). One online visit to the lifter demo, then offline:
 *   - the shell holds supabase.js and every script and stylesheet athlete.html names (PROD-11);
 *   - /athlete.html?tab=coach opens the dashboard, not the website's homepage (PROD-10);
 *   - a page never visited (/faq.html) says it's offline instead of showing the homepage (PROD-10);
 *   - the homepage itself still opens from the cache.
 *     node test/sw-offline.browser.mjs     (NODE_PATH=…/node_modules for playwright-core; CHROME_PATH optional)
 * Exits 2 (not 0) when Playwright is missing: a test that did not run is not a pass.
 */
import path from 'node:path';
import net from 'node:net';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch (e) {
  try { ({ chromium } = createRequire(path.join(process.env.NODE_PATH || '.', '..', 'x.js'))('playwright-core')); }
  catch (e2) { console.log('sw-offline.browser: playwright-core not installed'); process.exit(2); }
}
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const port = process.env.PORT ? Number(process.env.PORT) : await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const BASE = 'http://127.0.0.1:' + port;
await new Promise((r) => setTimeout(r, 800));
const CHROME = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const browser = await chromium.launch(CHROME ? { executablePath: CHROME, headless: true } : { headless: true });
try {
  const ctx = await browser.newContext();
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1:\d+\/).*/, (r) => r.abort());   // only this server
  const page = await ctx.newPage();
  await page.goto(BASE + '/athlete.html?demo=1', { waitUntil: 'load' });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  // The precache runs in the worker after the dashboard asks; wait for supabase.js and a lifter script to land.
  const want = ['/supabase.js', '/lifter-home.js', '/train.css', '/clubs.js', '/progress.css'];
  const cached = await page.waitForFunction(async (w) => {
    const c = await caches.open('powa-v3');
    const got = await Promise.all(w.map((u) => c.match(u)));
    return got.every(Boolean) ? true : null;
  }, want, { timeout: 20000, polling: 300 }).then(() => true, () => false);
  ok(cached, 'after one visit the shell holds supabase.js and the lifter\'s own scripts and styles: ' + want.join(', '));
  const names = await page.evaluate(async () => (await (await caches.open('powa-v3')).keys()).map((r) => new URL(r.url).pathname));
  const athleteHtml = fs.readFileSync(path.join(ROOT, 'athlete.html'), 'utf8');
  const local = [...athleteHtml.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(?!https?:|\/\/|data:)\/?([A-Za-z0-9_.\/-]+\.(?:js|css))"/g)].map((m) => '/' + m[1]);
  const missing = local.filter((u) => !names.includes(u));
  ok(missing.length === 0, 'every script and stylesheet athlete.html names is cached: missing ' + JSON.stringify(missing));

  await ctx.setOffline(true);
  const p2 = await ctx.newPage();
  await p2.goto(BASE + '/athlete.html?demo=1&tab=coach', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const served = await p2.evaluate(() => location.pathname + ' ' + document.title + ' ' + !!document.querySelector('.s-home'));
  const isDash = await p2.evaluate(() => !!document.querySelector('[data-pane]') && !document.querySelector('.s-home'));
  ok(isDash, 'offline, /athlete.html?demo=1&tab=coach (never visited with that query) opens the dashboard, not the homepage: ' + served);
  await p2.goto(BASE + '/faq.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const faq = await p2.evaluate(() => document.body.innerText);
  ok(/You.re offline/.test(faq) && !/Built for the barbell/i.test(faq), 'offline, a page never visited says it is offline: ' + faq.slice(0, 80));
  await p2.goto(BASE + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
  ok(await p2.evaluate(() => !!document.querySelector('.s-home, #nativeWelcome')), 'offline, the homepage still opens from the cache');
} finally {
  await browser.close();
  server.kill();
}
console.log(`\nsw-offline.browser: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
