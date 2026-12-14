// The hand-overs of 14 Dec 2026 (fixes/handovers.md), in a real browser on the demos with stubs where a server would answer:
//   1  the lifter's Leave coach dialog follows the coach's choice (coach.leaverKeepsProgram unset / true / false), and
//      what this device does after leaving (keep: the program becomes theirs; don't keep: it goes)
//   2  the funnel inside the dashboards (track.js): Signup completed (Google/Apple), Program created, Lifter invited (one
//      and many), Session logged, Demo action, Paid plan; each once per account, nothing in demo for the real ones, no
//      personal data in any event; a page without track.js still works
//   3  the coach's Show me in Find a coach switch: laptop Settings › Profile and the phone You sheet; demo writes nothing;
//      a save that lands, one refused, the not-migrated message, a blank bio
//   4  "lbs" on the coach side for a pounds coach (phone builder, You, laptop Settings, command palette)
//   5  the referral row's words; 6  the support answers for the spreadsheet comparison and the free tools
// (7, drag in the phone coach builder, was not wired: see fixes/handovers.md.)
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 5033 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5033 CHROME_PATH=… node test/handovers.browser.mjs
import { needChromium } from './need.mjs';
const chromium = await needChromium('handovers');
const BASE = (process.env.BASE || 'http://127.0.0.1:5033').replace(/\/$/, '');
const ONLY = process.env.ONLY || '';
const run = (k) => !ONLY || ONLY.split(',').includes(k);
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(/plausible\.io|fonts\.g(oogleapis|static)\.com|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
  // The database: refused, except the invites insert (item 2), which answers 201 as PostgREST does.
  await ctx.route(/supabase\.co/, (r) => {
    const u = r.request().url();
    if (/\/rest\/v1\/invites/.test(u) && r.request().method() === 'POST') return r.fulfill({ status: 201, body: '', headers: { 'content-type': 'application/json' } });
    return r.abort('blockedbyclient');
  });
  if (o.block) await ctx.route(o.block, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([phone, unit, track]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      // A visitor who said essential-only is opted out of the count (cookie-consent.js sets plausible_ignore): the
      // funnel checks run as a visitor who hasn't answered.
      if (!track) localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
      if (unit) localStorage.setItem('powa-unit', unit);
    } catch (e) { /* none */ }
    if (track) {
      // track.js sends only on powalifta.com; its test switch lets it run here. Every event is recorded, nothing leaves.
      window.__powaTrackTest = true;
      window.__ev = [];
      window.plausible = function (n, o) { window.__ev.push([n, o || null]); };
    }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [phone, o.unit || '', !!o.track]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  if (!o.noStore) await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().programs, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const events = (p) => p.evaluate(() => (window.__ev || []).filter(e => e[0] !== 'pageview'));
// Nothing personal in an event: no id, email, name or code, only the plain labels track.js allows.
const PERSONAL = /@|u-|demo-|user:|Pat|Quinn|Sam|Ellis|[0-9a-f]{8}-|ABC123|XYZ/;
const clean = (evs) => evs.every(e => !PERSONAL.test(JSON.stringify(e)));

// ---------- 1. the lifter's Leave coach dialog ----------
if (run('1')) {
  for (const keep of [undefined, true, false]) {
    const p = await page('athlete.html?demo=1');
    const r = await p.evaluate(async (keep) => {
      const coach = (Store.get().coaches || []).find(c => c.id === user.coachId);
      if (!coach) return { err: 'no coach' };
      if (keep !== null) coach.leaverKeepsProgram = keep; else delete coach.leaverKeepsProgram;
      // The demo stops before asking: past it, with the ask and the server stubbed (no write reaches anything).
      window._demoMode = false;
      let asked = null; const sent = [];
      window.uiAskDanger = async (t, w, label) => { asked = { t, w, label }; return true; };
      DB.updateProfile = async (id, patch) => { sent.push(patch); };
      const me = user.id;
      const mine = (Store.get().programs || []).filter(pr => pr.athleteId === me).map(pr => pr.coachId);
      await leaveMyCoach(coach.name);
      const after = (Store.get().programs || []).filter(pr => pr.athleteId === me).map(pr => pr.coachId);
      return { asked, sent, me, mine, after, coachId: user.coachId };
    }, keep === undefined ? null : keep);
    const tag = keep === undefined ? 'before row 110' : keep ? 'coach chose keep' : 'coach chose don\'t keep';
    if (r.err) { ok('1 ' + tag + ': demo has a coach', false, r.err); await p.context().close(); continue; }
    const w = (r.asked && r.asked.w) || '';
    if (keep === false) {
      ok('1 ' + tag + ': the dialog says the program leaves and the logs stay', /leaves your account/.test(w) && /sessions, history and PRs/.test(w), w);
      ok('1 ' + tag + ': this device drops the coach\'s program', r.mine.length > 0 && r.after.length === 0, JSON.stringify([r.mine, r.after]));
    } else {
      ok('1 ' + tag + ': the dialog keeps today\'s words', /the program they wrote stays as your own copy/.test(w) && !/leaves your account/.test(w), w);
      ok('1 ' + tag + ': this device makes the program the lifter\'s own', r.mine.length > 0 && r.after.length === r.mine.length && r.after.every(c => c === r.me), JSON.stringify([r.mine, r.after]));
    }
    ok('1 ' + tag + ': one profile write, coach_id null', r.sent.length === 1 && r.sent[0].coach_id === null && r.coachId == null, JSON.stringify(r.sent));
    ok('1 ' + tag + ': no page errors', !p.errs.length, p.errs.join(' | '));
    await p.context().close();
  }
  // In the demo nothing is asked or written (as before).
  const p = await page('athlete.html?demo=1');
  const d = await p.evaluate(async () => { let asked = false; const u0 = DB.updateProfile; let wrote = false; DB.updateProfile = async () => { wrote = true; }; window.uiAskDanger = async () => { asked = true; return true; }; await leaveMyCoach('Sam'); DB.updateProfile = u0; return { asked, wrote, coachId: user.coachId, t: (document.querySelector('.toast') || {}).innerText || '' }; });
  ok('1 demo: no ask, no write, the coach stays', !d.asked && !d.wrote && !!d.coachId && /demo/i.test(d.t), JSON.stringify(d));
  await p.context().close();
}

// ---------- 2. the funnel inside the dashboards ----------
if (run('2')) {
  // Lifter: the demo's own event, once; no real milestone in the demo.
  {
    const p = await page('athlete.html?demo=1', { track: true });
    await p.evaluate(async () => { await persistAddLog({ id: 'x1' }); await persistAddLog({ id: 'x2' }); powaTrackOnce('Session logged', 'user:x', { role: 'lifter' }); });
    const ev = await events(p);
    ok('2 demo: one Demo action for a logged set, nothing else', ev.length === 1 && ev[0][0] === 'Demo action' && JSON.stringify(ev[0][1]) === JSON.stringify({ props: { role: 'lifter', action: 'log-set' } }), JSON.stringify(ev));
    // Out of the demo (the page's own demo flag and address off), with the database stubbed.
    const r = await p.evaluate(async () => {
      window._demoMode = false; history.replaceState(null, '', location.pathname);
      window.__ev.length = 0;
      DB.addLog = async () => {};
      window._user = Object.assign({}, window._user, { id: 'u-lifter-1', userType: 'athlete', coachId: 'demo-coach', name: 'Pat Quinn', email: 'pat@example.com' });
      await persistAddLog({ id: 'l1' }); await persistAddLog({ id: 'l2' });
      // A failed save is not a logged session.
      window._user = Object.assign({}, window._user, { id: 'u-lifter-2', coachId: null });
      DB.addLog = async () => { throw new Error('offline'); };
      await persistAddLog({ id: 'l3' });
      DB.addLog = async () => {};
      await persistAddLog({ id: 'l4' });
      return window.__ev.slice();
    });
    const sl = r.filter(e => e[0] === 'Session logged');
    ok('2 Session logged: once per account, coached then solo, only after the server took it', sl.length === 2 && sl[0][1].props.kind === 'coached' && sl[1][1].props.kind === 'solo' && sl.every(e => e[1].props.role === 'lifter'), JSON.stringify(r));
    ok('2 Session logged: nothing personal in the events', clean(r), JSON.stringify(r));
    // Paid plan (a coach's plan read from the server changes to Pro).
    const pp = await p.evaluate(async () => {
      window.__ev.length = 0;
      window._user = Object.assign({}, window._user, { id: 'u-coach-9', userType: 'coach', subscriptionTier: 'free', subscriptionStatus: 'inactive', billingProvider: null, subscriptionPeriodEnd: null });
      DB.getProfile = async () => ({ subscription_tier: 'pro', subscription_status: 'active', billing_provider: 'ls', subscription_period_end: new Date(Date.now() + 20 * 864e5).toISOString() });
      await refreshMyPlan(true);
      await new Promise(r => setTimeout(r, 2100));
      await refreshMyPlan(true);
      return window.__ev.slice();
    });
    const paid = pp.filter(e => e[0] === 'Paid plan');
    ok('2 Paid plan: once, the plan and the biller only', paid.length === 1 && JSON.stringify(paid[0][1]) === JSON.stringify({ props: { plan: 'pro', store: 'web' } }) && clean(pp), JSON.stringify(pp));
    ok('2 lifter page: no page errors', !p.errs.length, p.errs.join(' | '));
    await p.context().close();
  }
  // Coach: Program created and Lifter invited, out of the demo with the database stubbed.
  {
    const p = await page('coach.html?demo=1', { track: true });
    const r = await p.evaluate(async () => {
      window._demoMode = false; history.replaceState(null, '', location.pathname);
      window.__ev.length = 0;
      window._user = Object.assign({}, window._user, { id: 'u-coach-1', userType: 'coach', name: 'Sam Ellis', email: 'sam@example.com' });
      DB.upsertProgram = async () => ({});
      const a = await saveProgramNow({ id: 'p-1', athleteId: 'a-1', coachId: 'u-coach-1', weeks: [] });
      await saveProgramNow({ id: 'p-1', athleteId: 'a-1', coachId: 'u-coach-1', weeks: [] });
      let inv = null, many = null;
      try { await DB.addInvite({ code: 'ABC123', coachId: 'u-coach-1', email: 'lifter@example.com' }); inv = 'ok'; } catch (e) { inv = String(e && e.message); }
      try { many = await DB.imAddInvites([{ code: 'XYZ001', coachId: 'u-coach-2', email: 'x@example.com' }, { code: 'XYZ002', coachId: 'u-coach-2' }]); } catch (e) { many = String(e && e.message); }
      return { a, inv, many, ev: window.__ev.slice() };
    });
    const pc = r.ev.filter(e => e[0] === 'Program created'), li = r.ev.filter(e => e[0] === 'Lifter invited');
    ok('2 Program created: once for two saves that landed, role coach only', r.a && r.a.ok && pc.length === 1 && JSON.stringify(pc[0][1]) === JSON.stringify({ props: { role: 'coach' } }), JSON.stringify(r));
    ok('2 Lifter invited: once per coach, from addInvite and from the client-list import', r.inv === 'ok' && r.many && r.many.ok && li.length === 2, JSON.stringify(r));
    ok('2 coach events: nothing personal (no code, email, name or id)', clean(r.ev), JSON.stringify(r.ev));
    // A coach's program in the demo: nothing.
    const d = await p.evaluate(async () => { window._demoMode = true; window.__ev.length = 0; await saveProgramNow({ id: 'p-2', athleteId: 'a-2', weeks: [] }); return window.__ev.slice(); });
    ok('2 demo: a saved program sends nothing', d.length === 0, JSON.stringify(d));
    ok('2 coach page: no page errors', !p.errs.length, p.errs.join(' | '));
    await p.context().close();
  }
  // Signup completed through Google / Apple (social-auth.js finish → createAccount), on the website.
  for (const prov of ['google', 'apple']) {
    const p = await page('index.html', { track: true, noStore: true });
    const r = await p.evaluate(async (prov) => {
      try { await PowaApp.load(); } catch (e) {}
      await new Promise(r => { const t = setInterval(() => { if (window.SocialAuth && window.DB && window.powaTrackOnce) { clearInterval(t); r(); } }, 50); setTimeout(r, 8000); });
      window.__ev.length = 0;
      DB.mfaAssurance = async () => ({ ok: false });
      DB.finishSocialSignup = async () => {};
      DB.setUserMetadata = async () => {};
      window.sendWelcomeEmail = async () => {};
      SocialAuth._navigate = (d) => { window.__dest = d; };
      const user = { id: 'u-soc-' + prov, email: 'pat.quinn@example.com', app_metadata: { provider: prov }, user_metadata: { full_name: 'Pat Quinn' } };
      const state = { role: prov === 'google' ? 'coach' : 'athlete', name: 'Pat Quinn', consent: SocialAuth.consentNow() };
      const dest = await SocialAuth.finish({ user }, state, {});
      // The same account again (a second device, a retry): no second event.
      await SocialAuth.finish({ user }, state, {});
      return { dest, ev: window.__ev.slice() };
    }, prov);
    const sc = r.ev.filter(e => e[0] === 'Signup completed');
    const want = prov === 'google' ? { role: 'coach', method: 'google' } : { role: 'lifter', kind: 'coached', method: 'apple' };
    ok('2 Signup completed (' + prov + '): once, role and method only', sc.length === 1 && JSON.stringify(sc[0][1].props) === JSON.stringify(want) && !!r.dest, JSON.stringify(r));
    ok('2 Signup completed (' + prov + '): nothing personal', clean(r.ev), JSON.stringify(r.ev));
    await p.context().close();
  }
  // A dashboard where track.js didn't load: logging, saving and the plan read still work, nothing throws.
  {
    const p = await page('athlete.html?demo=1', { block: /\/track\.js/ });
    const r = await p.evaluate(async () => {
      const t = typeof window.powaTrackOnce;
      window._demoMode = false; history.replaceState(null, '', location.pathname);
      DB.addLog = async () => {};
      window._user = Object.assign({}, window._user, { id: 'u-x' });
      let err = null;
      try { await persistAddLog({ id: 'z1' }); window._demoMode = true; await persistAddLog({ id: 'z2' }); } catch (e) { err = String(e); }
      return { t, err };
    });
    ok('2 without track.js: nothing breaks', r.t === 'undefined' && r.err === null && !p.errs.length, JSON.stringify(r) + p.errs.join(' | '));
    await p.context().close();
  }
}

// ---------- 3. Show me in Find a coach ----------
async function deskProfile(p) {
  await p.evaluate(() => { location.hash = '#settings'; });
  await p.waitForTimeout(600);
  await p.evaluate(() => dkSetOpen('profile'));
  await p.waitForTimeout(500);
}
if (run('3')) {
  const p = await page('coach.html?demo=1');
  await deskProfile(p);
  const row = await p.evaluate(() => { const r = document.querySelector('.dk-dir-row'); return r ? { t: r.innerText, on: r.querySelector('input[role="switch"]').checked } : null; });
  ok('3 laptop Settings › Profile: the switch, off, with its line', row && /Show me in Find a coach/.test(row.t) && /Off\. Lifters can’t find you there/.test(row.t) && row.on === false, JSON.stringify(row));
  // Demo: flips back, says so, nothing written.
  const d = await p.evaluate(async () => {
    let wrote = false; const u0 = DB.updateProfile; DB.updateProfile = async () => { wrote = true; };
    document.querySelector('.dk-dir-row .ui-switch').click();
    await new Promise(r => setTimeout(r, 300));
    DB.updateProfile = u0;
    return { wrote, on: document.querySelector('.dk-dir-row input').checked, t: (document.querySelector('.toast') || {}).innerText || '', listed: !!window._user.directoryListed };
  });
  ok('3 demo: the switch goes back, "Preview only", nothing written', !d.wrote && !d.on && !d.listed && /Preview only/.test(d.t), JSON.stringify(d));
  // Out of the demo: a save that lands.
  const s = await p.evaluate(async () => {
    window._demoMode = false;
    const sent = []; DB.updateProfile = async (id, patch) => { sent.push([id, patch]); };
    document.querySelector('.dk-dir-row .ui-switch').click();
    await new Promise(r => setTimeout(r, 300));
    return { sent, on: document.querySelector('.dk-dir-row input').checked, line: document.querySelector('.dk-dir-row .dir-switch-say').textContent, listed: window._user.directoryListed, t: (document.querySelector('.toast') || {}).innerText || '' };
  });
  ok('3 saved: one write of directory_listed true, the switch on, the line says so', s.sent.length === 1 && s.sent[0][1].directory_listed === true && Object.keys(s.sent[0][1]).length === 1 && s.on && s.listed === true && /can find you/.test(s.line) && /Saved/.test(s.t), JSON.stringify(s));
  // Refused (offline): back on as it was on the server.
  const f = await p.evaluate(async () => {
    DB.updateProfile = async () => { throw new Error('Failed to fetch'); };
    document.querySelector('.dk-dir-row .ui-switch').click();
    await new Promise(r => setTimeout(r, 300));
    return { on: document.querySelector('.dk-dir-row input').checked, listed: window._user.directoryListed, t: (document.querySelector('.toast') || {}).innerText || '' };
  });
  ok('3 refused: the switch stays on (the server still has it), "Not saved"', f.on === true && f.listed === true && /Not saved/.test(f.t), JSON.stringify(f));
  // The migration hasn't run: its message, the switch off.
  const n = await p.evaluate(async () => {
    window._user.directoryListed = false;
    document.querySelector('.dk-dir-row input').checked = false;
    DB.updateProfile = async () => { const e = new Error('Saved. Showing you in Find a coach switches on with the next update'); e.partial = true; e.dropped = 'directory_listed'; throw e; };
    document.querySelector('.dk-dir-row .ui-switch').click();
    await new Promise(r => setTimeout(r, 300));
    return { on: document.querySelector('.dk-dir-row input').checked, listed: window._user.directoryListed, t: (document.querySelector('.toast') || {}).innerText || '' };
  });
  ok('3 not migrated: its message (without "Saved."), the switch off', !n.on && n.listed === false && /switches on with the next update/.test(n.t) && !/^Saved/.test(n.t), JSON.stringify(n));
  // A blank bio: can't switch on, and the line says why.
  const bl = await p.evaluate(async () => {
    window._user.bio = ''; window._user.directoryListed = false;
    let wrote = false; DB.updateProfile = async () => { wrote = true; };
    dkSetOpen('profile');
    await new Promise(r => setTimeout(r, 300));
    const line = document.querySelector('.dk-dir-row .dir-switch-say').textContent;
    document.querySelector('.dk-dir-row .ui-switch').click();
    await new Promise(r => setTimeout(r, 300));
    return { wrote, line, on: document.querySelector('.dk-dir-row input').checked, t: (document.querySelector('.toast') || {}).innerText || '' };
  });
  ok('3 blank bio: says a bio is needed, stays off, nothing written', !bl.wrote && !bl.on && /bio first/.test(bl.line) && /bio/.test(bl.t), JSON.stringify(bl));
  ok('3 laptop: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
  // Phone: You › Coaching row, its sheet with the switch.
  const q = await page('coach.html?demo=1', { phone: true });
  await q.evaluate(() => document.getElementById('tab-you').click());
  await q.waitForTimeout(700);
  const pr = await q.evaluate(() => { const r = document.getElementById('youDirectory'); return r ? r.innerText.replace(/\s+/g, ' ') : null; });
  ok('3 phone You: the row, Off', pr && /Show me in Find a coach/.test(pr) && /Off/.test(pr), pr);
  await q.evaluate(() => document.getElementById('youDirectory').click());
  await q.waitForTimeout(700);
  const sh = await q.evaluate(() => { const v = document.querySelector('.ui-sheet .dir-switch-row'); return v ? { t: v.innerText, sw: !!v.querySelector('input[role="switch"]') } : null; });
  ok('3 phone sheet: the switch and its line', sh && sh.sw && /Off\. Lifters/.test(sh.t), JSON.stringify(sh));
  const ps = await q.evaluate(async () => {
    window._demoMode = false; DB.updateProfile = async () => {};
    document.querySelector('.ui-sheet .dir-switch').click();
    await new Promise(r => setTimeout(r, 300));
    return { on: document.querySelector('.ui-sheet .dir-switch input').checked, row: document.querySelector('#youDirectory .yr-value').textContent };
  });
  ok('3 phone: a save that lands turns it on, and the You row says On', ps.on && ps.row === 'On', JSON.stringify(ps));
  ok('3 phone: no page errors', !q.errs.length, q.errs.join(' | '));
  await q.context().close();
}

// ---------- 4. lbs on the coach side; 5. the referral row ----------
const lbHits = (t) => (String(t).match(/.{0,30}(\d\s?lb\b|\blb\b)(?!s).{0,20}/g) || []).filter(x => !/lbs/.test(x.match(/lb\w*/)[0]));
if (run('4')) {
  const q = await page('coach.html?demo=1', { phone: true, unit: 'lbs' });
  const texts = {};
  for (const tab of ['tab-home', 'tab-athletes', 'tab-program', 'tab-you', 'tab-templates']) {
    await q.evaluate((t) => { const b = document.getElementById(t); if (b) b.click(); }, tab);
    await q.waitForTimeout(700);
    texts[tab] = await q.evaluate(() => document.body.innerText);
  }
  const bad = Object.keys(texts).map(k => [k, lbHits(texts[k])]).filter(x => x[1].length);
  ok('4 phone coach screens (Home, Lifters, Program, You, Templates) in lbs: no "lb" without the s', bad.length === 0, JSON.stringify(bad).slice(0, 400));
  ok('4 phone program in lbs shows lbs', /lbs/.test(texts['tab-program']), texts['tab-program'].slice(0, 160).replace(/\n/g, ' '));
  ok('4 phone: no page errors', !q.errs.length, q.errs.join(' | '));
  await q.context().close();
  const p = await page('coach.html?demo=1', { unit: 'lbs' });
  await p.evaluate(() => { location.hash = '#settings'; }); await p.waitForTimeout(500);
  await p.evaluate(() => dkSetOpen('prefs')); await p.waitForTimeout(400);
  const prefs = await p.evaluate(() => document.querySelector('main, body').innerText);
  ok('4 laptop Settings: the unit switch says lbs', /\blbs\b/.test(prefs) && !lbHits(prefs).length, lbHits(prefs).join(' | '));
  const cmd = await p.evaluate(() => (typeof dkCommands === 'function' ? dkCommands() : []).map(c => c.label).filter(l => /Show weights/.test(l)));
  // A pounds coach is offered kilos; a kilos coach is offered "lbs".
  await p.evaluate(() => localStorage.setItem('powa-unit', 'kg'));
  const cmdKg = await p.evaluate(() => (typeof dkCommands === 'function' ? dkCommands() : []).map(c => c.label).filter(l => /Show weights/.test(l)));
  ok('4 command palette: "Show weights in lbs" / "in kg"', cmd.join() === 'Show weights in kg' && cmdKg.join() === 'Show weights in lbs', JSON.stringify([cmd, cmdKg]));
  await p.evaluate(() => localStorage.setItem('powa-unit', 'lbs'));
  // Pure checks of the strings each builder writes (the grid's input text round-trips through the one parser).
  const pure = await p.evaluate(() => {
    const g = { count: 3, reps: 5, weight: 5, rpe: 8 };
    const t = typeof dkGroupInput === 'function' ? dkGroupInput(g) : '';
    const back = parsePrescription(t.replace('×', 'x'), 'lbs');
    const kinds = typeof dkPbKinds === 'function' ? dkPbKinds().map(k => k[1]).join(' | ') : '';
    return { t, kg: back.kg, kinds };
  });
  ok('4 a small load reads "lbs" in the desk cell and parses back (5 kg shows as 11 lbs)', /\b11lbs\b/.test(pure.t) && Math.abs(pure.kg - 11 * 0.45359237) < 0.01, JSON.stringify(pure));
  ok('4 desk steps say "+5 lbs a week"', /\+5 lbs a week/.test(pure.kinds) && !/\d lb\b/.test(pure.kinds), pure.kinds);
  // 5. the referral row (Plan & seats).
  await p.evaluate(() => dkSetOpen('plan')); await p.waitForTimeout(400);
  const ref = await p.evaluate(() => { const r = [...document.querySelectorAll('.dk-set-row')].find(x => /Refer a coach/.test(x.innerText)); return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
  ok('5 the referral row says rewards are reviewed, no "month free"', /reviewed before they’re granted/.test(ref) && !/month free/i.test(ref), ref);
  ok('4/5 laptop: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 6. support answers ----------
if (run('6')) {
  const p = await page('coach.html?demo=1');
  await p.waitForFunction(() => window.PowaAI && PowaAI.support, null, { timeout: 15000 }).catch(() => {});
  const r = await p.evaluate(() => ['How is this different from a spreadsheet?', 'Are there free calculators?', 'Is there a DOTS calculator?', 'Can I bring my spreadsheet?'].map(q => (window.PowaAI && PowaAI.support(q).text) || ''));
  ok('6 "different from a spreadsheet" → the comparison answer', /A sheet is free/.test(r[0]), r[0].slice(0, 80));
  ok('6 "free calculators" → the tools answer', /powalifta\.com\/tools/.test(r[1]) && /powalifta\.com\/tools/.test(r[2]), r[1].slice(0, 60) + ' / ' + r[2].slice(0, 60));
  ok('6 "bring my spreadsheet" is not taken by the new entries', !/A sheet is free|powalifta\.com\/tools/.test(r[3]), r[3].slice(0, 80));
  await p.context().close();
}

await b.close();
console.log('RESULT: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
