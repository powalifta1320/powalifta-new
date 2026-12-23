// Programs on the laptop, every interactive state, checked for overlap and untidy spacing (16 Dec 2026, sixth pass).
// The owner judges the details hardest; resting-page checks missed a floating offer over the Block's cells. This drives
// Programs (the list, a lifter's Block and Week, templates, full screen) through its states and, in each, fails on:
//   overlap   two visible controls whose boxes cross by more than 1 px (unless one holds the other), same layer only
//   cell      anything in a sheet cell that crosses its cell's border (the editor, the picker and tooltips excepted)
//   float     a menu, popover, tooltip, toast or picker cut off by the card or the window, or covering what opened it
//   text      text wider than its box (ellipsis counts) or a control's words wrapping onto a second line
//   gap       gaps between sibling controls in one row that don't come from one step; siblings off-centre by > 1 px;
//             controls of one row with different heights
// Viewports 1000 × 650 and 1440 × 900, dark and light. SHOTS=dir saves a picture of each state (1000 dark).
//   BASE=http://127.0.0.1:5030 CHROME_PATH=… node test/programs-states.browser.mjs
import { needChromium, exitFor } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('programs-states');
const BASE = (process.env.BASE || 'http://127.0.0.1:5030').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const VIEWS = (process.env.VIEWS || '1000x650:dark,1000x650:light,1440x900:dark,1440x900:light').split(',').map(v => { const [wh, th] = v.split(':'); const [w, h] = wh.split('x').map(Number); return { w, h, th }; });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

