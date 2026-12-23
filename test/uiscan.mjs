#!/usr/bin/env node
/*
 * Small-stuff scanner: the details a person notices and a unit test doesn't.
 *
 * Opens 400+ screens (athlete / solo / coach / brand-new-coach demos in the iPhone layout, their
 * sheets (New challenge and a challenge's board among them, the import intake's steps, the two-factor code prompt, the coach's
 * Ask sheet, bell list, first-run tour and form-check review), the planner, the onboarding, every public page at desktop and phone width, dark and light) and
 * reports: sideways scroll, text overlapping text, controls overlapping controls, text cut off
 * by its box, things poking out of the screen or out of their card, side-by-side buttons that
 * don't match, tiny tap targets (app only) and unreadable text (contrast under 2.6:1).
 * The baseline is 0 findings (27 Oct 2026): anything it reports is new. Inline fields fill their
 * rows (padding, not a taller look), so the tap target is the row; the eye button sits inside its field.
 *
 * Needs playwright-core and a Chromium (not repo dependencies, like check-mobile-overflow):
 *     npm i -g playwright-core && npx playwright install chromium
 * Serve the repo root, then run:
 *     python3 -m http.server 4191 --bind 127.0.0.1
 *     node test/uiscan.mjs [outDir]          # BASE=http://host:port/ to point elsewhere
 *     UISCAN_ONLY='^w-index' node test/uiscan.mjs   # only the screens whose name matches
 * Screens with findings are screenshotted into outDir (default /tmp/powa-uiscan) with issues.json.
 * A screen that throws (FAILED) counts as a finding. Nothing reaches Supabase or Plausible: both are refused
 * on this machine (the public pages then show their offline states).
 */
import fs from 'node:fs';
let chromium;
import { needChromium } from './need.mjs';
chromium = await needChromium('uiscan');
const BASE = process.env.BASE || 'http://127.0.0.1:4191/';
const outDir = process.argv[2] || '/tmp/powa-uiscan';
fs.mkdirSync(outDir, { recursive: true });

const tab = (t) => "document.querySelector('[data-tab=\"" + t + "\"]').click()";
const A = 'athlete.html?demo=1', SO = 'athlete.html?demo=1&solo=1', C = 'coach.html?demo=1', F = 'coach.html?demo=1&fresh=1';
// Night B helpers. SWAP_INJ: Arjun's latest logged main lift saved as a swap (squat to pin squat, bench to close grip,
// deadlift to RDL), as his phone would have, on his last session's date (the demo's logs and program dates differ).
// MEET_BEHIND: the demo lifter's meet 14 days out at 83 kg and a week of weigh-ins at 87.2 kg (the line judges the week, as
// the coach's cut does). MEET_PACE_LB: a meet 23 days out at 83 kg, a fortnight flat at 84.6 kg, in pounds (the longest
// verdict: "1.1 lb a week gets there"), with the morning run under it. PULL_HOLD: a pull of 220 px
// on the screen's pane with the finger still down (touch events, so the app's own gesture code draws it).
const SWAP_INJ = "(() => { const s = Store.get(), p = s.programs.find(x => x.athleteId === 'demo-a1'); const last = s.workoutLogs.filter(l => l.athleteId === 'demo-a1').map(l => l.date).sort().pop(); let hit = null; p.weeks.forEach(w => w.days.forEach(d => d.exercises.forEach(e => { if (['squat', 'bench', 'deadlift'].includes(e.lift) && (e.variant || 'Competition') === 'Competition' && e.sets.some(x => x.completed)) hit = e; }))); const to = { squat: 'Pin', bench: 'Close Grip', deadlift: 'RDL' }[hit.lift]; hit.swap = { from: 'Competition', on: last, sets: hit.sets.map((x, i) => ({ at: i, f: { weight: x.weight } })) }; hit.sets.forEach(x => { x.weight = swapLoadKg(x.weight, hit.lift, 'Competition', to, 2.5); if (x.completed) x.completedAt = last; }); hit.variant = to; Store.bump(); })()";
const MEET_BEHIND = "Store.update(s => { s.meets.push({ id: 'uiscan-meet', athleteId: 'demo-athlete', name: 'Winter Classic', date: _addDaysISO(todayISO(), 14), weightClass: '83 kg', status: 'planned' }); const wk = _addDaysISO(todayISO(), -7); s.bodyweight.filter(x => x.athleteId === 'demo-athlete' && x.date >= wk).forEach(x => { x.weight = 87.2; }); })";
const MEET_PACE_LB = "localStorage.setItem('powa-unit', 'lbs'); Store.update(s => { s.meets.push({ id: 'uiscan-meet2', athleteId: 'demo-athlete', name: 'Winter Classic', date: _addDaysISO(todayISO(), 23), weightClass: '83 kg', status: 'planned' }); const d = (i) => _addDaysISO(todayISO(), -i); s.bodyweight = s.bodyweight.filter(x => !(x.athleteId === 'demo-athlete' && x.date >= d(14))); for (let i = 0; i <= 14; i++) s.bodyweight.push({ id: 'us' + i, athleteId: 'demo-athlete', date: d(i), weight: 84.6 }); })";
const PULL_HOLD = "(async () => { await new Promise(r => setTimeout(r, 900)); const p = [...document.querySelectorAll('section[data-pane]')].find(x => !x.classList.contains('hidden') && x.offsetParent); const T = (y) => new Touch({ identifier: 7, target: p, clientX: 196, clientY: y }); p.dispatchEvent(new TouchEvent('touchstart', { touches: [T(420)], changedTouches: [T(420)], bubbles: true, cancelable: true })); for (let i = 1; i <= 12; i++) { p.dispatchEvent(new TouchEvent('touchmove', { touches: [T(420 + i * 18)], changedTouches: [T(420 + i * 18)], bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 20)); } return true; })()";
// Programs (coach-builder-v2): the builder's parts held to 44 pt (the header's ⋯ and the top bar's buttons with them), and
// Arjun's week 1 grown by n days before the rest day (five days: numbered segments; seven: the row scrolls).
const T44P = '.cp, section[data-pane="program"] > .dash-header, .nav-actions';
// iPhone 1.5's sign-in sheets with Google (the system sign-in sheet plugin in the build): a fake PowaWebAuth after boot,
// which only social-auth.js reads (native-bridge.js decided "not native" at load, so nothing else changes).
const OB_GOOGLE = "window.Capacitor = { isPluginAvailable: (n) => n === 'PowaWebAuth', Plugins: { PowaWebAuth: { start: async () => ({ cancelled: true }) } } };";
const OB_SIGNUP_STEP3 = "setTimeout(() => { const st = document.querySelector('.ob-sheet .ob-track .ob-step:nth-child(2)'); const i = st.querySelector('input[aria-label=\"Full name\"]'); i.value = 'Jane Doe'; i.dispatchEvent(new Event('input', { bubbles: true })); st.querySelector('.nw-btn-primary').click(); }, 600); true";
const CP_DAYS = (n) => "Store.update(s => { const w = s.programs.find(p => p.athleteId === 'demo-a1').weeks[0]; ['Upper Day', 'Lower Day', 'Arms'].slice(0, " + n + ").forEach((nm, k) => { const d = newDay(nm), e = newExercise('push', '', 'Overhead Press'); for (let i = 0; i < 3; i++) e.sets.push(newSet(60, 8, 7)); d.exercises.push(e); w.days.splice(3 + k, 0, d); }); });";
// A set-up that never returns fails its screen after 20 s instead of stopping the whole run (20 Nov: a step that threw
// inside a timer left its promise pending, and the scan sat on that screen for hours).
const withLimit = (pr, ms, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' did not finish in ' + ms / 1000 + ' s')), ms))]);
const screens = [];
// HOME (lifter-home.js): progress, log, coach and the week, on a laptop only (the website at 1440, 1280, 1100 and 901 wide;
// one lift isolated on the chart; training alone; no program yet; nothing rated yet). The iPhone layout screens above never have it.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'a-home-web' + suf, page: A, mode: 'web', w: 1440, h: 775, theme },
  { name: 'a-home-web-1280' + suf, page: A, mode: 'web', w: 1280, h: 650, theme },
  { name: 'a-home-web-1100' + suf, page: A, mode: 'web', w: 1100, h: 700, theme },
  { name: 'a-home-web-901' + suf, page: A, mode: 'web', w: 901, h: 700, theme },
  { name: 'a-home-web-squat' + suf, page: A, mode: 'web', w: 1440, h: 775, theme, eval: "document.querySelector('#homeArea .lh-lift[data-lift=\"squat\"]').click(); true" },
  { name: 'a-home-web-solo' + suf, page: SO, mode: 'web', w: 1440, h: 775, theme },
  { name: 'a-home-web-noprog' + suf, page: SO, mode: 'web', w: 1440, h: 775, theme, eval: "Store.update((s) => { s.programs = []; }); LifterHome.render(); true" },
  { name: 'a-home-web-empty' + suf, page: SO, mode: 'web', w: 1440, h: 775, theme, eval: "Store.update((s) => { s.workoutLogs = []; s.bodyweight = []; }); LifterHome.render(); true" },
  // THE SIDEBAR on a laptop (lifter-side.js, 27 Nov): folded to the rail (the screens above), opened over the page (as
  // under the pointer), pinned open (the page makes room), on a sub-screen (its parent's icon lit), and Settings.
  { name: 'a-side-open' + suf, page: A, mode: 'web', w: 1440, h: 775, theme, eval: "LifterSide.open(); true" },
  { name: 'a-side-open-1024' + suf, page: SO, mode: 'web', w: 1024, h: 700, theme, eval: "LifterSide.open(); true" },
  { name: 'a-side-pinned' + suf, page: A, mode: 'web', w: 1440, h: 775, theme, eval: "LifterSide.pin(true); true" },
  { name: 'a-side-pinned-1024' + suf, page: A, mode: 'web', w: 1024, h: 700, theme, eval: "LifterSide.pin(true); true" },
  { name: 'a-side-sub' + suf, page: A, mode: 'web', w: 1280, h: 720, theme, eval: tab('career') },
  // a short window (a 768 px laptop with a bookmarks bar): Settings stays whole on the rail, and the open sidebar fits
  { name: 'a-side-short' + suf, page: A, mode: 'web', w: 1366, h: 625, theme, eval: "true" },
  { name: 'a-side-short-open' + suf, page: SO, mode: 'web', w: 1366, h: 625, theme, eval: "LifterSide.open(); true" },
  { name: 'a-settings-web' + suf, page: A, mode: 'web', w: 1440, h: 775, theme, eval: tab('settings') },
  { name: 'a-settings-web-1024' + suf, page: SO, mode: 'web', w: 1024, h: 700, theme, eval: tab('settings') },
  { name: 'a-settings-web-pinned' + suf, page: A, mode: 'web', w: 1280, h: 720, theme, eval: "LifterSide.pin(true); " + tab('settings') },
  { name: 'a-you-web' + suf, page: A, mode: 'web', w: 1440, h: 775, theme, eval: tab('you') });
// DAY ONE (phase 2, 18 Dec): athlete.html?demo=1&fresh=1, a lifter who just joined Sam by his invite (no program,
// nothing logged, the intake to fill, in no club), and &solo=1&fresh=1 on their own: every place on a phone and the
// laptop's Home, dark and light. No first-run screen may be an empty black page.
const AF = 'athlete.html?demo=1&fresh=1', SF = 'athlete.html?demo=1&solo=1&fresh=1';
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  for (const t of ['today', 'progress', 'club', 'coach', 'you', 'program', 'bodyweight']) screens.push({ name: 'a-fresh-' + t + suf, page: AF, theme, eval: t === 'today' ? null : tab(t) });
  for (const t of ['today', 'program', 'progress', 'coach']) screens.push({ name: 'a-fresh-solo-' + t + suf, page: SF, theme, eval: t === 'today' ? null : tab(t) });
  screens.push(
    { name: 'a-fresh-intake' + suf, page: AF, theme, eval: "IntakeUI.open(); true" },
    { name: 'a-fresh-web-m' + suf, page: AF, mode: 'web', w: 390, h: 844, theme },
    { name: 'a-fresh-home-web' + suf, page: AF, mode: 'web', w: 1440, h: 775, theme },
    { name: 'a-fresh-home-web-1100' + suf, page: AF, mode: 'web', w: 1100, h: 700, theme },
    { name: 'a-fresh-program-web' + suf, page: AF, mode: 'web', w: 1440, h: 775, theme, eval: tab('program') },
    { name: 'a-fresh-solo-home-web' + suf, page: SF, mode: 'web', w: 1440, h: 775, theme });
}
// The demo's guided tour as a first visitor meets it (it opens about a second after load).
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'a-demo-tour' + suf, page: 'athlete.html?demo=1', theme, tour: true, eval: "new Promise(r => setTimeout(() => r(true), 1600))" },
  { name: 'c-demo-tour' + suf, page: 'coach.html?demo=1', theme, tour: true, eval: "new Promise(r => setTimeout(() => r(true), 1600))" });
