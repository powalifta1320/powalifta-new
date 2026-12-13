#!/usr/bin/env node
// admin.html → Referrals (D11), stubbed: admin.html needs a signed-in admin, so the tab's script (admin-referrals.js) runs
// on a bare page with the shared library and AdminRef.api replaced by an in-page fake of the five SQL functions
// (their real behaviour is proved in PGlite: test/referrals-sql.test.mjs). Checked: the rule in plain words, the list by
// referrer (joined / look qualified / counted / reward), the drill-in facts and hints and flags, Count it opening a
// reward, Approve (with a note, the email hook called), Decline, Revoke, Apply for a banked one; and the coach's card
// (the shared library's renderReferralCard on the same fake) saying "reviewed before they are granted".
//   BASE=http://127.0.0.1:<port>/ node test/admin-referrals.browser.mjs [outDir]
import fs from 'node:fs';
import path from 'node:path';
import { needChromium } from './need.mjs';
const chromium = await needChromium('admin-referrals.browser');
const BASE = (process.env.BASE || 'http://127.0.0.1:4951/').replace(/\/$/, '');
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const errs = [];

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push(String(e)));
p.on('dialog', (d) => d.accept());
await p.route(/supabase\.co|plausible\.io/, (r) => r.abort());
await p.goto(BASE + '/404.html', { waitUntil: 'load' });
await p.setContent('<!doctype html><html data-theme="dark"><head><base href="' + BASE + '/"><link rel="stylesheet" href="styles.css">' +
  '<style>' + fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1] + '</style></head>' +
  '<body class="powa-app" style="padding:24px"><input class="admin-search" id="searchReferrals"><div id="referralsArea"></div><div id="setReferralBox"></div>' +
  '<script src="supabase.js"></script><script src="db.js"></script><script src="app.js"></script><script src="admin-referrals.js"></script></body></html>', { waitUntil: 'load' });
await p.waitForFunction(() => window.AdminRef && window.DB && window.referralRuleText);

