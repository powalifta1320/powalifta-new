// What a test suite needs that the repo doesn't carry (playwright-core, PGlite, puppeteer, git history), found the
// same way by every suite, and a missing one said out loud.
//
// Before 9 Dec 2026 (audit TRUTH-32) a suite without its dependency printed "skipped" and exited 0, so a run that
// tested nothing looked green. Now a suite that cannot run prints a NOT RUN line and exits 3 (a failure), unless the
// person running it says skips are fine for this run with POWA_ALLOW_SKIP=1 (it still prints the NOT RUN line).
//
// Where a dependency is looked for, in order:
//   1. an explicit path: PLAYWRIGHT_CORE=/…/node_modules/playwright-core, PGLITE=/…/@electric-sql/pglite/dist/index.js
//   2. a normal import (a node_modules beside the repo or above it, or a global install Node can see)
//   3. every folder in NODE_PATH (ESM ignores NODE_PATH on its own; this honours it)
//   4. the shared tools folders on this Mac (SHARED_DIRS below: ~/powalifta-merge-wt/.pw/node_modules, which holds
//      playwright-core and @electric-sql/pglite, then the old audit-backend-pglite one), so no env var is needed
// Set-up notes for each are in test/README.md, "What the suites need".
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// Folders outside the repo that hold the test tools on this Mac (decision D54). Never add a node_modules to the repo.
const HOME = process.env.HOME || '';
export const SHARED_DIRS = [
  path.join(HOME, 'powalifta-merge-wt', '.pw', 'node_modules'),
  path.join(HOME, 'powalifta-merge-wt', 'audit-backend-pglite', 'node_modules'),
];

export const ALLOW_SKIP = process.env.POWA_ALLOW_SKIP === '1';
export const NOT_RUN_EXIT = 3;

export const SETUP = {
  'playwright-core': 'set NODE_PATH to a node_modules that has playwright-core (on this Mac: NODE_PATH=~/powalifta-merge-wt/.pw/node_modules), or npm i -g playwright-core; a Chromium too: CHROME_PATH=…, or npx playwright install chromium',
  '@electric-sql/pglite': 'install @electric-sql/pglite@0.3.14 into ~/powalifta-merge-wt/.pw/node_modules (outside the repo; found without any env var), or set PGLITE=<that folder>/node_modules/@electric-sql/pglite/dist/index.js',
  'puppeteer': 'not needed: the check uses playwright-core when it is there (see playwright-core); otherwise npm i -g puppeteer',
};

// Say a suite (or part of one) did not run. `fatal` false = print and let the suite go on (a part skipped); the
// suite must then end with exitFor(…) so the skip still decides the exit code.
const skipped = [];
export function notRun(who, what, howToFix, fatal = true) {
  const line = `NOT RUN: ${who}: ${what}.` + (howToFix ? ` To run it: ${howToFix}.` : '') +
    (ALLOW_SKIP ? ' (allowed: POWA_ALLOW_SKIP=1)' : ' This counts as a failure; POWA_ALLOW_SKIP=1 allows it.');
  console.log(line);
  skipped.push(what);
  if (fatal) process.exit(ALLOW_SKIP ? 0 : NOT_RUN_EXIT);
}
// The exit code for a suite that ran: its own failures first, then any part that did not run.
export function exitFor(failures) {
  if (failures) return 1;
  if (skipped.length && !ALLOW_SKIP) return NOT_RUN_EXIT;
  return 0;
}

function nodePathDirs() {
  return (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean).map((d) => d.replace(/^~(?=$|\/)/, process.env.HOME || '~'));
}

// Import a package by name, honouring an explicit path variable and NODE_PATH. Returns the module, or null.
export async function tryImport(name, envVar) {
  const explicit = envVar && process.env[envVar];
  if (explicit) {
    try { return await import(pathToFileURL(path.resolve(explicit)).href); } catch (e) { /* fall through */ }
    try { const r = createRequire(path.join(path.resolve(explicit), 'x.js')); return await import(pathToFileURL(r.resolve(name)).href); } catch (e) { /* fall through */ }
  }
  try { return await import(name); } catch (e) { /* fall through */ }
  for (const dir of [...nodePathDirs(), ...SHARED_DIRS]) {
    if (!fs.existsSync(path.join(dir, ...name.split('/')))) continue;
    try {
      const r = createRequire(path.join(dir, 'x.js'));
      return await import(pathToFileURL(r.resolve(name)).href);
    } catch (e) { /* next */ }
  }
  return null;
}

