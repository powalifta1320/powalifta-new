// Renders every email the product sends to HTML files (and .txt), with plain sample data, for screenshots and review.
//   node test/email-render.mjs <out-dir> [<root>]     root = a copy of the repo (default: this one), e.g. an older
//                                                      commit's supabase/ exported with git archive, for "before" shots.
// No network, no Deno: Deno.env / Deno.serve are stubbed and the esm.sh / npm supabase client is a do-nothing fake.
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.argv[2] || path.join(HERE, '..', 'scratchpad-shots', 'emails'));
const ROOT = path.resolve(process.argv[3] || path.join(HERE, '..'));
fs.mkdirSync(OUT, { recursive: true });
const FAKE = 'export function createClient() { return {}; } export default { setVapidDetails() {}, sendNotification() {} }; export const importPKCS8 = async () => ({}); export class SignJWT {};';
registerHooks({ resolve(s, c, next) { return /^(https:|npm:|jsr:)/.test(s) ? { url: 'data:text/javascript,' + encodeURIComponent(FAKE), shortCircuit: true } : next(s, c); } });
globalThis.Deno = { env: { get: () => undefined }, serve: () => {} };
console.error = () => {};
const fn = (p) => pathToFileURL(path.join(ROOT, 'supabase/functions', p)).href;
const has = (p) => fs.existsSync(path.join(ROOT, 'supabase/functions', p));
const out = [];
const save = (name, m) => {
  if (!m || !m.html) return;
  fs.writeFileSync(path.join(OUT, name + '.html'), m.html);
  fs.writeFileSync(path.join(OUT, name + '.txt'), 'Subject: ' + m.subject + '\n\n' + (m.text || ''));
  out.push(name);
};

const W = await import(fn('send-welcome/index.ts'));
save('welcome-athlete', W.buildEmail('Ana Silva', 'athlete'));
save('welcome-coach', W.buildEmail('Sam Ellis', 'coach'));
const I = await import(fn('send-invite/index.ts'));
if (I.buildEmail) save('invite', I.buildEmail({ coachName: 'Sam Ellis', code: 'K7M2QX' }));
const P = await import(fn('send-program-assigned/index.ts'));
save('program-assigned', P.buildEmail({ athleteName: 'Ana Silva', coachName: 'Sam Ellis', programName: 'Spring peak', week: null }));
save('program-week', P.buildEmail({ athleteName: 'Ana Silva', coachName: 'Sam Ellis', programName: 'Spring peak', week: 3 }));
const A = await import(fn('apply-to-coach/index.ts'));
save('apply-confirm', A.confirmEmail({ coach: 'Sam Ellis', link: 'https://www.powalifta.com/coach-profile.html?id=x&confirm=abc', summary: 'Wants a meet-prep block for the State Championships in March.' }));
save('apply-coach', A.coachEmail({ name: 'Ana Silva', summary: 'Squat 140, bench 85, deadlift 170 kg. Meet in March. Trains 4 days a week.', link: 'https://www.powalifta.com/coach.html' }));
const F = await import(fn('send-feedback/index.ts'));
save('feedback', F.feedbackEmail({ kind: 'bug', body: 'The plate calculator shows 20 kg plates when I train in lbs.', context: { page: 'athlete.html', tab: 'today', app: 'web' },
  sender: { name: 'Ana Silva', role: 'athlete', email: 'ana@example.com' } }));
