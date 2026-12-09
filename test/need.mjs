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
// Set-up notes for each are in test/README.md, "What the suites need".
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export const ALLOW_SKIP = process.env.POWA_ALLOW_SKIP === '1';
export const NOT_RUN_EXIT = 3;

export const SETUP = {
  'playwright-core': 'set NODE_PATH to a node_modules that has playwright-core (on this Mac: NODE_PATH=~/powalifta-merge-wt/.pw/node_modules), or npm i -g playwright-core; a Chromium too: CHROME_PATH=…, or npx playwright install chromium',
  '@electric-sql/pglite': 'npm i @electric-sql/pglite in a folder outside the repo, then PGLITE=<that folder>/node_modules/@electric-sql/pglite/dist/index.js (or put that node_modules in NODE_PATH)',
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
  for (const dir of nodePathDirs()) {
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
  return m.chromium || (m.default && m.default.chromium);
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
