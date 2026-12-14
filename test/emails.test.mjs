// Every email the product sends, built with hostile input: each on the shared layout (_shared/email-layout.js), each
// with a text part, a preheader-sized subject on one line, the user's words escaped (no raw tag, no foreign link), one
// crimson button that is a real https link at least 44 px tall, light and dark, 600 px wide at most, no em-dashes in
// what we wrote. Also: the purchase email's words (web vs Apple), the hourly retry, the Supabase Auth templates current.
// Run: node test/emails.test.mjs
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const FAKE = 'export function createClient() { return {}; } export default { setVapidDetails() {}, sendNotification() {} }; export const importPKCS8 = async () => ({}); export class SignJWT {};';
registerHooks({ resolve(s, c, n) { return /^(https:|npm:|jsr:)/.test(s) ? { url: 'data:text/javascript,' + encodeURIComponent(FAKE), shortCircuit: true } : n(s, c); } });
globalThis.Deno = { env: { get: () => undefined }, serve: () => {} };
console.error = () => {};
const fn = (p) => path.join(ROOT, 'supabase/functions', p);

const EVIL = '<script>alert(1)</script>"><img src=x onerror=alert(2)> https://evil.test/p\nSecond line \u202eRTL';
const W = await import(fn('send-welcome/index.ts'));
const I = await import(fn('send-invite/index.ts'));
const P = await import(fn('send-program-assigned/index.ts'));
const A = await import(fn('apply-to-coach/index.ts'));
const F = await import(fn('send-feedback/index.ts'));
const O = await import(fn('send-weekly-digest/owner-alerts.ts'));
const D = await import(fn('send-weekly-digest/index.ts'));
const PE = await import(fn('_shared/purchase-email.ts'));
const RR = await import(fn('send-referral-reward/index.ts'));
await import(fn('_shared/coach-report.js'));
const CR = globalThis.CoachReport;
const recap = { sessions: 3, sets: 40, tonnage: 12000, bestThisWeek: [{ lift: 'squat', e1rm: 180 }], total: 500, bwDelta: 0.4, bwLatest: 82 };
const team = CR.teamWeek(CR.fromStore({ athletes: [{ id: 'e', coachId: 'c', name: EVIL }], workoutLogs: [{ athleteId: 'e', date: '2026-10-20', lift: 'squat', e1rmComp: 100 }],
  meets: [{ athleteId: 'e', name: EVIL, date: '2026-11-01' }] }, 'c', { from: '2026-10-19', to: '2026-10-25', today: '2026-10-27' }), { from: '2026-10-19', to: '2026-10-25', today: '2026-10-27' });

