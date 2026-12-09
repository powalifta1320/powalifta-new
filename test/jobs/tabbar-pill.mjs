#!/usr/bin/env node
/*
 * The tab bar's selected pill against the BAR it sits in (27 Nov, the owner's two pictures of the Train and You pills:
 * "fix misalignments everywhere"). phone-align.mjs compared the pill with its TAB and called it aligned; what he saw
 * was the pill's tight corner reaching into the bar's round end. This measures what he saw.
 *
 * On every tab, for the lifter, a lifter training alone, the coach and a brand-new coach, at 375, 393 and 430 wide:
 *   - the gap between the pill and the bar's outline is the same all the way round, the bar's rounded ends included
 *     (within 1 px): an inner shape's corner radius = the outer one's minus the gap
 *   - the pill is as far from the bar's top as from its foot (0.5 px)
 *   - the first tab's pill is as far from the bar's left end as the last tab's is from its right end (0.5 px)
 *   - the tab's icon and its label are inside the pill, the label with 2 px to spare where the pill's corners curve in
 *   - the icon and label are centred in the pill (1 px)
 *
 *   CHROME_PATH=… node tabbar-pill.mjs <repoRoot> [outDir for pictures]
 */
import fs from 'node:fs';
import path from 'node:path';
import { open } from './lib.mjs';
const [ROOT, OUT] = process.argv.slice(2);
if (OUT) fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const say = (ok, what, more) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (more ? '  (' + more + ')' : '')); };
const r1 = (n) => Math.round(n * 10) / 10;

const measure = () => {
  const bar = document.getElementById('bottomTabs'), pill = bar && bar.querySelector('.bt-pill'); if (!pill) return null;
  const tab = bar.querySelector('.bottom-tab.active') || bar.querySelector('.bottom-tab[aria-selected="true"]');
  const B = bar.getBoundingClientRect(), bc = getComputedStyle(bar), P0 = pill.getBoundingClientRect(), pc = getComputedStyle(pill), pb = getComputedStyle(pill, '::before');
  const bw = parseFloat(bc.borderLeftWidth) || 0, rb = Math.min(parseFloat(bc.borderTopLeftRadius) || 0, B.height / 2);
  const byBefore = pb.content && pb.content !== 'none' && pb.content !== 'normal';
  const pw = byBefore ? (parseFloat(pb.width) || P0.width) : P0.width;
  const rp = Math.min(byBefore ? (parseFloat(pb.borderTopLeftRadius) || 0) : (parseFloat(pc.borderTopLeftRadius) || 0), pw / 2, P0.height / 2);
  const cx = P0.left + P0.width / 2; const P = { left: cx - pw / 2, right: cx + pw / 2, top: P0.top, bottom: P0.bottom };
  const I = { left: B.left + bw, right: B.right - bw, top: B.top + bw, bottom: B.bottom - bw, r: Math.max(0, rb - bw) };
  const side = { top: P.top - I.top, bottom: I.bottom - P.bottom, left: P.left - I.left, right: I.right - P.right };
  const corner = (px, py, ox, oy, sx, sy) => ((ox - px) * sx >= -0.05 && (oy - py) * sy >= -0.05) ? I.r - (Math.hypot(px - ox, py - oy) + rp) : null;
  const corners = [corner(P.left + rp, P.top + rp, I.left + I.r, I.top + I.r, 1, 1), corner(P.left + rp, P.bottom - rp, I.left + I.r, I.bottom - I.r, 1, -1), corner(P.right - rp, P.top + rp, I.right - I.r, I.top + I.r, -1, 1), corner(P.right - rp, P.bottom - rp, I.right - I.r, I.bottom - I.r, -1, -1)].filter((v) => v != null);
  let inside = null;
  if (tab) { const ic = tab.querySelector('svg'), lb = tab.querySelector('.bt-label'); const ir = ic ? ic.getBoundingClientRect() : null, lr = lb ? lb.getBoundingClientRect() : null;
    // how far the pill's outline curves in at a height y (0 on its straight sides)
    const curve = (y) => { const d = Math.min(y - P.top, P.bottom - y); return d >= rp ? 0 : rp - Math.sqrt(Math.max(0, rp * rp - (rp - d) * (rp - d))); };
    const spare = (r) => r ? Math.min(r.left - (P.left + Math.max(curve(r.top), curve(r.bottom))), (P.right - Math.max(curve(r.top), curve(r.bottom))) - r.right, r.top - P.top, P.bottom - r.bottom) : null;
    const top = Math.min(ir ? ir.top : 1e9, lr ? lr.top : 1e9), bot = Math.max(ir ? ir.bottom : -1e9, lr ? lr.bottom : -1e9);
    inside = { icon: spare(ir), label: spare(lr), labelText: lb ? lb.textContent.trim() : '', dx: ((lr || ir).left + (lr || ir).right) / 2 - cx, dy: (top + bot) / 2 - (P.top + P.bottom) / 2 }; }
  return { barH: B.height, rb, pw, ph: P0.height, rp, side, corner: corners.length ? Math.min(...corners) : null, inside };
};