await p.evaluate(() => {
  const now = Date.now(), d = (n) => new Date(now - n * 864e5).toISOString();
  const W = window.W = { calls: [], toasts: [] };
  window.toast = (m) => W.toasts.push(String(m));
  W.rows = [
    { referral_id: 'r1', referrer_id: 'nina', referrer_name: 'Nina Park', referrer_email: 'nina@example.com', referred_id: 'm', referred_name: 'Maria Lopez', referred_email: 'maria@strong.test',
      joined_at: d(20), review_status: 'pending', user_type: 'coach', email_confirmed: true, account_days: 20, lifters_linked: 3, lifters_active: 2, plan_in_force: 'free', billing_provider: null,
      real_payment: false, comped: false, sandbox: false, last_active: d(1), qualified: true, flags: [] },
    { referral_id: 'r2', referrer_id: 'nina', referrer_name: 'Nina Park', referrer_email: 'nina@example.com', referred_id: 'n2', referred_name: 'Nina Park', referred_email: 'nina+second@example.com',
      joined_at: d(10), review_status: 'pending', user_type: 'coach', email_confirmed: false, account_days: 10, lifters_linked: 0, lifters_active: 0, plan_in_force: 'free', billing_provider: null,
      real_payment: false, comped: false, sandbox: false, last_active: null, qualified: false, flags: ['same_email_root', 'same_name', 'same_push_device'] },
    { referral_id: 'r3', referrer_id: 'tom', referrer_name: 'Tom Baker', referrer_email: 'tom@example.com', referred_id: 'f', referred_name: 'Fay One', referred_email: 'fay@x.test',
      joined_at: d(40), review_status: 'approved', review_note: 'Real gym', reviewer_name: 'The Owner', reviewed_at: d(2), user_type: 'coach', email_confirmed: true, account_days: 40, lifters_linked: 6, lifters_active: 5,
      plan_in_force: 'pro', billing_provider: 'ls', real_payment: true, comped: false, sandbox: false, last_active: d(0), qualified: true, flags: [] }];
  W.rewards = [
    { claim_id: 'c1', referrer_id: 'tom', referrer_name: 'Tom Baker', tier_at: 1, label: 'Founding Referrer badge', plan: null, months: null, status: 'requested', outcome: null, applied: false,
      approved_count: 1, referred_count: 1, plan_in_force: 'pro', billing_provider: 'ls', created_at: d(1) },
    { claim_id: 'c2', referrer_id: 'tom', referrer_name: 'Tom Baker', tier_at: 3, label: '1 month of Basic', plan: 'basic', months: 1, status: 'approved', outcome: 'banked_paying', applied: false,
      approved_count: 1, referred_count: 1, plan_in_force: 'pro', billing_provider: 'ls', created_at: d(3), decided_at: d(2), decided_by_name: 'The Owner', note: 'ok' }];
  const until = new Date(now + 31 * 864e5).toISOString();
  AdminRef.api = {
    rule: async () => ({ coach_only: true, email_confirmed: true, min_account_days: 14, min_active_lifters: 2, active_window_days: 30 }),
    list: async () => JSON.parse(JSON.stringify(W.rows)),
    rewards: async () => JSON.parse(JSON.stringify(W.rewards)),
    review: async (id, v, note) => {
      W.calls.push(['review', id, v, note]);
      const r = W.rows.find(x => x.referral_id === id); r.review_status = v; r.review_note = note || null;
      const counted = W.rows.filter(x => x.referrer_id === r.referrer_id && x.review_status === 'approved').length;
      const opened = [];
      if (counted >= 1 && !W.rewards.some(c => c.referrer_id === r.referrer_id && c.tier_at === 1)) {
        W.rewards.push({ claim_id: 'c-new', referrer_id: r.referrer_id, referrer_name: r.referrer_name, tier_at: 1, label: 'Founding Referrer badge', status: 'requested', approved_count: counted, plan_in_force: 'free', billing_provider: null });
        opened.push(1);
      }
      return [{ referral_id: id, review_status: v, approved_count: counted, opened_rewards: opened }];
    },
    decide: async (id, dec, note) => { W.calls.push(['decide', id, dec, note]); const c = W.rewards.find(x => x.claim_id === id);
      c.status = dec === 'approve' ? 'approved' : 'declined'; c.note = note; c.outcome = c.plan ? 'granted' : 'badge'; c.granted_until = c.plan ? until : null;
      return [{ claim_id: id, status: c.status, outcome: c.outcome, granted_until: c.granted_until, changed: true }]; },
    apply: async (id) => { W.calls.push(['apply', id]); const c = W.rewards.find(x => x.claim_id === id); c.outcome = 'granted'; c.granted_until = until; return [{ claim_id: id, outcome: 'granted', granted_until: until }]; },
    revoke: async (id, note) => { W.calls.push(['revoke', id, note]); const c = W.rewards.find(x => x.claim_id === id); c.status = 'revoked'; c.revoke_note = note; c.plan_restored = true;
      return [{ claim_id: id, status: 'revoked', plan_restored: true }]; },
    notifyReferralReward: async (id, decision) => { W.calls.push(['email-hook', id, decision]); },
  };
});
await p.evaluate(() => AdminRef.render(true));
await p.waitForSelector('.ref-adm-rule');
const text = async (sel) => (await p.textContent(sel)) || '';
ok(/A referral looks qualified when the person is a coach, has confirmed their email, has had the account for at least 14 days and has at least 2 lifters who logged a set in the last 30 days/.test(await text('.ref-adm-rule')), 'the rule in plain words');
ok(/nothing is given until you approve/.test(await text('.ref-adm-rule')), 'says nothing is automatic');
ok(await p.locator('#referralsArea .btn-primary').count() === 1, 'one crimson action on the screen');
const rowsTxt = await p.$$eval('.ref-adm-table tbody tr', (trs) => trs.map(t => Array.from(t.cells).map(c => c.textContent.trim())));
ok(rowsTxt.length === 2, 'two referrers: ' + JSON.stringify(rowsTxt));
const tom = rowsTxt.find(r => /Tom Baker/.test(r[0])), nina = rowsTxt.find(r => /Nina Park/.test(r[0]));
ok(tom && tom[0] && rowsTxt[0][0].includes('Tom'), 'the referrer with a reward waiting comes first');
ok(nina && nina[1] === '2' && nina[2] === '1' && nina[3] === '0' && nina[4] === '–', 'Nina: 2 joined, 1 looks qualified, 0 counted: ' + JSON.stringify(nina));
ok(tom && tom[3] === '1' && /1 month of Basic/.test(tom[4]), 'Tom: 1 counted, reward approved shown: ' + JSON.stringify(tom));
if (OUT) await p.screenshot({ path: path.join(OUT, 'admin-referrals-list-1440.png'), fullPage: true });