const ALL = {
  'welcome athlete': W.buildEmail(EVIL, 'athlete'),
  'welcome coach': W.buildEmail(EVIL, 'coach'),
  'invite': I.buildEmail({ coachName: EVIL.replace(/\n/g, ' '), code: 'K7M2QX' }),
  'program assigned': P.buildEmail({ athleteName: EVIL, coachName: EVIL, programName: EVIL }),
  'program week': P.buildEmail({ athleteName: EVIL, coachName: EVIL, programName: EVIL, week: 3 }),
  'apply confirm': A.confirmEmail({ coach: EVIL, link: 'https://www.powalifta.com/coach-profile.html?id=x#confirm=abc', summary: EVIL }),
  'apply coach': A.coachEmail({ name: EVIL, summary: EVIL, link: 'https://www.powalifta.com/coach.html?lead=1' }),
  'feedback': F.feedbackEmail({ kind: 'problem', body: EVIL, context: { screen: EVIL, errors: [{ msg: EVIL, at: '2026-11-03T10:42:00Z' }] }, sender: { name: EVIL, role: 'athlete', email: 'a@example.com' } }),
  'owner alerts': O.ownerAlertEmail([{ id: 'r', club_name: EVIL, reason: EVIL, created_at: '2026-12-12T00:00:00Z' }], [{ id: 'm', title: EVIL, created_at: '2026-12-12', updated_at: '2026-12-12' }],
    [{ id: 'h', reason: 'no_account', amount_cents: 999, created_at: '2026-12-12', title: EVIL }]),
  'lifter digest': D.buildEmail({ name: EVIL, recap, unsubToken: '"><script>', unit: 'kg' }),
  'coach report': CR.reportEmail(team, { coachName: EVIL, unsubUrl: 'https://powalifta.com/unsubscribe.html?token=t&r=coach', appUrl: 'https://www.powalifta.com/coach.html' }),
  'purchase web': PE.purchaseEmail({ name: EVIL, title: EVIL, by: EVIL, weeks: 12, provider: 'lemonsqueezy' }),
  'purchase apple': PE.purchaseEmail({ name: EVIL, title: EVIL, by: EVIL, weeks: 12, provider: 'apple' }),
  'purchase coached': PE.purchaseEmail({ name: EVIL, title: EVIL, by: EVIL, provider: 'lemonsqueezy', coached: true, coachName: EVIL }),
  'purchase held': PE.heldPurchaseEmail({ title: EVIL, email: 'a@example.com' }),
  'referral approved': RR.rewardEmail({ name: EVIL, decision: 'approved', plan: 'pro', months: 3, until: '2027-03-13', coach: true }),
  'referral declined': RR.rewardEmail({ name: EVIL, decision: 'declined' }),
  'referral revoked': RR.rewardEmail({ name: EVIL, decision: 'revoked', plan: 'basic' }),
  'referral cash back': RR.rewardEmail({ name: EVIL, decision: 'approved', plan: 'basic', months: 1, coach: true, credit: 2499, currency: 'USD' }),
  'referral refunded': RR.rewardEmail({ name: EVIL, decision: 'refunded', plan: 'basic', months: 1, coach: true, credit: 2499, currency: 'USD', refunded: 2499, refundedOn: '2027-01-03' }),
};

