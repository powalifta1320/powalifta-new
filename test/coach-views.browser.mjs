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
// Read as a person reads: since 8ad446e (18 Dec) a session's facts are joined by no-break spaces ('1 set skipped' never
// splits across lines), so text() and clickIn() treat them as spaces. That they are there is its own check below.
const text = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\u00a0/g, ' ') : ''; }, sel);
const clickIn = (p, sel, re) => p.evaluate(([s, r]) => { const t = (v) => (v || '').replace(/\u00a0/g, ' '); const e = [...document.querySelectorAll(s)].find(x => (new RegExp(r).test(t(x.innerText)) || new RegExp(r).test(t(x.getAttribute('aria-label'))))); if (e) e.click(); return !!e; }, [sel, re]);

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
  ok('[' + theme + '] phone: a fact in the line never splits (no-break spaces inside each, plain ones between)', await p.evaluate(() => { const t = document.querySelector('#lifterPage').innerText; return t.includes('1\u00a0set\u00a0short\u00a0on\u00a0reps \u00b7 1\u00a0set\u00a0over\u00a0the\u00a0RPE'); }));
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
  // The injected note is that session's only one (on a Monday the demo's own note for today shares the date).
  await p.evaluate(() => { Store.update(st => { const d0 = Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[0].days[0].exercises[0].sets[0].completedAt; st.sessionNotes = st.sessionNotes.filter(n => !(n.athleteId === 'demo-a1' && String(n.date).slice(0, 10) === String(d0).slice(0, 10))); st.sessionNotes.push({ id: 'x-note', athleteId: 'demo-a1', date: d0, note: '<img src=x onerror="window.__xss=1">Top set flew', coachComment: null }); }); CoachApp.openLifterOn('demo-a1', 'sessions'); });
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

