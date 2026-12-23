// The program shelf in a real browser (program-shelf.js, athlete.html "THE SHELF"), on the solo demo (?demo=1&solo=1):
//   1. first run: Train offers "Pick a program" → four programs → Strength base, 4 days, maxes typed → the preview
//      (one crimson action) → Start → Train shows day 1 with the loads the RPE chart gives for those maxes;
//   2. the block finished: "Pick my next block" → Build muscle, loads from the recent maxes (none asked) → the
//      preview → Replace → the old block is in the history → Undo puts it all back.
// Screenshots (SHOTS=dir) at 393x852 dark and light (the app layout) and 1440x900.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   node <staging>/serve.mjs --root . --port 4670 &   (or python3 -m http.server 4670 --bind 127.0.0.1)
//   BASE=http://127.0.0.1:4670 CHROME_PATH=… node test/solo-shelf.browser.mjs
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('solo-shelf');
const BASE = (process.env.BASE || 'http://127.0.0.1:4670').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(w, h, theme) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: theme, deviceScaleFactor: 2 });
  // cdnjs and Google Fonts refused too: the page's load event waited on the real network, and the suite timed out when it was slow.
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript((t) => { try { localStorage.setItem('powa-theme', t); localStorage.setItem('powa-demo-tour-seen-solo', '1'); localStorage.setItem('powa-demo-tour-seen-lifter', '1'); localStorage.setItem('powa-unit', 'kg'); } catch (e) { /* none */ } }, theme);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/athlete.html?demo=1&solo=1', { waitUntil: 'load' });
  await p.waitForSelector('#tab-today', { state: 'attached' });
  await p.waitForTimeout(1200);
  // A brand-new solo lifter: no program, no sets, no past blocks.
  await p.evaluate(() => {
    Store.update(s => {
      s.programs = (s.programs || []).filter(x => x.athleteId !== user.id);
      s.workoutLogs = (s.workoutLogs || []).filter(x => x.athleteId !== user.id);
      s.programBlocks = (s.programBlocks || []).filter(x => x.athleteId !== user.id);
    });
    try { localStorage.removeItem('powa-typed-maxes:' + user.id); } catch (e) { /* none */ }
    document.getElementById('tab-today').click();
    renderToday();
  });
  await p.waitForTimeout(900);
  // The morning check (daily-check.js) may open its sheet over Train: answered "Not now", as a lifter would.
  for (let i = 0; i < 3; i++) {
    const nn = p.locator('.ui-sheet-veil button', { hasText: 'Not now' });
    if (await nn.count()) { await nn.first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(500); } else break;
  }
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
const clickText = async (p, sel, text) => { const loc = p.locator(sel, { hasText: text }).first(); await loc.scrollIntoViewIfNeeded(); await loc.click(); await p.waitForTimeout(450); };