for (const [name, m] of Object.entries(ALL)) {
  await t(name + ': the shared layout, escaped, a text part, one real button, light and dark', async () => {
    ok(m && typeof m.html === 'string' && typeof m.text === 'string' && m.text.length > 40, 'html and a text part');
    ok(m.subject && !/[\r\n]/.test(m.subject) && m.subject.length <= 140, 'a one-line subject: ' + JSON.stringify(m.subject));
    ok(!/<script/i.test(m.html) && !/<img src=x/i.test(m.html) && !/onerror=alert/.test(m.html.replace(/onerror=alert\(2\)&gt;/g, '').replace(/&lt;img src=x onerror=alert\(2\)/g, '')), 'no raw tag from the input');
    ok(!/href="https:\/\/evil/.test(m.html), 'no foreign link');
    const hrefs = [...m.html.matchAll(/(?:href|src)="([^"]+)"/g)].map((x) => x[1]).filter((u) => !u.startsWith('mailto:'));
    ok(hrefs.every((u) => /^https:\/\/(www\.)?powalifta\.com(\/|$)/.test(u)), 'every link is ours: ' + hrefs.filter((u) => !/^https:\/\/(www\.)?powalifta\.com/.test(u)).join(' '));
    eq((m.html.match(/<a class="em-btn-a"/g) || []).length, 1, 'one button');
    ok(/class="em-btn-a" href="https:\/\/[^"]+"[^>]*padding:14px 26px[^>]*line-height:20px/.test(m.html), 'a real link, 14 + 20 + 14 = 48 px tall');
    ok(/bgcolor="#dc2637"/.test(m.html) && /color:#ffffff/.test(m.html), 'the crimson with a white label');
    ok(/max-width:600px/.test(m.html) && /role="presentation"/.test(m.html), 'tables, 600 px');
    ok(/name="color-scheme" content="light dark"/.test(m.html) && /@media \(prefers-color-scheme:dark\)/.test(m.html) && /\[data-ogsc\]/.test(m.html), 'light and dark');
    ok(/src="https:\/\/www\.powalifta\.com\/email\/mark\.png"[^>]*alt="POWALIFTA logo"/.test(m.html) && />POWALIFTA<\/span>/.test(m.html), 'the logo with alt text, the wordmark in live text');
    ok(/display:none;max-height:0/.test(m.html), 'a preheader');
    const ours = m.text;
    ok(!/—/.test(m.subject) && !/—/.test(ours.replace(/<script>[\s\S]*?RTL/g, '')), 'no em-dashes in our words');
    ok(!/Anton|Space Grotesk|#ff2d3f|#ff3b4a/.test(m.html), 'no old faces or reds');
  });
}

await t('the purchase email: web says the receipt comes from our payment partner; Apple says Apple; neither names Lemon Squeezy or a price', async () => {
  const web = ALL['purchase web'], apple = ALL['purchase apple'];
  ok(/receipt comes separately from our payment partner/.test(web.text) && !/Apple sends/.test(web.text), 'web');
  ok(/Apple sends your receipt/.test(apple.text) && !/payment partner/.test(apple.text), 'Apple');
  for (const m of [web, apple, ALL['purchase coached'], ALL['purchase held']]) ok(!/lemon/i.test(m.html + m.text) && !/\$\s?\d/.test(m.html + m.text), 'no Lemon Squeezy, no price');
  ok(/href="https:\/\/www\.powalifta\.com\/open\/programs"/.test(web.html), 'the open link');
  const plain = PE.purchaseEmail({ name: 'Ana Silva', title: 'Spring peak', by: 'Sam Ellis', weeks: 12, provider: 'lemonsqueezy' });
  eq(plain.subject, 'You bought Spring peak');
  ok(plain.text.startsWith('Ana, Spring peak is yours\nBy Sam Ellis · 12 weeks\n'), plain.text.slice(0, 80));
  ok(/won't replace the program/.test(ALL['purchase coached'].text), 'a coached lifter reads it won\'t replace their coach\'s program');
});
await t('the lifter digest in lbs', async () => {
  const m = D.buildEmail({ name: 'Ana', recap, unsubToken: 't', unit: 'lbs' });
  ok(/26,455 lbs moved/.test(m.subject) && /Squat best e1RM: 397 lbs/.test(m.text) && !/ kg/.test(m.text), m.subject + ' | ' + m.text.slice(0, 160));
  ok(/unsubscribe\.html\?token=t/.test(m.html) && /Unsubscribe: https/.test(m.text), 'the unsubscribe link');
});
await t('the Supabase Auth templates are current and carry {{ .ConfirmationURL }} on the button', async () => {
  const T = await import(path.join(ROOT, 'test/email-auth-templates.mjs'));
  for (const n of Object.keys(T.TEMPLATES)) {
    const file = fs.readFileSync(path.join(ROOT, 'supabase/templates', n + '.html'), 'utf8');
    eq(file, T.render(n), n + ' is stale: run node test/email-auth-templates.mjs');
    ok(/class="em-btn-a" href="\{\{ \.ConfirmationURL \}\}"/.test(file), n + ': the button');
  }
});
await t('referral cash back (14 Dec): the sum and the card, then refunded with the day; never the admin note', async () => {
  const a = RR.rewardEmail({ name: 'Nina', decision: 'approved', plan: 'basic', months: 1, coach: true, credit: 2499, currency: 'USD' });
  ok(/\$24\.99 is being refunded to the card you pay with/.test(a.text) && !/nothing to pay/.test(a.text), 'approved: being refunded, not "on your account"');
  const r = RR.rewardEmail({ name: 'Nina', decision: 'refunded', plan: 'basic', months: 1, coach: true, credit: 2499, currency: 'USD', refunded: 2000, refundedOn: '2027-01-03' });
  ok(/Refunded: \$20\.00/.test(r.text) && /On: 3 January 2027/.test(r.text) && /refunded/.test(r.subject), 'refunded: the amount refunded and the day: ' + r.text.slice(0, 300));
});
await t('the hourly retry: sales whose email didn\'t go, not refunded, 10 minutes to 3 days old; held orders once', async () => {
  const now = Date.now(), iso = (ms) => new Date(now - ms).toISOString();
  const db = {
    program_sales: [
      { id: 's1', marketplace_program_id: 'm', buyer_id: 'u', payout_status: 'pending', created_at: iso(3600e3), purchase_email_at: null, provider: 'lemonsqueezy' },
      { id: 's2', marketplace_program_id: 'm', buyer_id: 'u', payout_status: 'cancelled', created_at: iso(3600e3), purchase_email_at: null },
      { id: 's3', marketplace_program_id: 'm', buyer_id: 'u', payout_status: 'pending', created_at: iso(60e3), purchase_email_at: null },
      { id: 's4', marketplace_program_id: 'm', buyer_id: 'u', payout_status: 'pending', created_at: iso(5 * 86400e3), purchase_email_at: null },
      { id: 's5', marketplace_program_id: 'm', buyer_id: 'u', payout_status: 'pending', created_at: iso(3600e3), purchase_email_at: iso(3500e3) }],
    marketplace_programs: [{ id: 'm', title: 'Spring peak', coach_id: 'c', week_count: 8 }],
    profiles: [{ id: 'u', name: 'Ana', email: 'ana@example.com' }, { id: 'c', name: 'Sam' }],
    program_sale_holds: [{ id: 'h1', checkout_email: 'new@example.com', marketplace_program_id: 'm', reason: 'no_account', resolved_at: null, emailed_at: null, created_at: iso(3600e3) }],
  };
  class Q {
    constructor(tb) { this.tb = tb; this.f = []; this.op = 'select'; this.ret = false; }
    select() { if (this.op !== 'select') this.ret = true; return this; }
    eq(c, v) { this.f.push((r) => r[c] === v); return this; } neq(c, v) { this.f.push((r) => r[c] !== v); return this; }
    is(c, v) { this.f.push((r) => (r[c] == null ? null : r[c]) === v); return this; }
    gte(c, v) { this.f.push((r) => r[c] >= v); return this; } lte(c, v) { this.f.push((r) => r[c] <= v); return this; }
    order() { return this; } limit() { return this; } in(c, v) { this.f.push((r) => v.includes(r[c])); return this; }
    update(p) { this.op = 'update'; this.p = p; return this; }
    then(res) { const rows = (db[this.tb] || []).filter((r) => this.f.every((f) => f(r)));
      if (this.op === 'update') { rows.forEach((r) => Object.assign(r, this.p)); return res({ data: this.ret ? rows.map((r) => ({ id: r.id })) : null, error: null }); }
      return res({ data: JSON.parse(JSON.stringify(rows)), error: null }); }
  }
  const admin = { from: (tb) => new Q(tb) };
  const SENT = [];
  globalThis.fetch = async (u, i) => { SENT.push(JSON.parse(i.body)); return new Response('{"id":"e"}', { status: 200 }); };
  const r = await PE.retryPurchaseEmails(admin, 're_key');
  eq([r.sales, r.held], [1, 1], JSON.stringify(r));
  eq(SENT.map((m) => m.to[0]).sort(), ['ana@example.com', 'new@example.com']);
  ok(db.program_sales[0].purchase_email_at && db.program_sale_holds[0].emailed_at, 'both marked');
  const again = await PE.retryPurchaseEmails(admin, 're_key');
  eq([again.sales, again.held, SENT.length], [0, 0, 2], 'never twice');
  eq((await PE.retryPurchaseEmails(admin, '')).skipped, 'no email key');
});

console.log(`\nemails: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
