// Walk 4 (13-14 Dec) faults, each in a real browser on the demos (no network):
//   F1 the coach lifter page's "Set by set" column: a set lifted over a written load range says "+N" from the range's TOP
//      (and nothing for a set inside it), the same number as the session review's words (loadOffPlan, app.js).
//   S2 a swapped accessory with no load history: the first Log asks for the weight (nothing written); a second tap logs;
//      an accessory that was bodyweight to begin with logs at once.
// Needs a static server on the repo root and playwright-core with a Chromium (test/README.md):
//   python3 -m http.server 5041 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5041 CHROME_PATH=… node test/walk4-fixes.browser.mjs
import { needChromium } from './need.mjs';
const chromium = await needChromium('walk4-fixes');
const BASE = (process.env.BASE || 'http://127.0.0.1:5041').replace(/\/$/, '');
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: 'dark' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|fonts\.g(oogleapis|static)\.com|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([phone]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', 'dark'); localStorage.setItem('powa-desk-theme', 'dark'); localStorage.setItem('powa-unit', 'kg');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
  }, [phone]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length >= 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText.trim()).join(' | '));

// ---------- F1: one number for an over-range set ----------
{
  const p = await page('coach.html?demo=1');
  // The page's own helper and the review's words, on the stored shape the walk saw (written 80-90, lifted 95).
  const r = await p.evaluate(() => ({
    top: loadOffPlan(95, 80, 90), inside: loadOffPlan(85, 80, 90), under: loadOffPlan(75, 80, 90),
    words: sessionSetDiffs({ completed: true, plannedWeight: 80, weight: 95, weightHi: 90, reps: 5, plannedReps: 5, rpe: 8, actualRpe: 8 }).map(d => d.text).join('|')
  }));
  ok('F1 above the range counts from its top', r.top === 5, JSON.stringify(r));
  ok('F1 inside the range is as written, under it counts from the bottom', r.inside === 0 && r.under === -5, JSON.stringify(r));
  ok('F1 the review says the same +5', r.words === '+5 kg heavier', r.words);
  // The laptop's Set by set column on a real lifter page: write the set range, log 95 on it, read the row.
  const row = await p.evaluate(async () => {
    const a = Store.get().athletes.find(x => x.id === 'demo-a1') || Store.get().athletes[0];
    const prog = Store.get().programs.find(x => x.athleteId === a.id);
    Store.update(s => {
      const pr = s.programs.find(x => x.athleteId === a.id);
      // the last week with a logged set: its first main exercise gets a 80-90 range and one set lifted at 95 (stored as the app stores it)
      let target = null;
      pr.weeks.forEach(w => w.days.forEach(d => d.exercises.forEach(e => { if (!target && e.lift === 'bench' && e.sets.some(x => x.completed)) target = e; })));
      if (!target) return;
      target.sets.forEach(st => { st.plannedWeight = 80; st.weight = 80; st.weightHi = 90; st.reps = 5; });
      target.sets.forEach(st => { if (st.completed) { st.weight = 95; st.weightHi = 90; st.plannedWeight = 80; st.reps = 5; } });
    });
    return !!prog;
  });
  ok('F1 demo has a program to measure on', row);
  await p.goto(BASE + '/coach.html?demo=1#athlete=demo-a1', { waitUntil: 'load' });
  await p.waitForTimeout(1500);
  const lds = await p.evaluate(() => [...document.querySelectorAll('.dk-sx-ld')].map(x => x.textContent.trim()));
  ok('F1 the laptop row says +5 (from the top), never +15', lds.length > 0 && lds.every(x => x === '+5'), JSON.stringify(lds));
  ok('F1 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- S2: a swapped accessory with no history asks for the load once ----------
{
  const p = await page('athlete.html?demo=1', { phone: true });
  await p.waitForSelector('#tab-today', { state: 'attached' });
  await p.waitForTimeout(1500);
  for (let i = 0; i < 3; i++) {
    const nn = p.locator('.ui-sheet-veil button', { hasText: 'Not now' });
    if (await nn.count()) { await nn.first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(500); } else break;
  }
  const info = await p.evaluate(() => {
    const cur = getCurrentDay();
    const acc = cur.day.exercises.find(e => canAccSwap(e) && e.sets.some(s => Number(s.weight) > 0));
    return acc ? { id: acc.id, name: acc.exerciseName, n: acc.sets.length } : null;
  });
  ok('S2 the demo day has a loaded accessory', !!info, JSON.stringify(info));
  if (info) {
    await p.evaluate((id) => { _swapNames = null; doAccSwap(id, { lift: 'other', name: 'Zzz Never Logged Press' }); }, info.id).catch(() => {});
    await p.waitForTimeout(600);
    const setOf = () => p.evaluate((id) => { const e = getCurrentDay().day.exercises.find(x => x.id === id); const s = e.sets[0]; return { w: Number(s.weight) || 0, done: !!s.completed, swap: !!(e.swap && e.swap.kind === 'acc') }; }, info.id);
    const s0 = await setOf();
    ok('S2 after the swap the set has no load', s0.swap && s0.w === 0 && !s0.done, JSON.stringify(s0));
    await p.evaluate((id) => toggleSet(id, 0, true, {}), info.id);
    await p.waitForTimeout(500);
    const s1 = await setOf(), t1 = await toastText(p);
    ok('S2 tap 1 writes nothing and asks for the weight', !s1.done && s1.w === 0 && /Enter the weight for this set first/.test(t1), JSON.stringify({ s1, t1 }));
    await p.evaluate((id) => toggleSet(id, 0, true, {}), info.id);
    await p.waitForTimeout(500);
    const s2 = await setOf();
    ok('S2 tap 2 logs it (a swap to something bodyweight)', s2.done, JSON.stringify(s2));
    // A typed weight logs on the first tap.
    await p.evaluate((id) => { const e = getCurrentDay().day.exercises.find(x => x.id === id); return e && e.sets.length; }, info.id);
    const kg = await p.evaluate((id) => {
      const box = document.getElementById('wt_' + id + '_1');
      if (!box) return null;
      box.value = '40'; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true }));
      toggleSet(id, 1, true, {});
      const e = getCurrentDay().day.exercises.find(x => x.id === id);
      return { done: !!e.sets[1].completed, w: Number(e.sets[1].weight) };
    }, info.id);
    ok('S2 a typed weight logs at once', kg === null || (kg.done && kg.w === 40), JSON.stringify(kg));
  }
  ok('S2 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

// ---------- R3: a logged set never reads high-low, and a lifted load is not folded into the written range ----------
{
  const p = await page('athlete.html?demo=1&solo=1', { phone: true });
  const t = await p.evaluate(() => {
    const L = (w, wi) => ({ completed: true, plannedWeight: 80, weight: w, weightHi: wi, reps: 5, rpe: 8 });
    return { over: formatSetsSummary([L(95, 90), L(95, 90)]), inside: formatSetsSummary([L(85, 90), L(85, 90)]), open: formatSetsSummary([{ weight: 80, weightHi: 90, reps: 5, rpe: 8 }, { weight: 80, weightHi: 90, reps: 5, rpe: 8 }]) };
  });
  ok('R3 over the range: lifted load, then the range as written', t.over === '2 × 95 kg (written 80–90 kg) × 5 @ RPE 8', JSON.stringify(t));
  ok('R3 inside the range: not folded into "85–90"', /^2 × 85 kg \(written 80–90 kg\)/.test(t.inside), JSON.stringify(t));
  ok('R3 a set not logged still reads as its range', t.open === '2 × 80–90 kg × 5 @ RPE 8', JSON.stringify(t));
  ok('R3 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
}

await b.close();
console.log('\nwalk4-fixes: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
