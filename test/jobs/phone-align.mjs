#!/usr/bin/env node
/*
 * The owner's "misalignment" points (27 Nov), measured instead of eyeballed, on any tree, in the app's layout:
 *   - Train: do the cards (the set card, the coach's note) share their left and right edges?
 *   - the tab bar: is the selected pill centred on its tab, on every tab, lifter and coach?
 *   - Tools: are the tiles one size, on one grid?
 *   - You: does every row have a symbol, all in one column?
 *   - the top bar when a screen is scrolled: solid black, or see-through?
 *
 *   CHROME_PATH=… node test/jobs/phone-align.mjs <repoRoot> <outDir>   (for pictures of the glass use the full Chromium build as CHROME_PATH: the headless shell does not draw the bars' blur)
 */
import fs from 'node:fs';
import path from 'node:path';
import { open } from './lib.mjs';
const [ROOT, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const boot = async (url) => { const s = await open(ROOT, url, { width: 393, height: 852, fonts: true, phone: true, native: true }); await s.page.evaluate(() => { try { localStorage.setItem('powa-theme', 'dark'); } catch (e) {} }); await s.page.reload(); await s.page.waitForTimeout(2800); return s; };
const r1 = (n) => Math.round(n * 10) / 10;

async function pills(page, label) {
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#bottomTabs .bottom-tab')].map((b) => b.getAttribute('data-src') || b.id));
  const out = [];
  for (const t of tabs) {
    await page.evaluate((k) => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="' + k + '"]'); if (b) b.click(); }, t);
    await page.waitForTimeout(700);
    const m = await page.evaluate((k) => {
      const b = document.querySelector('#bottomTabs .bottom-tab[data-src="' + k + '"]'), p = document.querySelector('#bottomTabs .bt-pill'); if (!b || !p) return null;
      const br = b.getBoundingClientRect(), pr = p.getBoundingClientRect();
      const ic = b.querySelector('svg'), lb = b.querySelector('.bt-label');
      const ir = ic ? ic.getBoundingClientRect() : br, lr = lb ? lb.getBoundingClientRect() : br;
      const cTop = Math.min(ir.top, lr.top), cBot = Math.max(ir.bottom, lr.bottom);
      const badge = b.querySelector('.tab-dot, .bt-badge, .badge, [class*="count"]');
      return { dx: (pr.left + pr.width / 2) - (br.left + br.width / 2), dy: (pr.top + pr.height / 2) - ((cTop + cBot) / 2), icx: (ir.left + ir.width / 2) - (pr.left + pr.width / 2), lcx: (lr.left + lr.width / 2) - (pr.left + pr.width / 2), pw: pr.width, ph: pr.height, padTop: cTop - pr.top, padBot: pr.bottom - cBot, badge: badge ? (badge.textContent || 'dot').trim() : '' };
    }, t);
    if (m) out.push(`${t}: pill ${r1(m.pw)}x${r1(m.ph)}, off the tab's centre by ${r1(m.dx)} px across; icon ${r1(m.icx)} and label ${r1(m.lcx)} px off the pill's centre; space above the icon ${r1(m.padTop)}, below the label ${r1(m.padBot)}${m.badge ? '; badge "' + m.badge + '"' : ''}`);
  }
  console.log(label + ' tab bar\n   ' + out.join('\n   '));
}

/* ---------- the lifter ---------- */
let s = await boot('athlete.html?demo=1'); let page = s.page;
const cards = await page.evaluate(() => {
  const pane = document.querySelector('#pane-today'); const out = [];
  pane.querySelectorAll('*').forEach((e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if (r.width < 250 || r.height < 60 || r.top > 1500 || cs.display === 'none') return; const rad = parseFloat(cs.borderTopLeftRadius) || 0; const hasSkin = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px' || cs.backgroundImage !== 'none'; if (rad >= 14 && hasSkin && !out.some((o) => o.el.contains(e))) out.push({ el: e, left: r.left, right: innerWidth - r.right, top: r.top, w: r.width, words: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 34), cls: (typeof e.className === 'string' ? e.className : '').slice(0, 40) }); });
  return out.sort((a, b) => a.top - b.top).slice(0, 7).map((o) => ({ left: Math.round(o.left * 10) / 10, right: Math.round(o.right * 10) / 10, top: Math.round(o.top), w: Math.round(o.w), words: o.words, cls: o.cls }));
});
console.log('Train: the cards from the top (left margin / right margin)\n   ' + cards.map((c) => `${c.left} / ${c.right}  w ${c.w}  y ${c.top}  "${c.words}"  .${c.cls}`).join('\n   '));
await page.screenshot({ path: path.join(OUT, 'train-top.png') });
// Tools
const tools = await page.evaluate(() => {
  const h = [...document.querySelectorAll('#pane-today h2, #pane-today h3, #pane-today .ui-label, #pane-today .prog-sec, #pane-today div, #pane-today span')].find((e) => /^Tools$/.test((e.textContent || '').trim()) && e.children.length === 0);
  if (!h) return null;
  let box = h.parentElement; for (let i = 0; i < 4 && box && box.querySelectorAll('button, a').length < 3; i++) box = box.parentElement;
  const items = [...box.querySelectorAll('button, a')].filter((b) => b.getBoundingClientRect().height > 30);
  h.scrollIntoView({ block: 'start' });
  return items.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 22), x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), svg: !!b.querySelector('svg') }; });
});
await page.waitForTimeout(500);
console.log('Tools: ' + (tools ? tools.length + ' tiles; sizes ' + [...new Set(tools.map((t) => t.w + 'x' + t.h))].join(', ') + '; left edges ' + [...new Set(tools.map((t) => t.x))].join(', ') + '; with a symbol ' + tools.filter((t) => t.svg).length + '/' + tools.length + '\n   ' + tools.map((t) => t.t).join(' · ') : 'no "Tools" heading found on Train'));
await page.evaluate(() => { const h = [...document.querySelectorAll('#pane-today *')].find((e) => /^Tools$/.test((e.textContent || '').trim()) && e.children.length === 0); if (h) { const y = h.getBoundingClientRect().top + scrollY - 140; scrollTo(0, y); const m = document.querySelector('.dash-main'); if (m) m.scrollTo(0, y); } });
await page.waitForTimeout(500); await page.screenshot({ path: path.join(OUT, 'tools.png') });
await pills(page, 'Lifter');
// You rows
await page.evaluate(() => document.querySelector('#bottomTabs .bottom-tab[data-src="you"]').click()); await page.waitForTimeout(900);
const you = await page.evaluate(() => [...document.querySelectorAll('#youArea .you-row')].map((r) => { const ic = [...r.children].find((c) => { const b = c.getBoundingClientRect(); return b.width >= 20 && b.width <= 48 && Math.abs(b.width - b.height) < 2 && (c.querySelector('svg') || c.tagName === 'svg'); }); const rr = r.getBoundingClientRect(); const ib = ic ? ic.getBoundingClientRect() : null; const lab = [...r.querySelectorAll('span, div')].find((c) => c.children.length === 0 && (c.textContent || '').trim().length > 1); const lb = lab ? lab.getBoundingClientRect() : null; return { t: r.textContent.replace(/\s+/g, ' ').trim().slice(0, 20), icon: ib ? Math.round(ib.left - rr.left) + ':' + Math.round(ib.width) : 'NONE', labelX: lb ? Math.round(lb.left - rr.left) : -1, mid: ib && lb ? Math.round(((ib.top + ib.height / 2) - (lb.top + lb.height / 2)) * 10) / 10 : null }; }));
console.log('You: ' + you.length + ' rows; with a symbol ' + you.filter((y) => y.icon !== 'NONE').length + '; symbol at x:size ' + [...new Set(you.map((y) => y.icon))].join(', ') + '; label starts at x ' + [...new Set(you.map((y) => y.labelX))].join(', ') + '; symbol vs label centre, px: ' + [...new Set(you.map((y) => y.mid))].join(', '));
await page.screenshot({ path: path.join(OUT, 'you.png') });
await page.evaluate(() => { scrollTo(0, 520); const m = document.querySelector('.dash-main'); if (m) m.scrollTo(0, 520); }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(OUT, 'you-lower.png') });
// Progress scrolled: the top bar
await page.evaluate(() => document.querySelector('#bottomTabs .bottom-tab[data-src="progress"]').click()); await page.waitForTimeout(900);
await page.evaluate(() => { scrollTo(0, 620); const m = document.querySelector('.dash-main'); if (m) m.scrollTo(0, 620); }); await page.waitForTimeout(900);
const bar = await page.evaluate(() => { const cands = [...document.querySelectorAll('body *')].filter((e) => { const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return (cs.position === 'fixed' || cs.position === 'sticky') && r.top <= 2 && r.height >= 40 && r.height <= 140 && r.width >= innerWidth - 2; }); return cands.map((e) => { const cs = getComputedStyle(e); const pb = getComputedStyle(e, '::before'); return { cls: (typeof e.className === 'string' ? e.className : e.id).slice(0, 36), h: Math.round(e.getBoundingClientRect().height), bg: cs.backgroundColor, img: cs.backgroundImage.slice(0, 60), blur: cs.backdropFilter || cs.webkitBackdropFilter, before: pb.backgroundColor + ' ' + (pb.backdropFilter || '') }; }); });
console.log('Progress scrolled, what sits at the top of the screen:\n   ' + bar.map((b) => JSON.stringify(b)).join('\n   '));
await page.screenshot({ path: path.join(OUT, 'progress-scrolled.png') });
console.log('script errors: ' + (s.errors[0] || 'none'));
await s.close();

/* ---------- the coach ---------- */
s = await boot('coach.html?demo=1'); page = s.page;
await page.screenshot({ path: path.join(OUT, 'coach-home.png') });
await pills(page, 'Coach');
await page.evaluate(() => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="messages"]'); if (b) b.click(); }); await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'coach-messages.png') });
await page.evaluate(() => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="athletes"]'); if (b) b.click(); }); await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'coach-lifters.png') });
await page.evaluate(() => { const b = document.querySelector('#bottomTabs .bottom-tab[data-src="you"]'); if (b) b.click(); }); await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'coach-you.png') });
console.log('script errors: ' + (s.errors[0] || 'none'));
await s.close();

/* ---------- the welcome screens (the app's first screen) ---------- */
s = await boot('index.html'); page = s.page;
await page.screenshot({ path: path.join(OUT, 'welcome.png') });
await s.close();