// ---------- 1. first run, phone, dark ----------
for (const theme of ['dark', 'light']) {
  const p = await page(393, 852, theme);
  ok(theme + ': app layout', await p.evaluate(() => document.documentElement.classList.contains('native')));
  ok(theme + ': the choice offers Pick a program, the one crimson start (WIDE-L22)', await p.locator('.ss-choice .btn-primary', { hasText: 'Pick a program' }).count() === 1 && await p.locator('#todayArea .btn-primary:visible').count() === 1);
  await shot(p, 'phone-' + theme + '-1-choice');
  await clickText(p, '.ss-choice .ss-pick', 'Pick a program');
  const rows = await p.locator('.setup-card .ui-row .ui-row-title').allTextContents();
  ok(theme + ': the shelf lists four programs', rows.join('|') === 'First 8 weeks|Strength base|Build muscle|Peak for a meet or test', rows.join('|'));
  await shot(p, 'phone-' + theme + '-2-shelf');
  await clickText(p, '.setup-card .ui-row', 'Strength base');
  ok(theme + ': days a week offered (3 or 4)', await p.locator('.setup-card [role=radiogroup][aria-label="Training days per week"] button').count() === 2);
  ok(theme + ': all three maxes asked (none known)', await p.locator('#setup-squat, #setup-bench, #setup-deadlift').count() === 3);
  // nothing typed: asked, not guessed
  await clickText(p, '.setup-card .setup-go', 'See the program');
  ok(theme + ': a missing max is asked for', await p.locator('.pv-sheet').count() === 0 && /Add your squat/.test(await p.locator('.toast').first().textContent().catch(() => '')));
  // WIDE-B22: what was typed survives going back to the list; a comma is a decimal point; under the bar is refused.
  await p.fill('#setup-squat', '142,5');
  await clickText(p, '.setup-card .ss-back', 'Programs');
  await clickText(p, '.setup-card .ui-row', 'Strength base');
  ok(theme + ': a typed max is still there after going back and picking again', await p.inputValue('#setup-squat') === '142,5', await p.inputValue('#setup-squat'));
  await p.fill('#setup-bench', '90'); await p.fill('#setup-deadlift', '15');
  await clickText(p, '.setup-card .setup-go', 'See the program');
  ok(theme + ': a deadlift under the empty bar is refused', await p.locator('.pv-sheet').count() === 0 && /deadlift is under the empty bar/.test(await p.locator('.toast').last().textContent().catch(() => '')));
  await p.fill('#setup-deadlift', '180');
  await clickText(p, '.setup-card .setup-go', 'See the program');
  await p.waitForSelector('.pv-sheet', { timeout: 4000 }); await p.waitForTimeout(400);
  const sub0 = await p.locator('.pv-sheet .ui-sheet-sub').textContent();
  ok(theme + ': 142,5 is read as 142.5 (a 1-rep max)', /Squat 142\.5|Squat 143/.test(sub0), sub0);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await p.fill('#setup-squat', '140'); await p.fill('#setup-bench', '90'); await p.fill('#setup-deadlift', '180');
  await shot(p, 'phone-' + theme + '-3-details');
  await clickText(p, '.setup-card .setup-go', 'See the program');
  await p.waitForSelector('.pv-sheet', { timeout: 4000 });
  await p.waitForTimeout(500);
  const crimson = await p.locator('.pv-sheet .btn-primary').count();
  ok(theme + ': the preview has one crimson action', crimson === 1, crimson);
  // WIDE-B15: Start is in reach without scrolling, and stays there at the end of the sheet.
  const reach = await p.evaluate(() => { const g = document.querySelector('.pv-sheet .pv-go').getBoundingClientRect(); const sh = document.querySelector('.pv-sheet'); const tall = sh.scrollHeight > sh.clientHeight + 40; const top = g.bottom <= innerHeight && g.top >= 0; sh.scrollTop = sh.scrollHeight; const g2 = document.querySelector('.pv-sheet .pv-go').getBoundingClientRect(); return { tall, top, end: g2.bottom <= innerHeight, at: Math.round(g.bottom), vh: innerHeight }; });
  ok(theme + ': Start is on screen before any scroll (the sheet scrolls under it)', reach.tall && reach.top && reach.end, JSON.stringify(reach));
  await p.evaluate(() => { document.querySelector('.pv-sheet').scrollTop = 0; });
  const sub = await p.locator('.pv-sheet .ui-sheet-sub').textContent();
  ok(theme + ': the preview says where the loads come from', /4 days a week · 9 weeks/.test(sub) && /Squat 140 · Bench 90 · Deadlift 180/.test(sub), sub);
  await shot(p, 'phone-' + theme + '-4-preview');
  await clickText(p, '.pv-sheet .pv-go', 'Start this program');
  await p.waitForTimeout(900);
  ok(theme + ': Train offers day 1 next', /Next in your program\s*Squat/.test(await p.locator('#todayArea').innerText().catch(() => '')));
  await shot(p, 'phone-' + theme + '-5a-next');
  // (the dark run goes on to finish the block, so only the light run opens the session)
  if (theme === 'light') { await clickText(p, '#todayArea button', 'Start session'); await p.waitForTimeout(900); }
  const st = await p.evaluate(() => {
    const prog = Store.get().programs.find(x => x.athleteId === user.id);
    const d1 = prog.weeks[0].days[0];
    return { shelf: prog.shelf, name: prog.name, maxes: prog.maxes, day: d1.name, first: d1.exercises[0].sets.map(s => s.weight + 'x' + s.reps + '@' + s.rpe).join(' '),
      probs: PowaShelf.checkProgram(prog, { experience: 'beginner', e1rms: prog.maxes }).length, text: document.getElementById('todayArea') ? document.getElementById('todayArea').innerText : document.body.innerText };
  });
  ok(theme + ': Strength base installed with the typed maxes', st.shelf === 'base' && st.maxes && st.maxes.squat === 140 && st.maxes.deadlift === 180, JSON.stringify(st.maxes));
  ok(theme + ': day 1 squat: 107.5 x 5 @ 7, then 3 x 102.5 x 5 @ 6', st.first === '107.5x5@7 102.5x5@6 102.5x5@6 102.5x5@6', st.first);
  ok(theme + ': the installed program passes the checker', st.probs === 0, st.probs);
  if (theme === 'light') {
    ok(theme + ': Train shows day 1 and its load', /Squat/.test(st.text) && /107\.5[\s\u00a0]*kg[\s\u00a0]*×[\s\u00a0]*5/.test(st.text), st.text.slice(0, 160).replace(/\s+/g, ' '));
    await shot(p, 'phone-' + theme + '-5b-session');
  }
  ok(theme + ': no page errors', p.errs.length === 0, p.errs.join(' | '));

  if (theme === 'dark') {
    // ---------- 2. the block finished: the next block from the shelf, recent maxes, history, Undo ----------
    await p.evaluate(() => {
      const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return isoLocal(x); };
      Store.update(s => {
        const prog = s.programs.find(x => x.athleteId === user.id);
        prog.weeks.forEach(w => w.days.forEach(day => day.exercises.forEach(e => e.sets.forEach(x => { x.completed = true; x.actualRpe = x.rpe; }))));
        s.workoutLogs = (s.workoutLogs || []).concat([
          { id: 'sh1', athleteId: user.id, lift: 'squat', variant: 'Competition', weight: 130, reps: 3, rpe: 8, date: d(3) },
          { id: 'sh2', athleteId: user.id, lift: 'bench', variant: 'Competition', weight: 85, reps: 3, rpe: 8, date: d(4) },
          { id: 'sh3', athleteId: user.id, lift: 'deadlift', variant: 'Competition', weight: 170, reps: 3, rpe: 8, date: d(5) }
        ]);
      });
      renderToday();
    });
    await p.waitForTimeout(500);
    const nb = p.locator('button', { hasText: 'Pick my next block' });
    ok('block complete offers Pick my next block', await nb.count() === 1);
    await nb.first().click();
    await p.waitForSelector('.shelf-sheet', { timeout: 4000 });
    await p.waitForTimeout(500);
    await shot(p, 'phone-dark-6-next-block-shelf');
    await clickText(p, '.shelf-sheet .ui-row', 'Build muscle');
    ok('recent maxes known: none asked', await p.locator('.shelf-sheet input[type=number]').count() === 0);
    const known = await p.locator('.shelf-sheet .shelf-known').textContent().catch(() => '');
    ok('says the loads come from the recent maxes', /Loads from your recent maxes: Squat 150 · Bench 98 · Deadlift 196/.test(known), known);
    await shot(p, 'phone-dark-7-next-block-details');
    await clickText(p, '.shelf-sheet .setup-go', 'See the program');
    await p.waitForSelector('.pv-sheet', { timeout: 4000 });
    await p.waitForTimeout(500);
    ok('the preview replaces, with one crimson action', await p.locator('.pv-sheet .btn-primary', { hasText: 'Replace my program' }).count() === 1 && await p.locator('.pv-sheet .btn-primary').count() === 1);
    await shot(p, 'phone-dark-8-next-block-preview');
    // REV-L01: the past block's save is stubbed (the real archiveProgramIfTrained, with the demo's short cut off for
    // the call and DB.addProgramBlock answering after `ms`): a failed save changes nothing and says so, with Try again.
    await p.evaluate(() => {
      window.__realArchive = window.__realArchive || archiveProgramIfTrained;
      window.__stubKeep = (mode, ms) => {
        window.archiveProgramIfTrained = async (prog, o) => {
          const dm = window._demoMode, add = DB.addProgramBlock;
          window._demoMode = false;
          DB.addProgramBlock = async (b) => { await new Promise(r => setTimeout(r, ms || 0)); return mode === 'fail' ? { ok: false, error: { message: 'Failed to fetch' } } : { ok: true, block: Object.assign({}, b) }; };
          try { return await window.__realArchive(prog, o); } finally { window._demoMode = dm; DB.addProgramBlock = add; }
        };
      };
      window.__mine = () => { const pr = Store.get().programs.find(x => x.athleteId === user.id); return { id: pr && pr.id, shelf: pr && pr.shelf, done: pr ? pr.weeks.reduce((n, w) => n + w.days.reduce((m, d) => m + d.exercises.reduce((k, e) => k + e.sets.filter(s => s.completed).length, 0), 0), 0) : 0, blocks: (Store.get().programBlocks || []).filter(x => x.athleteId === user.id).length }; };
      window.__stubKeep('fail', 50);
    });
    const before = await p.evaluate(() => window.__mine());
    await clickText(p, '.pv-sheet .pv-go', 'Replace my program');
    await p.waitForTimeout(700);
    const failed = await p.evaluate(() => ({ m: window.__mine(), toast: (document.querySelector('.toast') || {}).textContent || '' }));
    ok('REV-L01: block save fails: the old program stays, every logged set in it', failed.m.shelf === 'base' && failed.m.id === before.id && failed.m.done === before.done && failed.m.done > 0, JSON.stringify(failed.m));
    ok('REV-L01: block save fails: no past block left behind', failed.m.blocks === 0, failed.m.blocks);
    ok('REV-L01: block save fails: says nothing was changed, with Try again', /Couldn't save your current program to your history, so nothing was changed\./.test(failed.toast) && /Try again/.test(failed.toast), failed.toast);
    await shot(p, 'phone-dark-8b-block-save-failed');
    // Try again while the save is slow: the lifter is told it is on its way, a second start is refused, then it lands.
    await p.evaluate(() => window.__stubKeep('ok', 1500));
    await p.locator('.toast .ta-btn', { hasText: 'Try again' }).first().click();
    await p.waitForTimeout(900);
    const mid = await p.evaluate(async () => ({ m: window.__mine(), toast: (document.querySelector('.toast') || {}).textContent || '', second: await _replaceSoloProgram({ name: 'x', weeks: [] }, 'x') }));
    ok('REV-L01: slow save: still the old program while it saves, and it says so', mid.m.shelf === 'base' && /Saving your current program to your history/.test(mid.toast), mid.toast);
    ok('REV-L01: slow save: a second start meanwhile is refused', mid.second === false, String(mid.second));
    await p.waitForTimeout(1600);
    await p.evaluate(() => { window.archiveProgramIfTrained = window.__realArchive; });
    const after = await p.evaluate(() => ({ shelf: Store.get().programs.find(x => x.athleteId === user.id).shelf, blocks: (Store.get().programBlocks || []).filter(x => x.athleteId === user.id).map(x => x.name),
      sq: Store.get().programs.find(x => x.athleteId === user.id).weeks[0].days[0].exercises[0].sets[0] }));
    ok('Build muscle installed', after.shelf === 'volume', after.shelf);
    ok('the old block is in the history', after.blocks.indexOf('Strength base') !== -1, after.blocks.join(','));
    ok('loads from the recent max (squat 150: 4 x 8 @ 6.5 = 97.5)', after.sq.weight === 97.5 && after.sq.reps === 8, JSON.stringify(after.sq));
    await shot(p, 'phone-dark-9-replaced');
    const undo = p.locator('.toast .ta-btn', { hasText: 'Undo' });
    ok('the toast offers Undo', await undo.count() === 1);
    await undo.first().click();
    await p.waitForTimeout(700);
    const back = await p.evaluate(() => ({ shelf: Store.get().programs.find(x => x.athleteId === user.id).shelf, blocks: (Store.get().programBlocks || []).filter(x => x.athleteId === user.id).length }));
    ok('Undo puts the old program back and drops the past block it made', back.shelf === 'base' && back.blocks === 0, JSON.stringify(back));
    // REV-L01: Delete program, the same rule: no saved past block, no delete.
    await p.evaluate(() => window.__stubKeep('fail', 50));
    const b4 = await p.evaluate(() => window.__mine());
    await p.evaluate(() => confirmDeleteSoloProgram());
    await p.waitForTimeout(600);
    await clickText(p, '.pv-sheet .pv-go', 'Delete program');
    await p.waitForTimeout(700);
    const df = await p.evaluate(() => ({ m: window.__mine(), toast: (document.querySelector('.toast') || {}).textContent || '' }));
    ok('REV-L01: delete with the block save failing: the program stays', df.m.id === b4.id && df.m.done === b4.done && df.m.blocks === 0, JSON.stringify(df.m));
    ok('REV-L01: delete failing says nothing was changed, with Try again', /nothing was changed/.test(df.toast) && /Try again/.test(df.toast), df.toast);
    await p.evaluate(() => window.__stubKeep('ok', 30));
    await p.locator('.toast .ta-btn', { hasText: 'Try again' }).first().click();
    await p.waitForTimeout(900);
    const dd = await p.evaluate(() => window.__mine());
    ok('REV-L01: Try again once the save works: deleted, the block kept', !dd.id && dd.blocks === 1, JSON.stringify(dd));
    await p.locator('.toast .ta-btn', { hasText: 'Undo' }).first().click();
    await p.waitForTimeout(700);
    const du = await p.evaluate(() => window.__mine());
    ok('REV-L01: Undo after the delete puts the program back and drops the block', du.id === b4.id && du.done === b4.done && du.blocks === 0, JSON.stringify(du));
    await p.evaluate(() => { window.archiveProgramIfTrained = window.__realArchive; });
    ok('no page errors (next block)', p.errs.length === 0, p.errs.join(' | '));
  }
  await p.context().close();
}