async function page(url, o) {
  const ctx = await b.newContext({ viewport: { width: o.w, height: o.h }, serviceWorkers: 'block', colorScheme: o.th });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript((th) => {
    try {
      localStorage.setItem('powa-consent', 'essential');
      localStorage.setItem('powa-desk-theme', th);
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, o.th);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForTimeout(1200);
  return p;
}

// ---------- the checks, in the page ----------
function audit(o) {
  o = o || {};
  const W = innerWidth, H = innerHeight, out = [];
  const say = (k, t) => out.push(k + ': ' + t);
  const name = (e) => { const t = (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 28); return (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + (t ? '"' + t + '"' : '')); };
  const LAYER = '.dk-menu, .dk-pop, .dp-pop, .modal-backdrop.open, .ui-sheet, .ui-sheet-veil, .dk-tip, .toast, .pg-res, .bs-pick-list, [role="dialog"], [role="menu"], [role="listbox"], .dp-sugpop';
  const layerOf = (e) => e.closest(LAYER) || null;
  const shown = (e) => {
    if (!e.isConnected) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    let a = e; while (a && a !== document.body) { const c = getComputedStyle(a); if (c.display === 'none' || Number(c.opacity) === 0 || c.visibility === 'hidden') return false; if (a.hidden) return false; a = a.parentElement; }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // the part of an element its clipping ancestors let through
  const visRect = (e) => {
    let r = e.getBoundingClientRect(), x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    let a = e.parentElement;
    while (a && a !== document.documentElement) {
      const c = getComputedStyle(a);
      if (c.position === 'fixed') break;
      if (/(hidden|auto|scroll|clip)/.test(c.overflowX + c.overflowY)) { const q = a.getBoundingClientRect(); x0 = Math.max(x0, q.left); y0 = Math.max(y0, q.top); x1 = Math.min(x1, q.right); y1 = Math.min(y1, q.bottom); }
      a = a.parentElement;
    }
    x0 = Math.max(x0, 0); y0 = Math.max(y0, 0); x1 = Math.min(x1, W); y1 = Math.min(y1, H);
    return x1 - x0 > 0.5 && y1 - y0 > 0.5 ? { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 } : null;
  };
  const stickyIn = (e) => { let a = e; while (a && a !== document.body) { if (getComputedStyle(a).position === 'sticky') return a; a = a.parentElement; } return null; };
  const scope = [document.getElementById('programArea'), ...document.querySelectorAll(LAYER)].filter(Boolean);
  const inScope = (e) => scope.some(s => s.contains(e));
  const ctrls = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"]')]
    .filter(e => inScope(e) && shown(e)).map(e => ({ e, r: visRect(e) })).filter(x => x.r);

  // overlap
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    const A = ctrls[i], B = ctrls[j];
    if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
    // a note's corner mark sits in its cell's corner, as in a spreadsheet (the cell check keeps it inside the cell)
    if ((A.e.matches('.bs-note') || B.e.matches('.bs-note')) && A.e.closest('td') === B.e.closest('td')) continue;
    if (layerOf(A.e) !== layerOf(B.e)) continue;
    const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (ix <= 1 || iy <= 1) continue;
    const sa = stickyIn(A.e), sb = stickyIn(B.e);
    if ((sa && !sb) || (sb && !sa)) continue;   // a frozen column or header over cells scrolled under it
    say('overlap', name(A.e) + ' × ' + name(B.e) + ' ' + Math.round(ix) + '×' + Math.round(iy));
  }

  // cells: everything in a sheet cell stays inside it
  const ALLOW = '.bg-addex-in, .bs-pick-list, .bs-pick-list *, .dk-tip, .dp-cell-ed, .dp-note-full';   // the open note grows below its cell (the editor)
  document.querySelectorAll('#programArea .bs-t td, #programArea .bs-t th, #programArea .dp-week .dp-line > *').forEach(cell => {
    if (!shown(cell)) return;
    const cr = cell.getBoundingClientRect();
    cell.querySelectorAll('*').forEach(k => {
      if (k.matches(ALLOW) || !shown(k)) return;
      const cs = getComputedStyle(k); if (cs.position === 'absolute' && k.matches('.bs-lt-mark, .dp-fold')) return;
      const r = k.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      if (r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 1 || r.bottom > cr.bottom + 1) say('cell', name(k) + ' leaves its cell ' + name(cell) + ' by ' + Math.round(Math.max(cr.left - r.left, r.right - cr.right, cr.top - r.top, r.bottom - cr.bottom)) + 'px');
    });
  });

  // floats: menus, popovers, tooltips, toasts, the picker: whole in the window and in the card that holds them,
  // never over what opened them
  const opener = o.opener ? document.querySelector(o.opener) : null;
  document.querySelectorAll('.dk-menu, .dk-pop, .dp-pop, .dk-tip.on, .toast, .pg-res, .bs-pick-list, .dp-sugpop, [role="menu"], .ui-sheet, .dk-modal, .modal-backdrop.open > .modal').forEach(f => {
    if (!shown(f)) return;
    const r = f.getBoundingClientRect();
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) say('float', name(f) + ' cut by the window (' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ')');
    const v = visRect(f);
    if (!v || v.width < r.width - 1 || v.height < r.height - 1) say('float', name(f) + ' cut by a container (' + Math.round(v ? v.width : 0) + '×' + Math.round(v ? v.height : 0) + ' of ' + Math.round(r.width) + '×' + Math.round(r.height) + ')');
    // on top of what it floats over: points across it land in it (not on a row, cell or frozen column painted above it)
    if (!f.matches('.dk-tip')) {
      const v2 = visRect(f) || r;
      for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.15, 0.5, 0.85]) {
        const hit = document.elementFromPoint(v2.left + v2.width * fx, v2.top + v2.height * fy);
        if (hit && !f.contains(hit) && !hit.closest('.dk-tip, .toast')) { say('float', name(f) + ' painted under ' + name(hit)); fx === 2; break; }
      }
    }
    if (opener && shown(opener) && !f.contains(opener) && !opener.contains(f)) {
      const q = opener.getBoundingClientRect();
      const ix = Math.min(q.right, r.right) - Math.max(q.left, r.left), iy = Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top);
      if (ix > 1 && iy > 1 && !f.matches('.toast')) say('float', name(f) + ' covers its opener ' + name(opener));
    }
  });

  // text
  const TXT = '#programArea button, #programArea a, #programArea .dp-fact, #programArea .dp-name, #programArea .po-t, #programArea .po-rs, #programArea .po-c, #programArea .po-nx, #programArea .bs-pick, #programArea .dk-page-sub, #programArea .po-sub, #programArea .dp-wk, #programArea .bs-wk, #programArea .bs-ex-n, #programArea .dp-lname, #programArea .dp-lline, #programArea .dp-lstat, #programArea input.dp-cell, .dk-menu [role="menuitem"], .toast, .dk-tip.on';
  document.querySelectorAll(TXT).forEach(e => {
    if (!shown(e) || !visRect(e)) return;
    if (e.matches('.pg-find-q, .bg-addex-in')) return;
    if (e.tagName === 'INPUT') { if (e.matches('.dp-f')) return;   /* free-text notes: the whole note shows when the cell is open */ if (e.scrollWidth > e.clientWidth + 1 && e.value) say('text', name(e) + ' value wider than its box'); return; }
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') say('text', name(e) + ' cut (' + e.scrollWidth + ' > ' + e.clientWidth + ')');
    else if (e.matches('button, a') && e.innerText.trim()) {   // words wider than the control (an icon's hit area doesn't count)
      const rg = document.createRange(); rg.selectNodeContents(e); const tr = rg.getBoundingClientRect(), er = e.getBoundingClientRect();
      if (tr.width > 0 && (tr.left < er.left - 1 || tr.right > er.right + 1)) say('text', name(e) + ' words spill (' + Math.round(tr.width) + ' > ' + Math.round(er.width) + ')');
    }
    if (e.matches('button, a, .dp-fact, .po-nx, [role="menuitem"]') && !e.matches('.po-card, .po-row, [role="menuitem"]')) {
      const rects = [];
      const rg = document.createRange();
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      let n; while ((n = walk.nextNode())) { if (!n.textContent.trim()) continue; const pe = n.parentElement; if (pe && getComputedStyle(pe).position === 'absolute') continue; rg.selectNodeContents(n); [...rg.getClientRects()].forEach(q => { if (q.width > 1) rects.push(q); }); }
      rects.sort((a, z) => a.top - z.top);
      let lines = 0, bottom = -1e9;
      rects.forEach(q => { if (q.top >= bottom - 2) { lines++; bottom = q.bottom; } else bottom = Math.max(bottom, q.bottom); });
      if (lines > 1) say('text', name(e) + ' wraps onto ' + lines + ' lines');
    }
  });

  // 17 Dec, after the owner's look: every "…" listed; one that would fit if its row has room fails
  out.cut = out.cut || [];
  document.querySelectorAll('#programArea *, .dp-pop *, .dk-menu *').forEach(e => {
    if (e.children.length || !shown(e) || !visRect(e)) return;
    const cs = getComputedStyle(e);
    if (cs.textOverflow !== 'ellipsis' || e.scrollWidth <= e.clientWidth + 1 || e.matches('input, textarea')) return;
    const need = e.scrollWidth - e.clientWidth, row = e.parentElement, rr = row.getBoundingClientRect();
    let used = 0; [...row.children].forEach(k => { if (shown(k)) used += k.getBoundingClientRect().width; });
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0, free = rr.width - used - gap * Math.max(0, row.children.length - 1) - parseFloat(getComputedStyle(row).paddingLeft) - parseFloat(getComputedStyle(row).paddingRight);
    const txt = (e.textContent || '').trim().slice(0, 40);
    out.cut.push(name(e) + ' "' + txt + '"');
    if (free >= need && getComputedStyle(row).display.includes('flex')) say('ellipsis', name(e) + ' "' + txt + '" is cut while its row has ' + Math.round(free) + 'px free');
  });
  // a scrolled sheet rests on a week-group start; nothing shows between the frozen column and the first group
  document.querySelectorAll('#programArea .bs-scroll').forEach(sc => {
    if (sc.scrollLeft < 1) return;
    const corner = sc.querySelector('th.bs-corner'); if (!corner) return;
    const fr = corner.getBoundingClientRect().right;
    const firstVis = [...sc.querySelectorAll('th.bs-wk')].find(th => getComputedStyle(th).visibility !== 'hidden');
    // Since 7188095 (18 Dec) the sheet's far end is a resting place too (the last week can't come to the left edge): there,
    // and only there, the week cut on the left is hidden whole, so the room before the first week is under one week wide.
    const atEnd = sc.scrollLeft >= sc.scrollWidth - sc.clientWidth - 1, room = firstVis ? firstVis.getBoundingClientRect().left - fr : 0;
    if (firstVis && Math.abs(room) > 1.5 && !(atEnd && room > 0 && room < firstVis.getBoundingClientRect().width)) say('scroll', 'the sheet rests ' + Math.round(firstVis.getBoundingClientRect().left - fr) + 'px off a week-group start');
    const sliver = [...sc.querySelectorAll('tbody td, thead th.bs-sub')].filter(td => getComputedStyle(td).visibility !== 'hidden' && td.closest('tr').style.visibility !== 'hidden').find(td => { const q = td.getBoundingClientRect(); return q.left < fr - 1 && q.right > fr - 0.5 + 0 && q.width > 1; });
    if (sliver) say('scroll', 'a cell shows under or beside the frozen column: ' + name(sliver));
  });
  // 18 Dec: the focused Week row's note, when longer than its cell, shows whole under it
  const fa = document.activeElement;
  if (fa && fa.matches && fa.matches('#programArea .dp-week input.dp-cell.dp-f') && fa.scrollWidth > fa.clientWidth + 1) {
    const box = fa.parentElement.querySelector('.dp-note-full');
    if (!box || box.textContent !== fa.value) say('note', 'the long note being written is not shown whole');
  }
  // 18 Dec: a week's label in the strip shows whole or not at all
  document.querySelectorAll('#programArea .dp-phead .dp-wks').forEach(w => {
    const wr = w.getBoundingClientRect();
    [...w.children].filter(k => shown(k) && getComputedStyle(k).visibility !== 'hidden').forEach(k => { const q = k.getBoundingClientRect(); if (q.left < wr.left - 0.5 || q.right > wr.right + 0.5) say('strip', name(k) + ' is cut by the strip\'s edge'); });
  });
  // 18 Dec: a menu's chevron sits centred on its words, the same in the Block and the Week
  document.querySelectorAll('#programArea .bs-bar .bs-tool.has-menu, #programArea .dp-rebuild .dp-tool[aria-haspopup="menu"]').forEach(b => {
    if (!shown(b)) return;
    const caret = b.querySelector('.dp-tool-caret');
    let mid;
    if (caret && shown(caret)) { const q = caret.getBoundingClientRect(); mid = q.top + q.height / 2; }
    else { const cs = getComputedStyle(b, '::after'); if (cs.content === 'none' || cs.content === 'normal') return; const br = b.getBoundingClientRect(); mid = br.top + br.height / 2 + (parseFloat(cs.marginTop) || 0) / 2; }
    const rg = document.createRange(); const tn = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()) || b.querySelector('.dp-tool-s'); if (!tn) return; rg.selectNodeContents(tn); const tr = rg.getBoundingClientRect();
    if (Math.abs(mid - (tr.top + tr.height / 2)) > 2.5) say('caret', name(b) + ' chevron sits ' + Math.round(mid - (tr.top + tr.height / 2)) + 'px off its words');
  });
  // one row never says the same thing twice
  ['#programArea .dp-phead .dp-tools', '#programArea .dp-phead .dp-head-b', '#programArea .bs-bar', '#programArea .dp-rebuild', '#programArea .bs-start-acts', '#programArea .po-sorts'].forEach(sel => document.querySelectorAll(sel).forEach(row => {
    const labels = [...row.querySelectorAll('button, a, .bs-pick')].filter(shown).map(b => (b.innerText || '').trim().toLowerCase()).filter(t => t.length > 2);
    const seen = {}; labels.forEach(t => { if (seen[t]) say('dup', sel + ' says "' + t + '" twice'); seen[t] = 1; });
    const txt = (row.innerText || '').toLowerCase();
    ['fill right', 'progress'].forEach(w => { if ((txt.match(new RegExp(w, 'g')) || []).length > 1) say('dup', sel + ' says "' + w + '" more than once'); });
  }));
  // dialogs fit the window, their actions in view
  document.querySelectorAll('.ui-sheet, .dk-modal, .modal-backdrop.open > .modal').forEach(d => {
    if (!shown(d)) return;
    const q = d.getBoundingClientRect();
    if (q.height > H - 32 + 1 || q.top < 15 || q.bottom > H - 15) say('dialog', name(d) + ' is ' + Math.round(q.height) + 'px tall in a ' + H + 'px window (' + Math.round(q.top) + '–' + Math.round(q.bottom) + ')');
    const acts = d.querySelector('.dk-modal-actions, .imp-acts, .ui-sheet-acts, .ui-sheet-actions, .flex.gap-8');
    if (acts && shown(acts)) { const a = acts.getBoundingClientRect(); if (a.bottom > Math.min(H, q.bottom) + 1 || a.top < q.top) say('dialog', name(d) + ': its actions are out of view'); }
  });
  // a tooltip never covers a control in its trigger's own row
  const tipEl = document.querySelector('.dk-tip.on');
  if (tipEl && opener) {
    // 18 Dec: a tooltip covers no visible control anywhere, and never half a header label
    const t = tipEl.getBoundingClientRect();
    const hit = (q) => Math.min(q.right, t.right) - Math.max(q.left, t.left) > 1 && Math.min(q.bottom, t.bottom) - Math.max(q.top, t.top) > 1;
    [...document.querySelectorAll('#programArea button, #programArea a, #programArea input')].filter(c => c !== opener && !opener.contains(c) && shown(c) && visRect(c)).forEach(c => { if (hit(visRect(c))) say('tip', 'the tooltip covers ' + name(c)); });
    // nothing on the page moves, hides or changes size while a tooltip shows (overlapping plain text is fine)
    if (window.__snap) {
      const els = [...document.querySelectorAll('#programArea *')];
      if (els.length !== window.__snapN) say('tip', 'the page changed while the tooltip showed (' + window.__snapN + ' → ' + els.length + ' elements)');
      else { let n = 0, first = ''; els.forEach((e, i) => { const q = e.getBoundingClientRect(), cs = getComputedStyle(e), a = window.__snap[i]; const now = [Math.round(q.left), Math.round(q.top), Math.round(q.width), Math.round(q.height), cs.visibility, cs.display, cs.opacity]; if (a.some((v, k) => k < 4 ? Math.abs(v - now[k]) > 1 : (k === 6 ? Math.abs(Number(v) - Number(now[k])) > 0.3 : v !== now[k]))) { n++; if (!first) first = name(e); } }); if (n) say('tip', n + ' element(s) moved, hid or changed while the tooltip showed, first ' + first); }
    }
    if (t.width > 281) say('tip', 'the tooltip is ' + Math.round(t.width) + 'px wide (280 at most)');
  }
  // rows: gaps from one step, siblings centred, one height for the controls
  const ROWS = (o.rows || []).concat(['#programArea .dp-phead .dp-tools', '#programArea .dp-phead .dp-head-b', '#programArea .bs-bar', '#programArea .dp-vtools', '#programArea .po-head-acts', '#programArea .po-sorts', '#programArea .bs-start-acts', '#programArea .dp-phead .dp-facts']);
  ROWS.forEach(sel => document.querySelectorAll(sel).forEach(row => {
    if (!shown(row) || !visRect(row)) return;
    // an inline-edit field (no fill, no border) is measured by its words: its padding is a hover box, not space
    const boxOf = (k) => { const q = k.getBoundingClientRect(); const c = getComputedStyle(k); if (k.tagName === 'INPUT' && /rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) && parseFloat(c.borderLeftWidth) === 0) { const pl = parseFloat(c.paddingLeft), pr = parseFloat(c.paddingRight); return { left: q.left + pl, right: q.right - pr, top: q.top, bottom: q.bottom, width: q.width - pl - pr, height: q.height }; } return q; };
    const kids = [...row.children].filter(k => shown(k) && (k.getBoundingClientRect().width > 2 || k.matches('[role="separator"], .dp-tools-sep, .bs-sep, hr')) && getComputedStyle(k).position !== 'absolute').map(k => ({ k, r: boxOf(k) })).sort((a, z) => a.r.left - z.r.left);
    if (kids.length < 2) return;
    const gaps = [];
    for (let i = 1; i < kids.length; i++) { const g = kids[i].r.left - kids[i - 1].r.right; if (g >= -0.5 && g <= 24 && !kids[i].k.matches('.dp-vtools')) gaps.push(Math.round(g)); }   /* .dp-vtools is pushed right (margin-left: auto) */   // a wider gap is a split pushed apart on purpose (margin-left: auto)
    const uniq = [...new Set(gaps)];
    if (uniq.length > 1 && Math.max(...uniq) - Math.min(...uniq) > 1) say('gap', sel + ' gaps ' + gaps.join('/'));
    const mids = kids.map(x => x.r.top + x.r.height / 2), m = mids.slice().sort((a, z) => a - z)[Math.floor(mids.length / 2)];
    const mk = kids[mids.indexOf(m)];
    kids.forEach((x, i) => { if (x.r.bottom <= mk.r.top || x.r.top >= mk.r.bottom) return;   // on another line of a wrapping row
      if (Math.abs(mids[i] - m) > 1 && x.r.height < 60) say('gap', sel + ' ' + name(x.k) + ' off-centre by ' + Math.round(mids[i] - m) + 'px'); });
    const hs = kids.filter(x => x.k.matches('button, .dk-btn, a.dk-btn, .dk-seg, .dp-wks, .dp-weeks') && x.r.height > 16).map(x => Math.round(x.r.height));
    const hu = [...new Set(hs)];
    if (hu.length > 1 && Math.max(...hu) - Math.min(...hu) > 1) say('gap', sel + ' heights ' + hs.join('/'));
    out.rows = out.rows || {}; out.rows[sel] = { gaps: [...new Set(gaps)].join('/'), heights: hu.join('/') };
  }));
  return { found: out, rows: out.rows || {}, cut: out.cut || [] };
}

