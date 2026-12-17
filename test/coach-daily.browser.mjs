// The coach's day in a real browser (coach.html?demo=1, the laptop desk at 1440x900 unless a section says otherwise):
//   1. a template applied to a lifter is reviewed before anything is saved: kilos scaled from the maxes it was written
//      for, or cleared/kept as the coach chooses when it has none; loads over the lifter's max flagged; Send, then Undo
//      (WIDE-C01).
//   2. the five spreadsheet layouts a coach pastes are read as written, a guess says so, and a sheet pasted into the
//      grid opens Bring a block in with it read (WIDE-C02).
//   3. Overview's jobs (Needs you, one list since 14 Dec) are on the first screen at 1440x900 and 1280x720 (WIDE-C03).
//   4. a new coach's first run: no promise to type a lifter in; step 3 opens a place to write the block now (WIDE-C05).
//   5. the coach puts a planned day on a date of its week; Today's Still to come reads it (WIDE-C04).
//   6. a one-click fix on Today says what it changed in the toast, with Undo (WIDE-C06).
//   7. the small doors: the template picker opens on the lifter (C09), the goal box starts from the maxes (C10), a new
//      block has the intake's days (C11), the exercise box suggests and reads shorthand (C12), Meets' buttons show and the
//      season line acts (C13).
//   8. ⌘A then Progress, "each row its own way", steps the whole block (WIDE-C14).
//   9. the frame: one title line, Meets on the common right edge, Today's headings and chips on the edge (C18-C20).
//   Later sections are added below with the audit ids they prove.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 4750 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4750 CHROME_PATH=… node test/coach-daily.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('coach-daily');
const BASE = (process.env.BASE || 'http://127.0.0.1:4750').replace(/\/$/, '');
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
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
const visBtn = async (p, sel, text) => { const l = p.locator(sel, { hasText: text }); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); return null; };
const click = async (p, sel, text, wait = 600) => { const e = await visBtn(p, sel, text); if (!e) throw new Error('not found: ' + sel + ' ' + (text || '')); await e.scrollIntoViewIfNeeded(); await e.click(); await p.waitForTimeout(wait); };
const hannah = (p) => p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); const pr = Store.get().programs.find(x => x.athleteId === a.id); return pr ? { name: pr.name, squat: pr.weeks[0].days[0].exercises[0].sets.map(s => s.weight) } : null; });

