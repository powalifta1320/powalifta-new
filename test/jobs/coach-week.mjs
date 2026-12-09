#!/usr/bin/env node
/*
 * The coach's weekly loop for one lifter, counted. Coach demo, laptop (1440 x 900), Programs, Arjun (demo-a1).
 *
 *   C1  Take the suggestions for next week and get them to the lifter (the red button, until it has nothing left to send).
 *   C2  Add week 4, written from week 3.
 *   C3  One small change by hand: week 3's squat top set goes from RPE 9 to RPE 9.5.
 *
 * The script takes whichever editor the tree opens on (the week's cards, or the block sheet) and says which.
 *     CHROME_PATH=… node test/jobs/coach-week.mjs [repoRoot]
 */
import { open, report, HERE, treeName } from './lib.mjs';
const root = process.argv[2] || HERE;
const tree = treeName(root);

const arjun = (p) => p.evaluate(() => {
  const pr = Store.get().programs.find((x) => x.athleteId === 'demo-a1');
  const sets = (w) => (w.days || []).reduce((n, d) => n + (d.exercises || []).reduce((m, e) => m + (e.sets || []).length, 0), 0);
  const top = (w, di) => { const e = ((w.days || [])[di] || {}).exercises || []; const s = (e[0] || {}).sets || []; return s[0] || {}; };
  let pending = null;
  try { if (typeof dkPbChanges === 'function') pending = dkPbChanges(pr).length; } catch (e) { pending = 'error'; }
  return { weeks: pr.weeks.length, sets: pr.weeks.map(sets), w2squat: top(pr.weeks[1], 0).weight || 0, w2bench: top(pr.weeks[1], 1).weight || 0, w3squatRpe: top(pr.weeks[2], 0).rpe, pending };
});
const primary = (p) => p.locator('#programArea .dk-btn.is-primary').first();
const label = async (p) => ((await primary(p).count()) ? (await primary(p).innerText()).replace(/\s+/g, ' ').trim() : '');

async function boot() {
  const j = await open(root, 'coach.html?demo=1#programs', { width: 1440, height: 900 });
  const p = j.page;
  await p.waitForSelector('#programArea .dk-btn.is-primary', { timeout: 20000 });
  await p.waitForTimeout(900);
  // VIEW=week measures the week's cards on a tree that opens on the block sheet (the switch itself is not counted).
  if (process.env.VIEW === 'week' && (await p.locator('table.bg-t').count())) {
    await p.locator('#programArea .dk-seg-btn', { hasText: 'Week' }).click();
    await p.waitForTimeout(700);
  }
  const sheet = (await p.locator('table.bg-t').count()) > 0;
  await j.resetCounts();
  return { j, p, sheet };
}

async function takeAndSend() {
  const { j, p, sheet } = await boot();
  const steps = []; let why = '', afterTake = null;
  try {
    for (let i = 0; i < 6; i++) {
      const l = await label(p);
      if (!/^(Take|Publish|Send)/.test(l)) { steps.push('then: ' + (l || 'nothing')); break; }
      steps.push(l);
      await primary(p).click();
      await p.waitForTimeout(700);
      if (/^Take/.test(l)) afterTake = (await arjun(p)).pending;
    }
  } catch (e) { why = String(e.message || e).split('\n')[0]; }
  const a = await arjun(p); const c = await j.counts();
  const ok = !why && a.w2squat > 0 && a.w2bench > 0 && j.errors.length === 0;
  await j.close();
  return { ok, clicks: c.clicks, keys: c.keys, view: sheet ? 'block sheet' : 'week cards', unsentAfterTake: afterTake, unsentAtEnd: a.pending,
    note: steps.join(' > ') + ' · week 2 tops ' + a.w2squat + ' / ' + a.w2bench + ' kg · unsent changes after Take: ' + afterTake + ', at the end: ' + a.pending, why: why || (j.errors[0] || '') };
}

async function addWeek() {
  const { j, p, sheet } = await boot();
  let why = '';
  try {
    if (sheet) { await p.locator('.bg-addwk-btn').click(); }
    else {
      await p.locator('#programArea .dp-tile-add').click();
      await p.waitForTimeout(500);
      await p.locator('#programArea .dp-tool', { hasText: 'Copy last week' }).click();
    }
    await p.waitForTimeout(700);
  } catch (e) { why = String(e.message || e).split('\n')[0]; }
  const a = await arjun(p); const c = await j.counts();
  const ok = !why && a.weeks === 4 && a.sets[3] === a.sets[2] && a.sets[3] > 0 && j.errors.length === 0;
  await j.close();
  return { ok, clicks: c.clicks, keys: c.keys, view: sheet ? 'block sheet' : 'week cards', note: 'sets per week ' + a.sets.join(', '), why: why || (j.errors[0] || '') };
}

async function smallChange() {
  const { j, p, sheet } = await boot();
  let why = '', how = '';
  try {
    if (sheet) {
      // The cell holds the whole exercise for that week as one line of text: "1x2 @9, 3x4 165kg @8".
      await p.locator('table.bg-t tbody tr:has(.bg-ex)').first().locator('.bg-c').nth(2).click();
      await p.keyboard.press('Enter');
      await p.locator('textarea.bg-in').waitFor({ state: 'visible', timeout: 3000 });
      await p.keyboard.press('ArrowLeft');          // the text opens selected; Left puts the cursor at its start (Home does not, on a Mac)
      for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowRight');
      await p.keyboard.type('.5');
      await p.keyboard.press('Enter');
      how = 'open the cell, walk the cursor to the RPE, add .5';
    } else {
      await p.locator('#programArea button.dp-tile').nth(2).click();   // week 3's tile (its text holds a hidden "W", so not matched by words)
      await p.waitForTimeout(500);
      const eff = p.locator('#programArea input.dp-cell.dp-e').first();
      await eff.click();
      const all = await eff.evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length);
      if (!all) await p.keyboard.press('ControlOrMeta+A');
      await p.keyboard.type('9.5');
      await p.keyboard.press('Enter');
      how = 'open week 3, click the RPE field, type 9.5';
    }
    await p.waitForTimeout(600);
  } catch (e) { why = String(e.message || e).split('\n')[0]; }
  const a = await arjun(p); const c = await j.counts();
  const ok = !why && Number(a.w3squatRpe) === 9.5 && j.errors.length === 0;
  await j.close();
  return { ok, clicks: c.clicks, keys: c.keys, view: sheet ? 'block sheet' : 'week cards', note: how + ' · week 3 squat top set RPE is now ' + a.w3squatRpe, why: why || (j.errors[0] || '') };
}

report('C1  take the suggestions and send them', tree, await takeAndSend());
report('C2  add week 4 from week 3', tree, await addWeek());
report('C3  one RPE up by half a point', tree, await smallChange());