// THE MORNING CHECK (daily-check.js, 27 Nov): its sheet's steps and Train's strip while it isn't finished. Every other screen
// sets powa-daily-quiet (the init below), so the sheet never lands on them; these take the flag off and open it.
// DC_PREP: today's weigh-in gone (the demo has one), the day's state cleared.
const DC_PREP = "localStorage.removeItem('powa-daily-quiet'); Object.keys(localStorage).filter(k => k.indexOf('powa-daily-') === 0).forEach(k => localStorage.removeItem(k)); ";
const DC_NOBW = "Store.update(s => { s.bodyweight = s.bodyweight.filter(b => !(b.athleteId === user.id && b.date === todayISO())); }); ";
const DC_OPEN = "renderToday(); PowaDaily.maybeOpen('boot')";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'a-daily-weigh' + suf, page: A, theme, eval: DC_PREP + DC_NOBW + DC_OPEN },
  { name: 'a-daily-weigh-lb' + suf, page: A, theme, eval: "localStorage.setItem('powa-unit', 'lbs'); " + DC_PREP + DC_NOBW + DC_OPEN },
  { name: 'a-daily-weigh-first' + suf, page: SO, theme, eval: DC_PREP + "Store.update(s => { s.bodyweight = s.bodyweight.filter(b => b.athleteId !== user.id); }); " + DC_OPEN },
  { name: 'a-daily-feel' + suf, page: A, theme, eval: DC_PREP + DC_OPEN },
  { name: 'a-daily-feel-solo' + suf, page: SO, theme, eval: DC_PREP + DC_OPEN },
  { name: 'a-daily-extra' + suf, page: A, theme, eval: DC_PREP + "setReadiness(todayISO(), 'normal'); " + DC_OPEN },
  { name: 'a-daily-strip-open' + suf, page: A, theme, eval: DC_PREP + DC_NOBW + "PowaDaily.markDay({ s: 1 }); renderToday(); true" },
  { name: 'a-daily-strip-skipped' + suf, page: A, theme, eval: DC_PREP + DC_NOBW + "PowaDaily.markDay({ s: 1, w: 1 }); renderToday(); true" });
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  for (const t of ['today', 'program', 'progress', 'club', 'coach', 'you', 'bodyweight', 'library', 'career']) screens.push({ name: 'a-' + t + suf, page: A, theme, eval: t === 'today' ? null : tab(t) });
  // Progress › Tools as tiles (27 Nov), and the top bar docked as glass over a scrolled Progress and Train (the scan's
  // sweep ends back at the top, so these scroll again after it: s.at).
  screens.push({ name: 'a-tools' + suf, page: A, theme, eval: tab('progress'), at: '.pg-tools' },
    { name: 'a-progress-docked' + suf, page: A, theme, eval: tab('progress'), at: 380 },
    { name: 'a-today-docked' + suf, page: A, theme, at: 300  },
    // TODAY v2 (athlete-today.js, 18 Dec): the table, Log live (the set-by-set screen), Log the session, the rack card,
    // the meet from 8 weeks out (23 days here) and its kit; Program's block table; a solo lifter's Guide; Club from You.
    { name: 'a-today-table' + suf, page: A, theme, at: '.at-sess' },
    { name: 'a-today-live' + suf, page: A, theme, eval: "document.querySelector('.at-live').click(); true" },
    { name: 'a-today-log' + suf, page: A, theme, eval: "AthleteToday.openLogAfter(); setTimeout(() => document.querySelector('.at-log-more').click(), 500); true" },
    { name: 'a-today-rack' + suf, page: A, theme, eval: "AthleteToday.openRack(); true" },
    { name: 'a-today-meet' + suf, page: A, theme, eval: "Store.update(s => { s.meets.push({ id: 'uiscan-meet3', athleteId: user.id, name: 'Capital Classic', date: _addDaysISO(todayISO(), 23), weighInAt: _addDaysISO(todayISO(), 23) + 'T08:30:00', weightClass: '83 kg', status: 'planned', federation: 'British Powerlifting' }); }); renderToday(); true" },
    { name: 'a-today-kit' + suf, page: A, theme, eval: "AthleteToday.openKit(todayISO()); true" },
    { name: 'a-today-solo' + suf, page: SO, theme },
    { name: 'a-program-week2' + suf, page: A, theme, eval: tab('program') + ";setTimeout(() => document.querySelectorAll('.ab-wk')[1].click(), 300)" },
    { name: 'a-program-solo' + suf, page: SO, theme, eval: tab('program') },
    { name: 'a-guide-solo' + suf, page: SO, theme, eval: tab('coach') },
    { name: 'a-club-from-you' + suf, page: A, theme, eval: tab('you') + ";setTimeout(() => document.querySelector('.ac-club').click(), 300)" });
  // You › Career with every fold open (the years' blocks, every PR), and the coach's read-only sheet.
  screens.push({ name: 'a-career-open' + suf, page: A, theme, eval: tab('career') + ";document.querySelectorAll('.cv-more').forEach(b => b.click())" },
    { name: 'sh-career' + suf, page: C, theme, eval: "Career.openSheet('demo-a1')" });
  if (theme === 'dark') for (const t of ['today', 'program', 'progress', 'coach', 'library', 'you', 'career']) screens.push({ name: 's-' + t, page: SO, eval: t === 'today' ? null : tab(t) });
  // The coach app lands on Home (coach-app.js, 28 Oct); Lifters, Programs and the rest are a tab away.
  for (const t of ['home', 'athletes', 'program', 'messages', 'club', 'challenges', 'you', 'templates', 'progress']) screens.push(Object.assign({ name: 'c-' + t + suf, page: C, theme, eval: t === 'home' ? null : tab(t) }, t === 'program' ? { t44: T44P } : {}));
  for (const t of ['home', 'athletes', 'program', 'messages', 'you', 'templates']) screens.push({ name: 'f-' + t + suf, page: F, theme, eval: t === 'home' ? null : tab(t) });
  // A lifter's card and the views its rows push in; Programs' editor sheet and lifter picker; Home's sheets.
  screens.push(
    { name: 'c-lifter' + suf, page: C, theme, eval: "CoachLifters.open('demo-a1')" },
    { name: 'c-lifter-progress' + suf, page: C, theme, eval: "CoachLifters.open('demo-a1');setTimeout(() => document.querySelector('[data-act=progress]').click(), 300)" },
    { name: 'c-lifter-notes' + suf, page: C, theme, eval: "CoachLifters.open('demo-a1');setTimeout(() => document.querySelector('[data-row=notes]').click(), 300)" },
    { name: 'c-lifter-client' + suf, page: C, theme, eval: "CoachLifters.open('demo-a1');setTimeout(() => document.querySelector('[data-act=client]').click(), 300)" },
    // A session, as they lifted it (WIDE-C15, 13 Dec): Sessions, a logged session (Tom's: short, skipped, added), a day
    // not logged, the comment box, and a lifter with nothing logged and no program.
    { name: 'c-lifter-sessions' + suf, page: C, theme, eval: "CoachLifters.open('demo-a3');setTimeout(() => document.querySelector('[data-row=sessions]').click(), 300)" },
    { name: 'c-lifter-session' + suf, page: C, theme, eval: "CoachApp.openLifterOn('demo-a3', 'sessions');setTimeout(() => [...document.querySelectorAll('[data-ses]')].find(x => /Squat Day/.test(x.innerText)).click(), 500)" },
    { name: 'c-lifter-session-unlogged' + suf, page: C, theme, eval: "CoachApp.openLifterOn('demo-a1', 'sessions');setTimeout(() => document.querySelector('[data-ses-wi]').click(), 500)" },
    { name: 'c-lifter-session-comment' + suf, page: C, theme, eval: "CoachApp.openLifterOn('demo-a3', 'sessions');setTimeout(() => { [...document.querySelectorAll('[data-ses]')].find(x => /Bench Day/.test(x.innerText)).click(); setTimeout(() => document.querySelector('[data-ses-act=comment]').click(), 300); }, 500)" },
    { name: 'c-lifter-sessions-empty' + suf, page: C, theme, eval: "Store.update(st => { st.programs = st.programs.filter(x => x.athleteId !== 'demo-a4'); }); CoachApp.openLifterOn('demo-a4', 'sessions')" },
    { name: 'sh-program-editor' + suf, page: C, theme, t44: '.cp-sheet', eval: tab('program') + ";setTimeout(() => document.querySelector('.cp-page[data-day=\"2\"] .cp-excard').click(), 400)" },
    { name: 'sh-program-editor-w2' + suf, page: C, theme, t44: '.cp-sheet', eval: tab('program') + ";setTimeout(() => { document.querySelector('.cp-wkbtn.is-next').click(); setTimeout(() => document.querySelector('.cp-page[data-day=\"0\"] .cp-excard').click(), 400); }, 400)" },
    { name: 'sh-program-pick' + suf, page: C, theme, eval: tab('program') + ";setTimeout(() => document.querySelector('.cp-title').click(), 400)" },
    // The editor with a block's More open (its load and effort switches, the set fields, Remove these sets),
    // the picker past six lifters (its search and groups), Home before the roster is in and when it couldn't load.
    { name: 'sh-program-editor-more' + suf, page: C, theme, t44: '.cp-sheet', eval: tab('program') + ";setTimeout(() => { document.querySelector('.cp-wkbtn.is-next').click(); setTimeout(() => { document.querySelector('.cp-page[data-day=\"0\"] .cp-excard').click(); setTimeout(() => { const m = document.querySelectorAll('.cp-sheet .cp-blkmore')[1]; m.click(); m.scrollIntoView({ block: 'center' }); }, 500); }, 400); }, 400)" },
    { name: 'sh-program-pick-many' + suf, page: C, theme, eval: "Store.update(st => { ['Leo Grant', 'Priya Shah', 'Marcus Doyle', 'Elena Rossi'].forEach((n, i) => st.athletes.push(Object.assign({}, st.athletes.find(a => a.id === 'demo-a2'), { id: 'demo-x' + i, name: n, email: 'x' + i + '@demo.com', avatarUrl: null }))); });" + tab('program') + ";setTimeout(() => document.querySelector('.cp-title').click(), 400)" },
    // The builder as Train reads (31 Oct, coach-builder-v2), held to 44 pt: a five-day week (numbered segments), seven
    // (the row scrolls with a fade), the rest day, the block's one ⋯ and a day's, the editor on a logged exercise (written
    // and lifted once), a block with every set logged (Start the next block is the red).
    { name: 'c-program-five' + suf, page: C, theme, t44: T44P, eval: CP_DAYS(1) + tab('program') },
    { name: 'c-program-seven' + suf, page: C, theme, t44: T44P, eval: CP_DAYS(3) + tab('program') },
    { name: 'c-program-rest' + suf, page: C, theme, t44: T44P, eval: tab('program') + ";setTimeout(() => document.querySelector('.cp-day[data-day=\"3\"]').click(), 400)" },
    { name: 'sh-program-menu' + suf, page: C, theme, t44: '.cp-menu', eval: tab('program') + ";setTimeout(() => document.querySelector('.cp-more').click(), 400)" },
    { name: 'sh-program-daymenu' + suf, page: C, theme, t44: '.cp-menu', eval: tab('program') + ";setTimeout(() => document.querySelector('.cp-page[data-day=\"2\"] .cp-daymore').click(), 400)" },
    { name: 'sh-program-editor-logged' + suf, page: C, theme, t44: '.cp-sheet', eval: tab('program') + ";setTimeout(() => { document.querySelector('.cp-day[data-day=\"0\"]').click(); setTimeout(() => document.querySelector('.cp-page[data-day=\"0\"] .cp-excard').click(), 600); }, 400)" },
    { name: 'c-program-done' + suf, page: C, theme, t44: T44P, eval: "Store.update(s => { s.programs.find(p => p.athleteId === 'demo-a1').weeks.forEach(w => w.days.forEach(d => d.exercises.forEach(e => e.sets.forEach(x => { x.completed = true; })))); });" + tab('program') },
    { name: 'c-home-loading' + suf, page: C, theme, eval: "window._coachBoot = 'loading'; CoachApp.renderHome()" },
    { name: 'c-home-failed' + suf, page: C, theme, eval: "window._coachBoot = 'failed'; CoachApp.renderHome()" },
    { name: 'sh-home-search' + suf, page: C, theme, eval: 'CoachApp.openSearch()' },
    { name: 'sh-home-checkins' + suf, page: C, theme, eval: 'CoachApp.openCheckins()' },
    { name: 'sh-home-wins' + suf, page: C, theme, eval: 'CoachApp.openWins()' });
  // Your coaching week (You › Your coaching week, capacity.js) for the demo coach and a brand-new one; a lifter's busy-week sheet.
  // Past the coach's hours (2 h for the phone demo's four lifters: the amber bar and line) and the minutes sheet.
  screens.push({ name: 'c-capacity' + suf, page: C, theme, eval: tab('capacity') }, { name: 'f-capacity' + suf, page: F, theme, eval: tab('capacity') },
    { name: 'c-capacity-over' + suf, page: C, theme, eval: "CoachSettings.set('capacity', { v: 2, hours: 2 }); " + tab('capacity') },
    { name: 'sh-capacity-minutes' + suf, page: C, theme, eval: tab('capacity') + "; setTimeout(() => document.querySelector('.cap-root.is-phone .cap-edit').click(), 400)" },
    { name: 'sh-busy' + suf, page: A, theme, eval: 'BusyWeekUI.open()' });
  if (theme === 'dark') screens.push({ name: 'sh-busy-solo', page: SO, eval: 'BusyWeekUI.open()' }, { name: 'c-lifter-busy', page: C, eval: "CoachLifters.open('demo-a4')" });
  screens.push(
    { name: 'sh-invite' + suf, page: C, theme, eval: 'openInviteModal()' },
    // Clients on the phone (You › Clients) and its sheets, a brand-new coach's, and Remove from roster's own ask.
    { name: 'c-clients' + suf, page: C, theme, eval: tab('clients') },
    { name: 'f-clients' + suf, page: F, theme, eval: tab('clients') },
    { name: 'sh-client' + suf, page: C, theme, eval: tab('clients') + ";ClientsUI.openClient('demo-a3')" },
    { name: 'sh-client-paid' + suf, page: C, theme, eval: "ClientsUI.markPaid('demo-a3')" },
    { name: 'sh-client-package' + suf, page: C, theme, eval: "ClientsUI.editPackage('demo-a2')" },
    // Get paid (beta, pay-links.js): the coach's link sheet, everyone's and one lifter's.
    { name: 'sh-paylink' + suf, page: C, theme, eval: tab('clients') + ";setTimeout(() => PayLinks.openSettings(null), 400)" },
    { name: 'sh-paylink-lifter' + suf, page: C, theme, eval: "PayLinks.openSettings('demo-a3')" },
    { name: 'sh-remove' + suf, page: C, theme, eval: "openRemoveLifterSheet('demo-a2', 'Sarah Kim')" },
    // Monday review on the phone (weekly-note.js openDeck, 30 Oct): the first card, its note (scrolled to the end), a card
    // once sent (gone back to), the end, and the deck opened with nobody due.
    { name: 'sh-wn-deck' + suf, page: C, theme, eval: 'WeeklyNote.openDeck(); true' },
    { name: 'sh-wn-deck-note' + suf, page: C, theme, eval: "WeeklyNote.openDeck(); new Promise(r => setTimeout(() => { const s = document.querySelector('.wnd-card.is-cur .wnd-scroll'); s.scrollTop = s.scrollHeight; r(true); }, 500))" },
    { name: 'sh-wn-deck-sent' + suf, page: C, theme, eval: "WeeklyNote.openDeck(); new Promise(r => setTimeout(() => { document.querySelector('.wnd-card.is-cur [data-wnd=send]').click(); setTimeout(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); setTimeout(() => r(true), 700); }, 1400); }, 600))" },
    { name: 'sh-wn-deck-done' + suf, page: C, theme, eval: "WeeklyNote.openDeck(); new Promise(r => setTimeout(() => { document.querySelector('.wnd-card.is-cur [data-wnd=send]').click(); setTimeout(() => { document.querySelector('.wnd-card.is-cur [data-wnd=skip]').click(); setTimeout(() => r(true), 900); }, 1400); }, 600))" },
    { name: 'sh-wn-deck-empty' + suf, page: C, theme, eval: 'WeeklyNote.openDeck({ rows: [] }); true' },
    // The deck after the review's fixes (30 Oct): the second card (Back in the bar), a send that failed (said on the
    // card above Send), a name too long for two lines; Programs after Delete program kept the block ("No block running").
    { name: 'sh-wn-deck-back' + suf, page: C, theme, eval: "WeeklyNote.openDeck(); new Promise(r => setTimeout(() => { document.querySelector('.wnd-card.is-cur [data-wnd=skip]').click(); setTimeout(() => r(true), 900); }, 600))" },
    { name: 'sh-wn-deck-failed' + suf, page: C, theme, eval: "WeeklyNote.openDeck(); new Promise(r => setTimeout(() => { window.dkSendMessage = async () => false; document.querySelector('.wnd-card.is-cur [data-wnd=send]').click(); setTimeout(() => r(true), 500); }, 600))" },
    { name: 'sh-wn-deck-long' + suf, page: C, theme, eval: "WeeklyNote.openDeck({ rows: [{ athlete: { id: 'zl', name: 'Maximiliano-Alejandro Fernández-Castellanos de la Vega' }, reasons: [] }] }); true" },
    { name: 'c-program-next-block' + suf, page: C, theme, eval: tab('program') + ";new Promise(r => setTimeout(() => { CoachProgram.deleteProgramSheet(Store.get().programs.find(p => p.athleteId === 'demo-a1'), 'demo-a1'); setTimeout(() => { document.querySelector('.cp-del-sheet .rm-go').click(); setTimeout(() => r(true), 900); }, 700); }, 500))" },
    // Delete program and Delete template ask in the app's own sheet, like Remove from roster (30 Oct).
    { name: 'sh-del-program' + suf, page: C, theme, eval: tab('program') + ";setTimeout(() => CoachProgram.deleteProgramSheet(Store.get().programs.find(p => p.athleteId === 'demo-a1'), 'demo-a1'), 400)" },
    { name: 'sh-del-template' + suf, page: C, theme, eval: tab('templates') + ";setTimeout(() => CoachProgram.deleteTemplateSheet(Store.get().programTemplates[0]), 400)" },
    // Lifters past six (24, searched), with two join requests, a pending invite's menu; a paid-up client's sheet.
    { name: 'c-athletes-many' + suf, page: C, theme, eval: "Store.update(st => { for (let i = 0; i < 20; i++) st.athletes.push(Object.assign({}, st.athletes.find(a => a.id === 'demo-a2'), { id: 'demo-x' + i, name: ['Leo', 'Priya', 'Marcus', 'Elena', 'Mei', 'Dev', 'Sofia', 'Jonah', 'Aisha', 'Tom\u00e1s'][i % 10] + ' ' + ['Grant', 'Shah', 'Doyle', 'Rossi', 'Tanaka', 'Patel', 'Alvarez', 'Reed', 'Okafor', 'Silva'][(i * 3) % 10] + (i >= 10 ? ' Jr' : ''), email: 'x' + i + '@demo.com', avatarUrl: null })); });" + tab('athletes') + ";setTimeout(() => { const q = document.querySelector('.ca-search .ca-q'); q.value = 'pri'; q.dispatchEvent(new Event('input')); }, 400)" },
    // New lifters (night C review M5): the demo's two applications with two join requests, as a real coach sees them
    // (the join requests' pills are the approved look: 36 pt with a 44 pt hit area; an application's row is held to 44).
    { name: 'c-athletes-join' + suf, page: C, theme, t44: '.nl-lead', eval: tab('athletes') + ";setTimeout(() => { window._joinReqs = [{ id: 'r1', athleteName: 'Leo Grant', note: 'Meet in March, want a coach for the peak', createdAt: Date.now() - 2 * 86400000 }, { id: 'r2', athleteName: 'Priya Shah', note: '', createdAt: Date.now() - 5 * 3600000 }]; fillNewLifters(document.querySelector('#rosterArea .nl-host')); CoachApp.paintBadges(); }, 400)" },
    { name: 'sh-invite-menu' + suf, page: C, theme, eval: tab('athletes') + ";setTimeout(() => document.querySelector('#invitesList .inv-row-p .ui-icon-btn').click(), 500)" },
    { name: 'sh-client-ok' + suf, page: C, theme, eval: tab('clients') + ";ClientsUI.openClient('demo-a4')" },
    { name: 'sh-athlete' + suf, page: C, theme, eval: "openAthleteSheet('demo-a1')" },
    { name: 'sh-security' + suf, page: C, theme, eval: 'openSecuritySheet()' },
    { name: 'sh-profile' + suf, page: A, theme, eval: 'openProfileSheet()' },
    { name: 'sh-notif' + suf, page: A, theme, eval: 'openNotificationsSheet()' },
    { name: 'sh-plates' + suf, page: A, theme, eval: 'openGymPlatesSheet()' },
    { name: 'sh-import' + suf, page: C, theme, eval: "openSheetImport('demo-a1')" },
    { name: 'sh-thread' + suf, page: C, theme, eval: "openAthleteMessages('demo-a1', 'Arjun Mehta')" },
    // Coach alerts (2026-10-28): last week's report, the sample a new coach gets, the coach's Notifications.
    { name: 'sh-report' + suf, page: C, theme, eval: 'CoachReportUI.open()' },
    { name: 'sh-report-sample' + suf, page: F, theme, eval: 'CoachReportUI.open({ example: true })' },
    { name: 'sh-notif-coach' + suf, page: C, theme, eval: 'openNotificationsSheet()' },
    { name: 'ob-welcome' + suf, page: 'index.html', theme },
    // The welcome's second and third slides (27 Nov: each stands in its own room, Progress's sky and Club's gold).
    { name: 'ob-welcome-2' + suf, page: 'index.html', theme, eval: "new Promise(r => { const d = document.getElementById('nwDeck'); d.scrollTo({ left: d.clientWidth, behavior: 'instant' }); setTimeout(() => r(true), 600); })" },
    { name: 'ob-welcome-3' + suf, page: 'index.html', theme, eval: "new Promise(r => { const d = document.getElementById('nwDeck'); d.scrollTo({ left: d.clientWidth * 2, behavior: 'instant' }); setTimeout(() => r(true), 600); })" },
    { name: 'ob-signup' + suf, page: 'index.html', theme, eval: "obOpen('signup', { role: 'coach' })" },
    { name: 'ob-login' + suf, page: 'index.html', theme, eval: "obOpen('login')" },
    { name: 'ob-login-g' + suf, page: 'index.html', theme, eval: OB_GOOGLE + "obOpen('login')" },
    { name: 'ob-signup-g' + suf, page: 'index.html', theme, eval: OB_GOOGLE + "obOpen('signup', { role: 'coach' }); " + OB_SIGNUP_STEP3 },
    // 18 Dec: the welcome and the sheets follow the phone (dark and light above), and "Weights in: kg | lbs" on the name
    // step: the role cards, a coached lifter's name step (code, Paste, units), Reset password, and a 375 x 667 phone.
    { name: 'ob-signup-roles' + suf, page: 'index.html', theme, eval: "obOpen('signup')" },
    { name: 'ob-signup-lifter' + suf, page: 'index.html', theme, eval: "obOpen('signup', { role: 'athlete' })" },
    { name: 'ob-forgot' + suf, page: 'index.html', theme, eval: "obOpen('login'); setTimeout(() => [...document.querySelectorAll('.ob-sheet .ob-link')].find(b => /Forgot/.test(b.textContent)).click(), 300); true" },
    { name: 'ob-welcome-se' + suf, page: 'index.html', theme, w: 375, h: 667 },
    { name: 'ob-signup-se' + suf, page: 'index.html', theme, w: 375, h: 667, eval: "obOpen('signup', { role: 'solo' })" },
    // Coach challenges (challenges.js): New challenge, and the board from the lifter's side (you marked);
    // Aim for a total (meetday.js): the attempt planner with its row under the plans.
    { name: 'sh-chl-new' + suf, page: C, theme, eval: tab('club') + ';Challenges.openNew()' },
    { name: 'sh-chl-board' + suf, page: A, theme, eval: tab('club') + ";setTimeout(() => { const b = document.querySelector('.chl-mine'); if (b) b.click(); }, 200)" },
    { name: 'sh-planner-aim' + suf, page: C, theme, eval: "openAttemptPlanner('demo-cmeet-p1')" },
    // Imports (import-ui.js, loaded on first use): the intake, a client list against the plan's seats (a full
    // roster and a brand-new coach's 3), a lifter's history with its preview, a workbook's tabs, a guide, the
    // lifter's own import, a program grid in the check.
    { name: 'sh-im-intake' + suf, page: C, theme, eval: "SwitchKit.openIntake({ mode: 'hub' })" },
    { name: 'sh-im-roster' + suf, page: C, theme, eval: "SwitchKit.openIntake({ mode: 'roster', sample: 'roster' })" },
    { name: 'sh-im-roster-fresh' + suf, page: F, theme, eval: "SwitchKit.openIntake({ mode: 'roster', sample: 'roster' })" },
    { name: 'sh-im-history' + suf, page: C, theme, eval: "SwitchKit.openIntake({ mode: 'history', athleteId: 'demo-a1', sample: 'history' })" },
    { name: 'sh-im-tabs' + suf, page: C, theme, eval: "SwitchKit.openIntake({ mode: 'hub', sample: 'workbook' }).then(() => new Promise(r => setTimeout(r, 900)))" },
    { name: 'sh-im-guide' + suf, page: C, theme, eval: "SwitchKit.loadIntake().then(() => ImportGuides.open('truecoach'))" },
    { name: 'sh-im-self' + suf, page: A, theme, eval: "SwitchKit.openIntake({ mode: 'history', self: true, sample: 'history' })" },
    { name: 'sh-im-program' + suf, page: C, theme, eval: "SwitchKit.openIntake({ mode: 'program', athleteId: 'demo-a2', sample: 'grid' }).then(() => new Promise(r => setTimeout(r, 700)))" },
    // Two-factor (2026-10-28): the code prompt a dashboard shows when a session still owes its code, and the
    // one after the password in the app's log-in sheet. Only drawn here: nothing is sent until Verify.
    { name: 'sh-2fa' + suf, page: C, theme, eval: "promptMfaChallenge({ cancelLabel: 'Sign out' }); true" },
    // The same prompt on an open dashboard whose writes are refused: two-factor turned on from another device (29 Oct).
    { name: 'sh-2fa-inplace' + suf, page: A, theme, eval: "promptMfaChallenge({ cancelLabel: 'Sign out', lead: _MFA_IN_PLACE_LEAD }); true" },
    { name: 'ob-2fa' + suf, page: 'index.html', theme, eval: "obOpen('login'); setTimeout(() => promptMfaChallenge(), 400); true" },
    // The overlays the coach roll-out's final review measured (29 Oct): the Ask sheet (Coaching and Support), the
    // bell's list, the first-run tour, Progression rules and the form-check review.
    { name: 'sh-ask' + suf, page: C, theme, eval: 'openAIAssistant(); true' },
    { name: 'sh-ask-support' + suf, page: C, theme, eval: "openAIAssistant(); document.querySelector('.ai-seg-btn[data-mode=support]').click(); true" },
    // The lifter app's Ask, the same sheet as the coach's (30 Oct), on Training and on Support.
    { name: 'sh-ask-a' + suf, page: A, theme, eval: 'openAIAssistant(); true' },
    { name: 'sh-ask-a-support' + suf, page: A, theme, eval: "openAIAssistant(); document.querySelector('.ai-seg-btn[data-mode=support]').click(); true" },
    { name: 'sh-bell' + suf, page: C, theme, eval: "document.querySelector('.sig-bell').click(); true" },
    { name: 'c-rules' + suf, page: C, theme, eval: tab('rules') },
    { name: 'sh-formcheck' + suf, page: C, theme, eval: "CoachLifters.open('demo-a1'); new Promise(r => setTimeout(r, 500)).then(() => { document.querySelector('#lifterPage [data-row=videos]').click(); return new Promise(r => setTimeout(r, 700)); }).then(() => { document.querySelector('[data-fc]').click(); return new Promise(r => setTimeout(r, 900)); })" },
    { name: 'f-tour' + suf, page: F, theme, eval: "localStorage.removeItem('powa-tour-coach-done'); window.replayCoachTour(); true" });
  // Night B (30 Oct). Swap an exercise: the Swap sheet over Train, Train with today's squat swapped (the card's line
  // and Undo), the coach's sheet, Programs and the laptop's lifter page (below) with a swapped session. The meet on the
  // weigh-in: Train's tile and Bodyweight with a meet 14 days out, behind (the triangle). Pull to refresh: Club and
  // Lifters held mid-pull (a touch still down: the screen down, the ring filled).
  screens.push(
    { name: 'sh-swap' + suf, page: A, theme, eval: "openSwapSheet(getCurrentDay().day.exercises[0].id)" },
    { name: 'a-today-swapped' + suf, page: A, theme, eval: "doSwap(getCurrentDay().day.exercises[0].id, 'Pin'); document.querySelectorAll('.toast').forEach(t => t.remove()); true" },
    { name: 'a-today-meet' + suf, page: A, theme, eval: MEET_BEHIND + "; renderToday(); const t = document.querySelector('.tx-weigh').closest('.ts-tile'); t.parentNode.scrollLeft = t.offsetLeft - 16; true" },
    { name: 'a-bodyweight-meet' + suf, page: A, theme, eval: MEET_BEHIND + ';' + tab('bodyweight') },
    { name: 'sh-athlete-swap' + suf, page: C, theme, eval: SWAP_INJ + "; openAthleteSheet('demo-a1')" },
    { name: 'c-program-swap' + suf, page: C, theme, eval: SWAP_INJ + ';' + tab('program') },
    { name: 'a-club-pull' + suf, page: A, theme, eval: tab('club') + ';' + PULL_HOLD },
    { name: 'c-athletes-pull' + suf, page: C, theme, eval: tab('athletes') + ';' + PULL_HOLD },
    // The Night B fixes: the split card (the top set logged, the back-offs a pin squat after it, the cue once) and the
    // meet's line off pace in pounds on Train's tile and on Bodyweight.
    { name: 'a-today-split' + suf, page: A, theme, eval: "toggleSet(getCurrentDay().day.exercises[0].id, 0, true, { rpe: 8.5 }); doSwap(getCurrentDay().day.exercises[0].id, 'Pin'); document.querySelectorAll('.toast').forEach(t => t.remove()); true" },
    { name: 'a-today-meet-lb' + suf, page: A, theme, eval: MEET_PACE_LB + "; renderToday(); const t = document.querySelector('.tx-weigh').closest('.ts-tile'); t.parentNode.scrollLeft = t.offsetLeft - 16; true" },
    { name: 'a-bodyweight-meet-lb' + suf, page: A, theme, eval: MEET_PACE_LB + ';' + tab('bodyweight') });
}
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) {
  for (const p of ['index.html', 'about.html', 'faq.html', 'guides.html', 'guide-rpe.html', 'marketplace.html', 'leaderboard.html', 'exercises.html', 'join.html?code=ABC234', 'reset-password.html', 'privacy.html', 'terms.html', A, SO, C, F]) {
    screens.push({ name: 'w-' + p.replace(/\.html.*/, '') + (p.includes('fresh') ? '-fresh' : p.includes('solo') ? '-solo' : '') + suf, page: p, mode: 'web', w, h });
  }
}
screens.push({ name: 'w-index-l', page: 'index.html', mode: 'web', theme: 'light' }, { name: 'w-index-m-l', page: 'index.html', mode: 'web', w: 390, h: 844, theme: 'light' });
// The website's sign-up modal with "Weights in: kg | lbs" (18 Dec), dark and light, laptop and phone.
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) for (const [theme, t] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-index-signup' + suf + t, page: 'index.html', mode: 'web', w, h, theme, eval: "openSignupModal('solo'); new Promise(r => setTimeout(() => r(true), 1500))" });
// POWALIFTA vs Google Sheets (14 Dec): dark and light, laptop and phone; and the homepage with the roster calculator in use.
screens.push({ name: 'w-vs-google-sheets', page: 'vs-google-sheets.html', mode: 'web' }, { name: 'w-vs-google-sheets-m', page: 'vs-google-sheets.html', mode: 'web', w: 390, h: 844 },
  { name: 'w-vs-google-sheets-l', page: 'vs-google-sheets.html', mode: 'web', theme: 'light' }, { name: 'w-vs-google-sheets-m-l', page: 'vs-google-sheets.html', mode: 'web', w: 390, h: 844, theme: 'light' });
// For coaches (23 Dec): dark and light, laptop, the owner's 1000 px window and phone.
for (const [w, h, suf] of [[1440, 900, ''], [1000, 650, '-t'], [390, 844, '-m']]) for (const [theme, t] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-for-coaches' + suf + t, page: 'for-coaches.html', mode: 'web', w, h, theme });
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) screens.push({ name: 'w-index-pricing' + suf, page: 'index.html', mode: 'web', w, h, eval: "(() => { const n = document.getElementById('rcNum'), f = document.getElementById('rcFee'); n.value = '26'; n.dispatchEvent(new Event('input')); f.value = '120'; f.dispatchEvent(new Event('input')); document.getElementById('scale').scrollIntoView({ block: 'center' }); return true; })()" });
// PROGRAM BUILDER on a laptop (lifter-program.js): the self-coached lifter's Program is the coach desk's editor in solo mode,
// in a frame (coach-preview/desk/programs.html?solo=1). frame: true scans the editor's own page too. SOLO_FR waits for the
// editor, then runs its moves inside it: the three views, the library, a new block's start, and a lifter with no program.
const SOLO_FR = (js) => "(async () => { let f = null; for (let i = 0; i < 60; i++) { f = document.querySelector('.lp-frame'); if (f && f.contentWindow && f.contentWindow.SOLO && f.contentDocument.querySelector('#pd')) break; await new Promise(r => setTimeout(r, 100)); } const w = f.contentWindow, d = w.document; " + js + "; await new Promise(r => setTimeout(r, 700)); return true; })()";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  for (const [w, h, sz] of [[1440, 900, ''], [1280, 720, '-1280']]) screens.push(
    { name: 'a-program-web-solo' + sz + suf, page: SO + '&tab=program', mode: 'web', w, h, theme, frame: true },
    { name: 'a-program-web-solo-week' + sz + suf, page: SO + '&tab=program', mode: 'web', w, h, theme, frame: true, eval: SOLO_FR("d.querySelector('.tb [data-look=\"week\"]').click()") },
    { name: 'a-program-web-solo-block' + sz + suf, page: SO + '&tab=program', mode: 'web', w, h, theme, frame: true, eval: SOLO_FR("d.querySelector('.tb [data-look=\"block\"]').click()") });
  screens.push(
    { name: 'a-program-web-solo-lib' + suf, page: SO + '&tab=program', mode: 'web', w: 1440, h: 900, theme, frame: true, eval: SOLO_FR("d.querySelector('[data-to-queue]').click()") },
    { name: 'a-program-web-solo-start' + suf, page: SO + '&tab=program', mode: 'web', w: 1440, h: 900, theme, frame: true, eval: SOLO_FR("d.querySelector('[data-to-queue]').click(); await new Promise(r => setTimeout(r, 400)); d.querySelector('[data-solo-use]').click()") },
    { name: 'a-program-web-solo-noprog' + suf, page: SO + '&tab=program', mode: 'web', w: 1440, h: 900, theme, frame: true, eval: "Store.update((s) => { s.programs = []; }); document.getElementById('tab-today').click(); document.getElementById('tab-program').click(); " + SOLO_FR('void 0') });
}
// Every other public page (29 Oct: pages.css carries the homepage's look to them), and every public page in the light
// theme too (the website follows the visitor's setting, the homepage too since 3 Nov: the screens set it, below). Offline, the shop is empty, a coach's profile says the coach
// isn't found, email preferences say the link isn't valid; the leaderboard's demo board is local.
const MORE_PUBLIC = ['tools.html', 'tools-dots.html', 'tools-rpe.html', 'tools-plates.html', 'tools-attempts.html', 'data.html', 'switch.html', 'guide-e1rm.html', 'guide-dots.html', 'guide-peaking.html', 'coach-profile.html?id=none', 'unsubscribe.html', 'leaderboard.html?demo=1', '404.html'];
const ALL_PUBLIC = ['about.html', 'faq.html', 'guides.html', 'guide-rpe.html', 'marketplace.html', 'leaderboard.html', 'exercises.html', 'join.html?code=ABC234', 'reset-password.html', 'privacy.html', 'terms.html'].concat(MORE_PUBLIC);
const pubName = (p) => 'w-' + p.replace(/\.html.*/, '') + (p.includes('demo=1') ? '-demo' : '');
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) {
  for (const p of MORE_PUBLIC) screens.push({ name: pubName(p) + suf, page: p, mode: 'web', w, h });
  for (const p of ALL_PUBLIC) screens.push({ name: pubName(p) + suf + '-l', page: p, mode: 'web', w, h, theme: 'light' });
}
// BRING YOUR SPREADSHEET (sheet-preview.js): the page empty and with the sample read, dark and light, laptop and phone.
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) for (const [theme, t] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-bring-sheet' + suf + t, page: 'bring-your-spreadsheet.html', mode: 'web', w, h, theme },
  { name: 'w-bring-sheet-read' + suf + t, page: 'bring-your-spreadsheet.html', mode: 'web', w, h, theme, eval: "document.getElementById('spSample').click(); new Promise(r => setTimeout(() => r(true), 600))" });