// Search.
await p.fill('#searchReferrals', 'nina'); await p.evaluate(() => AdminRef.render());
ok(await p.locator('.ref-adm-table tbody tr').count() === 1, 'search narrows to Nina');
await p.fill('#searchReferrals', ''); await p.evaluate(() => AdminRef.render());

// Drill-in: Nina.
await p.click('tr[data-referrer="nina"] button');
await p.waitForSelector('#refAdmModal');
const maria = await text('[data-referral="r1"]');
ok(/Coach, 20 days old/.test(maria) && /Confirmed/.test(maria) && /3 linked, 2 logged a set in the last 30 days/.test(maria) && /Free plan, no payment/.test(maria), 'Maria\'s facts: ' + maria.slice(0, 300));
ok(/Looks qualified under the rule/.test(maria), 'Maria looks qualified');
const n2 = await text('[data-referral="r2"]');
ok(/Not qualified yet: Email not confirmed; Account 10 of 14 days old; 0 of 2 lifters logged in the last 30 days/.test(n2), 'why Nina (2) is not qualified: ' + n2.slice(0, 400));
ok(/Check: Email looks like the referrer's; Same name as the referrer; Shares a device/.test(n2), 'the same-person flags in words');
if (OUT) { await p.waitForTimeout(700); await p.screenshot({ path: path.join(OUT, 'admin-referrals-drill-1440.png') }); }
await p.fill('[data-referral="r2"] .ref-adm-note', 'Same person');
await p.click('[data-referral="r2"] [data-act="declined"]');
await p.waitForTimeout(300);
await p.fill('[data-referral="r1"] .ref-adm-note', 'Two active lifters');
await p.click('[data-referral="r1"] [data-act="approved"]');
await p.waitForTimeout(400);
let W = await p.evaluate(() => window.W);
ok(JSON.stringify(W.calls.slice(0, 2)) === JSON.stringify([['review', 'r2', 'declined', 'Same person'], ['review', 'r1', 'approved', 'Two active lifters']]), 'verdicts sent with notes: ' + JSON.stringify(W.calls));
ok(W.toasts.some(t => /Counted\. Reward waiting for review: Founding Referrer badge/.test(t)), 'counting opens a reward: ' + JSON.stringify(W.toasts));
ok(/Counted/.test(await text('[data-referral="r1"]')) && /Not counted/.test(await text('[data-referral="r2"]')), 'the drill-in redraws with the verdicts');
ok(/Founding Referrer badge: waiting for review/.test(await text('#refAdmModal')), 'the new reward shows in the drill-in');
// Approve the new reward from the drill-in.
await p.fill('#refAdmModal [data-claim="c-new"] .ref-adm-note', 'First one');
await p.click('#refAdmModal [data-claim="c-new"] [data-act="approve"]');
await p.waitForTimeout(400);
W = await p.evaluate(() => window.W);
ok(W.calls.some(c => c[0] === 'decide' && c[1] === 'c-new' && c[2] === 'approve' && c[3] === 'First one'), 'approve sent with its note');
ok(W.calls.some(c => c[0] === 'email-hook' && c[1] === 'c-new' && c[2] === 'approved'), 'the email hook is called');
ok(/Founding Referrer badge: approved \(a badge, no plan\)/.test(await text('#refAdmModal')), 'approved state shown');
await p.click('#refAdmModal .modal-close');

// Tom: decline the waiting badge (top list), apply the banked one, then revoke it.
await p.fill('#referralsArea [data-claim="c1"] .ref-adm-note', 'Not yet');
await p.click('#referralsArea [data-claim="c1"] [data-act="decline"]');
await p.waitForTimeout(300);
W = await p.evaluate(() => window.W);
ok(W.calls.some(c => c[0] === 'decide' && c[1] === 'c1' && c[2] === 'decline' && c[3] === 'Not yet'), 'decline sent');
ok(/None waiting/.test(await text('#referralsArea')), 'nothing left waiting');
await p.click('tr[data-referrer="tom"] button');
await p.waitForSelector('#refAdmModal [data-claim="c2"]');
ok(/1 month of Basic: approved, kept: they pay for a plan \(Apply when they stop\)/.test(await text('#refAdmModal [data-claim="c2"]')), 'banked reward explained');
ok(/Pro, paid on the web \(Lemon Squeezy\)/.test(await text('#refAdmModal [data-referral="r3"]')), 'a real payment shown in words');
await p.click('#refAdmModal [data-claim="c2"] [data-act="apply"]');
await p.waitForTimeout(300);
ok(/1 month of Basic: approved, plan given, until /.test(await text('#refAdmModal [data-claim="c2"]')), 'applied: plan given with its end date');
await p.fill('#refAdmModal [data-claim="c2"] .ref-adm-note', 'Left the platform');
await p.click('#refAdmModal [data-claim="c2"] [data-act="revoke"]');
await p.waitForTimeout(300);
W = await p.evaluate(() => window.W);
ok(W.calls.some(c => c[0] === 'revoke' && c[1] === 'c2' && c[2] === 'Left the platform'), 'revoke sent with its note');
ok(/1 month of Basic: revoked, plan put back/.test(await text('#refAdmModal [data-claim="c2"]')), 'revoked state shown');
if (OUT) { await p.waitForTimeout(700); await p.screenshot({ path: path.join(OUT, 'admin-referrals-tom-1440.png') }); }
await p.click('#refAdmModal .modal-close');

// Before the migration: a plain message, no crash.
await p.evaluate(() => { AdminRef.api.list = async () => { throw { code: 'PGRST202', message: 'Could not find the function public.admin_referrals' }; }; });
await p.evaluate(() => AdminRef.render(true));
ok(/need sql\/migration-referrals-2026-12-13\.sql/.test(await text('#referralsArea')), 'before the migration: says which file');

// The coach's card on the same page (web, signed-in, after the migration): states only, reviewed first.
await p.evaluate(async () => {
  window.getCurrentUser = () => ({ id: 'nina', referralCode: 'NINA42', userType: 'coach' });
  DB.listMyReferrals = async () => [{ referredName: 'Maria', status: 'approved', createdAt: Date.now() - 20 * 864e5 }, { referredName: 'Jon', status: 'qualified', createdAt: Date.now() - 9 * 864e5 }, { referredName: 'Nina', status: 'not_counted', createdAt: Date.now() - 10 * 864e5 }];
  DB.listMyRewardClaims = async () => [{ tierAt: 1, status: 'requested' }];
  await renderReferralCard(document.getElementById('setReferralBox'));
});
const card = await text('#setReferralBox');
ok(/3 joined through you · 1 counted/.test(card), 'the card counts joined and counted: ' + card.slice(0, 200));
ok(/MariaCounted|Maria.*Counted/.test(card) && /Jon.*Waiting for review/.test(card) && /Nina.*Not counted/.test(card), 'each person with a status word');
ok(/Rewards are reviewed before they are granted/.test(card), 'reviewed before granted');
ok(!/Claim/.test(card) && !/yours/i.test(card), 'no Claim, nothing says yours before approval');
ok(!/@/.test(card), 'no email on the card');
if (OUT) await p.screenshot({ path: path.join(OUT, 'coach-referral-card.png') });

ok(errs.length === 0, 'no page errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
console.log('admin-referrals browser: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