for (const [who, url] of [['lifter', 'athlete.html?demo=1'], ['lifter training alone', 'athlete.html?demo=1&solo=1'], ['coach', 'coach.html?demo=1'], ['brand-new coach', 'coach.html?demo=1&fresh=1']]) {
  for (const w of [375, 393, 430]) {
    const s = await open(ROOT, url, { width: w, height: 852, fonts: true, phone: true, native: true });
    await s.page.evaluate(() => { try { localStorage.setItem('powa-theme', 'dark'); } catch (e) {} }); await s.page.reload(); await s.page.waitForTimeout(2600);
    const tabs = await s.page.evaluate(() => [...document.querySelectorAll('#bottomTabs .bottom-tab')].map((b) => b.getAttribute('data-src') || b.id));
    console.log('\n== ' + who + ', ' + w + ' wide, ' + tabs.length + ' tabs');
    const got = [];
    for (const t of tabs) {
      if (t === 'btabMore') continue;
      await s.page.evaluate((k) => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="' + k + '"]'); if (b) b.click(); }, t);
      await s.page.waitForTimeout(650);
      const m = await s.page.evaluate(measure); if (!m) { say(false, t + ': no pill'); continue; } got.push([t, m]);
      const near = Math.min(m.side.left, m.side.right), flat = Math.min(m.side.top, m.side.bottom, near);
      console.log('     ' + t + ': bar ' + r1(m.barH) + ' tall, corners ' + r1(m.rb) + ' · pill ' + r1(m.pw) + ' x ' + r1(m.ph) + ', corners ' + r1(m.rp) + ' · gaps: top ' + r1(m.side.top) + ', foot ' + r1(m.side.bottom) + ', left ' + r1(m.side.left) + ', right ' + r1(m.side.right) + (m.corner != null ? ', at the bar\'s round end ' + r1(m.corner) : ''));
      if (m.corner != null) say(Math.abs(m.corner - flat) <= 1, t + ': the gap at the bar\'s round end matches the gap on the pill\'s sides', 'round end ' + r1(m.corner) + ', sides ' + r1(flat));
      say(Math.abs(m.side.top - m.side.bottom) <= 0.5, t + ': as far from the bar\'s top as from its foot', r1(m.side.top) + ' and ' + r1(m.side.bottom));
      if (m.inside) { say(m.inside.label == null || m.inside.label >= 2, t + ': "' + m.inside.labelText + '" is inside the pill with 2 px to spare', 'spare ' + (m.inside.label == null ? 'n/a' : r1(m.inside.label)));
        say(m.inside.icon == null || m.inside.icon >= 2, t + ': the icon is inside the pill', 'spare ' + (m.inside.icon == null ? 'n/a' : r1(m.inside.icon)));
        say(Math.abs(m.inside.dx) <= 1 && Math.abs(m.inside.dy) <= 1, t + ': icon and label centred in the pill', 'off by ' + r1(m.inside.dx) + ' across, ' + r1(m.inside.dy) + ' down'); }
    }
    if (got.length >= 2) { const first = got[0][1], last = got[got.length - 1][1]; say(Math.abs(first.side.left - last.side.right) <= 0.5, 'the first tab\'s pill is as far from the left end as the last tab\'s is from the right end', r1(first.side.left) + ' and ' + r1(last.side.right)); }
    if (OUT) { const bar = await s.page.evaluate(() => { const r = document.getElementById('bottomTabs').getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: r.top - 8, width: Math.min(innerWidth, r.width + 16), height: r.height + 16 }; });
      for (const t of [tabs[0], tabs[tabs.length - 1]]) { await s.page.evaluate((k) => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="' + k + '"]'); if (b) b.click(); }, t); await s.page.waitForTimeout(600); await s.page.screenshot({ path: path.join(OUT, who.replace(/\W+/g, '-') + '-' + w + '-' + t + '.png'), clip: bar }); } }
    await s.close();
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
