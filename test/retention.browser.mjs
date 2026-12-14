// Retention (14 Dec 2026, sql/migration-retention-2026-12-14.sql row 113) in a real browser:
//   - laptop coach.html?demo=1: Archive in the lifter's ⋯ menu, its sheet (honest words, one crimson, demo writes
//     nothing), Archived at the end of Lifters, the list, a read-only record, Invite back (demo: nothing sent)
//   - truthful saves against a fake server: a refused archive leaves the roster alone and says why; a confirmed one
//     takes the lifter off; Invite back shows the link only once the server made it
//   - &over=1: the grace sheet opens once with the three ways out; Pick who stays refuses more than the plan holds
//   - the phone (the iPhone app's layout): Archived on Lifters, Archive in a lifter's Client sheet
//   - athlete.html?demo=1&ended=1 (and &invited=1): the lifter's kind line, never "removed", never money
//   - admin.html → Referrals, stubbed: the cash value with its working, who bills them, Mark refunded (amount, date,
//     reference), the email hook 'refunded', Undo, Revoke hidden while refunded, the App Store payer's note
//   BASE=http://127.0.0.1:<port> CHROME_PATH=… node test/retention.browser.mjs        (SHOTS=dir for screenshots)
import fs from 'node:fs';
import { needChromium } from './need.mjs';
const chromium = await needChromium('retention.browser');
const BASE = (process.env.BASE || 'http://127.0.0.1:5062').replace(/\/$/, '');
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
  await ctx.route(/supabase\.co|plausible\.io|127\.0\.0\.1:54321|localhost:54321/, (r) => r.abort('blockedbyclient'));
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
  p.setDefaultTimeout(8000);
  p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message.slice(0, 300)));
  await p.goto(BASE + '/' + url, { waitUntil: 'load', timeout: 45000 });
  await p.waitForFunction(() => typeof Store !== 'undefined' && Store.get().athletes, null, { timeout: 30000 });
  await p.waitForTimeout(o.wait || 2200);
  return p;
}
const shot = async (p, name, full) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: !!full }); };
const toasts = (p) => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' || '));
const sheetText = (p) => p.evaluate(() => { const s = [...document.querySelectorAll('.ui-sheet-veil:not(.leaving) .ui-sheet')].pop(); return s ? s.innerText : ''; });
const closeSheets = (p) => p.evaluate(() => document.querySelectorAll('.ui-sheet-veil').forEach(v => v.remove()));
const crimsonInSheet = (p) => p.evaluate(() => { const s = [...document.querySelectorAll('.ui-sheet-veil:not(.leaving) .ui-sheet')].pop(); return s ? s.querySelectorAll('.btn-primary').length : -1; });

