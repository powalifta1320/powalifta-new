// The 10 Dec review's follow-ups, joined on `next` (notes: ~/powalifta-audit-2026-12-09/fixes/join-3.md), in a real
// browser on the demos (no network: Supabase, Plausible and Google Fonts are refused).
//   D. the coach's template review: a program whose data is damaged can't be sent (REV-L06 on the coach side).
//   L. the lifter's laptop builder "Start it" (LifterProgram.replace) keeps the trained program as a past block first and
//      changes nothing when that save fails (REV-L01 on the laptop).
//   O. the lifter's Not synced yet sheet: "Open and re-apply by hand" on a parked program change opens their program.
//   P. the lifter's past blocks: "Use this program again" on a block made from their own program (no coach: the
//      preview, then started with the current one kept and Undo; with a coach: not offered, the page says why).
//   S. uiStepper's number box reads a decimal comma (82,5 is 82.5), on the lifter's and the coach's pages.
// Run: python3 -m http.server 4862 --bind 127.0.0.1 &  BASE=http://127.0.0.1:4862 CHROME_PATH=… node test/review-followups.browser.mjs
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('review-followups');
const BASE = (process.env.BASE || 'http://127.0.0.1:4862').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(url, vp, native) {
  const ctx = await b.newContext({ viewport: vp, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript((nat) => {
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    if (nat) { const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; }; if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); } }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, !!native);
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get(), null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}

