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

/* ---------- Fix 3: a comment on any session (phone and laptop), notes kept, the lifter told ---------- */
{
  // The coach's phone: a lifter who trained without leaving a note still gets a Comment box on that session.
  const t = await open('coach.html?demo=1');
  const r = await t.page.evaluate(async () => {
    const c = getCurrentUser().id, d = todayISO();
    Store.update(s => {
      s.athletes.push({ id: 'new-2', name: 'Ola Brandt', coachId: c, createdAt: Date.now() - 86400000 * 2 });
      s.workoutLogs.push({ id: 'ob-1', athleteId: 'new-2', lift: 'bench', variant: 'Competition', weight: 60, reps: 5, rpe: 7, e1rm: 70, e1rmComp: 70, date: d });
    });
    const sent = [], saved = [];
    window._demoMode = false;   // the real save path, with the server and the push stubbed
    DB.upsertCoachComment = async (o) => { saved.push(o); return 'row-1'; };
    DB.sendPush = async (o) => { sent.push(o); return { ok: true }; };
    CoachApp.openLifterOn('new-2', 'notes');
    await new Promise(res => setTimeout(res, 900));
    const btn = [...document.querySelectorAll('.fb-reply-btn')].find(b => /Comment/.test(b.textContent));
    if (!btn) return { btn: false, text: (document.querySelector('[data-pane="lifter"]') || document.body).innerText.slice(0, 200) };
    btn.click();
    await new Promise(res => setTimeout(res, 150));
    const ta = document.querySelector('textarea.fb-input');
    ta.value = 'Good first day. Keep the bar path tight.';
    ta.parentNode.querySelector('button').click();
    await new Promise(res => setTimeout(res, 600));
    const row = Store.get().sessionNotes.find(n => n.athleteId === 'new-2' && n.date === d);
    window._demoMode = true;
    return { btn: true, placeholder: ta.placeholder, saved, sent, row: row ? { note: row.note, cc: row.coachComment } : null, first: firstSessionToReview('new-2') };
  });
  ok(r.btn, 'the phone: a session with no note has a Comment button', r.text);
  if (r.btn) {
    ok(r.placeholder === 'Say something about this session', 'the box asks for a comment, not a reply', r.placeholder);
    ok(r.saved.length === 1 && r.saved[0].athleteId === 'new-2' && r.saved[0].comment === 'Good first day. Keep the bar path tight.', 'saved with the server call that makes a row');
    ok(r.sent.length === 1 && r.sent[0].toUserId === 'new-2' && r.sent[0].category === 'messages', 'the lifter is pinged', JSON.stringify(r.sent[0] || {}));
    ok(r.row && r.row.note === '' && r.row.cc === 'Good first day. Keep the bar path tight.', 'the comment is in the coach\'s data');
    ok(r.first === null, 'and the first-session job is done');
  }
  ok(t.errors.length === 0, 'no script errors on the coach\'s phone', t.errors[0]);
  await t.close();

  // The lifter sees it on Train for that date.
  const l = await open('athlete.html?demo=1');
  const seen = await l.page.evaluate(async () => {
    const d = todayISO(), me = getCurrentUser().id;
    // the demo's own note for today goes first, so the comment shown can only be this one
    Store.update(s => { s.sessionNotes = s.sessionNotes.filter(n => !(n.athleteId === me && n.date === d)); s.sessionNotes.push({ id: 'cc-1', athleteId: me, date: d, note: '', coachComment: 'Lovely session. Same again Thursday.' }); });
    renderToday();
    await new Promise(res => setTimeout(res, 500));
    return document.querySelector('[data-pane="today"]').innerText.includes('Lovely session. Same again Thursday.');
  });
  ok(seen, 'the lifter: the coach\'s comment shows on Train for that date');
  // Between sessions (Ready to train, a rest day): the comment written since the last session, with its day.
  const between = await l.page.evaluate(() => {
    const me = getCurrentUser().id, d = todayISO(), y = _addDaysISO(d, -1);
    // Trained yesterday, nothing since; the coach answered yesterday evening (every other note of theirs taken away).
    Store.update(s => {
      s.workoutLogs = s.workoutLogs.filter(x => !(x.athleteId === me && x.date >= y));
      s.workoutLogs.push({ id: 'yw-1', athleteId: me, lift: 'squat', variant: 'Competition', weight: 100, reps: 5, rpe: 7, e1rm: 130, e1rmComp: 130, date: y });
      s.sessionNotes = s.sessionNotes.filter(n => n.athleteId !== me);
      s.sessionNotes.push({ id: 'yw-n', athleteId: me, date: y, note: '', coachComment: 'Strong yesterday. Rest well.', coachCommentAt: new Date(y + 'T20:00:00').toISOString() });
    });
    const box = document.createElement('div');
    coachWordAlone(box, d);
    const shown = box.innerText.replace(/\s+/g, ' ');
    Store.update(s => { s.workoutLogs.push({ id: 'yw-2', athleteId: me, lift: 'bench', variant: 'Competition', weight: 60, reps: 5, rpe: 7, e1rm: 78, e1rmComp: 78, date: d }); });
    const after = document.createElement('div');
    coachWordAlone(after, d);
    return { shown, after: after.innerText };
  });
  ok(/yesterday’s session/.test(between.shown) && between.shown.includes('Strong yesterday. Rest well.'), 'between sessions: the comment since the last session, with its day', between.shown.slice(0, 80));
  ok(between.after === '', 'once they train again it leaves Train', between.after.slice(0, 60));
  // A note that fails to save waits in the outbox and the screen says so; a retry that meets its own id counts.
  const q = await l.page.evaluate(async () => {
    const realAdd = DB.addNote;
    window._demoMode = false;
    localStorage.removeItem('powa-outbox');
    DB.addNote = () => Promise.reject(new Error('Failed to fetch'));
    const n = { id: 'note-x', athleteId: getCurrentUser().id, date: todayISO(), note: 'Knee ok' };
    const first = await persistAddNote(n);
    const box = JSON.parse(localStorage.getItem('powa-outbox') || '[]');
    DB.addNote = () => Promise.reject(Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }));
    let dupOk = true; try { await _OUTBOX_DISPATCH.note(n); } catch (e) { dupOk = false; }
    DB.addNote = () => Promise.resolve();
    const second = await persistAddNote(Object.assign({}, n, { id: 'note-y' }));
    DB.addNote = realAdd; window._demoMode = true; localStorage.removeItem('powa-outbox');
    return { first, kinds: box.map(e => e.kind + ':' + e.key), dupOk, second };
  });
  ok(q.first === false && q.kinds.join() === 'note:note:note-x', 'a note that fails waits in the outbox', JSON.stringify(q.kinds));
  ok(q.dupOk, 'a retry that meets its own id is a success');
  ok(q.second === true, 'a note that saves says so');
  ok(l.errors.length === 0, 'no script errors on the lifter\'s app', l.errors[0]);
  await l.close();

  // The laptop: the week view offers Comment on a trained session that has no note.
  const k = await open('coach.html?demo=1', { phone: false });
  const dk = await k.page.evaluate(async () => {
    // Arjun's week as the laptop draws it (dkWorkspace): his trained days, with every note of his on them taken away.
    const id = 'demo-a1', r = dkRow(id);
    if (!r) return { none: true };
    const prog = Store.get().programs.find(p => p.athleteId === id);
    const trained = [];
    (prog.weeks || []).forEach(w => (w.days || []).forEach(d => { const x = dkSessDate(d); if (x) trained.push(x); }));
    Store.update(s => { s.sessionNotes = s.sessionNotes.filter(n => n.athleteId !== id); trained.forEach((x, i) => s.workoutLogs.push({ id: 'dk-' + i, athleteId: id, lift: 'squat', variant: 'Competition', weight: 100, reps: 3, rpe: 8, e1rm: 110, e1rmComp: 110, date: x })); });
    const ws = dkWorkspace(dkRow(id) || r, { mode: 'page' });
    document.body.appendChild(ws);
    const notes = [...ws.querySelectorAll('.dk-sess-note')];
    return { trained: trained.length, cards: notes.length, btns: notes.map(n => (n.querySelector('.dk-btn') || {}).textContent || ''), words: notes.map(n => n.innerText.slice(0, 40)) };
  });
  ok(!dk.none && dk.cards > 0 && dk.btns.every(b => b.trim() === 'Comment'), 'the laptop: each trained session with no note has a Comment button', JSON.stringify(dk).slice(0, 200));
  ok(k.errors.length === 0, 'no script errors on the laptop', k.errors[0]);
  await k.close();
}