// ---------- 1. WIDE-C01: a template's loads fit the lifter, reviewed before anything is saved ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  await click(p, 'button', 'From a template');
  await click(p, '.dk-menu [role="menuitem"]', '3-Week Strength Block', 900);   // 17 Dec: from her empty block, straight to her review
  const rev = await p.evaluate(() => { const m = document.querySelector('.tf-modal'); return m ? m.innerText : ''; });
  ok('C01 the review opens before anything is saved', /for Hannah/.test(rev) && /Send to Hannah/.test(rev), rev.slice(0, 80));
  ok('C01 nothing saved for Hannah while the coach reads it', (await hannah(p)) === null);
  ok('C01 no reference maxes: the coach is asked, clear is the default', /saved without the maxes/.test(rev) && /Clear the loads/.test(rev) && /by RPE/.test(rev));
  await click(p, '.tf-seg button', 'Keep the kilos', 400);
  const keep = await p.evaluate(() => document.querySelector('.tf-modal').innerText);
  ok('C01 keep: each load over her max is flagged before saving', /Over Hannah's max: Squat up to 165/.test(keep) && /max about 91/.test(keep), (keep.match(/Over Hannah/g) || []).length + ' lines');
  await click(p, '.tf-seg button', 'Clear the loads', 400);
  await shot(p, 'c01-review-clear-1440');
  await click(p, '.dk-modal-actions button', 'Send to Hannah', 700);
  const h1 = await hannah(p);
  ok('C01 sent with the loads cleared (reps and RPE kept)', h1 && h1.squat.every(w => !(w > 91)), JSON.stringify(h1));
  const t = await p.evaluate(() => { const t = document.querySelector('.toast'); return t ? t.innerText : ''; });
  ok('C01 the toast says it was sent and offers Undo', /sent/.test(t) && /Undo/.test(t), t.replace(/\n/g, ' '));
  await p.click('.toast .ta-btn'); await p.waitForTimeout(500);
  ok('C01 Undo puts Hannah back with no block', (await hannah(p)) === null);

  // A template saved from Arjun's block carries his maxes: Hannah's loads are worked out from hers.
  await p.evaluate(async () => {
    const arjun = Store.get().programs.find(x => x.athleteId === 'demo-a1');
    window.__tpl = await saveProgramAsTemplate(arjun, 'Arjun block');
  });
  const ref = await p.evaluate(() => window.__tpl.payload.reference1RMs);
  ok('C01 a template keeps the maxes it was written for', ref && ref.squat > 100, JSON.stringify(ref));
  await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); applyTemplateToLifters(window.__tpl, [a.id]); });
  await p.waitForTimeout(700);
  const rev2 = await p.evaluate(() => document.querySelector('.tf-modal').innerText);
  ok('C01 with a reference: no question, loads worked out from her maxes', !/Keep the kilos/.test(rev2) && /worked out from each lifter/.test(rev2) && /Squat: \d.* → \d/.test(rev2), rev2.split('\n').slice(0, 6).join(' / '));
  await shot(p, 'c01-review-scaled-1440');
  await click(p, '.dk-modal-actions button', 'Send to Hannah', 700);
  const h2 = await hannah(p);
  ok('C01 the scaled block: no squat over her 91 kg', h2 && h2.squat.some(w => w > 0) && h2.squat.every(w => w <= 91), JSON.stringify(h2));
  ok('C01 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 2. WIDE-C02: the spreadsheets coaches have, pasted into Bring a block in and into the grid ----------
{
  const L = {
    tabs: 'Exercise\tWeek 1\tWeek 2\tWeek 3\tWeek 4\nDay 1\t\t\t\t\nSquat\t3x5 @7\t3x5 @7.5\t3x4 @8\t3x3 @8.5\nPaused Squat\t3x4 70%\t3x4 72.5%\t3x3 75%\t2x3 77.5%\nDay 2\t\t\t\t\nBench\t4x5 @7\t4x5 @7.5\t4x4 @8\t3x3 @8.5\nRDL\t3x8 @7\t3x8 @7\t3x6 @7.5\t3x6 @8',
    csv: 'Exercise,Week 1,Week 2,Week 3\nSquat,3x5 @7,3x5 @7.5,3x4 @8\nBench,4x5 @7,4x5 @7.5,4x4 @8',
    cols: 'Week 1\nDay 1\nExercise\tSets\tReps\tLoad\tRPE\nSquat\t3\t5\t140\t7\nLeg Press\t3\t10\t\t8\nDay 2\nExercise\tSets\tReps\tLoad\tRPE\nBench\t4\t5\t100\t7\nWeek 2\nDay 1\nExercise\tSets\tReps\tLoad\tRPE\nSquat\t3\t5\t142.5\t7.5\nLeg Press\t3\t10\t\t8\nDay 2\nExercise\tSets\tReps\tLoad\tRPE\nBench\t4\t5\t102.5\t7.5',
    lines: 'Week 1\nDay 1\nSquat 3x5 @7\nDay 2\nBench 4x5 @7\nWeek 2\nDay 1\nSquat 3x5 @7.5\nDay 2\nBench 4x5 @7.5',
    long: 'Week\tDay\tExercise\tSets\tReps\tLoad\tRPE\n1\t1\tSquat\t3\t5\t140\t7\n1\t2\tBench\t4\t5\t100\t7\n2\t1\tSquat\t3\t5\t142.5\t7.5\n2\t2\tBench\t4\t5\t102.5\t7.5',
  };
  const want = { tabs: /^4 weeks · 2 days a week/, csv: /^3 weeks · 1 day a week/, cols: /^2 weeks · 2 days a week/, lines: /^2 weeks · 2 days a week/, long: /^2 weeks · 2 days a week/ };
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  await click(p, 'button', 'Bring one in', 700);
  for (const k of Object.keys(L)) {
    await p.fill('.ui-sheet-veil textarea.imp-text', L[k]); await p.waitForTimeout(300);
    const st = await p.evaluate(() => { const e = document.querySelector('.ui-sheet-veil .imp-stats'); return e ? e.innerText : (document.querySelector('.ui-sheet-veil .imp-none') || {}).innerText || ''; });
    ok('C02 layout ' + k + ' reads as written', want[k].test(st), st);
    if (k === 'tabs') { ok('C02 the sheet layout says how it was read', /one column per week/.test(await p.evaluate(() => (document.querySelector('.ui-sheet-veil .imp-how') || {}).innerText || ''))); await shot(p, 'c02-after-paste-tabs-1440'); }
  }
  await p.fill('.ui-sheet-veil textarea.imp-text', 'Squat\t3x5 @7\t3x5 @7.5\t3x4 @8\nBench\t4x5 @7\t4x5 @7.5\t4x4 @8');
  await p.waitForTimeout(300);
  ok('C02 no headings: it says it guessed, before anything is applied', /No week headings/.test(await p.evaluate(() => (document.querySelector('.ui-sheet-veil .imp-how') || {}).innerText || '')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  // The grid: Write a block, then paste a sheet with its exercise names. (15 Dec: Programs opens on the Week, as Teams
  // does; the Block is the grid this check pastes into.)
  await p.evaluate(() => deskSetPbView('progress'));
  await click(p, 'button', 'Write a block', 800);
  await p.evaluate((txt) => { const t = document.querySelector('table.bs-t'); const dt = new DataTransfer(); dt.setData('text/plain', txt); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, L.tabs);
  await p.waitForTimeout(700);
  const st = await p.evaluate(() => { const e = document.querySelector('.ui-sheet-veil .imp-stats'); return e ? e.innerText : ''; });
  ok('C02 a sheet pasted into an empty grid opens Bring a block in, read', /^4 weeks/.test(st), st);
  await shot(p, 'c02-after-gridpaste-1440');
  ok('C02 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3. WIDE-C03: Today's jobs on the first screen, the dashboards after them ----------
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  const p = await page('coach.html?demo=1', { w, h });
  const r = await p.evaluate((h) => {
    const top = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().top) : null; };
    const rows = [...document.querySelectorAll('.cl-yl .ov-row')].filter(e => e.getBoundingClientRect().bottom <= h).map(e => e.innerText.replace(/\s+/g, ' '));
    const band = document.querySelector('.ov-band');
    return { yl: top('.cl-yl'), band: top('.ov-band'), bandEnd: band ? Math.round(band.getBoundingClientRect().bottom) : null, day: top('.dd-day'), tiles: document.querySelectorAll('.ov-band .ov-bt').length, rows };
  }, h);
  const seen = r.rows.join(' || ');
  // Since 15 Dec (the owner: "those infographics on the top which will give a better overview before going to needs you"):
  // the band, then Needs you right under it, then the week. At 1440x900 the first jobs (pain, the meet today) are still in view.
  ok('C03 ' + w + 'x' + h + ': the band on top, Needs you right under it, the week after', r.band < 200 && r.yl > r.bandEnd && r.yl - r.bandEnd <= 48 && r.yl < r.day, JSON.stringify({ band: r.band, bandEnd: r.bandEnd, yl: r.yl, day: r.day }));
  if (h >= 900) ok('C03 ' + w + 'x' + h + ': pain and the meet today are in view on the first screen', /Pain/.test(seen) && /Riverside Open/.test(seen) && /Meet today/.test(seen), r.rows.length + ' rows in view');
  ok('C03 ' + w + 'x' + h + ': the band has its tiles', r.tiles >= 5, r.tiles + ' tiles');
  await p.context().close();
}

// ---------- 4. WIDE-C05: a new coach's first run promises only what it can do ----------
{
  const p = await page('coach.html?demo=1&fresh=1');
  const t = await p.evaluate(() => (document.querySelector('.ov-gs') || {}).innerText || '');
  ok('C05 no promise to type a lifter in', !/type them in yourself/i.test(t) && /link, a QR code or an email/.test(t));
  await click(p, 'button.ov-step-b', 'first block', 1200);
  const sheet = await p.evaluate(() => (document.querySelector('.ui-sheet-veil') || {}).innerText || '');
  ok('C05 step 3 opens a place to write the block now (no "invite first" wall)', /Bring your program in/.test(sheet) && /Save as template/.test(sheet) && !/Invite a lifter first/i.test(sheet), sheet.slice(0, 60));
  await p.fill('.ui-sheet-veil textarea.imp-text', 'Week 1\nDay 1\nSquat 3x5 @7\nBench 4x5 @7');
  await p.waitForTimeout(300);
  await click(p, '.ui-sheet-veil button', 'Save as template', 600);
  ok('C05 the block written before anyone joined is kept as a template', await p.evaluate(() => (Store.get().programTemplates || []).some(t => (t.payload.weeks || []).length === 1)));
  ok('C05 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 5. WIDE-C04: the coach puts a day on a date; Today's Still to come reads it ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Arjun Mehta');
  await click(p, 'button.dk-seg-btn', 'Week', 600);
  const before = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Arjun/.test(x.name)); return JSON.stringify((Store.get().programs.find(x => x.athleteId === a.id).weeks || []).map(w => w.days.map(d => d.scheduledDate || '-'))); });
  // the first day in this week with nothing lifted yet
  const di = await p.evaluate(() => { const cards = [...document.querySelectorAll('.dp-day')].filter(c => c.offsetParent && !c.classList.contains('is-rest') && !/t-done|t-part/.test(c.className)); return cards.length ? cards[0].getAttribute('data-di') : null; });
  ok('C04 a day not lifted yet is on screen', di != null, before);
  await p.click('.dp-day[data-di="' + di + '"] .dp-day-more'); await p.waitForTimeout(300);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.dk-menu-item')].filter(e => e.offsetParent).map(e => e.innerText.trim()));
  ok('C04 the day\'s menu offers a date', menu.some(t => /Put on a date|Move to another day/.test(t)), menu.join(' | '));
  await click(p, '.dk-menu-item', 'Put on a date', 300);
  const days = await p.evaluate(() => [...document.querySelectorAll('.dk-menu-item')].filter(e => e.offsetParent).map(e => e.innerText.trim()));
  ok('C04 the seven days of its week are offered', days.length >= 7, days.join(' | '));
  const todayItem = days.find(t => /\(today\)/.test(t)) || days[0];
  await click(p, '.dk-menu-item', todayItem, 500);
  const after = await p.evaluate((di) => { const a = Store.get().athletes.find(x => /Arjun/.test(x.name)); const pr = Store.get().programs.find(x => x.athleteId === a.id); return pr.weeks.map(w => (w.days[+di] || {}).scheduledDate || '').filter(Boolean); }, di);
  ok('C04 saved on the day the lifter\'s pin uses (scheduledDate)', after.length >= 1, JSON.stringify(after));
  const toast = await p.evaluate(() => (document.querySelector('.toast') || {}).innerText || '');
  ok('C04 the toast says where it went, with Undo by key', / is on /.test(toast) && /undoes it/.test(toast), toast);
  await shot(p, 'c04-after-dated-1440');
  {
    // The same field, on today (the week shown above may be next week): Today's Still to come reads it.
    await p.evaluate((di) => { const a = Store.get().athletes.find(x => /Marcus/.test(x.name)); Store.update(s => { const pr = s.programs.find(x => x.athleteId === a.id); const wk = pr.weeks.find(w => w.days.some(d => !(d.exercises || []).some(e => (e.sets || []).some(x => x.completed)) && (d.exercises || []).length)); const d = wk.days.find(d => !(d.exercises || []).some(e => (e.sets || []).some(x => x.completed)) && (d.exercises || []).length); d.scheduledDate = todayISO(); }); }, di);
    await p.evaluate(() => { location.hash = '#today'; }); await p.waitForTimeout(900);
    const tt = await p.evaluate(() => (document.querySelector('.ov-day') || {}).innerText || '');   // Overview's Today, beside Needs you since 14 Dec
    ok('C04 Today\'s Still to come names a lifter put on today (Marcus: not done, not usual today)', /Marcus/.test(tt.split('Still to come')[1] || ''), (tt.split('Still to come')[1] || '').slice(0, 120).replace(/\n/g, ' '));
  }
  ok('C04 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 6. WIDE-C06: a one-click fix says what it changed, with Undo ----------
{
  const p = await page('coach.html?demo=1');
  const row = await p.evaluate(() => { const r = [...document.querySelectorAll('.cl-yl .ov-row')].find(e => /Marcus/.test(e.innerText)); return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
  ok('C06 the row says what Apply rule will write, before the click', /Bench \d.* next week/.test(row), row);
  const top = () => p.evaluate(() => { const a = Store.get().athletes.find(x => /Marcus/.test(x.name)); const pr = Store.get().programs.find(x => x.athleteId === a.id); return JSON.stringify(pr.weeks.map(w => w.days.map(d => d.exercises.map(e => e.sets.map(x => x.weight).join('/')).join(',')).join(';'))); });
  const b0 = await top();
  await p.click('.cl-yl .ov-row:has-text("Marcus") .ov-fix'); await p.waitForTimeout(1100);
  const t = await p.evaluate(() => (document.querySelector('.toast') || {}).innerText || '');
  ok('C06 the toast names the change ("Bench week 3: 155 → 145 kg")', /Bench week \d+: [\d.]+ → [\d.]+ kg/.test(t) && /Undo/.test(t), t.replace(/\n/g, ' '));
  await shot(p, 'c06-after-applyrule-toast-1440');
  ok('C06 the block changed', (await top()) !== b0);
  await p.click('.toast .ta-btn'); await p.waitForTimeout(500);
  ok('C06 Undo puts the block back', (await top()) === b0);
  await p.click('.cl-yl .ov-row:has-text("Nina") .ov-fix'); await p.waitForTimeout(1100);
  const t2 = await p.evaluate(() => (document.querySelector('.toast') || {}).innerText || '');
  // D25 (13 Dec 2026): Approve says who trains when, and its Undo also re-opens the request (busy-week.js approve).
  ok('C06 Approve on a busy week says what moved, with Undo', /^Approved\. Nina /.test(t2) && /Undo/.test(t2), t2.replace(/\n/g, ' '));
  ok('C06 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 7. the small doors: WIDE-C09, C10, C11, C12, C13 ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  await click(p, 'button', 'From a template', 700);
  await click(p, '.dk-menu [role="menuitem"]', '3-Week Strength Block', 900);
  const c09 = await p.evaluate(() => ({ list: !!document.querySelector('.ds-pick-list, #applyTplModal.open'), rev: (document.querySelector('.tf-modal') || {}).innerText || '' }));
  ok('C09 opened from Hannah: straight to her review, no list of lifters to pick from', !c09.list && /for Hannah/.test(c09.rev), JSON.stringify(c09).slice(0, 160));
  await shot(p, 'c09-after-apply-pick-1440');
  await p.evaluate(() => { const b = [...document.querySelectorAll('.dk-modal-actions button')].find(x => /Cancel/.test(x.innerText)); if (b) b.click(); }); await p.waitForTimeout(300);
  await click(p, 'button', 'Build from a goal', 700);
  const c10 = await p.evaluate(() => ['squat', 'bench', 'deadlift'].map(l => (document.getElementById('goalNow-' + l) || {}).value).join(','));
  ok('C10 Build from a goal starts from the maxes the header shows (91, 55, 114)', c10 === '91,55,114', c10);
  await shot(p, 'c10-after-goal-1440');
  await p.evaluate(() => { document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open')); });
  await p.evaluate(() => deskSetPbView('progress'));   // C12 is the Block's exercise box (15 Dec: Programs opens on the Week)
  await click(p, 'button', 'Write a block', 800);
  const c11 = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); const ik = (Store.get().intakes || []).find(i => i.athleteId === a.id); const pr = Store.get().programs.find(x => x.athleteId === a.id); return { days: pr.weeks[0].days.length, weeks: pr.weeks.length, want: ik && ik.answers && (ik.answers.daysPerWeek || (ik.answers.days || []).length) }; });
  ok('C11 a new block has the intake\'s days a week', c11.want && c11.days === c11.want, JSON.stringify(c11));
  // C12: the box suggests as you type, reads shorthand, and opens again for the next exercise
  if (!(await p.$('.dp-picker'))) { await p.click('.bg-addex-btn'); await p.waitForTimeout(200); }   // "or write a block here" opens the picker itself
  // 16 Dec: the app's own list under the box (no browser datalist): the main lifts first, then as typed
  await p.keyboard.type('b'); await p.waitForTimeout(150);
  const opts = await p.evaluate(() => [...document.querySelectorAll('.dp-picker .dp-pick-opt .dp-pick-t')].map(o => o.textContent));
  ok('C12 the exercise box has suggestions (the main lifts and accessories)', opts.includes('Bench') && opts.length >= 5, opts.slice(0, 5).join(', '));
  await p.keyboard.press('Backspace');
  await p.keyboard.type('squ 3x5 @7'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  const c12 = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); const pr = Store.get().programs.find(x => x.athleteId === a.id); const e = pr.weeks[0].days[0].exercises[0]; return e ? e.lift + '/' + e.exerciseName + ' open=' + !!document.querySelector('.dp-picker') : 'none'; });
  ok('C12 "squ" is Squat, and the box is open for the next one', /^squat\/ open=true$/.test(c12), c12);
  ok('C09-C12 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
{
  const p = await page('coach.html?demo=1#meets');
  await p.waitForTimeout(500);
  const c13 = await p.evaluate(() => [...document.querySelectorAll('.md-meets .md-meet')].map(li => { const a = li.querySelector('.md-meet-acts'), c = li.querySelector('.md-meet-count'); return { op: a ? getComputedStyle(a).opacity : '0', right: c ? Math.round(c.getBoundingClientRect().right) : 0, act: !!li.querySelector('.dk-season-act') }; }));
  ok('C13 every coming meet shows its buttons without hover', c13.length && c13.every(x => x.op === '1'), JSON.stringify(c13.map(x => x.op)));
  ok('C13 the countdowns line up', new Set(c13.map(x => x.right)).size === 1, JSON.stringify(c13.map(x => x.right)));
  ok('C13 a block that ends weeks before its meet has its own action', c13.some(x => x.act));
  await p.click('.dk-season-act'); await p.waitForTimeout(600);
  ok('C13 the action opens the plan back from the meet', await p.evaluate(() => !!document.querySelector('.dk-veil, .ui-sheet-veil, [role=dialog]')));
  ok('C13 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 8. WIDE-C14: one move progresses the whole block, each row its own way ----------
{
  const p = await page('coach.html?demo=1#programs');
  await p.evaluate(() => deskSetPbView('progress'));   // the Block (15 Dec: Programs opens on the Week)
  await click(p, 'button.po-card', 'Arjun Mehta', 500);
  // 15 Dec, third pass: the Block's cells are the Week's inputs; ⌘A picks every cell
  await p.click('#programArea .bs-t input.dp-cell >> nth=0'); await p.keyboard.press('Meta+a'); await p.waitForTimeout(200);
  const before = await p.evaluate(() => JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks.slice(1).map(w => w.days.map(d => d.exercises.map(e => e.sets.map(x => x.weight + '@' + x.rpe + '%' + x.pct))))));
  await click(p, '.bs-bar button', 'Progress', 300);
  await click(p, '.dk-menu-item', 'each cell its own way', 1200);
  const after = await p.evaluate(() => JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks.slice(1).map(w => w.days.map(d => d.exercises.map(e => e.sets.map(x => x.weight + '@' + x.rpe + '%' + x.pct))))));
  const msg = await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' '));
  ok('C14 one move steps every row of the block, each by its kind', after !== before && /Progressed \d+ cells/.test(msg), msg);
  ok('C14 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 9. the frame: WIDE-C18 (title), C19 (right edge), C20 (headings and chips on the edge) ----------
for (const [w, h] of [[1440, 900], [1280, 720]]) {
  const p = await page('coach.html?demo=1', { w, h });
  // Overview (14 Dec): headings of the main column sit on the title's edge, the side's on the side's own edge; Needs you's
  // card starts on the title's edge, its tabs end on the card's right edge, and the page's right edge is the side's.
  const t = await p.evaluate(() => { const L = (e) => Math.round(e.getBoundingClientRect().left); const h1 = L(document.querySelector('.cl-today h1')); const h2 = [...document.querySelectorAll('.cl-today .cl-sh h2')].filter(e => !e.closest('.ov-aside')).map(L); const side = [...document.querySelectorAll('.ov-aside h2')].map(L); const sideL = L(document.querySelector('.ov-aside')); const tabs = document.querySelector('.cl-yl .cl-tabs').getBoundingClientRect(); const card = document.querySelector('.ov-list').getBoundingClientRect(); return { h1, h2, side, sideL, tabsR: Math.round(tabs.right), card: Math.round(card.left), cardR: Math.round(card.right), right: Math.round(document.querySelector('.ov-top').getBoundingClientRect().right) }; });
  ok('C20 ' + w + ': every Overview heading on its column\'s edge, the list on the title\'s, the tabs on the list\'s right', t.h2.every(x => x === t.h1) && t.side.every(x => x === t.sideL) && t.card === t.h1 && Math.abs(t.tabsR - t.cardR) <= 1, JSON.stringify(t));
  const titles = [];
  for (const hsh of ['today', 'roster', 'programs', 'meets', 'clients', 'settings']) {
    await p.evaluate((x) => { location.hash = '#' + x; }, hsh); await p.waitForTimeout(700);
    titles.push(await p.evaluate(() => { const pane = [...document.querySelectorAll('.dash-main > section[data-pane]')].find(s => s.offsetParent); const e = [...pane.querySelectorAll('h1')].find(x => x.offsetParent); const r = e.getBoundingClientRect(); return Math.round(r.top) + '/' + Math.round(r.left) + '/' + getComputedStyle(e).fontSize; }));
  }
  ok('C18 ' + w + ': one title line on every screen (top/left/size)', new Set(titles).size === 1, titles.join(' '));
  const meetsRight = await p.evaluate(() => { location.hash = '#meets'; return new Promise(r => setTimeout(() => r(Math.round(document.querySelector('.md-meets').getBoundingClientRect().right)), 700)); });
  ok('C19 ' + w + ': Meets ends on Today\'s right edge', meetsRight === t.right, meetsRight + ' vs ' + t.right);
  await p.context().close();
}

// ---------- WALK2-F4: a block applied from a template starts on a date, and any of its days can be put on one ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  await click(p, 'button', 'From a template');
  await click(p, '.dk-menu [role="menuitem"]', '3-Week Strength Block', 900);   // 17 Dec: from her empty block, straight to her review
  // D26 (13 Dec 2026): the lifter's next training day from their intake, else the coming Monday (nextTrainingDayISO).
  const want = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); return nextTrainingDayISO(lifterTrainingDays(a.id), todayISO()); });
  const val = await p.evaluate(() => { const i = document.querySelector('.tf-modal .tf-start-in'); return i ? i.value : null; });
  ok('F4 the review asks when it starts: their next training day, else the coming Monday (D26)', val === want, val + ' vs ' + want);
  await shot(p, 'F4-review-starts');
  const later = await p.evaluate((w) => { const d = new Date(w + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); }, want);
  await p.fill('.tf-modal .tf-start-in', later); await p.dispatchEvent('.tf-modal .tf-start-in', 'change');
  await click(p, '.dk-modal-actions button', 'Send to Hannah', 800);
  const st = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); const pr = Store.get().programs.find(x => x.athleteId === a.id); return pr && pr.startsOn; });
  ok('F4 the block carries the start the coach chose', st === later, st + ' vs ' + later);
  await p.waitForTimeout(400);   // the send opens Hannah's block
  await click(p, 'button.dk-seg-btn', 'Week', 600);
  const menuOf = async () => { await p.click('.dp-day:not(.is-rest) .dp-day-more'); await p.waitForTimeout(300); const m = await p.evaluate(() => [...document.querySelectorAll('.dk-menu-item')].filter(e => e.offsetParent).map(e => e.innerText.trim())); await p.keyboard.press('Escape'); await p.waitForTimeout(200); return m; };
  const m1 = await menuOf();
  ok('F4 Put on a date is on the applied block\'s day menu', m1.some(t => /Put on a date/.test(t)), m1.join(' | '));
  await shot(p, 'F4-day-menu');
  // A block with no start at all (an older apply, an import): still offered, from the coming Monday.
  await p.evaluate(() => { const a = Store.get().athletes.find(x => /Hannah/.test(x.name)); Store.update(s => { const pr = s.programs.find(x => x.athleteId === a.id); delete pr.startsOn; }); loadProgram(); });
  await p.waitForTimeout(500);
  const m2 = await menuOf();
  ok('F4 a block with no start date still offers Put on a date', m2.some(t => /Put on a date/.test(t)), m2.join(' | '));
  ok('F4 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- WALK2-F1: a save the server refuses (the lifter's slot holds their own program) is never said as saved ----------
{
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Hannah Berg');
  // The server as it is before migration-coach-takes-slot: every save for Hannah is refused for good.
  await p.evaluate(() => {
    const slot = () => { const e = new Error('The lifter already has a program of their own'); e.slotTaken = true; e.notReady = true; return e; };
    window.__realUpsert = DB.upsertProgram;
    DB.upsertProgram = async () => { throw slot(); };
    window._demoMode = false;
  });
  await click(p, 'button', 'Write a block', 1200);
  const st = await p.evaluate(() => { const s = document.querySelector('#programArea .dp-state, #programArea .dk-pbpub'); return s ? s.innerText.replace(/\s+/g, ' ').trim() : ''; });
  const toast = await p.evaluate(() => (document.querySelector('.toast') || {}).innerText || '');
  ok('F1 Write a block: the state line says Not saved, never "sees it"', /Not saved/.test(st) && !/sees it/.test(st), st);
  ok('F1 Write a block: the toast says why', /already has a program of their own/.test(toast) && !/Saved/.test(toast), toast);
  ok('F1 nothing was queued as "no connection"', await p.evaluate(() => !(JSON.parse(localStorage.getItem('powa-outbox') || '[]')).some(e => e.kind === 'program')));
  await shot(p, 'F1-write-block-refused');
  // Template apply to another lifter with no block: refused, said, and the block doesn't stay on screen.
  await p.evaluate(async () => {
    const a = Store.get().athletes.find(x => /Marcus/.test(x.name));
    Store.update(s => { s.programs = s.programs.filter(x => x.athleteId !== a.id); });
    const tpl = (Store.get().programTemplates || [])[0];
    await commitTemplateToLifters(tpl, [buildProgramFromTemplate(tpl, a.id)], {});
  });
  await p.waitForTimeout(400);
  const t2 = await p.evaluate(() => (document.querySelector('.toast') || {}).innerText || '');
  const left = await p.evaluate(() => { const a = Store.get().athletes.find(x => /Marcus/.test(x.name)); return Store.get().programs.some(x => x.athleteId === a.id); });
  ok('F1 template apply: says why, not "1 failed"', /already has a program of their own/.test(t2) && !/failed/.test(t2), t2);
  ok('F1 template apply: the refused block is not left on screen', !left);
  await p.evaluate(() => { DB.upsertProgram = window.__realUpsert; window._demoMode = true; });
  ok('F1 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- WALK2-F9: the template review reads the lifter's intake as it is now, like Write a block ----------
{
  const p = await page('coach.html?demo=1#programs');
  // This page's copy lost Hannah's intake (she sent it after the page opened); the server has it.
  const r = await p.evaluate(async () => {
    const a = Store.get().athletes.find(x => /Hannah/.test(x.name));
    const ik = (Store.get().intakes || []).find(i => i.athleteId === a.id);
    Store.update(s => { s.intakes = (s.intakes || []).filter(i => i.athleteId !== a.id); });
    const stale = templateLifterMaxes(a.id);
    const realList = DB.listIntakes;
    DB.listIntakes = async (coachId, ids) => (ids.includes(a.id) && ik ? [ik] : []);
    window._demoMode = false;
    try { await refreshIntakesFor([a.id]); } finally { window._demoMode = true; DB.listIntakes = realList; }
    return { had: !!ik, stale, fresh: templateLifterMaxes(a.id) };
  });
  ok('F9 Hannah has an intake with maxes in the demo', r.had && r.fresh.squat > 0, JSON.stringify(r));
  ok('F9 a stale copy had none; read fresh, the review has her maxes', !(r.stale.squat > 0) && r.fresh.squat > 0 && r.fresh.bench > 0 && r.fresh.deadlift > 0, JSON.stringify(r));
  await click(p, 'button.po-card', 'Hannah Berg');
  await click(p, 'button', 'From a template');
  await click(p, '.dk-menu [role="menuitem"]', '3-Week Strength Block', 900);   // 17 Dec: from her empty block, straight to her review
  const rev = await p.evaluate(() => (document.querySelector('.tf-modal') || {}).innerText || '');
  ok('F9 the review names her maxes', /Hannah's maxes: Squat \d/.test(rev) && !/No maxes for Hannah/.test(rev), (rev.match(/Hannah's maxes[^\n]*/) || [''])[0]);
  ok('F9 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