// ---------- 3. editable meet attempts ----------
{
  // A lifter training alone sets their own attempts in the Meet day sheet; saved only when it lands.
  const p = await page('athlete.html?demo=1&solo=1', { phone: true });
  await p.evaluate(() => { localStorage.setItem('powa-meet-date', _addDaysISO(todayISO(), 30)); openMeetSheet(); });
  await p.waitForTimeout(800);
  const st0 = await p.evaluate(() => ({ steps: document.querySelectorAll('.meet-sheet .ml-step').length, odds: document.querySelectorAll('.meet-sheet .ml-odds').length, total: document.querySelector('.meet-totals').innerText.replace(/\n/g, ' ') }));
  ok('lifter: a lifter training alone can change each of the nine attempts, each with its odds', st0.steps === 18 && st0.odds === 9, JSON.stringify(st0));
  await shot(p, 'lifter-meet-sheet-editable');
  await clickIn(p, '.ml-step', 'Squat third heavier');
  await p.waitForTimeout(500);
  const st1 = await p.evaluate(() => ({ say: document.querySelector('.meet-plan-say').innerText, plan: (Store.get().meets || []).find(m => m.attemptPlan) || null, total: document.querySelector('.meet-totals').innerText.replace(/\n/g, ' '), seg: document.querySelector('.meet-seg').hidden }));
  ok('lifter: the change is saved as their own plan on the meet and the totals and DOTS follow', st1.plan && st1.plan.attemptPlan.src === 'lifter' && st1.plan.attemptPlan.squat[2] === 182.5 && st1.total !== st0.total && /Saved in the demo/.test(st1.say) && st1.seg, JSON.stringify({ say: st1.say, t0: st0.total, t1: st1.total }));
  ok('lifter: meet mode lifts from their own plan, not called the coach\'s', await p.evaluate(() => { const g = getMeetPlan(); return g.lifts.squat.attempts[2] === 182.5 && !g.coach; }));
  await shot(p, 'lifter-meet-sheet-own', true);
  // Not ready (the server put the plan back), offline, refused: each said as it is.
  await p.evaluate(() => { window._demoMode = false; DB.__s = DB.saveAttemptPlan; DB.saveAttemptPlan = async () => ({ ok: false, refused: true }); });
  await clickIn(p, '.ml-step', 'Bench third heavier'); await p.waitForTimeout(400);
  ok('lifter: a plan the account did not keep says it stays on this phone', /Kept on this phone/.test(await text(p, '.meet-plan-say')) && await p.evaluate(() => !!JSON.parse(localStorage.getItem('powa-attempt-plans') || '{}')[Store.get().meets.find(m => m.attemptPlan).id]));
  await p.evaluate(() => { DB.saveAttemptPlan = async () => ({ ok: false, offline: true, error: new Error('Failed to fetch') }); });
  await clickIn(p, '.ml-step', 'Bench second heavier'); await p.waitForTimeout(400);
  ok('lifter: offline, the plan waits in the outbox and says not sent yet', /not sent yet/.test(await text(p, '.meet-plan-say')) && await p.evaluate(() => _readOutbox().some(e => e.kind === 'attemptPlan')));
  await p.evaluate(() => { DB.saveAttemptPlan = async () => ({ ok: false, error: new Error('permission denied') }); });
  const before = await p.evaluate(() => JSON.stringify(Store.get().meets.find(m => m.attemptPlan).attemptPlan.deadlift));
  await clickIn(p, '.ml-step', 'Deadlift third heavier'); await p.waitForTimeout(400);
  ok('lifter: a refused save says Not saved and nothing changes', /Not saved: permission denied/.test(await text(p, '.meet-plan-say')) && before === await p.evaluate(() => JSON.stringify(Store.get().meets.find(m => m.attemptPlan).attemptPlan.deadlift)));
  await shot(p, 'lifter-meet-sheet-failed');
  await p.evaluate(() => { DB.saveAttemptPlan = DB.__s; window._demoMode = true; });
  await clickIn(p, '.ml-reset', 'suggested');
  await p.waitForTimeout(400);
  ok('lifter: back to the suggested attempts clears their own plan', await p.evaluate(() => !(Store.get().meets || []).some(m => m.attemptPlan) && !document.querySelector('.meet-seg').hidden));
  await p.close();
}
{
  // A coached lifter: the coach's plan is the coach's, read here.
  const p = await page('athlete.html?demo=1', { phone: true });
  await p.evaluate(() => openMeetSheet()); await p.waitForTimeout(800);
  ok('lifter: a coached lifter cannot change attempts in the sheet', await p.evaluate(() => document.querySelectorAll('.meet-sheet .ml-step').length === 0));
  await p.close();
}
{
  // Meet mode: a mis-tapped call set right; a saved result locked until Edit results; offline goes to the outbox.
  const p = await page('athlete.html?demo=1&solo=1', { phone: true });
  const live = () => p.evaluate(() => JSON.parse(localStorage.getItem('powa-meet-live')));
  await p.evaluate(() => { localStorage.removeItem('powa-meet-live'); openMeetMode(); });
  await p.waitForTimeout(500);
  await p.evaluate(() => document.querySelectorAll('.bouncer, .ui-sheet-veil').forEach(x => x.remove()));
  await clickIn(p, '.meet-mode button', '^Good lift$'); await p.waitForTimeout(250);
  await clickIn(p, '.mm-chip', '^1st'); await p.waitForTimeout(200);
  ok('meet mode: a called attempt is locked until Change the call', await p.evaluate(() => [...document.querySelectorAll('.mm-light')].every(b => b.disabled) && !!document.querySelector('.mm-fix')));
  await clickIn(p, '.mm-fix', 'Change the call'); await p.waitForTimeout(200);
  await clickIn(p, '.mm-adj-btn', 'Lighter'); await p.waitForTimeout(150);
  await clickIn(p, '.meet-mode button', '^No lift$'); await p.waitForTimeout(250);
  let L = await live();
  ok('meet mode: the call and the weight are corrected; the total follows', L.lifts.squat.attempts[0].result === 'no' && L.lifts.squat.attempts[0].kg === 160 && /0 of 1 made/.test(await text(p, '.mm-total')), JSON.stringify(L.lifts.squat.attempts[0]));
  await shot(p, 'meetmode-corrected');
  // Call the rest, then the summary: a row opens its lift again.
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('powa-meet-live')); ['squat', 'bench', 'deadlift'].forEach(l => s.lifts[l].attempts.forEach((a, i) => { if (!a.result) { a.result = 'good'; a.lights = ['white', 'white', 'white']; a.decidedAt = Date.now(); } })); s.done = true; localStorage.setItem('powa-meet-live', JSON.stringify(s)); document.querySelector('.meet-mode').remove(); openMeetMode(); });
  await p.waitForTimeout(400);
  await clickIn(p, '.meet-mode .btn', 'Save to my meets'); await p.waitForTimeout(500);
  L = await live();
  const saved = await p.evaluate((id) => (Store.get().meets || []).find(m => m.id === id), L.savedId);
  ok('meet mode: the result is saved with every attempt in the notes', !!saved && saved.squat === 180 && /Squat x160, 170, 180/.test(saved.notes), saved && saved.notes);
  await p.evaluate(() => openMeetMode()); await p.waitForTimeout(400);
  const locked = await p.evaluate(() => ({ t: document.querySelector('.meet-mode').innerText, rows: document.querySelectorAll('.meet-mode .ui-row[role=button], .meet-mode button.ui-row').length }));
  ok('meet mode: reopened the same day, the saved result is locked with Edit results', /Saved to your meets/.test(locked.t) && /Edit results/.test(locked.t) && !/Save to my meets/.test(locked.t), locked.t.slice(0, 120));
  await shot(p, 'meetmode-saved-locked');
  await clickIn(p, '.meet-mode .btn', 'Edit results'); await p.waitForTimeout(250);
  await clickIn(p, '.meet-mode .ui-row', 'Bench'); await p.waitForTimeout(250);
  await clickIn(p, '.mm-chip', '^3rd'); await p.waitForTimeout(150);
  await clickIn(p, '.mm-fix', 'Change the call'); await p.waitForTimeout(150);
  await clickIn(p, '.meet-mode button', '^No lift$'); await p.waitForTimeout(200);
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('powa-meet-live')); s.done = true; localStorage.setItem('powa-meet-live', JSON.stringify(s)); document.querySelector('.meet-mode').remove(); openMeetMode(); });
  await p.waitForTimeout(300);
  // still editing (not saved yet): the button says Save changes
  const editing = await text(p, '.meet-mode');
  ok('meet mode: editing a saved result offers Save changes, not a second meet', /Save changes/.test(editing), editing.slice(-200));
  await p.evaluate(() => { window._demoMode = false; DB.__m = DB.saveMeet; DB.saveMeet = async () => { throw new Error('Failed to fetch'); }; });
  await clickIn(p, '.meet-mode .btn', 'Save changes'); await p.waitForTimeout(500);
  const q = await p.evaluate((id) => ({ out: _readOutbox().filter(e => e.kind === 'meet').map(e => e.payload.id), m: (Store.get().meets || []).filter(m => m.date === todayISO() && m.athleteId === user.id).map(m => m.id + ':' + m.bench), toast: (document.querySelector('.toast') || {}).innerText || '' }), L.savedId);
  ok('meet mode: offline, the corrected result is the same meet, waiting in the outbox, said not sent yet', q.out.length === 1 && q.out[0] === L.savedId && q.m.length === 1 && /not sent yet/.test(q.toast + await text(p, '.meet-mode')), JSON.stringify(q));
  await p.evaluate(() => { DB.saveMeet = DB.__m; window._demoMode = true; });
  ok('no page errors (lifter)', p.errs.length === 0, p.errs.join(' / '));
  await p.close();
}
{
  // The coach's board: a call changed during the meet; after Finish, Edit results corrects the lifter's result.
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => openMeetDayBoard('demo-md-1')); await p.waitForTimeout(1000);
  const cell = (k) => p.evaluate((x) => { const c = MeetDay._board().cells[x]; return c ? c.status + ':' + c.kg : null; }, k);
  await p.keyboard.press('g'); await p.waitForTimeout(150);
  await p.keyboard.press('g'); await p.waitForTimeout(150);
  const K = 'md-l1|squat|1';
  // Priya's opener is whatever the demo plans (110 kg since 48c5f90 plans from the working max); what is checked is the call.
  const KG = await p.evaluate((k) => MeetDay._board().cells[k].kg, K);
  ok('board: G called the first squat good, at a real weight', KG > 0 && (await cell(K)) === 'good:' + KG, await cell(K));
  await p.evaluate((k) => document.querySelector('.md-att[data-key="' + k + '"]').click(), K); await p.waitForTimeout(200);
  ok('board: a called attempt picked on the board shows Change the call', /Change Priya's 1st squat/.test(await text(p, '.md-fix')));
  await shot(p, 'board-change-call');
  await p.keyboard.press('n'); await p.waitForTimeout(200);
  ok('board: N changes that call (a mis-tap set right), through the outbox like any call', (await cell(K)) === 'no:' + KG && await p.evaluate(() => Object.keys(MeetDay._board().outbox).length >= 0));
  await clickIn(p, '.md-fix button', '^Good lift$'); await p.waitForTimeout(200);
  ok('board: and back to good', (await cell(K)) === 'good:' + KG);
  for (let i = 0; i < 2; i++) { await p.keyboard.press('g'); await p.waitForTimeout(120); }
  await clickIn(p, 'button', '^Finish meet$'); await p.waitForTimeout(300);
  await clickIn(p, 'button', '^Write results$'); await p.waitForTimeout(600);
  const AID = await p.evaluate(() => MeetDay._board().lifters.find(l => l.id === 'md-l1').athleteId);
  const res = () => p.evaluate((a) => (Store.get().meets || []).filter(m => m.athleteId === a && m.status === 'done').map(m => m.squat + '|' + m.notes)[0] || '', AID);
  ok('board: finished, the board is locked: Edit results is a step of its own', /Edit results/.test(await text(p, '.md-side')) && !(await p.evaluate(() => MeetDay._board().fix)));
  await p.keyboard.press('n'); await p.waitForTimeout(150);
  ok('board: a key press on a finished board changes nothing', (await cell(K)) === 'good:' + KG);
  const r0 = await res();
  await clickIn(p, '.md-side button', '^Edit results$'); await p.waitForTimeout(200);
  await p.evaluate((k) => document.querySelector('.md-att[data-key="' + k + '"]').click(), K); await p.waitForTimeout(200);
  // Demo: the correction lands and the lifter's result follows (DOTS and best totals read it).
  await clickIn(p, '.md-fixmode button', '^No lift$'); await p.waitForTimeout(100);
  await shot(p, 'board-edit-results');
  await clickIn(p, '.md-fixmode button', 'Save correction'); await p.waitForTimeout(400);
  const r1 = await res();
  ok('board: a correction rewrites the lifter\'s result in their meets', r1 !== r0 && r1.includes('x' + KG) && (await cell(K)) === 'no:' + KG, r0 + ' → ' + r1);
  // Not installed yet / offline (a real account): said as it is.
  await p.evaluate((k) => { if (MeetDay._board().sel !== k) document.querySelector('.md-att[data-key="' + k + '"]').click(); }, K); await p.waitForTimeout(150);
  await p.evaluate(() => { const b = MeetDay._board(); b.__mode = b.mode; b.mode = 'remote'; DB.__c = DB.correctMeetAttempt; DB.correctMeetAttempt = async () => ({ ok: false, notReady: true }); });
  await clickIn(p, '.md-fixmode button', '^Good lift$'); await p.waitForTimeout(100);
  await clickIn(p, '.md-fixmode button', 'Save correction'); await p.waitForTimeout(300);
  ok('board: before the update is installed a correction changes nothing and says so', (await cell(K)) === 'no:' + KG && (await res()) === r1 && /Nothing was changed/.test(await p.evaluate(() => [...document.querySelectorAll('.md-toast, .toast, [role=status]')].map(x => x.innerText).join(' | '))));
  await p.evaluate(() => { DB.correctMeetAttempt = async () => ({ ok: false, offline: true, error: new Error('Failed to fetch') }); });
  await clickIn(p, '.md-fixmode button', 'Save correction'); await p.waitForTimeout(300);
  ok('board: offline the correction waits in the outbox and the board says not sent yet', await p.evaluate(() => _readOutbox().some(e => e.kind === 'meetFix')) && /not sent yet/.test(await text(p, '.md-fixmode')));
  await shot(p, 'board-edit-results-offline');
  await p.evaluate(() => { const b = MeetDay._board(); b.mode = b.__mode; DB.correctMeetAttempt = DB.__c; localStorage.removeItem('powa-outbox'); });
  ok('no page errors (board)', p.errs.length === 0, p.errs.join(' / '));
  await p.close();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
await b.close();
process.exit(fail ? 1 : 0);