// COACH PAGE (coach-page.js, 14 Dec): the public page's demo (full, empty, applications off, branded), dark and light,
// laptop and phone; the coach's My public page (phone, both themes) and the lifter's own choices.
for (const [w, h, suf] of [[1440, 900, ''], [390, 844, '-m']]) for (const [theme, t] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-coach-page' + suf + t, page: 'coach-profile.html?demo=1', mode: 'web', w, h, theme },
  { name: 'w-coach-page-empty' + suf + t, page: 'coach-profile.html?demo=1&empty=1', mode: 'web', w, h, theme },
  { name: 'w-coach-page-closed' + suf + t, page: 'coach-profile.html?demo=1&closed=1', mode: 'web', w, h, theme },
  { name: 'w-coach-page-brand' + suf + t, page: 'coach-profile.html?demo=1&brand=1', mode: 'web', w, h, theme });
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'sh-coach-page' + suf, page: C, theme, eval: "CoachPage.open(); new Promise(r => setTimeout(() => r(true), 700))" },
  { name: 'sh-coach-page-lifter' + suf, page: A, theme, eval: "CoachPageLifter.open(); new Promise(r => setTimeout(() => r(true), 500))" });
// The desk's Settings › Plan & seats with Your coaching week (capacity.js), dark and light, with room and past 10 h.
// The desk takes its theme from applyTheme (as w-ws-swap and the rest), not from the stored key alone.
// Retention (14 Dec, retention.js): Archive's sheet, an archived lifter's record, the over-plan grace and Pick who stays, the
// Lifters slot (Archived + the over line), the lifter's "coaching ended / invited you back"; the phone (app layout) and the laptop.
const RT_CLEAN = "document.querySelectorAll('.ui-sheet-veil').forEach(v => v.remove())";
const RT_WAIT = (ms) => 'new Promise(r => setTimeout(() => r(true), ' + (ms || 600) + '))';
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  const L = theme === 'light' ? "applyTheme('light'); " : '';
  screens.push(
    { name: 'rt-archive' + suf, page: C, theme, eval: RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; const a = Store.get().athletes[0]; PowaRetention.archive(a.id, a.name); return " + RT_WAIT() + "; })" },
    { name: 'rt-record' + suf, page: C, theme, eval: RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; return PowaRetention.load(); }).then(() => { PowaRetention.openRecord('demo-arch-1'); return " + RT_WAIT() + "; })" },
    { name: 'rt-grace' + suf, page: C + '&over=1', theme, eval: RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; PowaRetention.openGrace(); return " + RT_WAIT() + "; })" },
    { name: 'rt-pick' + suf, page: C + '&over=1', theme, eval: RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; PowaRetention.openPick(); document.querySelector('.rt-pick input').click(); return " + RT_WAIT() + "; })" },
    { name: 'rt-lifters' + suf, page: C + '&over=1', theme, eval: RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; " + tab('athletes') + "; return " + RT_WAIT(900) + "; }).then(() => { const s = document.querySelector('.rt-slot'); if (s) s.scrollIntoView({ block: 'center' }); return true; })" },
    { name: 'rt-news' + suf, page: A + '&ended=1&invited=1', theme, eval: RT_WAIT(3200) },
    { name: 'w-rt-grace' + suf, page: C + '&over=1', mode: 'web', theme, eval: L + RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; PowaRetention.openGrace(); return " + RT_WAIT() + "; })" },
    { name: 'w-rt-record' + suf, page: C, mode: 'web', theme, eval: L + RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; return PowaRetention.load(); }).then(() => { PowaRetention.openRecord('demo-arch-1'); return " + RT_WAIT() + "; })" },
    { name: 'w-rt-lifters' + suf, page: C + '#roster', mode: 'web', theme, eval: L + RT_WAIT(1700) + ".then(() => { const s = document.querySelector('.cl-scroll .rt-slot'); if (s) s.scrollIntoView({ block: 'center' }); return true; })" });
}
// BETA assistant coaches and hand-overs (19 Dec, coach-staff.js): the head's team and Add, the assistant's Helping slot
// and a helped lifter (with the week in edit), a hand-over (incoming, outgoing, start), the lifter's Coach screen with
// Your coaches and the confirm card; the phone (app layout) and the laptop.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  const L = theme === 'light' ? "applyTheme('light'); " : '';
  const SF = (js, ms) => RT_WAIT(1700) + ".then(() => { " + RT_CLEAN + "; " + js + "; return " + RT_WAIT(ms || 700) + "; })";
  const HELPED = "const t = PowaStaff._state.ov.as_staff[0]; PowaStaff.openLifter(t, t.lifters[0])";
  screens.push(
    { name: 'cst-you' + suf, page: C, theme, eval: SF(tab('you') + "; setTimeout(() => { const r = document.getElementById('youStaff'); if (r) r.scrollIntoView({ block: 'center' }); }, 500)", 1000) },
    { name: 'cst-team' + suf, page: C, theme, eval: SF('PowaStaff.openTeam()') },
    { name: 'cst-add' + suf, page: C, theme, eval: SF('PowaStaff.openAdd()') },
    { name: 'cst-add-chosen' + suf, page: C, theme, eval: SF("PowaStaff.openAdd(); setTimeout(() => document.querySelectorAll('.cst-seg button')[1].click(), 450)", 900) },
    { name: 'cst-lifters' + suf, page: C, theme, eval: SF(tab('athletes') + "; setTimeout(() => { const s = document.querySelector('.cst-slot'); if (s) s.scrollIntoView({ block: 'start' }); }, 700)", 1100) },
    { name: 'cst-helped' + suf, page: C, theme, eval: SF(HELPED, 1000) },
    { name: 'cst-helped-edit' + suf, page: C, theme, eval: SF(HELPED + "; setTimeout(() => document.querySelector('.cst-edit').click(), 800)", 1300) },
    { name: 'cst-handover-in' + suf, page: C, theme, eval: SF('PowaStaff.openHandover(PowaStaff._state.ho[0])') },
    { name: 'cst-handover-start' + suf, page: C, theme, eval: SF("const a = Store.get().athletes[1]; PowaStaff.startHandover(a.id, a.name)") },
    { name: 'cst-lifter-coach' + suf, page: A + '&handover=1', theme, eval: SF(tab('coach') + "; setTimeout(() => { const s = document.querySelector('.cst-lifter-slot'); if (s) s.scrollIntoView({ block: 'start' }); }, 700)", 1100) },
    { name: 'cst-lifter-confirm' + suf, page: A + '&handover=1', theme, eval: SF('PowaStaff.load().then(() => PowaStaff.openHandover(PowaStaff._state.ho[0]))') },
    { name: 'w-cst-staff' + suf, page: C, mode: 'web', theme, eval: L + SF("deskGo('settings', { sec: 'staff' })") },
    { name: 'w-cst-handovers' + suf, page: C, mode: 'web', theme, eval: L + SF("deskGo('settings', { sec: 'handovers' })") },
    { name: 'w-cst-lifters' + suf, page: C + '#roster', mode: 'web', theme, eval: L + SF("const s = document.querySelector('.cl-scroll .cst-slot'); if (s) s.scrollIntoView({ block: 'start' })") },
    { name: 'w-cst-helped' + suf, page: C, mode: 'web', theme, eval: L + SF(HELPED, 1000) },
    { name: 'w-cst-add' + suf, page: C, mode: 'web', theme, eval: L + SF('PowaStaff.openAdd()') },
    { name: 'w-cst-lifter-coach' + suf, page: A + '&handover=1', mode: 'web', theme, eval: L + SF(tab('coach'), 1100) });
}
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-capacity' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "deskGo('settings', { sec: 'plan' })" },
  { name: 'w-capacity-over' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "CoachSettings.set('capacity', { v: 2, hours: 10 }); deskGo('settings', { sec: 'plan' })" });
