// Each free tool with known inputs -> known outputs; decimal comma, lbs, an impossible plate target; 1440 and 393 wide
// without sideways scroll; html.native hides the invitation. Needs playwright-core (see need.mjs). BASE=http://127.0.0.1:PORT
import { tryImport, notRun } from './need.mjs';
import assert from 'node:assert/strict';
const pw = await tryImport('playwright-core', 'PLAYWRIGHT_CORE');
if (!pw) { notRun('free-tools.browser', 'playwright-core', 'see need.mjs'); process.exit(3); }
const BASE = process.env.BASE || 'http://127.0.0.1:' + (process.env.PORT || 4320);
const chromium = pw.chromium || pw.default.chromium;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + e.message); } };
async function open(file, w = 1440, native = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, serviceWorkers: 'block' });
  await ctx.route(/plausible\.io|supabase\.co/, (r) => r.abort());
  const p = await ctx.newPage();
  if (native) await p.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true }; });
  await p.goto(BASE + '/' + file); await p.waitForTimeout(150);
  return p;
}
const type = async (p, id, v) => { await p.fill('#' + id, v); };
const out = (p) => p.locator('[data-out]').innerText();

await t('DOTS: 83 kg male, 600 total = 405.1; next round 410 needs 607.5', async () => {
  const p = await open('tools-dots.html'); await type(p, 'bw', '83'); await type(p, 'tot', '600');
  const o = await out(p); assert.match(o, /405\.1/); assert.match(o, /Next round number: 410/); assert.match(o, /607\.5 kg/);
});
await t('DOTS: decimal comma and three lifts', async () => {
  const p = await open('tools-dots.html'); await type(p, 'bw', '83,0'); await p.check('input[value=lifts]');
  await type(p, 'sq', '215'); await type(p, 'bp', '140'); await type(p, 'dl', '245');
  assert.match(await out(p), /405\.1/);
});
await t('DOTS: lbs remembered in localStorage', async () => {
  const p = await open('tools-dots.html'); await p.check('input[name=unit][value=lbs]'); await p.reload(); await p.waitForTimeout(150);
  assert.equal(await p.locator('input[name=unit][value=lbs]').isChecked(), true);
  await type(p, 'bw', '183'); await type(p, 'tot', '1322.8'); assert.match(await out(p), /lbs/);
});
await t('RPE: 180 x 5 @ 8 = 224.9, table has 1 @ 10 = 225', async () => {
  const p = await open('tools-rpe.html'); await type(p, 'w', '180'); await type(p, 'reps', '5');
  const o = await out(p); assert.match(o, /224\.9/);
  assert.equal((await p.locator('.tl-table tbody tr').first().locator('td').first().innerText()).trim(), '225');
});
await t('RPE: lbs rounds to 5', async () => {
  const p = await open('tools-rpe.html'); await p.check('input[name=unit][value=lbs]'); await type(p, 'w', '400'); await type(p, 'reps', '3');
  const cells = await p.locator('.tl-table tbody td').allInnerTexts(); assert.ok(cells.every((c) => Number(c) % 5 === 0), cells.join(','));
});
await t('Plates: 182,5 kg = 3x25, 5, 1.25 each side; 100 lbs; impossible target', async () => {
  const p = await open('tools-plates.html'); await type(p, 'target', '182,5');
  let o = await out(p); assert.match(o, /3\s*×\s*25 kg/); assert.match(o, /1\.25 kg/);
  await p.check('input[name=unit][value=lbs]'); await type(p, 'target', '225'); o = await out(p); assert.match(o, /2\s*×\s*45 lbs/);
  await p.check('input[name=unit][value=kg]'); await p.click('.tl-plate[data-p="1.25"]'); await p.click('.tl-plate[data-p="2.5"]'); await type(p, 'target', '61');
  o = await out(p); assert.match(o, /cannot make exactly 61/); assert.match(o, /closest you can load/);
});
await t('Attempts: Standard 215 squat = 195, 207.5, 215', async () => {
  const p = await open('tools-attempts.html'); await type(p, 'sq', '215');
  const cells = (await p.locator('.tl-att tbody td').allInnerTexts()).map((c) => c.split('\n')[0]); assert.deepEqual(cells, ['195', '207.5', '215']);
});
await t('wide and narrow: no sideways scroll, inputs 44 px, invitation below the tool', async () => {
  for (const f of ['tools.html', 'tools-dots.html', 'tools-rpe.html', 'tools-plates.html', 'tools-attempts.html']) for (const w of [1440, 393]) {
    const p = await open(f, w);
    if (f !== 'tools.html') { await type(p, f.includes('plates') ? 'target' : f.includes('attempts') ? 'sq' : f.includes('rpe') ? 'w' : 'tot', '200'); if (f.includes('rpe')) await type(p, 'reps', '3'); if (f.includes('dots')) await type(p, 'bw', '90'); }
    const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, small: [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]), select, .tl-plate, .tl-seg input, .btn-primary')].filter((e) => e.getBoundingClientRect().height < 44 && e.offsetParent).length,
      cta: (() => { const c = document.querySelector('.tl-cta .btn-primary'), tl = document.querySelector('.tl'); return !tl || c.getBoundingClientRect().top > tl.getBoundingClientRect().bottom; })(), crimson: document.querySelectorAll('.btn-primary').length }));
    // A segmented choice is drawn 40 px tall inside its track (e3c856d, 19 Dec); what a finger hits is the radio over it,
    // so that is what is measured, and a tap 1 px inside the track's top or bottom edge must land on that radio.
    const edge = await p.evaluate(() => [...document.querySelectorAll('.tl-seg input')].filter((e) => e.offsetParent).filter((e) => {
      e.scrollIntoView({ block: 'center' }); const l = e.closest('label').getBoundingClientRect(), t = e.closest('.tl-seg').getBoundingClientRect(), x = l.left + l.width / 2;
      return document.elementFromPoint(x, t.top + 1) !== e || document.elementFromPoint(x, t.bottom - 1) !== e; }).length);
    assert.equal(edge, 0, f + ' ' + w + ' a tap at the edge of a choice misses it');
    assert.ok(m.sw <= m.iw, f + ' ' + w + ' overflow ' + m.sw + '>' + m.iw); assert.equal(m.small, 0, f + ' small targets'); assert.ok(m.cta, f + ' cta after tool'); assert.equal(m.crimson, 1);
  }
});
await t('inside the iPhone app the invitation is hidden', async () => {
  const p = await open('tools-dots.html', 393, true);
  assert.equal(await p.locator('.tl-cta .btn-primary').isVisible(), false);
});
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
