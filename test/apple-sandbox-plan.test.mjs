// D8 (owner, 13 Dec 2026: "yes, for the review account only"): an Apple Sandbox purchase (TestFlight, App Review,
// Xcode: free) switches a coach plan on ONLY for an account listed in APPLE_SANDBOX_UIDS. Unset or empty = nobody
// (before 13 Dec an unset list let every account through). Each Sandbox grant is logged in apple_sandbox_grants so
// admin.html can mark the plan "Sandbox". Runs the real apple-iap coach path under Node with Deno stubbed, an in-memory
// supabase fake and a fake JWS check (Apple's certificate chain is NOT exercised here; see apple-programs.test.mjs).
// Run: node test/apple-sandbox-plan.test.mjs
import { registerHooks } from 'node:module';

const LOGS = [];
console.warn = (...a) => LOGS.push(a.join(' '));
console.error = (...a) => LOGS.push(a.join(' '));
const _log = console.log;
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; _log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };

const FAKE_JWS = `export async function verifyAppleJws(jws) {
  if (typeof jws !== 'string' || !jws.startsWith('fake.')) throw new Error('bad_header');
  return JSON.parse(Buffer.from(jws.slice(5), 'base64').toString('utf8'));
}`;
const FAKE_SUPABASE = `
class Q {
  constructor(W, t) { this.W = W; this.t = t; this.f = []; this.op = 'select'; this.lim = null; }
  select() { return this; }
  eq(c, v) { this.f.push([c, v]); return this; }
  or() { return this; }
  limit(n) { this.lim = n; return this; }
  update(p) { this.op = 'update'; this.patch = p; return this; }
  upsert(p, o) { this.op = 'upsert'; this.patch = p; this.key = o && o.onConflict; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
  run() {
    const W = this.W;
    W.calls.push(this.t + ':' + this.op);
    if (W.missing && W.missing.includes(this.t)) return { data: null, error: { code: '42P01', message: 'relation "' + this.t + '" does not exist' } };
    const rows = W.db[this.t] || (W.db[this.t] = []);
    if (this.op === 'upsert') { const i = rows.findIndex(r => r[this.key] === this.patch[this.key]); if (i >= 0) Object.assign(rows[i], this.patch); else rows.push(Object.assign({}, this.patch)); return { data: null, error: null }; }
    const hit = rows.filter(r => this.f.every(([c, v]) => r[c] === v));
    if (this.op === 'update') { hit.forEach(r => Object.assign(r, this.patch)); return { data: hit.map(r => ({ id: r.id })), error: null }; }
    return { data: JSON.parse(JSON.stringify(this.lim ? hit.slice(0, this.lim) : hit)), error: null };
  }
}
export function createClient(url, key, opts) {
  const W = globalThis.__W;
  const header = (opts && opts.global && opts.global.headers && opts.global.headers.Authorization) || '';
  return {
    auth: { async getUser() { const uid = W.tokens[String(header).replace(/^Bearer\\s+/i, '')]; return uid ? { data: { user: { id: uid, factors: [] } }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } }; } },
    from: (t) => new Q(W, t),
    async rpc() { return { data: null, error: { message: 'no limiter here' } }; }
  };
}`;
registerHooks({
  resolve(specifier, context, next) {
    if (/^npm:@supabase\/supabase-js/.test(specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(FAKE_SUPABASE), shortCircuit: true };
    if (/apple-jws\.ts$/.test(specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(FAKE_JWS), shortCircuit: true };
    return next(specifier, context);
  }
});
const ENV = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon' };
let handler = null;
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { handler = h; } };
await import('../supabase/functions/apple-iap/index.ts');
const IAP = handler;
const { sandboxAllowed } = await import('../supabase/functions/_shared/billing.ts');

const REVIEW = 'c0000000-0000-4000-8000-0000000000a1', TESTER = 'c0000000-0000-4000-8000-0000000000b2';
function world(o) {
  o = o || {};
  const coach = (id) => ({ id, user_type: 'coach', subscription_tier: 'free', subscription_status: 'inactive', ls_subscription_id: null, apple_original_transaction_id: null,
    subscription_updated_at: null, billing_provider: null, subscription_period_end: null });
  const W = { calls: [], missing: o.missing || null, tokens: { 'tok-review': REVIEW, 'tok-tester': TESTER }, db: { profiles: [coach(REVIEW), coach(TESTER)] } };
  globalThis.__W = W;
  return W;
}
const txn = (uid, o) => Object.assign({ bundleId: 'com.powalifta.app', productId: 'com.powalifta.app.coach.pro', type: 'Auto-Renewable Subscription', appAccountToken: uid,
  transactionId: '2000000900', originalTransactionId: '2000000900', environment: 'Sandbox', expiresDate: Date.now() + 3600e3, signedDate: Date.now() }, o || {});
const fake = (p) => 'fake.' + Buffer.from(JSON.stringify(p)).toString('base64');
async function buy(p, tok) {
  const res = await IAP(new Request('https://fn.test/apple-iap', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: JSON.stringify({ signedTransaction: fake(p) }) }));
  return { status: res.status, body: await res.json() };
}
const prof = (W, id) => W.db.profiles.find(p => p.id === id);

