// The owner's alerts (audit 9 Dec, TRUTH-06): supabase/functions/send-weekly-digest/owner-alerts.ts against a fake
// client and Resend, plus sql/migration-owner-alerts-2026-12-09.sql in PGlite when PGlite can be found (STATUS row 71; NOT RUN otherwise).
// New club reports and waiting programs make ONE email to the admins; nothing new, no email; each thing is told once,
// a resubmitted program again; a failed send marks nothing (retried next hour); without the table nothing is sent;
// a dry run sends and marks nothing; the reporter's words are escaped and cut.
// Run: node test/owner-alerts.test.mjs   (the SQL part needs PGLITE=/path/to/@electric-sql/pglite/dist/index.js)
import { maybePGlite, exitFor } from './need.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
console.error = () => {};

const SENT = [];
let resendStatus = 200;
globalThis.fetch = async (url, init) => { SENT.push(JSON.parse(init.body)); return new Response('{}', { status: resendStatus }); };
const A = await import('../supabase/functions/send-weekly-digest/owner-alerts.ts');

function fake(t) {
  const calls = [];
  class Q {
    constructor(n) { this.n = n; this.f = []; this.op = 'select'; }
    select() { return this; } gte(c, v) { this.f.push(r => String(r[c]) >= String(v)); return this; } eq(c, v) { this.f.push(r => r[c] === v); return this; }
    in(c, v) { this.f.push(r => v.includes(r[c])); return this; }
    is(c, v) { this.f.push(r => (r[c] == null ? null : r[c]) === v); return this; }
    order() { return this; } limit(n) { this.lim = n; return this; }
    insert(rows) { this.op = 'insert'; this.rows = rows; return this; }
    upsert(rows, o) { this.op = 'upsert'; this.rows = rows; this.ignore = !!(o && o.ignoreDuplicates); return this; }
    then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
    run() {
      calls.push(this.n + ':' + this.op);
      if (!t[this.n]) return { data: null, error: { message: "Could not find the table 'public." + this.n + "'" } };
      if (this.op === 'insert' || this.op === 'upsert') {
        // owner_alerts_sent's primary key (kind, ref): a plain multi-row insert that meets one old row fails whole.
        const dup = (r) => t[this.n].some(x => x.kind === r.kind && x.ref === r.ref);
        if (this.op === 'insert' && this.rows.some(dup)) return { error: { message: 'duplicate key value violates unique constraint "owner_alerts_sent_pkey"' } };
        this.rows.filter(r => !dup(r)).forEach(r => t[this.n].push(Object.assign({ sent_at: new Date().toISOString() }, r)));
        return { error: null };
      }
      const hit = t[this.n].filter(r => this.f.every(f => f(r)));
      return { data: this.lim ? hit.slice(0, this.lim) : hit, error: null };
    }
  }
  return { calls, from: (n) => new Q(n), auth: { admin: { async getUserById(id) { return { data: { user: { email: id === 'own' ? 'Owner@Example.com' : null } } }; } } } };
}
const now = Date.parse('2026-12-09T12:00:00Z');
const T = () => ({
  owner_alerts_sent: [],
  club_reports: [{ id: 'r1', club_name: 'Iron <b>Temple</b>', reason: 'Spam in the feed ' + 'x'.repeat(400), created_at: '2026-12-09T10:00:00Z', post_id: 'p1' },
    { id: 'r0', club_name: 'Old', reason: 'long ago', created_at: '2026-10-01T10:00:00Z' }],
  marketplace_programs: [{ id: 'm1', title: '12-week peak', status: 'pending_review', created_at: '2026-05-11T00:00:00Z', updated_at: '2026-05-11T00:00:00Z' },
    { id: 'm2', title: 'Live one', status: 'published', created_at: '2026-05-11T00:00:00Z', updated_at: '2026-05-11T00:00:00Z' }],
  profiles: [{ id: 'own', is_admin: true }, { id: 'u2', is_admin: false }]
});
const OPTS = { from: 'POWALIFTA <noreply@powalifta.com>', now };