/* ---------- Also found: the app left open overnight moves Train to today ---------- */
{
  const t = await open('athlete.html?demo=1');
  const r = await t.page.evaluate(() => {
    const sd = document.getElementById('sessionDate'), today = todayISO(), y = _addDaysISO(today, -1), y2 = _addDaysISO(today, -2);
    const out = {};
    const as = (base, val) => { window._sessionDayBase = base; sd.value = val; };
    as(y, y); out.short = rollSessionDayIfStale({ away: 30 * 60 * 1000 }) === false && sd.value === y;   // a late session over midnight
    as(y, y); out.rolled = rollSessionDayIfStale({ away: 8 * 3600 * 1000 }) === true && sd.value === today && window._sessionDayBase === today;
    as(y, y2); out.picked = rollSessionDayIfStale({ away: 8 * 3600 * 1000 }) === false && sd.value === y2;   // a date the lifter chose
    as(today, today); out.same = rollSessionDayIfStale({ away: 8 * 3600 * 1000 }) === false;
    as(today, today);
    return out;
  });
  ok(r.rolled, 'back after a night away: Train moves to today');
  ok(r.short, 'back after 30 minutes over midnight: the session keeps its date');
  ok(r.picked, 'a date the lifter picked is left alone');
  ok(r.same, 'the same day: nothing moves');
  ok(t.errors.length === 0, 'no script errors on Train', t.errors[0]);
  await t.close();
}

