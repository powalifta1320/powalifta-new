#!/usr/bin/env node
/*
 * Alignment sweep: every phone screen the layout scanner knows (test/uiscan.mjs, the app layout, dark), measured for the
 * things a person calls "misaligned" and the scanner does not look for:
 *
 *   pill-corner   the tab bar's selected pill against the BAR: the gap at the bar's rounded end vs the gap on its sides
 *   concentric    any rounded shape sitting in the rounded corner of the shape around it: is the gap the same all round?
 *   stack-left    two things stacked in one container whose left edges differ by 1.5 to 8 px
 *   row-centre    an icon beside one line of words, or two controls side by side, whose centres differ by 2 to 12 px
 *   off-centre-x  a control whose contents are meant to be centred and sit 2 px or more to one side
 *   off-centre-y  the same, up and down (icons 2 px, words 3 px)
 *   gutter        a card, a heading, the top bar's ends or the tab bar that is 1.5 to 8 px off the screen's own margin
 *   card-inset    two cards on one screen whose contents start 1.5 to 4 px apart from their own edges
 *
 * It reuses the scanner's own list of screens and its way of opening them (safe areas, the demo's tour off, the morning
 * check quiet), by reading test/uiscan.mjs of the tree it is pointed at and swapping its checks for these. Demo data
 * only; Supabase and Plausible are refused as in the scanner.
 *
 *   python3 -m http.server 4391 --bind 127.0.0.1      (in the tree to measure)
 *   BASE=http://127.0.0.1:4391/ CHROME_PATH=… node align-sweep.mjs <repoRoot> <outDir>
 *   ALIGN_ONLY='^a-' …   only the screens whose name matches;  ALIGN_LIGHT=1 …   the light theme too
 *
 * Output: <outDir>/issues.json (every finding per screen), <outDir>/summary.txt (each distinct finding once, with the
 * screens it is on), and a picture of every screen that has one. A finding is a measurement, not a verdict: read the
 * picture before calling it a fault.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const [ROOT, OUT] = process.argv.slice(2);
if (!ROOT || !OUT) { console.log('usage: align-sweep.mjs <repoRoot> <outDir>'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const PW = 'file://' + (process.env.PW_CORE || '/Users/hitesh/powalifta-merge-wt/.pw/node_modules/playwright-core/index.mjs');

/* ---------- the checks, run inside each screen ---------- */
function alignScan() {
  const vw = innerWidth; const out = [];
  const r1 = (n) => Math.round(n * 10) / 10;
  const tagl = (e) => e.tagName.toLowerCase();
  const csC = new Map(); const cs = (e) => { let s = csC.get(e); if (!s) { s = getComputedStyle(e); csC.set(e, s); } return s; };
  const shC = new Map();
  const shown = (e) => { if (shC.has(e)) return shC.get(e); let ok = true; const p = e.parentElement; if (p && p !== document.documentElement && !shown(p)) ok = false; else { const s = cs(e); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05 || e.hasAttribute('hidden')) ok = false; } shC.set(e, ok); return ok; };
  const R = (e) => e.getBoundingClientRect();
  const alpha = (c) => { if (!c || c === 'transparent') return 0; const m = /^rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[,/]/).map((x) => x.trim()); return p.length >= 4 ? parseFloat(p[3]) : 1; } const m2 = /\/\s*([\d.]+)(%?)\s*\)$/.exec(c); return m2 ? parseFloat(m2[1]) / (m2[2] ? 100 : 1) : 1; };
  const skC = new Map();
  const skin = (e) => { if (skC.has(e)) return skC.get(e); const s = cs(e); let v = false;
    if (alpha(s.backgroundColor) >= 0.03) v = true;
    else if (s.backgroundImage && s.backgroundImage !== 'none') v = true;
    else if (parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle !== 'none' && alpha(s.borderTopColor) >= 0.05 && parseFloat(s.borderLeftWidth) >= 1 && s.borderLeftStyle !== 'none') v = true;
    else if (/inset/.test(s.boxShadow || '')) v = true;
    skC.set(e, v); return v; };
  const MEDIA = /^(svg|img|canvas|video|input|textarea|select|progress|meter)$/;
  // What is PAINTED of a filled element. A control may carry a bigger tap area than it draws: a transparent border
  // with the fill clipped to the padding box (the coach's 44 px bell draws a 36 px disc). Measured by its box, that
  // bell "ended 12 px from the edge" when its disc ended at 16 (28 Nov: reported as a fault, and it was not one).
  const pC = new Map();
  const P = (e) => { if (pC.has(e)) return pC.get(e); const r = R(e), s = cs(e); let l = r.left, t = r.top, rr = r.right, bt = r.bottom;
    if (/padding-box|content-box/.test(s.backgroundClip || '')) { const cb = /content-box/.test(s.backgroundClip);
      const side = (S) => { const w = parseFloat(s['border' + S + 'Width']) || 0; const clear = s['border' + S + 'Style'] === 'none' || alpha(s['border' + S + 'Color']) < 0.05; return (clear ? w : 0) + (cb && clear ? (parseFloat(s['padding' + S]) || 0) : 0); };
      l += side('Left'); t += side('Top'); rr -= side('Right'); bt -= side('Bottom'); }
    const o = { left: l, top: t, right: rr, bottom: bt, width: rr - l, height: bt - t }; pC.set(e, o); return o; };
  const abs = (e) => /^(absolute|fixed)$/.test(cs(e).position);
  const textRects = (n) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5); };
  const grow = (box, q) => { if (!q || q.right - q.left <= 0 || q.bottom - q.top <= 0) return box; if (!box) return { l: q.left, r: q.right, t: q.top, b: q.bottom }; box.l = Math.min(box.l, q.left); box.r = Math.max(box.r, q.right); box.t = Math.min(box.t, q.top); box.b = Math.max(box.b, q.bottom); return box; };
  const asRect = (k) => ({ left: k.l, right: k.r, top: k.t, bottom: k.b });
  // what a person sees of an element: its own box if it has a fill or an outline, else its words and pictures
  const inkC = new Map();
  const contentInk = (e) => { let box = null; for (const n of e.childNodes) { if (n.nodeType === 3) { if (n.nodeValue.trim()) textRects(n).forEach((q) => { box = grow(box, q); }); } else if (n.nodeType === 1 && !abs(n)) { const k = ink(n); if (k) box = grow(box, asRect(k)); } } return box; };
  const ink = (e) => { if (inkC.has(e)) return inkC.get(e); let box = null;
    // a chart (a big svg or canvas) is not judged by its box: its drawing starts wherever its own padding puts it
    if (shown(e)) { const r = R(e); const t = tagl(e); if (r.width > 0 && r.height > 0) { if ((t === 'svg' || t === 'canvas') && (r.width > 96 || r.height > 96)) box = null; else if (MEDIA.test(t)) box = grow(null, r); else if (skin(e)) box = grow(null, P(e)); else box = contentInk(e); } }
    inkC.set(e, box); return box; };
  const lab = (e) => { const cls = (typeof e.className === 'string' && e.className.trim()) ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : ''; const t = (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 30); return tagl(e) + (e.id ? '#' + e.id : '') + cls + (t ? ' "' + t + '"' : ''); };
  const key = (e) => tagl(e) + (e.id && !/\d{3,}/.test(e.id) ? '#' + e.id : '') + ((typeof e.className === 'string' && e.className.trim()) ? '.' + e.className.trim().split(/\s+/).filter((c) => !/^(active|open|on|is-.*|av-h\d|lift-.*)$/.test(c)).slice(0, 2).join('.') : '');
  const push = (type, d, els, note) => { const rs = els.map(R); const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top)), x2 = Math.max(...rs.map((r) => r.right)), y2 = Math.max(...rs.map((r) => r.bottom)); out.push({ type, d, key: type + ' | ' + els.map(key).join(' | '), els: els.map(lab), box: [Math.round(x), Math.round(y), Math.round(x2 - x), Math.round(y2 - y)], note: note || '' }); };
  const rad = (e, c, r) => { const v = cs(e)['border' + c + 'Radius'] || '0'; const m = /^([\d.]+)(px|%)/.exec(v); if (!m) return 0; const n = m[2] === '%' ? Math.min(r.width, r.height) * parseFloat(m[1]) / 100 : parseFloat(m[1]); return Math.min(n, r.width / 2, r.height / 2); };
  const fixedC = new Map();
  const inFixed = (e) => { if (fixedC.has(e)) return fixedC.get(e); let v = false; for (let n = e; n && n !== document.body; n = n.parentElement) { if (cs(n).position === 'fixed') { v = true; break; } } fixedC.set(e, v); return v; };
  const inScroller = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { const o = cs(n).overflowX; if ((o === 'auto' || o === 'scroll') && n.scrollWidth > n.clientWidth + 4) return true; } return false; };
  const oneLine = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n, box = null, maxH = 0, any = false; while ((n = w.nextNode())) { if (!n.nodeValue.trim() || !shown(n.parentElement)) continue; textRects(n).forEach((q) => { box = grow(box, q); maxH = Math.max(maxH, q.height); any = true; }); } return any && (box.b - box.t) <= maxH * 1.35; };
  const hasText = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.nodeValue.trim() && shown(n.parentElement)) return true; } return false; };

  const all = [...document.body.querySelectorAll('*')].filter((e) => { const sv = e.closest('svg'); return (!sv || sv === e) && !/^(script|style|template|noscript|br|option)$/.test(tagl(e)); }).filter(shown).filter((e) => { const r = R(e); return r.width > 0 && r.height > 0; });
  const flowKids = (p) => [...p.children].filter((c) => shown(c) && !abs(c) && cs(c).display !== 'inline' && cs(c).display !== 'contents');

  /* 1. the tab bar's pill against the bar */
  const bar = document.getElementById('bottomTabs');
  if (bar && shown(bar)) { const pill = bar.querySelector('.bt-pill');
    if (pill && parseFloat(cs(pill).opacity) > 0.5) { const B = R(bar), bc = cs(bar), P0 = R(pill), pb = getComputedStyle(pill, '::before');
      const bw = parseFloat(bc.borderLeftWidth) || 0, rb = rad(bar, 'TopLeft', B);
      const drawnByBefore = pb.content && pb.content !== 'none' && pb.content !== 'normal';
      const pw = drawnByBefore ? (parseFloat(pb.width) || P0.width) : P0.width;
      const rp = Math.min(drawnByBefore ? (parseFloat(pb.borderTopLeftRadius) || 0) : (parseFloat(cs(pill).borderTopLeftRadius) || 0), pw / 2, P0.height / 2);
      const cx = P0.left + P0.width / 2; const P = { left: cx - pw / 2, right: cx + pw / 2, top: P0.top, bottom: P0.bottom };
      const I = { left: B.left + bw, right: B.right - bw, top: B.top + bw, bottom: B.bottom - bw, r: Math.max(0, rb - bw) };
      const side = { top: P.top - I.top, bottom: I.bottom - P.bottom, left: P.left - I.left, right: I.right - P.right };
      const corner = (px, py, ox, oy, sx, sy) => ((ox - px) * sx >= -0.05 && (oy - py) * sy >= -0.05) ? I.r - (Math.hypot(px - ox, py - oy) + rp) : null;
      const c = [corner(P.left + rp, P.top + rp, I.left + I.r, I.top + I.r, 1, 1), corner(P.left + rp, P.bottom - rp, I.left + I.r, I.bottom - I.r, 1, -1), corner(P.right - rp, P.top + rp, I.right - I.r, I.top + I.r, -1, 1), corner(P.right - rp, P.bottom - rp, I.right - I.r, I.bottom - I.r, -1, -1)].filter((v) => v != null);
      const near = Math.min(side.left, side.right);
      if (c.length && Math.min(...c) < Math.min(side.top, side.bottom, near) - 1.5) push('pill-corner', r1(Math.min(...c)), [bar], 'at the bar\'s rounded end the pill is ' + r1(Math.min(...c)) + ' px from the bar\'s outline; its sides are top ' + r1(side.top) + ', bottom ' + r1(side.bottom) + ', end ' + r1(near) + ' (bar corners ' + rb + ', pill corners ' + rp + ')');
      if (Math.abs(side.top - side.bottom) >= 1) push('pill-updown', r1(side.top - side.bottom), [bar], 'pill top gap ' + r1(side.top) + ', bottom gap ' + r1(side.bottom));
    } }

  /* 2. a rounded shape in the rounded corner of the shape around it */
  const CORN = [['TopLeft', 1, 1], ['TopRight', -1, 1], ['BottomLeft', 1, -1], ['BottomRight', -1, -1]];
  for (const O of all) { if (!skin(O) || MEDIA.test(tagl(O))) continue; const ro = R(O); if (Math.min(ro.width, ro.height) < 32) continue;
    const so = cs(O); const bwL = parseFloat(so.borderLeftWidth) || 0, bwT = parseFloat(so.borderTopWidth) || 0, bwR = parseFloat(so.borderRightWidth) || 0, bwB = parseFloat(so.borderBottomWidth) || 0;
    const I = { left: ro.left + bwL, right: ro.right - bwR, top: ro.top + bwT, bottom: ro.bottom - bwB };
    const radii = CORN.map(([c]) => Math.max(0, rad(O, c, ro) - bwL)); if (Math.max(...radii) < 12) continue;
    const clips = /hidden|clip/.test(so.overflow + so.overflowX + so.overflowY);
    let worst = null;
    for (const D of O.querySelectorAll('*')) { if (D.closest('svg') && tagl(D) !== 'svg') continue; if (!shown(D) || !skin(D)) continue; const rd = P(D); if (rd.width < 12 || rd.height < 12) continue;
      if (rd.left < I.left - 1 || rd.right > I.right + 1 || rd.top < I.top - 1 || rd.bottom > I.bottom + 1) continue;
      CORN.forEach(([c, sx, sy], i) => { const rO = radii[i]; if (rO < 12) return; const rD = rad(D, c, rd);
        const gx = sx > 0 ? rd.left - I.left : I.right - rd.right, gy = sy > 0 ? rd.top - I.top : I.bottom - rd.bottom;
        if (gx > 14 || gy > 14 || gx < -0.5 || gy < -0.5) return; if (clips && gx < 1 && gy < 1) return;   // a full-bleed strip the shape clips
        const ox = sx > 0 ? I.left + rO : I.right - rO, oy = sy > 0 ? I.top + rO : I.bottom - rO, px = sx > 0 ? rd.left + rD : rd.right - rD, py = sy > 0 ? rd.top + rD : rd.bottom - rD;
        if (!((ox - px) * sx > 0 && (oy - py) * sy > 0)) return;
        const gap = rO - (Math.hypot(px - ox, py - oy) + rD), want = Math.min(gx, gy);
        if (gap < want - 2 && (!worst || gap - want < worst.gap - worst.want)) worst = { D, gap, want, gx, gy, rO, rD, c };
      }); }
    if (worst) push('concentric', r1(worst.gap), [O, worst.D], 'the inner shape\'s ' + worst.c + ' corner is ' + r1(worst.gap) + ' px from the outer outline; its sides are ' + r1(worst.gx) + ' and ' + r1(worst.gy) + ' px in (outer corner ' + r1(worst.rO) + ', inner ' + r1(worst.rD) + ')');
  }

  /* 3. stacked things whose left edges differ by a little; 4. an icon beside words, or two controls, off each other's centre */
  const isIcon = (e, r) => { const t = tagl(e); if (t === 'svg' || t === 'img') return r.width <= 64 && r.height <= 64; return skin(e) && r.width <= 56 && r.width >= 6 && Math.abs(r.width - r.height) < 2; };
  for (const p of all) { if (tagl(p) === 'svg') continue; const ks = flowKids(p).map((c) => ({ c, k: ink(c) })).filter((x) => x.k); if (ks.length < 2) continue;
    const pr = R(p);
    const po = cs(p).overflowX; const pScrolls = (po === 'auto' || po === 'scroll') && p.scrollWidth > p.clientWidth + 4;   // a carousel: its items' left edges are the scroll's doing
    // every pair in the container, not only neighbours: left edges gathered into groups (within 1 px), and two groups
    // 1.5 to 8 px apart are one finding (the pair nearest each other on the page stands for the groups)
    if (!pScrolls) { const centred = (x) => Math.abs((x.k.l + x.k.r) / 2 - (pr.left + pr.right) / 2) < 1.5 && (x.k.r - x.k.l) < pr.width - 8;
      const cand = ks.filter((x) => !centred(x) && !/center|right|end/.test(cs(x.c).textAlign) && !((pr.right - x.k.r) < 1 && (x.k.l - pr.left) > 24)).sort((a, b) => a.k.l - b.k.l);
      const groups = []; cand.forEach((x) => { const g = groups[groups.length - 1]; if (g && x.k.l - g[g.length - 1].k.l <= 1) g.push(x); else groups.push([x]); });
      for (let i = 0; i + 1 < groups.length; i++) { const d = groups[i + 1][0].k.l - groups[i][groups[i].length - 1].k.l; if (d < 1.5 || d > 8) continue;
        let best = null; groups[i].forEach((A) => groups[i + 1].forEach((B) => { if (Math.min(A.k.b, B.k.b) - Math.max(A.k.t, B.k.t) > 2) return; const gap = Math.max(A.k.t, B.k.t) - Math.min(A.k.b, B.k.b); if (!best || gap < best.gap) best = { A, B, gap }; }));
        if (!best) continue; const first = best.A.k.t <= best.B.k.t ? best.A : best.B, second = first === best.A ? best.B : best.A;
        push('stack-left', r1(second.k.l - first.k.l), [p, first.c, second.c], 'left edges ' + r1(first.k.l) + ' and ' + r1(second.k.l)); } }
    const byLeft = ks.slice().sort((a, b) => a.k.l - b.k.l);
    for (let i = 0; i + 1 < byLeft.length; i++) { const A = byLeft[i], B = byLeft[i + 1]; if (B.k.l < A.k.r - 1) continue; const ov = Math.min(A.k.b, B.k.b) - Math.max(A.k.t, B.k.t); if (ov <= 0) continue;
      const ra = R(A.c), rb2 = R(B.c); const ia = isIcon(A.c, ra), ib = isIcon(B.c, rb2); const sa = skin(A.c), sb = skin(B.c);
      const cyA = (A.k.t + A.k.b) / 2, cyB = (B.k.t + B.k.b) / 2; const d = cyA - cyB; if (Math.abs(d) < 2 || Math.abs(d) > 12) continue;
      const wordsA = !sa && !ia && hasText(A.c) && oneLine(A.c), wordsB = !sb && !ib && hasText(B.c) && oneLine(B.c);
      // an icon beside a STACK of lines (a title over a sub-line) may sit on the first line or the middle: not judged
      const lone = (I, W) => !ks.some((x) => x !== I && x !== W && Math.min(I.k.b, x.k.b) - Math.max(I.k.t, x.k.t) > 0 && ((W.k.l >= I.k.r - 1) === (x.k.l >= I.k.r - 1)));
      if ((ia && wordsB && lone(A, B)) || (ib && wordsA && lone(B, A)) || (ia && ib && lone(A, B) && lone(B, A)) || (sa && sb && !ia && !ib && Math.abs(ra.height - rb2.height) < 30 && ra.height <= 72 && rb2.height <= 72 && ov >= Math.min(ra.height, rb2.height) * 0.5)) push('row-centre', r1(d), [p, A.c, B.c], 'centres ' + r1(cyA) + ' and ' + r1(cyB)); }
  }

  /* 5. a control whose contents are meant to be centred */
  for (const e of all) { const t = tagl(e); if (MEDIA.test(t) || !skin(e)) continue; const r = P(e); if (r.height < 18 || r.height > 72 || r.width < 18 || r.width > vw * 0.96) continue;
    if ([...e.children].some((c) => shown(c) && !abs(c) && skin(c) && R(c).width > r.width * 0.6 && R(c).height > r.height * 0.6)) continue;
    const ci = contentInk(e); if (!ci) continue; const s = cs(e);
    const padL = ci.l - r.left, padR = r.right - ci.r, padT = ci.t - r.top, padB = r.bottom - ci.b; if (Math.min(padL, padR, padT, padB) < -0.5) continue;
    const flexy = /flex|grid/.test(s.display);
    const cH = s.textAlign === 'center' || (flexy && /center/.test(s.justifyContent + ' ' + s.justifyItems)) || (t === 'button' && s.textAlign !== 'left' && s.textAlign !== 'start' && !flexy);
    const media = !hasText(e); const round = Math.abs(r.width - r.height) < 2;
    if (cH && Math.abs(padL - padR) >= 2) push('off-centre-x', r1(padL - padR), [e], 'room left ' + r1(padL) + ', right ' + r1(padR));
    const cV = (flexy && /center/.test(s.alignItems + ' ' + s.alignContent)) || t === 'button' || round;
    if (cV && media && Math.abs(padT - padB) >= 2) push('off-centre-y', r1(padT - padB), [e], 'room above ' + r1(padT) + ', below ' + r1(padB));
    else if (cV && !media && oneLine(e) && Math.abs(padT - padB) >= 3) push('off-centre-y', r1(padT - padB), [e], 'words: room above ' + r1(padT) + ', below ' + r1(padB));
  }

  /* 6. the screen's own margin */
  const cardAnc = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { if (skin(n)) { const r = R(n); if (rad(n, 'TopLeft', r) >= 8 || r.width < vw - 2) return n; } } return null; };
  const cards = all.filter((e) => { if (!skin(e) || MEDIA.test(tagl(e)) || inFixed(e) || inScroller(e)) return false; const r = P(e); return r.width >= vw * 0.55 && r.width < vw - 2 && r.height >= 36 && rad(e, 'TopLeft', r) >= 8 && !cardAnc(e); });
  if (cards.length >= 2) { const count = {}; cards.forEach((e) => { const k = Math.round(R(e).left * 2) / 2; count[k] = (count[k] || 0) + 1; }); const G = parseFloat(Object.entries(count).sort((a, b) => b[1] - a[1])[0][0]);
    if (count[G] >= 2) {
      const off = (v) => Math.abs(v - G) >= 1.5 && Math.abs(v - G) <= 8;
      cards.forEach((e) => { const r = P(e); if (off(r.left)) push('gutter', r1(r.left - G), [e], 'card starts at ' + r1(r.left) + ', the screen\'s margin is ' + G); if (off(vw - r.right)) push('gutter', r1((vw - r.right) - G), [e], 'card ends ' + r1(vw - r.right) + ' from the right, the margin is ' + G); });
      all.forEach((e) => { if (inFixed(e) || inScroller(e) || cardAnc(e) || skin(e) || MEDIA.test(tagl(e))) return; if (![...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) return; if (/center|right|end/.test(cs(e).textAlign)) return; const k = ink(e); if (!k) return; if (off(k.l) && k.l < vw / 2) push('gutter', r1(k.l - G), [e], 'words start at ' + r1(k.l) + ', the margin is ' + G); });
      const nav = document.querySelector('.nav'); if (nav && shown(nav)) { const k = contentInk(nav); if (k) { if (off(k.l)) push('gutter', r1(k.l - G), [nav], 'the top bar\'s first thing starts at ' + r1(k.l) + ', the margin is ' + G); if (off(vw - k.r)) push('gutter', r1((vw - k.r) - G), [nav], 'the top bar\'s last thing ends ' + r1(vw - k.r) + ' from the right, the margin is ' + G); } }
      if (bar && shown(bar)) { const r = R(bar); if (off(r.left)) push('gutter', r1(r.left - G), [bar], 'the tab bar starts at ' + r1(r.left) + ', the margin is ' + G); }
    } }
  /* 7. the cards of one screen: how far in their contents start. Two cards 1.5 to 4 px apart in that read as a slip */
  { const ins = cards.map((e) => { const r = P(e), k = contentInk(e); if (!k) return null; if (Math.abs((k.l + k.r) / 2 - (r.left + r.right) / 2) < 1.5 && (k.r - k.l) < r.width - 24) return null; return { e, v: k.l - r.left }; }).filter((x) => x && x.v >= 4 && x.v <= 40).sort((x, y) => x.v - y.v);
    const gs = []; ins.forEach((x) => { const g = gs[gs.length - 1]; if (g && x.v - g[g.length - 1].v <= 1) g.push(x); else gs.push([x]); });
    for (let i = 0; i + 1 < gs.length; i++) { const d = gs[i + 1][0].v - gs[i][gs[i].length - 1].v; if (d < 1.5 || d > 4) continue; push('card-inset', r1(d), [gs[i][0].e, gs[i + 1][0].e], 'one card\'s contents start ' + r1(gs[i][0].v) + ' px in from its edge (' + gs[i].length + ' such on this screen), another\'s ' + r1(gs[i + 1][0].v) + ' (' + gs[i + 1].length + ')'); } }
  return out;
}

