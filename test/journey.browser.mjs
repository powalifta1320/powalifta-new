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

/* ---------- Fix 2: the coach's phone hears of a session without a reload; a first session is a job ---------- */
{
  const t = await open('coach.html?demo=1');
  const line = () => t.page.evaluate(() => { const h = document.querySelector('#homeArea'); return h ? h.innerText.replace(/\s+/g, ' ') : ''; });
  // Nobody trained today yet (the demo's sets for today taken out), Home drawn again.
  await t.page.evaluate(() => {
    const d = todayISO();
    Store.update(s => { s.workoutLogs = s.workoutLogs.filter(l => l.date !== d); });
    CoachApp.renderHome();
  });
  await t.page.waitForTimeout(400);
  const before = await line();
  const wk = (txt) => { const m = /This week (\d+) of (\d+)/.exec(txt); return m ? Number(m[1]) : null; };
  ok(wk(before) != null, 'Home before: this week\'s count', before.slice(0, 60));
  // A lifter's set lands (what the live flush does: the Store, then one powa:live).
  await t.page.evaluate(() => {
    const a = Store.get().athletes.find(x => x.coachId === getCurrentUser().id);
    Store.update(s => { s.workoutLogs.push({ id: 'live-1', athleteId: a.id, lift: 'squat', variant: 'Competition', weight: 150, reps: 3, rpe: 8, e1rm: 165, e1rmComp: 165, date: todayISO() }); });
    window._liveWho = a.name.split(' ')[0];
    window.dispatchEvent(new CustomEvent('powa:live', { detail: { kind: 'logs', athleteId: a.id, landed: [a.id] } }));
  });
  await t.page.waitForTimeout(1500);
  const after = await line(), who = await t.page.evaluate(() => window._liveWho);
  ok(wk(after) === wk(before) + 1, 'Home after ' + who + '\'s set, no reload: this week\'s count went up by one', wk(before) + ' then ' + wk(after));
  // A brand-new lifter's one session: a job on Home and an item in the bell.
  await t.page.evaluate(() => {
    const c = getCurrentUser().id;
    Store.update(s => {
      s.athletes.push({ id: 'new-1', name: 'Nora Vale', coachId: c, createdAt: Date.now() - 86400000 * 3 });
      [1, 2, 3].forEach(i => s.workoutLogs.push({ id: 'nv-' + i, athleteId: 'new-1', lift: 'squat', variant: 'Competition', weight: 80, reps: 5, rpe: 7, e1rm: 92, e1rmComp: 92, date: todayISO() }));
    });
    window.dispatchEvent(new CustomEvent('powa:live', { detail: { kind: 'logs', athleteId: 'new-1', landed: ['new-1'] } }));
  });
  await t.page.waitForTimeout(1500);
  const job = await t.page.evaluate(() => {
    const jobs = CoachLifters.clJobs(CoachLifters.model().rows).filter(j => j.r && j.r.athlete && j.r.athlete.id === 'new-1').map(j => j.type);
    return { jobs, bell: computeSignals().filter(x => /^cfirst-new-1-/.test(x.id)).map(x => x.title), home: document.querySelector('#homeArea').innerText.includes('Nora') };
  });
  ok(job.jobs.includes('first'), 'Nora\'s first session is a job', job.jobs.join(','));
  ok(job.bell[0] === 'Nora Vale logged their first session', 'and in the bell', job.bell[0]);
  ok(job.home, 'Home shows Nora without a reload');
  // Nothing redraws under a reply being written.
  const kept = await t.page.evaluate(() => {
    const ta = document.createElement('textarea'); ta.id = 'typing'; document.body.appendChild(ta); ta.focus();
    const host = document.querySelector('#homeArea'); const marker = document.createElement('i'); marker.id = 'still-here'; host.appendChild(marker);
    window.dispatchEvent(new CustomEvent('powa:live', { detail: { kind: 'logs' } }));
    return new Promise(r => setTimeout(() => r(!!document.getElementById('still-here')), 600));
  });
  ok(kept, 'no redraw while the coach is typing');
  ok(t.errors.length === 0, 'no script errors on the coach\'s phone', t.errors[0]);
  await t.close();
}

await browser.close();
if (server) server.kill();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