// The desk's Career panel (coach.html at laptop width), dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-career-panel' + suf, page: C, mode: 'web', theme, eval: "Career.openPanel('demo-a1');document.querySelectorAll('.cv-modal .cv-more').forEach(b => b.click())" });
// The desk's Club with the coach's challenge, its whole board, and the planner's Aim for a total, dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-coach-club' + suf, page: C, mode: 'web', theme, eval: "deskGo('club')" },
  { name: 'w-chl-board' + suf, page: C, mode: 'web', theme, eval: "deskGo('club');setTimeout(() => { const b = document.querySelector('.chl-all'); if (b) b.click(); }, 200)" },
  { name: 'w-planner-aim' + suf, page: C, mode: 'web', theme, eval: "openAttemptPlanner('demo-cmeet-p1')" });
// The desk's lifter page with a session where the rack was taken (Swapped for … on the session), dark and light.
// (The desk keeps its own theme, powa-desk-theme: the light screen switches it, applyTheme, as the desk's own toggle does.)
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-ws-swap' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + SWAP_INJ + "; openAthletePage('demo-a1')" });
// The same swap in the laptop's builder (the lift as written, "Lifted as …") and in Messages' Last sessions, dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-pb-swap' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + SWAP_INJ + "; const p = Store.get().programs.find(x => x.athleteId === 'demo-a1'); const wi = p.weeks.findIndex(w => w.days.some(d => d.exercises.some(e => e.swap))); deskSetPbView('sessions'); deskGo('programs'); const s = document.getElementById('progAthlete'); if (s) { s.value = 'demo-a1'; s.dispatchEvent(new Event('change', { bubbles: true })); } activeWeekIdx = wi; loadProgram(); true" },
  { name: 'w-msg-swap' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + SWAP_INJ + "; deskGo('messages'); new Promise(r => setTimeout(r, 400)).then(() => { dkOpenThread('demo-a1'); return true; })" });
