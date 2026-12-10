// REV-S01 + REV-C01 (the 10 Dec review) in a real browser, on coach.html?demo=1 at 1440x900 with the database layer
// stubbed as the server answers once migration-review-fixes-2026-12-10.sql runs (no network):
//   1. a coach's save that meets the lifter's own program asks first, in the app's own sheet:
//      '<Lifter> has their own program "Base".' / 'Sending yours moves theirs to their past blocks.' / Send / Cancel.
//      Nothing is taken before Send; Cancel says 'Not sent. <Lifter> keeps their own program "Base".'
//   2. template apply after Send, then Undo: the lifter's own program is given back (giveBackProgramSlot with the kept
//      block), the coach's is NOT deleted on its own, and the toast says it is back.
//   3. Undo refused by the server (the lifter already trained on it): the toast says what really happened, and the
//      coach's program stays on the screen.
// Run: python3 -m http.server 4830 --bind 127.0.0.1 &  BASE=http://127.0.0.1:4830 CHROME_PATH=… node test/slot-ask.browser.mjs
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('slot-ask');
const BASE = (process.env.BASE || 'http://127.0.0.1:4830').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page() {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/coach.html?demo=1', { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length > 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  // The server as it answers after the migration, for a lifter with no program on the coach's screen (their own one is
  // invisible to the coach): the first save is refused needsConfirm, a save with { takeSlot } lands.
  await p.evaluate(() => {
    const a = Store.get().athletes.find(x => !Store.get().programs.some(p => p.athleteId === x.id)) || Store.get().athletes[0];
    Store.update(s => { s.programs = s.programs.filter(p => p.athleteId !== a.id); });
    window.__aid = a.id; window.__first = String(a.name).trim().split(/\s+/)[0];
    window.__calls = [];
    window._demoMode = false;   // the stubbed layer below stands in for the server; nothing reaches the network
    DB.getUserId = async () => 'coach-me';
    DB.upsertProgram = async (prog, o) => {
      window.__calls.push(['upsert', !!(o && o.takeSlot)]);
      if (o && o.takeSlot) return { rev: 0, tookSlot: { blockId: 'blk-own-1', ownName: 'Base' } };
      const e = new Error('The lifter already has a program of their own'); e.slotTaken = true; e.needsConfirm = true; e.ownName = 'Base'; throw e;
    };
    DB.deleteProgram = async (id) => { window.__calls.push(['delete', id]); };
    DB.giveBackProgramSlot = async (id) => { window.__calls.push(['giveBack', id]); return { status: window.__giveBack || 'restored' }; };
    window.notifyAthleteAssigned = async () => {};
  });
  return p;
}
const built = () => ({ id: 'p-new-' + Math.random().toString(36).slice(2, 8), athleteId: window.__aid, coachId: 'coach-me', name: 'Strength 1', weeks: [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 100, reps: 5, rpe: 7 }] }] }] }] });

