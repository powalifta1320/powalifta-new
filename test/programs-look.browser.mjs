// Programs and Clients on the laptop, in the Lifters format (15 Dec 2026; desk-program.js THE OVERVIEW + the head,
// desk-programs.css, desk-lifters.css "carried to Clients"), in a real browser on coach.html?demo=1:
//   1. the overview: one list, most urgent first (nothing written, then what runs out soonest), one crimson (New program),
//      no week chips or status pills, Templates a tab of its own, every To write row's action does what it says
//   2. one builder: a lifter's head in Programs is the Teams head (same parts, same edges: the name, the crimson, the
//      weeks' strip), both open on the Week sheet with the same columns
//   3. nothing lost from the old Programs builder: Block | Week (the Block's grid), Preview, ⋯ (a training day, a rest day
//      (critical fix #1), print, maxes, set fields, rename, templates, import, the team, the top sets), ‹ Programs, the
//      lifters up and down, + a week, the weeks to the meet, a week picked from the strip, the maxes, the save state
//   4. a new coach (&fresh=1): a plain, useful page (what it's for, the starters as rows that work), never blank
//   5. Clients: one strip of figures (no icon tiles), word tabs, the state as a word (no dot), Mark paid works
//   6. 1280 / 1440 / 1920: no sideways scroll, the list's columns on one edge in every group
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 5030 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5030 CHROME_PATH=… node test/programs-look.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium, exitFor } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('programs-look');
const BASE = (process.env.BASE || 'http://127.0.0.1:5030').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(url, o = {}) {
  const ctx = await b.newContext({ viewport: { width: o.w || 1440, height: o.h || 900 }, serviceWorkers: 'block', colorScheme: o.scheme || 'dark' });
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
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
// the Programs list (15 Dec: coming back keeps the place; the list is ‹ Programs, or Programs on the rail while on Programs)
const toPrograms = async (p) => { await p.evaluate(() => { if (_dk.screen !== 'programs') deskGo('programs'); DeskProgram.toList(); }); await p.waitForTimeout(500); };
const crimsons = (p, scope) => p.evaluate((sc) => [...document.querySelectorAll(sc + ' .is-primary')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 0).map(e => e.innerText.trim()), scope);
const rowsOf = (p, group) => p.evaluate((g) => [...document.querySelectorAll('.po-g[data-group="' + g + '"] .po-row')].map(r => ({ name: r.querySelector('.po-t').innerText, out: r.querySelector('.po-out').innerText, act: r.querySelector('.po-act').innerText.trim() })), group);

// ---------- 1. the overview ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  const s = await p.evaluate(() => ({
    title: (document.querySelector('#programArea .po-head h1') || {}).innerText,
    tabs: [...document.querySelectorAll('#programArea .po > .pg-sw .pg-sw-b')].map(t => t.childNodes[0].textContent),
    groups: [...document.querySelectorAll('#programArea .po-g')].map(g => g.dataset.group),
    chips: document.querySelectorAll('#programArea .po-wk, #programArea .po-st, #programArea .po-tag, #programArea .dk-seg').length,
    cards: document.querySelectorAll('#programArea .po-grid').length,
    rowH: [...document.querySelectorAll('#programArea .po-row')].map(r => Math.round(r.getBoundingClientRect().height)),
  }));
  ok('overview: the title is Programs', s.title === 'Programs', s.title);
  ok('overview: Lifters · Teams · Templates as tabs', s.tabs.join('|') === 'Lifters|Teams|Templates', s.tabs.join('|'));
  ok('overview: Needs writing, then the invited (Running and Everyone one word away; no Templates mixed in)', s.groups.join('|') === 'due|invited', s.groups.join('|'));
  ok('overview: no week chips, status pills or filter pills, no card grid', s.chips === 0 && s.cards === 0, s.chips + ' / ' + s.cards);
  ok('overview: rows at 64 px or more, none taller than 72', s.rowH.length >= 5 && s.rowH.every(h => h >= 64 && h <= 72), s.rowH.join(','));
  const cr = await crimsons(p, '#programArea');
  ok('overview: one crimson, New program', cr.length === 1 && cr[0] === 'New program', cr.join(' | '));
  // most urgent first: the order the lifters' own data gives
  const ord = await p.evaluate(() => {
    const ids = [...document.querySelectorAll('.po-g[data-group="due"] .po-row .po-t')].map(x => x.innerText);
    const st = DeskProgram.state();
    const days = [...document.querySelectorAll('.po-g[data-group="due"] .po-row')].map(r => {
      const t = r.querySelector('.po-out').innerText;
      if (/Nothing|^–$|^$/.test(t.trim())) return -999;
      if (/today/.test(t)) return 0;
      if (/Block done|Ran out/.test(t)) return 0;
      const m = t.match(/^(?:Runs out |Block ends )?(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/); if (!m && /^Today$/.test(t)) return 0;
      if (!m) { const t0b = Date.parse(todayISO() + 'T12:00:00'); let at2 = Date.parse(t + ' ' + new Date(t0b).getFullYear() + ' 12:00'); if (isNaN(at2)) return 999; if (at2 < t0b - 864e5 * 30) at2 = Date.parse(t + ' ' + (new Date(t0b).getFullYear() + 1) + ' 12:00'); return (at2 - t0b) / 864e5; }
      const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(m[1]);
      if (wd >= 0) { const d = new Date(todayISO() + 'T12:00:00').getDay(); return (wd - d + 7) % 7 || 7; }
      const t0 = Date.parse(todayISO() + 'T12:00:00'); let at = Date.parse(t.replace(/^(Runs out|Block ends) /, '') + ' ' + new Date(t0).getFullYear() + ' 12:00');
      if (at < t0 - 864e5 * 30) at = Date.parse(t.replace(/^(Runs out|Block ends) /, '') + ' ' + (new Date(t0).getFullYear() + 1) + ' 12:00');
      return (at - t0) / 864e5;
    });
    return { ids, days, list: [...document.querySelectorAll('#dkPbList .dp-lrow')].map(x => x.querySelector('.dp-lname').innerText) };
  });
  const sorted = ord.days.every((d, i) => i === 0 || ord.days[i - 1] <= d);
  ok('overview: nothing written first, then what runs out soonest', ord.days[0] === -999 && sorted, ord.ids.map((n, i) => n.split(' ')[0] + ':' + Math.round(ord.days[i])).join(' '));
  const rows = await rowsOf(p, 'due');
  ok('overview: a pain row says it in its colour', await p.evaluate(() => [...document.querySelectorAll('.po-g[data-group="due"] .po-rs.is-pain')].length >= 1));
  ok('overview: every To write row has one action', rows.length >= 5 && rows.every(r => r.act), rows.map(r => r.act).join(' | '));
  await shot(p, 'overview-1440-dark');
  ok('overview: no page errors', !p.errs.length, p.errs.join(' | '));
  // Templates: a tab of their own, each row's action works
  await p.click('#programArea .pg-sw-b[data-sec="templates"]'); await p.waitForTimeout(300);
  const tg = await p.evaluate(() => [...document.querySelectorAll('#programArea .po-g')].map(g => g.dataset.group).join('|'));
  ok('Templates tab: your programs, then the starters', tg === 'mine|starters', tg);
  const n0 = await p.evaluate(() => Store.get().programTemplates.length);
  await p.click('.po-g[data-group="starters"] .po-row >> nth=0 >> .po-act'); await p.waitForTimeout(500);
  ok('Templates tab: Make it yours makes the starter a template', await p.evaluate(() => Store.get().programTemplates.length) === n0 + 1);
  await toPrograms(p);
  await p.click('#programArea .pg-sw-b[data-sec="teams"]'); await p.waitForTimeout(500);
  ok('the Teams tab opens Teams', await p.evaluate(() => _dk.screen === 'teams'));
  await p.context().close();
}

// every To write row's action, each on a fresh page: it opens the lifter and does what it says
{
  const p0 = await page('coach.html?demo=1#programs');
  await toPrograms(p0);
  const rows = await rowsOf(p0, 'due');
  const rest = await rowsOf(p0, 'rest');
  await p0.context().close();
  const all = rows.map((r, i) => ({ g: 'due', i, r })).concat(rest.map((r, i) => ({ g: 'rest', i, r })).filter(x => x.r.act !== 'Open').slice(0, 1));
  for (const { g, i, r } of all) {
    const p = await page('coach.html?demo=1#programs');
    await toPrograms(p);
    const before = await p.evaluate((nm) => { const a = Store.get().athletes.find(x => x.name === nm); const pr = Store.get().programs.find(x => x.athleteId === a.id); return { id: a.id, prog: pr ? JSON.stringify(pr.weeks) : null, n: pr ? pr.weeks.length : 0 }; }, r.name);
    await p.click('.po-g[data-group="' + g + '"] .po-row >> nth=' + i + ' >> .po-act');
    await p.waitForTimeout(700);
    const after = await p.evaluate((id) => {
      const pr = Store.get().programs.find(x => x.athleteId === id);
      return { sel: document.getElementById('progAthlete').value, editor: !!document.querySelector('#programArea .dp-phead'), prog: pr ? JSON.stringify(pr.weeks) : null, n: pr ? pr.weeks.length : 0,
        sheet: !!document.querySelector('.ui-sheet-veil, .dk-veil, [role="dialog"]:not([hidden])'), toast: (document.querySelector('.toast, #toast, .ui-toast') || {}).innerText || '' };
    }, before.id);
    if (r.act === 'Push') {   // on a team, nothing pushed yet (61f87d7, 18 Dec): the team, its push shown before anything goes
      const t = await p.evaluate(() => ({ teams: _dk.screen === 'teams', dlg: [...document.querySelectorAll('.ui-sheet-veil, .dk-veil, [role="dialog"]:not([hidden])')].map(d => d.innerText.replace(/\n+/g, ' | ')).join(' ') }));
      ok('row action "Push" for ' + r.name + ': opens the team\'s push, naming them, and writes nothing yet', t.teams && t.dlg.includes(r.name.split(' ')[0]) && after.prog === before.prog, JSON.stringify([t.teams, t.dlg.slice(0, 200)]));
      await p.context().close(); continue;
    }
    let did = false;
    if (/first block/.test(r.act)) did = !before.prog && !!after.prog;
    else if (/next block/.test(r.act)) did = after.sheet;
    else if (/suggestion/.test(r.act)) did = after.prog !== before.prog;
    else if (/^Write week/.test(r.act)) did = after.n > before.n || after.prog !== before.prog;
    else if (/^Publish|Send/.test(r.act)) did = true;
    else did = true;   // Open
    ok('row action "' + r.act + '" for ' + r.name + ': opens their block and does it', after.sel === before.id && after.editor && did, JSON.stringify({ sel: after.sel === before.id, editor: after.editor, did, sheet: after.sheet }));
    ok('row action for ' + r.name + ': no page errors', !p.errs.length, p.errs.join(' | '));
    await p.context().close();
  }
  // the invited row's action opens the invite's program
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.click('.po-g[data-group="invited"] .po-row >> nth=0 >> .po-act'); await p.waitForTimeout(600);
  ok('the invited row opens the program waiting on the invite', await p.evaluate(() => /^invite:/.test(document.getElementById('progAthlete').value) && !!document.querySelector('#programArea .dp-phead')));
  await p.context().close();
}