await t('sandboxAllowed: unset or empty = nobody; a listed id (any case, spaces) = yes; others = no', async () => {
  eq(sandboxAllowed(REVIEW, ''), false, 'empty');
  eq(sandboxAllowed(REVIEW, ' , ,'), false, 'only commas');
  eq(sandboxAllowed(REVIEW, ' ' + REVIEW.toUpperCase() + ' , other'), true);
  eq(sandboxAllowed(TESTER, REVIEW), false);
  delete ENV.APPLE_SANDBOX_UIDS;
  eq(sandboxAllowed(REVIEW), false, 'the secret not set at all');
});
await t('APPLE_SANDBOX_UIDS not set: a Sandbox purchase switches nobody\'s plan on', async () => {
  delete ENV.APPLE_SANDBOX_UIDS;
  const W = world();
  const r = await buy(txn(REVIEW), 'tok-review');
  eq([r.status, r.body], [200, { ok: false, reason: 'sandbox_not_allowed' }]);
  eq(prof(W, REVIEW).subscription_tier, 'free'); eq((W.db.apple_sandbox_grants || []).length, 0);
});
await t('the review account listed: its Sandbox purchase switches the plan on and is logged as Sandbox', async () => {
  ENV.APPLE_SANDBOX_UIDS = REVIEW;
  try {
    const W = world();
    const r = await buy(txn(REVIEW), 'tok-review');
    eq([r.status, r.body.ok, r.body.tier], [200, true, 'pro']);
    const p = prof(W, REVIEW);
    eq([p.subscription_tier, p.billing_provider, p.apple_original_transaction_id], ['pro', 'apple', '2000000900']);
    eq(W.db.apple_sandbox_grants.map(g => [g.original_transaction_id, g.user_id, g.product_id, g.environment]), [['2000000900', REVIEW, 'com.powalifta.app.coach.pro', 'Sandbox']]);
    // A renewal (same original transaction) logs the same row once.
    await buy(txn(REVIEW, { transactionId: '2000000901', signedDate: Date.now() + 1000 }), 'tok-review');
    eq(W.db.apple_sandbox_grants.length, 1);
    // Anyone else's Sandbox purchase still does nothing.
    const o = await buy(txn(TESTER), 'tok-tester');
    eq(o.body.reason, 'sandbox_not_allowed'); eq(prof(W, TESTER).subscription_tier, 'free');
  } finally { delete ENV.APPLE_SANDBOX_UIDS; }
});
await t('a real (Production) purchase is never logged as Sandbox, list or no list', async () => {
  const W = world();
  const r = await buy(txn(TESTER, { environment: 'Production', originalTransactionId: '7000000001' }), 'tok-tester');
  eq([r.body.ok, prof(W, TESTER).subscription_tier], [true, 'pro']); eq((W.db.apple_sandbox_grants || []).length, 0);
});
await t('the log table not there yet: the listed account still gets the plan (a warning, no failure)', async () => {
  ENV.APPLE_SANDBOX_UIDS = REVIEW;
  try {
    const W = world({ missing: ['apple_sandbox_grants'] });
    const r = await buy(txn(REVIEW), 'tok-review');
    eq([r.body.ok, prof(W, REVIEW).subscription_tier], [true, 'pro']);
    eq(LOGS.some(l => /sandbox grant not logged/.test(l)), true);
  } finally { delete ENV.APPLE_SANDBOX_UIDS; }
});

_log('apple-sandbox-plan: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
