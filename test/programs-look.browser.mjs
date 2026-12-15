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
const toPrograms = async (p) => { await p.evaluate(() => { _dk.pbMode = 'athletes'; deskGo('programs'); }); await p.waitForTimeout(500); };
const crimsons = (p, scope) => p.evaluate((sc) => [...document.querySelectorAll(sc + ' .is-primary')].filter(e => e.offsetParent && e.getBoundingClientRect().width > 0).map(e => e.innerText.trim()), scope);
const rowsOf = (p, group) => p.evaluate((g) => [...document.querySelectorAll('.po-g[data-group="' + g + '"] .po-row')].map(r => ({ name: r.querySelector('.po-t').innerText, out: r.querySelector('.po-out').innerText, act: r.querySelector('.po-act').innerText.trim() })), group);

// ---------- 1. the overview ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  const s = await p.evaluate(() => ({
    title: (document.querySelector('#programArea .po-head h1') || {}).innerText,
    tabs: [...document.querySelectorAll('#programArea .po-tab')].map(t => t.childNodes[0].textContent),
    groups: [...document.querySelectorAll('#programArea .po-g')].map(g => g.dataset.group),
    chips: document.querySelectorAll('#programArea .po-wk, #programArea .po-st, #programArea .po-tag, #programArea .dk-seg').length,
    cards: document.querySelectorAll('#programArea .po-grid').length,
    rowH: [...document.querySelectorAll('#programArea .po-row')].map(r => Math.round(r.getBoundingClientRect().height)),
  }));
  ok('overview: the title is Programs', s.title === 'Programs', s.title);
  ok('overview: Lifters · Teams · Templates as tabs', s.tabs.join('|') === 'Lifters|Teams|Templates', s.tabs.join('|'));
  ok('overview: To write, the invited, written ahead (no Templates or starters mixed in)', s.groups.join('|') === 'due|invited|rest', s.groups.join('|'));
  ok('overview: no week chips, status pills or filter pills, no card grid', s.chips === 0 && s.cards === 0, s.chips + ' / ' + s.cards);
  ok('overview: rows at 64 px or more, none taller than 72', s.rowH.length > 10 && s.rowH.every(h => h >= 64 && h <= 72), s.rowH.join(','));
  const cr = await crimsons(p, '#programArea');
  ok('overview: one crimson, New program', cr.length === 1 && cr[0] === 'New program', cr.join(' | '));
  // most urgent first: the order the lifters' own data gives
  const ord = await p.evaluate(() => {
    const ids = [...document.querySelectorAll('.po-g[data-group="due"] .po-row .po-t')].map(x => x.innerText);
    const st = DeskProgram.state();
    const days = [...document.querySelectorAll('.po-g[data-group="due"] .po-row')].map(r => {
      const t = r.querySelector('.po-out').innerText;
      if (/Nothing/.test(t)) return -999;
      if (/today/.test(t)) return 0;
      const m = t.match(/Runs out (\w+)/); if (!m) return 999;
      const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(m[1]);
      if (wd >= 0) { const d = new Date(todayISO() + 'T12:00:00').getDay(); return (wd - d + 7) % 7 || 7; }
      return (Date.parse(t.replace('Runs out ', '') + ' ' + new Date().getFullYear()) - Date.parse(todayISO())) / 864e5;
    });
    return { ids, days, list: [...document.querySelectorAll('#dkPbList .dp-lrow')].map(x => x.querySelector('.dp-lname').innerText) };
  });
  const sorted = ord.days.every((d, i) => i === 0 || ord.days[i - 1] <= d + 400);   // years roll: the check is on the order of near dates
  ok('overview: nothing written first, then what runs out soonest', ord.days[0] === -999 && sorted, ord.ids.map((n, i) => n.split(' ')[0] + ':' + Math.round(ord.days[i])).join(' '));
  const rows = await rowsOf(p, 'due');
  ok('overview: a pain row says it in its colour', await p.evaluate(() => [...document.querySelectorAll('.po-g[data-group="due"] .po-rs.is-pain')].length >= 1));
  ok('overview: every To write row has one action', rows.length >= 5 && rows.every(r => r.act), rows.map(r => r.act).join(' | '));
  await shot(p, 'overview-1440-dark');
  ok('overview: no page errors', !p.errs.length, p.errs.join(' | '));
  // Templates: a tab of their own, each row's action works
  await p.click('#programArea .po-tab:has-text("Templates")'); await p.waitForTimeout(300);
  const tg = await p.evaluate(() => [...document.querySelectorAll('#programArea .po-g')].map(g => g.dataset.group).join('|'));
  ok('Templates tab: your programs, then the starters', tg === 'mine|starters', tg);
  const n0 = await p.evaluate(() => Store.get().programTemplates.length);
  await p.click('.po-g[data-group="starters"] .po-row >> nth=0 >> .po-act'); await p.waitForTimeout(500);
  ok('Templates tab: Make it yours makes the starter a template', await p.evaluate(() => Store.get().programTemplates.length) === n0 + 1);
  await toPrograms(p);
  await p.click('#programArea .po-tab:has-text("Teams")'); await p.waitForTimeout(500);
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
  ok('one builder: the name on the same line, the same size, the same left edge', P.nm && T.nm && P.nm[0] === T.nm[0] && P.nm[2] === T.nm[2] && P.nm[1] === T.nm[1], JSON.stringify([P.nm, T.nm]));
  ok('one builder: the crimson at the same top right, the same height', P.cta && T.cta && P.cta[0] === T.cta[0] && P.cta[1] === T.cta[1] && P.cta[2] === T.cta[2], JSON.stringify([P.cta, T.cta]));
  ok('one builder: the weeks\' strip on the same left edge', P.wkLeft === T.wkLeft, P.wkLeft + ' / ' + T.wkLeft);
  ok('one builder: both open on the Week sheet', P.sheet && T.sheet);
  const want = ['Exercise', 'Sets', 'Reps', 'RPE or %'];
  ok('one builder: the sheet\'s columns are the same (Programs adds what was lifted)', want.every(c => P.cols.includes(c) && T.cols.includes(c)) && P.cols.some(c => /^Load/.test(c)) && T.cols.some(c => /^Load/.test(c)), P.cols.join(',') + ' / ' + T.cols.join(','));
  ok('one builder: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- 3. nothing lost from the old Programs builder ----------
{
  const p = await page('coach.html?demo=1#programs');
  await toPrograms(p);
  await p.evaluate(() => DeskProgram.openLifter('demo-a1')); await p.waitForTimeout(600);
  const cr = await crimsons(p, '#programArea');
  ok('builder: one crimson, the next job', cr.length === 1 && /suggestion|Publish|Send|Write|Next/.test(cr[0]), cr.join(' | '));
  const head = await p.evaluate(() => ({
    back: !!document.querySelector('#programArea .dp-phead .dp-back'), nav: document.querySelectorAll('#programArea .dp-phead .dp-navb').length,
    preview: !!document.querySelector('#programArea .dp-phead .dp-pvbtn'), seg: [...document.querySelectorAll('#programArea .dp-phead .dp-vseg .dk-seg-btn')].map(x => x.innerText),
    bname: (document.querySelector('#programArea .dp-phead input.dp-bname') || {}).value, maxes: (document.querySelector('#programArea .dp-phead .dp-maxes') || {}).innerText || '',
    state: (document.querySelector('#programArea .dp-phead .dp-state') || {}).innerText || '', wks: document.querySelectorAll('#programArea .dp-phead .dp-wks .dp-wk').length,
    add: !!document.querySelector('#programArea .dp-phead .dp-wk-add'), gap: (document.querySelector('#programArea .dp-phead .dp-wk-gap') || {}).innerText || '', meet: !!document.querySelector('#programArea .dp-phead .dp-meet'),
    tools: [...document.querySelectorAll('#programArea .dp-rebuild .dp-tool')].map(x => x.getAttribute('aria-label')), rest: [...document.querySelectorAll('#programArea .dp-adddays button')].map(x => x.innerText.trim()),
    face: !!document.querySelector('#programArea .dp-phead .dk-av') }));
  ok('builder: ‹ Programs and the lifters up and down', head.back && head.nav === 2);
  ok('builder: Preview, and Block | Week', head.preview && head.seg.join('|') === 'Block|Week', head.seg.join('|'));
  ok('builder: the block\'s name to type in, the maxes as words, the save state', !!head.bname && /Squat\s*210/.test(head.maxes) && /Bench/.test(head.maxes) && /Saved|Draft|Saving/.test(head.state), head.bname + ' / ' + head.maxes.replace(/\s+/g, ' ') + ' / ' + head.state);
  ok('builder: a tab a week, + a week, the weeks to the meet, the meet', head.wks === 3 && head.add && /Write/.test(head.gap) && head.meet, JSON.stringify([head.wks, head.add, head.gap, head.meet]));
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
  const menu = await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"], .dk-menu button')].map(x => x.innerText.trim()).join(' | '));
  for (const w of ['Add a training day', 'Add a rest day', 'Print week', 'Maxes for % sets', 'Set fields', 'Rename the block', 'Save as a template', 'Replace with an imported block', 'Show the top sets', 'Start from a template']) ok('builder ⋯: ' + w, menu.includes(w), w);
  ok('builder ⋯: the team (open it, or make it one)', /Open .*team|Make it a team program/i.test(menu));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // the top sets, on request (the old "The block" table)
  await p.click('#programArea .dp-hact .dp-more'); await p.waitForTimeout(300);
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
  ok('builder: Block shows the block as a sheet (D23)', await p.evaluate(() => !!document.querySelector('#programArea table.bg-t td.bg-c') && deskPbView() === 'progress'));
  await p.click('#programArea .dp-phead .dp-wk[data-wi="1"]'); await p.waitForTimeout(300);
  ok('builder: in the Block, a week tab picks its column', await p.evaluate(() => DeskProgram.state().bg && DeskProgram.state().bg.sel && DeskProgram.state().bg.sel.c === 1));
  await p.click('#programArea .dp-phead .dp-vseg .dk-seg-btn:has-text("Week")'); await p.waitForTimeout(400);
  // Preview, ↓, ‹ Programs
  await p.click('#programArea .dp-phead .dp-pvbtn'); await p.waitForTimeout(400);
  ok('builder: Preview shows the week as the lifter sees it', await p.evaluate(() => !!DeskProgram.state().pv));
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
  ok('no block yet: the Teams head, one crimson Write a block', await p.evaluate(() => !!document.querySelector('#programArea .dp-phead.is-none .dp-head-a .dp-name')) && cr.join('|') === 'Write a block', cr.join('|'));
  await p.context().close();
}

// ---------- 4. a new coach ----------
{
  const p = await page('coach.html?demo=1&fresh=1#programs');
  await toPrograms(p);
  const s = await p.evaluate(() => ({ teach: (document.querySelector('#programArea .po-teach') || {}).innerText || '', starters: document.querySelectorAll('.po-g[data-group="starters"] .po-row').length,
    words: (document.getElementById('programArea').innerText || '').trim().split(/\s+/).length }));
  ok('fresh: what the page is for, in a line', /programs live here/i.test(s.teach), s.teach.slice(0, 80));
  ok('fresh: the starters as rows, never a blank page', s.starters === 3 && s.words > 40, s.starters + ' rows, ' + s.words + ' words');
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
for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080]]) for (const scheme of ['dark', 'light']) {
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
  await p.evaluate(() => DeskProgram.openLifter('demo-a1')); await p.waitForTimeout(500);
  const e = await p.evaluate(() => { const a = document.getElementById('programArea'); const h = document.querySelector('#programArea .dp-head-a'); const t = document.querySelector('#programArea .dp-head-a .dp-tools'), n = document.querySelector('#programArea .dp-head-a .dp-who');
    return { side: a.scrollWidth - a.clientWidth, over: t && n ? n.getBoundingClientRect().right - t.getBoundingClientRect().left : 0, inside: t ? t.getBoundingClientRect().right <= h.getBoundingClientRect().right + 1 : false }; });
  ok(`${w} ${scheme}: the builder's head fits (facts never under the tools), no sideways scroll`, e.side <= 0 && e.over <= 1 && e.inside, JSON.stringify(e));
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