// Import a package or stop the suite with a NOT RUN line.
export async function need(name, who, envVar) {
  const m = await tryImport(name, envVar);
  if (m) return m;
  notRun(who, `${name} is not installed`, SETUP[name] || `npm i ${name}`);
  return null;
}

// The two everyone uses.
export async function needChromium(who) {
  const m = await need('playwright-core', who, 'PLAYWRIGHT_CORE');
  return offlineChromium(m.chromium || (m.default && m.default.chromium));
}

// NO SUITE DEPENDS ON THE INTERNET (join-3, 10 Dec). The app's pages load Archivo from Google Fonts (a render-blocking
// stylesheet: "load" waits for it) and html2canvas from cdnjs, and a few suites let those through: a slow or dead
// network made page.goto time out and a run of train-like-counts fail 20 checks. Every context a suite makes through
// needChromium now answers every request to a host that isn't this machine itself:
//   - Google Fonts: the repo's own Archivo (fonts/archivo-tw.woff2, the public pages' file) under the same family name.
//     (Until 23 Dec the real font was fetched first: with a dead lookup every page waited 4 s and one in eight hung until
//     page.goto timed out.) POWA_LIVE_FONTS=1 fetches the real stylesheet and font again.
//   - anything else (Supabase, Plausible, cdnjs, images): refused. A suite's own routes (registered later) still win.
// POWA_ONLINE=1 turns this off.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]|[a-z0-9-]+\.localhost)$/i;
const LOCAL_FONT = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fonts', 'archivo-tw.woff2');
const FALLBACK_CSS = "@font-face { font-family: 'Archivo'; src: url(https://fonts.gstatic.com/powa-local/archivo-tw.woff2) format('woff2'); font-weight: 100 900; font-stretch: 62% 125%; font-display: swap; }";
export async function keepOffline(ctx) {
  if (process.env.POWA_ONLINE === '1' || !ctx || typeof ctx.route !== 'function') return;
  const outside = (url) => { try { const u = new URL(url); return /^(https?|wss?):$/.test(u.protocol) && !LOCAL_HOST.test(u.hostname); } catch (e) { return false; } };
  const fetchSoon = async (route, ms) => { if (process.env.POWA_LIVE_FONTS !== '1') return null; try { const r = await route.fetch({ timeout: ms }); return r && r.ok() ? r : null; } catch (e) { return null; } };
  await ctx.route(outside, async (route) => {
    const u = new URL(route.request().url());
    try {
      if (u.hostname === 'fonts.gstatic.com' && u.pathname.startsWith('/powa-local/')) {
        return await route.fulfill({ status: 200, contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(LOCAL_FONT) });
      }
      if (u.hostname === 'fonts.googleapis.com') {
        const r = await fetchSoon(route, 4000);
        return r ? await route.fulfill({ response: r }) : await route.fulfill({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: FALLBACK_CSS });
      }
      if (u.hostname === 'fonts.gstatic.com') {
        const r = await fetchSoon(route, 6000);
        return r ? await route.fulfill({ response: r }) : await route.abort('blockedbyclient');
      }
      return await route.abort('blockedbyclient');
    } catch (e) { /* the page or context closed meanwhile */ }
  });
}
// chromium, with keepOffline on every context its browsers make (newContext, newPage, launchPersistentContext).
export function offlineChromium(chromium) {
  if (!chromium || chromium.__powaOffline) return chromium;
  const wrapBrowser = (browser) => {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...a) => { const c = await newContext(...a); await keepOffline(c); return c; };
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...a) => { const p = await newPage(...a); await keepOffline(p.context()); return p; };
    return browser;
  };
  return new Proxy(chromium, {
    get(t, k) {
      if (k === '__powaOffline') return true;
      if (k === 'launch') return async (...a) => wrapBrowser(await t.launch(...a));
      if (k === 'launchPersistentContext') return async (...a) => { const c = await t.launchPersistentContext(...a); await keepOffline(c); return c; };
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    }
  });
}
export async function needPGlite(who) {
  const m = await need('@electric-sql/pglite', who, 'PGLITE');
  return m.PGlite || (m.default && m.default.PGlite);
}

// For a suite with a PGlite part: the PGlite class, or null after a non-fatal NOT RUN line for that part (end the
// suite with exitFor(…) so the skipped part still decides the exit code).
export async function maybePGlite(who, part) {
  const m = await tryImport('@electric-sql/pglite', 'PGLITE');
  if (m) return m.PGlite || (m.default && m.default.PGlite);
  notRun(who, part + ' (@electric-sql/pglite is not installed)', SETUP['@electric-sql/pglite'], false);
  return null;
}