let t = T(), db = fake(t);
let r = await A.runOwnerAlerts(db, 're_key', OPTS);
ok(r.reports === 1 && r.listings === 1 && r.sent === 1 && SENT.length === 1, 'a new report (the old one is past 14 days) and a waiting program: one email: ' + JSON.stringify(r));
const m = SENT[0];
ok(m.to.length === 1 && m.to[0] === 'owner@example.com' && m.subject === 'POWALIFTA: 1 club report and 1 program to review', 'to the admin, a plain subject: ' + JSON.stringify([m.to, m.subject]));
ok(/Iron &lt;b&gt;Temple&lt;\/b&gt;/.test(m.html) && !/<b>Temple/.test(m.html) && /12-week peak, waiting since 2026-05-11/.test(m.text) && /admin\.html/.test(m.html), 'escaped, and it names the program and the admin page');
ok(!/x{301}/.test(m.text) && /…/.test(m.text), 'the reporter\'s words are cut');
ok(t.owner_alerts_sent.length === 2, 'both are marked as told');
r = await A.runOwnerAlerts(db, 're_key', OPTS);
ok(r.sent === 0 && SENT.length === 1, 'next hour, nothing new: no email');
t.marketplace_programs[0].updated_at = '2026-12-09T11:00:00Z';
r = await A.runOwnerAlerts(db, 're_key', OPTS);
ok(r.listings === 1 && r.reports === 0 && SENT.length === 2, 'a resubmitted program is told again');

t = T(); db = fake(t); resendStatus = 500;
r = await A.runOwnerAlerts(db, 're_key', OPTS);
ok(r.sent === 0 && t.owner_alerts_sent.length === 0, 'a failed send marks nothing (next hour tries again)');
resendStatus = 200;
const before = SENT.length;
r = await A.runOwnerAlerts(db, 're_key', Object.assign({ dryRun: true }, OPTS));
ok(SENT.length === before && t.owner_alerts_sent.length === 0 && r.preview && /1 club report/.test(r.preview.subject), 'a dry run sends and marks nothing');
t = T(); delete t.owner_alerts_sent; db = fake(t);
r = await A.runOwnerAlerts(db, 're_key', OPTS);
ok(r.skipped && SENT.length === before && db.calls.length === 1, 'without the table: one read, nothing sent (no hourly repeats)');

// ---- REV-S04 (review 10 Dec): a listing told 61 days ago and still waiting is not told again, hour after hour
{
  const t2 = T(); t2.club_reports = [];
  t2.owner_alerts_sent.push({ kind: 'listing', ref: 'm1@2026-05-11T00:00:00Z', sent_at: new Date(now - 61 * 86400000).toISOString() });
  const db2 = fake(t2), n0 = SENT.length;
  let r2 = await A.runOwnerAlerts(db2, 're_key', OPTS);
  ok(r2.sent === 0 && SENT.length === n0, 'told 61 days ago: no email: ' + JSON.stringify(r2));
  r2 = await A.runOwnerAlerts(db2, 're_key', Object.assign({}, OPTS, { now: now + 3600000 }));
  ok(r2.sent === 0 && SENT.length === n0, 'and not the hour after either');
  // a new report in the same run as an old told listing: the report is told once and marked (the upsert skips the old row)
  t2.club_reports.push({ id: 'r9', club_name: 'Iron Temple', reason: 'spam', created_at: '2026-12-09T11:00:00Z' });
  t2.owner_alerts_sent[0].ref = 'stale';   // as if the told row were not found by this run
  t2.owner_alerts_sent.push({ kind: 'listing', ref: 'm1@2026-05-11T00:00:00Z', sent_at: new Date(now - 61 * 86400000).toISOString() });
  r2 = await A.runOwnerAlerts(db2, 're_key', OPTS);
  ok(r2.reports === 1 && r2.listings === 0 && t2.owner_alerts_sent.some(x => x.ref === 'r9'), 'the new report is told and marked: ' + JSON.stringify(r2));
  r2 = await A.runOwnerAlerts(db2, 're_key', OPTS);
  ok(r2.sent === 0, 'and not again');
}

