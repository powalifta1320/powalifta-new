// Walk 3 (12 Dec) faults (and note N3: a refusal said once), each in a real browser on the demos with the database layer stubbed (no network):
//   X1 a coach's block the server refuses (the lifter's slot holds their own program) never sends the lifter a heads-up:
//      the desk's "Send the changes to <lifter>" is off and says why, and no request reaches send-program-assigned or
//      send-push, whichever way the heads-up is asked for (the crimson, dkPublish, the phone's Notify, a publish made
//      while the save is still on its way). Once the save lands, Send goes out (the control that the test can see it).
//   X2 the block's header after an offline change replays: "Saved · <lifter> sees it" once it lands; the refusal's
//      words when the replay is refused for good.
//   X3 Train's weight box emptied by a real tap, select-all and Backspace, then a real tap on Log set: nothing writes 0
//      into the program's set, the first tap puts the load back and asks once, the second logs; the button never moves.
//   X4 the dashboards paint with the Google Fonts host hung (a request that is never answered), and look the same as
//      before when it answers (a stand-in sheet with the repo's Archivo; REAL_FONTS=1 uses Google's, over the internet).
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 4891 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4891 CHROME_PATH=… node test/walk3-fixes.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('walk3-fixes');
const BASE = (process.env.BASE || 'http://127.0.0.1:4891').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
// The fonts host answering, without the internet: a stand-in for Google's sheet whose Archivo is the repo's own file.
const FONT_FILE = fs.readFileSync(new URL('../fonts/archivo-tw.woff2', import.meta.url));
const FONT_CSS = "@font-face { font-family: 'Archivo'; font-style: normal; font-weight: 100 900; font-stretch: 62% 125%; font-display: swap; src: url(https://fonts.gstatic.com/s/archivo/stand-in.woff2) format('woff2'); }";
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };

