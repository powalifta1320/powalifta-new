#!/usr/bin/env node
/*
 * Does the red Log set button stay where it is through a session?
 * The owner, 20 Nov: "The primary action should not shift around during the session flow."
 *
 * Coached demo lifter, the iPhone app's own layout and fonts (393 x 852). Walks the first exercise:
 * before set 1, after logging it (a rating question may show), after rating it, the same for set 2.
 * Prints where the button's top edge sits in each state, with the page scrolled to its top, and the
 * largest move. Passes when the button never moves more than 1 px while the lifter is on one exercise.
 *
 *     CHROME_PATH=… node test/jobs/lifter-steady.mjs [repoRoot]
 */
import { open, report, HERE, treeName } from './lib.mjs';
const root = process.argv[2] || HERE;
const tree = treeName(root);

const j = await open(root, 'athlete.html?demo=1', { width: 393, height: 852, phone: true, native: true, fonts: true });
const p = j.page;
await p.waitForSelector('[data-pane=today] .btn-primary', { timeout: 20000 });
await p.waitForFunction(() => typeof Store !== 'undefined' && (Store.get().workoutLogs || []).length > 0);
await p.waitForFunction(() => document.fonts && document.fonts.status === 'loaded').catch(() => {});
await p.waitForTimeout(1600);
await j.resetCounts();

const hero = () => p.locator('[data-pane=today] .btn-primary', { hasText: 'Log set' }).first();
const toTop = () => p.evaluate(() => { const m = document.querySelector('.dash-main'); const sc = document.scrollingElement; if (sc) sc.scrollTo(0, 0); if (m) m.scrollTo(0, 0); });
async function where(state) {
  await toTop();
  await p.waitForTimeout(400);
  const b = await hero().boundingBox();
  return { state, top: b ? Math.round(b.y * 10) / 10 : null };
}
async function clearMoment() {
  const m = p.locator('.pr-toast.pr-moment');
  if (!(await m.count()) || !(await m.first().isVisible())) return;
  const close = m.locator('button', { hasText: /^(Done|Close|Continue|Not now|Keep lifting)$/ }).first();
  if (await close.count()) await close.tap(); else await m.first().tap({ position: { x: 8, y: 8 } });
  await p.waitForTimeout(500);
}
// The rating question, wherever the build puts it: Train v10's own block, else nothing to answer.
async function question() {
  const ask = p.locator('.tx-ask');
  return (await ask.count()) > 0 && (await ask.first().isVisible()) ? ask.first() : null;
}

const states = [];
let why = '';
const n0 = await p.evaluate(() => Store.get().workoutLogs.length);
try {
  states.push(await where('before set 1'));
  for (let i = 1; i <= 2; i++) {
    await hero().tap();
    await p.waitForFunction((k) => Store.get().workoutLogs.length >= k, n0 + i, { timeout: 2500 });
    await p.waitForTimeout(900);
    await clearMoment();
    const ask = await question();
    states.push(await where('set ' + i + ' logged' + (ask ? ', asked how hard it was' : '')));
    if (ask) {
      await ask.getByText('8', { exact: true }).first().tap();
      await p.waitForFunction((k) => (Store.get().workoutLogs[k].rpe || 0) > 0, n0 + i - 1, { timeout: 5000 });
      await p.waitForTimeout(900);
      states.push(await where('set ' + i + ' rated'));
    }
  }
} catch (e) { why = String(e.message || e).split('\n')[0]; }

// The same button once the session moves on to the next exercise. Reported apart and not part of the pass:
// the cue lines under the load differ from one exercise to the next, in every version so far.
const next = [];
try {
  if (!why) {
    await hero().tap();
    await p.waitForFunction((k) => Store.get().workoutLogs.length >= k, n0 + 3, { timeout: 2500 });
    await p.waitForTimeout(900);
    await clearMoment();
    const ask = await question();
    next.push(await where('next exercise' + (ask ? ', asked about the last set' : '')));
    if (ask) {
      await ask.getByText('Skip', { exact: true }).first().tap();
      await p.waitForTimeout(900);
      next.push(await where('next exercise, question skipped'));
    }
  }
} catch (e) { next.push({ state: 'next exercise: ' + String(e.message || e).split('\n')[0], top: null }); }

const tops = states.map((s) => s.top).filter((t) => t != null);
const shift = tops.length ? Math.round((Math.max(...tops) - Math.min(...tops)) * 10) / 10 : null;
const all = tops.concat(next.map((s) => s.top).filter((t) => t != null));
const across = all.length ? Math.round((Math.max(...all) - Math.min(...all)) * 10) / 10 : null;
const c = await j.counts();
const ok = !why && tops.length === states.length && shift !== null && shift <= 1 && j.errors.length === 0;
await j.close();
report('L3  the Log set button stays put', tree, {
  ok, clicks: c.clicks, keys: c.keys, shift, across, states, next,
  note: 'largest move on one exercise ' + shift + ' px · ' + states.map((s) => s.state + ' ' + s.top).join(' > ')
    + ' · into the next exercise ' + across + ' px (' + next.map((s) => s.state + ' ' + s.top).join(' > ') + ')',
  why: why || (shift > 1 ? 'the button moved ' + shift + ' px between states of the same exercise' : '') || (j.errors[0] || ''),
});
