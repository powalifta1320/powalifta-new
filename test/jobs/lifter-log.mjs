#!/usr/bin/env node
/*
 * The lifter's job between sets, counted. Coached demo lifter, iPhone layout (393 x 852, touch).
 *
 *   L1  Log the first exercise's three sets as written.
 *   L1r The same, and every set carries an RPE the lifter chose (not one copied from the plan).
 *   L2  The bar is 2.5 kg heavier than written: change the weight, then log that set.
 *
 *     CHROME_PATH=… node test/jobs/lifter-log.mjs [repoRoot]
 */
import { open, report, HERE, treeName } from './lib.mjs';
const root = process.argv[2] || HERE;
const tree = treeName(root);

const logs = (p) => p.evaluate(() => (Store.get().workoutLogs || []).map((l) => ({ w: l.weight, r: l.reps, rpe: l.rpe || 0 })));
const heroLog = (p) => p.locator('[data-pane=today] .btn-primary', { hasText: 'Log set' }).first();
const grew = (p, n) => p.waitForFunction((k) => (Store.get().workoutLogs || []).length >= k, n, { timeout: 2500 });

async function boot() {
  const j = await open(root, 'athlete.html?demo=1', { width: 393, height: 852, phone: true });
  await j.page.waitForSelector('[data-pane=today] .btn-primary', { timeout: 20000 });
  await j.page.waitForFunction(() => typeof Store !== 'undefined' && (Store.get().workoutLogs || []).length > 0);
  await j.page.waitForTimeout(1200);          // the sheets swallow taps for 400 ms after opening; the boot paints once more
  await j.resetCounts();
  return j;
}
// A full-screen moment (a PR) sits over the next Log set. Closing it is a tap the lifter really makes.
async function clearMoment(p) {
  const m = p.locator('.pr-toast.pr-moment');
  if (!(await m.count()) || !(await m.first().isVisible())) return 0;
  const close = m.locator('button', { hasText: /^(Done|Close|Continue|Not now|Keep lifting)$/ }).first();
  if (await close.count()) await close.tap(); else await m.first().tap({ position: { x: 8, y: 8 } });
  await p.waitForTimeout(450);
  return 1;
}

async function threeSets(rate) {
  const j = await boot(); const p = j.page;
  const before = (await logs(p)).length;
  let moments = 0, rated = 0, why = '';
  try {
    for (let i = 1; i <= 3; i++) {
      moments += await clearMoment(p);
      await heroLog(p).tap();
      await grew(p, before + i);
      if (rate) {
        const ask = p.locator('.tx-ask');
        if (await ask.count() && await ask.first().isVisible()) {
          await p.waitForTimeout(450);
          await ask.getByText('8', { exact: true }).first().tap();
          await p.waitForFunction((k) => { const l = Store.get().workoutLogs; return (l[k].rpe || 0) > 0; }, before + i - 1, { timeout: 5000 });
          rated++;
        }
      }
      await p.waitForTimeout(350);
    }
  } catch (e) { why = String(e.message || e).split('\n')[0]; }
  const after = await logs(p);
  const mine = after.slice(before);
  const c = await j.counts();
  const allRpe = mine.length === 3 && mine.every((l) => l.rpe > 0);
  const ok = !why && mine.length === 3 && (!rate || allRpe) && j.errors.length === 0;
  const note = [mine.map((l) => l.w + 'x' + l.r + (l.rpe ? '@' + l.rpe : '')).join(', '),
    rate ? (rated ? 'RPE chosen by the lifter after each set' : (allRpe ? 'RPE copied from the plan, never asked' : 'no RPE recorded')) : '',
    moments ? moments + ' full-screen moment closed' : ''].filter(Boolean).join(' · ');
  await j.close();
  return { ok, clicks: c.clicks, keys: c.keys, note, why: why || (j.errors[0] || ''), rpeAsked: rated > 0 };
}

async function heavier() {
  const j = await boot(); const p = j.page;
  const before = await logs(p);
  let why = '', deadTap = false;
  try {
    const load = p.locator('.tx-set-load.is-tap').first();
    await load.scrollIntoViewIfNeeded();
    await load.tap();
    const sheet = p.locator('.ui-sheet-veil').last();
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await p.waitForTimeout(500);
    await sheet.getByRole('button', { name: 'More weight' }).tap();
    await sheet.locator('.btn-primary', { hasText: 'Log set' }).tap();
    // Log set should log. If nothing lands in 2.5 s the tap was dead: pick an RPE as the sheet asks, and try again.
    const landed = await grew(p, before.length + 1).then(() => true).catch(() => false);
    if (!landed) {
      deadTap = true;
      await sheet.getByText('8', { exact: true }).first().tap();
      await sheet.locator('.btn-primary', { hasText: 'Log set' }).tap();
      await grew(p, before.length + 1);
    }
  } catch (e) { why = String(e.message || e).split('\n')[0]; }
  const after = await logs(p);
  const last = after[after.length - 1] || {};
  const c = await j.counts();
  const ok = !why && !deadTap && after.length === before.length + 1 && last.w === 185 && last.r === 3 && j.errors.length === 0;
  await j.close();
  return { ok, clicks: c.clicks, keys: c.keys, deadTap,
    note: last.w + 'x' + last.r + (last.rpe ? '@' + last.rpe : ' (no RPE)') + (deadTap ? ' · the first Log set did nothing (no log, no message) until an RPE was picked' : ''),
    why: why || (deadTap ? 'Log set in the set sheet ignored a tap' : '') || (j.errors[0] || '') };
}

report('L1  log three sets as written', tree, await threeSets(false));
report('L1r three sets, each with a chosen RPE', tree, await threeSets(true));
report('L2  2.5 kg heavier, then log', tree, await heavier());
