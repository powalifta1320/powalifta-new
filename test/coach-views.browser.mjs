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

// ---------- 2. the laptop: the session as a table ----------
for (const [w, theme] of [[1440, 'dark'], [1280, 'light'], [1100, 'dark'], [1100, 'light']]) {
  const p = await page('coach.html?demo=1', { w, theme });
  await p.evaluate(() => openAthletePage('demo-a3'));
  await p.waitForTimeout(1400);
  const n = await p.locator('.dk-sess-open:visible').count();
  ok('[' + w + ' ' + theme + '] desk: each logged session card on the lifter\'s page has Set by set', n >= 2, n + '');
  await p.locator('.dk-sess-open:visible').first().click();
  await p.waitForTimeout(500);
  const m = await p.evaluate(() => {
    const d = document.querySelector('.dk-sesm'), t = d && d.querySelector('.dk-sesm-tbl');
    const r = d.getBoundingClientRect();
    const heads = [...t.querySelectorAll('thead tr:last-child th')].map(x => x.innerText.trim());
    const row2 = [...t.querySelectorAll('tr.dk-sesm-r')][1];
    const cells = row2 ? [...row2.children].map(c => c.innerText.trim()) : [];
    // numbers right-aligned on their head's right edge
    const hs = [...t.querySelectorAll('thead tr:last-child th')], rowsR = [...t.querySelectorAll('tr.dk-sesm-r')].filter(x => x.children.length === 9);
    let worst = 0;
    rowsR.forEach(rr => { for (let i = 0; i < 6; i++) worst = Math.max(worst, Math.abs(rr.children[i + 1].getBoundingClientRect().right - hs[i].getBoundingClientRect().right)); });
    return { focus: d.contains(document.activeElement), inView: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1, heads, cells, worst, tab: getComputedStyle(t).fontVariantNumeric, scrollX: d.querySelector('.dk-sesm-scroll').scrollWidth - d.querySelector('.dk-sesm-scroll').clientWidth };
  });
  ok('[' + w + ' ' + theme + '] desk: written and lifted, each in its own cell (load, reps, RPE), then e1RM', m.heads.join('|') === 'kg|Reps|RPE|kg|Reps|RPE' && m.cells.slice(0, 8).join('|') === '2|200|5|8|200|3|9.5|218', m.cells.join('|'));
  ok('[' + w + ' ' + theme + '] desk: what went differently in words; numbers tabular and on their head\'s edge', /2 reps short · RPE 1.5 over/.test(m.cells[8] || '') && /tabular-nums/.test(m.tab) && m.worst < 1.5, 'worst ' + m.worst);
  ok('[' + w + ' ' + theme + '] desk: the dialog fits the window, takes the focus and never scrolls sideways', m.inView && m.focus && m.scrollX <= 0, JSON.stringify({ inView: m.inView, focus: m.focus, x: m.scrollX }));
  await shot(p, 'desk-session-' + w + '-' + theme);
  const before = await text(p, '.dk-sesm-when');
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(250);
  const after = await text(p, '.dk-sesm-when');
  ok('[' + w + ' ' + theme + '] desk: ← steps to their earlier session', before !== after && !!after, before + ' → ' + after);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250);
  ok('[' + w + ' ' + theme + '] desk: → comes back', (await text(p, '.dk-sesm-when')) === before);
  if (w === 1440) {
    // Tab stays in the dialog; Esc closes and gives the focus back.
    for (let i = 0; i < 12; i++) await p.keyboard.press('Tab');
    ok('desk: Tab stays inside the dialog', await p.evaluate(() => document.querySelector('.dk-sesm').contains(document.activeElement)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok('desk: Esc closes and the focus goes back to Set by set', await p.evaluate(() => !document.querySelector('.dk-sesm') && document.activeElement && document.activeElement.classList.contains('dk-sess-open')));
    // A comment the server refuses keeps the box and says so.
    await p.locator('.dk-sess-open:visible').first().click(); await p.waitForTimeout(400);
    await p.evaluate(() => { window._demoMode = false; DB.__real = DB.upsertCoachComment; DB.upsertCoachComment = () => Promise.reject(new Error('offline')); });
    await clickIn(p, '.dk-sesm-acts button', '^Comment');
    await p.fill('.dk-sesm-cmt textarea', 'Two reps short at 9.5: we hold 200 next week.');
    await clickIn(p, '.dk-sesm-cmt button', 'Send'); await p.waitForTimeout(500);
    const f = await p.evaluate(() => ({ box: !!document.querySelector('.dk-sesm-cmt textarea'), en: !document.querySelector('.dk-sesm-cmt button').disabled, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '), mine: /You/.test((document.querySelector('.dk-sesm-words') || {}).innerText || '') }));
    ok('desk: a refused comment keeps the words and says it did not go', f.box && f.en && !f.mine && /Could not send/.test(f.toast), JSON.stringify(f));
    await p.evaluate(() => { DB.upsertCoachComment = DB.__real; window._demoMode = true; });
    await clickIn(p, '.dk-sesm-cmt button', 'Send'); await p.waitForTimeout(500);
    ok('desk: a comment that lands shows as yours in the dialog', /Two reps short at 9.5/.test(await text(p, '.dk-sesm-words')));
    await clickIn(p, '.dk-sesm-acts button', 'Message Tom'); await p.waitForTimeout(400);
    ok('desk: Message opens the composer with the session named, the table closed', await p.evaluate(() => !document.querySelector('.dk-sesm') && /^About squat day on /.test((document.querySelector('.dk-modal textarea') || {}).value || '')));
    await p.keyboard.press('Escape');
  }
  await p.close();
}
{
  // Today: an ask about one session opens it; the Messages side pane's sessions open too.
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => {
    const pr = Store.get().programs.find(x => x.athleteId === 'demo-a1'), s = pr.weeks[0].days[1].exercises[0].sets[0];
    s.actualRpe = 9.5; Store.bump();
    deskGo('today');
  });
  await p.waitForTimeout(900);
  await p.evaluate(() => { if (typeof dkSelect === 'function') dkSelect('demo-a1'); else openAthletePage('demo-a1'); });
  await p.waitForTimeout(900);
  let found = await clickIn(p, '.dk-ask button', 'See the session');
  if (!found) { await p.evaluate(() => openAthletePage('demo-a1')); await p.waitForTimeout(900); found = await clickIn(p, '.dk-ask button', 'See the session'); }
  await p.waitForTimeout(500);
  ok('desk: an ask about a top set over opens that session', found && /Bench/.test(await text(p, '.dk-sesm')), found ? '' : 'no See the session');
  await p.keyboard.press('Escape');
  await p.evaluate(() => deskGo('messages'));
  await p.waitForTimeout(900);
  await p.evaluate(() => { const r = document.querySelector('.dk-msg-row'); if (r) r.click(); });
  await p.waitForTimeout(700);
  const opened = await clickIn(p, 'button.dk-ses-row', '.');
  await p.waitForTimeout(400);
  ok('desk: the Messages side pane\'s last sessions open as a table', opened && !!(await p.$('.dk-sesm')));
  ok('no page errors (desk)', p.errs.length === 0, p.errs.join(' / '));
  await p.close();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await b.close();
process.exit(fail ? 1 : 0);
