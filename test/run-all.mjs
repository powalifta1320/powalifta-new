#!/usr/bin/env node
// Every suite in test/, one after another, with one line each: ran and passed, FAILED, or NOT RUN (a dependency
// missing; see need.mjs and test/README.md "What the suites need"). Exit 0 only when every suite ran and passed.
// POWA_ALLOW_SKIP=1 lets NOT RUN suites through (they are still listed). Nothing here reaches the network: the
// browser suites refuse Supabase and Plausible themselves.
//
//   NODE_PATH=~/powalifta-merge-wt/.pw/node_modules CHROME_PATH=… PORT=4617 node test/run-all.mjs [--no-browser] [--scan]
//
// The browser suites that expect a server on the repo root get one (python3 -m http.server on PORT, default 4320);
// journey, offline-sync and social-sign-in start their own. --scan adds the small-stuff scanner (slow: ~400 screens).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const PORT = Number(process.env.PORT || 4320);
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'powa-run-all-'));

const node = (f, extra = []) => ({ name: f, cmd: process.execPath, argv: [path.join('test', f), ...extra] });
const suites = [node('run-unit-tests.js')];
for (const f of fs.readdirSync(path.join(ROOT, 'test')).sort()) {
  if (/\.test\.(mjs|cjs)$/.test(f)) suites.push(node(f));
}
if (!args.has('--no-browser')) {
  for (const f of fs.readdirSync(path.join(ROOT, 'test')).sort()) if (/\.browser\.mjs$/.test(f)) suites.push({ ...node(f), server: !/^(journey|offline-sync|social-sign-in)\./.test(f) });
  suites.push({ ...node('check-mobile-overflow.mjs') });
  if (args.has('--scan')) suites.push({ ...node('uiscan.mjs', [path.join(tmp, 'uiscan')]), server: true, base: BASE + '/' });
}

const up = (port) => new Promise((res) => { const c = net.createConnection({ host: '127.0.0.1', port }, () => { c.end(); res(true); }); c.on('error', () => res(false)); });
let server = null;
async function ensureServer() {
  if (server || await up(PORT)) return;
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50 && !(await up(PORT)); i++) await new Promise((r) => setTimeout(r, 100));
}

// The count each suite prints last, in whichever of the house styles it uses.
function countOf(out) {
  const lines = out.trim().split('\n').reverse();
  for (const l of lines) {
    if (/RESULT:|passed|failed|\bok\b|PASS|FAIL|checks?|\d+\s*\/\s*\d+/.test(l) && /\d/.test(l)) return l.trim().slice(0, 140);
  }
  return '';
}

const rows = [];
for (const s of suites) {
  if (s.server) await ensureServer();
  const t0 = Date.now();
  const env = { ...process.env, ...(s.server ? { BASE: s.base || BASE } : {}) };
  const res = await new Promise((resolve) => {
    let out = '';
    const p = spawn(s.cmd, s.argv, { cwd: ROOT, env });
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const kill = setTimeout(() => p.kill('SIGKILL'), (/uiscan/.test(s.name) ? 180 : 15) * 60 * 1000);   // the scanner takes over an hour
    p.on('close', (code) => { clearTimeout(kill); resolve({ code, out }); });
  });
  fs.writeFileSync(path.join(tmp, s.name + '.txt'), res.out);
  const notRunLine = (res.out.match(/^NOT RUN: .*$/m) || [''])[0];
  const status = res.code === null ? 'FAILED (stopped after its time limit)' : res.code === 0 ? (notRunLine ? 'NOT RUN (allowed)' : 'passed') : res.code === 3 && notRunLine ? 'NOT RUN' : 'FAILED (exit ' + res.code + ')';
  const row = { suite: s.name, status, count: notRunLine ? notRunLine.slice(0, 160) : countOf(res.out), secs: Math.round((Date.now() - t0) / 1000) };
  rows.push(row);
  console.log(`${row.status.padEnd(18)} ${row.suite.padEnd(38)} ${String(row.secs).padStart(4)}s  ${row.count}`);
}
if (server) server.kill();

const bad = rows.filter((r) => r.status !== 'passed' && !(r.status === 'NOT RUN (allowed)'));
console.log(`\n${rows.filter((r) => r.status === 'passed').length} passed, ${rows.filter((r) => r.status.startsWith('FAILED')).length} failed, ` +
  `${rows.filter((r) => r.status.startsWith('NOT RUN')).length} not run, of ${rows.length} suites. Full output: ${tmp}`);
process.exit(bad.length ? 1 : 0);
