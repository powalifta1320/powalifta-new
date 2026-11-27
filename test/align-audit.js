// ALIGNMENT AUDIT (27 Nov 2026, after the owner's "fix misalignments evertywher pls": a pill 2.5 px from a bar's round
// end had passed every check, because the checks compared it with its tab and never with the bar it sits in).
// Run in the page: UISCAN_AUDIT=test/align-audit.js node test/uiscan.mjs <outDir> writes outDir/audit/<screen>.txt.
// It measures the whole document (window.__ALL = 0 for only what is on screen) inside window.__ROOT; with a sheet or a
// pop-up open and no __ROOT, it measures that sheet. It returns findings as text, one per line, for a person to judge
// (it cannot know intent: an indent on purpose and a 2 px miss look the same to it):
//   NEST   an inner rounded shape sitting in an outer shape's corner: side gaps vs the gap round the corner
//          (rule: inner radius = outer radius - gap). "tight" = the corner gap is smaller than the side gaps.
//   INSET  a shape hugging a corner of its container with unequal gaps to the two edges (12 from the top, 15 from the side)
//   GUTTER loose content whose left/right edge misses the screen's gutter by 1 to 5 px
//   COLS   inside one container, left (or right) edges that miss each other by 1 to 4.5 px
//   CENTRE a lone icon or word inside a button / chip / tile that is not centred in it
//   ROW    neighbours in one row whose vertical centres miss by 1 to 4 px
//   GAPS   a run of like siblings with unequal gaps
// Numbers are CSS px. Text boxes are the text's own box (not ink): a leading "1" sits ~2 px inside its box at 21 px+.
(() => {
  const open = [...document.querySelectorAll('.ui-sheet, .modal, .ob-sheet, .bottom-more-sheet.open .bms-inner')].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 40 && r.height > 40 && s.display !== 'none' && s.visibility !== 'hidden' && !e.closest('.leaving, [hidden]') && r.top < innerHeight && r.bottom > 0; });
  const root = window.__ROOT ? document.querySelector(window.__ROOT) : (open.length ? open[open.length - 1] : document.body); if (!root) return 'no root';
  const VW = innerWidth, VH = innerHeight, G = window.__GUTTER || 16, ALL = window.__ALL === undefined ? true : !!window.__ALL;
  const f = (n) => String(Math.round(n * 10) / 10);
  const R = (el) => el.getBoundingClientRect();
  // shown: not hidden by itself or by anything above it (a closed panel parked off screen, a faded-out layer, the
  // demo's banner), and, for anything in a fixed layer, actually on the screen
  const gone = new Map();
  const hiddenUp = (el) => { if (!el || el === document.documentElement) return false; if (gone.has(el)) return gone.get(el); const s = getComputedStyle(el);
    let h = s.visibility === 'hidden' || s.display === 'none' || +s.opacity <= 0.05 || el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' && s.pointerEvents === 'none' || /demo-banner|demo-pill|ai-panel|ai-chat/.test(typeof el.className === 'string' ? el.className : '') && el.id !== 'x';
    if (!h && s.position === 'fixed') { const r = R(el); h = r.bottom <= 0 || r.top >= VH || r.right <= 0 || r.left >= VW; }
    if (!h) h = hiddenUp(el.parentElement); gone.set(el, h); return h; };
  const visible = (el) => { const r = R(el); if (r.width < 1 || r.height < 1) return false; if (!ALL && (r.bottom < 0 || r.top > VH)) return false; if (r.right < 0 || r.left > VW) return false; return !hiddenUp(el); };
  // centred on purpose: its parent centres its children, so its own left edge is not an edge to line up
  const centred = (el) => { const p = el.parentElement; if (!p) return false; const s = getComputedStyle(p), me = getComputedStyle(el); const col = (s.flexDirection || '').startsWith('column');
    return me.textAlign === 'center' || /flex|grid/.test(s.display) && (col ? /center/.test(s.alignItems) : /center|space-around|space-evenly/.test(s.justifyContent)) || /center/.test(s.justifyItems) || /center/.test(s.placeItems || ''); };
  const nm = (el) => { if (!el || !el.tagName) return '?'; const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : ''; return (el.id ? '#' + el.id.slice(0, 22) : el.tagName.toLowerCase() + (c ? '.' + c : '')); };
  const words = (el) => { const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(); return t ? ' "' + t.slice(0, 22) + '"' : ''; };
  const skinned = (el) => { const s = getComputedStyle(el); const bg = s.backgroundColor, a = bg.startsWith('rgba') ? parseFloat(bg.split(',')[3]) : (bg === 'transparent' ? 0 : 1);
    return a > 0.02 || s.backgroundImage !== 'none' || (parseFloat(s.borderTopWidth) > 0 && !/, 0\)$/.test(s.borderTopColor) && s.borderTopStyle !== 'none') || (s.boxShadow !== 'none' && /inset|0px 0px 0px/.test(s.boxShadow)); };
  const rad = (el) => { const s = getComputedStyle(el), r = R(el); let v = s.borderTopLeftRadius; let n = v.endsWith('%') ? parseFloat(v) / 100 * Math.min(r.width, r.height) : parseFloat(v) || 0; return Math.min(n, r.width / 2, r.height / 2); };
  const els = [...root.querySelectorAll('*')].filter((e) => !e.closest('svg') || e.tagName === 'svg').filter(visible);
  const boxes = els.filter((e) => e.tagName !== 'svg' && skinned(e) && R(e).width >= 12 && R(e).height >= 12);
  const boxSet = new Set(boxes);
  const owner = (el) => { let p = el.parentElement; while (p && p !== document.documentElement) { if (boxSet.has(p)) return p; p = p.parentElement; } return null; };
  const out = [];
  const seen = new Set(); const push = (k, line) => { const key = k + line; if (seen.has(key)) return; seen.add(key); out.push(k + '  ' + line); };

  // ---- NEST + INSET
  for (const P of boxes) {
    const O = owner(P); if (!O) continue; const o = R(O), p = R(P), ro = rad(O), rp = rad(P);
    if (p.width > o.width + 1 || p.height > o.height + 1) continue;
    const g = { l: p.left - o.left, r: o.right - p.right, t: p.top - o.top, b: o.bottom - p.bottom };
    const clips = getComputedStyle(O).overflow !== 'visible';
    for (const [h, v] of [['l', 't'], ['r', 't'], ['l', 'b'], ['r', 'b']]) {
      const dx = g[h], dy = g[v]; if (dx < -0.5 || dy < -0.5 || dx > 26 || dy > 26) continue;
      if (clips && dx <= 2 && dy <= 2) continue;   // a child that fills its clipped parent's corner is cut to its shape
      if (ro >= 6 && dx < ro && dy < ro) {
        // corner zone: the smallest gap between the two outlines round the corner
        const ocx = ro, ocy = ro, pcx = dx + rp, pcy = dy + rp; let min = 1e9;
        for (let a = 0; a <= 90; a += 3) { const ux = -Math.cos(a * Math.PI / 180), uy = -Math.sin(a * Math.PI / 180); const x = pcx + rp * ux, y = pcy + rp * uy; if (x > ocx || y > ocy) { min = Math.min(min, Math.min(x, y)); continue; } min = Math.min(min, ro - Math.hypot(x - ocx, y - ocy)); }
        const side = Math.min(dx, dy);
        if (min < side - 1) push('NEST ', `tight ${h}${v} corner: ${nm(P)}${words(P)} r${f(rp)} in ${nm(O)} r${f(ro)}: sides ${f(dx)} / ${f(dy)}, corner ${f(min)}  (concentric would be r${f(Math.max(0, ro - side))})`);
      }
      if (dx <= 24 && dy <= 24 && Math.abs(dx - dy) >= 1 && Math.abs(dx - dy) <= 5 && p.width < o.width * 0.6 && p.height < o.height * 0.75) push('INSET', `${nm(P)}${words(P)} in the ${h}${v} corner of ${nm(O)}: ${f(dx)} from the side, ${f(dy)} from the ${v === 't' ? 'top' : 'foot'}`);
    }
  }

  // ---- leaves: text runs, icons, and skinned boxes with no skinned box inside
  const leaves = [];
  for (const e of els) {
    if (e.tagName === 'svg' || e.tagName === 'IMG' || e.tagName === 'CANVAS') { const r = R(e); leaves.push({ el: e, k: 'ico', l: r.left, r: r.right, t: r.top, b: r.bottom, n: nm(e.parentElement) + '>' + e.tagName.toLowerCase() }); continue; }
    for (const c of e.childNodes) if (c.nodeType === 3 && c.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(c); const q = g.getBoundingClientRect(); if (q.width >= 1) leaves.push({ el: e, k: 'txt', l: q.left, r: q.right, t: q.top, b: q.bottom, n: nm(e) + ' "' + c.textContent.trim().slice(0, 20) + '"', ta: getComputedStyle(e).textAlign }); }
  }
  for (const b of boxes) { const r = R(b); if (r.width < VW * 0.9) leaves.push({ el: b, k: 'box', l: r.left, r: r.right, t: r.top, b: r.bottom, n: nm(b) + words(b) }); }

  // ---- GUTTER: loose content (no skinned container narrower than the screen) near the gutter but not on it
  if (root === document.body) for (const L of leaves) {
    if (L.el.closest('.bottom-tabs')) continue;
    let o = owner(L.el); while (o && R(o).width >= VW - 1) o = owner(o);
    if (o) continue;
    const dl = L.l - G, dr = (VW - G) - L.r;
    if (Math.abs(dl) >= 0.75 && Math.abs(dl) <= 5) push('GUTTER', `left ${f(L.l)} (gutter ${G}): ${L.n}`);
    if (Math.abs(dr) >= 0.75 && Math.abs(dr) <= 5 && L.k !== 'txt') push('GUTTER', `right ${f(VW - L.r)} from the edge (gutter ${G}): ${L.n}`);
  }

  // ---- COLS: per container, left edges and right edges that nearly meet
  const groups = new Map();
  for (const L of leaves) { if (L.el.closest('.bottom-tabs')) continue; let o = L.k === 'box' ? owner(L.el) : (boxSet.has(L.el) ? L.el : owner(L.el)); const key = o || root; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(L); }
  for (const [o, list] of groups) {
    if (list.length < 2) continue;
    for (const side of ['l', 'r']) {
      // left edges: everything that is not centred on purpose. right edges: icons, shapes and right-aligned text only
      // (the end of a left-aligned line of words is wherever the words end)
      const use = list.filter((L) => !centred(L.el) && (side === 'l' ? !(L.k === 'txt' && /right|end/.test(L.ta || '')) : (L.k !== 'txt' || /right|end/.test(L.ta || ''))));
      const vals = []; for (const L of use) { const v = L[side]; let c = vals.find((x) => Math.abs(x.v - v) < 0.6); if (!c) vals.push(c = { v, items: [] }); c.items.push(L); }
      vals.sort((a, b) => a.v - b.v);
      for (let i = 0; i + 1 < vals.length; i++) { const d = vals[i + 1].v - vals[i].v; if (d >= 0.75 && d <= 4.5) {
        const A = vals[i].items, B = vals[i + 1].items;
        // only when the two are stacked (not side by side in one line)
        const stacked = A.some((a) => B.some((b) => a.b <= b.t + 2 || b.b <= a.t + 2)); if (!stacked) continue;
        push('COLS ', `${side === 'l' ? 'left' : 'right'} edges ${f(vals[i].v)} vs ${f(vals[i + 1].v)} in ${nm(o)}: ${A[0].n}${A.length > 1 ? ' (+' + (A.length - 1) + ')' : ''}  |  ${B[0].n}${B.length > 1 ? ' (+' + (B.length - 1) + ')' : ''}`);
      } }
    }
  }

  // ---- CENTRE: one icon or one word alone in a button-like box
  for (const b of els) {
    const isBtn = b.tagName === 'BUTTON' || b.getAttribute('role') === 'button' || (boxSet.has(b) && R(b).width <= 72 && R(b).height <= 72);
    if (!isBtn) continue; const r = R(b);
    const mine = leaves.filter((L) => L.k !== 'box' && b.contains(L.el) && L.el !== b || (L.el === b && L.k === 'txt'));
    if (mine.length !== 1) continue; const L = mine[0];
    const dx = (L.l + L.r) / 2 - (r.left + r.right) / 2, dy = (L.t + L.b) / 2 - (r.top + r.bottom) / 2;
    if (Math.abs(dx) >= 0.75 || Math.abs(dy) >= 0.75) { const s = getComputedStyle(b); if (s.textAlign === 'left' || s.textAlign === 'start' && s.display.indexOf('flex') < 0 && s.display.indexOf('grid') < 0 && r.width > 100) continue; if (r.width > 140 && Math.abs(dx) > 6) continue; push('CENTRE', `${L.n} in ${nm(b)} (${f(r.width)}x${f(r.height)}): off centre by ${f(dx)} across, ${f(dy)} down`); }
  }

  // ---- ROW: neighbours in a centred row whose centres miss
  for (const p of els) {
    const s = getComputedStyle(p); if (!/flex|grid/.test(s.display) || (s.flexDirection || '').startsWith('column')) continue; if (!/center/.test(s.alignItems)) continue;
    const kids = [...p.children].filter(visible).filter((k) => getComputedStyle(k).position !== 'absolute'); if (kids.length < 2) continue;
    const cs = kids.map((k) => { let r = R(k); if (!k.children.length && k.tagName !== 'svg') { const g = document.createRange(); g.selectNodeContents(k); const q = g.getBoundingClientRect(); if (q.height) r = q; } return { k, c: (r.top + r.bottom) / 2, t: r.top, b: r.bottom }; });
    const first = cs[0]; if (cs.some((x) => x.b < first.t || x.t > first.b)) continue;   // wrapped rows
    const lo = Math.min(...cs.map((x) => x.c)), hi = Math.max(...cs.map((x) => x.c));
    if (hi - lo >= 1 && hi - lo <= 4) push('ROW  ', `${nm(p)}: centres ${cs.map((x) => nm(x.k) + ' ' + f(x.c)).join(', ')}`);
  }

  // ---- GAPS: runs of like siblings
  for (const p of els) {
    const kids = [...p.children].filter(visible).filter((k) => getComputedStyle(k).position !== 'absolute'); if (kids.length < 3) continue;
    const cls = (k) => k.tagName + '.' + (typeof k.className === 'string' ? k.className.split(/\s+/)[0] : '');
    if (!kids.every((k) => cls(k) === cls(kids[0]))) continue;
    const rs = kids.map(R); const horiz = rs.every((r) => Math.abs(r.top - rs[0].top) < 2), vert = rs.every((r) => Math.abs(r.left - rs[0].left) < 2);
    if (!horiz && !vert) continue;
    const gaps = []; for (let i = 0; i + 1 < rs.length; i++) gaps.push(horiz ? rs[i + 1].left - rs[i].right : rs[i + 1].top - rs[i].bottom);
    const lo = Math.min(...gaps), hi = Math.max(...gaps); if (hi - lo >= 0.9 && hi - lo <= 6) push('GAPS ', `${nm(p)} > ${nm(kids[0])} x${kids.length}: gaps ${gaps.map(f).join(', ')}`);
    if (horiz) { const ws = rs.map((r) => r.width); const wl = Math.min(...ws), wh = Math.max(...ws); const hs = rs.map((r) => r.height); if (Math.max(...hs) - Math.min(...hs) >= 1 && Math.max(...hs) - Math.min(...hs) <= 4) push('GAPS ', `${nm(p)} > ${nm(kids[0])} x${kids.length}: heights ${hs.map(f).join(', ')}`); }
  }
  return out.length ? out.sort().join('\n') : 'clean';
})()