// o.fonts: 'abort' (default, as every suite), 'hang' (never answered), 'ok' (a stand-in stylesheet answered at once).
async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: 'dark' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  const net = [];
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
  // The two functions a heads-up calls: every request is written down (and answered, so nothing hangs).
  await ctx.route(/\/functions\/v1\/(send-program-assigned|send-push)/, (r) => { net.push(r.request().url().replace(/^.*\/functions\/v1\//, '')); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  const fonts = o.fonts || 'abort';
  await ctx.route(/fonts\.g(oogleapis|static)\.com/, (r) => {
    if (fonts === 'hang') return;   // never answered: the request stays open for the whole test
    if (fonts === 'ok' && process.env.REAL_FONTS) return r.continue();   // opt-in: Google's own sheet and files (needs the internet)
    if (fonts === 'ok' && /googleapis/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'text/css', body: FONT_CSS });
    if (fonts === 'ok' && /gstatic/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'font/woff2', body: FONT_FILE, headers: { 'access-control-allow-origin': '*' } });
    return r.abort('blockedbyclient');
  });
  await ctx.addInitScript(([phone]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', 'dark'); localStorage.setItem('powa-desk-theme', 'dark');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [phone]);
  const p = await ctx.newPage();
  p.net = net;
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  if (o.noGoto) return p;
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length >= 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const visBtn = async (p, sel, text) => { const l = p.locator(sel, { hasText: text }); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); return null; };
const click = async (p, sel, text, wait = 500) => { const l = await visBtn(p, sel, text); if (!l) throw new Error('no visible ' + sel + ' "' + text + '"'); await l.click(); await p.waitForTimeout(wait); };
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText.trim()).join(' | '));
// 18 Dec: the state's words are its aria-label (a narrow head shows "Saved" as its dot alone; Not saved stays in words)
const headState = (p) => p.evaluate(() => { const s = document.querySelector('#programArea .dp-state, #programArea .dk-pbpub'); return s ? (s.getAttribute('aria-label') || s.innerText).replace(/\s+/g, ' ').trim() : ''; });
const headShown = (p) => p.evaluate(() => { const s = document.querySelector('#programArea .dp-state, #programArea .dk-pbpub'); return s ? s.innerText.replace(/\s+/g, ' ').trim() : ''; });

// ---------- X1: a refused block never tells the lifter ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  await p.evaluate(() => {
    const slot = () => { const e = new Error('The lifter already has a program of their own'); e.slotTaken = true; e.notReady = true; return e; };
    window.__realUpsert = DB.upsertProgram;
    window.__refuse = true;
    DB.upsertProgram = async (prog) => { if (window.__refuse) throw slot(); return { rev: 1 }; };
    const realPush = DB.sendPush;
    window.__push = [];
    DB.sendPush = (o) => { window.__push.push(o && o.title); return realPush.call(DB, o); };
    // a coach with a lifter who has an email (the email path is the one the walk saw)
    const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); if (!a.email) a.email = 'hannah@test.local';
    window._demoMode = false;
  });
  await click(p, 'button', 'Write a block', 1200);
  // The coach writes into the block (a change since the last heads-up): the save is refused for good.
  await p.evaluate(() => {
    const a = Store.get().athletes.find(x => /Hannah/.test(x.name));
    const pr = Store.get().programs.find(x => x.athleteId === a.id);
    Store.update(s => { const x = s.programs.find(y => y.id === pr.id); x.weeks[0].days[0].exercises.push({ id: 'ex-w3', lift: 'squat', variant: 'Competition', sets: [{ id: 's1', weight: 120, reps: 5, rpe: 7 }, { id: 's2', weight: 120, reps: 5, rpe: 7 }, { id: 's3', weight: 120, reps: 5, rpe: 7 }] }); });
    persistProgram(pr.id);
    window.__pid = pr.id; window.__aid = a.id;
  });
  await p.waitForFunction(() => (programSaveState(window.__pid) || {}).state === 'refused', null, { timeout: 5000 });
  await p.evaluate(() => { if (typeof loadProgram === 'function') loadProgram(); });
  await p.waitForTimeout(600);
  const st = await headState(p);
  ok('X1 the header says Not saved', /Not saved/.test(st), st);
  const cta = p.locator('#programArea .dp-hact .dp-cta');
  const ctaInfo = await p.evaluate(() => { const c = document.querySelector('#programArea .dp-hact .dp-cta'); return c ? { text: c.innerText.trim(), off: c.getAttribute('aria-disabled') } : null; });
  // 18 Dec: a block Hannah has never had says "Send to Hannah" (narrow: "Send changes" for a sent one); every wording is off
  ok('X1 "Send" is in place but off', ctaInfo && /^Send (the changes )?to Hannah$|^Send changes$/.test(ctaInfo.text) && ctaInfo.off === 'true', JSON.stringify(ctaInfo));
  await shot(p, 'x1-send-off');
  await cta.click({ force: true });   // aria-disabled: Playwright won't press it otherwise; a coach's click still lands
  await p.waitForTimeout(800);
  const t1 = await toastText(p);
  ok('X1 pressing it says why', /Heads-up not sent/.test(t1) && /already has a program of their own/.test(t1), t1);
  // every other way the heads-up is asked for
  await p.evaluate(async () => { dkPublish(window.__aid); await notifyAthleteAssigned(window.__aid); });
  await p.waitForTimeout(800);
  ok('X1 no request reached send-program-assigned or send-push', p.net.length === 0 && (await p.evaluate(() => window.__push.length)) === 0, JSON.stringify(p.net));
  // A publish made while the save is on its way, which the server then refuses: nothing goes, and Send stays counted.
  const r = await p.evaluate(async () => {
    Store.update(s => { const x = s.programs.find(y => y.id === window.__pid); x.weeks[0].days[0].exercises[0].sets.push({ id: 's9', weight: 100, reps: 3, rpe: 8 }); });
    persistProgram(window.__pid);
    const before = dkPbChanges(Store.get().programs.find(y => y.id === window.__pid)).length;
    _dk.pbSnap = _dk.pbSnap || {};
    // dkPublish reads the state now: waiting, so it passes it to notifyAthleteAssigned, which waits for the save
    const res = await notifyAthleteAssigned(window.__aid);
    return { before, res, after: dkPbChanges(Store.get().programs.find(y => y.id === window.__pid)).length };
  });
  ok('X1 a heads-up asked while the save is on its way waits for it, and the refusal stops it', r.res && r.res.sent === false && p.net.length === 0, JSON.stringify(r) + ' ' + JSON.stringify(p.net));
  // The control: the server takes the save, Send is back on, and the heads-up goes.
  await p.evaluate(() => { window.__refuse = false; persistProgram(window.__pid); });
  await p.waitForFunction(() => (programSaveState(window.__pid) || {}).state === 'saved', null, { timeout: 5000 });
  await p.waitForTimeout(300);
  const on = await p.evaluate(() => { const c = document.querySelector('#programArea .dp-hact .dp-cta'); return c ? { text: c.innerText.trim(), off: c.getAttribute('aria-disabled') } : null; });
  ok('X1 once saved, Send is on again', on && /^Send (the changes )?to Hannah$|^Send changes$/.test(on.text) && on.off !== 'true', JSON.stringify(on));
  await p.locator('#programArea .dp-hact .dp-cta').click();
  await p.waitForTimeout(1200);
  ok('X1 control: a saved block\'s Send does reach both functions', p.net.includes('send-push') && p.net.includes('send-program-assigned'), JSON.stringify(p.net));
  await p.evaluate(() => { DB.upsertProgram = window.__realUpsert; window._demoMode = true; });
  ok('X1 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- X2: the header tells the truth after an offline change replays ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Arjun');
  const first = await p.evaluate(() => {
    const a = Store.get().athletes.find(x => x.id === 'demo-a1');
    const pr = Store.get().programs.find(x => x.athleteId === a.id);
    Store.update(s => { s.programs.find(y => y.id === pr.id).rev = 5; });
    window.__pid = pr.id;
    window.__online = false;
    window.__server = JSON.parse(JSON.stringify(Store.get().programs.find(y => y.id === pr.id)));
    window.__puts = 0;
    const offline = () => new TypeError('Failed to fetch');
    DB.upsertProgram = async (prog) => { if (!window.__online) throw offline(); window.__puts++; window.__server = Object.assign(JSON.parse(JSON.stringify(prog)), { rev: (window.__server.rev || 0) + 1 }); return { rev: window.__server.rev }; };
    DB.getProgramRow = async () => { if (!window.__online) throw offline(); return JSON.parse(JSON.stringify(window.__server)); };
    window._demoMode = false;
    return a.name.split(' ')[0];
  });
  const edit = (kg) => p.evaluate((kg) => {
    Store.update(s => { const x = s.programs.find(y => y.id === window.__pid); const w = x.weeks[x.weeks.length - 1]; const ex = w.days.find(d => d.exercises.length).exercises[0]; ex.sets[0].weight = kg; });
    persistProgram(window.__pid);
  }, kg);
  await edit(101);
  await p.waitForFunction(() => (programSaveState(window.__pid) || {}).state === 'failed', null, { timeout: 5000 });
  await p.waitForTimeout(300);
  const s1 = await headState(p);
  ok('X2 offline: the header says it goes up when back online', /it goes up when you're back online/.test(s1), s1);
  ok('X2 offline: "Not saved" shows in words, not only as a dot', /Not saved/.test(await headShown(p)), await headShown(p));
  await p.evaluate(async () => { window.__online = true; await flushOutbox(); });
  await p.waitForTimeout(400);
  const s2 = await headState(p);
  const t2 = await toastText(p);
  ok('X2 synced: "Changes synced" and the header says Saved · ' + first + ' sees it', /Changes synced/.test(t2) && new RegExp('Saved · ' + first + ' sees it').test(s2) && !/Not saved/.test(s2), s2 + ' / ' + t2);
  ok('X2 the change landed once', await p.evaluate(() => window.__puts === 1 && JSON.parse(localStorage.getItem('powa-outbox') || '[]').length === 0));
  await shot(p, 'x2-synced');
  // Refused for good: the block was replaced on another device while this change waited.
  await p.evaluate(() => { window.__online = false; });
  await edit(97.5);
  await p.waitForFunction(() => (programSaveState(window.__pid) || {}).state === 'failed', null, { timeout: 5000 });
  await p.evaluate(async () => {
    window.__online = true;
    window.__server = { id: window.__pid, athleteId: 'demo-a1', name: 'Replaced elsewhere', rev: 40, maxes: null,
      weeks: [{ id: 'wk-new-1', number: 1, days: [{ id: 'd-new-1', name: 'Day 1', exercises: [{ id: 'e-new-1', lift: 'bench', variant: 'Competition', sets: [{ id: 'sn1', weight: 80, reps: 5, rpe: 7 }] }] }] }] };
    await flushOutbox();
  });
  await p.waitForTimeout(600);
  const s3 = await headState(p);
  const r3 = await p.evaluate(() => ({ ss: programSaveState(window.__pid), name: Store.get().programs.find(y => y.id === window.__pid).name, parked: JSON.parse(localStorage.getItem('powa-outbox') || '[]').filter(e => e.parked).length }));
  ok('X2 refused for good: the header no longer says it goes up when back online', /Not saved/.test(s3) && !/back online/.test(s3), s3);
  ok('X2 refused for good: the reason is the replay\'s', r3.ss && r3.ss.state === 'refused' && /replaced since this change was made/.test(r3.ss.why), JSON.stringify(r3.ss));
  ok('X2 refused for good: the screen shows the block the server kept; the change waits in Not synced yet', r3.name === 'Replaced elsewhere' && r3.parked === 1, JSON.stringify(r3));
  await shot(p, 'x2-replaced');
  await p.evaluate(() => { window._demoMode = true; localStorage.removeItem('powa-outbox'); });
  ok('X2 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- X3: an emptied weight box, by real taps and keys: two taps, and nothing writes 0 into the program ----------
{
  const p = await page('athlete.html?demo=1&solo=1', { phone: true, noGoto: true });
  await p.addInitScript(() => { try { localStorage.setItem('powa-unit', 'kg'); } catch (e) { /* none */ } });
  await p.goto(BASE + '/athlete.html?demo=1&solo=1', { waitUntil: 'load', timeout: 45000 });
  await p.waitForSelector('#tab-today', { state: 'attached' });
  await p.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) {   // the morning check, answered "Not now"
    const nn = p.locator('.ui-sheet-veil button', { hasText: 'Not now' });
    if (await nn.count()) { await nn.first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(500); } else break;
  }
  // The set-by-set screen is one tap from Today's table since f1b906f (18 Dec).
  await p.locator('[data-pane=today] .at-live', { hasText: 'Log live, set by set' }).tap(); await p.waitForTimeout(600);
  // The set the hero's Log set logs, and its box on the row.
  const tgt = await p.evaluate(() => {
    const presc = document.querySelector('.tx-hero .tdh-presc[data-set]');
    if (!presc) return null;
    const key = presc.getAttribute('data-set'), m = key.match(/^(.+)_(\d+)$/);
    const box = document.getElementById('wt_' + key);
    return m && box ? { ex: m[1], si: +m[2], id: box.id, v: box.value } : null;
  });
  const setOf = () => p.evaluate(([ex, si]) => { const pr = getProgram(); for (const w of pr.weeks) for (const d of w.days) for (const e of d.exercises) if (String(e.id) === String(ex)) { const s = e.sets[si]; return { w: Number(s.weight) || 0, done: !!s.completed }; } return null; }, [tgt.ex, tgt.si]);
  const logBox = () => p.evaluate(() => { const e = [...document.querySelectorAll('[data-pane=today] .tdh-log')].find(x => x.offsetParent); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
  const tapLog = async () => { const l = p.locator('[data-pane=today] .tdh-log', { hasText: 'Log set' }); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) { await l.nth(i).tap(); break; } await p.waitForTimeout(700); };
  ok('X3 solo Train: the hero\'s set has a weight box with a load in it', !!tgt && Number(tgt.v) > 0, JSON.stringify(tgt));
  if (tgt) {
    const before = await setOf();
    await p.locator('#' + tgt.id).scrollIntoViewIfNeeded();
    await p.locator('#' + tgt.id).tap();
    await p.waitForTimeout(200);
    await p.keyboard.press('ControlOrMeta+A');
    await p.keyboard.press('Backspace');
    ok('X3 the box is empty after select-all and Backspace', (await p.inputValue('#' + tgt.id)) === '');
    const at0 = await logBox();
    await tapLog();
    const s1 = await setOf();
    const v1 = await p.inputValue('#' + tgt.id).catch(() => null);
    const t1 = await toastText(p);
    const at1 = await logBox();
    ok('X3 tap 1 logs nothing and writes no 0 into the program\'s set', s1 && !s1.done && s1.w === before.w && s1.w > 0, JSON.stringify({ before, s1 }));
    ok('X3 tap 1 puts the load back in the box and asks once', Number(v1) > 0 && /is in the box/.test(t1) && !/Enter the weight/.test(t1), JSON.stringify({ v1, t1 }));
    await shot(p, 'x3-tap1');
    await tapLog();
    const s2 = await setOf();
    const at2 = await logBox();
    ok('X3 tap 2 logs the load the box showed', s2 && s2.done && Math.abs(s2.w - before.w) < 0.01, JSON.stringify(s2));
    ok('X3 the Log set button never moved', JSON.stringify(at0) === JSON.stringify(at1) && (!at2 || at2[1] === at0[1]), JSON.stringify([at0, at1, at2]));
  }
  ok('X3 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- N3: a refused template apply says why once (it was said twice in a row) ----------
{
  const p = await page('coach.html?demo=1#programs');
  const said = await p.evaluate(async () => {
    const a = Store.get().athletes.find(x => /Marcus/.test(x.name));
    Store.update(s => { s.programs = s.programs.filter(x => x.athleteId !== a.id); });
    DB.upsertProgram = async () => { const e = new Error('The lifter already has a program of their own'); e.slotTaken = true; e.notReady = true; throw e; };
    window._demoMode = false;
    const out = []; const real = window.toast; window.toast = function (m) { out.push(String(m)); return real.apply(this, arguments); };
    const tpl = (Store.get().programTemplates || [])[0];
    await commitTemplateToLifters(tpl, [buildProgramFromTemplate(tpl, a.id)], {});
    window.toast = real; window._demoMode = true;
    return out;
  });
  ok('N3 the refusal is said once', said.filter(t => /already has a program of their own/.test(t)).length === 1, JSON.stringify(said));
  await p.context().close();
}

// ---------- X4: the dashboards paint with the fonts host hung, and look as before when it answers ----------
{
  const FONT_URL = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap';
  for (const [url, o] of [['coach.html?demo=1', {}], ['athlete.html?demo=1', { phone: true }]]) {
    const name = url.split('.')[0];
    // 1. hung: the request is never answered. Text must be painted within 2 s of the navigation.
    {
      const p = await page(url, Object.assign({ fonts: 'hang', noGoto: true }, o));
      const t0 = Date.now();
      await p.goto(BASE + '/' + url, { waitUntil: 'commit', timeout: 15000 });
      let painted = false;
      try {
        await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0 && document.body && document.body.innerText.trim().length > 40, null, { timeout: Math.max(100, 2000 - (Date.now() - t0)), polling: 50 });
        painted = true;
      } catch (e) { /* not painted in time */ }
      const ms = Date.now() - t0;
      const info = await p.evaluate(() => ({ fcp: Math.round((performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || -1), chars: document.body ? document.body.innerText.trim().length : 0, ready: document.readyState }));
      ok('X4 ' + name + ': text painted within 2 s with the fonts host hung', painted && ms <= 2100 && info.fcp > 0 && info.fcp < 2000, ms + ' ms ' + JSON.stringify(info));
      const img = await p.screenshot({ timeout: 3000 }).catch(() => null);
      ok('X4 ' + name + ': a screenshot can be taken while the font request hangs', !!img && img.length > 5000);
      if (SHOTS && img) fs.writeFileSync(SHOTS + '/x4-' + name + '-hung.png', img);
      await p.context().close();
    }
    // 2. answering: the same computed fonts and the same picture as the old blocking link, with the same sheet.
    const look = async (old) => {
      const p = await page(url, Object.assign({ fonts: 'ok', noGoto: true }, o));
      if (old) await p.route(new RegExp('/' + url.split('?')[0].replace('.', '\\.') + '(\\?|$)'), async (r) => {
        const res = await r.fetch();
        let body = await res.text();
        const re = /<!-- WALK3-X4:[^>]*-->\s*<link href="[^"]+" rel="stylesheet" media="print" onload="this\.media='all'">\s*<noscript><link href="[^"]+" rel="stylesheet"><\/noscript>/;
        if (!re.test(body)) throw new Error('the new font tags are not in ' + url);
        body = body.replace(re, '<link href="' + FONT_URL + '" rel="stylesheet">');
        r.fulfill({ response: res, body });
      });
      await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
      await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes, null, { timeout: 30000 });
      await p.waitForTimeout(1500);
      await p.evaluate(() => document.fonts.ready);
      const info = await p.evaluate(() => {
        const ff = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily + ' ' + getComputedStyle(e).fontWeight + ' ' + getComputedStyle(e).fontStretch : null; };
        const l = document.querySelector('link[href*="fonts.googleapis.com/css2"]');
        return { body: ff('body'), h1: ff('h1'), btn: ff('button'), archivo: document.fonts.check('800 20px Archivo'), media: l && l.media, n: document.querySelectorAll('link[href*="fonts.googleapis.com/css2"]').length };
      });
      await p.evaluate(() => { document.scrollingElement.scrollTo(0, 0); const a = document.activeElement; if (a && a.blur) a.blur(); });
      await p.waitForTimeout(300);
      const img = await p.screenshot();
      if (SHOTS) fs.writeFileSync(SHOTS + '/x4-' + name + (old ? '-before' : '-after') + '.png', img);
      ok('X4 ' + name + (old ? ' (before)' : ' (after)') + ': no page errors', !p.errs.length, p.errs.join(' | '));
      await p.context().close();
      return { info, img };
    };
    const A = await look(false), B = await look(true);
    ok('X4 ' + name + ': Archivo is in use once the sheet arrives, on every medium', A.info.archivo && A.info.media === 'all' && /Archivo/.test(A.info.body || ''), JSON.stringify(A.info));
    ok('X4 ' + name + ': the computed fonts are the same as with the old blocking link', JSON.stringify(Object.assign({}, A.info, { media: 0 })) === JSON.stringify(Object.assign({}, B.info, { media: 0 })), JSON.stringify(A.info) + ' vs ' + JSON.stringify(B.info));
    ok('X4 ' + name + ': the screenshot is the same as with the old blocking link', Buffer.compare(A.img, B.img) === 0, A.img.length + ' vs ' + B.img.length + ' bytes');
  }
}

await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