// The desk's program editor (desk-program.js, 2 Nov): Arjun's week, a load cell being typed in, the weeks to the meet
// written as drafts with drafts on (Publish week N is the crimson), Marcus's lifted week (Take 1 suggestion, the Lifted caption), Progress the week's menu, a team's week with every lifter's load, dark
// and light; and the phone's builder on a draft week (its quiet Draft, ⋯ with Publish).
// WK: these screens are the week, day by day. Programs opens on the Block sheet (20 Nov), so each one asks for the week first.
const WK = "deskSetPbView('sessions'); ";
const PB = (theme, js) => (theme === 'light' ? "applyTheme('light'); " : '') + WK + "deskGo('programs'); DeskProgram.openLifter('demo-a1'); " + (js || '');
const CP_DRAFT = "DRAFTS_ON = true; Store.update(s => { const p = s.programs.find(x => x.athleteId === 'demo-a1'); p.weeks[p.weeks.length - 1].draft = true; }); activeWeekIdx = Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks.length - 1; ";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-pb-week' + suf, page: C, mode: 'web', theme, eval: PB(theme) },
  { name: 'w-pb-edit' + suf, page: C, mode: 'web', theme, eval: PB(theme, "new Promise(r => setTimeout(() => { const c = document.querySelector('.dp-cell.dp-l:not([readonly])'); if (c) c.focus(); r(true); }, 300))") },
  { name: 'w-pb-write' + suf, page: C, mode: 'web', theme, eval: "DRAFTS_ON = true; " + PB(theme, "new Promise(r => setTimeout(() => { const g = document.querySelector('.dp-tile-gap'); if (g) g.click(); r(true); }, 300))") },
  { name: 'w-pb-marcus' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + WK + "deskGo('programs'); DeskProgram.openLifter('demo-d3'); setTimeout(() => DeskProgram.pickWeek(0, false), 300)" },
  { name: 'w-pb-progress' + suf, page: C, mode: 'web', theme, eval: PB(theme, "new Promise(r => setTimeout(() => { const b = [...document.querySelectorAll('.dp-rebuild .dp-tool')].find(x => /Progress/.test(x.getAttribute('aria-label'))); if (b) b.click(); r(true); }, 300))") },
  { name: 'w-teams-week' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "deskGo('teams')" },
  { name: 'c-program-draft' + suf, page: C, theme, t44: T44P, eval: CP_DRAFT + tab('program') },
  { name: 'sh-program-menu-draft' + suf, page: C, theme, t44: '.cp-menu', eval: CP_DRAFT + tab('program') + ";setTimeout(() => document.querySelector('.cp-more').click(), 400)" });
// WIDE-C05 (13 Dec): a program for an invited lifter (Jordan, DEMO42): the phone's Lifters with the invite, the builder
// with its waiting line, the start sheet (a new invite: their name, Start writing, the templates); the laptop's Programs
// with the Invited group, the editor's head (Waiting for Jordan to join), the start modal; dark and light.
const IP_NEW = "Store.update(s => { s.invites.push({ code: 'NEWX12', coachId: getCurrentUser().id, email: 'sam.lee@example.com', used: false, createdAt: Date.now() }); }); ";
const IP_WAIT = "new Promise(r => setTimeout(() => r(true), 600))";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'c-lifters-invited' + suf, page: C, theme, eval: tab('athletes') + ";new Promise(r => setTimeout(() => { const x = document.querySelector('#invitesList'); if (x) x.scrollIntoView({ block: 'center' }); r(true); }, 500))" },
  { name: 'c-program-invited' + suf, page: C, theme, t44: T44P, eval: "openInviteProgram('DEMO42'); " + IP_WAIT },
  { name: 'sh-invite-start' + suf, page: C, theme, eval: IP_NEW + "openInviteProgram('NEWX12'); " + IP_WAIT },
  { name: 'w-programs-invited' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "deskGo('programs'); " + IP_WAIT },
  { name: 'w-pb-invited' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + WK + "deskGo('programs'); setTimeout(() => openInviteProgram('DEMO42'), 200); " + IP_WAIT },
  { name: 'w-invite-start' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + IP_NEW + "deskGo('programs'); setTimeout(() => openInviteProgram('NEWX12'), 200); " + IP_WAIT });
// The Programs redo (3 Nov): week 1 as lifted, the week scrolled under the sticky head and days, the add-exercise picker
// (empty and searched), the suggestions popover, Progress's preview, a day's ⋯, Preview as the lifter, the Block view, a
// lifter with no program, a long block of drafts, Teams scrolled, dark and light; 1280 x 720, 1100 x 800 and the folded rail.
const PBW = (theme, js) => PB(theme, "new Promise((r, x) => setTimeout(() => { try { " + js + "; setTimeout(() => r(true), 350); } catch (e) { x(e); } }, 350))");
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-pb-week1' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "DeskProgram.pickWeek(0, false)") },
  { name: 'w-pb-scroll' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "document.getElementById('programArea').scrollTop = 620") },
  { name: 'w-pb-picker' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "document.querySelector('.dp-addex').click()") },
  { name: 'w-pb-picker-q' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "document.querySelector('.dp-addex').click(); const i = document.querySelector('.dp-pick-in'); i.value = 'pause bench 3x4 @7'; i.dispatchEvent(new Event('input'))") },
  { name: 'w-pb-sug' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "document.querySelector('.dp-sugchip').click()") },
  { name: 'w-pb-progpreview' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "DeskProgram.pickWeek(2, false); document.querySelector('.dp-rebuild .dp-tool[aria-label=\"Progress the week\"]').click(); setTimeout(() => { const it = [...document.querySelectorAll('.dk-menu-item')].find(x => /RPE/.test(x.textContent)); if (it) it.click(); }, 150)") },
  { name: 'w-pb-daymenu' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "document.querySelector('.dp-day-more').click()") },
  { name: 'w-pb-preview' + suf, page: C, mode: 'web', theme, eval: PBW(theme, "DeskProgram.preview(true)") },
  { name: 'w-pb-block' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "deskSetPbView('progress'); deskGo('programs'); DeskProgram.openLifter('demo-a1')" },
  { name: 'w-pb-none' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + WK + "deskGo('programs'); DeskProgram.openLifter('demo-d10')" },
  { name: 'w-pb-drafts' + suf, page: C, mode: 'web', theme, eval: "DRAFTS_ON = true; " + PBW(theme, "document.querySelector('.dp-wk-gap, .dp-tile-gap').click()") },
  { name: 'w-teams-scroll' + suf, page: C, mode: 'web', theme, eval: (theme === 'light' ? "applyTheme('light'); " : '') + "deskGo('teams'); setTimeout(() => { const m = document.querySelector('#deskTeams .ds-main'); if (m) m.scrollTop = 420; }, 300)" });
for (const [w, h] of [[1280, 720], [1100, 800]]) screens.push(
  { name: 'w-pb-week-' + w, page: C, mode: 'web', w, h, eval: PB('dark') },
  { name: 'w-pb-marcus-' + w, page: C, mode: 'web', w, h, eval: WK + "deskGo('programs'); DeskProgram.openLifter('demo-d3'); setTimeout(() => DeskProgram.pickWeek(0, false), 300)" });
screens.push({ name: 'w-pb-week-railmin', page: C, mode: 'web', eval: "if (!document.documentElement.classList.contains('rail-min')) dkToggleRail(); " + PB('dark') });
// The Block sheet (20 Nov; w-pb-block is Arjun's at rest): Marcus's lifted block, a cell open for typing, a range picked,
// the sheet scrolled, narrower windows and the folded rail. Every step is guarded, so a build without the sheet still loads.
const BS = (theme, who, js) => (theme === 'light' ? "applyTheme('light'); " : '') + "deskSetPbView('progress'); deskGo('programs'); DeskProgram.openLifter('" + who + "'); "
  + (js ? "new Promise((r, x) => setTimeout(() => { try { " + js + "; setTimeout(() => r(true), 350); } catch (e) { x(e); } }, 400))" : '');
// the Block (15 Dec, third pass): the Week's inputs across the weeks
const BS_CELLS = "[...document.querySelectorAll('#programArea .bs-t input.dp-cell')].filter(i => !i.readOnly && !i.classList.contains('is-missing'))";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-bs-marcus' + suf, page: C, mode: 'web', theme, eval: BS(theme, 'demo-d3') },
  { name: 'w-bs-edit' + suf, page: C, mode: 'web', theme, eval: BS(theme, 'demo-a1', "const td = " + BS_CELLS + "[1]; if (td) { td.focus(); td.value = 'abc'; }") },
  { name: 'w-bs-range' + suf, page: C, mode: 'web', theme, eval: BS(theme, 'demo-a1', "const c = " + BS_CELLS + "; if (c.length > 6) { c[0].focus(); c[6].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: true })); }") },
  { name: 'w-bs-scroll' + suf, page: C, mode: 'web', theme, eval: BS(theme, 'demo-a1', "const a = document.getElementById('programArea'); if (a) a.scrollTop = 620") });
for (const [w, h] of [[1280, 720], [1100, 800], [1000, 650]]) screens.push({ name: 'w-bs-' + w, page: C, mode: 'web', w, h, eval: BS('dark', 'demo-a1') });
screens.push({ name: 'w-bs-railmin', page: C, mode: 'web', eval: "if (!document.documentElement.classList.contains('rail-min')) dkToggleRail(); " + BS('dark', 'demo-a1') });
// The Programs overview (15 Dec, what Programs opens on): one list in the Lifters format, the Templates tab, the list
// scrolled to Written ahead, a brand-new coach's starters.
const PO = (theme, js) => (theme === 'light' ? "applyTheme('light'); " : '') + "_dk.pbMode = 'athletes'; deskGo('programs'); " + (js ? "new Promise(r => setTimeout(() => { " + js + "; setTimeout(() => r(true), 300); }, 300))" : '');
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-po' + suf, page: C, mode: 'web', theme, eval: PO(theme) },
  { name: 'w-po-mine' + suf, page: C, mode: 'web', theme, eval: PO(theme, "document.querySelector('.po .pg-sw-b[data-sec=templates]').click()") },
  { name: 'w-po-rest' + suf, page: C, mode: 'web', theme, eval: PO(theme, "document.getElementById('programArea').scrollTop = 900") },
  { name: 'w-po-fresh' + suf, page: F, mode: 'web', theme, eval: PO(theme) });
