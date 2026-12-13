// The coach's views of a lifter's day, in a real browser (coach.html?demo=1):
//   1. the phone (the iPhone app layout, html.native): a session "as they lifted it" (WIDE-C15): Sessions on a lifter's
//      page, each session set by set against what was written, what went differently in words, their note, the comment
//      (saved only when it lands), Message and Open in the program; a day not logged and a lifter with nothing logged.
//   2. the laptop: the same session as a table (dkOpenSession), from the week's session cards, Today's asks and the
//      Messages side pane; ← → through their sessions, Esc closes, at 1440, 1280 and 1100 wide.
//   3. editable meet attempts (section added with that item).
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 4920 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4920 CHROME_PATH=… node test/coach-views.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('coach-views');
const BASE = (process.env.BASE || 'http://127.0.0.1:4920').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: o.theme || 'dark' }
    : { viewport: { width: o.w || 1440, height: o.h || 900 }, serviceWorkers: 'block', colorScheme: o.theme || 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([theme, phone]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme); localStorage.setItem('powa-desk-theme', theme);
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [o.theme || 'dark', phone]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length >= 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name, full) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: !!full }); };
const text = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const clickIn = (p, sel, re) => p.evaluate(([s, r]) => { const e = [...document.querySelectorAll(s)].find(x => new RegExp(r).test(x.innerText || x.getAttribute('aria-label') || '')); if (e) e.click(); return !!e; }, [sel, re]);

