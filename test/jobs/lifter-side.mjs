#!/usr/bin/env node
/*
 * The lifter website's sidebar and Settings (27 Nov), used the way a lifter at a laptop would: the folded rail, opening
 * under the pointer, the pin, the keyboard, Go to, Settings and every row in it, the tour, a window that changes width,
 * a touch laptop, and a phone (where none of it should exist). Demo data; nothing leaves the machine.
 *
 *   CHROME_PATH=… node test/jobs/lifter-side.mjs <repoRoot> <outDir> [a,b,c,d,e]
 */
import fs from 'node:fs';
import path from 'node:path';
import { open } from './lib.mjs';

const [ROOT, OUT, ONLY] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const say = (ok, what, more) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (more ? '  (' + more + ')' : '')); };
const note = (t) => console.log('     ' + t);
const want = (k) => !ONLY || ONLY.split(',').includes(k);
const pane = (page) => page.evaluate(() => (document.querySelector('section[data-pane]:not(.hidden)') || {}).id || '');
const state = (page) => page.evaluate(() => {
  const s = document.querySelector('.dash-shell > .sidebar');
  const main = document.querySelector('.dash-main').getBoundingClientRect();
  return { open: s.classList.contains('is-open'), pinned: document.documentElement.classList.contains('ls-pinned'), mainLeft: Math.round(main.left), stored: localStorage.getItem('powa-lifter-side') };
});
const rows = (page) => page.evaluate(() => {
  const s = document.querySelector('.dash-shell > .sidebar');
  return [...s.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    return { id: b.id, title: b.title || '', words: (b.textContent || '').replace(/\s+/g, ' ').trim(), shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0,
      top: Math.round(r.top), bottom: Math.round(r.bottom), inWindow: r.bottom <= innerHeight + 0.5 && r.top >= 0, lit: b.classList.contains('is-current'), active: b.classList.contains('active') };
  }).filter((x) => x.shown);
});
const railClick = (page, id) => page.locator('#' + id).click({ position: { x: 24, y: 14 } });
const away = async (page) => { await page.mouse.move(820, 420); await page.waitForTimeout(260); };
const over = async (page) => { await page.mouse.move(34, 330); await page.waitForTimeout(320); };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const hidePill = (page) => page.evaluate(() => { const st = document.createElement('style'); st.textContent = '.demo-pill{display:none!important}'; document.head.appendChild(st); });
const theme = (th) => ({ extra: th });
async function start(url, w, h, opts = {}) {
  const s = await open(ROOT, url, Object.assign({ width: w, height: h, fonts: true }, opts));
  // the page follows the system's light or dark unless the lifter chose; a headless browser says light. The owner judged dark.
  await s.page.evaluate((th) => { try { localStorage.setItem('powa-theme', th); } catch (e) {} }, opts.theme || 'dark');
  await s.page.reload();
  await s.page.waitForTimeout(2400);
  return s;
}
const youWords = (page, sel) => page.evaluate((q) => { const a = document.querySelector(q); return a ? [...a.querySelectorAll('.you-group')].map((g) => ((g.querySelector('.yg-title') || {}).textContent || '(no title)') + ': ' + [...g.querySelectorAll('.you-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()).join(' | ')) : []; }, sel);

/* ================= A. coached, 1440 x 775, the dark theme ================= */
if (want('a')) {
  console.log('\n== A. coached lifter, 1440 x 775, dark');
  let s = await start('athlete.html?demo=1', 1440, 775); let page = s.page; await hidePill(page);
  let st = await state(page);
  say(await pane(page) === 'pane-home', 'lands on Home');
  say(!st.pinned && !st.open && st.mainLeft === 68, 'the sidebar starts folded to a 68 px rail', JSON.stringify(st));
  await away(page); await shot(page, 'a1-folded');
  let r = await rows(page);
  note('rail: ' + r.map((x) => (x.title || x.words || x.id) + (x.lit ? '*' : '') + (x.inWindow ? '' : ' (OUT OF WINDOW ' + x.top + '-' + x.bottom + ')')).join(' · '));
  say(r.every((x) => x.inWindow), 'every rail icon is inside a 775 px tall window');
  say(r.every((x) => x.title), 'every rail icon has a name on hover', r.filter((x) => !x.title).map((x) => x.id).join(','));
  say(r.some((x) => x.id === 'tab-settings'), 'Settings is on the rail');

  // open under the pointer; the page does not move
  const homeLeft = () => page.evaluate(() => Math.round(document.querySelector('#homeArea').getBoundingClientRect().left));
  const hl0 = await homeLeft();
  await over(page); st = await state(page);
  say(st.open, 'resting the pointer on the rail opens it');
  say((await homeLeft()) === hl0 && st.mainLeft === 68, 'opening does not move the page');
  await shot(page, 'a2-open');
  r = await rows(page);
  note('open: ' + r.map((x) => x.words || x.title || x.id).join(' · '));
  say(r.every((x) => x.inWindow), 'every row of the open sidebar is inside the window', r.filter((x) => !x.inWindow).map((x) => x.words + ' ' + x.top + '-' + x.bottom).join(', '));
  await away(page); st = await state(page);
  say(!st.open, 'it folds when the pointer leaves');

  // Go to: each sub-screen
  for (const [id, want2] of [['program', 'pane-program'], ['bodyweight', 'pane-bodyweight'], ['career', 'pane-career'], ['library', 'pane-library'], ['marketplace', 'pane-marketplace']]) {
    await railClick(page, 'tab-home'); await away(page);
    await over(page);
    const vis = await page.evaluate((i) => { const b = document.getElementById('tab-' + i); if (!b) return 'absent'; const cs = getComputedStyle(b); return cs.display === 'none' || cs.visibility === 'hidden' ? 'hidden' : 'shown'; }, id);
    if (vis !== 'shown') { note('Go to has no row for ' + id + ' (' + vis + ')'); continue; }
    await page.locator('#tab-' + id).click(); await page.waitForTimeout(700);
    const got = await pane(page);
    await away(page);
    const lit = (await rows(page)).filter((x) => x.lit).map((x) => x.title || x.words).join(',');
    const back = await page.evaluate(() => { const p = document.querySelector('section[data-pane]:not(.hidden)'); const b = p && [...p.querySelectorAll('button, a')].find((x) => /^\s*‹/.test(x.textContent || '')); return b ? b.textContent.replace(/\s+/g, ' ').trim() : ''; });
    say(got === want2, 'Go to: "' + id + '" opens ' + want2.replace('pane-', ''), 'rail lights ' + (lit || 'nothing') + '; back link "' + back + '"' + (got === want2 ? '' : '; it opened ' + got));
    say(!(await state(page)).open, '  and the sidebar folds once the pointer is back on the page');
  }

  // Settings
  await railClick(page, 'tab-settings'); await page.waitForTimeout(600); await away(page);
  say(await pane(page) === 'pane-settings', 'the Settings icon opens Settings');
  const sg = await youWords(page, '#settingsArea');
  sg.forEach((g) => note(g));
  say(sg.some((g) => /Log out/.test(g)), 'Log out is in Settings');
  await shot(page, 'a3-settings');
  const overflow = await page.evaluate(() => { const a = document.querySelector('#settingsArea'); const r = a.getBoundingClientRect(); return { right: Math.round(r.right), w: innerWidth, bottom: Math.round(r.bottom), h: innerHeight, cols: getComputedStyle(a).gridTemplateColumns }; });
  note('Settings area: ' + JSON.stringify(overflow));
  await railClick(page, 'tab-you'); await page.waitForTimeout(600); await away(page);
  const yg = await youWords(page, '#youArea');
  say(!yg.some((g) => /Log out|^Settings|^Help/.test(g)), 'You no longer repeats Settings, Help and Log out on a laptop', yg.map((g) => g.split(':')[0]).join(', '));
  await shot(page, 'a4-you');
  say(s.errors.length === 0, 'no script errors so far', s.errors[0] || '');

  // every row of Settings: what opens, and does it close
  await railClick(page, 'tab-settings'); await page.waitForTimeout(500); await away(page);
  const labels = await page.evaluate(() => [...document.querySelectorAll('#settingsArea .you-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  note('Settings rows: ' + labels.join(' | '));
  const layer = () => page.evaluate(() => {
    const q = document.querySelector('.modal-backdrop.open, .ui-sheet-veil, .ui-sheet.open, .ui-sheet, [class*="ai-"].is-open:not(button), .glossary.open, dialog[open]');
    if (!q) return '';
    const h = q.querySelector('h1, h2, h3, .ui-sheet-title, .modal-title'); return (h ? h.textContent : q.className || q.id || 'layer').replace(/\s+/g, ' ').trim().slice(0, 60);
  });
  for (let i = 0; i < labels.length; i++) {
    const lab = labels[i];
    if (/^Units|^Log out|^Replay the tour|^Share cards/.test(lab)) continue;
    const before = await page.evaluate(() => document.body.querySelectorAll('*').length);
    await page.locator('#settingsArea .you-row').nth(i).click(); await page.waitForTimeout(700);
    const up = await layer();
    const grew = (await page.evaluate(() => document.body.querySelectorAll('*').length)) - before;
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    let still = await layer();
    if (still) { const x = page.locator('.modal-backdrop.open [aria-label*="lose" i], .ui-sheet [aria-label*="lose" i], .modal-backdrop.open .modal-close, .ui-sheet-close').first(); if (await x.count()) { await x.click().catch(() => {}); await page.waitForTimeout(500); still = await layer(); } }
    const stt = await state(page);
    say(!!up || grew > 3, 'Settings row "' + lab + '" opens something', (up || ('+' + grew + ' elements')) + (still ? '; STILL OPEN after Esc: ' + still : '') + (stt.open ? '; SIDEBAR LEFT OPEN' : ''));
    if (still || (await pane(page)) !== 'pane-settings') { await page.reload(); await page.waitForTimeout(2400); await hidePill(page); await railClick(page, 'tab-settings'); await page.waitForTimeout(500); await away(page); }
  }
  say(s.errors.length === 0, 'no script errors after every row', s.errors[0] || '');

  // Units reloads the page: where does the lifter land?
  const ui = labels.findIndex((l) => /^Units/.test(l));
  if (ui >= 0) {
    await page.locator('#settingsArea .you-row').nth(ui).click(); await page.waitForTimeout(3200);
    note('after changing Units (the page reloads) the lifter is on: ' + (await pane(page)).replace('pane-', '') + '; unit now ' + (await page.evaluate(() => (typeof getUnit === 'function' ? getUnit() : '?'))));
    await page.evaluate(() => { try { localStorage.removeItem('powa-unit'); } catch (e) {} });
  }
  await s.close();

  // the pin, the reload, the keyboard
  s = await start('athlete.html?demo=1', 1440, 775); page = s.page; await hidePill(page);
  await railClick(page, 'lsPin'); await page.waitForTimeout(500); await away(page);
  st = await state(page);
  say(st.pinned && st.stored === 'open' && st.mainLeft === 248, 'the pin keeps it open and the page makes room', JSON.stringify(st));
  await shot(page, 'a5-pinned');
  const out = await page.evaluate(() => [...document.querySelectorAll('#homeArea button, #homeArea input, #homeArea textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth || r.bottom > innerHeight); }).map((e) => (e.textContent || e.placeholder || e.type).trim().slice(0, 24)));
  say(out.length === 0, 'pinned, every control on Home is still inside the window', out.join(', '));
  await page.reload(); await page.waitForTimeout(2200);
  st = await state(page);
  say(st.pinned && st.mainLeft === 248, 'the pin is remembered after a reload');
  await page.keyboard.press('Meta+Backslash'); await page.waitForTimeout(400);
  st = await state(page);
  say(!st.pinned && st.stored === 'fold', 'Cmd+\\ folds it again', JSON.stringify(st));
  // Tab into it
  await page.mouse.click(700, 300); await page.waitForTimeout(200);
  let inSide = false;
  for (let i = 0; i < 40 && !inSide; i++) { await page.keyboard.press('Tab'); inSide = await page.evaluate(() => { const s2 = document.querySelector('.dash-shell > .sidebar'); return s2.contains(document.activeElement); }); }
  await page.waitForTimeout(250);
  st = await state(page);
  say(inSide && st.open, 'Tabbing into the sidebar opens it', inSide ? 'focus on ' + (await page.evaluate(() => document.activeElement.id || document.activeElement.textContent.trim())) : 'Tab never reached the sidebar in 40 presses');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  st = await state(page);
  say(!st.open, 'Esc folds it', 'focus now on ' + (await page.evaluate(() => document.activeElement.id || document.activeElement.tagName)));
  // the tour from the sidebar
  await away(page);
  await railClick(page, 'lsTour'); await page.waitForTimeout(1200);
  let steps = [];
  for (let i = 0; i < 20; i++) {
    const t = await page.evaluate(() => {
      const o = document.getElementById('tourOverlay') || document.querySelector('.dtour'); if (!o) return null;
      const s2 = document.querySelector('.dash-shell > .sidebar');
      const h = o.querySelector('h1, h2, h3, .tour-title, .dtour-t'); const tip = o.querySelector('.tour-tip, .dtour-card, [role=dialog]') || o;
      const tr = tip.getBoundingClientRect();
      return { title: (h ? h.textContent : '').trim(), sideOpen: s2.classList.contains('is-open'), tipIn: tr.left >= 0 && tr.right <= innerWidth && tr.top >= 0 && tr.bottom <= innerHeight, kind: o.id || o.className };
    });
    if (!t) break;
    steps.push(t);
    if (i === 0) await shot(page, 'a6-tour-first');
    if (/sidebar|You|Settings/i.test(t.title) && !steps.shot) { await shot(page, 'a6-tour-side-' + i); }
    const nx = page.locator('#tourOverlay button, .dtour button').filter({ hasText: /^(Next|Got it|Done|Finish|Start|Let.s go)/i }).first();
    if (!(await nx.count())) break;
    await nx.click(); await page.waitForTimeout(700);
  }
  note('tour: ' + steps.map((x, i) => (i + 1) + '. ' + x.title + (x.sideOpen ? ' [sidebar open]' : '') + (x.tipIn ? '' : ' [CARD OUT OF WINDOW]')).join('  '));
  say(steps.length > 2, '"Take the tour" starts a tour', steps.length + ' steps, ' + (steps[0] ? steps[0].kind : 'none'));
  say(steps.every((x) => x.tipIn), 'every tour card is inside the window');
  const tourGone = await page.evaluate(() => !document.getElementById('tourOverlay') && !document.querySelector('.dtour'));
  await away(page); st = await state(page);
  say(tourGone && !st.open, 'the tour ends and the sidebar is folded', 'tour ' + (tourGone ? 'gone' : 'STILL UP') + ', sidebar ' + (st.open ? 'OPEN' : 'folded'));

  // a window that crosses 901 px while on Settings
  await railClick(page, 'tab-settings'); await page.waitForTimeout(500);
  await page.setViewportSize({ width: 800, height: 775 }); await page.waitForTimeout(900);
  const narrow = { pane: await pane(page), you: await youWords(page, '#youArea'), setShown: await page.evaluate(() => { const t = document.getElementById('tab-settings'); return !!t && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().width > 0; }) };
  say(narrow.pane === 'pane-you' && narrow.you.some((g) => /Log out/.test(g)) && !narrow.setShown, 'narrowed under 901 px while on Settings: You takes over, with Log out', narrow.pane + '; groups ' + narrow.you.map((g) => g.split(':')[0]).join(', '));
  await shot(page, 'a7-narrow-800');
  await page.setViewportSize({ width: 1440, height: 775 }); await page.waitForTimeout(900);
  const wide = { pane: await pane(page), you: await youWords(page, '#youArea') };
  say(!wide.you.some((g) => /Log out/.test(g)) && (await rows(page)).some((x) => x.id === 'tab-settings'), 'widened again: Settings is back in the sidebar and out of You', wide.pane);
  say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
  await s.close();

  // a link straight to Settings
  s = await start('athlete.html?demo=1&tab=settings', 1440, 775); page = s.page;
  note('athlete.html?demo=1&tab=settings on a laptop lands on: ' + (await pane(page)).replace('pane-', ''));
  await s.close();
}

/* ================= B. smaller laptops and the light theme ================= */
if (want('b')) {
  console.log('\n== B. 1280 x 720, 1024 x 700 and 1366 x 625 (a 768 px laptop with a bookmarks bar); the light theme');
  for (const [w, h] of [[1280, 720], [1024, 700], [1366, 625]]) {
    const s = await start('athlete.html?demo=1', w, h); const page = s.page; await hidePill(page);
    await away(page);
    let r = await rows(page);
    say(r.every((x) => x.inWindow) && r.some((x) => x.id === 'tab-settings'), w + ' x ' + h + ': every rail icon, Settings included, is inside the window', r.filter((x) => !x.inWindow).map((x) => (x.title || x.id) + ' ' + x.top + '-' + x.bottom).join(', '));
    await over(page); r = await rows(page);
    const outs = r.filter((x) => !x.inWindow);
    say(outs.length === 0, w + ' x ' + h + ': open, every row is inside the window', outs.map((x) => (x.words || x.id) + ' ' + x.top + '-' + x.bottom).join(', '));
    if (outs.length) { const sc = await page.evaluate(() => { const s2 = document.querySelector('.dash-shell > .sidebar'); return { scrollH: s2.scrollHeight, clientH: s2.clientHeight }; }); note('the sidebar scrolls: ' + JSON.stringify(sc)); }
    await shot(page, 'b-' + w + 'x' + h + '-open');
    await away(page);
    await railClick(page, 'tab-settings'); await page.waitForTimeout(500); await away(page);
    await shot(page, 'b-' + w + 'x' + h + '-settings');
    await railClick(page, 'tab-home'); await page.waitForTimeout(400);
    await railClick(page, 'lsPin'); await page.waitForTimeout(500); await away(page);
    const out = await page.evaluate(() => [...document.querySelectorAll('#homeArea button, #homeArea input, #homeArea textarea, #homeArea .lh-tile, #homeArea svg')].filter((e) => { const r2 = e.getBoundingClientRect(); return r2.width && r2.right > innerWidth + 0.5; }).map((e) => (e.textContent || e.tagName).trim().slice(0, 24)));
    say(out.length === 0, w + ' x ' + h + ': pinned, nothing on Home runs past the right edge', out.join(', '));
    await shot(page, 'b-' + w + 'x' + h + '-pinned-home');
    say(s.errors.length === 0, w + ' x ' + h + ': no script errors', s.errors[0] || '');
    await s.close();
  }
  // light
  const s = await open(ROOT, 'athlete.html?demo=1', { width: 1440, height: 775, fonts: true });
  const page = s.page;
  await page.evaluate(() => { localStorage.setItem('powa-theme', 'light'); localStorage.setItem('powa-desk-theme', 'light'); });
  await page.reload(); await page.waitForTimeout(2400); await hidePill(page);
  note('light theme: data-theme=' + (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) + ', glass ' + (await page.evaluate(() => document.documentElement.classList.contains('lg'))));
  await away(page); await shot(page, 'b-light-folded');
  await over(page); await shot(page, 'b-light-open');
  await away(page); await railClick(page, 'tab-settings'); await page.waitForTimeout(500); await away(page); await shot(page, 'b-light-settings');
  await s.close();
}

/* ================= C. the solo lifter ================= */
if (want('c')) {
  console.log('\n== C. training alone, 1440 x 900');
  const s = await start('athlete.html?demo=1&solo=1', 1440, 900); const page = s.page; await hidePill(page);
  await away(page);
  let r = await rows(page);
  note('rail: ' + r.map((x) => (x.title || x.words || x.id) + (x.lit ? '*' : '')).join(' · '));
  await over(page); r = await rows(page);
  note('open: ' + r.map((x) => x.words || x.title || x.id).join(' · '));
  await shot(page, 'c1-solo-open');
  await away(page);
  await railClick(page, 'tab-program'); await page.waitForTimeout(3500); await away(page);
  say(await pane(page) === 'pane-program', 'Program opens the builder');
  const fit = () => page.evaluate(() => { const f = document.querySelector('#pane-program iframe'); if (!f) return null; const r2 = f.getBoundingClientRect(); return { left: Math.round(r2.left), right: Math.round(r2.right), w: innerWidth, inner: f.contentWindow.innerWidth, scrollW: f.contentDocument.documentElement.scrollWidth }; });
  const f0 = await fit();
  await shot(page, 'c2-solo-builder-folded');
  await railClick(page, 'lsPin'); await page.waitForTimeout(900); await away(page);
  const f1 = await fit();
  await shot(page, 'c3-solo-builder-pinned');
  say(f0 && f1 && f1.left >= 248 && f1.right <= f1.w && f1.scrollW <= f1.inner + 1 && f0.scrollW <= f0.inner + 1, 'the builder re-fits when the pin changes', 'folded ' + JSON.stringify(f0) + ' pinned ' + JSON.stringify(f1));
  // Cmd+\ from inside the editor
  const fr = page.frames().find((f) => /programs\.html/.test(f.url()));
  if (fr) { await fr.locator('input').first().click().catch(() => {}); await page.waitForTimeout(300); await page.keyboard.press('Meta+Backslash'); await page.waitForTimeout(600); const st = await state(page); say(!st.pinned, 'Cmd+\\ works while typing in the builder', JSON.stringify(st)); }
  say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
  await s.close();
}

/* ================= D. a touch laptop (an iPad on its side, in a browser) ================= */
if (want('d')) {
  console.log('\n== D. touch screens wide enough for the laptop layout');
  let s = await start('athlete.html?demo=1', 1180, 820, { phone: true }); let page = s.page;
  let st = await state(page);
  note('1180 x 820 touch: hover none = ' + (await page.evaluate(() => matchMedia('(hover: none)').matches)) + '; ' + JSON.stringify(st));
  say(st.pinned, '1180 px touch screen: the sidebar starts open (there is no pointer to open it)');
  await shot(page, 'd1-touch-1180');
  await s.close();
  s = await start('athlete.html?demo=1', 1024, 768, { phone: true }); page = s.page;
  st = await state(page);
  note('1024 x 768 touch: ' + JSON.stringify(st));
  await shot(page, 'd2-touch-1024-folded');
  const r = await rows(page);
  say(r.some((x) => x.id === 'tab-settings' && x.inWindow), '1024 px touch screen: Settings is on the rail, inside the window');
  // tap an icon: goes there
  const b = await page.evaluate(() => { const t = document.getElementById('tab-settings').getBoundingClientRect(); return { x: t.left + 22, y: t.top + 14 }; });
  await page.touchscreen.tap(b.x, b.y); await page.waitForTimeout(700);
  say(await pane(page) === 'pane-settings', 'a tap on the Settings icon opens Settings');
  // back on Home for the rest, and an outside point that is on nothing: on Settings at 1024 wide, (700, 400) is the Units row (it reloads the page)
  await page.evaluate(() => document.getElementById('tab-home').click()); await page.waitForTimeout(500);
  const outside = await page.evaluate(() => { const s2 = document.querySelector('.dash-shell > .sidebar'); for (let y = 100; y < innerHeight - 140; y += 4) for (const x of [700, 600, 500, 820]) { const e = document.elementFromPoint(x, y); if (e && !s2.contains(e) && !e.closest('button, a[href], input, textarea, select, [role=button], [onclick], .you-row, .demo-pill')) return { x, y }; } return { x: 700, y: 108 }; });
  const tapOut = async () => { await page.touchscreen.tap(outside.x, outside.y); };
  // tap the rail's free space: opens; tap outside: folds
  const free = await page.evaluate(() => { const s2 = document.querySelector('.dash-shell > .sidebar'); const sr = s2.getBoundingClientRect(); for (let y = sr.bottom - 120; y > sr.top + 60; y -= 6) { const e = document.elementFromPoint(34, y); if (e && s2.contains(e) && !e.closest('button, a[href]')) return { x: 34, y }; } return null; });
  if (free) { await page.touchscreen.tap(free.x, free.y); await page.waitForTimeout(500); st = await state(page); say(st.open, 'a tap on the rail\'s free space opens it', 'tapped ' + JSON.stringify(free)); await shot(page, 'd3-touch-1024-open'); await tapOut(); await page.waitForTimeout(500); st = await state(page); say(!st.open, 'a tap outside folds it'); }
  else say(false, 'the folded rail has free space to tap on a touch screen', 'no free space found: every pixel of the rail is a button, so Go to cannot be reached by touch unless pinned');
  // Folded, the Go to rows are hidden but keep their place under the rail. A tap there must open the sidebar and nothing else:
  // on 10adcc3 the row under the finger became visible between touch-down and the click, and the tap opened that screen too.
  // (where a Go to row sits once the sidebar is open: folded, the rows may have no height of their own)
  await tapOut(); await page.waitForTimeout(300);
  await page.evaluate(() => LifterSide.open()); await page.waitForTimeout(400);
  const hiddenRow = await page.evaluate(() => { const b = [...document.querySelectorAll('.sidebar .sidebar-tab[data-parent]')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.getBoundingClientRect()).filter((r2) => r2.height > 0).sort((a, c) => a.top - c.top)[0]; return b ? { x: 34, y: Math.round(b.top + b.height / 2) } : null; });
  await page.evaluate(() => LifterSide.close()); await page.waitForTimeout(400);
  if (hiddenRow) {
    await tapOut(); await page.waitForTimeout(400);
    await page.evaluate(() => document.getElementById('tab-home').click()); await page.waitForTimeout(400);
    await tapOut(); await page.waitForTimeout(300);
    await page.touchscreen.tap(hiddenRow.x, hiddenRow.y); await page.waitForTimeout(700);
    const now = await pane(page);
    say(now === 'pane-home' && (await state(page)).open, 'a tap on the folded rail where a hidden Go to row sits opens the sidebar and nothing else', (now === 'pane-home' ? 'stayed on Home' : 'the tap also opened ' + now.replace('pane-', '')) + ', tapped y=' + hiddenRow.y);
  } else say(false, 'found where a Go to row sits when the sidebar is open', 'no row found');
  say(s.errors.length === 0, 'no script errors', s.errors[0] || '');
  await s.close();
}

/* ================= E. a phone: none of it ================= */
if (want('e')) {
  console.log('\n== E. a phone, in the app\'s layout and in a browser');
  for (const [name, o] of [['the app', { phone: true, native: true }], ['a phone browser', { phone: true }]]) {
    const s = await start('athlete.html?demo=1', 393, 852, o); const page = s.page;
    const f = await page.evaluate(() => {
      const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      return { setTab: document.getElementById('tab-settings') ? (vis(document.getElementById('tab-settings')) ? 'SHOWN' : 'in the page, hidden') : 'absent', pin: vis(document.getElementById('lsPin')), foot: vis(document.getElementById('lsFoot')), goto: vis(document.getElementById('lsGotoH')), pinned: document.documentElement.classList.contains('ls-pinned'),
        bar: [...document.querySelectorAll('.bottom-tab, .bottom-nav button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join(' · '),
        strip: [...document.querySelectorAll('.sidebar .sidebar-tab')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join(' · ') };
    });
    note(name + ': ' + JSON.stringify(f));
    say(f.setTab !== 'SHOWN' && !f.pin && !f.foot && !f.goto && !f.pinned, name + ': no Settings place, no pin, no Go to');
    await page.evaluate(() => { const t = document.querySelector('.bottom-tab[data-src="you"]') || document.getElementById('tab-you'); if (t) t.click(); }); await page.waitForTimeout(900);
    const yg = await youWords(page, '#youArea');
    say(yg.some((g) => /Log out/.test(g)) && yg.some((g) => /^Settings/.test(g)) && yg.some((g) => /^Help/.test(g)), name + ': You still ends with Settings, Help and Log out', yg.map((g) => g.split(':')[0]).join(', '));
    say(s.errors.length === 0, name + ': no script errors', s.errors[0] || '');
    await s.close();
  }
  const s = await start('athlete.html?demo=1&tab=settings', 393, 852, { phone: true });
  note('athlete.html?demo=1&tab=settings in a phone browser lands on: ' + (await pane(s.page)).replace('pane-', ''));
  await s.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