const O = await import(fn('send-weekly-digest/owner-alerts.ts'));
save('owner-alerts', O.ownerAlertEmail(
  [{ id: 'r1', club_name: 'Iron Temple', reason: 'Spam links in the feed', created_at: '2026-12-12T10:00:00Z', post_id: 'p1' }],
  [{ id: 'm1', title: '12-week peaking block', created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' }],
  [{ id: 'h1', reason: 'no_account', amount_cents: 4999, created_at: '2026-12-13T09:00:00Z', title: 'Spring peak' }],
  [{ kind: 'reward', ref: 'c1', referrer_name: 'Sam Ellis', detail: '3 months of Pro', since: '2026-12-12T10:00:00Z' }]));
const D = await import(fn('send-weekly-digest/index.ts'));
if (D.buildEmail) {
  const recap = { sessions: 4, sets: 62, tonnage: 18450, bestThisWeek: [{ lift: 'squat', e1rm: 182.5 }, { lift: 'bench', e1rm: 117.5 }, { lift: 'deadlift', e1rm: 215 }], total: 515, bwDelta: -0.8, bwLatest: 82.4 };
  save('lifter-digest', D.buildEmail({ name: 'Ana Silva', recap, unsubToken: 'tok123' }));
  save('lifter-digest-lbs', D.buildEmail({ name: 'Ana Silva', recap, unsubToken: 'tok123', unit: 'lbs' }));
}
// The coach's Monday report, on the fixture's team (test/coach-report-fixture.mjs)
await import(fn('_shared/coach-report.js'));
const CR = globalThis.CoachReport;
const FX = await import(pathToFileURL(path.join(HERE, 'coach-report-fixture.mjs')).href);
const WD = FX.world(), W2 = CR.lastWeek(WD.today);
const s = FX.storeFor(WD.tables, 'c-sam');
const team = CR.teamWeek(CR.fromStore(s.store, 'c-sam', Object.assign({ formChecks: s.formChecks, plan: s.plan, now: WD.now }, W2)), Object.assign({ now: WD.now, unit: 'kg' }, W2));
save('coach-report', CR.reportEmail(team, { coachName: 'Sam Ellis', unit: 'kg', unsubUrl: 'https://powalifta.com/unsubscribe.html?token=t&r=coach', appUrl: 'https://www.powalifta.com/coach.html', schedule: { day: 'mon', hour: 7 } }));
// The purchase emails (new on 13 Dec)
if (has('_shared/purchase-email.ts')) {
  const PE = await import(fn('_shared/purchase-email.ts'));
  save('purchase-web', PE.purchaseEmail({ name: 'Ana Silva', title: 'Spring peak', by: 'Sam Ellis', weeks: 12, provider: 'lemonsqueezy' }));
  save('purchase-apple', PE.purchaseEmail({ name: 'Ana Silva', title: 'Train like Mia: 10-week total', by: 'Mia Torres', weeks: 10, provider: 'apple' }));
  save('purchase-coached', PE.purchaseEmail({ name: 'Ana Silva', title: 'Spring peak', by: 'Sam Ellis', weeks: 12, provider: 'lemonsqueezy', coached: true, coachName: 'Jo Park' }));
  save('purchase-held', PE.heldPurchaseEmail({ title: 'Spring peak', email: 'ana.work@example.com' }));
}
if (has('send-referral-reward/index.ts')) {
  const RR = await import(fn('send-referral-reward/index.ts'));
  save('referral-approved', RR.rewardEmail({ name: 'Sam Ellis', decision: 'approved', plan: 'pro', months: 3, until: '2027-03-13T00:00:00Z', coach: true }));
  save('referral-declined', RR.rewardEmail({ name: 'Sam Ellis', decision: 'declined', coach: true }));
}
// The Supabase Auth templates (supabase/templates, pasted into the dashboard)
const TPL = path.join(ROOT, 'supabase/templates');
if (fs.existsSync(TPL)) for (const f of fs.readdirSync(TPL).filter(f => f.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(TPL, f), 'utf8').replace(/\{\{ \.ConfirmationURL \}\}/g, 'https://www.powalifta.com/reset-password.html#sample').replace(/\{\{ \.Email \}\}/g, 'ana@example.com').replace(/\{\{ \.NewEmail \}\}/g, 'ana.new@example.com').replace(/\{\{ \.Token \}\}/g, '482913');
  save('auth-' + f.replace(/\.html$/, ''), { subject: f, html, text: '' });
}
console.log('rendered ' + out.length + ' emails to ' + OUT + ': ' + out.join(', '));
