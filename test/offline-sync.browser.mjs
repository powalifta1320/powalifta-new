#!/usr/bin/env node
/*
 * Offline recovery against real server failures (Playwright; nothing leaves this machine).
 *
 * test/offline-sync.html loads the app's own sync code (app.js) over the real Supabase client (supabase.js,
 * db.js). Every request to Supabase is answered at the network layer by a small in-memory server below,
 * which fails the way the real one does: 503s, a dropped connection, an insert that LANDED but whose reply
 * never came back (the retry then meets a duplicate key), an expired session (401), five refusals in a row
 * (the set goes "stuck"), an undo and a weigh-in that keep failing. After each one the server must hold
 * exactly what the lifter did: every set once, nothing extra, nothing lost, the undo applied.
 *
 *     node test/offline-sync.browser.mjs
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
  catch (e2) { console.log('offline-sync.browser: playwright-core not installed (npm i playwright-core, or NODE_PATH=…/node_modules)'); process.exit(0); }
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
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// ---- the fake Supabase: tables in memory, and a script of what the next requests meet ----
const rows = { workout_logs: new Map(), bodyweight: new Map() };
let script = [];           // per request, in order: 'ok' | 503 | 500 | 401 | 'drop' | 'landed-no-reply'
let seen = [];             // every request that reached "the server": { method, table }
const next = () => (script.length ? script.shift() : 'ok');
const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
async function handle(route) {
  const req = route.request();
  const url = new URL(req.url());
  const m = url.pathname.match(/\/rest\/v1\/([a-z_]+)/);
  if (!m) return route.fulfill(json(200, {}));          // auth and anything else: a quiet empty answer
  const table = m[1], method = req.method();
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
  seen.push({ method, table });
  const step = next();
  const cors = { 'access-control-allow-origin': '*' };
  if (step === 'drop') return route.abort('connectionreset');
  if (step === 503 || step === 500) return route.fulfill({ ...json(step, { message: 'upstream unavailable' }), headers: cors });
  if (step === 401) return route.fulfill({ ...json(401, { code: 'PGRST301', message: 'JWT expired' }), headers: cors });
  const t = rows[table] || (rows[table] = new Map());
  if (method === 'POST') {
    const body = JSON.parse(req.postData() || '[]');
    const list = Array.isArray(body) ? body : [body];
    const upsert = /resolution=merge-duplicates/.test(req.headers()['prefer'] || '');
    const keyOf = (r) => (table === 'bodyweight' ? r.athlete_id + '|' + r.date : r.id);
    if (!upsert && list.some(r => t.has(keyOf(r)))) {
      return route.fulfill({ ...json(409, { code: '23505', message: 'duplicate key value violates unique constraint "' + table + '_pkey"' }), headers: cors });
    }
    list.forEach(r => t.set(keyOf(r), r));
    if (step === 'landed-no-reply') return route.abort('connectionreset');   // saved, but the phone never hears
    return route.fulfill({ status: 201, headers: cors, body: '' });
  }
  if (method === 'DELETE') {
    const ids = (url.searchParams.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',').map(s => s.replace(/"/g, '')).filter(Boolean);
    ids.forEach(id => t.delete(id));
    return route.fulfill({ status: 204, headers: cors, body: '' });
  }
  if (method === 'PATCH') {   // an update: PostgREST answers the rows it changed (select=id)
    const ids = (url.searchParams.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',').map(s => s.replace(/"/g, '')).filter(Boolean);
    const patch = JSON.parse(req.postData() || '{}');
    const hit = ids.filter(id => t.has(id));
    hit.forEach(id => t.set(id, Object.assign({}, t.get(id), patch)));
    return route.fulfill({ ...json(200, hit.map(id => ({ id }))), headers: cors });
  }
  return route.fulfill({ ...json(200, []), headers: cors });
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ serviceWorkers: 'block' });
await ctx.route(/supabase\.co/, handle);
await ctx.route(/plausible\.io|fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/, (r) => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(BASE + 'test/offline-sync.html');
await page.waitForFunction(() => typeof window.flushPendingLogs === 'function' || typeof flushPendingLogs === 'function');
await page.evaluate(() => {
  window._user = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Test lifter' };
  window.toast = () => {};   // the toasts are the app's; this page has no toast host
  Object.keys(localStorage).filter(k => /powa/i.test(k)).forEach(k => localStorage.removeItem(k));
});

const setScript = (s) => { script = s.slice(); };
const mkLog = (n) => ({ id: 'log-' + n + '-' + Math.random().toString(36).slice(2, 8), athleteId: '00000000-0000-4000-8000-0000000000a1', lift: 'squat', variant: 'Competition',
  exerciseName: '', weight: 180 + n, reps: 3, rpe: 8, e1rm: 200, e1rmComp: 200, date: '2026-11-20', note: '' });
const state = () => page.evaluate(() => ({
  queued: _readPendingLogs().map(l => l.id), stuck: _stuckLogs().map(l => l.id),
  outbox: _readOutbox().map(e => e.key), stuckChanges: _stuckChanges().map(e => e.key),
  banner: (document.querySelector('#powa-conn-banner .pcb-text') || {}).textContent || '',
}));
const call = (fn, arg) => page.evaluate(([f, a]) => window[f] ? window[f](a) : eval(f)(a), [fn, arg]);
const flushLogs = () => page.evaluate(() => flushPendingLogs());
const flushOut = () => page.evaluate(() => flushOutbox());
const onServer = (id) => rows.workout_logs.has(id);

// 1. Server down (503) at the moment of logging, still down at the first retry, then back.
{
  const l = mkLog(1); setScript([503, 503, 'ok']);
  await call('persistAddLog', l);
  let s = await state();
  ok(s.queued.includes(l.id) && !onServer(l.id), '503 while logging: the set waits on the phone');
  await flushLogs(); s = await state();
  ok(s.queued.includes(l.id), '503 again at the retry: still waiting, not dropped');
  await flushLogs(); s = await state();
  ok(!s.queued.length && onServer(l.id), 'server back: the set lands, the queue is empty');
}
// 2. Connection drops mid-request.
{
  const l = mkLog(2); setScript(['drop', 'ok']);
  await call('persistAddLog', l);
  ok((await state()).queued.includes(l.id) && !onServer(l.id), 'dropped connection: the set waits');
  await flushLogs();
  ok(!(await state()).queued.length && onServer(l.id), 'reconnect: it lands once');
}
// 3. The insert LANDED but the reply was lost: the retry meets a duplicate key and must count it as saved.
{
  const l = mkLog(3); setScript(['landed-no-reply', 'ok']);
  await call('persistAddLog', l);
  ok((await state()).queued.includes(l.id) && onServer(l.id), 'saved but no reply: the phone keeps it, the server has it');
  const before = rows.workout_logs.size;
  await flushLogs();
  const s = await state();
  ok(!s.queued.length && rows.workout_logs.size === before, 'the retry hits the duplicate, clears the queue, nothing doubled');
}
// 4. Expired session (401): waits, then goes up.
{
  const l = mkLog(4); setScript([401, 'ok']);
  await call('persistAddLog', l);
  ok((await state()).queued.includes(l.id), '401 JWT expired: the set waits');
  await flushLogs();
  ok(!(await state()).queued.length && onServer(l.id), 'after the refresh: it lands');
}
// 5. Refused at the save and five sends after it: "stuck", named in the banner, still kept; then it lands.
{
  const l = mkLog(5); setScript([500, 500, 500, 500, 500, 500, 'ok']);
  await call('persistAddLog', l);
  for (let i = 0; i < 5; i++) await flushLogs();   // the failed save, then five failed sends (only sends count)
  let s = await state();
  ok(s.queued.includes(l.id), 'five refusals: the set is still on the phone');
  ok(s.stuck.includes(l.id), 'and it is "stuck" (the Not synced yet sheet lists it)');
  await page.evaluate(() => _refreshConnBanner()); s = await state();
  ok(/1 set not synced/.test(s.banner), 'the banner says so: "' + s.banner + '"');
  await flushLogs(); s = await state();
  ok(!s.queued.length && !s.stuck.length && onServer(l.id), 'the next good send clears it');
}
// 6. Twenty sets logged offline, a flaky reconnect: each lands exactly once, in the end all of them.
{
  const ls = Array.from({ length: 20 }, (_, i) => mkLog(100 + i));
  setScript(Array(20).fill('drop'));
  for (const l of ls) await call('persistAddLog', l);
  ok((await state()).queued.length === 20, 'twenty sets offline: twenty waiting');
  setScript(['ok', 503, 'ok', 'landed-no-reply', 'ok', 'drop', 'ok', 'ok', 500, 'ok']);
  for (let i = 0; i < 6 && (await state()).queued.length; i++) await flushLogs();
  const s = await state();
  ok(!s.queued.length && ls.every(l => onServer(l.id)), 'flaky reconnect: all twenty on the server, queue empty (' + s.queued.length + ' left)');
}
// 7. An undo (delete) that fails six times is never dropped: the set doesn't stay on the account by accident.
{
  const l = mkLog(7); setScript(['ok']);
  await call('persistAddLog', l);
  ok(onServer(l.id), 'a set logged and saved');
  setScript([503, 503, 503, 503, 503, 503, 503]);
  await call('persistDeleteLog', l.id);
  for (let i = 0; i < 6; i++) await flushOut();
  let s = await state();
  ok(s.outbox.includes('dlog:' + l.id) && onServer(l.id), 'undo refused 7 times: still queued (it used to be dropped after 5)');
  ok(s.stuckChanges.includes('dlog:' + l.id), 'and listed as stuck');
  setScript(['ok']); await flushOut(); s = await state();
  ok(!onServer(l.id) && !s.outbox.length, 'server back: the undo lands, the set is gone from the account');
}
// 8. A weigh-in that keeps failing is never dropped either.
{
  setScript([503, 503, 503, 503, 503, 503]);
  await page.evaluate(() => _enqueueOutbox('bw', { athleteId: '00000000-0000-4000-8000-0000000000a1', date: '2026-11-20', weight: 83.1 }, 'bw:2026-11-20'));
  for (let i = 0; i < 6; i++) await flushOut();
  let s = await state();
  ok(s.outbox.includes('bw:2026-11-20') && !rows.bodyweight.size, 'weigh-in refused 6 times: still queued');
  const txt = await page.evaluate(() => stuckChangeText(_stuckChanges()[0], 'kg'));
  ok(txt === 'Weigh-in 83.1 kg, 2026-11-20', 'the sheet names it: "' + txt + '"');
  setScript(['ok']); await flushOut(); s = await state();
  ok(!s.outbox.length && rows.bodyweight.size === 1, 'server back: the weigh-in lands once');
}
// 9. A set logged offline with its RPE skipped, rated while it still waits: it goes up once, with the rating.
{
  const l = Object.assign(mkLog(9), { rpe: 0, e1rm: 0, e1rmComp: 0 }); setScript(['drop']);
  await call('persistAddLog', l);
  ok(!onServer(l.id), 'logged offline, RPE skipped: waiting');
  await page.evaluate((id) => persistUpdateLog({ id, rpe: 8.5, e1rm: 205, e1rmComp: 205 }), l.id);
  ok(!(await state()).outbox.length, 'rated while waiting: the queued copy carries it, no separate update');
  setScript(['ok']); await flushLogs();
  const row = rows.workout_logs.get(l.id);
  ok(row && Number(row.rpe) === 8.5 && Number(row.e1rm_comp) === 205, 'it lands once, with RPE 8.5 and its estimate');
}
// 10. A set already saved, rated while the server is down: the update waits, then lands; never dropped.
{
  const l = Object.assign(mkLog(10), { rpe: 0, e1rm: 0, e1rmComp: 0 }); setScript(['ok']);
  await call('persistAddLog', l);
  ok(onServer(l.id) && Number(rows.workout_logs.get(l.id).rpe) === 0, 'saved with no RPE');
  setScript([503, 503, 503, 503, 503, 503]);
  await page.evaluate((id) => persistUpdateLog({ id, rpe: 9, e1rm: 210, e1rmComp: 210 }), l.id);
  for (let i = 0; i < 5; i++) await flushOut();
  ok((await state()).outbox.includes('ulog:' + l.id), 'rating refused 6 times: still queued');
  setScript(['ok']); await flushOut();
  ok(Number(rows.workout_logs.get(l.id).rpe) === 9 && !(await state()).outbox.length, 'server back: the rating lands');
}
// 11. A rating for a row the server doesn't have yet (its insert still on the way) is retried, not counted as done.
{
  const id = 'log-not-there-yet';
  setScript(['ok']);
  await page.evaluate((id) => _enqueueOutbox('updateLog', { id, rpe: 8, e1rm: 200, e1rmComp: 200 }, 'ulog:' + id), id);
  await flushOut();
  ok((await state()).outbox.includes('ulog:' + id), 'an update that matched no row stays queued');
  rows.workout_logs.set(id, { id, rpe: 0 }); setScript(['ok']); await flushOut();
  ok(Number(rows.workout_logs.get(id).rpe) === 8 && !(await state()).outbox.length, 'once the row is there, it lands');
}
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
console.log(fails ? fails + ' FAILED' : 'all passed', '(' + seen.length + ' requests reached the fake server)');
await browser.close();
if (server) server.kill();
process.exit(fails ? 1 : 0);
