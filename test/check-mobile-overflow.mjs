#!/usr/bin/env node
/*
 * 375px horizontal-overflow regression check.
 *
 * Loads each page in a headless Chromium at 375px and asserts
 * document.documentElement.scrollWidth <= innerWidth (+1px tolerance) — i.e. the
 * page never scrolls sideways. This is the automated guard for the class of
 * mobile bugs fixed in the native/mobile pass (overflow-x, safe-area, off-edge
 * panels/buttons).
 *
 * Needs playwright-core (NODE_PATH, as the other browser suites) or puppeteer; neither is a
 * committed dependency (keeps the repo build-step free):
 *     NODE_PATH=…/node_modules node test/check-mobile-overflow.mjs
 * Without either it prints NOT RUN and exits 3 (POWA_ALLOW_SKIP=1 allows it): a check that
 * did not run is never reported as a pass.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { tryImport, notRun } from './need.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Public pages + the demo dashboards (?demo=1 = no network/native, pure layout).
const PAGES = [
  'index.html', 'marketplace.html', 'leaderboard.html', 'guides.html',
  'guide-rpe.html', 'guide-e1rm.html', 'guide-dots.html', 'guide-peaking.html',
  'exercises.html', 'tools.html', 'tools-dots.html', 'tools-rpe.html', 'tools-plates.html', 'tools-attempts.html', 'about.html', 'faq.html', 'privacy.html', 'terms.html', 'vs-google-sheets.html', 'for-coaches.html',
  'athlete.html?demo=1', 'coach.html?demo=1',
];
const WIDTH = 375, TOL = 1;

// playwright-core first (the other browser suites use it, see need.mjs), puppeteer if that is what is installed.
let browser, page;
const pw = await tryImport('playwright-core', 'PLAYWRIGHT_CORE');
if (pw) {
  const chromium = pw.chromium || (pw.default && pw.default.chromium);
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  page = await browser.newPage({ viewport: { width: WIDTH, height: 812 }, deviceScaleFactor: 2 });
} else {
  const pp = await tryImport('puppeteer');
  if (!pp) notRun('check-mobile-overflow', 'neither playwright-core nor puppeteer is installed', 'NODE_PATH=…/node_modules with playwright-core (see test/README.md), or npm i -g puppeteer');
  const puppeteer = pp.default || pp;
  browser = await puppeteer.launch({ args: ['--no-sandbox'] });
  page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: 812, deviceScaleFactor: 2 });
}
const settle = pw ? 'networkidle' : 'networkidle2';

// Over http, as a visitor gets the pages (file:// breaks the homepage's root-relative paths: 4182 px wide). BASE=… or a
// python3 server on a free port.
let BASE = process.env.BASE, server = null;
if (!BASE) {
  const net = await import('node:net'), { spawn } = await import('node:child_process');
  const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  BASE = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 50; i++) {
    const up = await new Promise((res) => { const c = net.createConnection({ host: '127.0.0.1', port }, () => { c.end(); res(true); }); c.on('error', () => res(false)); });
    if (up) break; await new Promise((r) => setTimeout(r, 100));
  }
}
BASE = BASE.replace(/\/?$/, '/');

let failures = 0;
for (const rel of PAGES) {
  const [file, query] = rel.split('?');
  const url = BASE + file + (query ? '?' + query : '');
  try {
    await page.goto(url, { waitUntil: settle, timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 400)); // let fx/layout settle
    const { sw, iw } = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    }));
    if (sw > iw + TOL) { console.log(`  ✗ ${rel}  scrollWidth=${sw} > innerWidth=${iw}  (+${sw - iw}px)`); failures++; }
    else { console.log(`  ✓ ${rel}  (${sw} <= ${iw})`); }
  } catch (e) {
    console.log(`  ✗ ${rel}  could not load: ${e.message}`); failures++;   // a page that didn't load was not checked
  }
}

await browser.close();
if (server) server.kill();
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}: ${PAGES.length - failures}/${PAGES.length} pages have no horizontal overflow at ${WIDTH}px`);
process.exit(failures > 0 ? 1 : 0);