/* ---------- Seen on the simulator (8 Dec evening): the year story after one session, and the coach's comment box ---------- */
{
  const t = await open('athlete.html?demo=1');
  // One session this year: the story says "1 set" and "1 session", and its X closes it.
  const r = await t.page.evaluate(async () => {
    const me = getCurrentUser().id, d = todayISO();
    Store.update(s => { s.workoutLogs = [{ id: 'one-1', athleteId: me, lift: 'squat', variant: 'Competition', weight: 100, reps: 3, rpe: 8, e1rm: 110, e1rmComp: 110, date: d }]; });
    window.currentTotal = () => 0;   // no total yet (one squat): the last story counts sessions instead
    openYearWrapped(new Date().getFullYear());
    await new Promise(res => setTimeout(res, 700));
    const texts = () => ({ unit: (document.querySelector('.wrap-unit') || {}).textContent, line: (document.querySelector('.wrap-line') || {}).textContent });
    const first = texts();
    const x = document.querySelector('.wrap-x').getBoundingClientRect();
    return { first, xc: [x.left + x.width / 2, x.top + x.height / 2], n: document.querySelectorAll('.wrap-bars i').length };
  });
  ok(r.first.line === '1 set logged' && r.first.unit === 'session', 'one session: "1 set logged", "session"', JSON.stringify(r.first));
  for (let k = 1; k < r.n; k++) { await t.page.mouse.click(300, 600); await t.page.waitForTimeout(250); }
  const last = await t.page.evaluate(() => ({ unit: (document.querySelector('.wrap-unit') || {}).textContent, done: !!document.querySelector('.wrap-acts') && /Done/.test(document.querySelector('.wrap-acts').textContent) }));
  ok(last.done && last.unit === 'session', 'the last story with no total yet: "1 session", not "1 sessions"', JSON.stringify(last));
  await t.page.mouse.click(r.xc[0], r.xc[1]);
  await t.page.waitForTimeout(250);
  ok(!(await t.page.$('.wrap-mode')), 'a tap on the X closes the story (the card was drawn over it)');
  ok(t.errors.length === 0, 'no script errors in the story', t.errors[0]);
  await t.close();

  // The coach's comment box in focus: its border and ring, not a second outline 2 px out.
  const c = await open('coach.html?demo=1');
  const f = await c.page.evaluate(async () => {
    const me = getCurrentUser().id, d = todayISO();
    Store.update(s => {
      s.athletes.push({ id: 'new-3', name: 'Ida Holm', coachId: me, createdAt: Date.now() - 86400000 });
      s.workoutLogs.push({ id: 'ih-1', athleteId: 'new-3', lift: 'squat', variant: 'Competition', weight: 80, reps: 5, rpe: 7, e1rm: 92, e1rmComp: 92, date: d });
    });
    CoachApp.openLifterOn('new-3', 'notes');
    await new Promise(res => setTimeout(res, 900));
    const btn = [...document.querySelectorAll('.fb-reply-btn')].find(b => /Comment/.test(b.textContent));
    if (!btn) return null;
    btn.click();
    await new Promise(res => setTimeout(res, 200));
    const ta = document.querySelector('textarea.fb-input');
    ta.focus();
    const cs = getComputedStyle(ta);
    return { focused: document.activeElement === ta, outline: cs.outlineStyle, ring: cs.boxShadow };
  });
  ok(f && f.focused && f.outline === 'none' && /0px 0px 0px 3px/.test(f.ring), 'the comment box in focus: one border and its ring, no outline', JSON.stringify(f));
  ok(c.errors.length === 0, 'no script errors on the coach\'s phone', c.errors[0]);
  await c.close();
}