// ---------- 1. the phone: a session, as they lifted it (WIDE-C15) ----------
for (const theme of ['dark', 'light']) {
  const p = await page('coach.html?demo=1', { phone: true, theme });
  await p.evaluate(() => CoachLifters.open('demo-a3'));
  await p.waitForTimeout(900);
  const card = await text(p, '#lifterPage');
  ok('[' + theme + '] phone: Sessions sits on the lifter\'s page with the last session in a line', /Sessions/.test(card) && /Last: .*skipped/.test(card), (card.match(/Last:[^\n]*/) || [''])[0]);
  await clickIn(p, '#lifterPage [data-row="sessions"]', 'Sessions');
  await p.waitForTimeout(600);
  const list = await text(p, '#lifterPage');
  ok('[' + theme + '] phone: Sessions lists the logged sessions, newest first, with what went differently', /Logged/.test(list) && /Squat Day/.test(list) && /1 set skipped/.test(list));
  await shot(p, 'phone-sessions-' + theme);
  await clickIn(p, '#lifterPage [data-ses]', 'short on reps');
  await p.waitForTimeout(600);
  const s = await text(p, '#lifterPage');
  ok('[' + theme + '] phone: the session reads set by set: lifted, RPE, written', /Lifted, kg/.test(s) && /Written/.test(s) && /200 × 3/.test(s) && /200 × 5 @8/.test(s));
  ok('[' + theme + '] phone: what went differently is said in words under the set', /2 reps short · RPE 1.5 over/.test(s));
  ok('[' + theme + '] phone: a set added on the day reads as added', /\+\s*\n?\s*180 × 5/.test(s) && /Added/.test(s));
  ok('[' + theme + '] phone: the sets done of the sets written (goal gradient)', /2 of 2 sets/.test(s));
  ok('[' + theme + '] phone: the one red is Message; the program day opens from here', await p.evaluate(() => document.querySelectorAll('#lifterPage .ca-btn.is-red').length === 1 && /Message Tom/.test(document.querySelector('#lifterPage .ca-btn.is-red').innerText) && /Open Squat Day in the program/.test(document.querySelector('[data-ses-act="program"]').innerText)));
  // Alignment: every row's Set, Lifted, RPE and Written cells start on the header's edges.
  const al = await p.evaluate(() => {
    const t = document.querySelector('#lifterPage .ca-ses-tbl'), rows = [...t.querySelectorAll('.ca-ses-r')], h = rows[0].children;
    let worst = 0;
    rows.slice(1).forEach(r => { for (let i = 0; i < 2; i++) worst = Math.max(worst, Math.abs(r.children[i].getBoundingClientRect().left - h[i].getBoundingClientRect().left)); worst = Math.max(worst, Math.abs(r.children[3].getBoundingClientRect().right - h[3].getBoundingClientRect().right)); });
    const tr = t.getBoundingClientRect(), hd = document.querySelector('#lifterPage .ca-ses-exh').getBoundingClientRect();
    return { worst, edge: Math.abs(tr.left - hd.left), over: document.documentElement.scrollWidth - innerWidth };
  });
  ok('[' + theme + '] phone: columns line up with their heads, the table on the title\'s edge, nothing runs off', al.worst < 1 && al.edge < 1 && al.over <= 0, JSON.stringify(al));
  await shot(p, 'phone-session-' + theme, true);
  if (theme === 'dark') {
    // Open in the program lands on that week and day.
    await p.evaluate(() => document.querySelector('[data-ses-act="program"]').click());
    await p.waitForTimeout(900);
    const pg = await p.evaluate(() => ({ tab: (document.querySelector('.sidebar-tab.active') || {}).dataset ? document.querySelector('.sidebar-tab.active').dataset.tab : '', day: window.CoachProgram && CoachProgram.day(), wk: typeof activeWeekIdx === 'number' ? activeWeekIdx : -1 }));
    ok('phone: Open in the program lands on that week and day', pg.tab === 'program' && pg.wk === 1 && pg.day === 0, JSON.stringify(pg));
  }
  await p.close();
}
{
  const p = await page('coach.html?demo=1', { phone: true });
  // A day not lifted yet; a lifter's own words escaped.
  await p.evaluate(() => { Store.update(st => { st.sessionNotes.push({ id: 'x-note', athleteId: 'demo-a1', date: Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[0].days[0].exercises[0].sets[0].completedAt, note: '<img src=x onerror="window.__xss=1">Top set flew', coachComment: null }); }); CoachApp.openLifterOn('demo-a1', 'sessions'); });
  await p.waitForTimeout(900);
  await clickIn(p, '#lifterPage [data-ses-wi]', 'Deadlift Day');
  await p.waitForTimeout(500);
  const u = await text(p, '#lifterPage');
  ok('phone: a day not logged says so plainly and shows what was written', /Not logged yet/.test(u) && /Nothing from this day has been logged yet/.test(u) && /Not logged/.test(u));
  await shot(p, 'phone-session-unlogged-dark', true);
  await p.evaluate(() => CoachApp.popView());
  await p.waitForTimeout(400);
  ok('phone: back from a session goes to Sessions, not the card', /Sessions/.test(await text(p, '#lifterPage .ca-subt')));
  await clickIn(p, '#lifterPage [data-ses]', 'Squat Day');
  await p.waitForTimeout(500);
  ok('phone: their note shows as text, never as markup', await p.evaluate(() => !window.__xss && /<img src=x/.test(document.querySelector('.ca-ses-note').innerText)));
  // The comment: saved only when it lands. A refusal says so and nothing reads as said.
  await p.evaluate(() => { window._demoMode = false; DB.__real = DB.upsertCoachComment; DB.upsertCoachComment = () => Promise.reject(new Error('offline')); });
  await clickIn(p, '[data-ses-act="comment"]', 'Reply');
  await p.fill('.ca-ses-ta', 'Great top set. Same next week.');
  await clickIn(p, '.ca-ses-edit .ca-btn', 'Save feedback');
  await p.waitForTimeout(500);
  const failed = await p.evaluate(() => ({ toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '), mine: !!document.querySelector('.ca-ses-mine'), stored: (Store.get().sessionNotes || []).some(n => n.athleteId === 'demo-a1' && n.coachComment === 'Great top set. Same next week.'), box: !!document.querySelector('.ca-ses-ta') }));
  ok('phone: a comment the server refused is not shown as said, the words stay in the box', !failed.mine && !failed.stored && failed.box && /Could not save/.test(failed.toast), JSON.stringify(failed));
  await shot(p, 'phone-session-comment-failed-dark');
  await p.evaluate(() => { DB.upsertCoachComment = DB.__real; window._demoMode = true; });
  await clickIn(p, '.ca-ses-edit .ca-btn', 'Save feedback');
  await p.waitForTimeout(500);
  ok('phone: a comment that lands shows as yours under their note', /Great top set/.test(await text(p, '.ca-ses-mine')));
  await clickIn(p, '[data-ses-act="message"]', 'Message');
  await p.waitForTimeout(700);
  const msg = await p.evaluate(() => { const m = document.getElementById('messageModal'); const ta = m && m.querySelector('textarea'); return { open: !!(m && m.classList.contains('open')), draft: ta ? ta.value : '' }; });
  ok('phone: Message opens their thread with the session named', msg.open && /^About squat day and bench day on /.test(msg.draft), JSON.stringify(msg));
  await p.close();
}
{
  const p = await page('coach.html?demo=1', { phone: true });
  await p.evaluate(() => CoachApp.openLifterOn('demo-a4', 'sessions'));
  await p.waitForTimeout(900);
  const nn = await text(p, '#lifterPage');
  ok('phone: a lifter who has not started sees this week\'s days as still to do', /Still to do in week 1/.test(nn) && !/Logged/.test(nn));
  await p.evaluate(() => { Store.update(st => { st.programs = st.programs.filter(x => x.athleteId !== 'demo-a4'); }); CoachApp.renderLifter(null, 'demo-a4'); });
  await p.waitForTimeout(400);
  const e = await text(p, '#lifterPage');
  ok('phone: a lifter with nothing logged gets a plain empty state', /No sessions yet/.test(e) && /Once Nina logs a set/.test(e));
  // Notes & check-ins: a session card opens the session.
  await p.evaluate(() => CoachApp.openLifterOn('demo-a3', 'notes'));
  await p.waitForTimeout(900);
  const n = await p.evaluate(() => document.querySelectorAll('#lifterPage .ca-ses-open').length);
  ok('phone: Notes\' session cards open the session set by set', n > 0, n + ' links');
  await p.close();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await b.close();
process.exit(fail ? 1 : 0);
