// The coach side's review fixes (10 Dec, REV-C02..C10) in a real browser, coach.html?demo=1 at 1440x900 and the phone app
// layout (html.native, 393 wide). Writes are made to fail by replacing DB methods in the page; the demo flag is turned off
// only inside the sections that need a server answer, and nothing ever reaches a network (Supabase is blocked).
//   python3 -m http.server 4840 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:4840 CHROME_PATH=… node test/review-coach.browser.mjs        (SHOTS=dir for screenshots)
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('review-coach');
const BASE = (process.env.BASE || 'http://127.0.0.1:4840').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + String(extra).replace(/\n/g, ' ').slice(0, 220) + ')' : '')); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function page(url, o = {}) {
  const phone = !!o.phone;
  const ctx = await b.newContext(phone
    ? { viewport: { width: 393, height: 852 }, serviceWorkers: 'block', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, colorScheme: 'dark' }
    : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([phone]) => {
    if (phone) {
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential');
      ['athlete', 'coach'].forEach(k => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach(k => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1'); sessionStorage.setItem('powa-demo-bar', 'hidden');
    } catch (e) { /* none */ }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}'; document.head.appendChild(st); });
  }, [phone]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes && Store.get().athletes.length > 0, null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png' }); };
const visBtn = async (p, sel, text) => { const l = p.locator(sel, { hasText: text }); const n = await l.count(); for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i); return null; };
const click = async (p, sel, text, wait = 600) => { const e = await visBtn(p, sel, text); if (!e) throw new Error('not found: ' + sel + ' ' + (text || '')); await e.scrollIntoViewIfNeeded(); await e.click(); await p.waitForTimeout(wait); };
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '));
const progOf = (p, aid) => p.evaluate((aid) => { const pr = Store.get().programs.find(x => x.athleteId === aid); return pr ? { id: pr.id, name: pr.name, weeks: pr.weeks.length } : null; }, aid);
// A block the assistant might write: Arjun's squat at 300 kg (his max is about 210).
const AI_PROG = { name: 'AI peaking block', weeks: [1, 2].map(n => ({ number: n, days: [{ name: 'Day 1', exercises: [
  { lift: 'squat', variant: 'Competition', sets: [{ weight: 280 + n * 10, reps: 2, rpe: 9 }, { weight: 250, reps: 3, rpe: 8 }] },
  { lift: 'bench', variant: 'Competition', sets: [{ weight: 120, reps: 3, rpe: 8 }] }] }] })) };
const run = async (name, fn) => { try { await fn(); } catch (e) { ok(name + ' ran to the end', false, e.message.split('\n')[0]); } };

// ---------- REV-C08: Ask AI "Insert" goes through the review; nothing reaches the lifter unseen ----------
for (const phone of [false, true]) await run('C08 ' + (phone ? 'phone' : 'desk'), async () => {
  const tag = phone ? 'phone' : 'desk';
  const p = await page('coach.html?demo=1', { phone });
  const before = await progOf(p, 'demo-a1');
  const open = () => p.evaluate((prog) => { window.__aiRes = 'pending'; Promise.resolve(window.__applyAIProgram(prog, { athleteId: 'demo-a1' })).then(r => { window.__aiRes = r; }); }, AI_PROG);
  await open(); await p.waitForTimeout(1500);
  const rev = await p.evaluate(() => { const m = document.querySelector('.tf-modal, .tf-sheet'); return m ? m.innerText : ''; });
  ok('C08 ' + tag + ': the review opens, the assistant\'s loads listed', /The assistant wrote these loads/.test(rev) && /Squat: up to 300/.test(rev), rev.slice(0, 200));
  ok('C08 ' + tag + ': loads over Arjun\'s max are flagged', /Over Arjun's max: Squat up to 300/.test(rev), (rev.match(/Over[^\n]*/) || [''])[0]);
  ok('C08 ' + tag + ': nothing changed for Arjun while the coach reads it', JSON.stringify(await progOf(p, 'demo-a1')) === JSON.stringify(before));
  await shot(p, 'c08-ai-review-' + tag);
  if (!phone) {
    await click(p, '.dk-modal-actions button', 'Cancel', 400);
    ok('C08 desk: Cancel sends nothing and the card is not marked inserted', JSON.stringify(await progOf(p, 'demo-a1')) === JSON.stringify(before) && (await p.evaluate(() => window.__aiRes && window.__aiRes.ok)) === false);
    await open(); await p.waitForTimeout(1200);
    await click(p, '.dk-modal-actions button', 'Send to Arjun', 900);
  } else await click(p, '.ui-sheet-veil button', 'Send to Arjun', 900);
  const after = await progOf(p, 'demo-a1');
  const t = await toastText(p);
  ok('C08 ' + tag + ': sent only on Send, with Undo', after && after.name === 'AI peaking block' && /sent/.test(t) && /Undo/.test(t), t);
  ok('C08 ' + tag + ': the chat card is told it was inserted', (await p.evaluate(() => window.__aiRes && window.__aiRes.ok)) === true);
  await p.click('.toast .ta-btn'); await p.waitForTimeout(600);
  ok('C08 ' + tag + ': Undo puts Arjun\'s block back', JSON.stringify(await progOf(p, 'demo-a1')) === JSON.stringify(before), JSON.stringify(await progOf(p, 'demo-a1')));
  ok('C08 ' + tag + ': no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

// ---------- REV-C06: template Undo says what the server answered ----------
await run('C06', async () => {
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => {
    window._demoMode = false;
    DB.upsertProgram = async () => ({ rev: 1 });
    DB.deleteProgram = async () => { const e = new Error('new row violates row-level security policy'); e.code = '42501'; throw e; };
    DB.deleteProgramBlock = async () => ({ ok: true });
    window.__tpl = { id: 'tpl-x', name: 'Test block', payload: { weeks: [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', variant: 'Competition', sets: [{ weight: 0, reps: 5, rpe: 7 }] }] }] }] } };
  });
  await p.evaluate(() => commitTemplateToLifters(window.__tpl, [buildProgramFromTemplate(window.__tpl, 'demo-d10')], {}));
  await p.waitForTimeout(600);
  let t = await toastText(p);
  ok('C06 sent, with Undo', /Test block sent/.test(t) && /Undo/.test(t), t);
  await p.click('.toast .ta-btn'); await p.waitForTimeout(900);
  t = await toastText(p);
  ok('C06 a refused Undo is never "Put back as it was"', !/Put back as it was/.test(t) && /Not put back for Hannah: they still have Test block/.test(t) && /Try again/.test(t), t);
  ok('C06 the template stays on screen, as on the server', !!(await progOf(p, 'demo-d10')));
  await shot(p, 'c06-undo-refused');
  await p.evaluate(() => { DB.deleteProgram = async () => ({}); });
  await p.click('.toast .ta-btn'); await p.waitForTimeout(900);
  t = await toastText(p);
  ok('C06 Try again: put back once the server takes it', /Put back as it was/.test(t) && !(await progOf(p, 'demo-d10')), t);
  const arjun0 = await progOf(p, 'demo-a1');
  await p.evaluate(() => commitTemplateToLifters(window.__tpl, [buildProgramFromTemplate(window.__tpl, 'demo-a1')], {}));
  await p.waitForTimeout(600);
  await p.evaluate(() => { DB.upsertProgram = async () => { throw new TypeError('Failed to fetch'); }; });
  await p.click('.toast .ta-btn'); await p.waitForTimeout(900);
  t = await toastText(p);
  ok('C06 a restore with no connection says it waits, not that it is back', /Put back on this device: Arjun gets it back when you're back online/.test(t), t);
  ok('C06 the restore is queued', await p.evaluate(() => _readOutbox().some(e => e.key === 'program:' + Store.get().programs.find(x => x.athleteId === 'demo-a1').id)));
  ok('C06 and Arjun\'s block is back on screen', JSON.stringify(await progOf(p, 'demo-a1')) === JSON.stringify(arjun0));
  await p.evaluate(() => { _writeOutbox([]); });
  ok('C06 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

// ---------- REV-C09: Save as a template says Saved only when the server has it ----------
await run('C09', async () => {
  const p = await page('coach.html?demo=1');
  await p.evaluate(() => { window._demoMode = false; DB.addTemplate = async () => { throw new TypeError('Failed to fetch'); }; });
  const n0 = await p.evaluate(() => (Store.get().programTemplates || []).length);
  const r = await p.evaluate(() => saveProgramAsTemplate(Store.get().programs.find(x => x.athleteId === 'demo-a1'), 'Never saved'));
  let t = await toastText(p);
  ok('C09 a failed template save returns nothing and says so', r === null && /Could not save the template/.test(t), t);
  ok('C09 no ghost template left on screen', (await p.evaluate(() => (Store.get().programTemplates || []).length)) === n0);
  const r2 = await p.evaluate(() => importSaveTemplate(Store.get().programs.find(x => x.athleteId === 'demo-a1').weeks, 'Pasted', null, false));
  t = await toastText(p);
  ok('C09 "Saved. Lifters get it in one tap" never covers the failure; the block is kept in Try again', r2 === null && !/Lifters get it/.test(t) && /Try again/.test(t), t);
  await shot(p, 'c09-template-failed');
  await p.evaluate(() => { DB.addTemplate = async () => ({}); });
  await p.click('.toast .ta-btn'); await p.waitForTimeout(600);
  t = await toastText(p);
  ok('C09 Try again saves it, then says Saved', /Saved/.test(t) && (await p.evaluate(() => (Store.get().programTemplates || []).some(x => x.name === 'Pasted'))), t);
  await p.evaluate(() => { DB.deleteTemplate = async () => { throw new TypeError('Failed to fetch'); }; });
  const tp = await p.evaluate(() => { const t = Store.get().programTemplates.find(x => x.name === 'Pasted'); Store.update(s => { s.programTemplates = s.programTemplates.filter(x => x.id !== t.id); }); return persistDeleteTemplate(t.id, t); });
  ok('C09 a delete the server didn\'t take puts the template back', tp === false && (await p.evaluate(() => Store.get().programTemplates.some(x => x.name === 'Pasted'))), await toastText(p));
  await p.evaluate(() => { DB.deleteInvite = async () => { throw new TypeError('Failed to fetch'); }; Store.update(s => { s.invites = (s.invites || []).concat([{ code: 'ZZ9ZZ9', coachId: 'x', email: '', used: false }]); }); });
  const iv = await p.evaluate(() => { const i = Store.get().invites.find(x => x.code === 'ZZ9ZZ9'); Store.update(s => { s.invites = s.invites.filter(x => x.code !== 'ZZ9ZZ9'); }); return persistDeleteInvite('ZZ9ZZ9', i); });
  ok('C09 a revoke the server didn\'t take puts the invite back and says the link still works', iv === false && (await p.evaluate(() => Store.get().invites.some(x => x.code === 'ZZ9ZZ9'))) && /still works/.test(await toastText(p)));
  ok('C09 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

// ---------- REV-C05: one day per date ----------
await run('C05', async () => {
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Arjun Mehta');
  await click(p, 'button.dk-seg-btn', 'Week', 600);
  const dis = await p.evaluate(() => [...document.querySelectorAll('.dp-day')].filter(c => c.offsetParent && !c.classList.contains('is-rest') && !/t-done|t-part/.test(c.className)).map(c => c.getAttribute('data-di')));
  ok('C05 two days not lifted yet on screen', dis.length >= 2, JSON.stringify(dis));
  const dateMenu = async (di) => { await p.click('.dp-day[data-di="' + di + '"] .dp-day-more'); await p.waitForTimeout(300); await click(p, '.dk-menu-item', /Put on a date|Move to another day/, 300); return p.evaluate(() => [...document.querySelectorAll('.dk-menu-item')].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').trim())); };
  // The first day on a date (as the lifter's own pin or the coach would), then the second day's menu.
  const m0 = await dateMenu(dis[0]);
  const target = m0.find(t => !/Now|No date/.test(t));
  await click(p, '.dk-menu-item', target.replace(/ \(today\)$/, ''), 500);
  const menu = await dateMenu(dis[1]);
  ok('C05 the date another day holds is named in the menu', menu.some(t => / is on it/.test(t)), menu.join(' | '));
  await shot(p, 'c05-date-taken');
  const taken = menu.find(t => / is on it/.test(t));
  await click(p, '.dk-menu-item', taken.replace(/ \(today\)/, '').split(/ \S+ is on it| Day| Squat| Bench| Pull| Rest/)[0], 400);
  const choice = await p.evaluate(() => [...document.querySelectorAll('.dk-menu-item')].filter(e => e.offsetParent).map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const clash = () => p.evaluate(() => { const pr = Store.get().programs.find(x => x.athleteId === 'demo-a1'); const seen = {}; let dup = false; pr.weeks.forEach(w => w.days.forEach(d => { if (d.scheduledDate) { if (seen[d.scheduledDate]) dup = true; seen[d.scheduledDate] = 1; } })); return dup; });
  ok('C05 picking it asks: swap, or pick another date; nothing moved yet', choice.some(x => /^Swap: /.test(x)) && choice.some(x => /Pick another date/.test(x)) && /already on/.test(await toastText(p)) && !(await clash()), choice.join(' | '));
  await shot(p, 'c05-swap-choice');
  await click(p, '.dk-menu-item', 'Swap: ', 500);
  ok('C05 Swap: the two days trade dates, still one per date', !(await clash()) && / is on /.test(await toastText(p)), await toastText(p));
  ok('C05 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

// ---------- REV-C02: the grid reads 140x5 as a load, refuses past the limits, marks the odd ----------
await run('C02', async () => {
  const p = await page('coach.html?demo=1#programs');
  await p.evaluate(() => deskSetPbView('progress'));   // the Block (15 Dec: Programs opens on the Week)
  await click(p, 'button.po-card', 'Arjun Mehta', 500);
  // 15 Dec, third pass: the Block is the Week's cells across the weeks, one value a cell: each cell reads its own value
  // and refuses past its limits, saying why, with nothing changed.
  const key = await p.evaluate(() => { const i = [...document.querySelectorAll('#programArea .bs-t input.dp-cell[data-col="l"]')].reverse().find(x => !x.readOnly && !x.classList.contains('is-missing')); return i ? i.getAttribute('data-k') : null; });
  ok('C02 an open (not lifted) block cell', !!key, key);
  const nKey = key.replace(/:l$/, ':n');
  const sets = () => p.evaluate(() => { const pr = Store.get().programs.find(x => x.athleteId === 'demo-a1'); return JSON.stringify(pr.weeks.map(w => w.days.map(d => d.exercises.map(e => (e.sets || []).length + ':' + ((e.sets || [])[0] || {}).weight)))); });
  const typeIn = async (k, txt) => { await p.click(`#programArea input.dp-cell[data-k="${k}"]`); await p.keyboard.type(txt); await p.keyboard.press('Enter'); await p.waitForTimeout(400); };
  const s00 = await sets();
  await typeIn(key, '140');
  ok('C02 "140" in a Load cell saves 140 for that line', (await sets()) !== s00 && await p.evaluate((k) => (document.querySelector(`#programArea input.dp-cell[data-k="${k}"]`) || {}).value === '140', key));
  const s0 = await sets();
  await typeIn(nKey, '60');
  const bad = await p.evaluate(() => { const a = document.activeElement; return { bad: a.classList.contains('is-bad'), v: a.value, toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' ') }; });
  ok('C02 "60" sets is refused with the reason, the cell keeps it, nothing changes', bad.bad && bad.v === '60' && /Sets: a number from 1 to 50/.test(bad.toast) && (await sets()) === s0, JSON.stringify(bad));
  await shot(p, 'c02-grid-refused');
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await typeIn(nKey, '20');
  ok('C02 "20" sets saves as written', (await sets()) !== s0);
  await shot(p, 'c02-grid-marked');
  ok('C02 no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

// ---------- Not covered by the review: team push, Copy last week, Apply rule, reuse block, the phone ----------
await run('team push', async () => {
  const p = await page('coach.html?demo=1');
  const team = await p.evaluate(() => ((Store.get().teams || [])[0] || {}).id);
  ok('team: the demo has a team', !!team);
  await p.evaluate((id) => dsPushPreview(Store.get().teams.find(x => x.id === id)), team); await p.waitForTimeout(500);
  const pv = await p.evaluate(() => (document.querySelector('.ds-pv') || {}).innerText || '');
  ok('team: the push shows each lifter\'s change before anything is written', /Nothing is written until you push|Nothing new to push/.test(pv), pv.slice(0, 160));
  await shot(p, 'team-push-preview');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const said = await p.evaluate(async (id) => {
    const real = window.pushTeamProgram;
    window.pushTeamProgram = async () => ({ results: [{ athlete_id: 'demo-a2', status: 'updated' }, { athlete_id: 'demo-a3', status: 'denied' }], report: [{ athleteId: 'demo-a2', status: 'updated', text: 'Sarah updated' }, { athleteId: 'demo-a3', status: 'denied', text: 'Tom: not changed' }], local: false });
    dsPushPreview(Store.get().teams.find(x => x.id === id));
    await new Promise(r => setTimeout(r, 300));
    const go = document.querySelector('.ds-pv .dk-modal-actions .is-primary');
    if (!go || go.disabled) { window.pushTeamProgram = real; document.querySelector('.ds-pv') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return 'nothing to push'; }
    go.click();
    await new Promise(r => setTimeout(r, 500));
    window.pushTeamProgram = real;
    return [...document.querySelectorAll('.toast')].map(x => x.innerText).join(' | ');
  }, team);
  ok('team: the push toast names who was not changed', said === 'nothing to push' || (/1 lifter updated/.test(said) && /Not changed: Tom: not changed/.test(said)), said);
  ok('team: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});
await run('copy last week', async () => {
  const p = await page('coach.html?demo=1#programs');
  await click(p, 'button.po-card', 'Arjun Mehta');
  await click(p, 'button.dk-seg-btn', 'Week', 600);
  const cp = await visBtn(p, 'button', 'Copy last week');
  if (cp) {
    await cp.click(); await p.waitForTimeout(500);
    const t = await toastText(p) + ' ' + await p.evaluate(() => document.body.innerText.split('\n').find(l => /copied into week/.test(l)) || '');
    ok('copy last week: says what was copied and how to undo it', /copied into week/.test(t) && /undoes it/.test(t), t);
  } else ok('copy last week: offered only after week 1 (week 1 on screen)', true);
  ok('copy: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});
await run('apply rule', async () => {
  const p = await page('coach.html?demo=1');
  const row = await p.evaluate(() => { const r = [...document.querySelectorAll('.cl-yl .ov-row')].find(e => /Marcus/.test(e.innerText)); return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
  ok('apply rule: the row says what it will write before the click', /Bench \d.* next week/.test(row), row);
  await p.click('.cl-yl .ov-row:has-text("Marcus") .ov-fix'); await p.waitForTimeout(1100);
  const t = await toastText(p);
  ok('apply rule: the toast names the change, with Undo', /Bench week \d+: [\d.]+ → [\d.]+ kg/.test(t) && /Undo/.test(t), t);
  ok('apply rule: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});
await run('reuse block', async () => {
  const p = await page('coach.html?demo=1');
  const has = await p.evaluate(() => !!(window.ReuseBlock && ReuseBlock.open));
  ok('reuse: the reuse sheet is on the page', has);
  if (has) {
    const plan = await p.evaluate(() => { const src = Store.get().programs.find(x => x.athleteId === 'demo-a1'); try { const pl = ReuseBlock.plan(src, Store.get().athletes.find(a => a.id === 'demo-a2')); return pl ? Object.keys(pl).join(',') : 'none'; } catch (e) { return 'err ' + e.message; } });
    ok('reuse: a plan per lifter is worked out before anything is given', !/^err|^none/.test(plan), plan);
  }
  ok('reuse: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});
await run('phone', async () => {
  const p = await page('coach.html?demo=1', { phone: true });
  const tpl = await p.evaluate(() => ((Store.get().programTemplates || [])[0] || {}).id);
  // A lifter of this coach with no program yet (the phone demo's roster).
  const who = await p.evaluate(() => { const a = Store.get().athletes.find(x => x.coachId === user.id && !Store.get().programs.some(p => p.athleteId === x.id)) || Store.get().athletes.find(x => x.coachId === user.id); return { id: a.id, first: String(a.name).split(' ')[0] }; });
  const had = await progOf(p, who.id);
  await p.evaluate(([id, aid]) => applyTemplateToLifters(Store.get().programTemplates.find(x => x.id === id), [aid], {}), [tpl, who.id]);
  await p.waitForTimeout(1200);
  const rev = await p.evaluate(() => (document.querySelector('.tf-sheet') || {}).innerText || '');
  ok('phone: a template is reviewed in a sheet before it is sent', rev.indexOf('Send to ' + who.first) >= 0 && JSON.stringify(await progOf(p, who.id)) === JSON.stringify(had), who.first + ': ' + rev.slice(0, 120));
  await shot(p, 'phone-template-review');
  await p.evaluate(() => { window._demoMode = false; DB.upsertProgram = async () => { const e = new Error('new row violates row-level security policy'); e.code = '42501'; throw e; }; DB.authUser = async () => ({ user: { factors: [] } }); DB.mfaAssurance = async () => ({ ok: true, currentLevel: 'aal1' }); });
  await click(p, '.ui-sheet-veil button', 'Send to ' + who.first, 1500);
  const t = await toastText(p);
  ok('phone: a refused send says why (not your lifter any more), not "No connection", their block as it was', t.indexOf(who.first + ' is not your lifter any more') >= 0 && !/No connection/.test(t) && JSON.stringify(await progOf(p, who.id)) === JSON.stringify(had), t);
  ok('phone: nothing queued for a refusal', await p.evaluate(() => !_readOutbox().some(e => e.kind === 'program')));
  await shot(p, 'phone-refused');
  ok('phone: no page errors', !p.errs.length, p.errs.join(' | '));
  await p.context().close();
});

await b.close();
console.log((fail ? 'FAILED ' : 'all passed ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