// 1 + 2: ask, Send, then Undo gives their own back
{
  const p = await page();
  const first = await p.evaluate(() => window.__first);
  await p.evaluate((src) => { const mk = eval('(' + src + ')'); window.__done = commitTemplateToLifters({ name: 'Strength 1' }, [mk()], {}); }, built.toString());
  const sheet = p.locator('.ui-sheet');
  await sheet.waitFor();
  const title = (await sheet.locator('.ui-sheet-title').textContent()) || '';
  const sub = (await sheet.locator('.ui-sheet-sub').textContent()) || '';
  ok('1. the coach is asked first, in the app\'s own sheet', title === first + ' has their own program "Base".' && sub === 'Sending yours moves theirs to their past blocks.', title + ' / ' + sub);
  ok('1. nothing taken before Send', JSON.stringify(await p.evaluate(() => window.__calls)) === '[["upsert",false]]', JSON.stringify(await p.evaluate(() => window.__calls)));
  if (SHOTS) await p.screenshot({ path: SHOTS + '/1-ask.png' });
  await sheet.locator('button', { hasText: 'Send' }).click();
  await p.evaluate(() => window.__done);
  const t1 = await p.locator('.toast').first().textContent();
  ok('2. sent, with Undo', /sent/.test(t1 || '') && await p.locator('.toast .ta-btn').count() === 1, t1);
  ok('2. the save went again with takeSlot', JSON.stringify(await p.evaluate(() => window.__calls)) === '[["upsert",false],["upsert",true]]');
  await p.locator('.toast .ta-btn').click();
  await p.waitForFunction(() => window.__calls.some(c => c[0] === 'giveBack'));
  await p.waitForTimeout(300);
  const calls = await p.evaluate(() => window.__calls);
  ok('2. Undo gives the lifter\'s own program back (the kept block), never a bare delete of the coach\'s', calls.some(c => c[0] === 'giveBack' && c[1] === 'blk-own-1') && !calls.some(c => c[0] === 'delete'), JSON.stringify(calls));
  const t2 = await p.locator('.toast').first().textContent();
  ok('2. the toast says their own program is back', t2 === 'Put back as it was: their own program is back', t2);
  if (SHOTS) await p.screenshot({ path: SHOTS + '/2-undo.png' });
  ok('no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// 3: Undo the server refuses (the lifter trained on it): said as it is, the coach's program stays
{
  const p = await page();
  const first = await p.evaluate(() => { window.__giveBack = 'logged'; return window.__first; });
  await p.evaluate((src) => { const mk = eval('(' + src + ')'); window.__done = commitTemplateToLifters({ name: 'Strength 1' }, [mk()], {}); }, built.toString());
  await p.locator('.ui-sheet button', { hasText: 'Send' }).click();
  await p.evaluate(() => window.__done);
  await p.locator('.toast .ta-btn').click();
  await p.waitForFunction(() => window.__calls.some(c => c[0] === 'giveBack'));
  await p.waitForTimeout(300);
  const t = await p.locator('.toast').first().textContent();
  ok('3. a refused Undo says so', t === 'Not undone for ' + first + ': your program stays, and their own is in their past blocks.', t);
  ok('3. the coach\'s program stays on the screen', await p.evaluate(() => Store.get().programs.some(x => x.athleteId === window.__aid)));
  if (SHOTS) await p.screenshot({ path: SHOTS + '/3-undo-refused.png' });
  await p.context().close();
}
// 1b: Cancel
{
  const p = await page();
  const first = await p.evaluate(() => window.__first);
  await p.evaluate((src) => { const mk = eval('(' + src + ')'); window.__done = commitTemplateToLifters({ name: 'Strength 1' }, [mk()], {}); }, built.toString());
  await p.locator('.ui-sheet .ui-sheet-cancel').click();
  await p.evaluate(() => window.__done);
  const t = await p.locator('.toast').first().textContent();
  ok('1b. Cancel: not sent, and said so', t === 'Not sent. ' + first + ' keeps their own program "Base".', t);
  ok('1b. nothing taken', JSON.stringify(await p.evaluate(() => window.__calls)) === '[["upsert",false]]');
  ok('1b. the coach\'s program does not stay on the screen as if sent', await p.evaluate(() => !Store.get().programs.some(x => x.athleteId === window.__aid)));
  await p.context().close();
}
// 5: Ask AI Insert goes through the same review and the same question (merge of REV-C08 and REV-S01), above the panel
{
  const p = await page();
  const first = await p.evaluate(() => window.__first);
  await p.evaluate(() => { window.__ai = window.__applyAIProgram({ name: 'AI block', weeks: [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 100, reps: 5, rpe: 7 }] }] }] }] }, { athleteId: window.__aid }); });
  const go = p.locator('.dk-modal .is-primary, .tf-sheet .rb-go').first();
  await go.waitFor();
  ok('5. Ask AI: the review first, nothing saved', JSON.stringify(await p.evaluate(() => window.__calls)) === '[]');
  await go.click();
  const sheet = p.locator('.ui-sheet-veil.is-over-ai .ui-sheet');
  await sheet.waitFor();
  const title = (await sheet.locator('.ui-sheet-title').textContent()) || '';
  ok('5. Ask AI: the lifter\'s own program is asked about, above the assistant\'s panel', title === first + ' has their own program "Base".', title);
  await sheet.locator('button', { hasText: 'Send' }).click();
  const r = await p.evaluate(() => window.__ai);
  ok('5. Ask AI: sent after Send, with the slot taken', r && r.ok === true && JSON.stringify(await p.evaluate(() => window.__calls)) === '[["upsert",false],["upsert",true]]', JSON.stringify(r));
  ok('no page errors (5)', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// 4: the lifter is told on their next open, once, in plain words
{
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => { try { localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-tour-athlete-done', '1'); localStorage.setItem('powa-demo-tour-seen-lifter', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden'); } catch (e) {} });
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/athlete.html?demo=1', { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof tellMovedPrograms === 'function' && typeof Store !== 'undefined', null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    window.__seen = [];
    DB.movedBlockNotes = async () => [{ id: 'blk-own-1', name: 'Base', coachName: 'Nina Park' }];
    DB.markMovedBlockSeen = async (id) => { window.__seen.push(id); return true; };
    window._demoMode = false;
    tellMovedPrograms();
  });
  await p.waitForFunction(() => window.__seen.length === 1, null, { timeout: 5000 });
  const t = await p.locator('.toast .ta-msg').first().textContent();
  ok('4. the lifter\'s note', t === 'Your coach Nina sent you a program. Your own program "Base" is in your past blocks.', t);
  ok('4. the note opens the past blocks (See it)', await p.locator('.toast .ta-btn', { hasText: 'See it' }).count() === 1);
  ok('4. marked seen once', JSON.stringify(await p.evaluate(() => window.__seen)) === '["blk-own-1"]');
  if (SHOTS) await p.screenshot({ path: SHOTS + '/4-lifter-note.png' });
  await ctx.close();
}
await b.close();
console.log(`\nslot-ask: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
