#!/usr/bin/env node
/*
 * The lifter website's Home and the solo builder: press the things a lifter came for and check the app's own data
 * afterwards (never only the screen). Demo data; nothing leaves the machine.
 *
 *   CHROME_PATH=… node test/jobs/lifter-home.mjs [repoRoot]
 */
import { open, HERE } from './lib.mjs';
const ROOT = process.argv[2] || HERE;
let pass = 0, fail = 0;
const say = (ok, what, more) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (more ? '  (' + more + ')' : '')); };
const snap = (page) => page.evaluate(() => JSON.stringify(Store.get()));
const pane = (page) => page.evaluate(() => (document.querySelector('section[data-pane]:not(.hidden)') || {}).id || '');

// ---------- Home, coached ----------
let s = await open(ROOT, 'athlete.html?demo=1', { width: 1440, height: 775, fonts: true });
let page = s.page; await page.waitForTimeout(2500);
say(await pane(page) === 'pane-home', 'a laptop lands on Home');

// 1. log a bodyweight in place
let before = await snap(page);
const bw = page.locator('#homeArea input[type=number]').first();
await bw.fill('82.6'); await page.locator('#homeArea button', { hasText: /^Log$/ }).first().click(); await page.waitForTimeout(900);
let after = await snap(page);
const n = (t, x) => t.split(x).length - 1;
say(n(after, '82.6') > n(before, '82.6'), 'a bodyweight typed on Home is in the app\'s data', 'entries holding 82.6: ' + n(before, '82.6') + ' before, ' + n(after, '82.6') + ' after');
say(/82\.6/.test(await page.locator('#homeArea').innerText()), 'Home shows the new weigh-in');

// 2. write to the coach
before = await snap(page);
await page.locator('#homeArea textarea').first().fill('Checking the reply box from Home');
await page.locator('#homeArea button', { hasText: /^Send$/ }).first().click(); await page.waitForTimeout(900);
after = await snap(page);
say(n(after, 'Checking the reply box from Home') > n(before, 'Checking the reply box from Home'), 'a message written on Home is in the thread\'s data');
say((await page.locator('#homeArea textarea').first().inputValue()) === '', 'the box empties after sending');

// 3. isolate one lift on the chart (the other two fade: the page marks them is-dim and the pressed one aria-pressed)
const lifts = () => page.evaluate(() => [...document.querySelectorAll('#homeArea button.lh-lift')].map((b) => (b.getAttribute('aria-pressed') === 'true' ? 'on' : b.classList.contains('is-dim') ? 'dim' : 'plain')).join(' '));
const l0 = await lifts();
await page.locator('#homeArea button', { hasText: /^Squat/ }).first().click(); await page.waitForTimeout(500);
const l1 = await lifts();
say(l0 === 'plain plain plain' && l1 === 'on dim dim', 'pressing Squat leaves one lift lit on the chart', l0 + ' then ' + l1);

// 4. the doors out of Home
for (const [label, want] of [['Open Progress', 'pane-progress'], ['Messages', 'pane-coach'], ['Open session', 'pane-today'], ['Full program', 'pane-program']]) {
  // click the row where its icon is: since 27 Nov the laptop sidebar folds to a 68 px rail, and the row's middle is under the page
  await page.locator('#tab-home').click({ position: { x: 24, y: 14 } }); await page.waitForTimeout(400);
  await page.mouse.move(820, 420); await page.waitForTimeout(200);
  await page.locator('#homeArea button', { hasText: new RegExp('^' + label + '$') }).first().click(); await page.waitForTimeout(700);
  const got = await pane(page);
  say(got === want, '"' + label + '" opens ' + want.replace('pane-', ''), got === want ? '' : 'it opened ' + got);
}
say(s.errors.length === 0, 'no script errors on the coached Home', s.errors[0] || '');
await s.close();

// ---------- the solo lifter's builder ----------
s = await open(ROOT, 'athlete.html?demo=1&solo=1', { width: 1440, height: 900, fonts: true });
page = s.page; await page.waitForTimeout(2500);
say(await pane(page) === 'pane-home', 'a solo lifter\'s laptop lands on Home');
await page.locator('#homeArea button', { hasText: /^Edit program$/ }).first().click(); await page.waitForTimeout(3500);
say(await pane(page) === 'pane-program', '"Edit program" opens the builder');
const fr = page.frames().find((f) => /programs\.html/.test(f.url()));
say(!!fr, 'the builder is the coach desk\'s editor in solo mode', fr ? fr.url().replace(/^.*\/coach-preview/, 'coach-preview') : 'no frame');
if (fr) {
  const mine = () => page.evaluate(() => JSON.stringify((Store.get().programs || []).filter((p) => p.athleteId === user.id)));
  const fields = await fr.evaluate(() => [...document.querySelectorAll('input')].filter((i) => i.getBoundingClientRect().width > 0).slice(0, 8).map((i) => (i.getAttribute('aria-label') || i.name || i.className || '?') + '=' + i.value));
  console.log('     first fields in the editor: ' + fields.join(' | '));
  const p0 = await mine();
  // change the first reps field (3 -> 4) the way a person would: click, type, Tab
  const reps = fr.locator('input').filter({ has: fr.locator(':scope') }).nth(1);
  const repsByLabel = fr.locator('input[aria-label*="eps" i]').first();
  const target = (await repsByLabel.count()) ? repsByLabel : reps;
  const was = await target.inputValue();
  await target.click(); await target.fill(was === '4' ? '5' : '4'); await target.press('Tab'); await page.waitForTimeout(1500);
  const p1 = await mine();
  say(p0 !== p1, 'a number changed in the builder changes the lifter\'s own program', 'the field read ' + was + ', now ' + (await target.inputValue()) + '; program data ' + (p0 === p1 ? 'unchanged' : 'changed'));
  // undo with the keyboard, as the coach editor promises
  await fr.locator('body').press('Meta+z'); await page.waitForTimeout(1200);
  const p2 = await mine();
  say(p2 === p0, 'Cmd+Z in the builder puts the program back as it was');
  // the three views
  for (const v of ['Week sheet', 'Block sheet', 'Simple']) {
    await fr.locator('button', { hasText: new RegExp('^\\s*' + v + '\\s*$') }).first().click(); await page.waitForTimeout(900);
    const ok = await fr.evaluate(() => document.body.innerText.length > 200 && !document.querySelector('.err, .error-screen'));
    say(ok, 'the builder shows "' + v + '"');
  }
  await fr.locator('button', { hasText: /^\s*Library\s*$/ }).first().click(); await page.waitForTimeout(1200);
  const lib = await fr.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
  say(/template|Templates|Start/i.test(lib), 'Library opens, with templates to start from', lib.slice(0, 150));
}
say(s.errors.length === 0, 'no script errors in the solo builder', s.errors[0] || '');
await s.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
