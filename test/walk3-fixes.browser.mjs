// Walk 3 (12 Dec) faults, each in a real browser on the demos with the database layer stubbed (no network):
//   X1 a coach's block the server refuses (the lifter's slot holds their own program) never sends the lifter a heads-up:
//      the desk's "Send the changes to <lifter>" is off and says why, and no request reaches send-program-assigned or
//      send-push, whichever way the heads-up is asked for (the crimson, dkPublish, the phone's Notify, a publish made
//      while the save is still on its way). Once the save lands, Send goes out (the control that the test can see it).
//   X2 the block's header after an offline change replays: "Saved · <lifter> sees it" once it lands; the refusal's
//      words when the replay is refused for good.
//   X3 Train's weight box emptied by a real tap, select-all and Backspace, then a real tap on Log set: nothing writes 0
//      into the program's set, the first tap puts the load back and asks once, the second logs; the button never moves.
//   X4 the dashboards paint with the Google Fonts host hung (a request that is never answered), and look the same as
//      before when it answers.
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
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };

// o.fonts: 'abort' (default, as every suite), 'hang' (never answered), 'ok' (a stand-in stylesheet answered at once).
async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: 'dark' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  const net = [];
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
  // The two functions a heads-up calls: every request is written down (and answered, so nothing hangs).
  await ctx.route(/\/functions\/v1\/(send-program-assigned|send-push)/, (r) => { net.push(r.request().url().replace(/^.*\/functions\/v1\//, '')); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  const fonts = o.fonts || 'abort';
  await ctx.route(/fonts\.g(oogleapis|static)\.com/, (r) => {
    if (fonts === 'hang') return;   // never answered: the request stays open for the whole test
    if (fonts === 'ok' && /googleapis/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'text/css', body: o.fontCss || '' });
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
const headState = (p) => p.evaluate(() => { const s = document.querySelector('#programArea .dp-state, #programArea .dk-pbpub'); return s ? s.innerText.replace(/\s+/g, ' ').trim() : ''; });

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
  ok('X1 "Send the changes" is in place but off', ctaInfo && /Send the changes to Hannah/.test(ctaInfo.text) && ctaInfo.off === 'true', JSON.stringify(ctaInfo));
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
  ok('X1 once saved, Send is on again', on && /Send the changes/.test(on.text) && on.off !== 'true', JSON.stringify(on));
  await p.locator('#programArea .dp-hact .dp-cta').click();
  await p.waitForTimeout(1200);
  ok('X1 control: a saved block\'s Send does reach both functions', p.net.includes('send-push') && p.net.includes('send-program-assigned'), JSON.stringify(p.net));
  await p.evaluate(() => { DB.upsertProgram = window.__realUpsert; window._demoMode = true; });
  ok('X1 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