// ---------- the states ----------
const H = (fn) => fn;
const toPrograms = async (p) => { await p.evaluate(() => { if (_dk.screen !== 'programs') deskGo('programs'); DeskProgram.toList(); }); await p.waitForTimeout(500); };
const openLifter = async (p, who, view) => { await p.evaluate(([who, view]) => { const a = Store.get().athletes.find(x => x.id === who || x.name === who); deskSetPbView(view || 'progress'); DeskProgram.openLifter(a.id); }, [who, view]); await p.waitForTimeout(500); };
// Hannah has no block: her page is the empty block's start (17 Dec: one empty state)
const hannah = async (p) => { await openLifter(p, 'Hannah Berg'); };
const hannahBlock = async (p) => { await hannah(p); await p.click('#programArea .bs-start-type'); await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.waitForTimeout(200); };
const esc = async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.mouse.move(2, 640); await p.waitForTimeout(100); };
const SNAP = () => { const els = [...document.querySelectorAll('#programArea *')]; window.__snap = els.map(e => { const q = e.getBoundingClientRect(); const cs = getComputedStyle(e); return [Math.round(q.left), Math.round(q.top), Math.round(q.width), Math.round(q.height), cs.visibility, cs.display, cs.opacity]; }); window.__snapN = els.length; };
const hoverTip = async (p, sel) => { const el = await p.$(sel); if (!el || !(await el.isVisible())) return false; await p.evaluate(SNAP); await el.hover(); await p.waitForTimeout(900); return true; };
const firstCell = (wk, col, row = 0) => `#programArea .bs-t tr.bs-row >> nth=${row} >> input.dp-cell[data-wk="${wk}"][data-col="${col}"]`;