/* ---------- Seen on the staging journey (8 Dec night): the milestone card over the next set, the rest after the last set ---------- */
{
  const t = await open('athlete.html?demo=1');
  // The milestone card: a tap beside it closes it (it sat over the next set for 9 s), but not the Log set tap's late click.
  await t.page.evaluate(() => showPlateMoment('squat', 1, { weight: 100, reps: 5, rpe: 7, date: todayISO() }, false));
  await t.page.touchscreen.tap(30, 150);
  await t.page.waitForTimeout(250);
  const early = await t.page.evaluate(() => !!document.querySelector('.pr-toast.plate-moment:not(.is-leaving)'));
  await t.page.waitForTimeout(300);
  await t.page.touchscreen.tap(30, 150);
  await t.page.waitForTimeout(400);
  const gone = await t.page.evaluate(() => !document.querySelector('.pr-toast.plate-moment'));
  ok(early, 'the milestone card stays through a tap in its first moment (the late click of Log set)');
  ok(gone, 'a tap beside the milestone card closes it');
  // The rest timer: the set that finishes the session starts none, and stops one still running.
  const r = await t.page.evaluate(async () => {
    const shown = () => { const w = document.getElementById('restTimerEl'); return !!(w && !w.classList.contains('hidden')); };
    const cur = getCurrentDay();
    const open = [];
    cur.day.exercises.forEach(ex => ex.sets.forEach((s, i) => { if (setOpen(s)) open.push([ex.id, i]); }));
    if (open.length < 2) return { skip: 'fewer than two open sets in the demo day' };
    // Every open set but the last two logged quietly, then the second-to-last with Log set: a rest starts.
    for (const [id, i] of open.slice(0, -2)) await toggleSet(id, i, true, { rpe: 8, noRest: true });
    await toggleSet(open[open.length - 2][0], open[open.length - 2][1], true, { rpe: 8 });
    const restMid = shown();
    await toggleSet(open[open.length - 1][0], open[open.length - 1][1], true, { rpe: 8 });
    await new Promise(res => setTimeout(res, 400));
    return { restMid, restAfter: shown(), running: !!window.restInterval };
  });
  if (r.skip) ok(true, 'rest after the last set: skipped (' + r.skip + ')');
  else {
    ok(r.restMid, 'a set with more to come starts the rest timer');
    ok(!r.restAfter, 'the set that finishes the session leaves no rest timer running', JSON.stringify(r));
  }
  ok(t.errors.length === 0, 'no script errors on Train', t.errors[0]);
  await t.close();
}

