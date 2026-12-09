#!/usr/bin/env node
/*
 * The lifter's morning check (daily-check.js, 27 Nov), met the way a lifter meets it: the first open of a day on a phone.
 * Demo data; nothing leaves the machine.
 *
 *   CHROME_PATH=… node test/jobs/lifter-daily.mjs <repoRoot> <outDir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { open } from './lib.mjs';

const [ROOT, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const say = (ok, what, more) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (more ? '  (' + more + ')' : '')); };
const note = (t) => console.log('     ' + t);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const sheet = (page) => page.evaluate(() => {
  const s = document.querySelector('.dc-sheet'); if (!s) return null;
  const r = s.getBoundingClientRect();
  const t = (q) => { const e = s.querySelector(q); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  const btns = [...s.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => { const br = b.getBoundingClientRect(); return { text: b.textContent.replace(/\s+/g, ' ').trim(), h: Math.round(br.height), w: Math.round(br.width), in: br.bottom <= innerHeight && br.top >= 0 }; });
  return { count: t('.dc-count'), title: t('.dc-h'), sub: t('.dc-sub'), buttons: btns, top: Math.round(r.top), bottom: Math.round(r.bottom), winH: innerHeight };
});
const store = (page) => page.evaluate(() => { const s = Store.get(); const u = (typeof user !== 'undefined' && user) || {}; const today = new Date(); const d = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0'); return { bwToday: (s.bodyweight || []).filter((b) => b.athleteId === u.id && b.date === d).map((b) => b.weight), bwCount: (s.bodyweight || []).length, readiness: (() => { try { return typeof getReadiness === 'function' ? getReadiness() : JSON.stringify(Object.keys(localStorage).filter((k) => /readi/i.test(k)).map((k) => k + '=' + localStorage.getItem(k))); } catch (e) { return 'n/a'; } })(), day: (() => { try { return JSON.stringify(PowaDaily.dayState()); } catch (e) { return 'n/a'; } })() }; });

async function start(url, o) {
  const s = await open(ROOT, url, Object.assign({ width: 393, height: 852, fonts: true, phone: true, native: true, daily: true }, o || {}));
  await s.page.evaluate(() => { try { localStorage.setItem('powa-theme', 'dark'); } catch (e) {} });
  return s;
}

/* One pass through whatever the sheet asks, step by step; returns what it met. */
async function walk(page, tag, choose) {
  const met = [];
  for (let i = 0; i < 5; i++) {
    const sh = await sheet(page); if (!sh) break;
    met.push(sh.title);
    note(sh.count + ' · "' + sh.title + '" · ' + sh.sub);
    note('   buttons: ' + sh.buttons.map((b) => b.text + ' ' + b.w + 'x' + b.h + (b.in ? '' : ' (OUT OF WINDOW)')).join(' · '));
    say(sh.buttons.every((b) => b.in) && sh.bottom <= sh.winH + 1, '"' + sh.title + '": the whole sheet is inside the screen', 'sheet ' + sh.top + ' to ' + sh.bottom + ' of ' + sh.winH);
    say(sh.buttons.every((b) => b.h >= 44), '"' + sh.title + '": every button is at least 44 pt tall', sh.buttons.filter((b) => b.h < 44).map((b) => b.text + ' ' + b.h).join(', '));
    await shot(page, tag + '-' + (i + 1));
    if (/weigh/i.test(sh.title)) {
      const before = await store(page);
      if (choose === 'skip') {
        await page.locator('.dc-sheet .dc-skip').click(); await page.waitForTimeout(900);
        const after = await store(page);
        say(after.bwCount === before.bwCount, '"Didn\'t weigh in today" writes no bodyweight', 'rows ' + before.bwCount + ' then ' + after.bwCount + '; day ' + after.day);
      } else {
        await page.locator('.dc-sheet .dc-save').click(); await page.waitForTimeout(500);
        const stay = await sheet(page);
        note('   Save with nothing typed: ' + (stay && /weigh/i.test(stay.title) ? 'stays on the question' : 'MOVED ON') + '; message: ' + (await page.evaluate(() => { const q = document.querySelector('.dc-sheet'); const e = q && [...q.querySelectorAll('[role=alert], .dc-err, .field-error, .dc-sub')].map((x) => x.textContent.trim()).join(' / '); return e || '(none)'; })));
        await shot(page, tag + '-empty-save');
        await page.locator('.dc-sheet .dc-input').fill('82.4'); await page.locator('.dc-sheet .dc-save').click(); await page.waitForTimeout(900);
        const after = await store(page);
        say(after.bwToday.includes(82.4) || after.bwCount > before.bwCount, 'the weight typed is in the app\'s data', 'today before ' + JSON.stringify(before.bwToday) + ', after ' + JSON.stringify(after.bwToday));
      }
    } else if (/feel/i.test(sh.title)) {
      if (choose === 'close') { await page.keyboard.press('Escape'); await page.waitForTimeout(700); if (await sheet(page)) { await page.locator('.dc-sheet button', { hasText: /^Not now$/ }).click(); await page.waitForTimeout(700); } say(!(await sheet(page)), 'it can be closed without answering'); break; }
      const opt = page.locator('.dc-sheet .dc-opt').nth(1); const label = (await opt.textContent()).trim();
      await opt.click(); await page.waitForTimeout(900);
      note('   picked "' + label + '"; readiness now: ' + JSON.stringify((await store(page)).readiness));
    } else {
      const later = page.locator('.dc-sheet button', { hasText: /^Later$/ });
      if (await later.count()) { await later.click(); await page.waitForTimeout(800); } else { await page.keyboard.press('Escape'); await page.waitForTimeout(700); }
    }
  }
  return met;
}
const noWeighInToday = (page) => page.evaluate(() => { const t = new Date(); const d = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); Store.update((s) => { s.bodyweight = (s.bodyweight || []).filter((b) => b.date !== d); }); try { localStorage.removeItem('powa-daily-quiet'); } catch (e) {} return PowaDaily.maybeOpen ? (PowaDaily.maybeOpen(), true) : false; });