for (const [w, h] of [[1280, 720], [1100, 800], [1000, 650]]) screens.push({ name: 'w-po-' + w, page: C, mode: 'web', w, h, eval: PO('dark') });
// The desk's Last week report (coach.html at laptop width), dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push({ name: 'w-report' + suf, page: C, mode: 'web', theme, eval: 'CoachReportUI.open()' });
// Imports on the desk (coach.html at laptop width): the intake, a client list, a lifter's history, a guide, dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-im-intake' + suf, page: C, mode: 'web', theme, eval: "SwitchKit.openIntake({ mode: 'hub' })" },
  { name: 'w-im-roster' + suf, page: C, mode: 'web', theme, eval: "SwitchKit.openIntake({ mode: 'roster', sample: 'roster' })" },
  { name: 'w-im-history' + suf, page: C, mode: 'web', theme, eval: "SwitchKit.openIntake({ mode: 'history', athleteId: 'demo-a1', sample: 'history' })" },
  { name: 'w-im-guide' + suf, page: C, mode: 'web', theme, eval: "SwitchKit.loadIntake().then(() => ImportGuides.open('coachrx'))" });
// The two-factor code prompt on the website (after the password, over the log-in modal) and on the desk, dark and light.
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  // The homepage loads the app on intent (2026-10-29): the modal and the prompt wait for it.
  { name: 'w-2fa-login' + suf, page: 'index.html', mode: 'web', theme, eval: 'PowaApp.load().then(() => { openLoginModal(); promptMfaChallenge(); return true; })' },
  { name: 'w-2fa-login-m' + suf, page: 'index.html', mode: 'web', w: 390, h: 844, theme, eval: 'PowaApp.load().then(() => { openLoginModal(); promptMfaChallenge(); return true; })' },
  { name: 'w-2fa-desk' + suf, page: C, mode: 'web', theme, eval: "promptMfaChallenge({ cancelLabel: 'Sign out' }); true" });

// Night C (30 Oct), dark and light: Stronger than X% (Progress's sheet, the lifter card), meets to calendar (the lifter's
// Meet day sheet, the coach's Meets on the phone and the laptop), the coach's results cards (both cards, a brand-new
// coach's, Home's Strength sheet with its way in), applications (a lead's sheet on the phone and the laptop, Clients on
// the laptop) and the profile's Apply form at desktop and phone width (drawn over the offline profile: the coach list
// needs Supabase, which the scan refuses).
const APPLY = "(() => { const r = document.getElementById('cpRoot'); r.innerHTML = ''; const sec = el('div', { class: 'cp-section' }); const w = el('div', { class: 's-wrap' }); w.appendChild(CoachPageView.applyForm({ id: 'c1', name: 'Sam Ellis', instagram: 'samellis' })); sec.appendChild(w); r.appendChild(sec); return true; })()";
// A signed-in lifter's Request to join (night C review M5), drawn the same way.
const REQUEST = "(() => { const r = document.getElementById('cpRoot'); r.innerHTML = ''; const sec = el('div', { class: 'cp-section' }); const w = el('div', { class: 's-wrap' }); w.appendChild(CoachPageView.requestJoin({ id: 'c1', name: 'Sam Ellis' }, { id: 'l1', name: 'Lee Lifter', coachId: null })); sec.appendChild(w); r.appendChild(sec); return true; })()";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  screens.push(
    { name: 'sh-stronger' + suf, page: A, theme, t44: '.st-sheet', eval: tab('progress') + ";setTimeout(() => openStrongerSheet(), 300)" },
    { name: 'a-lifter-card' + suf, page: A, theme, eval: 'openLifterCardView()' },
    { name: 'sh-meet' + suf, page: A, theme, eval: 'openMeetSheet()' },
    { name: 'c-meets' + suf, page: C, theme, t44: '.md-meet-acts', eval: 'MeetDay.openMeetsScreen()' },
    { name: 'sh-results' + suf, page: C, theme, eval: "CoachYou.openResults('block')" },
    { name: 'sh-results-prs' + suf, page: C, theme, eval: "CoachYou.openResults('prs')" },
    { name: 'f-results' + suf, page: F, theme, eval: 'CoachYou.openResults()' },
    { name: 'sh-movers' + suf, page: C, theme, eval: "document.querySelector('[data-sheet=movers]').click()" },
    { name: 'sh-lead' + suf, page: C, theme, t44: '.cs-lead-sheet', eval: tab('athletes') + ";setTimeout(() => ClientsUI.openLead('demo-app-2'), 300)" },
    { name: 'c-home-newl' + suf, page: C, theme, t44: '.ca-newl', eval: tab('home') + ";setTimeout(() => document.querySelector('.ca-newl').scrollIntoView({ block: 'center' }), 300)" },
    { name: 'w-clients' + suf, page: C, mode: 'web', theme, eval: "deskGo('clients')" },
    { name: 'w-paylink' + suf, page: C, mode: 'web', theme, eval: "deskGo('clients');setTimeout(() => PayLinks.openSettings(null), 400)" },
    { name: 'w-newlifters' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster')" },
    { name: 'w-lead' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster');setTimeout(() => ClientsUI.openLead('demo-app-2'), 300)" },
    { name: 'w-meets' + suf, page: C, mode: 'web', theme, eval: "deskGo('meets')" },
    { name: 'w-profile-apply' + suf, page: 'coach-profile.html?id=none', mode: 'web', theme, eval: APPLY },
    { name: 'w-profile-apply-m' + suf, page: 'coach-profile.html?id=none', mode: 'web', w: 390, h: 844, theme, eval: APPLY },
    { name: 'w-profile-request-m' + suf, page: 'coach-profile.html?id=none', mode: 'web', w: 390, h: 844, theme, eval: REQUEST });
}
// The desk, v3 (2 Nov), dark and light: Today scrolled to Your team, to Where everyone is and to Your list (Today scrolls
// inside #deskToday, which the scan's own scroll doesn't reach), Lifters on each tab with the side card open once, and New
// lifters' list. deskTheme: these set the desk's own key too (powa-desk-theme; the desk never reads powa-theme), so their
// light runs are light.
// Editable meet attempts (13 Dec): the self-coached lifter's sheet (editable, their own plan saved, a refused save),
// meet mode with a call being corrected and a saved result locked, and the coach's board changing a call and editing
// a finished meet's results.
const MEET_IN30 = "localStorage.setItem('powa-meet-date', _addDaysISO(todayISO(), 30));";
const MM_FIX = "localStorage.removeItem('powa-meet-live'); openMeetMode(); setTimeout(() => { document.querySelectorAll('.bouncer, .ui-sheet-veil').forEach(x => x.remove()); [...document.querySelectorAll('.meet-mode button')].find(b => b.innerText === 'Good lift').click(); setTimeout(() => { [...document.querySelectorAll('.mm-chip')][0].click(); setTimeout(() => document.querySelector('.mm-fix').click(), 150); }, 200); }, 300)";
const MM_LOCKED = "localStorage.setItem('powa-meet-live', JSON.stringify((() => { const s = _meetNew(); ['squat', 'bench', 'deadlift'].forEach(l => s.lifts[l].attempts.forEach((a, i) => { a.result = i === 2 && l === 'bench' ? 'no' : 'good'; a.lights = ['white', 'white', 'white']; })); s.done = true; s.saved = true; s.savedId = 'demo-meet-x'; return s; })())); openMeetMode()";
const BOARD_CALL = "openMeetDayBoard('demo-md-1'); setTimeout(() => { const ev = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); ev('g'); ev('g'); setTimeout(() => document.querySelector('.md-att[data-key=\"md-l1|squat|1\"]').click(), 200); }, 700)";
const BOARD_FIX = "openMeetDayBoard('demo-md-1'); setTimeout(() => { const ev = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); ev('g'); ev('g'); setTimeout(() => { MeetDay._board().day.status = 'done'; MeetDay._board().fix = true; MeetDay._board().sel = 'md-l1|squat|1'; document.querySelector('.md-att[data-key=\"md-l1|squat|2\"]').click(); document.querySelector('.md-att[data-key=\"md-l1|squat|1\"]').click(); }, 200); }, 700)";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'sh-meet-own-edit' + suf, page: SO, theme, eval: MEET_IN30 + 'openMeetSheet()' },
  { name: 'sh-meet-own-saved' + suf, page: SO, theme, eval: MEET_IN30 + "openMeetSheet(); setTimeout(() => document.querySelector('.ml-step[aria-label=\"Squat third heavier\"]').click(), 500)" },
  { name: 'sh-meet-own-failed' + suf, page: SO, theme, eval: MEET_IN30 + "window._demoMode = false; DB.saveAttemptPlan = async () => ({ ok: false, error: new Error('permission denied') }); DB.saveMeet = async (m) => Object.assign({ id: 'x-meet' }, m); openMeetSheet(); setTimeout(() => document.querySelector('.ml-step[aria-label=\"Squat third heavier\"]').click(), 500)" },
  { name: 'a-meetmode-fix' + suf, page: SO, theme, eval: MM_FIX },
  { name: 'a-meetmode-locked' + suf, page: SO, theme, eval: MM_LOCKED },
  { name: 'w-coach-board-call' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: BOARD_CALL },
  { name: 'w-coach-board-fix' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: BOARD_FIX });