// ---------- 3. the lifter website at 1440 ----------
{
  const p = await page(1440, 900, 'dark');
  await clickText(p, '.ss-choice .ss-pick', 'Pick a program');
  ok('laptop: the shelf shows', await p.locator('.setup-card .ui-row').count() === 4);
  await shot(p, 'laptop-1-shelf');
  await clickText(p, '.setup-card .ui-row', 'Peak for a meet or test');
  await p.fill('#setup-squat', '140'); await p.fill('#setup-bench', '90');
  await clickText(p, '.setup-card .shelf-dunno', 'I don\'t know them');
  await shot(p, 'laptop-2-details');
  await clickText(p, '.setup-card .setup-go', 'See the program');
  await p.waitForSelector('.pv-sheet', { timeout: 4000 });
  await p.waitForTimeout(500);
  const sub = await p.locator('.pv-sheet .ui-sheet-sub').textContent();
  ok('laptop: "I don\'t know" leaves the deadlift blank and says so', /No max for deadlift, so those loads are blank/.test(sub), sub);
  await shot(p, 'laptop-3-preview');
  ok('laptop: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.context().close();
}
// ---------- 4. the laptop editor (programs.html?solo=1 in the Program tab): the same shelf, the same checker ----------
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(() => { try { localStorage.setItem('powa-demo-tour-seen-solo', '1'); localStorage.setItem('powa-demo-tour-seen-lifter', '1'); localStorage.setItem('powa-unit', 'kg'); } catch (e) { /* none */ } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/athlete.html?demo=1&solo=1', { waitUntil: 'load' });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 84); Store.update(s => { s.meets = (s.meets || []).concat([{ id: 'm-shelf', athleteId: user.id, name: 'Spring Open', date: d.toISOString().slice(0, 10), status: 'planned' }]); }); });
  await p.evaluate(() => document.getElementById('tab-program').click());
  await p.waitForFunction(() => window.LifterProgram && LifterProgram._state && LifterProgram._state.frame, null, { timeout: 15000 });
  await p.waitForTimeout(3500);
  const f0 = p.frames().find((x) => /programs\.html/.test(x.url()));
  const info = await f0.evaluate(() => ({ starters: (window.DEMO.starters || []).map((x) => x.name), meet: window.DEMO.lifters[0].meet }));
  ok('laptop editor: the starters are the shelf', info.starters.join('|') === 'First 8 weeks|Strength base|Build muscle|Peak for a meet or test', info.starters.join('|'));
  ok('laptop editor: the planned meet comes in', !!(info.meet && info.meet.name === 'Spring Open'));
  for (const name of ['Strength base', 'Peak for a meet or test']) {
    const f = p.frames().find((x) => /programs\.html/.test(x.url()));   // the editor reloads after a start
    await f.evaluate(() => { const h = DESK.url.get(); h.start = 'next'; DESK.url.set(h); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await p.waitForTimeout(1200);
    await f.locator('text=' + name).first().click(); await p.waitForTimeout(700);
    if (name === 'Strength base') await shot(p, 'laptop-5-editor-start');
    await f.locator('button', { hasText: /^Start this block$/ }).first().click(); await p.waitForTimeout(700);
    const go = f.locator('[data-solo-go]'); if (await go.count()) await go.first().click();
    await p.waitForTimeout(2500);
    const r = await p.evaluate(() => { const pr = Store.get().programs.find((x) => x.athleteId === user.id); const m = pr.maxes || {};
      return { name: pr.name, sq: pr.weeks.map((w) => w.days[0].exercises[0].sets[0].weight), probs: PowaShelf.checkProgram(pr, { e1rms: { squat: 202.5, bench: 132.5, deadlift: 247.5 } }).map((x) => x.msg) }; });
    ok('laptop editor: ' + name + ' started', r.name === name, r.name);
    ok('laptop editor: ' + name + ' passes the checker against the editor\'s maxes', r.probs.length === 0, r.probs.slice(0, 3).join(' | '));
    if (name === 'Strength base') ok('laptop editor: the top squat climbs week to week (it sat still for three weeks)', r.sq[1] > r.sq[0] && r.sq[2] > r.sq[1], r.sq.join(','));
  }
  await shot(p, 'laptop-6-editor-started');
  ok('laptop editor: no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}
await b.close();
console.log('\nsolo-shelf: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