{
  // The laptop, the way a coach goes (staging QA, 8 Dec): Today's "Review the session" only opened the lifter's page at
  // its top, and the one control on a session note was Reply, which sent a message the lifter never saw on Train.
  const k = await open('coach.html?demo=1&fresh=1', { phone: false });
  const d = await k.page.evaluate(() => {
    const me = getCurrentUser().id, t = todayISO();
    Store.update(s => {
      s.athletes.push({ id: 'qa-l1', name: 'Lena Park', coachId: me, createdAt: Date.now() - 86400000 });
      for (let i = 0; i < 4; i++) s.workoutLogs.push({ id: 'lp-' + i, athleteId: 'qa-l1', lift: i < 2 ? 'squat' : 'bench', variant: 'Competition', weight: i < 2 ? 100 : 60, reps: 5, rpe: 7, e1rm: 130, e1rmComp: 130, date: t });
    });
    if (typeof dkRowsFresh === 'function') dkRowsFresh();
    deskGo('today');
    return t;
  });
  await k.page.waitForTimeout(900);
  const rv = k.page.locator('button:visible', { hasText: /^\s*Review the session\s*$/ }).first();
  ok(await rv.count() > 0, 'the laptop: Today has "Review the session" for Lena\'s first session');
  await rv.click();
  await k.page.waitForTimeout(1500);
  const a = await k.page.evaluate((t) => {
    const li = [...document.querySelectorAll('[data-dd-sess="' + t + '"]')].find(x => x.offsetParent);
    const ta = li && li.querySelector('.dd-ans-t'), rc = li && li.getBoundingClientRect();
    return { li: !!li, title: li ? li.querySelector('.dd-tl-b b').textContent : '', box: !!ta, focused: !!ta && document.activeElement === ta, label: ta ? ta.getAttribute('aria-label') : '',
      inView: !!rc && rc.top >= 0 && rc.bottom <= innerHeight, lane: location.hash };
  }, d);
  ok(a.li && /First session · 4 sets/.test(a.title), 'it opens Lena\'s page on that session', JSON.stringify(a));
  ok(a.inView && a.box && a.focused && a.label === 'Your comment on this session', 'the session is in view, its comment box open and in focus', JSON.stringify(a));
  await k.page.keyboard.type('Good first day. Same again Thursday.');
  // The real save path for the Send (the server and the push stubbed), then the demo again.
  await k.page.evaluate(() => {
    window._qa = { saved: [], sent: [], msgs: [] };
    window._demoMode = false;
    DB.upsertCoachComment = async (o) => { _qa.saved.push(o); return 'row-1'; };
    DB.sendPush = async (o) => { _qa.sent.push(o); return { ok: true }; };
    DB.sendMessage = async (o) => { _qa.msgs.push(o); return o; };
  });
  await k.page.locator('.dd-ans button[type="submit"]').first().click();
  await k.page.waitForTimeout(900);
  const s1 = await k.page.evaluate((t) => {
    window._demoMode = true;
    const n = Store.get().sessionNotes.find(x => x.athleteId === 'qa-l1' && String(x.date).slice(0, 10) === t);
    const li = [...document.querySelectorAll('[data-dd-sess="' + t + '"]')].find(x => x.offsetParent);
    return { cc: n && n.coachComment, note: n && n.note, msgs: (Store.get().messages || []).filter(m => m.athleteId === 'qa-l1').length + _qa.msgs.length, shown: li ? li.innerText.replace(/\s+/g, ' ') : '', first: firstSessionToReview('qa-l1'),
      saved: _qa.saved.map(o => o.athleteId + ' ' + o.date + ' ' + o.comment), sent: _qa.sent.map(o => o.toUserId + ' ' + o.category + ' ' + o.title) };
  }, d);
  ok(s1.cc === 'Good first day. Same again Thursday.' && s1.note === '' && s1.msgs === 0, 'Send saves it as the session\'s comment, not a message', JSON.stringify(s1));
  ok(s1.saved.length === 1 && s1.saved[0] === 'qa-l1 ' + d + ' Good first day. Same again Thursday.', 'through the server call that writes the session\'s comment', JSON.stringify(s1.saved));
  ok(s1.sent.length === 1 && /^qa-l1 messages /.test(s1.sent[0]), 'and the lifter is pinged once', JSON.stringify(s1.sent));
  ok(/You: Good first day/.test(s1.shown) && !/Comment/.test(s1.shown) && s1.first === null, 'the session shows your words, and the first-session job is done', s1.shown.slice(0, 120));
  const side = await k.page.evaluate(() => { const row = document.querySelector('.cl-desk .cl-row[data-id="qa-l1"]'); return { row: row ? row.innerText.replace(/\s+/g, ' ') : '', scrolled: (document.querySelector('.cl-page') || {}).scrollTop || 0 }; });
  ok(side.row && !/First session/.test(side.row) && side.scrolled > 0, 'the list says it at once (no more "First session"), and the page keeps its place', JSON.stringify(side));

  // A later session with a note of theirs: the job answers it on the session too ("Answer Lena", not "Reply to Lena").
  const y = await k.page.evaluate(() => {
    const y = _addDaysISO(todayISO(), -1);
    Store.update(s => {
      s.workoutLogs.push({ id: 'lp-y', athleteId: 'qa-l1', lift: 'deadlift', variant: 'Competition', weight: 140, reps: 5, rpe: 8, e1rm: 170, e1rmComp: 170, date: y });
      s.sessionNotes.push({ id: 'lp-n', athleteId: 'qa-l1', date: y, note: 'Knee felt off on the last set.', coachComment: null });
    });
    if (typeof dkRowsFresh === 'function') dkRowsFresh();
    deskGo('today');
    return y;
  });
  await k.page.waitForTimeout(900);
  // Today's job lists put it under Answer, its button one word (coach-lifters.js shortLabel): Answer, where it said Reply.
  const ans = k.page.locator('.cl-jr.k-answer:visible', { hasText: 'Knee felt off' }).locator('button', { hasText: /^\s*Answer( Lena)?\s*$/ }).first();
  ok(await ans.count() > 0, 'Lena\'s note is a job whose button says Answer (it said Reply and sent a message)');
  await ans.click();
  await k.page.waitForTimeout(1500);
  const b = await k.page.evaluate((y) => {
    const li = [...document.querySelectorAll('[data-dd-sess="' + y + '"]')].find(x => x.offsetParent);
    const ta = li && li.querySelector('.dd-ans-t');
    return { shown: li ? li.innerText.replace(/\s+/g, ' ') : '', focused: !!ta && document.activeElement === ta, label: ta ? ta.getAttribute('aria-label') : '' };
  }, y);
  ok(/Knee felt off/.test(b.shown) && b.focused && b.label === 'Your answer to their note', 'it opens that note with its answer box in focus', JSON.stringify(b).slice(0, 160));
  ok(!/Send Answer/.test(b.shown), 'while the box is open its Answer button is gone (Cancel brings it back)', b.shown.slice(-40));
  await k.page.keyboard.type('Drop 10 kg next time and tell me how it feels.');
  await k.page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await k.page.waitForTimeout(900);
  const s2 = await k.page.evaluate((y) => { const n = Store.get().sessionNotes.find(x => x.id === 'lp-n'); return { cc: n.coachComment, note: n.note, msgs: (Store.get().messages || []).filter(m => m.athleteId === 'qa-l1').length }; }, y);
  ok(s2.cc === 'Drop 10 kg next time and tell me how it feels.' && s2.note === 'Knee felt off on the last set.' && s2.msgs === 0, '⌘Enter saves the answer on their note\'s row, not as a message', JSON.stringify(s2));
  const left = await k.page.evaluate(() => !![...document.querySelectorAll('[data-dd-answer]')].find(x => x.offsetParent));
  ok(!left, 'nothing left waiting: no Answer or Comment button on the page');
  ok(k.errors.length === 0, 'no script errors on the laptop', k.errors[0]);
  await k.close();

  // The coach's phone: the same note's job says Answer and opens the lifter's sessions, where the note has its Reply box.
  const ph = await open('coach.html?demo=1&fresh=1');
  await ph.page.evaluate(() => {
    const me = getCurrentUser().id, t = todayISO(), y = _addDaysISO(t, -1);
    Store.update(s => {
      s.athletes.push({ id: 'qa-l2', name: 'Mia Stone', coachId: me, createdAt: Date.now() - 86400000 * 3 });
      s.workoutLogs.push({ id: 'ms-1', athleteId: 'qa-l2', lift: 'squat', variant: 'Competition', weight: 90, reps: 5, rpe: 7, e1rm: 110, e1rmComp: 110, date: _addDaysISO(t, -2) });
      s.sessionNotes.push({ id: 'ms-c', athleteId: 'qa-l2', date: _addDaysISO(t, -2), note: '', coachComment: 'Nice start', coachId: me });
      s.workoutLogs.push({ id: 'ms-2', athleteId: 'qa-l2', lift: 'bench', variant: 'Competition', weight: 50, reps: 5, rpe: 8, e1rm: 62, e1rmComp: 62, date: y });
      s.sessionNotes.push({ id: 'ms-n', athleteId: 'qa-l2', date: y, note: 'Shoulder pinched on bench.', coachComment: null });
    });
  });
  await ph.page.evaluate(() => { if (window.CoachApp && CoachApp.refresh) CoachApp.refresh(); else if (typeof deskGo === 'function') deskGo('today'); });
  await ph.page.waitForTimeout(900);
  const pb = ph.page.locator('button:visible', { hasText: /^\s*Answer( Mia)?\s*$/ }).first();
  const hasPb = await pb.count() > 0;
  ok(hasPb, 'the phone: Mia\'s note is a job whose button says Answer');
  if (hasPb) {
    await pb.tap();
    await ph.page.waitForTimeout(1200);
    const pv = await ph.page.evaluate(() => {
      const pane = [...document.querySelectorAll('[data-pane]')].find(x => x.offsetParent);
      const text = pane ? pane.innerText.replace(/\s+/g, ' ') : '';
      return { pane: pane && pane.dataset.pane, hash: location.hash, note: /Shoulder pinched on bench/.test(text), replies: [...document.querySelectorAll('.fb-reply-btn')].filter(b => b.offsetParent && /Reply/.test(b.textContent)).length };
    });
    ok(pv.pane === 'lifter' && pv.hash === '#lifter=qa-l2' && pv.note && pv.replies === 1, 'it opens Mia\'s sessions on that note, with its Reply box (not a message thread)', JSON.stringify(pv));
  }
  ok(ph.errors.length === 0, 'no script errors on the coach\'s phone', ph.errors[0]);
  await ph.close();
}

await browser.close();
if (server) server.kill();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