// ------------------------------------------------------------------ laptop, demo
{
  const p = await page('coach.html?demo=1#roster');
  ok('laptop: the Archived row sits at the end of Lifters', await p.locator('.cl-scroll .rt-slot .rt-arch').count() === 1, await p.locator('.rt-slot').count());
  ok('laptop: it counts one archived lifter (demo)', /Archived\s*1/.test(await p.locator('.cl-scroll .rt-arch').innerText()));
  const n0 = await p.evaluate(() => Store.get().athletes.length);
  await p.locator('.lf-more:visible').first().click();
  await p.waitForSelector('.dk-menu');
  const menu = await p.locator('.dk-menu').innerText();
  ok('laptop ⋯: Archive sits above Remove from roster', /Archive \(keep their record\)[\s\S]*Remove from roster/.test(menu), menu.replace(/\n/g, ' | '));
  await p.locator('.dk-menu').getByText('Archive (keep their record)').click();
  await p.waitForSelector('.rt-sheet');
  let t = await sheetText(p);
  ok('archive sheet: seat freed, record kept, coaching ends, the standing choice, invite back', /seat is free at once/.test(t) && /read-only record/.test(t) && /won’t see anything they log from now on/.test(t) && /When a lifter leaves/.test(t) && /invite them back/.test(t), t.slice(0, 300));
  ok('archive sheet: one crimson action', await crimsonInSheet(p) === 1);
  await shot(p, 'laptop-archive-sheet-1440');
  await p.click('[data-rt="archive-go"]');
  await p.waitForTimeout(400);
  ok('demo: nothing archived, and it says so', /Preview only in demo mode/.test(await toasts(p)) && await p.evaluate(() => Store.get().athletes.length) === n0);
  await closeSheets(p);
  await p.locator('.cl-scroll .rt-arch:visible').first().click();
  await p.waitForSelector('.rt-row');
  t = await sheetText(p);
  ok('the list: name, why, when', /Jordan Reyes/.test(t) && /Archived by you/.test(t) && /don’t use a seat/.test(t), t.slice(0, 200));
  await p.click('.rt-row');
  await p.waitForSelector('.rt-record');
  t = await sheetText(p);
  ok('the record: read-only as of a day, programs, sessions, meets, notes, Clients', /Read-only, as it stood on/.test(t) && /Programs you wrote/.test(t) && /Peaking block/.test(t) && /Sessions/.test(t) && /Autumn Open/.test(t) && /Hips shoot up/.test(t) && /\$300\.00 in all/.test(t), t.slice(0, 500));
  ok('the record: one crimson (Invite back)', await crimsonInSheet(p) === 1 && /Invite Jordan back/.test(t));
  await shot(p, 'laptop-archived-record-1440');
  await p.click('[data-rt="invite-back"]');
  await p.waitForTimeout(300);
  ok('demo: Invite back sends nothing', /Preview only in demo mode/.test(await toasts(p)) && await p.locator('.rt-code').count() === 0);
  await closeSheets(p);

  // Truthful saves against a fake server.
  await p.evaluate(() => {
    window._demoMode = false;
    const R = PowaRetention;
    window.RT = { calls: [] };
    R.api.state = async () => ({ plan: 'premium', roster_limit: null, active: Store.get().athletes.length, over: false, archived: 0 });
    R.api.list = async () => [];
    R.api.archive = async (aid) => { RT.calls.push(['archive', aid]); if (RT.refuse) { const e = new Error('Only this lifter\'s coach can archive them'); e.code = '42501'; throw e; } return { archive_id: 'a-new', program_kept: true }; };
    R.api.invite = async (id) => { RT.calls.push(['invite', id]); if (RT.full) throw new Error('INVITE_LIMIT_REACHED: this coach is at their plan limit (3 athletes, counting unused invites).'); return 'K7M2QX'; };
    R.api.read = async (id) => ({ id, athlete_id: 'x1', athlete_name: 'Jordan Reyes', reason: 'coach', archived_at: new Date().toISOString(), cutoff_date: '2026-12-02', snapshot: { sessions: [] } });
    R.state.loading = null;
  });
  const victim = await p.evaluate(() => Store.get().athletes[0]);
  await p.evaluate(() => { RT.refuse = true; });
  await p.evaluate((a) => PowaRetention.archive(a.id, a.name), victim);
  await p.waitForSelector('[data-rt="archive-go"]');
  await p.click('[data-rt="archive-go"]');
  await p.waitForTimeout(400);
  ok('refused by the server: still on the roster, the sheet stays, the reason said', await p.evaluate((id) => Store.get().athletes.some(a => a.id === id), victim.id) && /Not archived: Only this lifter/.test(await toasts(p)) && await p.locator('[data-rt="archive-go"]').count() === 1);
  await p.evaluate(() => { RT.refuse = false; });
  await p.click('[data-rt="archive-go"]');
  await p.waitForTimeout(600);
  ok('confirmed by the server: off the roster, told where the record is', !(await p.evaluate((id) => Store.get().athletes.some(a => a.id === id), victim.id)) && /is archived\. Their record is under Archived on Lifters/.test(await toasts(p)));
  await closeSheets(p);
  await p.evaluate(() => { RT.full = true; PowaRetention.openRecord('a-new'); });
  await p.waitForSelector('[data-rt="invite-back"]');
  await p.click('[data-rt="invite-back"]');
  await p.waitForTimeout(300);
  ok('Invite back refused (plan full): no link shown, the true reason', await p.locator('.rt-code').count() === 0 && /Not invited: Your plan is full/.test(await toasts(p)));
  await p.evaluate(() => { RT.full = false; });
  await p.click('[data-rt="invite-back"]');
  await p.waitForTimeout(300);
  ok('Invite back made by the server: the link, and the lifter sees it in their app', /powalifta\.com\/j\/K7M2QX/.test(await sheetText(p)) && /will see your invite in their app/.test(await sheetText(p)));
  ok('laptop: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.context().close();
}

// ------------------------------------------------------------------ before the migration: nothing offered
{
  const p = await page('coach.html?demo=1#roster');
  await p.evaluate(() => { window._demoMode = false; PowaRetention.state.notReady = true; PowaRetention.state.roster = null; PowaRetention.state.archives = []; PowaRetention.repaint(); });
  await p.locator('.lf-more:visible').first().click();
  await p.waitForSelector('.dk-menu');
  ok('not migrated: no Archive in the menu, no Archived row', !/Archive/.test(await p.locator('.dk-menu').innerText()) && await p.locator('.rt-slot .rt-arch').count() === 0);
  await p.context().close();
}

// ------------------------------------------------------------------ over the plan (demo &over=1), laptop
{
  const p = await page('coach.html?demo=1&over=1#roster', { wait: 3200 });
  let t = await sheetText(p);
  ok('over: the grace sheet opens by itself', /Your roster is bigger than your plan/.test(t), t.slice(0, 80));
  ok('over: what happened, days left, nobody loses training, no new lifters', /lifters and the Free plan has room for 3/.test(t) && /Everything keeps working for 9 more days/.test(t) && /Nobody loses their training/.test(t) && /can’t add new lifters/.test(t), t.slice(0, 400));
  ok('over: the three ways out and what happens if nobody chooses', /Upgrade your plan/.test(t) && /Pick who stays/.test(t) && /Archive lifters one by one/.test(t) && /joined you first stay/.test(t) && /Nothing is deleted/.test(t));
  ok('over: one crimson (Upgrade)', await crimsonInSheet(p) === 1);
  await shot(p, 'laptop-grace-sheet-1440');
  await p.click('[data-rt="pick"]');
  await p.waitForSelector('.rt-pick');
  const boxes = p.locator('.rt-pick input');
  for (let i = 0; i < 4; i++) await boxes.nth(i).check();
  const btn = p.locator('[data-rt="keep-go"]');
  ok('pick: 4 of 3 refused before the server', await btn.isDisabled() && /Pick 1 fewer/.test(await btn.innerText()) && /4 of 3 picked/.test(await sheetText(p)));
  await boxes.nth(3).uncheck();
  const total = await p.evaluate(() => Store.get().athletes.length);
  ok('pick: 3 kept, the rest archived, said on the button', new RegExp('Keep 3, archive ' + (total - 3)).test(await btn.innerText()), await btn.innerText());
  await shot(p, 'laptop-pick-who-stays-1440');
  await btn.click();
  await p.waitForTimeout(300);
  ok('pick (demo): nothing sent', /Preview only in demo mode/.test(await toasts(p)) && await p.evaluate(() => Store.get().athletes.length) === total);
  await closeSheets(p);
  ok('over: the line on Lifters says it plainly', /lifters on a plan for 3/.test(await p.locator('.cl-scroll .rt-over').innerText()) && /9 days to choose/.test(await p.locator('.cl-scroll .rt-over').innerText()));
  await p.evaluate(() => PowaRetention.openGrace());
  await p.click('[data-rt="upgrade"]');
  await p.waitForTimeout(500);
  ok('Upgrade opens the plan picker', await p.evaluate(() => !!document.querySelector('#upgradeModal.open, #iapPaywallModal.open, .upgrade-modal.open, .modal-backdrop.open')));
  ok('over: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.context().close();
}

// ------------------------------------------------------------------ phone (the iPhone app's layout)
{
  const p = await page('coach.html?demo=1&over=1', { phone: true, wait: 3200 });
  ok('phone over: the grace sheet opens', /Your roster is bigger than your plan/.test(await sheetText(p)));
  await shot(p, 'phone-grace-sheet');
  await closeSheets(p);
  await p.evaluate(() => { const t = document.getElementById('tab-athletes') || document.querySelector('[data-tab="athletes"]'); if (t) t.click(); });
  await p.waitForTimeout(900);
  ok('phone: Archived and the over line on Lifters', await p.locator('.rt-slot .rt-arch').count() >= 1 && await p.locator('.rt-slot .rt-over').count() >= 1);
  await p.locator('.rt-slot .rt-over').first().scrollIntoViewIfNeeded();
  await shot(p, 'phone-lifters-archived-row');
  const id0 = await p.evaluate(() => Store.get().athletes[0].id);
  await p.evaluate((id) => ClientsUI.openClient(id), id0);
  await p.waitForTimeout(600);
  ok('phone: the Client sheet offers Archive above Remove from roster', await p.locator('.cs-archive').count() >= 1 && await p.locator('.cs-remove').count() >= 2);
  await p.locator('.cs-archive').first().click();
  await p.waitForTimeout(500);
  ok('phone: Archive opens its sheet', /Archive .*\?/.test(await sheetText(p)) && /seat is free at once/.test(await sheetText(p)));
  await shot(p, 'phone-archive-sheet');
  ok('phone: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.context().close();
}

// ------------------------------------------------------------------ the lifter's side
{
  const p = await page('athlete.html?demo=1&ended=1', { phone: true, wait: 3600 });
  let t = await sheetText(p);
  ok('lifter (plan lapsed): kind and true, never "removed", never money', /Coaching with Sam Carter has ended for now/.test(t) && /roster changed/.test(t) && /Everything you logged is still yours/.test(t) && /stays with you as your own copy/.test(t) &&
    !/remov|pay|plan|subscri|owe|money|£|\$/i.test(t), t);
  await shot(p, 'phone-lifter-coaching-ended');
  await p.context().close();
  const p2 = await page('athlete.html?demo=1&ended=1&invited=1', { phone: true, wait: 3600 });
  t = await sheetText(p2);
  ok('lifter: invited back, Join again', /Sam Carter invited you back/.test(t) && /Join Sam again/.test(t) && /history comes with you/.test(t), t);
  ok('lifter: one crimson (Join again)', await crimsonInSheet(p2) === 1);
  await shot(p2, 'phone-lifter-invited-back');
  ok('lifter: no page errors', p.errs.length === 0 && p2.errs.length === 0, p.errs.concat(p2.errs).join(' | '));
  await p2.context().close();
}

// ------------------------------------------------------------------ admin → Referrals, stubbed
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('dialog', (d) => d.accept());
  await p.route(/supabase\.co|plausible\.io/, (r) => r.abort());
  await p.goto(BASE + '/404.html', { waitUntil: 'load' });
  await p.setContent('<!doctype html><html data-theme="dark"><head><base href="' + BASE + '/"><link rel="stylesheet" href="styles.css">' +
    '<style>' + fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1] + '</style></head>' +
    '<body class="powa-app" style="padding:24px"><input class="admin-search" id="searchReferrals"><div id="referralsArea"></div>' +
    '<script src="supabase.js"></script><script src="db.js"></script><script src="app.js"></script><script src="admin-referrals.js"></script></body></html>', { waitUntil: 'load' });
  await p.waitForFunction(() => window.AdminRef && window.referralRuleText);
  await p.evaluate(() => {
    const d = (n) => new Date(Date.now() - n * 864e5).toISOString();
    const W = window.W = { calls: [], toasts: [] };
    window.toast = (m) => W.toasts.push(String(m));
    const work = '1 month x $24.99 a month (Basic, billed monthly) = $24.99. Cap: 1 month of Basic at $24.99 a month = $24.99. Cash value: the smaller, $24.99 USD.';
    W.rewards = [
      { claim_id: 'w1', referrer_id: 'x', referrer_name: 'Xena Web', tier_at: 5, label: '3 months of Basic', plan: 'basic', months: 3, status: 'requested', approved_count: 5, plan_in_force: 'pro', billing_provider: 'ls', created_at: d(1) },
      { claim_id: 'k1', referrer_id: 'x', referrer_name: 'Xena Web', tier_at: 3, label: '1 month of Basic', plan: 'basic', months: 1, status: 'approved', outcome: 'credit_refund', credit_cents: 2499, credit_currency: 'USD', credit_working: work,
        credit_provider: 'ls', refund_state: 'due', approved_count: 5, plan_in_force: 'basic', billing_provider: 'ls', decided_at: d(1), created_at: d(3) },
      { claim_id: 'a1', referrer_id: 'z', referrer_name: 'Zoe Apple', tier_at: 3, label: '1 month of Basic', plan: 'basic', months: 1, status: 'approved', outcome: 'banked_paying', credit_provider: 'apple',
        approved_count: 3, plan_in_force: 'pro', billing_provider: 'apple', decided_at: d(1), created_at: d(3) }];
    AdminRef.api = Object.assign({}, AdminRef.api, {
      rule: async () => null, list: async () => [], rewards: async () => JSON.parse(JSON.stringify(W.rewards)),
      refundMark: async (id, cents, on, ref, note) => { W.calls.push(['mark', id, cents, on, ref]); const c = W.rewards.find(x => x.claim_id === id);
        Object.assign(c, { refund_state: 'refunded', refunded_cents: cents, refunded_on: on, refund_ref: ref, refunded_by_name: 'The Owner', refunded_at: new Date().toISOString() });
        return [{ claim_id: id, refund_state: 'refunded', refunded_cents: cents, refunded_on: on, changed: true }]; },
      refundUndo: async (id) => { W.calls.push(['undo', id]); const c = W.rewards.find(x => x.claim_id === id); Object.assign(c, { refund_state: 'due', refunded_cents: null, refunded_on: null, refund_ref: null });
        return [{ claim_id: id, refund_state: 'due', changed: true }]; },
      notifyReferralReward: async (id, dec) => { W.calls.push(['email-hook', id, dec]); },
    });
  });
  await p.evaluate(() => AdminRef.render(true));
  await p.waitForSelector('.ref-adm-rule');
  const txt = async (sel) => (await p.textContent(sel)) || '';
  ok('admin: the rule says web payers get cash back, App Store payers are kept', /cash value back: you refund it by hand in Lemon Squeezy/.test(await txt('.ref-adm-rule')) && /App Store can.t be refunded from here/.test(await txt('.ref-adm-rule')));
  ok('admin: a waiting reward says who bills them and what approving does', /Pays on the web \(Lemon Squeezy\)/.test(await txt('[data-claim="w1"]')) && /Approving gives the cash value back/.test(await txt('[data-claim="w1"]')));
  ok('admin: one crimson on the screen', await p.locator('#referralsArea .btn-primary').count() === 1);
  // The approved ones live in the referrer's drill-in; render them on the main area for this check.
  await p.evaluate(() => { const area = document.getElementById('referralsArea'); const box = document.createElement('div'); box.id = 'rtBox'; area.appendChild(box); });
  await p.evaluate(() => { AdminRef.rows = [{ referral_id: 'r', referrer_id: 'x', referrer_name: 'Xena Web', referred_name: 'R', joined_at: new Date().toISOString(), review_status: 'approved', user_type: 'coach', flags: [] },
    { referral_id: 'r2', referrer_id: 'z', referrer_name: 'Zoe Apple', referred_name: 'Q', joined_at: new Date().toISOString(), review_status: 'approved', user_type: 'coach', flags: [] }]; AdminRef.open('x'); });
  await p.waitForSelector('#refAdmModal [data-credit="k1"]');
  let c = await txt('#refAdmModal [data-claim="k1"]');
  ok('cash back: the sum, its working, who bills them', /Cash value: \$24\.99 USD/.test(c) && /How: 1 month x \$24\.99 a month \(Basic, billed monthly\)/.test(c) && /Pays on the web \(Lemon Squeezy\)/.test(c), c.slice(0, 400));
  ok('cash back: says how to refund and that nothing moves from here', /refund this in Lemon Squeezy/.test(c) && /Nothing moves from this screen/.test(c));
  await p.evaluate(() => { const m = document.querySelector('.modal-backdrop'); if (m) m.classList.add('open'); });
  if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: SHOTS + '/admin-cash-back-due-1440.png' }); }
  await p.fill('#refAdmModal [data-credit="k1"] input[type="number"]', '30');
  await p.fill('#refAdmModal [data-credit="k1"] input[type="text"]', 'Order #1234');
  await p.click('#refAdmModal [data-act="refund-mark"]');
  await p.waitForTimeout(200);
  let W = await p.evaluate(() => window.W);
  ok('Mark refunded: more than the cash value is refused on the screen', !W.calls.some(x => x[0] === 'mark') && W.toasts.some(t => /up to \$24\.99/.test(t)));
  await p.fill('#refAdmModal [data-credit="k1"] input[type="number"]', '24.99');
  await p.fill('#refAdmModal [data-credit="k1"] input[type="text"]', '');
  await p.click('#refAdmModal [data-act="refund-mark"]');
  await p.waitForTimeout(200);
  W = await p.evaluate(() => window.W);
  ok('Mark refunded: the reference is required', !W.calls.some(x => x[0] === 'mark') && W.toasts.some(t => /Lemon Squeezy order or refund number/.test(t)));
  await p.fill('#refAdmModal [data-credit="k1"] input[type="text"]', 'Order #1234, refund re_9');
  await p.click('#refAdmModal [data-act="refund-mark"]');
  await p.waitForTimeout(500);
  W = await p.evaluate(() => window.W);
  const today = await p.evaluate(() => isoLocal(new Date()));
  ok('Mark refunded: amount in cents, the date, the reference reach the server', W.calls.some(x => x[0] === 'mark' && x[1] === 'k1' && x[2] === 2499 && x[3] === today && x[4] === 'Order #1234, refund re_9'), JSON.stringify(W.calls));
  ok('Mark refunded: the email hook says refunded', W.calls.some(x => x[0] === 'email-hook' && x[1] === 'k1' && x[2] === 'refunded'));
  c = await txt('#refAdmModal [data-claim="k1"]');
  ok('refunded: shown with amount, day, reference and who; Revoke hidden', /Refunded \$24\.99 on/.test(c) && /Lemon Squeezy: Order #1234/.test(c) && /recorded by The Owner/.test(c) && await p.locator('#refAdmModal [data-claim="k1"] [data-act="revoke"]').count() === 0);
  if (SHOTS) await p.screenshot({ path: SHOTS + '/admin-cash-back-refunded-1440.png' });
  await p.click('#refAdmModal [data-act="refund-undo"]');
  await p.waitForTimeout(500);
  W = await p.evaluate(() => window.W);
  ok('Undo Mark refunded: back to due', W.calls.some(x => x[0] === 'undo' && x[1] === 'k1') && /refund this in Lemon Squeezy/.test(await txt('#refAdmModal [data-claim="k1"]')));
  await p.evaluate(() => AdminRef.open('z'));
  await p.waitForSelector('#refAdmModal [data-credit="a1"]');
  c = await txt('#refAdmModal [data-claim="a1"]');
  ok('App Store payer: can\'t be refunded from here, kept until they stop, Apply', /Pays through the App Store/.test(c) && /can.t be refunded from here/.test(c) && /Apply now/.test(c), c.slice(0, 300));
  ok('admin: no page errors', errs.length === 0, errs.join(' | '));
  await ctx.close();
}

await b.close();
console.log(`\nretention.browser: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