/* ---------- the scanner's screens and runner, with these checks in place of its own ---------- */
const src = fs.readFileSync(path.join(ROOT, 'test/uiscan.mjs'), 'utf8');
const swap = (text, from, to, must = true) => { if (!text.includes(from)) { if (must) { console.log('align-sweep: test/uiscan.mjs has changed shape; not found: ' + from.slice(0, 70)); process.exit(2); } return text; } return text.replace(from, to); };
let gen = src;
// The scanner finds playwright-core through test/need.mjs since 9 Dec 2026 (older trees imported it by name). The
// generated copy runs from <outDir>, so its relative import of need.mjs points back at the tree being measured.
gen = swap(gen, "await import('playwright-core')", 'await import(' + JSON.stringify(PW) + ')', false);
gen = swap(gen, "from './need.mjs'", 'from ' + JSON.stringify(pathToFileURL(path.join(path.resolve(ROOT), 'test/need.mjs')).href), false);
if (!process.env.PLAYWRIGHT_CORE && fs.existsSync(PW.replace(/^file:\/\//, ''))) process.env.PLAYWRIGHT_CORE = path.dirname(PW.replace(/^file:\/\//, ''));
gen = swap(gen, 'const run = ONLY ? screens.filter((s) => ONLY.test(s.name)) : screens;',
  "const AONLY = process.env.ALIGN_ONLY ? new RegExp(process.env.ALIGN_ONLY) : null;\nconst run = screens.filter((s) => (s.mode || 'app') === 'app' && (process.env.ALIGN_LIGHT || (s.theme || 'dark') !== 'light') && (!AONLY || AONLY.test(s.name)));");
gen = swap(gen, 'const issues = await page.evaluate(scan, [app, s.t44 || null]);', 'const issues = await page.evaluate(ALIGN_SCAN);');
gen = swap(gen, 'if (s.frame) {', 'if (false) {', false);
gen = swap(gen, 'const all = {};', 'const ALIGN_SCAN = ' + alignScan.toString() + ';\nconst all = {};');
const genPath = path.join(OUT, 'align-sweep.gen.mjs');
fs.writeFileSync(genPath, gen);
const run = spawnSync(process.execPath, [genPath, OUT], { stdio: ['ignore', 'pipe', 'inherit'], env: process.env, maxBuffer: 1 << 26 });
const log = String(run.stdout || ''); fs.writeFileSync(path.join(OUT, 'run.log'), log);
const failedScreens = log.split('\n').filter((l) => /^FAILED /.test(l));

/* ---------- each distinct finding once ---------- */
const issues = JSON.parse(fs.readFileSync(path.join(OUT, 'issues.json'), 'utf8'));
const groups = new Map();
for (const [screen, list] of Object.entries(issues)) for (const f of list) { if (!f.key) { const k = 'other | ' + f.type + ' | ' + String(f.detail || '').slice(0, 80); if (!groups.has(k)) groups.set(k, { type: f.type, first: f, screens: [], ds: [] }); groups.get(k).screens.push(screen); continue; } if (!groups.has(f.key)) groups.set(f.key, { type: f.type, first: f, firstScreen: screen, screens: [], ds: [] }); const g = groups.get(f.key); if (!g.screens.includes(screen)) g.screens.push(screen); g.ds.push(f.d); }
const order = ['pill-corner', 'pill-updown', 'concentric', 'gutter', 'card-inset', 'stack-left', 'row-centre', 'off-centre-x', 'off-centre-y'];
const lines = [];
const nScreens = Object.keys(issues).length;
lines.push(nScreens + ' phone screens measured in ' + ROOT + (failedScreens.length ? ' (' + failedScreens.length + ' did not open)' : '') + '; ' + groups.size + ' distinct findings');
for (const type of [...order, ...[...new Set([...groups.values()].map((g) => g.type))].filter((t) => !order.includes(t))]) {
  const gs = [...groups.values()].filter((g) => g.type === type).sort((a, b) => b.screens.length - a.screens.length); if (!gs.length) continue;
  lines.push('\n== ' + type + ': ' + gs.length);
  for (const g of gs) { const f = g.first; const ds = g.ds.filter((d) => typeof d === 'number'); const span = ds.length ? (Math.min(...ds) === Math.max(...ds) ? Math.min(...ds) : Math.min(...ds) + ' to ' + Math.max(...ds)) + ' px' : '';
    lines.push('  [' + g.screens.length + ' screen' + (g.screens.length > 1 ? 's' : '') + '] ' + span + '  ' + (f.note || f.detail || ''));
    (f.els || []).forEach((e, i) => lines.push('        ' + (i === 0 && f.els.length > 1 ? 'in ' : '   ') + e));
    lines.push('        on: ' + g.screens.slice(0, 6).join(', ') + (g.screens.length > 6 ? ', …' : '') + (f.box ? '   at ' + f.box.join(',') + ' on ' + (g.firstScreen || g.screens[0]) : '')); }
}
fs.writeFileSync(path.join(OUT, 'summary.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
if (failedScreens.length) console.log('\n' + failedScreens.join('\n'));
process.exit(0);