const STATES = [
  // the list
  ['list-needs', async p => { await toPrograms(p); }],
  ['list-running', async p => { await toPrograms(p); await p.click('#programArea .po-sort-b >> nth=1'); }],
  ['list-everyone', async p => { await toPrograms(p); await p.click('#programArea .po-sort-b >> nth=2'); }],
  ['list-teams', async p => { await toPrograms(p); await p.click('#programArea .pg-sw-b:has-text("Teams")'); }],
  ['list-templates', async p => { await toPrograms(p); await p.click('#programArea .pg-sw-b:has-text("Templates")'); }],
  ['list-search', async p => { await toPrograms(p); await p.click('#programArea .pg-find-q'); await p.keyboard.type('ar'); await p.waitForTimeout(300); }, { opener: '#programArea .pg-find-q' }],
  ['list-search-none', async p => { await toPrograms(p); await p.click('#programArea .pg-find-q'); await p.keyboard.type('zzzq'); await p.waitForTimeout(300); }, { opener: '#programArea .pg-find-q' }],
  ['list-row-hover', async p => { await toPrograms(p); await p.hover('#programArea .po-row >> nth=1'); }],
  ['list-row-focus', async p => { await toPrograms(p); await p.focus('#programArea .po-row >> nth=1 >> .po-card'); await p.keyboard.press('ArrowDown'); }],
  ['list-strip-tip', async p => { await toPrograms(p); await p.click('#programArea .po-sort-b >> nth=1'); await hoverTip(p, '#programArea .po-strip i'); }],
  // the head, each crimson
  ['head-take', async p => { await openLifter(p, 'demo-a1'); }],
  ['head-no-block', async p => { await openLifter(p, 'Hannah Berg'); }],
  ['head-send-first', async p => { await hannahBlock(p); }],
  ['head-send-changes', async p => { await openLifter(p, 'Priya Shah'); await p.evaluate(() => { const id = Store.get().athletes.find(a => a.name === 'Priya Shah').id; const pr = Store.get().programs.find(x => x.athleteId === id); Store.update(s => { const q = s.programs.find(x => x.id === pr.id); const ex = q.weeks[q.weeks.length - 1].days[0].exercises[0]; if (ex && ex.sets[0]) ex.sets[0].reps = (Number(ex.sets[0].reps) || 3) + 1; }); DeskProgram.openLifter(id); }); await p.waitForTimeout(500); }],
  ['head-write-from', async p => { await openLifter(p, 'Anshul Date'); await p.evaluate(() => { const id = Store.get().athletes.find(a => a.name === 'Anshul Date').id; Store.update(s => { const q = s.programs.find(x => x.athleteId === id); q.weeks.push({ number: q.weeks.length + 1, days: q.weeks[q.weeks.length - 1].days.map(d => ({ name: d.name, exercises: [] })) }); }); DeskProgram.openLifter(id); }); await p.waitForTimeout(500); }],
  ['head-more-menu', async p => { await openLifter(p, 'demo-a1'); await p.click('#programArea .dp-phead .dp-more'); await p.waitForTimeout(250); }, { opener: '#programArea .dp-phead .dp-more' }],
  ['head-intake', async p => { await hannahBlock(p); await p.click('#programArea .dp-phead .dp-intake'); await p.waitForTimeout(250); }, { opener: '#programArea .dp-phead .dp-intake' }],
  ['tip-back', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .dp-phead .dp-back'); }, { opener: '#programArea .dp-phead .dp-back' }],
  ['tip-preview', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .dp-phead .dp-pvbtn'); }, { opener: '#programArea .dp-phead .dp-pvbtn' }],
  ['tip-full', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .dp-phead .dp-fsbtn'); }, { opener: '#programArea .dp-phead .dp-fsbtn' }],
  ['tip-more', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .dp-phead .dp-more'); }, { opener: '#programArea .dp-phead .dp-more' }],
  ['tip-help', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .bs-help'); }, { opener: '#programArea .bs-help' }],
  ['tip-fill-off', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .bs-bar .bs-tool >> nth=0'); }, { opener: '#programArea .bs-bar .bs-tool' }],
  ['tip-week', async p => { await openLifter(p, 'demo-a1'); await hoverTip(p, '#programArea .dp-phead .dp-wk >> nth=1'); }],
  // the Block
  ['block-hover', async p => { await openLifter(p, 'demo-a2'); await p.hover(firstCell(1, 'l', 1)); }],
  ['block-focus', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(1, 'l', 1)); }],
  ['block-editing', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(1, 'l', 1)); await p.keyboard.type('147.5'); }],
  ['block-range', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(1, 'n', 0)); await p.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight'); for (let i = 0; i < 2; i++) await p.keyboard.press('ArrowDown'); await p.keyboard.up('Shift'); }],
  ['block-progress-menu', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(1, 'l', 0)); await p.click('#programArea .bs-bar .bs-tool:has-text("Progress")'); await p.waitForTimeout(200); }, { opener: '#programArea .bs-bar .bs-tool.has-menu' }],
  ['block-fill-right', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(2, 'l', 0)); await p.keyboard.press(process.platform === 'darwin' ? 'Meta+r' : 'Control+r'); await p.waitForTimeout(300); }],
  ['block-paste', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(2, 'n', 0)); await p.evaluate(() => navigator.clipboard.writeText('3\t5\t@8\t150')); await p.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v'); await p.waitForTimeout(400); }],
  ['block-toast-action', async p => { await openLifter(p, 'demo-a2'); await p.click(firstCell(2, 'l', 0)); await p.keyboard.press('Delete'); await p.waitForTimeout(300); }],
  ['block-picker', async p => { await openLifter(p, 'demo-a2'); await p.click('#programArea .bs-day >> nth=0 >> .bg-addex-btn'); await p.keyboard.type('b'); await p.waitForTimeout(200); }, { opener: '#programArea .bs-day .bg-addex-btn' }],
  ['block-picker-none', async p => { await openLifter(p, 'demo-a2'); await p.click('#programArea .bs-day >> nth=0 >> .bg-addex-btn'); await p.keyboard.type('qqqzz'); await p.waitForTimeout(200); }, { opener: '#programArea .bs-day .bg-addex-btn' }],
  ['block-picker-low', async p => { await openLifter(p, 'demo-a2'); const n = await p.$$('#programArea .bs-day .bg-addex-btn'); await n[n.length - 1].scrollIntoViewIfNeeded(); await n[n.length - 1].click(); await p.keyboard.type('s'); await p.waitForTimeout(200); }, { opener: '#programArea .bs-day:last-of-type .bg-addex-btn' }],
  ['block-suggestions', async p => { await openLifter(p, 'demo-a1'); await p.click('#programArea .bs-bar .bs-sug'); await p.waitForTimeout(300); }, { opener: '#programArea .bs-bar .bs-sug' }],
  ['block-lifted-off', async p => { await openLifter(p, 'demo-a1'); const l = await p.$('#programArea .bs-ltog[aria-pressed="true"]'); if (l && await l.isVisible()) { await l.click(); } else { await p.evaluate(() => { localStorage.setItem('powa-bs-lifted', 'off'); DeskProgram.openLifter('demo-a1'); }); } await p.waitForTimeout(400); }],
  ['block-lifted-on', async p => { await openLifter(p, 'demo-a1'); const l = await p.$('#programArea .bs-ltog[aria-pressed="false"]'); if (l && await l.isVisible()) { await l.click(); } else { await p.evaluate(() => { localStorage.removeItem('powa-bs-lifted'); DeskProgram.openLifter('demo-a1'); }); } await p.waitForTimeout(400); }],
  ['block-9wk-scrolled', async p => { await openLifter(p, 'demo-a1'); await p.evaluate(() => { Store.update(s => { const q = s.programs.find(x => x.athleteId === 'demo-a1'); while (q.weeks.length < 9) q.weeks.push(JSON.parse(JSON.stringify(Object.assign({}, q.weeks[q.weeks.length - 1], { number: q.weeks.length + 1 })))); }); DeskProgram.openLifter('demo-a1'); }); await p.waitForTimeout(500); await p.evaluate(() => { const sc = document.querySelector('#programArea .bs-scroll, #programArea .bs'); const t = [...document.querySelectorAll('#programArea .bs, #programArea .bs *')].find(e => e.scrollWidth > e.clientWidth + 40 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)); if (t) { t.scrollLeft = 333; t.scrollTop = 120; } }); await p.waitForTimeout(200); }],
  // first block
  ['start-empty', async p => { await hannah(p); }],
  ['start-templates', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250); }, { opener: '#programArea .bs-start-b' }],
  ['start-copy', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("Copy")'); await p.waitForTimeout(250); }, { opener: '#programArea .bs-start-b:nth-child(2)' }],
  ['start-copy-dialog', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("Copy")'); await p.waitForTimeout(250); await p.click('.dk-menu [role="menuitem"] >> nth=0'); await p.waitForTimeout(600); }],
  ['start-bring', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("Bring")'); await p.waitForTimeout(500); }],
  ['start-template-dialog', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250); await p.click('.dk-menu [role="menuitem"]:has-text("3-Week") >> nth=0'); await p.waitForTimeout(500); }],
  ['start-fit', async p => { await hannah(p); await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250); await p.click('.dk-menu [role="menuitem"]:has-text("First 8 weeks") >> nth=0'); await p.waitForTimeout(800); }],
  ['start-typed', async p => { await hannah(p); await p.click('#programArea .bs-start-type'); await p.waitForTimeout(500); await p.keyboard.type('squat'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); for (const k of ['3', 'Tab', '4', 'Tab', '7', 'Tab']) { if (k === 'Tab') await p.keyboard.press('Tab'); else await p.keyboard.type(k); await p.waitForTimeout(200); } await p.waitForTimeout(2600); }],
  // the Week
  ['week-rest', async p => { await openLifter(p, 'demo-a3', 'sessions'); }],
  ['week-focus', async p => { await openLifter(p, 'demo-a3', 'sessions'); await p.click('#programArea .dp-week .dp-line >> nth=1 >> input.dp-cell >> nth=2'); }],
  ['week-editing', async p => { await openLifter(p, 'demo-a3', 'sessions'); await p.click('#programArea .dp-week .dp-line >> nth=1 >> input.dp-cell >> nth=2'); await p.keyboard.type('8'); }],
  ['week-note-full', async p => { await openLifter(p, 'demo-a1', 'sessions'); await p.evaluate(() => { const i = [...document.querySelectorAll('#programArea .dp-week input.dp-cell.dp-f')].find(x => x.value); if (i) { i.focus(); i.value = i.value + ', tempo 3-1-0 on every rep, belt from the second set'; i.dispatchEvent(new Event('input', { bubbles: true })); } }); await p.waitForTimeout(300); }],
  ['week-suggestions', async p => { await openLifter(p, 'demo-a1', 'sessions'); const c = await p.$('#programArea .dp-sugchip'); if (c) { await c.click(); await p.waitForTimeout(300); } }, { opener: '#programArea .dp-sugchip' }],
  ['week-picker', async p => { await openLifter(p, 'demo-a3', 'sessions'); const a = await p.$('#programArea .dp-week .dp-addex, #programArea .dp-week button:has-text("Add exercise")'); if (a) { await a.click(); await p.keyboard.type('pa'); await p.waitForTimeout(250); } }],
  // others
  ['template-edit', async p => { await toPrograms(p); await p.click('#programArea .pg-sw-b:has-text("Templates")'); await p.click('#programArea .po-row >> nth=0 >> .po-card'); await p.waitForTimeout(500); }],
  ['side-list', async p => { await toPrograms(p); await p.evaluate(() => deskSetPbView('progress')); await p.click('#programArea .po-sort-b >> nth=1'); await p.click('#programArea .po-row:has-text("Anshul") >> .po-act'); await p.waitForTimeout(700); }],
  ['full-screen', async p => { await openLifter(p, 'demo-a1'); await p.evaluate(() => DeskProgram.fullScreen()); await p.waitForTimeout(400); }],
];