/* ============ A. the demo as it ships: the lifter has already weighed in today ============ */
console.log('\n== A. coached lifter, the app, first open of the day (the demo: already weighed in)');
let s = await start('athlete.html?demo=1'); let page = s.page;
await page.waitForTimeout(3600);
say(!!(await sheet(page)), 'the morning check opens by itself');
let met = await walk(page, 'a', 'answer');
note('it asked: ' + met.join(' → '));
say(!(await sheet(page)), 'the check is finished and gone');
await shot(page, 'a-train-after');
await page.reload(); await page.waitForTimeout(3600);
say(!(await sheet(page)), 'opening the app again the same day does not ask again');
say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
await s.close();

/* ============ A2. no weigh-in yet today: the full check ============ */
console.log('\n== A2. no weigh-in yet today: weight, then feel');
s = await start('athlete.html?demo=1', { daily: false }); page = s.page; await page.waitForTimeout(3000);
await noWeighInToday(page); await page.waitForTimeout(1500);
say(!!(await sheet(page)), 'with no weigh-in today the check opens');
met = await walk(page, 'a2', 'answer');
note('it asked: ' + met.join(' → '));
say(/weigh/i.test(met[0] || ''), 'the first question is the weigh-in', met[0] || 'nothing');
await shot(page, 'a2-train-after');
say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
await s.close();

/* ============ B. "Didn't weigh in today", then closing it ============ */
console.log('\n== B. the lifter did not weigh in, then closes it');
s = await start('athlete.html?demo=1', { daily: false }); page = s.page; await page.waitForTimeout(3000);
await noWeighInToday(page); await page.waitForTimeout(1500);
met = await walk(page, 'b', 'skip');
if (await sheet(page)) { await page.keyboard.press('Escape'); await page.waitForTimeout(700); }
await shot(page, 'b-train-after');
note('Train then reads: ' + (await page.evaluate(() => { const p = document.querySelector('#pane-today'); return p ? p.innerText.replace(/\s+/g, ' ').slice(0, 300) : ''; })));
note('day state: ' + (await store(page)).day);
say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
await s.close();

/* ============ C. where it must not appear ============ */
console.log('\n== C. where it must stay away');
for (const [name, url, o] of [['a first-time visitor to the demo (its tour not seen)', 'athlete.html?demo=1', { tour: true }], ['a lifter training alone', 'athlete.html?demo=1&solo=1', {}], ['the coach\'s app', 'coach.html?demo=1', {}]]) {
  const t = await start(url, o); await t.page.waitForTimeout(4200);
  const st = await t.page.evaluate(() => ({ sheet: !!document.querySelector('.dc-sheet'), tour: !!document.querySelector('.dtour, #tourOverlay'), other: [...document.querySelectorAll('.ui-sheet-veil, .modal-backdrop.open')].length }));
  note(name + ': morning check ' + (st.sheet ? 'OPEN' : 'not open') + ', tour ' + (st.tour ? 'up' : 'not up') + ', other layers ' + st.other);
  if (/first-time/.test(name)) { say(!(st.sheet && st.tour), 'a first-time visitor never gets the tour and the morning check at once'); await shot(t.page, 'c1-first-visit'); }
  if (/coach/.test(name)) say(!st.sheet, 'the coach is never asked to weigh in');
  if (/alone/.test(name)) { await shot(t.page, 'c2-solo'); const sx = await sheet(t.page); note('solo: ' + (sx ? sx.count + ' · ' + sx.title : 'no sheet')); }
  say(t.errors.length === 0, name + ': no script errors', t.errors[0] || '');
  await t.close();
}
// a laptop never sees it
const L = await open(ROOT, 'athlete.html?demo=1', { width: 1440, height: 775, fonts: true, daily: true }); await L.page.waitForTimeout(3600);
say(!(await sheet(L.page)), 'a laptop never sees the morning check');
await L.close();
// a phone browser at 800 px (not the app layout)
const W = await open(ROOT, 'athlete.html?demo=1', { width: 800, height: 900, fonts: true, daily: true }); await W.page.waitForTimeout(3600);
const wsh = await sheet(W.page);
note('an 800 px browser window: ' + (wsh ? 'the check opens · sheet ' + wsh.top + ' to ' + wsh.bottom + ' of ' + wsh.winH : 'no check'));
if (wsh) await shot(W.page, 'c3-web-800');
await W.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
