#!/usr/bin/env node
/*
 * The first-session journey (8 Dec 2026 audit): sign-up → a coach → a first program → the first logged session →
 * the coach sees it and answers. Checks the fixes from that audit on the demos (Playwright; nothing leaves this
 * machine: Supabase and Plausible are refused, the service worker is blocked).
 *
 *     node test/journey.browser.mjs
 * Needs playwright-core (NODE_PATH or a local install) and a Chromium (CHROME_PATH=… for a headless shell).
 */
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch (e) {
  try { ({ chromium } = createRequire(path.join(process.env.NODE_PATH || '.', '..', 'x.js'))('playwright-core')); }
  catch (e2) { console.log('journey.browser: playwright-core not installed (npm i playwright-core, or NODE_PATH=…/node_modules)'); process.exit(0); }
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let BASE = process.env.BASE, server = null;
if (!BASE) {
  const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  BASE = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 60; i++) {
    const up = await new Promise((res) => { const c = net.createConnection({ host: '127.0.0.1', port }, () => { c.end(); res(true); }); c.on('error', () => res(false)); });
    if (up) break;
    await new Promise(r => setTimeout(r, 100));
  }
}
let fails = 0;
const ok = (c, m, more) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (more ? '  (' + more + ')' : '')); if (!c) fails++; };

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

// One page in the iPhone app's own layout (or a laptop), with the demo's tour and the morning check marked as seen.
async function open(url, o = {}) {
  const phone = o.phone !== false;
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, serviceWorkers: 'block' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|plausible\.io|googleapis\.com|gstatic\.com/, (r) => r.abort());
  await ctx.addInitScript(([native, extra]) => {
    if (native) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential');
      localStorage.setItem('powa-daily-quiet', '1');
      ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      Object.keys(extra || {}).forEach((k) => localStorage.setItem(k, extra[k]));
    } catch (e) {}
  }, [phone, o.storage || {}]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + url, { timeout: 60000 });
  await page.waitForTimeout(o.wait || 2600);
  return { page, errors, close: () => ctx.close() };
}

/* ---------- Fix 1: an invite code that didn't link waits on the Coach tab, with the reason ---------- */
{
  const kept = JSON.stringify({ code: 'USED12', reason: 'used', at: Date.now() });
  const t = await open('athlete.html?demo=1&solo=1&tab=coach', { storage: { 'powa-join-pending': kept } });
  const s = await t.page.evaluate(() => {
    const i = document.getElementById('joinCode'), w = document.querySelector('.join-code-why');
    return { code: i ? i.value : null, why: w ? w.textContent : null, shown: !!(i && i.getBoundingClientRect().height) };
  });
  ok(s.code === 'USED12', 'the Coach tab holds the code that did not link', 'code ' + s.code);
  ok(!!s.why && /new link/.test(s.why), 'and says why, in words', s.why || 'no line');
  ok(t.errors.length === 0, 'no script errors on the Coach tab', t.errors[0]);
  await t.close();
  const u = await open('athlete.html?demo=1&solo=1&tab=coach');
  const none = await u.page.evaluate(() => ({ code: (document.getElementById('joinCode') || {}).value, why: !!document.querySelector('.join-code-why') }));
  ok(!none.code && !none.why, 'nothing waiting: an empty box and no line');
  await u.close();
}

await browser.close();
if (server) server.kill();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