const rowsSeen = {}, cutsSeen = {};
let first = true;
for (const V of VIEWS) {
  const tag = `${V.w}x${V.h} ${V.th}`;
  for (const [nm, drive, o] of STATES) {
    if (ONLY && !ONLY.test(nm)) continue;
    const p = await page('coach.html?demo=1#programs', V);
    let err = '';
    try { await drive(p); await p.waitForTimeout(200); } catch (e) { err = String(e.message || e).split('\n')[0].slice(0, 160); }
    if (err) { ok(`${tag} ${nm}: drove the state`, false, err); await p.context().close(); continue; }
    let r; try { r = await p.evaluate(audit, o || {}); } catch (e) { r = { found: ['audit: ' + String(e.message).split('\n')[0].slice(0, 160)], rows: {} }; }
    const f = r.found.filter ? r.found : [];
    ok(`${tag} ${nm}: no overlap, cut text, floats off, uneven gaps`, !f.length && !p.errs.length, f.concat(p.errs.map(x => 'error: ' + x)).join(' | '));
    (r.cut || []).forEach(c => { cutsSeen[c.replace(/\d+/g, '#')] = (cutsSeen[c.replace(/\d+/g, '#')] || 0) + 1; });
    if (V.w === 1000 && V.th === 'dark') { Object.entries(r.rows).forEach(([k, v]) => { rowsSeen[k] = rowsSeen[k] || new Set(); rowsSeen[k].add('gaps ' + v.gaps + ' · heights ' + v.heights); }); }
    if (SHOTS && (V.w === 1000 || V.th === 'dark')) await p.screenshot({ path: `${SHOTS}/${nm}-${V.w}-${V.th}.png` });
    await p.context().close();
  }
}
// the Block's and the Week's toolbars: the same tools, in the same order and form
if (!ONLY || ONLY.test('toolbars')) {
  const p = await page('coach.html?demo=1#programs', { w: 1000, h: 650, th: 'dark' });
  const read = (view) => p.evaluate(async (view) => { deskSetPbView(view); DeskProgram.openLifter('demo-a1'); await new Promise(r => setTimeout(r, 500));
    const bar = document.querySelector(view === 'progress' ? '#programArea .bs-bar' : '#programArea .dp-rebuild');
    return [...bar.querySelectorAll('button')].filter(b => b.offsetParent).map(b => { const t = (b.innerText || '').trim(); return { k: /undo/i.test(b.getAttribute('aria-label') || '') ? 'undo' : /redo/i.test(b.getAttribute('aria-label') || '') ? 'redo' : /progress/i.test(t) ? 'progress' : /clear/i.test(t) ? 'clear' : /fill|copy/i.test(t) ? 'fill' : /sugg|^\d+$/.test(t) || b.matches('.bs-sug') ? 'sug' : t === '?' ? 'help' : t.toLowerCase(), words: !!t, tip: !!(b.dataset.tip || b.title), h: Math.round(b.getBoundingClientRect().height) }; }); }, view);
  const B = await read('progress'), Wk = await read('sessions');
  const core = (x) => x.filter(t => ['fill', 'progress', 'clear', 'undo', 'redo'].includes(t.k)).map(t => t.k + (t.words ? ':w' : ':i')).join(',');
  ok('toolbars: the Block and the Week have the same tools in the same order and form', core(B) === core(Wk) && core(B) === 'fill:w,progress:w,clear:w,undo:i,redo:i', core(B) + ' | ' + core(Wk));
  ok('toolbars: every icon-only tool has a tooltip; one height', B.concat(Wk).every(t => t.words || t.tip) && new Set(B.concat(Wk).map(t => t.h)).size === 1, JSON.stringify(B.concat(Wk).map(t => t.k + t.h)));
  await p.context().close();
}
if (!ONLY || ONLY.test('starters')) {
  const p = await page('coach.html?demo=1#programs', { w: 1000, h: 650, th: 'dark' });
  await p.evaluate(() => { window.__gen = 0; ['generateStarterProgram', 'generateProgram', 'generateMeetPrep'].forEach(n => { const f = window[n]; if (typeof f === 'function') window[n] = function () { window.__gen++; return f.apply(this, arguments); }; }); });
  await toPrograms(p); await p.click('#programArea .pg-sw-b:has-text("Templates")'); await p.waitForTimeout(300);
  const rows = await p.evaluate(() => [...document.querySelectorAll('.po-g[data-group="starters"] .po-row .po-t')].map(x => x.innerText.trim()));
  const shelf = await p.evaluate(() => PowaShelf.list().map(x => x.name));
  ok('starters: every starter row is a shelf program (program-shelf.js), none made by a formula', rows.length >= 1 && rows.every(n => shelf.includes(n)), rows.join(' | '));
  await p.evaluate(() => { const id = Store.get().athletes.find(a => a.name === 'Hannah Berg').id; deskSetPbView('progress'); DeskProgram.openLifter(id); }); await p.waitForTimeout(500);
  await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250);
  const menu = await p.evaluate(() => [...document.querySelectorAll('.dk-menu [role="menuitem"]')].map(x => x.innerText.split('\n')[0].trim()));
  const res = [];
  for (const nm of rows) {
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    await p.click('#programArea .bs-start-b:has-text("template")'); await p.waitForTimeout(250);
    await p.click('.dk-menu [role="menuitem"]:has-text("' + nm + '")'); await p.waitForTimeout(900);
    const rev = await p.evaluate(() => (document.querySelector('.tf-modal') || {}).innerText || '');
    const chk = await p.evaluate((nm) => { const t = Store.get().programTemplates.filter(x => x.name === nm).pop(); const id = Store.get().athletes.find(a => a.name === 'Hannah Berg').id; return t ? PowaShelf.checkProgram({ weeks: t.payload.weeks }, { experience: 'beginner', e1rms: templateLifterMaxes(id) }).map(x => x.msg) : ['no template']; }, nm);
    res.push(nm + ': ' + (chk.length ? chk.slice(0, 2).join('; ') : 'passes') + (/limit|in a row/i.test(rev) ? ' (review warns)' : ''));
    await p.evaluate(() => { const b = [...document.querySelectorAll('.dk-modal-actions button')].find(x => /Cancel/.test(x.innerText)); if (b) b.click(); }); await p.waitForTimeout(300);
  }
  ok('starters: each, built for Hannah, passes the checker at her level, and its review raises no limit', res.every(r => /passes$/.test(r)), res.join(' | '));
  ok('starters: From a template… offers the same shelf starters', rows.every(n => menu.includes(n)), menu.join(' | '));
  ok('starters: nothing on the Templates tab or From a template… runs a formula generator', await p.evaluate(() => window.__gen === 0), String(await p.evaluate(() => window.__gen)));
  await p.context().close();
}
console.log('\nevery "…" left (state count):'); Object.entries(cutsSeen).forEach(([k, v]) => console.log('  ' + v + '× ' + k));
console.log('\nrows at 1000 dark:'); Object.entries(rowsSeen).forEach(([k, v]) => console.log('  ' + k + ': ' + [...v].join(' | ')));
await b.close();
console.log(`programs-states browser: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));   // (until 23 Dec the code was worked out and dropped: 24 failures ran as "passed")
