// The coach's day in a real browser (coach.html?demo=1, the laptop desk at 1440x900 unless a section says otherwise):
//   1. a template applied to a lifter is reviewed before anything is saved: kilos scaled from the maxes it was written
//      for, or cleared/kept as the coach chooses when it has none; loads over the lifter's max flagged; Send, then Undo
//      (WIDE-C01).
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
  await click(p, 'button', 'Start from a template');
  await click(p, '#applyTplModal button', 'Apply template', 900);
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

await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