const TODAY_AT = (sel) => "deskGo('today'); new Promise((r) => setTimeout(() => { const h = document.getElementById('deskToday'), n = document.querySelector('" + sel + "'); h.scrollTop = n.getBoundingClientRect().top - h.getBoundingClientRect().top + h.scrollTop - 16; r(true); }, 500))";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-coach-today-team' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.ov-band') },
  { name: 'w-coach-today-season' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.cl-c-season') },
  { name: 'w-coach-today-list' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.cl-yl') },
  // Overview (14 Dec): the week below the strip, 1280x720, a new coach after Copy link (the link and the QR in place), a
  // roster of three (a line per lifter), and the narrowest desk.
  { name: 'w-coach-overview-week' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.ov-below') },
  { name: 'w-coach-overview-1280' + suf, page: C, mode: 'web', w: 1280, h: 720, theme, deskTheme: true, eval: "deskGo('today')" },
  { name: 'w-coach-overview-1100' + suf, page: C, mode: 'web', w: 1100, h: 760, theme, deskTheme: true, eval: "deskGo('today')" },
  { name: 'w-coach-overview-fresh-link' + suf, page: F, mode: 'web', theme, deskTheme: true, eval: "deskGo('today'); setTimeout(() => { document.querySelector('.ov-inv [data-ov=\"copy\"]').click(); setTimeout(() => document.querySelector('.ov-inv [data-ov=\"qr\"]').click(), 200); }, 300)" },
  { name: 'w-coach-overview-few' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "Store.update(s => { s.athletes = s.athletes.slice(0, 3); s.invites = []; }); deskGo('roster'); deskGo('today')" },
  { name: 'w-coach-lifters' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster')" },
  // The session as a table (dkOpenSession, 13 Dec) at 1440, 1280 and 1100; a day not logged; the comment open.
  { name: 'w-coach-session' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "openAthletePage('demo-a3'); setTimeout(() => dkOpenSession('demo-a3', { date: sessionListFor('demo-a3').done.find(x => /Squat/.test(x.title)).date }), 600)" },
  { name: 'w-coach-session-1280' + suf, page: C, mode: 'web', w: 1280, h: 720, theme, deskTheme: true, eval: "openAthletePage('demo-a3'); setTimeout(() => dkOpenSession('demo-a3', { date: sessionListFor('demo-a3').done[0].date }), 600)" },
  { name: 'w-coach-session-1100' + suf, page: C, mode: 'web', w: 1100, h: 700, theme, deskTheme: true, eval: "openAthletePage('demo-a1'); setTimeout(() => dkOpenSession('demo-a1', { date: sessionListFor('demo-a1').done.find(x => / \\+ /.test(x.title)).date }), 600)" },
  { name: 'w-coach-session-unlogged' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "openAthletePage('demo-a1'); setTimeout(() => dkOpenSession('demo-a1', { wi: 0, di: 2 }), 600)" },
  { name: 'w-coach-session-comment' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "openAthletePage('demo-a3'); setTimeout(() => { dkOpenSession('demo-a3', { date: sessionListFor('demo-a3').done[0].date }); setTimeout(() => [...document.querySelectorAll('.dk-sesm-acts button')].find(b => /Comment|Answer/.test(b.innerText)).click(), 200); }, 600)" },
  { name: 'w-coach-view-check' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster', { view: 'check' })" },
  { name: 'w-coach-view-meet' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster', { view: 'meet' })" },
  { name: 'w-coach-view-pain' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster', { view: 'pain' }); setTimeout(() => CoachLifters.select('demo-a2'), 300)" },
  { name: 'w-coach-view-quiet' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster', { view: 'quiet' })" },
  { name: 'w-coach-lifters-card' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster'); setTimeout(() => dkOpenCard('notes'), 300)" },
  { name: 'w-newlifters-sheet' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('roster'); setTimeout(() => document.querySelector('.cl-newl').click(), 300)" });
// The coach's day on the laptop (desk-day.js, 3 Nov), dark and light: Today scrolled to Training today, This week, Wins and
// the Check-ins card; a lifter's page scrolled to the week, the meet plan, readiness and pain and the timeline (Arjun; Sarah
// in the Pain view; a brand-new lifter with nothing yet), the timeline on a chip, and three lifters picked on the list.
const PAGE_AT = (id, sel, view) => "deskGo('roster'" + (view ? ", { view: '" + view + "' }" : '') + "); new Promise((r) => setTimeout(() => { CoachLifters.select('" + id + "'); setTimeout(() => { const pg = document.getElementById('clPage'), n = document.querySelector('" + sel + "'); if (pg && n) pg.scrollTop = n.offsetTop - 24; r(true); }, 300); }, 400))";
const PICK3 = "deskGo('roster'); new Promise((r) => setTimeout(() => { const rows = document.querySelectorAll('.cl-desk .cl-row'); [1, 2, 3].forEach((i) => rows[i].querySelector('.cl-pick').dispatchEvent(new MouseEvent('click', { bubbles: true }))); r(true); }, 500))";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) screens.push(
  { name: 'w-coach-today-training' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.ov-day') },
  { name: 'w-coach-today-week' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.dd-ag') },
  { name: 'w-coach-today-wins' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.dd-wins') },
  { name: 'w-coach-today-checkins' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TODAY_AT('.ov-band [data-tile="health"]') },   // 15 Dec: check-ins live in the band's Roster health
  { name: 'w-coach-lifter-week' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-wk') },
  { name: 'w-coach-lifter-meet' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-mp') },
  { name: 'w-coach-lifter-ready' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-a2', '.dd-rdc', 'pain') },
  { name: 'w-coach-lifter-history' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-tlc') },
  { name: 'w-coach-lifter-history-msgs' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-tlc') + ".then(() => { document.querySelector('.dd-tlc .cl-tab[data-dd-tl=\"messages\"]').click(); return true; })" },
  { name: 'w-coach-lifter-new' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PAGE_AT('demo-d10', '.dd-tlc') },
  { name: 'w-coach-lifters-picked' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: PICK3 });
// …at a smaller laptop (1280 x 720) and the folded rail at 1100 x 800: the same blocks, composed for the width.
for (const [w, h, sz] of [[1280, 720, '-1280'], [1100, 800, '-1100']]) screens.push(
  { name: 'w-coach-today-training' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: TODAY_AT('.ov-day') },
  { name: 'w-coach-today-week' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: TODAY_AT('.dd-ag') },
  { name: 'w-coach-today-wins' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: TODAY_AT('.dd-wins') },
  { name: 'w-coach-lifter-week' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-wk') },
  { name: 'w-coach-lifter-meet' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-mp') },
  { name: 'w-coach-lifter-ready' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: PAGE_AT('demo-a2', '.dd-rdc') },
  { name: 'w-coach-lifter-history' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: PAGE_AT('demo-a1', '.dd-tlc') });
// The desk, v3 drop 2 (3 Nov), dark and light: Teams (list | week, each lifter's loads scrolled to, a load being changed,
// the push preview, a coach with no team), Club (a member's, everyone on the board, a coach in no club), Settings (the
// overview, each section in place, a brand-new coach's). Teams and Programs scroll inside their own pane, so the loads are
// scrolled to by the eval.
const TEAMS_AT = (js) => "deskGo('teams'); new Promise((r) => setTimeout(() => { " + (js || '') + " r(true); }, 400))";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  screens.push(
    { name: 'w-teams-list' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('teams')" },
    { name: 'w-teams-loads' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TEAMS_AT("const m = document.querySelector('#deskTeams .ds-main'), l = document.querySelector('.ds-loads'); if (m && l) m.scrollTop = l.offsetTop - 100;") },
    { name: 'w-teams-chip' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TEAMS_AT("const m = document.querySelector('#deskTeams .ds-main'), l = document.querySelector('.ds-loads'); if (m && l) m.scrollTop = l.offsetTop - 100; const c = document.querySelector('.ds-lrow .ds-lchip.lift-bench'); if (c) c.click();") },
    { name: 'w-teams-push' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: TEAMS_AT("const b = document.querySelector('#deskTeams .dp-act .is-primary'); if (b) b.click();") },
    { name: 'w-teams-empty' + suf, page: F, mode: 'web', theme, deskTheme: true, eval: "deskGo('teams')" },
    { name: 'w-club-desk' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('club')" },
    { name: 'w-club-board-all' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('club'); new Promise((r) => setTimeout(() => { const s = document.querySelectorAll('.cb-board .pg-sw-b')[1]; if (s) s.click(); setTimeout(() => { const b = document.querySelector('.cb-board .cb-more'); if (b) b.click(); r(true); }, 200); }, 600))" },
    { name: 'w-club-join' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "window._demoClubLeft = true; deskGo('club')" },
    { name: 'w-set-overview' + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('settings', { sec: null })" },
    { name: 'w-set-fresh' + suf, page: F, mode: 'web', theme, deskTheme: true, eval: "deskGo('settings', { sec: null })" });
  ['profile', 'plan', 'checkins', 'rules', 'brand', 'market', 'athletes', 'prefs', 'keys', 'help'].forEach((k) => screens.push(
    { name: 'w-set-' + k + suf, page: C, mode: 'web', theme, deskTheme: true, eval: "deskGo('settings', { sec: '" + k + "' })" }));
}
// The same screens at the smaller laptop sizes and with the sidebar folded (dark).
for (const [w, h, sz] of [[1280, 720, '-1280'], [1100, 800, '-1100']]) screens.push(
  { name: 'w-teams-list' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: "deskGo('teams')" },
  { name: 'w-club-desk' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: "deskGo('club')" },
  { name: 'w-club-join' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: "window._demoClubLeft = true; deskGo('club')" },
  { name: 'w-set-overview' + sz, page: C, mode: 'web', w, h, deskTheme: true, eval: "deskGo('settings', { sec: null })" });
screens.push({ name: 'w-teams-list-railmin', page: C, mode: 'web', deskTheme: true, eval: "if (!document.documentElement.classList.contains('rail-min')) dkToggleRail(); deskGo('teams')" },
  { name: 'w-club-desk-railmin', page: C, mode: 'web', deskTheme: true, eval: "if (!document.documentElement.classList.contains('rail-min')) dkToggleRail(); deskGo('club')" },
  { name: 'w-set-overview-railmin', page: C, mode: 'web', deskTheme: true, eval: "if (!document.documentElement.classList.contains('rail-min')) dkToggleRail(); deskGo('settings', { sec: null })" });
// The Feedback box (feedback.js, 3 Nov), dark and light: the sheet on an idea, a problem with its details open, sending,
// sent (the demo's "nothing is sent"), and a send that failed (the demo switched off for the eval, the send refused):
// in the lifter app and the coach phone (the iPhone layout), and on the laptop's dialog at 1440×800.
const FB_TEXT = "const t = document.querySelector('.fb-text'); t.value = 'The Log set button did nothing on my second set. I tapped it three times, then it logged all three at once.'; t.dispatchEvent(new Event('input'));";
const FB = (kind, then) => "PowaFeedback.open(" + (kind ? "{ kind: '" + kind + "' }" : '') + "); new Promise((r) => setTimeout(() => { " + (then || '') + " setTimeout(() => r(true), 500); }, 500))";
const FB_PEEK = FB_TEXT + " document.querySelector('.fb-peek').click();";
const FB_SEND = FB_TEXT + " document.querySelector('.fb-send').click();";
const FB_FAIL = "window._demoMode = false; DB.sendFeedback = async () => ({ ok: false, status: 500, error: 'save_failed' }); ";
const FB_HANG = "window._demoMode = false; DB.sendFeedback = () => new Promise(() => {}); ";
for (const [theme, suf] of [['dark', ''], ['light', '-l']]) {
  for (const [page, tag] of [[A, 'a'], [C, 'c']]) screens.push(
    { name: 'sh-fb-' + tag + '-idea' + suf, page, theme, t44: '.fb-sheet', eval: FB() },
    { name: 'sh-fb-' + tag + '-problem' + suf, page, theme, t44: '.fb-sheet', eval: FB('problem', FB_PEEK) },
    { name: 'sh-fb-' + tag + '-sending' + suf, page, theme, t44: '.fb-sheet', eval: FB_HANG + FB('problem', FB_SEND) },
    { name: 'sh-fb-' + tag + '-sent' + suf, page, theme, t44: '.fb-sheet', eval: FB('idea', FB_SEND) },
    { name: 'sh-fb-' + tag + '-error' + suf, page, theme, t44: '.fb-sheet', eval: FB_FAIL + FB('problem', FB_SEND) });
  screens.push({ name: 'sh-fb-solo' + suf, page: SO, theme, t44: '.fb-sheet', eval: FB('problem') });
  for (const [st, js] of [['idea', FB()], ['problem', FB('problem', FB_PEEK)], ['sending', FB_HANG + FB('problem', FB_SEND)], ['sent', FB('problem', FB_SEND)], ['error', FB_FAIL + FB('problem', FB_SEND)]])
    screens.push({ name: 'w-fb-' + st + suf, page: C, mode: 'web', w: 1440, h: 800, theme, deskTheme: true, eval: js });
  screens.push({ name: 'w-fb-rail' + suf, page: C, mode: 'web', w: 1440, h: 800, theme, deskTheme: true });
}
// Never the live services: the screens are demos and public pages, but a public page still calls Supabase (the
// coach list, the leaderboard, join.html's invite_preview, which counts toward a rate limit) and Plausible (a
// pageview per screen). Both are refused before they leave this machine: by name in the browser (nothing resolves)
// and by route in every context (HTTP and WebSockets). The pages then draw their offline states, as with no network.
const LIVE_HOSTS = ['supabase.co', 'plausible.io'];
const LIVE_URL = new RegExp('^(https?|wss?)://([^/?#]*\\.)?(' + LIVE_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|') + ')(:\\d+)?([/?#]|$)', 'i');
let liveRefused = 0;
// A run of some screens only: UISCAN_ONLY=<regex on the screen name>, e.g. UISCAN_ONLY='^w-(index|join)'.
const ONLY = process.env.UISCAN_ONLY ? new RegExp(process.env.UISCAN_ONLY) : null;
const run = ONLY ? screens.filter((s) => ONLY.test(s.name)) : screens;

const EXE = process.env.CHROME_PATH || undefined;
const browser = await chromium.launch(Object.assign(EXE ? { executablePath: EXE } : {},
  { args: ['--host-resolver-rules=' + LIVE_HOSTS.map((h) => `MAP ${h} ~NOTFOUND, MAP *.${h} ~NOTFOUND`).join(', ')] }));

function scan([isApp, t44, under]) {   // under: the colour behind a page scanned in a frame (its own page is transparent)
  const vw = innerWidth;
  const out = [];
  const lab = (e) => {
    if (!e) return '?';
    const cls = (typeof e.className === 'string' && e.className.trim()) ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const t = (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 36);
    return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + cls + (t ? ' "' + t + '"' : '');
  };
  const styleCache = new Map();
  const cs = (e) => { let s = styleCache.get(e); if (!s) { s = getComputedStyle(e); styleCache.set(e, s); } return s; };
  const shown = (e) => {
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const s = cs(n);
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false;
      if (n.hasAttribute('hidden')) return false;
    }
    return true;
  };
  // The part of an element's box that can actually be seen: clipped by every overflow ancestor.
  const clipCache = new Map();
  const clipOf = (e) => {
    if (clipCache.has(e)) return clipCache.get(e);
    let r = { l: -1e9, t: -1e9, r: 1e9, b: 1e9 };
    const p = e.parentElement;
    if (p && p !== document.body && p !== document.documentElement) {
      const pr = clipOf(p);
      r = { l: pr.l, t: pr.t, r: pr.r, b: pr.b };
      const s = cs(p);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = p.getBoundingClientRect();
        if (s.overflowX !== 'visible') { r.l = Math.max(r.l, b.left); r.r = Math.min(r.r, b.right); }
        if (s.overflowY !== 'visible') { r.t = Math.max(r.t, b.top); r.b = Math.min(r.b, b.bottom); }
      }
      if (s.position === 'fixed') { /* a fixed parent resets nothing for its children's clip */ }
    }
    clipCache.set(e, r);
    return r;
  };
  const visRect = (e, rect) => {
    const b = rect || e.getBoundingClientRect();
    const c = clipOf(e);
    const r = { l: Math.max(b.left, c.l), t: Math.max(b.top, c.t), r: Math.min(b.right, c.r), b: Math.min(b.bottom, c.b) };
    return (r.r - r.l > 1 && r.b - r.t > 1) ? r : null;
  };
  const layerOf = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const p = cs(n).position; if (p === 'fixed' || p === 'sticky') return n; } return null; };
  const inter = (a, b) => ({ w: Math.min(a.r, b.r) - Math.max(a.l, b.l), h: Math.min(a.b, b.b) - Math.max(a.t, b.t) });
  const skip = (e) => !!e.closest('.toast, #toast, .demo-banner, .s-marquee, [data-scan-skip]');

  // 1. sideways scroll
  const sw = document.scrollingElement.scrollWidth;
  if (sw > vw + 1) out.push({ type: 'page-overflow-x', detail: sw + 'px wide on a ' + vw + 'px screen' });
  document.querySelectorAll('.dash-main, main').forEach(m => { if (m.scrollWidth > m.clientWidth + 1 && cs(m).overflowX !== 'visible') out.push({ type: 'main-overflow-x', el: lab(m), detail: m.scrollWidth + ' > ' + m.clientWidth }); });

  // 2. text rects
  const texts = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => n.textContent.trim() ? 1 : 2 });
  while (tw.nextNode()) {
    const n = tw.currentNode, p = n.parentElement;
    if (!p || skip(p) || !shown(p) || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'TEXTAREA'].includes(p.tagName)) continue;
    // Visually hidden on purpose (a screen-reader label in a 1px clipped box).
    if (p.clientWidth <= 1 && p.clientHeight <= 1 && cs(p).position === 'absolute') continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    // Text clipped by its own box (a line clamp's hidden lines: overflow hidden on the text's parent) is not on screen
    // (LOOK-20, 9 Dec: a 3-line clamp's laid-out 4th line was reported over the line under the box).
    const ps = cs(p), pb = (ps.overflowX !== 'visible' || ps.overflowY !== 'visible') ? p.getBoundingClientRect() : null;
    [...rg.getClientRects()].forEach(r0 => { let r = visRect(p, r0); if (r && pb) { if (ps.overflowY !== 'visible') { r.t = Math.max(r.t, pb.top); r.b = Math.min(r.b, pb.bottom); } if (ps.overflowX !== 'visible') { r.l = Math.max(r.l, pb.left); r.r = Math.min(r.r, pb.right); } } if (r && r.r - r.l > 2 && r.b - r.t > 4) texts.push({ n, p, r, layer: layerOf(p), s: n.textContent.trim().slice(0, 30) }); });
  }
  const seen = new Set();
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (a.n === b.n || a.layer !== b.layer) continue;
    const x = inter(a.r, b.r);
    if (x.w > 2 && x.h > 4) {
      const k = lab(a.p) + '|' + lab(b.p);
      if (seen.has(k)) continue; seen.add(k);
      out.push({ type: 'text-overlap', el: lab(a.p), other: lab(b.p), detail: '"' + a.s + '" × "' + b.s + '" (' + Math.round(x.w) + '×' + Math.round(x.h) + ')' });
    }
  }

  // 3. controls overlapping controls
  const ctrls = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], label.switch')]
    .filter(e => !skip(e) && shown(e)).map(e => {
      // Inline links that wrap have one box per line: test those, not the bounding box.
      const inline = cs(e).display === 'inline';
      const rs = (inline ? [...e.getClientRects()] : [e.getBoundingClientRect()]).map(r0 => visRect(e, r0)).filter(Boolean);
      return { e, r: rs[0], rs, layer: layerOf(e) };
    }).filter(o => o.r);
  const isField = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
  const inside = (a, b) => a.l >= b.l - 1 && a.r <= b.r + 1 && a.t >= b.t - 1 && a.b <= b.b + 1;
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    const a = ctrls[i], b = ctrls[j];
    if (a.layer !== b.layer || a.e.contains(b.e) || b.e.contains(a.e)) continue;
    // A button that sits inside a field on purpose (show password, paste, clear).
    if ((isField(a.e) && inside(b.r, a.r)) || (isField(b.e) && inside(a.r, b.r))) continue;
    let worst = null;
    a.rs.forEach(ra => b.rs.forEach(rb => { const x = inter(ra, rb); if (x.w > 3 && x.h > 3 && (!worst || x.w * x.h > worst.w * worst.h)) worst = x; }));
    if (worst) out.push({ type: 'control-overlap', el: lab(a.e), other: lab(b.e), detail: Math.round(worst.w) + '×' + Math.round(worst.h) });
  }

  // 4. text cut off by its own box (no ellipsis, no line clamp on purpose)
  document.querySelectorAll('body *').forEach(e => {
    if (skip(e) || !shown(e)) return;
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
    if (e.clientWidth <= 2 || e.clientHeight <= 2) return;   // screen-reader-only text, hidden on purpose
    const s = cs(e);
    const clipX = s.overflowX === 'hidden' || s.overflowX === 'clip';
    const clipY = s.overflowY === 'hidden' || s.overflowY === 'clip';
    const clamp = s.webkitLineClamp && s.webkitLineClamp !== 'none';
    if (clipX && s.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 2) out.push({ type: 'text-clipped-x', el: lab(e), detail: e.scrollWidth + ' > ' + e.clientWidth });
    if (clipY && !clamp && e.scrollHeight > e.clientHeight + 3 && e.clientHeight > 0) out.push({ type: 'text-clipped-y', el: lab(e), detail: e.scrollHeight + ' > ' + e.clientHeight });
  });

  // 5. things poking out of the screen sideways (not inside a sideways scroller)
  document.querySelectorAll('body *').forEach(e => {
    if (skip(e) || !shown(e)) return;
    const b = e.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) return;
    if (b.right <= vw + 1 && b.left >= -1) return;
    const c = clipOf(e);
    if (c.r <= vw + 1 && c.l >= -1) return;   // clipped by a scroller or an overflow box
    if (e.parentElement && (e.parentElement.getBoundingClientRect().right > vw + 1 || e.parentElement.getBoundingClientRect().left < -1)) return;  // report the outermost only
    out.push({ type: 'escapes-screen', el: lab(e), detail: 'left ' + Math.round(b.left) + ', right ' + Math.round(b.right) + ' on ' + vw });
  });

  // 6. tiny tap targets in the app: under 28 pt anywhere; under 44 pt inside a screen's t44 parts (the newer screens
  // are held to the finger's 44 pt: night C review M9 found two at 34 and 40 that 28 let through).
  if (isApp) ctrls.forEach(o => {
    const b = o.e.getBoundingClientRect();
    if (o.e.closest('p, li > span, .ui-row-sub')) return;   // inline text links
    const min = t44 && o.e.closest(t44) ? 44 : 28;
    if ((b.width < min || b.height < min) && b.width > 0) out.push({ type: 'small-target', el: lab(o.e), detail: Math.round(b.width) + '×' + Math.round(b.height) + (min === 44 ? ' (44 pt part)' : '') });
  });

  // 8. buttons side by side that don't match: different heights or tops in one row
  const parents = new Set(ctrls.filter(o => /^(BUTTON|A)$/.test(o.e.tagName) && o.e.classList.contains('btn')).map(o => o.e.parentElement));
  parents.forEach(p => {
    if (!p || skip(p)) return;
    const kids = [...p.children].filter(k => /^(BUTTON|A)$/.test(k.tagName) && k.classList.contains('btn') && shown(k)).map(k => ({ k, r: k.getBoundingClientRect() })).filter(o => o.r.width > 0);
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].r, b = kids[j].r;
      const sameRow = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;
      if (!sameRow) continue;
      if (Math.abs(a.height - b.height) > 2 || Math.abs(a.top - b.top) > 2) out.push({ type: 'row-mismatch', el: lab(kids[i].k), other: lab(kids[j].k), detail: 'h ' + Math.round(a.height) + ' vs ' + Math.round(b.height) + ', top ' + Math.round(a.top) + ' vs ' + Math.round(b.top) });
    }
  });

  // 9. controls poking out of the card they sit in
  ctrls.forEach(o => {
    const box = o.e.parentElement && o.e.parentElement.closest('.card, .ui-hero, .ui-list, .ui-card, .template-card, .ui-sheet, .s-plan, .jn-card');
    if (!box || !shown(box)) return;
    const b = o.e.getBoundingClientRect(), c = box.getBoundingClientRect();
    if (b.width < 2) return;
    if (b.right > c.right + 1 || b.left < c.left - 1) {
      const sc = clipOf(o.e);
      if (sc.r <= c.right + 1 && sc.l >= c.left - 1) return;   // inside a scroller in the card
      out.push({ type: 'escapes-card', el: lab(o.e), other: lab(box), detail: 'control ' + Math.round(b.left) + '-' + Math.round(b.right) + ', card ' + Math.round(c.left) + '-' + Math.round(c.right) });
    }
  });

  // 7. text that can't be read: contrast against the first solid background behind it
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const s = cs(n); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const c = parse(s.backgroundColor); if (c && c.a > 0.9) return c; } const bb = parse(getComputedStyle(document.body).backgroundColor); return bb && bb.a > 0.9 ? bb : (under || bb); };
  const lowSeen = new Set();
  texts.forEach(t => {
    if (lowSeen.has(t.p)) return; lowSeen.add(t.p);
    const s = cs(t.p); const fg = parse(s.color); const bg = bgOf(t.p);
    if (!fg || !bg) return;
    const mix = { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) };
    const L1 = lum(mix), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (ratio < 2.6 && !t.p.closest('[disabled], .is-disabled, [aria-disabled=true]') && !t.p.closest('input::placeholder')) out.push({ type: 'low-contrast', el: lab(t.p), detail: ratio.toFixed(2) + ':1' });
  });
  return out;
}

const AUDIT = process.env.UISCAN_AUDIT ? fs.readFileSync(process.env.UISCAN_AUDIT, 'utf8') : null;
if (AUDIT) fs.mkdirSync(outDir + '/audit', { recursive: true });
let auditLines = 0;
const all = {};
let total = 0, failed = 0;
for (const s of run) {
  const app = (s.mode || 'app') === 'app';
  const ctx = await browser.newContext(app
    ? Object.assign({ viewport: { width: s.w || 393, height: s.h || 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' },
        // The app follows the phone's setting (22 Dec, the dashboards too): the phone is set to the theme scanned. A stored
        // powa-theme alone is dropped at boot, so without this every "dark" app screen was scanned in light.
        { colorScheme: s.theme || 'dark' })
    : Object.assign({ viewport: { width: s.w || 1440, height: s.h || 900 }, deviceScaleFactor: 1, isMobile: (s.w || 1440) < 600, hasTouch: (s.w || 1440) < 600 },
      // The website (the homepage and every public page) follows the visitor's setting, not the stored theme: its screens
      // set the colour scheme they scan (3 Nov). The dashboards on a laptop follow the computer's too (the desk's Auto, 14 Dec;
      // the lifter's laptop, 22 Dec), so they get the same.
      { colorScheme: s.theme || 'dark' }));
  await ctx.route(LIVE_URL, (route) => { liveRefused++; return route.abort('blockedbyclient'); });
  await ctx.routeWebSocket(LIVE_URL, (ws) => { liveRefused++; ws.close(); });
  await ctx.addInitScript(([theme, native, deskTheme, tour]) => {
    if (native) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme);
      if (deskTheme) localStorage.setItem('powa-desk-theme', theme);
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      // The demo's guided tour (demo-tour.js, 26 Nov) opens by itself on a first visit and sits over the screen:
      // marked as seen here, so each screen is scanned as itself. The tour's own screens set tour: true.
      if (!tour) ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      // The morning check (daily-check.js) opens by itself once a day on a phone: never on its own here ("a-daily-*" open it).
      localStorage.setItem('powa-daily-quiet', '1');
    } catch (e) {}
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '.demo-banner,.demo-pill,[class*="demo-banner"]{display:none!important}*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}';
      document.head.appendChild(st);
    });
  }, [s.theme || 'dark', app, !!s.deskTheme, !!s.tour]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  if (app) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34, left: 0, leftMax: 0, right: 0, rightMax: 0 } }).catch(() => {});
  }
  try {
    await page.goto(BASE + s.page, { timeout: 60000 });
    await page.waitForTimeout(2400);
    if (s.eval) { await withLimit(page.evaluate(s.eval), 20000, "the screen's set-up"); await page.waitForTimeout(1200); }
    await page.evaluate(async () => { const m = document.querySelector('.dash-main'); const sc = document.scrollingElement; for (let y = 0; y < 9000; y += 500) { sc.scrollTo(0, y); if (m) m.scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } sc.scrollTo(0, 0); if (m) m.scrollTo(0, 0); });
    await page.waitForTimeout(500);
    if (s.at != null) { await page.evaluate((at) => { const m = document.querySelector('.dash-main'); const sc = document.scrollingElement; const e = typeof at === 'string' ? document.querySelector(at) : null; const y = e ? e.getBoundingClientRect().top - 160 : at; if (sc) sc.scrollTo(0, y); if (m) m.scrollTo(0, y); window.dispatchEvent(new Event('scroll')); }, s.at); await page.waitForTimeout(500); }
    const issues = await page.evaluate(scan, [app, s.t44 || null]);
    /* a screen with the lifter's program editor in a frame: the frame's own page is scanned too (its findings marked) */
    if (s.frame) { const fr = page.frames().find((f) => /programs\.html/.test(f.url())); if (!fr) issues.push({ type: 'failed', detail: 'the program editor frame is not there' }); else { const under = await page.evaluate(() => { const pr = (v) => { const m = /rgba?\(([^)]+)\)/.exec(v || ''); if (!m) return null; const a = m[1].split(',').map(Number); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; }; for (let n = document.querySelector('.lp-frame'); n && n.nodeType === 1; n = n.parentElement) { const c = pr(getComputedStyle(n).backgroundColor); if (c && c.a > 0.9) return c; } return pr(getComputedStyle(document.body).backgroundColor); }); (await fr.evaluate(scan, [false, null, under])).forEach((x) => { x.el = 'frame: ' + x.el; issues.push(x); }); } }
    if (errs.length) issues.push({ type: 'page-error', detail: errs.join(' | ').slice(0, 300) });
    all[s.name] = issues;
    total += issues.length;
    const counts = {};
    issues.forEach(i => { counts[i.type] = (counts[i.type] || 0) + 1; });
    console.log(s.name.padEnd(28), issues.length ? JSON.stringify(counts) : 'clean');
    if (issues.length) await page.screenshot({ path: `${outDir}/${s.name}.png` });
    // UISCAN_AUDIT=test/align-audit.js: also measure each screen's alignment (near-miss edges, off-centre icons, corners
    // that are not concentric) and save what it finds as outDir/audit/<screen>.txt beside a picture of the screen.
    if (AUDIT) { const found = await page.evaluate(AUDIT); fs.writeFileSync(`${outDir}/audit/${s.name}.txt`, String(found) + '\n'); await page.screenshot({ path: `${outDir}/audit/${s.name}.png` }); auditLines += String(found) === 'clean' ? 0 : String(found).split('\n').length; }
  } catch (e) {
    // A screen that throws was never scanned: it counts as a finding, so "0 findings" means every screen was looked at.
    console.log('FAILED', s.name, String(e).slice(0, 200));
    all[s.name] = [{ type: 'failed', detail: String(e).slice(0, 300) }];
    total++; failed++;
  }
  await ctx.close();
}
fs.writeFileSync(outDir + '/issues.json', JSON.stringify(all, null, 1));
console.log('\n' + run.length + ' screens, ' + total + ' findings' + (failed ? ' (' + failed + ' of them screens that failed to load)' : '') + '. '
  + liveRefused + ' calls to Supabase / Plausible refused on this machine. Details: ' + outDir + '/issues.json');
if (AUDIT) console.log('Alignment audit: ' + auditLines + ' lines to read, one file per screen in ' + outDir + '/audit/');
await browser.close();