// ---------- D: a damaged program is never sent from the template review ----------
for (const vp of [{ width: 1440, height: 900 }, { width: 393, height: 852 }]) {
  const p = await page('coach.html?demo=1', vp);
  const tag = 'D (' + vp.width + ')';
  const res = await p.evaluate(() => {
    const aid = Store.get().athletes[0].id;
    const bad = { id: 't-bad', name: 'Bad', payload: { weeks: [{ number: 1, days: [{ name: 'D1', exercises: [null, { lift: 'squat', sets: 'x' }] }] }] } };
    const r = templateReviewFor(bad, aid, 'keep');
    window.__sent = 0; window.commitTemplateToLifters = () => { window.__sent++; };
    openTemplateReview(bad, [aid], {});
    return { damaged: r.damaged };
  });
  ok(tag + ' the review marks the program damaged', res.damaged === true);
  const btn = p.locator('.dk-modal .is-primary, .tf-sheet .rb-go').first();
  await btn.waitFor();
  ok(tag + ' Send is disabled', await btn.isDisabled());
  ok(tag + ' says why', /can't be sent until its data is fixed/.test((await p.locator('.tf-block').first().textContent()) || ''));
  await btn.click({ force: true }).catch(() => {});
  await p.waitForTimeout(200);
  ok(tag + ' nothing sent', await p.evaluate(() => window.__sent) === 0);
  if (SHOTS) await p.screenshot({ path: SHOTS + '/damaged-' + vp.width + '.png' });
  // A healthy template still sends.
  const sent = await p.evaluate(async () => {
    document.querySelectorAll('.dk-veil, .ui-sheet-veil').forEach(x => x.remove());
    const aid = Store.get().athletes[0].id;
    const good = { id: 't-good', name: 'Good', payload: { weeks: [{ number: 1, days: [{ name: 'D1', exercises: [{ lift: 'squat', sets: [{ weight: 100, reps: 5, rpe: 7 }] }] }] }] } };
    openTemplateReview(good, [aid], {});
    return true;
  });
  const go = p.locator('.dk-modal .is-primary, .tf-sheet .rb-go').first();
  await go.waitFor();
  ok(tag + ' a healthy program: Send enabled', sent && !(await go.isDisabled()));
  await go.click();
  await p.waitForTimeout(200);
  ok(tag + ' a healthy program: sent', await p.evaluate(() => window.__sent) === 1);
  ok(tag + ' no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- L: laptop Start it keeps the old block first (REV-L01) ----------
{
  const p = await page('athlete.html?demo=1&solo=1', { width: 1440, height: 900 });
  await p.waitForFunction(() => window.LifterProgram && typeof LifterProgram.dataset === 'function', null, { timeout: 20000 });
  const setup = await p.evaluate(() => {
    const me = getCurrentUser();
    const cur = Store.get().programs.find(x => x.athleteId === me.id);
    const ds = JSON.parse(LifterProgram.dataset());
    window.__j = JSON.parse(JSON.stringify(ds.lifter.program)); window.__j.name = 'Fresh block';
    window._demoMode = false;   // the stubs below stand in for the server; nothing reaches the network
    window.persistProgram = () => {};
    window.__blocks0 = (Store.get().programBlocks || []).length;
    window.__before = JSON.stringify(cur);
    return { trained: programHasTraining(cur), name: cur.name, hasJ: !!(window.__j && window.__j.weeks && window.__j.weeks.length) };
  });
  ok('L the demo program has training and the editor block reads', setup.trained && setup.hasJ, JSON.stringify(setup));
  const fail = await p.evaluate(async () => {
    DB.addProgramBlock = async () => ({ ok: false });
    const r = await LifterProgram.replace(JSON.stringify(window.__j), '{}', 'Fresh block');
    const me = getCurrentUser();
    return { r, same: JSON.stringify(Store.get().programs.find(x => x.athleteId === me.id)) === window.__before, blocks: (Store.get().programBlocks || []).length - window.__blocks0 };
  });
  ok('L a failed past-block save: nothing changed, and said', fail.r && /Couldn't save your current program to your history, so nothing was changed/.test(fail.r.error || '') && fail.same && fail.blocks === 0, JSON.stringify(fail));
  const good = await p.evaluate(async () => {
    DB.addProgramBlock = async (b) => ({ ok: true, block: b });
    const r = await LifterProgram.replace(JSON.stringify(window.__j), '{}', 'Fresh block');
    const me = getCurrentUser();
    const now = Store.get().programs.find(x => x.athleteId === me.id);
    return { r, name: now && now.name, blocks: (Store.get().programBlocks || []).length - window.__blocks0 };
  });
  ok('L a saved past block: the new block starts', good.r && good.r.ok === true && good.name === 'Fresh block' && good.blocks === 1, JSON.stringify(good));
  ok('L no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- O: a parked program change opens the lifter's own program ----------
{
  const p = await page('athlete.html?demo=1&solo=1', { width: 393, height: 852 }, true);
  await p.evaluate(() => {
    const me = getCurrentUser();
    const prog = Store.get().programs.find(x => x.athleteId === me.id);
    _claimQueue();
    const key = 'program:' + prog.id;
    _writeOutbox([{ key, kind: 'program', payload: { id: prog.id, athleteId: me.id, name: prog.name, weeks: [] }, ts: Date.now(), parked: 'replaced', why: 'Not sent', lines: ['Squat, week 1, Day 1: 3x5 170kg → 3x5 175kg'] }]);
    const a = _readOutboxAttempts(); a[key] = 99; _writeOutboxAttempts(a);
    document.getElementById('tab-today').click();
    openUnsyncedSheet();
  });
  const btn = p.locator('.ui-sheet button', { hasText: 'Open and re-apply by hand' });
  await btn.waitFor();
  await btn.click();
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => ({ sel: (document.getElementById('tab-program') || {}).getAttribute && document.getElementById('tab-program').getAttribute('aria-selected'), pane: !!document.querySelector('#pane-program.active, [data-pane="program"].active, #pane-program:not([hidden])') }));
  ok('O Open goes to the lifter\'s program', r.sel === 'true', JSON.stringify(r));
  ok('O no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- P: Use this program again ----------
const seedOwnBlock = () => {
  const me = getCurrentUser();
  const wk = (n) => ({ id: 'bw' + n, number: n, days: [{ id: 'bd' + n, name: 'Day 1', exercises: [{ id: 'be' + n, lift: 'squat', variant: 'Competition', sets: [
    { id: 's' + n + 'a', weight: 120 + n * 5, plannedWeight: 120 + n * 5, reps: 5, plannedReps: 5, rpe: 7, completed: n === 1, completedAt: n === 1 ? '2026-11-02' : null },
    { id: 's' + n + 'x', weight: 160, reps: 1, rpe: 9, extra: true, completed: n === 1 }] }] }] });
  Store.update(s => { s.programBlocks = (s.programBlocks || []).concat([{ id: 'blk-own-1', athleteId: me.id, coachId: null, name: 'Base', weeks: [wk(1), wk(2)], maxes: { squat: 180 }, stats: { sets: 4, done: 2, sessions: 1 }, startedOn: '2026-11-02', endedOn: '2026-11-02', createdAt: '2026-11-20T10:00:00Z' }]); });
  return me.id;
};
for (const [tag, url, vp, nat] of [['solo phone', 'athlete.html?demo=1&solo=1', { width: 393, height: 852 }, true], ['solo laptop', 'athlete.html?demo=1&solo=1', { width: 1440, height: 900 }, false]]) {
  const p = await page(url, vp, nat);
  await p.evaluate(seedOwnBlock);
  const before = await p.evaluate(() => { const me = getCurrentUser(); const cur = Store.get().programs.find(x => x.athleteId === me.id); return { name: cur && cur.name, blocks: Store.get().programBlocks.length }; });
  await p.evaluate(() => openPastBlocks());
  const info = p.locator('.bd-sheet [data-bd-open="blk-own-1"]');
  await info.waitFor();
  ok('P ' + tag + ': the past blocks list the lifter\'s own block', true);
  await info.click();
  const use = p.locator('.bd-sheet .bd-page button', { hasText: 'Use this program again' });
  await use.waitFor();
  if (SHOTS) await p.screenshot({ path: SHOTS + '/past-block-' + tag.replace(' ', '-') + '.png' });
  await use.click();
  const go = p.locator('.pv-sheet .pv-go');
  await go.waitFor();
  const pv = await p.evaluate(() => ({ title: (document.querySelector('.pv-sheet .ui-sheet-title, .pv-sheet h2, .pv-sheet .ui-sheet-h') || {}).textContent || '', go: document.querySelector('.pv-sheet .pv-go').textContent }));
  ok('P ' + tag + ': the preview first', /Replace my program|Start this program/.test(pv.go), JSON.stringify(pv));
  await go.click();
  await p.waitForFunction(() => { const t = document.querySelector('.toast .ta-msg'); return t && /your program again/.test(t.textContent); }, null, { timeout: 8000 });
  const after = await p.evaluate(() => {
    const me = getCurrentUser(); const cur = Store.get().programs.find(x => x.athleteId === me.id);
    const sets = cur.weeks[0].days[0].exercises[0].sets;
    return { name: cur.name, weeks: cur.weeks.length, sets: sets.map(s => s.weight + 'x' + s.reps + (s.completed ? 'done' : '') + (s.extra ? 'extra' : '')).join(','), blocks: Store.get().programBlocks.length };
  });
  ok('P ' + tag + ': started from week 1 as written (no logged or extra sets)', after.name === 'Base' && after.weeks === 2 && after.sets === '125x5', JSON.stringify(after));
  ok('P ' + tag + ': the program it replaced is kept as a past block', after.blocks === before.blocks + 1, before.blocks + ' -> ' + after.blocks);
  await p.locator('.toast .ta-btn', { hasText: 'Undo' }).click();
  await p.waitForTimeout(300);
  const undone = await p.evaluate(() => { const me = getCurrentUser(); const cur = Store.get().programs.find(x => x.athleteId === me.id); return { name: cur && cur.name, blocks: Store.get().programBlocks.length }; });
  ok('P ' + tag + ': Undo puts the old program back', undone.name === before.name && undone.blocks === before.blocks, JSON.stringify(undone));
  ok('P ' + tag + ': no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
{
  const p = await page('athlete.html?demo=1', { width: 393, height: 852 }, true);
  await p.evaluate(seedOwnBlock);
  // You: the Past blocks row opens the same list
  const row = await p.evaluate(() => { document.getElementById('tab-you') && document.getElementById('tab-you').click(); return true; });
  await p.waitForTimeout(400);
  const youRow = p.locator('#pane-you button, #pane-you .ui-row', { hasText: 'Past blocks' }).first();
  ok('P coached: You lists Past blocks', row && await youRow.count() === 1);
  await youRow.click();
  const info = p.locator('.bd-sheet [data-bd-open="blk-own-1"]');
  await info.waitFor();
  await info.click();
  await p.locator('.bd-sheet .bd-page').waitFor();
  const r = await p.evaluate(() => ({ btn: !!Array.from(document.querySelectorAll('.bd-sheet .bd-page button')).find(b => /Use this program again/.test(b.textContent)), line: (document.querySelector('.bd-sheet .pb-coached') || {}).textContent || '' }));
  ok('P coached: no start offered', !r.btn);
  ok('P coached: says whose program is the current one', /^You train with \S+: their program is your current one\.$/.test(r.line), r.line);
  if (SHOTS) await p.screenshot({ path: SHOTS + '/past-block-coached.png' });
  ok('P coached: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- S: the stepper box reads a decimal comma ----------
for (const url of ['athlete.html?demo=1', 'coach.html?demo=1']) {
  const p = await page(url, { width: 393, height: 852 });
  await p.evaluate(() => {
    window.__got = [];
    const st = uiStepper({ input: true, value: 80, step: 0.5, min: 20, max: 300, label: 'Bodyweight', onChange: (n) => window.__got.push(n) });
    st.id = 'tstStep'; document.body.appendChild(st);
  });
  const box = p.locator('#tstStep .st-input');
  await box.fill('');
  await box.pressSequentially('82,5');
  const r = await p.evaluate(() => ({ last: window.__got[window.__got.length - 1], shown: document.querySelector('#tstStep .st-input').value, type: document.querySelector('#tstStep .st-input').type, mode: document.querySelector('#tstStep .st-input').inputMode }));
  ok('S (' + url + ') 82,5 is read as 82.5', r.last === 82.5 && r.shown === '82.5', JSON.stringify(r));
  ok('S (' + url + ') a text box with the decimal keypad', r.type === 'text' && r.mode === 'decimal');
  await box.press('ArrowUp');
  ok('S (' + url + ') the arrow keys still step', await p.evaluate(() => window.__got[window.__got.length - 1]) === 83);
  await box.blur();
  ok('S (' + url + ') blur shows the value with its step\'s decimals', await box.inputValue() === '83.0', await box.inputValue());
  ok('S (' + url + ') no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

await b.close();
console.log(`\nreview-followups: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