// ---- 13 Dec: paid orders not delivered (program_sale_holds) are told once, first in the email, with what to do
{
  const t3 = T(); t3.club_reports = []; t3.marketplace_programs[0].status = 'published';
  t3.program_sale_holds = [{ id: 'h1', reason: 'no_account', amount_cents: 4999, created_at: '2026-12-09T09:00:00Z', provider: 'lemonsqueezy', marketplace_program_id: 'm2', resolved_at: null },
    { id: 'h0', reason: 'amount', amount_cents: 100, created_at: '2026-12-01T09:00:00Z', marketplace_program_id: 'm2', resolved_at: '2026-12-02T00:00:00Z' }];
  const db3 = fake(t3), n0 = SENT.length;
  let r3 = await A.runOwnerAlerts(db3, 're_key', OPTS);
  const m3 = SENT[SENT.length - 1];
  ok(r3.holds === 1 && SENT.length === n0 + 1 && m3.subject === 'POWALIFTA: 1 paid order not delivered', 'one open hold: told: ' + JSON.stringify([r3, m3 && m3.subject]));
  ok(/Live one, \$49\.99: no account has the email they paid with/.test(m3.text) && /Payouts/.test(m3.text) && !/\$1\.00/.test(m3.text), 'its listing, amount and what to do; the resolved one left out');
  ok(t3.owner_alerts_sent.some(x => x.kind === 'hold' && x.ref === 'h1'), 'marked as told');
  r3 = await A.runOwnerAlerts(db3, 're_key', OPTS);
  ok(r3.sent === 0 && SENT.length === n0 + 1, 'and not again');
}

// ---- referral rewards waiting (powa_referral_waiting, row 108): told once; without the function, nothing
{
  const t4 = T(); t4.club_reports = []; t4.marketplace_programs[0].status = 'published';
  const db4 = fake(t4), n0 = SENT.length;
  db4.rpc = async (name) => name === 'powa_referral_waiting' ? { data: [{ kind: 'reward', ref: 'c1', referrer_name: 'Sam <b>Ellis</b>', detail: '3 months of Pro', since: '2026-12-12T10:00:00Z' },
    { kind: 'referral', ref: 'f1', referrer_name: 'Jo', detail: 'looks qualified: Ana' }], error: null } : { data: null, error: { message: 'no' } };
  let r4 = await A.runOwnerAlerts(db4, 're_key', OPTS);
  const m4 = SENT[SENT.length - 1];
  ok(r4.referrals === 2 && SENT.length === n0 + 1 && /a referral reward is waiting for review/.test(m4.subject), 'the reward and the referral: one email: ' + JSON.stringify([r4, m4 && m4.subject]));
  ok(/Sam &lt;b&gt;Ellis&lt;\/b&gt;: 3 months of Pro/.test(m4.html) && /Jo: looks qualified: Ana/.test(m4.text), 'named and escaped');
  ok(t4.owner_alerts_sent.some(x => x.kind === 'reward' && x.ref === 'c1') && t4.owner_alerts_sent.some(x => x.kind === 'referral' && x.ref === 'f1'), 'marked by their kinds');
  r4 = await A.runOwnerAlerts(db4, 're_key', OPTS);
  ok(r4.sent === 0 && SENT.length === n0 + 1, 'and not again');
  const db5 = fake(T()); db5.rpc = async () => ({ data: null, error: { message: 'Could not find the function public.powa_referral_waiting' } });
  ok((await A.runOwnerAlerts(db5, 're_key', OPTS)).referrals === 0, 'before row 108: none, and the rest still goes');
}

// ---- the migration, in PGlite
if (await maybePGlite('owner-alerts', 'the SQL part (the migration in PGlite)')) {
  const { world, run, as, statusRow, read } = await import('./sql-world.mjs');
  const pg = await world();
  ok(await statusRow(pg, 71) === false, 'row 71 false before');
  const e1 = await run(pg, read('sql/migration-owner-alerts-2026-12-09.sql')), e2 = await run(pg, read('sql/migration-owner-alerts-2026-12-09.sql'));
  ok(!e1 && !e2 && await statusRow(pg, 71) === true, 'it runs twice; row 71 true: ' + (e1 || e2 || 'ok'));
  const u = await as(pg, '0000000a-0000-4000-8000-000000000001', `select * from public.owner_alerts_sent`);
  const s = await as(pg, 'service', `insert into public.owner_alerts_sent (kind, ref) values ('report', 'r1') returning kind`);
  ok(u.err && !s.err, 'signed-in users can\'t read it; the service role writes: ' + (u.err || 'read') + ' / ' + (s.err || 'ok'));
}

console.log(`\nowner-alerts: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));