// ---------- 2. one builder: Programs' head is the Teams head ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => DeskProgram.openLifter('demo-a1')); await p.waitForTimeout(600);
  ok('Programs opens a lifter on the Block (the owner, 15 Dec)', await p.evaluate(() => deskPbView() === 'progress' && !!document.querySelector('#programArea .bs-t input.dp-cell')));
  await p.click('#programArea .dp-phead .dp-vseg .dk-seg-btn:has-text("Week")'); await p.waitForTimeout(500);
  const geo = (sc) => p.evaluate((sc) => {
    const q = (s) => document.querySelector(sc + ' ' + s), r = (e) => e ? e.getBoundingClientRect() : null;
    const nm = r(q('.dp-head-a .dp-name')), cta = r(q('.dp-head-a .dk-btn.is-primary')), wk = r(q('.dp-head-b .dp-weeks')), sheet = q('.dp-week.is-sheet');
    const cols = [...document.querySelectorAll(sc + ' .dp-cols > *')].map(x => x.innerText.trim()).filter(Boolean);
    return { parts: ['.dp-head.ds-thead', '.dp-head-a', '.dp-who', '.dp-name', '.dp-sub', '.dp-tools', '.dp-head-b', '.dp-wks'].every(s => !!document.querySelector(sc + ' ' + s)),
      nm: nm && [Math.round(nm.top), Math.round(nm.left), getComputedStyle(q('.dp-head-a .dp-name')).fontSize], cta: cta && [Math.round(cta.top), Math.round(cta.right), Math.round(cta.height)], wkLeft: wk && Math.round(wk.left), wkTop: wk && Math.round(wk.top), sheet: !!sheet, cols };
  }, sc);
  const P = await geo('#programArea');
  await shot(p, 'builder-programs-1440');
  await p.evaluate(() => deskGo('teams')); await p.waitForTimeout(600);
  const T = await geo('#deskTeams');
  await shot(p, 'builder-teams-1440');
  ok('one builder: the Programs head has the Teams head\'s parts', P.parts && T.parts, JSON.stringify([P.parts, T.parts]));
  // (16 Dec: the lifter's head is one compact row, so the sheet gets the window: the same left edge as Teams, higher and smaller)
  ok('one builder: the name on the same left edge, the lifter\'s row more compact than Teams\' (the sheet is the job)', P.nm && T.nm && P.nm[1] === T.nm[1] && P.nm[0] <= T.nm[0], JSON.stringify([P.nm, T.nm]));
  ok('one builder: the crimson on the same right edge, the last thing at the top right', P.cta && T.cta && P.cta[1] === T.cta[1], JSON.stringify([P.cta, T.cta]));
  ok('one builder: the weeks\' strip on the same left edge', P.wkLeft === T.wkLeft, P.wkLeft + ' / ' + T.wkLeft);
  ok('one builder: the Week sheet one click away, the same sheet as the team\'s week', P.sheet && T.sheet);
  const want = ['Exercise', 'Sets', 'Reps', 'RPE or %'];
  ok('one builder: the sheet\'s columns are the same (Programs adds what was lifted)', want.every(c => P.cols.includes(c) && T.cols.includes(c)) && P.cols.some(c => /^Load/.test(c)) && T.cols.some(c => /^Load/.test(c)), P.cols.join(',') + ' / ' + T.cols.join(','));
  ok('one builder: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3. nothing lost from the old Programs builder ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => { deskSetPbView('sessions'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(600);
  const cr = await crimsons(p, '#programArea');
  ok('builder: one crimson, the next job', cr.length === 1 && /suggestion|Publish|Send|Write|Next/.test(cr[0]), cr.join(' | '));
  const head = await p.evaluate(() => ({
    back: !!document.querySelector('#programArea .dp-phead .dp-back'), nav: document.querySelectorAll('#programArea .dp-phead .dp-navb').length,
    preview: !!document.querySelector('#programArea .dp-phead .dp-pvbtn'), seg: [...document.querySelectorAll('#programArea .dp-phead .dp-vseg .dk-seg-btn')].map(x => x.innerText),
    bname: (document.querySelector('#programArea .dp-phead input.dp-bname') || {}).value, maxes: (document.querySelector('#programArea .dp-phead .dp-maxes') || {}).innerText || '',
    state: (document.querySelector('#programArea .dp-phead .dp-state') || {}).innerText || '', stateEl: !!document.querySelector('#programArea .dp-phead .dp-state[data-tip], #programArea .dp-phead .dp-state'), wks: document.querySelectorAll('#programArea .dp-phead .dp-wks .dp-wk').length,
    add: !!document.querySelector('#programArea .dp-phead .dp-wk-add'), gap: (document.querySelector('#programArea .dp-phead .dp-wk-gap') || {}).innerText || '', meet: !!document.querySelector('#programArea .dp-phead .dp-meet'),
    tools: [...document.querySelectorAll('#programArea .dp-rebuild .dp-tool')].map(x => x.getAttribute('aria-label')), rest: [...document.querySelectorAll('#programArea .dp-adddays button')].map(x => x.innerText.trim()),
    face: !!document.querySelector('#programArea .dp-phead .dk-av') }));
  ok('builder: ‹ Programs and the lifters up and down', head.back && head.nav === 2);
  ok('builder: Preview, and Block | Week', head.preview && head.seg.join('|') === 'Block|Week', head.seg.join('|'));
  ok('builder: the block\'s name to type in, the maxes (by name, or initials on a narrow head), the save state', !!head.bname && /S(quat)?\s*210/.test(head.maxes) && /B(ench)?\s*140/.test(head.maxes) && head.stateEl, head.bname + ' / ' + head.maxes.replace(/\s+/g, ' ') + ' / ' + head.state);
  // The demo's meet is 53 days from today, so its week in the block moves with the weekday (week 8 Monday to Wednesday, 9
  // after): the weeks between are counted from the program's own dates.
  const gapTo = await p.evaluate(() => { const pr = Store.get().programs.find(x => x.athleteId === 'demo-a1'); return Math.floor((Date.parse(pr.meetDate) - Date.parse(pr.startsOn)) / 6048e5); });
  ok('builder: a tab a week, + a week, the weeks to the meet, the meet', head.wks === 3 && head.add && new RegExp('W(eeks )?4–' + gapTo + '$').test(head.gap.trim()) && head.meet, JSON.stringify([head.wks, head.add, head.gap, gapTo, head.meet]));
  ok('builder: the week\'s tools (Copy, Progress, Clear, Undo, Redo)', ['Copy last week', 'Progress the week', 'Clear', 'Undo', 'Redo'].every(t => head.tools.includes(t)), head.tools.join(','));
  ok('builder: Training day and Rest day under the week (critical fix #1)', head.rest.join('|') === 'Training day|Rest day', head.rest.join('|'));
  ok('builder: no ringed face in the head (the name is the title, as Teams)', !head.face);
  // a week picked from the strip
  await p.click('#programArea .dp-phead .dp-wk[data-wi="2"]'); await p.waitForTimeout(400);
  ok('builder: a week tab opens that week', await p.evaluate(() => DeskProgram.state().wi === 2 && /Week 3/.test(document.querySelector('#programArea .dp-wn').innerText) && document.querySelector('#programArea .dp-phead .dp-wk.is-sel').dataset.wi === '2'));
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300);
  ok('builder: ← on the strip steps the week, the focus kept on it', await p.evaluate(() => DeskProgram.state().wi === 1 && document.activeElement && document.activeElement.classList.contains('dp-wk')));
  // the rest day (critical fix #1): Rest day adds a day the isRestDay rule reads
  const days0 = await p.evaluate(() => Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[1].days.length);
  await p.click('#programArea .dp-adddays button:has-text("Rest day")'); await p.waitForTimeout(400);
  const rd = await p.evaluate(() => { const d = Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[1].days; return { n: d.length, last: d[d.length - 1].name, rest: /\b(rest|off|recovery)\b/i.test(d[d.length - 1].name) && !(d[d.length - 1].exercises || []).length }; });
  ok('builder: Rest day adds a rest day (addRestDay, read by isRestDay)', rd.n === days0 + 1 && rd.rest, JSON.stringify(rd));
  // + a week
  const n0 = await p.evaluate(() => Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks.length);
  await p.click('#programArea .dp-phead .dp-wk-add'); await p.waitForTimeout(400);
  ok('builder: + adds a week', await p.evaluate(() => Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks.length) === n0 + 1);
  // ⋯
  await p.click('#programArea .dp-hact .dp-more'); await p.waitForTimeout(300);
  const menu1 = await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"], .dk-menu button')].map(x => x.innerText.trim()));
  ok('builder ⋯: ten things at most, the rest under More for the block', menu1.length <= 10 && menu1.some(x => /More for the block/.test(x)), menu1.join(' | '));
  await p.click('.dk-menu :text("More for the block")'); await p.waitForTimeout(300);
  const menu = menu1.concat(await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"], .dk-menu button')].map(x => x.innerText.trim()))).join(' | ');
  for (const w of ['Add a training day', 'Add a rest day', 'Print week', 'Maxes for % sets', 'Set fields', 'Rename the block', 'Save as a template', 'Replace with an imported block', 'Show the top sets', 'Start from a template']) ok('builder ⋯: ' + w, menu.includes(w), w);
  ok('builder ⋯: the team (open it, or make it one)', /Open .*team|Make it a team program/i.test(menu));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // the top sets, on request (the old "The block" table)
  await p.click('#programArea .dp-hact .dp-more'); await p.waitForTimeout(300);
  await p.click('.dk-menu :text("More for the block")'); await p.waitForTimeout(300);
  await p.click('.dk-menu :text("Show the top sets")'); await p.waitForTimeout(400);
  ok('builder: Show the top sets brings the block\'s table back', await p.evaluate(() => !!document.querySelector('#programArea .dp-bsum .dp-bs-tab')));
  await p.click('#programArea .dp-bs-hide'); await p.waitForTimeout(300);
  ok('builder: Hide takes it away again', await p.evaluate(() => !document.querySelector('#programArea .dp-bsum')));
  // the maxes open their sheet
  await p.click('#programArea .dp-phead .dp-maxes'); await p.waitForTimeout(400);
  ok('builder: the maxes open their sheet', await p.evaluate(() => !!document.querySelector('.ui-sheet-veil, .dk-veil')));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // Block | Week: the Block's grid (D23), remembered
  await p.click('#programArea .dp-phead .dp-vseg .dk-seg-btn:has-text("Block")'); await p.waitForTimeout(500);
  ok('builder: Block shows the block as a sheet (D23)', await p.evaluate(() => !!document.querySelector('#programArea .bs-t input.dp-cell') && deskPbView() === 'progress'));
  await p.click('#programArea .dp-phead .dp-wk[data-wi="1"]'); await p.waitForTimeout(300);
  ok('builder: in the Block, a week tab brings its group in view, its first cell picked', await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-wk') === '1'));
  await p.click('#programArea .dp-phead .dp-vseg .dk-seg-btn:has-text("Week")'); await p.waitForTimeout(400);
  // Preview, ↓, ‹ Programs
  await p.waitForTimeout(450);   // a sheet swallows clicks for 400 ms after the last one closed
  // (on a busy Mac the view's own redraw can still be landing, and it closes the panel: pressed again then, as a person would)
  for (let i = 0; i < 3 && !(await p.evaluate(() => !!DeskProgram.state().pv)); i++) { if (i) await p.waitForTimeout(500); await p.evaluate(() => document.querySelector('#programArea .dp-phead .dp-pvbtn').click()); await p.waitForTimeout(400); }
  const pvd = await p.evaluate(() => ({ pv: !!DeskProgram.state().pv, host: !!document.getElementById('dpPv'), act: document.activeElement.className, veil: !!document.querySelector('.ui-sheet-veil, .dk-veil'), view: deskPbView() }));
  ok('builder: Preview shows the week as the lifter sees it', pvd.pv && pvd.host, JSON.stringify(pvd));
  await p.click('#dpPv .dp-pv-x'); await p.waitForTimeout(300);   // the panel sits over the page's right side: its own ×
  const id0 = await p.evaluate(() => document.getElementById('progAthlete').value);
  await p.click('#programArea .dp-phead .dp-navb[aria-label="Next lifter"]'); await p.waitForTimeout(500);
  ok('builder: ↓ opens the next lifter', await p.evaluate((id) => document.getElementById('progAthlete').value !== id, id0));
  await p.click('#programArea .dp-phead .dp-back'); await p.waitForTimeout(500);
  ok('builder: ‹ Programs goes back to the list', await p.evaluate(() => !!document.querySelector('#programArea .po-g[data-group="due"]')));
  ok('builder: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// a lifter with no block: the same head, one crimson "Write a block"
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => DeskProgram.openLifter(Store.get().athletes.find(a => a.name === 'Hannah Berg').id)); await p.waitForTimeout(500);
  const cr = await crimsons(p, '#programArea');
  ok('no block yet: the Teams head, one crimson (Send to her, waiting: the same as an empty block)', await p.evaluate(() => !!document.querySelector('#programArea .dp-phead.is-none .dp-head-a .dp-name') && document.querySelector('#programArea .dp-cta').getAttribute('aria-disabled') === 'true') && /^Send to /.test(cr.join('|')), cr.join('|'));
  await p.context().close();
}

// ---------- 3b. the Block is a real sheet (15 Dec, third pass): a group a week, one value a cell, the Week's keys ----------
{
  // on Sarah: Arjun lifts live in the demo, and his sets land while a check types
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => { deskSetPbView('progress'); DeskProgram.openLifter('demo-a2'); }); await p.waitForTimeout(700);
  const W = () => p.evaluate(() => JSON.stringify(Store.get().programs.find(x => x.athleteId === 'demo-a2').weeks));
  const ex = (wi, di, ei) => p.evaluate(([wi, di, ei]) => { const e = Store.get().programs.find(x => x.athleteId === 'demo-a2').weeks[wi].days[di].exercises[ei]; return e ? gridCellText({ sets: e.sets.filter(s => !s.extra) }) : null; }, [wi, di, ei]);
  const shape = await p.evaluate(() => {
    const n = Store.get().programs.find(x => x.athleteId === 'demo-a2').weeks.length;
    const groups = [...document.querySelectorAll('#programArea .bs-t th.bs-wk')].map(th => th.textContent.replace(/\s+/g, ' ')); /* a week past the edge is hidden whole since 7188095: its head still says its week */
    const subs = [...document.querySelectorAll('#programArea .bs-t .bs-h2 th')].map(th => th.innerText);
    const multi = [...document.querySelectorAll('#programArea .bs-t td.bs-c')].filter(td => td.querySelectorAll('input').length !== 1).length;
    const vals = [...document.querySelectorAll('#programArea .bs-t input.dp-cell')].filter(i => /\n/.test(i.value)).length;
    const sizes = new Set([...document.querySelectorAll('#programArea .bs-t input.dp-cell')].map(i => getComputedStyle(i).fontSize));
    const right = [...document.querySelectorAll('#programArea .bs-t input.dp-cell')].every(i => getComputedStyle(i).textAlign === 'right');
    const rowsLines = document.querySelectorAll('#programArea .bs-t tr.bs-row').length;
    return { n, groups, subs: subs.slice(0, 5), multi, vals, sizes: [...sizes], right, rowsLines, now: groups.filter(g => /Now/.test(g)).length };
  });
  ok('Block sheet: a group a week, each headed "Week n · date", the current week saying Now', shape.groups.length === shape.n && shape.groups.every((g, i) => g.startsWith('Week ' + (i + 1))) && shape.now === 1, JSON.stringify(shape.groups));
  ok('Block sheet: Sets · Reps · RPE or % · Load under each week (Lifted beside a trained week)', shape.subs.slice(0, 4).join('|') === 'Sets|Reps|RPE or %|Load', shape.subs.join('|'));
  ok('Block sheet: one value a cell (one input a cell, no paragraphs), one size, numbers to the right', !shape.multi && !shape.vals && shape.sizes.length === 1 && shape.right, JSON.stringify(shape));
  const exRows = await p.evaluate(() => document.querySelectorAll('#programArea .bs-t th.bs-ex .bs-ex-n').length);
  ok('Block sheet: a row a set line, as the Week sheet (more rows than exercises)', shape.rowsLines > exRows, shape.rowsLines + ' rows, ' + exRows + ' exercises');
  // lifted: beside the week trained only, in words
  const lifted = await p.evaluate(() => ({ cols: [...document.querySelectorAll('#programArea .bs-h2 th.c-lift')].length, words: [...document.querySelectorAll('#programArea td.bs-lift .bs-lift-w')].map(x => x.innerText), trained: Store.get().programs.find(x => x.athleteId === 'demo-a2').weeks.map(w => w.days.some(d => d.exercises.some(e => e.sets.some(s => s.completed || s.skipped)))) }));
  ok('Lifted: a column only beside the weeks already trained', lifted.cols === lifted.trained.filter(Boolean).length && lifted.cols >= 1, JSON.stringify(lifted.trained));
  ok('Lifted: the verdict in words (As written, Harder +0.5…), no legend needed', lifted.words.length > 0 && lifted.words.every(w => /^(As written|Harder \+[\d.]+|Easier −[\d.]+|Load changed|Part done|Missed|Skipped|Not logged)$/.test(w)), lifted.words.join(', '));
  await p.click('#programArea .bs-ltog'); await p.waitForTimeout(300);
  ok('Lifted: Hide lifted takes the column away, remembered', await p.evaluate(() => !document.querySelector('#programArea .bs-h2 th.c-lift') && localStorage.getItem('powa-bs-lifted') === 'off'));
  await p.click('#programArea .bs-ltog'); await p.waitForTimeout(300);
  // keys: the week to write (week 2) is open, not lifted
  const cell = (r, wk, col) => `#programArea .bs-t tr.bs-row:nth-of-type(${r}) input.dp-cell[data-wk="${wk}"][data-col="${col}"]`;
  const first = await p.evaluate(() => { const i = [...document.querySelectorAll('#programArea .bs-t input.dp-cell[data-wk="1"][data-col="n"]')].find(x => !x.readOnly && !x.classList.contains('is-missing')); return i.getAttribute('data-k'); });
  const sel = `#programArea input.dp-cell[data-k="${first}"]`;
  const w0 = await W();
  await p.click(sel); await p.keyboard.type('4'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok('Block keys: type a value, Enter writes it (the sets of that line)', /^4x/.test(await ex(1, 0, 0)), await ex(1, 0, 0));
  ok('Block keys: Enter moves down the column', await p.evaluate(() => { const a = document.activeElement; return a && a.matches('input.dp-cell[data-col="n"][data-wk="1"]'); }));
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
  ok('Block keys: → moves to the next cell (Reps)', await p.evaluate(() => document.activeElement.matches('input.dp-cell[data-col="r"][data-wk="1"]')));
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
  ok('Block keys: → past Load goes on into the next week', await p.evaluate(() => document.activeElement.matches('input.dp-cell[data-col="n"][data-wk="2"]')));
  await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(80);
  ok('Block keys: Shift+Tab goes back', await p.evaluate(() => document.activeElement.matches('input.dp-cell[data-col="l"][data-wk="1"]')));
  await p.keyboard.type('xyz'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok('Block keys: a value that doesn\'t read stays, marked, and says why', await p.evaluate(() => { const a = document.activeElement; return a && a.classList.contains('is-bad') && a.value === 'xyz'; }));
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  const uN = await p.evaluate(() => [(_dk.pbUndo || []).map(u => u.label).join(','), document.activeElement.className]);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await p.waitForTimeout(300);
  const wz = await W(); let di = 0; while (di < wz.length && wz[di] === w0[di]) di++;
  ok('Block keys: ⌘Z undoes the last write', wz === w0, JSON.stringify(uN) + ' ' + w0.slice(di - 60, di + 40) + ' ≠ ' + wz.slice(di - 60, di + 40));
  // a range, copy, paste a block of cells from Sheets
  await p.click(sel); await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowDown'); await p.waitForTimeout(100);
  ok('Block keys: Shift + arrows pick a range (2 × 2)', await p.evaluate(() => document.querySelectorAll('#programArea .bs input.dp-cell.is-in').length === 4));
  await p.evaluate(() => navigator.clipboard && navigator.clipboard.writeText ? 0 : 0);
  await p.keyboard.press('Escape');
  await p.click(sel);
  await p.evaluate((k) => { const i = document.querySelector(`#programArea input.dp-cell[data-k="${k}"]`); const dt = new DataTransfer(); dt.setData('text/plain', '2\t6\n4\t8'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, first);
  await p.waitForTimeout(500);
  const pasted = await p.evaluate(() => { const pr = Store.get().programs.find(x => x.athleteId === 'demo-a2'); const e = pr.weeks[1].days[0].exercises[0]; return gridCellText({ sets: e.sets.filter(s => !s.extra) }); });
  ok('Block keys: a block of cells pasted from Sheets fills Sets and Reps of two lines', /^2x6/.test(pasted) && /4x8/.test(pasted), pasted);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await p.waitForTimeout(300);
  ok('Block keys: the paste is one undo', (await W()) === w0);
  // fill right, and Progress +2.5 kg a week, from a Load cell
  const ld = await p.evaluate(() => { const i = [...document.querySelectorAll('#programArea .bs-t input.dp-cell[data-wk="0"][data-col="l"]')].find(x => /^\d/.test(x.value) && !x.closest('td').classList.contains('is-missing')); return i ? { k: i.getAttribute('data-k'), v: i.value, row: i.closest('tr').rowIndex } : null; });
  const loadsOf = (row) => p.evaluate((row) => { const tr = document.querySelector('#programArea .bs-t').rows[row]; return [...tr.querySelectorAll('input.dp-cell[data-col="l"]')].map(i => i.value); }, ld.row);
  // week 1 is lifted (read-only): fill from week 2's load of the same line instead
  const ld2 = await p.evaluate((row) => { const tr = document.querySelector('#programArea .bs-t').rows[row]; const i = tr.querySelector('input.dp-cell[data-col="l"][data-wk="1"]'); return { k: i.getAttribute('data-k'), v: i.value }; }, ld.row);
  await p.click(`#programArea input.dp-cell[data-k="${ld2.k}"]`);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+r' : 'Control+r'); await p.waitForTimeout(500);
  const fr = await loadsOf(ld.row);
  ok('Block: ⌘R fills the load right into the weeks after', fr[2] === ld2.v, JSON.stringify([ld2.v, fr]));
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await p.waitForTimeout(300);
  await p.click(`#programArea input.dp-cell[data-k="${ld2.k}"]`);
  await p.click('#programArea .bs-bar button:has-text("Progress")'); await p.waitForTimeout(200);
  await p.click('.dk-menu :text("+2.5 kg a week")'); await p.waitForTimeout(500);
  const pg = await loadsOf(ld.row);
  ok('Block: Progress +2.5 kg a week from a load', Number(pg[2]) === Number(ld2.v) + 2.5, JSON.stringify([ld2.v, pg]));
  const uP = await p.evaluate(() => [(_dk.pbUndo || []).map(u => u.label).join(','), document.activeElement.tagName + '.' + document.activeElement.className]);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await p.waitForTimeout(300);
  const wp = await W(); let dp = 0; while (dp < wp.length && wp[dp] === w0[dp]) dp++;
  ok('Block: the progress is one undo', wp === w0, JSON.stringify(uP) + ' ' + w0.slice(dp - 60, dp + 40) + ' ≠ ' + wp.slice(dp - 60, dp + 40));
  ok('Block keys: no page errors', !p.errs.length, p.errs.join(' | '));
  await shot(p, 'block-1440');
  await p.context().close();
}
// every set field survives a Block edit; a line a week doesn't have is written from the nearest week; an 8-week block
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  const r = await p.evaluate(async () => {
    const pr = Store.get().programs.find(x => x.athleteId === 'demo-a1');
    // a set carrying every field, in week 3's first exercise (not lifted)
    Store.update(s => { const p = s.programs.find(x => x.athleteId === 'demo-a1'); const e = p.weeks[2].days[0].exercises[0]; e.sets = [{ id: 'fx1', weight: 150, weightHi: 155, reps: 5, rpe: 7, rpeHi: 8, tempo: '3-1-0', pause: 2, pauseAt: 'bottom', acc: 'bands', accTxt: 'light', cx: { Bar: 'SSB' } }]; });
    deskSetPbView('progress'); DeskProgram.openLifter('demo-a1');
    await new Promise(r => setTimeout(r, 400));
    const i = [...document.querySelectorAll('#programArea .bs-t input.dp-cell[data-wk="2"][data-col="r"]')][0];
    i.focus(); i.value = '6'; i._commit('nav');
    await new Promise(r => setTimeout(r, 300));
    const s0 = Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[2].days[0].exercises[0].sets[0];
    return { s0, note: !!document.querySelector('#programArea .bs-t td.bs-c.c-l.has-note .bs-note') };
  });
  const s0 = r.s0;
  ok('Block round-trip: every set field survives a cell edit (rpeHi, weightHi, tempo, pause, bands, the coach\'s own column)', s0.reps === 6 && s0.rpeHi === 8 && s0.weightHi === 155 && s0.tempo === '3-1-0' && s0.pause === 2 && s0.pauseAt === 'bottom' && s0.acc === 'bands' && s0.accTxt === 'light' && s0.cx && s0.cx.Bar === 'SSB', JSON.stringify(s0));
  ok('Block: a line\'s notes are a mark in its Load cell (never dropped)', r.note);
  // a missing line: type into it
  const miss = await p.evaluate(async () => {
    Store.update(s => { const p = s.programs.find(x => x.athleteId === 'demo-a1'); p.weeks[2].days[0].exercises.splice(1, 1); });
    DeskProgram.openLifter('demo-a1'); await new Promise(r => setTimeout(r, 400));
    const i = document.querySelector('#programArea .bs-t td.is-missing input.dp-cell[data-wk="2"][data-col="n"]');
    if (!i) return null;
    const cnt = () => Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks[2].days[0].exercises.reduce((n, e) => n + e.sets.length, 0);
    const before = cnt(), k = i.getAttribute('data-k');
    i.focus(); i.value = '3'; i._commit();
    await new Promise(r => setTimeout(r, 300));
    return { before, after: cnt(), still: !!document.querySelector('#programArea input.dp-cell[data-k="' + k + '"]') };
  });
  ok('Block: a line a week doesn\'t have is an empty cell that writes it (3 sets written, the cell no longer empty)', miss && miss.after === miss.before + 3 && !miss.still, JSON.stringify(miss));
  // 8 weeks: scrolls sideways cleanly, the Exercise column and heads stay
  const big = await p.evaluate(async () => {
    Store.update(s => { const p = s.programs.find(x => x.athleteId === 'demo-a1'); while (p.weeks.length < 9) { const c = JSON.parse(JSON.stringify(p.weeks[p.weeks.length - 1])); c.number = p.weeks.length + 1; c.days.forEach(d => d.exercises.forEach(e => { e.id = uid('ex'); e.sets.forEach(x => { x.id = uid('set'); delete x.completed; delete x.completedAt; delete x.skipped; }); })); p.weeks.push(c); } });
    DeskProgram.openLifter('demo-a1'); await new Promise(r => setTimeout(r, 500));
    const sc = document.querySelector('#programArea .bs-scroll');
    sc.scrollLeft = sc.scrollWidth; await new Promise(r => setTimeout(r, 100));
    const ex = document.querySelector('#programArea .bs-t th.bs-ex'), sr = sc.getBoundingClientRect(), er = ex.getBoundingClientRect();
    return { groups: document.querySelectorAll('#programArea .bs-t th.bs-wk').length, scrolls: sc.scrollWidth > sc.clientWidth, exStays: Math.abs(er.left - sr.left) < 2, solid: true,   /* 17 Dec: the frozen column sits on the card's glass; what would pass beneath it is hidden (programs-states checks it) */ pageSide: document.getElementById('programArea').scrollWidth - document.getElementById('programArea').clientWidth };
  });
  ok('8-week block: every week a group, the sheet scrolls sideways in its own box, the Exercise column stays put and solid, the page itself never scrolls sideways', big.groups >= 9 && big.scrolls && big.exStays && big.solid && big.pageSide <= 0, JSON.stringify(big));
  await shot(p, 'block-9wk-1440');
  ok('Block round-trip: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3c. the place is kept: Teams, Templates, the rail, back and forward ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => { deskSetPbView('progress'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(500);
  await p.click('#programArea .dp-phead .dp-wk[data-wi="2"]'); await p.waitForTimeout(300);
  const here = () => p.evaluate(() => ({ s: _dk.screen, aid: document.getElementById('progAthlete').value, ed: !!document.querySelector('#programArea .dp-phead'), over: !!document.querySelector('#programArea .po'), wi: (_dk.pbWk || {}).wi, view: deskPbView(), hash: location.hash, tpl: _dk.pbMode === 'templates' }));
  const a0 = await here();
  await p.click('#dkPbList .pg-sw-b[data-sec="teams"]'); await p.waitForTimeout(500);
  ok('switch: Teams opens Teams', (await here()).s === 'teams');
  await p.click('#deskTeams .pg-sw-b[data-sec="lifters"]'); await p.waitForTimeout(500);
  const a1 = await here();
  ok('place: Teams then Lifters comes back to the same lifter, view and week', a1.s === 'programs' && a1.ed && a1.aid === 'demo-a1' && a1.wi === a0.wi && a1.view === 'progress', JSON.stringify([a0, a1]));
  await p.click('#dkPbList .pg-sw-b[data-sec="templates"]'); await p.waitForTimeout(500);
  const t1 = await here();
  ok('switch: Templates shows the templates', t1.over && /section=templates/.test(t1.hash), JSON.stringify(t1));
  await p.click('#programArea .pg-sw-b[data-sec="lifters"]'); await p.waitForTimeout(500);
  const a2 = await here();
  ok('place: Templates then Lifters comes back to the lifter', a2.ed && a2.aid === 'demo-a1' && a2.wi === a0.wi, JSON.stringify(a2));
  await p.evaluate(() => deskGo('roster')); await p.waitForTimeout(400);
  await p.click('.dk-rail [data-screen="programs"], .dk-rail .dk-ri[data-k="programs"], .dk-rail button[aria-label="Programs"]').catch(() => p.evaluate(() => deskGo('programs')));
  await p.waitForTimeout(500);
  const a3 = await here();
  ok('place: away on Lifters, back on the rail: the same lifter and week', a3.s === 'programs' && a3.ed && a3.aid === 'demo-a1' && a3.wi === a0.wi, JSON.stringify(a3));
  ok('place: the address says the lifter', /#programs\?lifter=demo-a1/.test(a3.hash), a3.hash);
  // the list: its scroll and order kept
  await p.click('#programArea .dp-phead .dp-back'); await p.waitForTimeout(400);
  ok('‹ Programs goes to the list', (await here()).over);
  await p.click('#programArea .po-sort-b:has-text("A to Z")'); await p.waitForTimeout(300);
  await p.evaluate(() => { document.getElementById('programArea').scrollTop = 500; }); await p.waitForTimeout(100);
  const sc0 = await p.evaluate(() => document.getElementById('programArea').scrollTop);
  // (a script click: a pointer click would scroll the switch into view first, which is the scroll this checks)
  await p.evaluate(() => document.querySelector('#programArea .pg-sw-b[data-sec="teams"]').click()); await p.waitForTimeout(400);
  await p.click('#deskTeams .pg-sw-b[data-sec="lifters"]'); await p.waitForTimeout(600);
  const sc1 = await p.evaluate(() => ({ top: document.getElementById('programArea').scrollTop, az: !!document.querySelector('.po-g[data-group="all"]') }));
  ok('place: the list comes back scrolled where it was, in the order picked', sc1.az && Math.abs(sc1.top - sc0) <= 2 && sc0 > 100, JSON.stringify([sc0, sc1]));
  // back and forward follow the address
  await p.click('#programArea .po-g[data-group="all"] .po-row >> nth=0 >> .po-card'); await p.waitForTimeout(400);
  const o1 = await here();
  await p.goBack(); await p.waitForTimeout(600);
  const b1 = await here();
  ok('back: from a lifter to the list', o1.ed && b1.over && b1.s === 'programs', JSON.stringify([o1.hash, b1.hash]));
  await p.goForward(); await p.waitForTimeout(600);
  const f1 = await here();
  ok('forward: the same lifter again', f1.ed && f1.aid === o1.aid, JSON.stringify([f1.hash, f1.aid]));
  await p.goBack(); await p.waitForTimeout(400); await p.goBack(); await p.waitForTimeout(600);
  ok('back again: the screen before (Teams)', (await here()).s === 'teams');
  ok('place: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
  // a link to a lifter's block opens it
  const q = await page('coach.html?demo=1#programs?lifter=demo-a1');
  ok('the address #programs?lifter=… opens that lifter', await q.evaluate(() => document.getElementById('progAthlete').value === 'demo-a1' && !!document.querySelector('#programArea .dp-phead')));
  await q.context().close();
}

// ---------- 3d. one finder: a lifter, a template, a team; the switch in one look; one wording ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.keyboard.press('/'); await p.waitForTimeout(150);
  ok('/ focuses the finder', await p.evaluate(() => document.activeElement && document.activeElement.closest('.pg-find') !== null));
  await p.keyboard.type('arj'); await p.waitForTimeout(200);
  const r1 = await p.evaluate(() => [...document.querySelectorAll('.pg-res:not([hidden]) .pg-ro')].map(o => o.innerText.replace(/\n/g, ' | ')));
  ok('finder: a lifter, said as one', /Arjun Mehta \| Lifter/.test(r1[0] || ''), r1.join(' // '));
  await shot(p, 'finder-open-1440');
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok('finder: Enter opens their block', await p.evaluate(() => document.getElementById('progAthlete').value === 'demo-a1' && !!document.querySelector('#programArea .dp-phead')));
  const tplName = await p.evaluate(() => (Store.get().programTemplates[0] || {}).name || '');
  await p.click('#dkPbList .pg-find input'); await p.keyboard.type(tplName.slice(0, 6)); await p.waitForTimeout(200);
  const r2 = await p.evaluate(() => [...document.querySelectorAll('.pg-res:not([hidden]) .pg-ro')].map(o => o.innerText.replace(/\n/g, ' | ')));
  ok('finder: a template, said as one', r2.some(x => x.includes(tplName) && /Template/.test(x)), r2.join(' // '));
  const ti = r2.findIndex(x => /Template/.test(x));
  for (let i = 0; i < ti; i++) await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok('finder: ↓ and Enter open the template', await p.evaluate(() => _dk.pbMode === 'templates' && /tpl=/.test(location.hash)));
  await p.click('#dkPbList .pg-find input'); await p.keyboard.type('meet te'); await p.waitForTimeout(200);
  const r3 = await p.evaluate(() => [...document.querySelectorAll('.pg-res:not([hidden]) .pg-ro')].map(o => o.innerText.replace(/\n/g, ' | ')));
  ok('finder: a team, said as one', r3.some(x => /Meet team \| Team/.test(x)), r3.join(' // '));
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  ok('finder: Enter on a team opens Teams', await p.evaluate(() => _dk.screen === 'teams'));
  await p.keyboard.press('Escape');
  // the switch: one look in its three places
  const sw = async (sel) => p.evaluate((sel) => { const n = document.querySelector(sel); if (!n) return null; const b = n.querySelector('.pg-sw-b.on'); const c = getComputedStyle(b); return { words: [...n.querySelectorAll('.pg-sw-b')].map(x => x.childNodes[0].textContent).join('|'), fs: c.fontSize, fw: c.fontWeight, bg: c.backgroundColor, line: getComputedStyle(b, '::after').height }; }, sel);
  const sT = await sw('#deskTeams .pg-sw');
  await p.click('#deskTeams .pg-sw-b[data-sec="lifters"]'); await p.waitForTimeout(400);
  await p.evaluate(() => DeskProgram.openLifter('demo-a1')); await p.waitForTimeout(400);
  const sB = await sw('#dkPbList .pg-sw');
  await p.evaluate(() => DeskProgram.toList()); await p.waitForTimeout(400);
  const sO = await sw('#programArea .po > .pg-sw');
  ok('the switch: the same words and look on the list, beside the builder and on Teams', [sT, sB, sO].every(x => x && x.words === 'Lifters|Teams|Templates' && x.fs === sO.fs && x.fw === sO.fw && x.bg === 'rgba(0, 0, 0, 0)' && x.line === '2px'), JSON.stringify([sT, sB, sO]));
  // one wording per state: Callum's block
  const cw = await p.evaluate(() => {
    const row = [...document.querySelectorAll('#programArea .po-row')].find(r => /Callum/.test(r.innerText));
    DeskProgram.openLifter(Store.get().athletes.find(a => /Callum/.test(a.name)).id);
    const li = [...document.querySelectorAll('#dkPbList .dp-lrow')].find(r => /Callum/.test(r.innerText));
    return { list: row ? row.querySelector('.po-out').innerText : '', side: li ? (li.querySelector('.dp-lstat, .dp-lline') || {}).innerText : '' };
  });
  ok('one wording: Callum\'s block reads the same on the list and beside the builder', !!cw.list && cw.list === cw.side, JSON.stringify(cw));
  // everyone reachable from the first screen
  await p.evaluate(() => DeskProgram.toList()); await p.waitForTimeout(300);
  await p.click('#programArea .po-sort-b:has-text("A to Z")'); await p.waitForTimeout(300);
  const az = await p.evaluate(() => { const n = [...document.querySelectorAll('.po-g[data-group="all"] .po-t')].map(x => x.innerText); const me = _dkCoachMeId(); return { n, want: Store.get().athletes.filter(a => a.coachId === me).length }; });
  ok('Everyone, A to Z: every lifter, in name order', az.n.length === az.want && az.n.every((x, i) => i === 0 || az.n[i - 1].localeCompare(x) <= 0), az.n.length + ' of ' + az.want);
  ok('finder and switch: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3e. the sheet gets the window (16 Dec): measured at 1000 × 650 and 1440 × 900 ----------
// (18 Dec, 7188095: a block's name sits on the title line every other screen has, 10 px lower: 172/190 → 192/200)
for (const [w, h, maxY] of [[1000, 650, 192], [1440, 900, 200]]) for (const scheme of ['dark', 'light']) {
  const p = await page('coach.html?demo=1#programs', { w, h, scheme });
  await toPrograms(p);
  await p.evaluate(() => { localStorage.removeItem('powa-bs-lifted'); deskSetPbView('progress'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(700);
  const m = await p.evaluate(() => {
    const sc = document.querySelector('#programArea .bs-scroll'), first = document.querySelector('#programArea .bs-t tr.bs-row'), area = document.getElementById('programArea');
    const sb = sc.getBoundingClientRect();
    const rows = [...document.querySelectorAll('#programArea .bs-t tr.bs-row')].filter(r => { const b = r.getBoundingClientRect(); return b.top >= sb.top && b.bottom <= sb.bottom + 1; }).length;
    return { first: Math.round(first.getBoundingClientRect().top), bottom: Math.round(sb.bottom), win: innerHeight, rows, areaScrolls: getComputedStyle(area).overflowY !== 'hidden', both: getComputedStyle(sc).overflow, hint: !!document.querySelector('#programArea .bs-hint'), help: !!document.querySelector('#programArea .bs-help') };
  });
  ok(`${w} ${scheme}: the first row of the Block starts by ${maxY} px`, m.first <= maxY, JSON.stringify(m));
  ok(`${w} ${scheme}: the grid fills the window to its foot (within 16 px) and scrolls inside itself; the page doesn't`, m.win - m.bottom <= 16 && !m.areaScrolls && /auto/.test(m.both), JSON.stringify(m));
  ok(`${w} ${scheme}: every row of Arjun's block in view (9)`, m.rows >= 9, String(m.rows));
  ok(`${w} ${scheme}: the sheet's hint is a ? tooltip, not a line`, !m.hint && m.help);
  // the two compact rows: nothing collides, nothing cut
  const c = await p.evaluate(() => {
    const vis = (x) => x && x.offsetParent && x.getBoundingClientRect().width > 0;
    const parts = [...document.querySelectorAll('#programArea .dp-head-a .dp-name, #programArea .dp-head-a .dp-facts > *, #programArea .dp-head-a .dp-tools > *, #programArea .dp-head-a .dp-tbl > *, #programArea .dp-head-b .dp-weeks, #programArea .dp-head-b .dp-vseg, #programArea .dp-head-b .dp-vtools .bs-bar > *, #programArea .dp-head-b .dp-vtools .dp-wbar > *')].filter(vis).filter(x => !x.classList.contains('dp-tbl') && !x.classList.contains('dp-nav'));
    const hits = [];
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue; const a = parts[i].getBoundingClientRect(), b = parts[j].getBoundingClientRect(); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((parts[i].className || parts[i].tagName) + ' × ' + (parts[j].className || parts[j].tagName)); }
    const cut = [...document.querySelectorAll('#programArea .dp-phead .dp-name, #programArea .dp-phead .dp-maxes, #programArea .dp-phead .dp-wk, #programArea .dp-phead .dk-btn, #programArea .dp-phead .dk-seg-btn, #programArea .dp-phead .bs-tool')].filter(vis).filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.className + ':' + x.innerText.slice(0, 20));
    const strip = document.querySelector('#programArea .dp-phead .dp-wks'), sb = strip.getBoundingClientRect();
    const wkcut = [...document.querySelectorAll('#programArea .dp-phead .dp-weeks > *, #programArea .dp-phead .dp-wks .dp-wk')].filter(vis).filter(x => { const r = x.getBoundingClientRect(), wb = document.querySelector('#programArea .dp-phead .dp-weeks').getBoundingClientRect(); return r.left < wb.left - 1 || r.right > wb.right + 1; }).length;
    return { hits, cut, wkcut };
  });
  ok(`${w} ${scheme}: the lifter row and the weeks row: nothing collides, nothing cut off`, !c.hits.length && !c.cut.length && !c.wkcut, JSON.stringify(c));
  if (w === 1000 && scheme === 'dark') await shot(p, 'compact-block-1000');
  // the Week, the same compact chrome
  await p.click('#programArea .dp-phead .dp-vseg .dk-seg-btn:has-text("Week")'); await p.waitForTimeout(500);
  const wk = await p.evaluate(() => ({ first: Math.round(document.querySelector('#programArea .dp-week .dp-line').getBoundingClientRect().top), tools: !!document.querySelector('#programArea .dp-head-b .dp-vtools .dp-rebuild') }));
  ok(`${w} ${scheme}: the Week: its tools in the weeks row, its first row by ${maxY} px`, wk.tools && wk.first <= maxY, JSON.stringify(wk));
  ok(`${w} ${scheme}: compact: no page errors`, !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// full screen: on, off, remembered, F
{
  const p = await page('coach.html?demo=1#programs', { w: 1000, h: 650 });
  await toPrograms(p);
  await p.evaluate(() => { deskSetPbView('progress'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(500);
  await p.click('#programArea .dp-phead .dp-fsbtn'); await p.waitForTimeout(300);
  const f1 = await p.evaluate(() => { const sc = document.querySelector('#programArea .bs-scroll'); return { on: document.documentElement.classList.contains('pb-full'), rail: getComputedStyle(document.querySelector('.dk-rail')).display, row: getComputedStyle(document.querySelector('#programArea .dp-head-a')).display, exit: !!document.querySelector('#programArea .dp-fsexit').offsetParent, name: (document.querySelector('#programArea .dp-fsname') || {}).innerText, first: Math.round(document.querySelector('#programArea .bs-t tr.bs-row').getBoundingClientRect().top), bottom: Math.round(sc.getBoundingClientRect().bottom) }; });
  ok('full screen: the rail and the lifter row go, one thin bar (who · weeks · Exit), the sheet higher and to the foot', f1.on && f1.rail === 'none' && f1.row === 'none' && f1.exit && /Arjun/.test(f1.name) && f1.first < 140 && 650 - f1.bottom <= 16, JSON.stringify(f1));
  await shot(p, 'fullscreen-1000');
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1500);
  await p.evaluate(() => { deskGo('programs'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(500);
  ok('full screen: remembered for this coach', await p.evaluate(() => document.documentElement.classList.contains('pb-full')));
  await p.keyboard.press('f'); await p.waitForTimeout(300);
  ok('full screen: F turns it off', await p.evaluate(() => !document.documentElement.classList.contains('pb-full') && !localStorage.getItem(Object.keys(localStorage).find(k => /^powa-pb-full/.test(k)) || 'x')));
  await p.keyboard.press('f'); await p.waitForTimeout(300);
  await p.click('#programArea .dp-fsexit'); await p.waitForTimeout(300);
  ok('full screen: Exit turns it off', await p.evaluate(() => !document.documentElement.classList.contains('pb-full')));
  await p.keyboard.press('f'); await p.waitForTimeout(200);
  await p.evaluate(() => DeskProgram.toList()); await p.waitForTimeout(300);
  ok('full screen: never on the list (or another screen)', await p.evaluate(() => !document.documentElement.classList.contains('pb-full')));
  ok('full screen: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// every entry that opens a program in the Block draws the sheet; no paragraph cell anywhere
{
  const OLD = '.bg-c, .bg-ln, .bg-t, .dk-bx, .dk-bxv.is-ro, textarea.bg-in';
  const check = async (p, what) => {
    const r = await p.evaluate((OLD) => ({ old: document.querySelectorAll(OLD).length, sheet: !!document.querySelector('#programArea .bs-t, .bs-ro .bs-t, .bs .bs-t') }), OLD);
    ok('entry "' + what + '": the Block sheet, no paragraph cell', !r.old && r.sheet, JSON.stringify(r));
  };
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  // A template opens as Teams' sheet since 461ef62 (18 Dec): one week at a time, read-only, a tab per week.
  const checkTpl = async (what) => {
    const r = await p.evaluate((OLD) => ({ old: document.querySelectorAll(OLD).length, rows: document.querySelectorAll('#programArea .dp-week.is-sheet.is-ro .dp-ex').length, tabs: document.querySelectorAll('#programArea .dp-wks .dp-wk').length, edits: document.querySelectorAll('#programArea .dp-week input:not([readonly]):not([disabled])').length }), OLD);
    ok('entry "' + what + '": its week as the Teams\' sheet, read-only, a tab per week, no paragraph cell', !r.old && r.rows >= 3 && r.tabs >= 3 && !r.edits, JSON.stringify(r));
  };
  await p.evaluate(() => { deskSetPbView('progress'); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(500);
  await check(p, 'a lifter\'s block');
  await p.evaluate(() => { const id = Store.get().athletes.find(a => a.name === 'Hannah Berg').id; DeskProgram.forLifter(id); document.getElementById('progAthlete').value = id; dkBlankBlock(id); }); await p.waitForTimeout(500);
  await check(p, 'a new block from scratch');
  await p.evaluate(() => { const inv = (Store.get().invites || []).find(i => /DEMO42/.test(i.code)); openInviteProgram(inv ? inv.code : 'DEMO42'); }); await p.waitForTimeout(500);
  await check(p, 'an invited lifter\'s waiting program');
  await p.evaluate(() => DeskProgram.go('templates')); await p.waitForTimeout(300);
  await p.click('.po-g[data-group="mine"] .po-row >> nth=0 >> .po-card'); await p.waitForTimeout(500);
  await checkTpl('a template');
  await p.evaluate(() => DeskProgram.toList()); await p.waitForTimeout(300);
  await p.click('.po-g[data-group="starters"] .po-row >> nth=0 >> .po-act'); await p.waitForTimeout(500);
  await checkTpl('a starter program made yours');
  await p.evaluate(() => { DeskProgram.go('lifters'); DeskProgram.openLifter(Store.get().athletes.find(a => /Callum/.test(a.name)).id); }); await p.waitForTimeout(500);
  await check(p, 'a block that is done (the next block to write)');
  ok('entries: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3f. fifth pass (16 Dec): the head row, a first block written as a coach, the list's words ----------
{
  const p = await page('coach.html?demo=1#programs', { w: 1000, h: 650 });
  await toPrograms(p);
  // 11-14: the list
  const L = await p.evaluate(() => {
    const sum = document.querySelector('#programArea .po-sum'), parts = [...sum.querySelectorAll('.po-sum-p')];
    const sarah = [...document.querySelectorAll('.po-row')].find(r => /Sarah/.test(r.innerText));
    const hannah = [...document.querySelectorAll('.po-row')].find(r => /Hannah/.test(r.innerText));
    const seg = document.querySelector('.po-strip i');
    return { partsNowrap: parts.length > 1 && parts.every(x => getComputedStyle(x).whiteSpace === 'nowrap'), group: (document.querySelector('.po-g[data-group="due"] .po-gt') || {}).innerText,
      sarahNext: sarah && sarah.querySelector('.po-nx').innerText, sarahAct: sarah && sarah.querySelector('.po-act').innerText,
      hannahCells: hannah ? [...hannah.querySelectorAll('.po-tw, .po-out')].map(x => x.innerText) : null,
      segTitle: seg && seg.title, segKinds: [...new Set([...document.querySelectorAll('.po-strip i')].map(i => i.className))], blank: [...document.querySelectorAll('.po-row :is(.po-tw, .po-out)')].filter(c => !c.innerText.trim()).length };
  });
  ok('11. the list\'s head line breaks only at a "·"', L.partsNowrap);
  ok('12. each week of the strip says itself in words', /^Week \d+: (lifted|this week|written|a draft|not written)/.test(L.segTitle || ''), L.segTitle);
  ok('13. one thing per row: Sarah (suggestions to take) is under "Needs you" and her Next week says the suggestions, not "Written"', /^Needs you/.test(L.group) && /suggestion/.test(L.sarahNext) && /suggestion/.test(L.sarahAct), JSON.stringify([L.group, L.sarahNext, L.sarahAct]));
  // 61f87d7 (18 Dec) turned this round: an empty cell is a quiet "–", never blank.
  ok('14. an empty cell reads "–": Hannah\'s, and no cell of the list is blank', L.hannahCells && L.hannahCells.length === 2 && L.hannahCells.every(t => t === '–') && L.blank === 0, JSON.stringify([L.hannahCells, L.blank]));
  // 10, 4, 9: a block opened from the list; then Hannah's empty one
  await p.evaluate(() => deskSetPbView('progress'));
  await p.click('.po-g[data-group="due"] .po-row:has-text("Marcus") >> .po-act'); await p.waitForTimeout(600);
  const listHash = await p.evaluate(() => location.hash);
  await p.evaluate(() => DeskProgram.toList()); await p.waitForTimeout(400);
  // Hannah is on a team with nothing pushed (61f87d7, 18 Dec): her action is Push, to the team, not a block by hand.
  const hAct = await p.evaluate(() => [...document.querySelectorAll('.po-g[data-group="due"] .po-row')].find(r => /Hannah/.test(r.innerText)).querySelector('.po-act').innerText.trim());
  await p.click('.po-g[data-group="due"] .po-row:has-text("Hannah") >> .po-act'); await p.waitForTimeout(600);
  ok('10. a lifter waiting on a team\'s push: her action is Push and goes to the team', hAct === 'Push' && /^#teams/.test(await p.evaluate(() => location.hash)), hAct);
  await p.evaluate(() => Promise.all([...document.querySelectorAll('.dk-modal-actions button, .tf-modal button')].filter(b => /^(Cancel|Close|Not now)$/.test(b.innerText.trim())).map(b => b.click())));
  await p.waitForTimeout(200);
  await p.evaluate(() => { deskGo('programs'); DeskProgram.go('lifters'); DeskProgram.openLifter(Store.get().athletes.find(a => a.name === 'Hannah Berg').id); }); await p.waitForTimeout(700);
  const E1 = await p.evaluate(() => ({ hash: location.hash, start: [...document.querySelectorAll('#programArea .bs-start .bs-start-b, #programArea .bs-start .bs-start-type')].map(b => b.innerText), ik: ([...document.querySelectorAll('#programArea .bs-start-ik')].find(x => /intake/i.test(x.innerText)) || {}).innerText || '', cta: (document.querySelector('#programArea .dp-cta') || {}).innerText, ctaOff: (document.querySelector('#programArea .dp-cta') || {}).getAttribute && document.querySelector('#programArea .dp-cta').getAttribute('aria-disabled'), intake: !!document.querySelector('#programArea .dp-phead .dp-intake') }));
  ok('10. opening a lifter from the list\'s action sets the address', /#programs\?lifter=/.test(listHash), listHash);
  ok('4. an empty block offers the ways to start in the sheet: a template, another lifter\'s block, bring one in, a goal, or write it here', E1.start.length >= 4 && /template/i.test(E1.start[0]) && /Copy/.test(E1.start[1]) && /Bring/.test(E1.start[2]) && E1.start.some(t => /write a block here/.test(t)), JSON.stringify(E1.start));
  ok('5. the intake shows with the ways to start, and stays in the lifter row', /days a week/.test(E1.ik) && !/object/.test(E1.ik) && E1.intake, E1.ik);
  ok('9. the crimson on a block never sent says what happens: "Send to Hannah", waiting (off) while nothing is written', E1.cta === 'Send to Hannah' && E1.ctaOff === 'true', JSON.stringify([E1.cta, E1.ctaOff]));
  await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"], .dk-menu button')].map(x => x.innerText.replace(/\n/g, ' / ')));
  ok('4. From a template lists your templates and the starters, with their weeks and days (against the intake)', menu.some(m => /3-Week Strength Block/.test(m) && /intake: 4/.test(m)) && menu.some(m => /First 8 weeks/.test(m)), menu.join(' | '));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // written here by hand (the list's action used to lay the empty weeks; Hannah's is Push now)
  await p.waitForTimeout(500);
  await p.click('#programArea .bs-start :text("or write a block here")'); await p.waitForTimeout(600);
  const wr = await p.evaluate(() => ({ days: document.querySelectorAll('#programArea .bs-day').length, picker: !!document.querySelector('.dp-picker .dp-pick-search') }));
  ok('4. "or write a block here" lays the empty weeks and opens the first day\'s picker', wr.days > 0 && wr.picker, JSON.stringify(wr));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  // 3: the sheet's tools wait for a picked cell
  const T0 = await p.evaluate(() => [...document.querySelectorAll('#programArea .bs-bar .needs-pick')].map(b => [b.innerText, b.getAttribute('aria-disabled'), b.getAttribute('data-tip') || b.title]));
  // Progress works with nothing picked since 7f44b47 (18 Dec: Copy this week forward, progressed), so it isn't dimmed.
  const T0p = await p.evaluate(() => (document.querySelector('#programArea .bs-bar .bs-tool.has-menu') || { getAttribute() {} }).getAttribute('aria-disabled'));
  ok('3. Fill right and Clear: dimmed with the reason until a cell is picked; Progress is not', T0.map(x => x[0]).join('|') === 'Fill right|Clear' && T0.every(x => x[1] === 'true' && /Pick a cell first/.test(x[2] || '')) && T0p !== 'true', JSON.stringify([T0, T0p]));
  // 6, 7, 8: + Exercise, the picker, the cursor, 3 Tab 5 Tab 7 Tab
  await p.click('#programArea .bs-day >> nth=0 >> .bg-addex-btn'); await p.waitForTimeout(200);
  await p.keyboard.type('squ'); await p.waitForTimeout(200);
  const pk = await p.evaluate(() => ({ datalist: !!document.querySelector('#programArea input[list]'), search: !!document.querySelector('.dp-picker .dp-pick-search'), foot: !!document.querySelector('.dp-picker .dp-pick-foot'), items: [...document.querySelectorAll('.dp-picker .dp-pick-opt')].map(x => x.querySelector('.dp-pick-t').className + '|' + x.innerText.replace(/\n/g, ' / ')) }));
  ok('7. one exercise picker (the Week\'s): a search field, the kind on the right, key hints, the lifts in their colour', !pk.datalist && pk.search && pk.foot && pk.items.length >= 3 && /lift-squat/.test(pk.items[0]) && /Squat/.test(pk.items[0]) && /Competition|In this block/.test(pk.items[0]), JSON.stringify(pk.items.slice(0, 3)));
  if (SHOTS) await shot(p, 'picker-1000');
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  const f = await p.evaluate(() => { const a = document.activeElement; return { col: a.getAttribute('data-col'), wk: a.getAttribute('data-wk'), toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' ') }; });
  ok('6. Enter adds the exercise and puts the cursor in its Sets cell, week 1', f.col === 'n' && f.wk === '0', JSON.stringify(f));
  ok('8. the toast names it as the library does ("Squat", not "squat")', /^Squat added to 4 weeks/.test(f.toast), f.toast);
  for (const k of ['3', 'Tab', '5', 'Tab', '7', 'Tab']) { if (k === 'Tab') await p.keyboard.press('Tab'); else await p.keyboard.type(k); await p.waitForTimeout(250); }
  const typed = await p.evaluate(() => { const id = Store.get().athletes.find(x => x.name === 'Hannah Berg').id; const pr = Store.get().programs.find(x => x.athleteId === id); const e = pr.weeks[0].days[0].exercises[0]; return { sets: e.sets.map(s => (s.reps || '') + '@' + (s.rpe || '')), at: document.activeElement.getAttribute('data-col'), cta: document.querySelector('#programArea .dp-cta').innerText, off: document.querySelector('#programArea .dp-cta').getAttribute('aria-disabled') }; });
  ok('6. typing 3 Tab 5 Tab 7 Tab writes 3 × 5 @7 (nothing invented) and lands on Load', typed.sets.join(',') === '5@7,5@7,5@7' && typed.at === 'l', JSON.stringify(typed));
  ok('9. with a whole day written, "Send to Hannah" is on', typed.cta === 'Send to Hannah' && typed.off !== 'true', JSON.stringify(typed));
  ok('4. the ways to start leave once the block has an exercise', await p.evaluate(() => !document.querySelector('#programArea .bs-start')));
  const T1 = await p.evaluate(() => [...document.querySelectorAll('#programArea .bs-bar .needs-pick')].every(b => b.getAttribute('aria-disabled') === 'false'));
  ok('3. with a cell picked the tools are on', T1);
  // 8 (sixth pass): nothing floats over the cells; the toolbar's status line says how to carry week 1 on
  const fh = await p.evaluate(() => ({ cued: [...document.querySelectorAll('#programArea .bs-bar .bs-tool.is-cue')].map(b => b.innerText.trim()), bar: document.querySelector('#programArea .bs-bar').innerText.replace(/\s+/g, ' ') }));
  ok('8. after week 1\'s first line, Fill right and Progress light up (no words repeating them, nothing over the cells)', fh.cued.join('|') === 'Fill right|Progress' && (fh.bar.match(/Fill right/g) || []).length === 1, JSON.stringify(fh));
  await p.evaluate(() => { const tr = document.querySelector('#programArea .bs-t tr.bs-row'); const a = tr.querySelector('input.dp-cell[data-wk="0"][data-col="n"]'); a.focus(); a.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  await p.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); await p.keyboard.up('Shift');
  await p.click('#programArea .bs-bar .bs-tool:has-text("Progress")'); await p.waitForTimeout(200);
  await p.click('.dk-menu :text("A step a week, each cell its own way")'); await p.waitForTimeout(500);
  const wk = await p.evaluate(() => { const id = Store.get().athletes.find(x => x.name === 'Hannah Berg').id; const pr = Store.get().programs.find(x => x.athleteId === id); return pr.weeks.map(w => { const e = w.days[0].exercises[0]; return e ? e.sets.length + 'x' + e.sets[0].reps + '@' + e.sets[0].rpe : '-'; }); });
  ok('8. a step a week writes every later week from week 1, a step on', wk[0] === '3x5@7' && wk[1] === '3x5@7.5' && wk[3] === '3x5@8.5', JSON.stringify(wk));
  ok('fifth pass: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}
// 1, 2: the head row's inset, ‹ Programs as words, every icon named
for (const scheme of ['dark', 'light']) {
  const p = await page('coach.html?demo=1#programs', { w: 1000, h: 650, scheme });
  await toPrograms(p);
  for (const who of ['demo-a1', 'Hannah Berg']) {
    await p.evaluate((who) => { const id = /^demo-/.test(who) ? who : Store.get().athletes.find(a => a.name === who).id; deskSetPbView('progress'); DeskProgram.openLifter(id); }, who); await p.waitForTimeout(500);
    const H = await p.evaluate(() => {
      const card = document.getElementById('programArea').getBoundingClientRect(), cta = document.querySelector('#programArea .dp-phead .dp-cta, #programArea .dp-phead .dk-btn.is-primary').getBoundingClientRect(), nm = document.querySelector('#programArea .dp-phead .dp-name').getBoundingClientRect(), pad = parseFloat(getComputedStyle(document.getElementById('programArea')).paddingLeft);
      const back = document.querySelector('#programArea .dp-phead .dp-back');
      const icons = [...document.querySelectorAll('#programArea .dp-phead .dp-tools button')].filter(b => b.offsetParent && !b.innerText.trim());
      return { ctaTop: Math.round(cta.top - card.top), nameTop: Math.round(nm.top - card.top), pad, back: back && back.innerText.trim(), unnamed: icons.filter(b => !b.getAttribute('aria-label') || !(b.getAttribute('data-tip') || b.title)).map(b => b.className) };
    });
    ok(`1. ${who} ${scheme}: the crimson sits inside the card with room above it (≥ 12 px), the name too`, H.ctaTop >= 12 && H.nameTop >= 12, JSON.stringify(H));
    ok(`2. ${who} ${scheme}: "‹ Programs" in words at 1000 px; every icon tool has a name and a tooltip`, /Programs/.test(H.back || '') && !H.unnamed.length, JSON.stringify(H));
  }
  if (scheme === 'dark' && SHOTS) await p.screenshot({ path: SHOTS + '/head-1000.png', clip: { x: 0, y: 0, width: 1000, height: 120 } });
  await p.context().close();
}

// ---------- 4. a new coach ----------
{
  const p = await page('coach.html?demo=1&fresh=1#programs');
  await toPrograms(p);
  const s = await p.evaluate(() => ({ teach: (document.querySelector('#programArea .po-teach') || {}).innerText || '', starters: document.querySelectorAll('.po-g[data-group="starters"] .po-row').length,
    words: (document.getElementById('programArea').innerText || '').trim().split(/\s+/).length }));
  ok('fresh: what the page is for, in a line', /programs live here/i.test(s.teach), s.teach.slice(0, 80));
  ok('fresh: the starters (from the shelf) as rows, never a blank page', s.starters === 2 && s.words > 40, s.starters + ' rows, ' + s.words + ' words');
  const cr = await crimsons(p, '#programArea');
  ok('fresh: one crimson, New program', cr.join('|') === 'New program', cr.join('|'));
  await p.click('.po-g[data-group="starters"] .po-row >> nth=1 >> .po-act'); await p.waitForTimeout(500);
  ok('fresh: Make it yours works', await p.evaluate(() => (Store.get().programTemplates || []).length >= 1));
  await shot(p, 'fresh-1440');
  ok('fresh: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 5. Clients ----------
{
  const p = await page('coach.html?demo=1#clients');
  await p.evaluate(() => deskGo('clients')); await p.waitForTimeout(600);
  const s = await p.evaluate(() => {
    const vis = (e) => e && e.offsetParent && e.getBoundingClientRect().width > 0;
    const tiles = [...document.querySelectorAll('#clientsArea .cs-tiles .cl-tile')];
    const on = document.querySelector('#clientsArea .cs-filters button.on');
    const st = document.querySelector('#clientsArea .cs-r .cs-st.st-overdue');
    return { tiles: tiles.length, boxed: tiles.filter(t => { const c = getComputedStyle(t); return c.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(c.borderTopLeftRadius) > 0; }).length,
      icons: [...document.querySelectorAll('#clientsArea .cs-tiles .cl-tic')].filter(vis).length, onBg: on ? getComputedStyle(on).backgroundColor : '', under: on ? getComputedStyle(on, '::after').height : '',
      dot: st ? getComputedStyle(st, '::before').display : '', listBox: getComputedStyle(document.querySelector('#clientsArea .cs-list')).borderTopLeftRadius,
      heads: [...document.querySelectorAll('#clientsArea .cs-lh > span')].map(x => x.innerText).filter(Boolean).join('|') };
  });
  ok('Clients: the four figures as one strip, no boxes, no icon tiles', s.tiles === 4 && s.boxed === 0 && s.icons === 0, JSON.stringify(s));
  ok('Clients: word tabs, the chosen one underlined', s.onBg === 'rgba(0, 0, 0, 0)' && s.under === '2px', s.onBg + ' ' + s.under);
  ok('Clients: the state a word, no dot; the list on the window with its column names', s.dot === 'none' && s.listBox === '0px' && s.heads === 'Lifter|Payment|Last paid', s.dot + ' ' + s.listBox + ' ' + s.heads);
  await p.click('#clientsArea .cs-ra .cl-btn >> nth=0'); await p.waitForTimeout(500);
  ok('Clients: Mark paid opens its sheet', await p.evaluate(() => /Mark .* paid/.test((document.querySelector('.ui-sheet-veil') || {}).innerText || '')));
  ok('Clients: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 6. widths and edges ----------
// 1000 × 650 first (the owner's window), then the larger ones
for (const [w, h] of [[1000, 650], [1280, 720], [1440, 900], [1920, 1080]]) for (const scheme of ['dark', 'light']) {
  const p = await page('coach.html?demo=1#programs', { w, h, scheme });
  await toPrograms(p);
  await p.evaluate(() => { const a = document.getElementById('programArea'); a.scrollTop = 0; });
  const m = await p.evaluate(() => {
    const a = document.getElementById('programArea');
    const lefts = (sel) => [...new Set([...document.querySelectorAll(sel)].map(e => Math.round(e.getBoundingClientRect().left)))];
    const clip = [...document.querySelectorAll('#programArea .po-row .po-act')].filter(e => e.getBoundingClientRect().right > a.getBoundingClientRect().right + 1).length;
    return { side: a.scrollWidth - a.clientWidth, doc: document.documentElement.scrollWidth - innerWidth, blk: lefts('#programArea .po-g[data-group="due"] .po-blk, #programArea .po-g[data-group="rest"] .po-blk'),
      out: lefts('#programArea .po-g[data-group="due"] .po-out, #programArea .po-g[data-group="rest"] .po-out'), act: [...new Set([...document.querySelectorAll('#programArea .po-act')].map(e => Math.round(e.getBoundingClientRect().right)))], clip };
  });
  ok(`${w} ${scheme}: Programs has no sideways scroll`, m.side <= 0 && m.doc <= 0, m.side + ' / ' + m.doc);
  ok(`${w} ${scheme}: the Block and Runs out columns on one edge in every group, the actions on one right edge`, m.blk.length === 1 && m.out.length === 1 && m.act.length === 1 && !m.clip, JSON.stringify(m));
  // nothing clipped: every text in the list fits its cell (no … on a name, a block, a date, an action)
  const lc = await p.evaluate(() => [...document.querySelectorAll('#programArea .po-g .po-t, #programArea .po-g .po-rs, #programArea .po-g .po-bn, #programArea .po-g .po-tw, #programArea .po-g .po-nx, #programArea .po-g .po-out, #programArea .po-g .po-act, #programArea .po-cols span, #programArea .po-sum, #programArea .pg-sw-b, #programArea .po-sort-b')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className + ':' + e.innerText.slice(0, 24)));
  ok(`${w} ${scheme}: the list: no text cut off`, !lc.length, lc.join(' | '));
  await p.evaluate(() => DeskProgram.openLifter('demo-a1')); await p.waitForTimeout(500);
  const e = await p.evaluate(() => { const a = document.getElementById('programArea'); const h = document.querySelector('#programArea .dp-head-a'); const t = document.querySelector('#programArea .dp-head-a .dp-tools'), n = document.querySelector('#programArea .dp-head-a .dp-who');
    return { side: a.scrollWidth - a.clientWidth, over: t && n ? n.getBoundingClientRect().right - t.getBoundingClientRect().left : 0, inside: t ? t.getBoundingClientRect().right <= h.getBoundingClientRect().right + 1 : false }; });
  ok(`${w} ${scheme}: the builder's head fits (facts never under the tools), no sideways scroll`, e.side <= 0 && e.over <= 1 && e.inside, JSON.stringify(e));
  // nothing collides or clips in the head and on the sheet (the Block, then the Week)
  const hc = await p.evaluate(() => {
    const vis = (x) => x && x.offsetParent && x.getBoundingClientRect().width > 0;
    const tools = [...document.querySelectorAll('#programArea .dp-head-a .dp-tools > *, #programArea .dp-head-a .dp-tools .dp-tbl > *, #programArea .dp-head-a .dp-tools .dp-nav > *')].filter(vis).filter(x => !x.classList.contains('dp-tbl') && !x.classList.contains('dp-nav'));
    const boxes = tools.map(x => x.getBoundingClientRect()), hits = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(tools[i].className + ' × ' + tools[j].className); }
    const cut = [...document.querySelectorAll('#programArea .dp-phead .dp-fact, #programArea .dp-phead .dp-maxes, #programArea .dp-phead .dp-wk, #programArea .dp-phead .dp-cta, #programArea .dp-phead .dk-seg-btn')].filter(vis).filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.className + ':' + x.innerText.slice(0, 20));
    const strip = document.querySelector('#programArea .dp-phead .dp-wks'), sb = strip.getBoundingClientRect();
    const wkcut = [...strip.querySelectorAll('.dp-wk')].filter(x => { const r = x.getBoundingClientRect(); return r.left < sb.left - 1 || r.right > sb.right + 1; }).length;
    const cells = [...document.querySelectorAll('#programArea .bs-t input.dp-cell')].filter(i => i.value && i.scrollWidth > i.clientWidth + 1).map(i => i.value);
    const sc = document.querySelector('#programArea .bs-scroll'), groups = [...document.querySelectorAll('#programArea .bs-t th.bs-wk')], ex = document.querySelector('#programArea .bs-t th.bs-corner');
    const full = groups.filter(g => { const r = g.getBoundingClientRect(), s = sc.getBoundingClientRect(); return r.left >= s.left + ex.offsetWidth - 2 - sc.scrollLeft * 0 && r.right <= s.right + 1; }).length;
    const fitsW = sc.clientWidth - ex.offsetWidth;
    const twoFit = groups.slice(0, 2).every(g => g.offsetWidth > 0) && groups.slice(1, 3).reduce((a, g) => a + g.offsetWidth, 0) <= fitsW + 2;
    return { hits, cut, wkcut, cells, twoFit };
  });
  ok(`${w} ${scheme}: the head: no tools colliding, no fact, week or button cut off; the Block: no value cut off in its cell; two whole weeks in view`, !hc.hits.length && !hc.cut.length && !hc.wkcut && !hc.cells.length && hc.twoFit, JSON.stringify(hc));
  if (scheme === 'dark' && w === 1000) await shot(p, 'block-1000');
  await p.evaluate(() => deskGo('clients')); await p.waitForTimeout(500);
  const c = await p.evaluate(() => { const a = document.getElementById('clientsArea'); const sc = a.closest('section') || a; return { side: Math.max(a.scrollWidth - a.clientWidth, sc.scrollWidth - sc.clientWidth), doc: document.documentElement.scrollWidth - innerWidth }; });
  ok(`${w} ${scheme}: Clients has no sideways scroll`, c.side <= 0 && c.doc <= 0, JSON.stringify(c));
  if (w === 1280 && scheme === 'dark') await shot(p, 'clients-1280');
  ok(`${w} ${scheme}: no page errors`, !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

await b.close();
console.log(`\nprograms-look browser: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));
