/*
 * Shared set-up for the job scripts (test/jobs/*.mjs): how many clicks and keys a real job takes.
 *
 * Each job opens a demo (nothing saves, nothing leaves this machine: Supabase and Plausible are refused,
 * the service worker is blocked), does the job the way a practised person would, and prints
 *   - clicks: trusted pointer clicks or taps
 *   - keys:   key presses, modifiers alone not counted (Shift+Tab is one key, Cmd+V is one key)
 *   - the check: what the app's own data holds afterwards, never what the screen looks like.
 *
 * Needs playwright-core and a Chromium (not repo dependencies, like test/uiscan.mjs):
 *     CHROME_PATH=/path/to/chrome-headless-shell node test/jobs/<job>.mjs [repoRoot]
 * repoRoot defaults to this checkout, so the same script measures any tree: main, a branch, a merge.
 */
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

export const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const LIVE_HOSTS = ['supabase.co', 'plausible.io', 'googleapis.com', 'gstatic.com'];

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
function reachable(url) {
  return new Promise((resolve) => {
    const r = http.get(url, (res) => { res.resume(); resolve(res.statusCode < 500); });
    r.on('error', () => resolve(false));
    r.setTimeout(500, () => { r.destroy(); resolve(false); });
  });
}

/** Serve a checkout on a free local port. Returns { base, stop }. */
export async function serve(root) {
  const port = await freePort();
  const proc = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 80; i++) { if (await reachable(base + 'styles.css')) return { base, stop: () => proc.kill() }; await new Promise((r) => setTimeout(r, 100)); }
  proc.kill();
  throw new Error('could not serve ' + root);
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

/**
 * Open one page of the app. opts: { width, height, phone, native, fonts, tour }.
 *   tour:   leave the demo's guided tour to open by itself (default: marked as seen, so the job meets the app).
 *   native: the iPhone app's own layout (its class on <html>, its safe areas), as test/uiscan.mjs sets it up.
 *   fonts:  let the app's fonts load (Google Fonts), for a job that measures where things sit. Nothing of the
 *           lifter's goes with that request; Supabase and Plausible stay refused.
 * Returns { page, counts(), resetCounts(), close(), errors }.
 */
export async function open(root, urlPath, opts = {}) {
  const srv = await serve(root);
  const exe = process.env.CHROME_PATH || undefined;
  const refused = opts.fonts ? LIVE_HOSTS.filter((h) => !/googleapis|gstatic/.test(h)) : LIVE_HOSTS;
  const browser = await chromium.launch(Object.assign(exe ? { executablePath: exe } : {},
    { args: ['--host-resolver-rules=' + refused.map((h) => `MAP ${h} ~NOTFOUND, MAP *.${h} ~NOTFOUND`).join(', ')] }));
  const ctx = await browser.newContext(Object.assign({
    viewport: { width: opts.width || 1440, height: opts.height || 900 },
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  }, opts.phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}, opts.native ? { userAgent: IPHONE_UA } : {}));
  // The demo's guided tour (demo-tour.js, 26 Nov) opens by itself on a first visit and takes the first taps.
  // A job measures the app, so the tour is marked as seen unless the job asks for it (opts.tour).
  if (!opts.tour) await ctx.addInitScript(() => { try { ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1')); } catch (e) {} });
  // The lifter's morning check (daily-check.js, 27 Nov) opens by itself on the first open of a day. A job measures the app,
  // so it is kept quiet unless the job asks for it (opts.daily); the scanner and the site captures set the same key.
  if (!opts.daily) await ctx.addInitScript(() => { try { localStorage.setItem('powa-daily-quiet', '1'); } catch (e) {} });
  if (opts.native) {
    await ctx.addInitScript(() => {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
      try { ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1')); localStorage.setItem('powa-consent', 'essential'); } catch (e) {}
    });
  }
  await ctx.addInitScript(() => {
    const c = { clicks: 0, keys: 0, pastes: 0 };
    const MOD = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);
    addEventListener('keydown', (e) => { if (e.isTrusted && !MOD.has(e.key) && !e.repeat) c.keys++; }, true);
    // detail 0 = a click made by Enter or Space on a focused control: that press was already counted as a key.
    addEventListener('click', (e) => { if (e.isTrusted && e.detail > 0) c.clicks++; }, true);
    addEventListener('paste', (e) => { if (e.isTrusted) c.pastes++; }, true);
    window.__jobCounts = c;
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  if (opts.native) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34, left: 0, leftMax: 0, right: 0, rightMax: 0 } }).catch(() => {});
  }
  await page.goto(srv.base + urlPath, { waitUntil: 'load' });
  return {
    page, errors, base: srv.base,
    counts: () => page.evaluate(() => Object.assign({}, window.__jobCounts)),
    resetCounts: () => page.evaluate(() => { const c = window.__jobCounts; c.clicks = 0; c.keys = 0; c.pastes = 0; }),
    close: async () => { await browser.close(); srv.stop(); },
  };
}

/** Print one job's result as a line a person can read and a line a script can read. */
export function report(job, tree, r) {
  const total = r.clicks + r.keys;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${job}  [${tree}]  ${r.clicks} clicks + ${r.keys} keys = ${total}` + (r.note ? '  (' + r.note + ')' : ''));
  if (!r.ok && r.why) console.log('     ' + r.why);
  console.log('JOB ' + JSON.stringify(Object.assign({ job, tree, total }, r)));
}

export function treeName(root) { return path.basename(path.resolve(root)); }
