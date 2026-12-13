// The two Lemon Squeezy webhooks (supabase/functions/ls-webhook, ls-marketplace-webhook) under Node, no Deno and no
// network: Deno.env / Deno.serve are stubbed and the esm.sh supabase client is an in-memory fake with the tables'
// unique keys (program_sales.ls_event_id and ls_order_id). Then the real handlers run with bodies signed as Lemon
// Squeezy signs them (HMAC-SHA256 hex of the raw body, X-Signature): a good and a bad signature, every event type each
// handles, test mode, who the payment belongs to, the one-biller rules, stale and replayed events, idempotency on
// ls_event_id and ls_order_id, the price and variant checks, and the refund path. 9 Dec 2026 audit (PAY).
// Run: node test/payment-webhooks.test.mjs
import { registerHooks } from 'node:module';
import crypto from 'node:crypto';

const LOGS = [];
console.warn = (...a) => LOGS.push(a.join(' '));
console.error = (...a) => LOGS.push(a.join(' '));
const _log = console.log;
console.log = (...a) => { if (/^LS webhook fired/.test(String(a[0]))) LOGS.push(a.join(' ')); else _log(...a); };

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; _log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

const FAKE_SUPABASE = `
const UNIQUE = { program_sales: ['ls_event_id', 'ls_order_id'], program_sale_holds: ['ls_order_id'] };
class Q {
  constructor(W, t) { this.W = W; this.t = t; this.f = []; this.op = 'select'; this.lim = null; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  eq(c, v) { this.f.push(r => r[c] === v); return this; }
  is(c, v) { this.f.push(r => (r[c] === undefined ? null : r[c]) === v); return this; }
  ilike(c, v) { const want = String(v).replace(/\\\\(.)/g, '$1').toLowerCase(); this.f.push(r => String(r[c] || '').toLowerCase() === want); return this; }
  limit(n) { this.lim = n; return this; }
  update(p) { this.op = 'update'; this.patch = p; return this; }
  insert(p) { this.op = 'insert'; this.patch = p; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
  run() {
    const W = globalThis.__W;
    W.calls.push(this.t + ':' + this.op);
    if (W.down === this.t || (W.missing || []).includes(this.t)) return W.down === this.t ? { data: null, error: { message: 'connection refused' } } : { data: null, error: { message: 'relation "public.' + this.t + '" does not exist' } };
    if (false) return { data: null, error: { message: 'connection refused' } };
    // A database the newest migration hasn't reached: writing a column it doesn't have fails as PostgREST says it.
    const gone = (this.op === 'insert' || this.op === 'update') && (W.noCols || []).find(k => this.patch && k in this.patch);
    if (gone) return { data: null, error: { message: "Could not find the '" + gone + "' column of '" + this.t + "' in the schema cache" } };
    const rows = W.db[this.t] || (W.db[this.t] = []);
    if (this.op === 'insert') {
      for (const k of UNIQUE[this.t] || []) if (rows.some(r => r[k] === this.patch[k])) return { data: null, error: { message: 'duplicate key value violates unique constraint "' + this.t + '_' + k + '_key"' } };
      const r = Object.assign({ id: this.t + '-' + (rows.length + 1) }, this.patch); rows.push(r);
      return { data: this.ret ? [{ id: r.id }] : null, error: null };
    }
    const hit = rows.filter(r => this.f.every(fn => fn(r)));
    if (this.op === 'update') { hit.forEach(r => Object.assign(r, this.patch)); return { data: this.ret ? hit.map(r => ({ id: r.id })) : null, error: null }; }
    const out = JSON.parse(JSON.stringify(this.lim ? hit.slice(0, this.lim) : hit));
    return { data: out, error: null };
  }
}
export function createClient() { return { from: t => new Q(globalThis.__W, t), auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } }; }`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('https://esm.sh/@supabase/supabase-js')) return { url: 'data:text/javascript,' + encodeURIComponent(FAKE_SUPABASE), shortCircuit: true };
    return next(specifier, context);
  }
});
const SECRET = 'whsec_test_secret';
const ENV = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', LEMON_SQUEEZY_WEBHOOK_SECRET: SECRET };
let handler = null;
globalThis.Deno = { env: { get: k => ENV[k] }, serve: h => { handler = h; } };
await import('../supabase/functions/ls-webhook/index.ts');
const SUB = handler;
await import('../supabase/functions/ls-marketplace-webhook/index.ts');
const MKT = handler;
ok(SUB && MKT && SUB !== MKT, 'both handlers registered');

const sign = (raw, secret) => crypto.createHmac('sha256', secret || SECRET).update(raw).digest('hex');
async function post(h, body, o) {
  o = o || {};
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const headers = { 'content-type': 'application/json' };
  if (o.sig !== null) headers['X-Signature'] = o.sig || sign(raw);
  const res = await h(new Request('https://fn.test/x', { method: o.method || 'POST', headers, body: o.method === 'GET' ? undefined : raw }));
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, body: j };
}

const SAM = 'c0000000-0000-4000-8000-0000000000c1', ANA = 'c0000000-0000-4000-8000-0000000000c2', LIFTER = 'a0000000-0000-4000-8000-0000000000a1';
function world(o) {
  o = o || {};
  const W = { calls: [], down: o.down || null, noCols: o.noCols || null, missing: o.missing || null, db: {
    profiles: [
      Object.assign({ id: SAM, email: 'sam@coach.test', subscription_tier: 'free', subscription_status: 'inactive', subscription_updated_at: null, ls_subscription_id: null,
        ls_customer_id: null, apple_original_transaction_id: null, billing_provider: null, subscription_period_end: null }, o.sam || {}),
      { id: ANA, email: 'ana@coach.test', subscription_tier: 'free', subscription_status: 'inactive', subscription_updated_at: null, ls_subscription_id: null, apple_original_transaction_id: null, billing_provider: null, subscription_period_end: null },
      { id: LIFTER, email: 'lifter@lift.test' }],
    marketplace_programs: [Object.assign({ id: 'mp1', coach_id: SAM, price_cents: 7900, ls_variant_id: '555', sold_count: 2, status: 'published' }, o.mp || {})],
    program_sales: (o.sales || []).slice(),
  } };
  globalThis.__W = W;
  return W;
}
const sam = W => W.db.profiles.find(p => p.id === SAM);
function subEvent(event, attrs, meta) {
  return { meta: Object.assign({ event_name: event, custom_data: { user_id: SAM } }, meta || {}),
    data: { id: 'sub-1', attributes: Object.assign({ user_email: 'sam@coach.test', customer_id: 99, variant_name: 'Pro', product_name: 'POWALIFTA Coach Plan',
      status: 'active', renews_at: '2027-01-09T00:00:00Z', ends_at: null, updated_at: '2026-12-09T10:00:00Z', first_subscription_item: { price: 4999 } }, attrs || {}) } };
}

// ================================================================ ls-webhook (coach plans)
await t('ls-webhook: only POST; no secret is a 500; a missing or wrong signature is a 401 that writes nothing', async () => {
  const W = world();
  eq((await post(SUB, {}, { method: 'GET' })).status, 405);
  const body = subEvent('subscription_created');
  eq((await post(SUB, body, { sig: null })).status, 401);
  eq((await post(SUB, body, { sig: sign(JSON.stringify(body), 'another-secret') })).status, 401);
  eq((await post(SUB, body, { sig: 'zz' })).status, 401);
  const raw = JSON.stringify(body);
  eq((await post(SUB, raw.replace('"Pro"', '"Premium"'), { sig: sign(raw) })).status, 401, 'a body changed after signing');
  eq(W.calls, [], 'no read, no write'); eq(sam(W).subscription_tier, 'free');
  const r = await post(SUB, body, { sig: sign(raw) });
  eq(r.status, 200, 'the same body with its own signature goes through');
  delete ENV.LEMON_SQUEEZY_WEBHOOK_SECRET;
  try { eq((await post(SUB, body)).status, 500); } finally { ENV.LEMON_SQUEEZY_WEBHOOK_SECRET = SECRET; }
  const bad = 'not json';
  eq((await post(SUB, bad, { sig: sign(bad) })).status, 400);
});
await t('ls-webhook: subscription_created gives the plan to the account whose email signed the checkout', async () => {
  const W = world();
  const r = await post(SUB, subEvent('subscription_created'));
  eq(r.status, 200); eq(r.body, { success: true, tier: 'pro', event: 'subscription_created' });
  const p = sam(W);
  eq([p.subscription_tier, p.subscription_status, p.ls_subscription_id, p.ls_customer_id, p.billing_provider, p.subscription_period_end, p.subscription_updated_at],
    ['pro', 'active', 'sub-1', '99', 'ls', '2027-01-09T00:00:00.000Z', '2026-12-09T10:00:00.000Z']);
  ok(!LOGS.some(l => /sam@coach\.test/.test(l)), 'no email in the logs');
});
await t('ls-webhook D9: the plan follows the signed-in account id, whatever email was typed at checkout', async () => {
  // Ana is signed in (her id rides the link) and types Sam's address: Ana paid, Ana gets the plan, Sam is untouched.
  const W = world();
  const r = await post(SUB, subEvent('subscription_created', {}, { custom_data: { user_id: ANA } }));
  eq(r.status, 200); eq(W.db.profiles.find(p => p.id === ANA).subscription_tier, 'pro', 'the signed-in account');
  eq(sam(W).subscription_tier, 'free', 'not the account that owns the typed email');
  ok(LOGS.some(l => /checkout email differs/.test(l)), 'the mismatch is logged');
  ok(!LOGS.some(l => /ana@coach\.test|sam@coach\.test/.test(l)), 'no address in the logs');
  // PAY-09: Sam types an address no account has: before D9 a 404 and no plan; now Sam gets it.
  const W2 = world();
  eq((await post(SUB, subEvent('subscription_created', { user_email: 'nobody@else.test' }, { custom_data: { user_id: SAM } }))).status, 200, 'another email still finds the account');
  eq(sam(W2).subscription_tier, 'pro'); eq(sam(W2).ls_subscription_id, 'sub-1');
  // The renewal later carries the typed email: found by the subscription on file.
  eq((await post(SUB, subEvent('subscription_updated', { user_email: 'nobody@else.test', variant_name: 'Premium', updated_at: '2026-12-10T10:00:00Z' }, { custom_data: {} }))).status, 200);
  eq(sam(W2).subscription_tier, 'premium', 'a renewal finds the coach by the subscription');
  // An id that is no account: no fallback to the typed email (it may be someone else's).
  const W3 = world();
  eq((await post(SUB, subEvent('subscription_created', {}, { custom_data: { user_id: 'c0000000-0000-4000-8000-0000000000ff' } }))).status, 404);
  eq(sam(W3).subscription_tier, 'free', 'the owner of the typed email gets nothing');
  // A link without an id (an old one) still matches by email; a malformed id counts as none.
  const W4 = world();
  eq((await post(SUB, subEvent('subscription_created', {}, { custom_data: { user_id: 'not-a-uuid' } }))).status, 200); eq(sam(W4).subscription_tier, 'pro');
  // One biller still holds: an Apple-billed coach is not moved by a web checkout carrying their id.
  const W5 = world({ sam: { subscription_tier: 'pro', subscription_status: 'active', apple_original_transaction_id: 't1', billing_provider: 'apple', subscription_period_end: '2099-01-01T00:00:00Z' } });
  eq((await post(SUB, subEvent('subscription_created', { user_email: 'nobody@else.test', variant_name: 'Basic' }))).body.reason, 'apple billing'); eq(sam(W5).subscription_tier, 'pro');
});
await t('ls-webhook: each event type', async () => {
  for (const [event, attrs, tier, provider, end] of [
    ['subscription_updated', { variant_name: 'Premium' }, 'premium', 'ls', '2027-01-09T00:00:00.000Z'],
    ['subscription_resumed', { variant_name: 'Basic' }, 'basic', 'ls', '2027-01-09T00:00:00.000Z'],
    ['subscription_unpaused', {}, 'pro', 'ls', '2027-01-09T00:00:00.000Z'],
    ['subscription_cancelled', { status: 'cancelled', ends_at: '2026-12-31T00:00:00Z' }, 'pro', 'ls', '2026-12-31T00:00:00.000Z'],
    ['subscription_updated', { status: 'past_due' }, 'pro', 'ls', '2027-01-09T00:00:00.000Z'],
    ['subscription_updated', { status: 'expired', ends_at: '2026-12-01T00:00:00Z' }, 'free', null, '2026-12-01T00:00:00.000Z'],
    ['subscription_updated', { status: 'unpaid' }, 'free', null, '2027-01-09T00:00:00.000Z'],
    ['subscription_updated', { status: 'paused', pause: { mode: 'void' } }, 'free', null, '2027-01-09T00:00:00.000Z'],
    ['subscription_updated', { status: 'paused', pause: { mode: 'free' } }, 'pro', 'ls', '2027-01-09T00:00:00.000Z'],
    ['subscription_expired', { status: 'expired', ends_at: '2026-12-02T00:00:00Z' }, 'free', null, '2026-12-02T00:00:00.000Z'],
  ]) {
    const W = world({ sam: { subscription_tier: 'pro', subscription_status: 'active', ls_subscription_id: 'sub-1', billing_provider: 'ls' } });
    const r = await post(SUB, subEvent(event, attrs));
    const p = sam(W);
    eq([r.status, p.subscription_tier, p.billing_provider, p.subscription_period_end], [200, tier, provider, end], event + ' ' + JSON.stringify(attrs));
  }
  for (const event of ['order_created', 'subscription_payment_success', 'license_key_created']) {
    const W = world();
    const r = await post(SUB, subEvent(event));
    eq([r.status, r.body.ignored], [200, event]); eq(W.calls, [], event + ' reads nothing');
  }
  const W = world();
  eq((await post(SUB, { meta: { event_name: 'subscription_created' } })).status, 400, 'no data');
  eq((await post(SUB, subEvent('subscription_created', { variant_name: 'Coach Program', product_name: 'Thing', first_subscription_item: { price: 0 } }))).body.reason, 'no tier match', '"Program" is not "Pro"');
  eq(sam(W).subscription_tier, 'free');
});
await t('ls-webhook: test-mode events count only with LS_ALLOW_TEST=1 and a listed buyer', async () => {
  let W = world();
  eq((await post(SUB, subEvent('subscription_created', {}, { test_mode: true }))).body, { ignored: 'subscription_created', reason: 'test_mode' });
  eq(sam(W).subscription_tier, 'free');
  ENV.LS_ALLOW_TEST = '1'; ENV.LS_TEST_EMAILS = 'other@x.test';
  try {
    eq((await post(SUB, subEvent('subscription_created', {}, { test_mode: true }))).body.reason, 'test_mode', 'not on the list');
    ENV.LS_TEST_EMAILS = 'other@x.test, SAM@coach.test';
    W = world();
    eq((await post(SUB, subEvent('subscription_created', {}, { test_mode: true }))).status, 200); eq(sam(W).subscription_tier, 'pro');
  } finally { delete ENV.LS_ALLOW_TEST; delete ENV.LS_TEST_EMAILS; }
});
await t('ls-webhook: stale and replayed events; one biller; another subscription can\'t push a paid one aside', async () => {
  let W = world({ sam: { subscription_tier: 'premium', subscription_status: 'active', ls_subscription_id: 'sub-1', billing_provider: 'ls', subscription_updated_at: '2026-12-09T12:00:00Z' } });
  eq((await post(SUB, subEvent('subscription_updated', { variant_name: 'Basic', updated_at: '2026-12-09T11:00:00Z' }))).body.reason, 'stale event');
  eq(sam(W).subscription_tier, 'premium');
  W = world();
  const ev = subEvent('subscription_created');
  await post(SUB, ev); const first = JSON.stringify(sam(W));
  eq((await post(SUB, ev)).status, 200); eq(JSON.stringify(sam(W)), first, 'the same event twice leaves the same row');
  W = world({ sam: { subscription_tier: 'pro', subscription_status: 'active', apple_original_transaction_id: 't1', billing_provider: 'apple', subscription_period_end: '2099-01-01T00:00:00Z' } });
  eq((await post(SUB, subEvent('subscription_created', { variant_name: 'Basic' }))).body.reason, 'apple billing'); eq(sam(W).subscription_tier, 'pro');
  W = world({ sam: { subscription_tier: 'premium', subscription_status: 'active', ls_subscription_id: 'sub-0', billing_provider: 'ls' } });
  eq((await post(SUB, subEvent('subscription_created', { variant_name: 'Basic' }))).body.reason, 'other subscription'); eq(sam(W).ls_subscription_id, 'sub-0');
  W = world({ sam: { subscription_tier: 'free', subscription_status: 'expired', ls_subscription_id: 'sub-0', billing_provider: null } });
  eq((await post(SUB, subEvent('subscription_created'))).status, 200, 'an ended one is replaced'); eq(sam(W).ls_subscription_id, 'sub-1');
  W = world({ down: 'profiles' });
  eq((await post(SUB, subEvent('subscription_created'))).status, 500, 'a database error is a 500 (Lemon Squeezy retries)');
});

// ================================================================ ls-marketplace-webhook (program sales)
function order(event, o) {
  o = o || {};
  return { meta: Object.assign({ event_name: event, event_id: o.eventId || 'evt-1', custom_data: o.custom === undefined ? { user_id: LIFTER, marketplace_program_id: 'mp1' } : o.custom }, o.meta || {}),
    data: { id: 'orderId' in o ? o.orderId : 'ord-1', attributes: Object.assign({ status: 'paid', user_email: 'lifter@lift.test', subtotal_usd: 7900, discount_total_usd: 0, total: 9480,
      first_order_item: { variant_id: 555 } }, o.attrs || {}) } };
}
const prog = W => W.db.marketplace_programs[0];
await t('marketplace: signature good and bad', async () => {
  const W = world();
  eq((await post(MKT, order('order_created'), { sig: null })).status, 401);
  eq((await post(MKT, order('order_created'), { sig: sign('x') })).status, 401);
  eq(W.calls, []);
  eq((await post(MKT, {}, { method: 'GET' })).status, 405);
  eq((await post(MKT, order('order_created'))).status, 200);
});
await t('marketplace: a paid order records one sale, 80/20 on the pre-tax amount, and counts it once', async () => {
  const W = world();
  const r = await post(MKT, order('order_created'));
  eq(r.status, 200); eq([r.body.amount_cents, r.body.coach_payout_cents, r.body.platform_fee_cents, r.body.buyer_id], [7900, 6320, 1580, LIFTER]);
  const s = W.db.program_sales[0];
  eq([s.coach_id, s.buyer_id, s.payout_status, s.ls_order_id, s.ls_event_id], [SAM, LIFTER, 'pending', 'ord-1', 'evt-1']);
  eq(prog(W).sold_count, 3);
  // idempotency: the same event again (ls_event_id), and the same order under another event id (ls_order_id)
  eq((await post(MKT, order('order_created'))).body.duplicate, true);
  eq((await post(MKT, order('order_created', { eventId: 'evt-2' }))).body, { duplicate: true, sale_id: W.db.program_sales[0].id }, 'the same order under another event id');
  eq(W.db.program_sales.length, 1); eq(prog(W).sold_count, 3, 'counted once');
  const W2 = world();
  eq((await post(MKT, order('order_created', { attrs: { discount_total_usd: 1000 } }))).body.amount_cents, 6900, 'after a discount');
  eq(prog(W2).sold_count, 3);
});
await t('marketplace: what doesn\'t make a sale (and a paid one is held, never dropped)', async () => {
  let W = world();
  eq((await post(MKT, order('order_created', { attrs: { status: 'pending' } }))).body.reason, 'not paid');
  let r = await post(MKT, order('order_created', { attrs: { first_order_item: { variant_id: 999 } } }));
  eq([r.status, r.body.held], [200, true], 'another variant: held, 200 (no pointless retries)');
  r = await post(MKT, order('order_created', { orderId: 'ord-2', attrs: { subtotal_usd: 100 } }));
  eq([r.status, r.body.held], [200, true], 'below the price: held');
  eq((await post(MKT, order('order_created', { custom: {} , attrs: { first_order_item: { variant_id: 777 } } }))).body.reason, 'not a marketplace order', 'a coach-plan order (a variant on no listing)');
  r = await post(MKT, order('order_created', { orderId: 'ord-3', custom: { user_id: LIFTER, marketplace_program_id: 'nope' } }));
  eq([r.status, r.body.held], [200, true], 'a listing that is gone: held');
  r = await post(MKT, order('order_created', { orderId: 'ord-4', attrs: { user_email: 'stranger@x.test' } }));
  eq([r.status, r.body.held, r.body.reason], [200, true, 'buyer not found'], 'no account with the checkout email: held, 200');
  eq((await post(MKT, order('order_created', { meta: { test_mode: true } }))).body.reason, 'test_mode');
  for (const e of ['subscription_created', 'order_updated']) eq((await post(MKT, order(e))).body.ignored, e);
  eq(W.db.program_sales.length, 0); eq(prog(W).sold_count, 2);
  eq(W.db.program_sale_holds.map(h => h.reason), ['variant', 'amount', 'no_listing', 'no_account'], 'each one kept for the admin');
  ok(W.db.client_errors.length === 4 && W.db.client_errors.every(l => /was not delivered/.test(l.msg)), 'and in the error log with what to do');
  // the user id in the URL is not trusted over the signed email
  W = world();
  r = await post(MKT, order('order_created', { custom: { user_id: SAM, marketplace_program_id: 'mp1' } }));
  eq(r.body.buyer_id, LIFTER, 'the payer, not the id in the URL');
});
await t('marketplace: a refund voids the sale once and takes it off the count; an unknown order is acknowledged', async () => {
  const W = world();
  await post(MKT, order('order_created'));
  const r = await post(MKT, order('order_refunded', { eventId: 'evt-r', custom: {} }));
  eq(r.status, 200); eq(r.body.voided_sale_id, W.db.program_sales[0].id);
  eq(W.db.program_sales[0].payout_status, 'cancelled'); eq(prog(W).sold_count, 2);
  eq((await post(MKT, order('order_refunded', { eventId: 'evt-r2', custom: {} }))).body.alreadyVoided, true);
  eq(prog(W).sold_count, 2, 'not taken off twice');
  eq((await post(MKT, order('order_refunded', { orderId: 'ord-x', custom: {} }))).body.note, 'no matching sale on file');
  eq((await post(MKT, order('order_refunded', { orderId: '', custom: {} }))).status, 400);
  const W2 = world({ sales: [{ id: 's9', marketplace_program_id: 'mp1', payout_status: 'pending', ls_order_id: 'ord-9', ls_event_id: 'e9' }] });
  W2.db.marketplace_programs[0].sold_count = 0;
  await post(MKT, order('order_refunded', { orderId: 'ord-9', custom: {} }));
  eq(prog(W2).sold_count, 0, 'never below zero');
});

// ================================================================ Train like (TLX-02)
const MKTMOD = await import('../supabase/functions/ls-marketplace-webhook/index.ts');
const TL = '11100000-0000-4000-8000-000000000001';
await t('marketplace: the split, coach and platform (pure)', async () => {
  eq(MKTMOD.saleSplit(7900, { seller: 'coach' }), { seller: 'coach', featuredLifterId: null, platformFeeCents: 1580, coachPayoutCents: 6320, lifterPayoutCents: 0 });
  eq(MKTMOD.saleSplit(7900, {}), { seller: 'coach', featuredLifterId: null, platformFeeCents: 1580, coachPayoutCents: 6320, lifterPayoutCents: 0 }, 'before the migration (no seller)');
  eq(MKTMOD.saleSplit(4900, { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: 20 }), { seller: 'platform', featuredLifterId: TL, platformFeeCents: 3920, coachPayoutCents: 0, lifterPayoutCents: 980 });
  eq(MKTMOD.saleSplit(4900, { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: 80 }).lifterPayoutCents, 3920, 'the owner types 80: 80');
  eq(MKTMOD.saleSplit(4999, { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: '33.3' }).lifterPayoutCents, 1665, 'a numeric string from Postgres, rounded to the cent');
  eq(MKTMOD.saleSplit(4900, { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: 0 }).lifterPayoutCents, 0, '0 is a share');
  for (const bad of [null, undefined, '', -1, 101, 'x']) eq(MKTMOD.saleSplit(4900, { seller: 'platform', lifter_share_pct: bad }), null, 'no valid share: ' + bad);
});
await t('marketplace: the listing must be on sale and its checkout checked (pure)', async () => {
  const R = MKTMOD.checkoutRefusal;
  eq(R({ status: 'published', price_cents: 7900 }, false), null, 'before the checkout-check migration only the status counts');
  eq(R({ status: 'unpublished', price_cents: 7900 }, false), 'listing not on sale');
  eq(R({ status: 'pending_review', price_cents: 7900 }, false), 'listing not on sale');
  eq(R({ status: 'published', price_cents: 7900, ls_test_mode: false, ls_price_cents: 7900 }, false), null, 'checked live at its price');
  eq(R({ status: 'published', price_cents: 7900, ls_test_mode: null, ls_price_cents: null }, false), 'checkout not checked live');
  eq(R({ status: 'published', price_cents: 7900, ls_test_mode: true, ls_price_cents: 7900 }, false), 'checkout not checked live', 'a live order on a test checkout');
  eq(R({ status: 'published', price_cents: 7900, ls_test_mode: true, ls_price_cents: 7900 }, true), null, 'a tester\'s test order on a test checkout');
  eq(R({ status: 'published', price_cents: 7900, ls_test_mode: false, ls_price_cents: 7999 }, false), 'checkout price differs from the listing');
});
await t('marketplace: an order for a listing not on sale makes no sale, answers 200 and tells the owner', async () => {
  for (const mp of [{ status: 'unpublished' }, { ls_test_mode: true, ls_price_cents: 7900 }, { ls_test_mode: false, ls_price_cents: 7999 }]) {
    const W = world({ mp });
    const r = await post(MKT, order('order_created'));
    eq(r.status, 200, JSON.stringify(mp)); ok(r.body.reason, 'a reason: ' + JSON.stringify(r.body));
    eq(W.db.program_sales.length, 0, 'no sale'); eq(prog(W).sold_count, 2, 'not counted');
    const log = (W.db.client_errors || [])[0];
    ok(log && log.kind === 'mkt-refused' && /ord-1/.test(log.msg) && /mp1/.test(log.msg), 'a line for the owner: ' + JSON.stringify(log));
  }
  const W = world({ mp: { ls_test_mode: false, ls_price_cents: 7900 } });
  eq((await post(MKT, order('order_created'))).body.coach_payout_cents, 6320, 'checked live: sold as before');
  eq(W.db.program_sales.length, 1);
  ok(!('seller' in W.db.program_sales[0]), 'a coach sale writes exactly the columns it did before');
});
await t('marketplace: a platform sale pays the lifter their share and no coach', async () => {
  const W = world({ mp: { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: 25 } });
  const r = await post(MKT, order('order_created'));
  eq(r.status, 200); eq([r.body.amount_cents, r.body.coach_payout_cents, r.body.lifter_payout_cents, r.body.platform_fee_cents], [7900, 0, 1975, 5925]);
  const s = W.db.program_sales[0];
  eq([s.seller, s.featured_lifter_id, s.lifter_payout_cents, s.coach_payout_cents, s.payout_status], ['platform', TL, 1975, 0, 'pending']);
  eq(prog(W).sold_count, 3);
  // a refund voids it the same way
  await post(MKT, order('order_refunded', { eventId: 'evt-r', custom: {} }));
  eq(W.db.program_sales[0].payout_status, 'cancelled');
  const W2 = world({ mp: { seller: 'platform', featured_lifter_id: TL, lifter_share_pct: null } });
  const r2 = await post(MKT, order('order_created'));
  eq([r2.status, r2.body.reason], [200, 'platform listing has no lifter share']); eq(W2.db.program_sales.length, 0);
});

// ================================================================ review 10 Dec (REV-S07, REV-S08)
await t('REV-S07: a tester\'s test-mode order is marked test: the program is theirs, nobody is owed, not counted as a sale', async () => {
  ENV.LS_ALLOW_TEST = '1'; ENV.LS_TEST_EMAILS = 'lifter@lift.test';
  try {
    let W = world({ mp: { ls_test_mode: true, ls_price_cents: 7900 } });
    const r = await post(MKT, order('order_created', { meta: { test_mode: true } }));
    eq(r.status, 200); eq(r.body.test_mode, true);
    const s = W.db.program_sales[0];
    eq([s.test_mode, s.payout_status, s.buyer_id], [true, 'pending', LIFTER], 'the buyer owns it (not cancelled), marked test');
    eq(prog(W).sold_count, 2, 'sold_count not raised');
    // the refund of a test sale doesn't take one off the public count either
    await post(MKT, order('order_refunded', { eventId: 'evt-r', custom: {}, meta: { test_mode: true } }));
    eq([W.db.program_sales[0].payout_status, prog(W).sold_count], ['cancelled', 2]);
    // before the migration (no test_mode column): recorded as before, a line tells the owner not to pay it
    W = world({ mp: { ls_test_mode: true, ls_price_cents: 7900 }, noCols: ['test_mode', 'refunded_at'] });
    const r2 = await post(MKT, order('order_created', { meta: { test_mode: true } }));
    eq(r2.status, 200); eq(W.db.program_sales.length, 1); ok(!('test_mode' in W.db.program_sales[0]), 'written without the column');
    const log = (W.db.client_errors || []).find(x => x.kind === 'mkt-test-sale');
    ok(log && /do not pay it out/.test(log.msg) && /ord-1/.test(log.msg), 'the owner is told: ' + JSON.stringify(W.db.client_errors));
    eq(prog(W).sold_count, 2, 'not counted');
  } finally { delete ENV.LS_ALLOW_TEST; delete ENV.LS_TEST_EMAILS; }
  // a live order is written exactly as before (no test_mode key)
  const W3 = world({ mp: { ls_test_mode: false, ls_price_cents: 7900 } });
  await post(MKT, order('order_created'));
  ok(!('test_mode' in W3.db.program_sales[0]), 'live sale unchanged'); eq(prog(W3).sold_count, 3);
});
await t('REV-S08: a refund after the payout keeps that it was paid, says when, and tells the owner to recover it', async () => {
  const PAID = { id: 's7', marketplace_program_id: 'mp1', payout_status: 'paid', paid_at: '2026-12-01T10:00:00Z', coach_payout_cents: 6320, ls_order_id: 'ord-7', ls_event_id: 'e7' };
  let W = world({ sales: [Object.assign({}, PAID)] });
  const r = await post(MKT, order('order_refunded', { orderId: 'ord-7', custom: {} }));
  eq([r.status, r.body.refundedAfterPayout], [200, true]);
  const s = W.db.program_sales[0];
  eq([s.payout_status, s.paid_at], ['cancelled', '2026-12-01T10:00:00Z'], 'cancelled (no longer owned), paid_at kept');
  ok(s.refunded_at, 'refunded_at set');
  const log = (W.db.client_errors || []).find(x => x.kind === 'mkt-refund-after-payout');
  ok(log && /\$63\.20/.test(log.msg) && /coach/.test(log.msg), 'the owner is told what to recover: ' + JSON.stringify(log));
  // before the migration (no refunded_at): still voided, paid_at kept
  W = world({ sales: [Object.assign({}, PAID)], noCols: ['test_mode', 'refunded_at'] });
  eq((await post(MKT, order('order_refunded', { orderId: 'ord-7', custom: {} }))).status, 200);
  eq([W.db.program_sales[0].payout_status, W.db.program_sales[0].paid_at], ['cancelled', '2026-12-01T10:00:00Z']);
  // a refund before any payout: no recovery line
  W = world({ sales: [Object.assign({}, PAID, { payout_status: 'pending', paid_at: null })] });
  const r3 = await post(MKT, order('order_refunded', { orderId: 'ord-7', custom: {} }));
  ok(!r3.body.refundedAfterPayout && !(W.db.client_errors || []).length, 'nothing to recover');
});


// ================================================================ purchase safety (13 Dec): the program can't be lost
const TOK = 'f0000000-0000-4000-8000-0000000000f1';
const MAILS = [];
let resendDown = false;
const _fetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    if (resendDown) return new Response('{"message":"down"}', { status: 503 });
    MAILS.push(Object.assign(JSON.parse(init.body), { _idem: init.headers['Idempotency-Key'] }));
    return new Response('{"id":"em-' + MAILS.length + '"}', { status: 200 });
  }
  return _fetch(url, init);
};
const withMail = async (fn) => { ENV.RESEND_API_KEY = 're_test'; MAILS.length = 0; try { await fn(); } finally { delete ENV.RESEND_API_KEY; resendDown = false; } };
const tokenWorld = (o) => { const W = world(o); W.db.program_checkouts = [{ token: TOK, user_id: LIFTER, marketplace_program_id: 'mp1', created_at: new Date().toISOString(), used_at: null }]; W.db.program_sale_holds = []; return W; };

await t('safety: paid with ANOTHER email: the checkout token gives it to the account that tapped Buy, emailed to both addresses', async () => withMail(async () => {
  const W = tokenWorld();
  const r = await post(MKT, order('order_created', { custom: { checkout: TOK, user_id: LIFTER, marketplace_program_id: 'mp1' }, attrs: { user_email: 'work@else.test' } }));
  eq([r.status, r.body.buyer_id, r.body.email_sent], [200, LIFTER, true]);
  const s = W.db.program_sales[0];
  eq([s.buyer_id, s.checkout_email], [LIFTER, 'work@else.test'], 'the sale is the tapper\'s, the typed email kept');
  ok(W.db.program_checkouts[0].used_at, 'the token is marked used');
  eq(MAILS.length, 1); eq(MAILS[0].to, ['lifter@lift.test', 'work@else.test'], 'to the account and the checkout email');
  ok(/You bought/.test(MAILS[0].subject) && MAILS[0].text && MAILS[0]._idem === 'purchase-' + s.id, 'the purchase email, with a text part and an idempotency key');
}));
await t('safety: a forged token (another listing, unknown, too old) is ignored: the email rule decides', async () => {
  for (const tok of [{ marketplace_program_id: 'mp-other' }, { created_at: new Date(Date.now() - 8 * 86400000).toISOString() }]) {
    const W = tokenWorld(); Object.assign(W.db.program_checkouts[0], tok);
    const r = await post(MKT, order('order_created', { custom: { checkout: TOK, marketplace_program_id: 'mp1' }, attrs: { user_email: 'stranger@x.test' } }));
    eq([r.status, r.body.held, W.db.program_sales.length], [200, true, 0], 'not delivered on a bad token: ' + JSON.stringify(tok));
  }
  const W = tokenWorld();
  const r = await post(MKT, order('order_created', { custom: { checkout: 'not-a-uuid', marketplace_program_id: 'mp1' } }));
  eq(r.body.buyer_id, LIFTER, 'a junk token is ignored, the signed email still matches');
});
await t('safety: no account yet: held, the payer is emailed once how to get it; a retry sends nothing new', async () => withMail(async () => {
  const W = tokenWorld();
  const r = await post(MKT, order('order_created', { attrs: { user_email: 'new@lifter.test' }, custom: { marketplace_program_id: 'mp1' } }));
  eq([r.status, r.body.held], [200, true]);
  const h = W.db.program_sale_holds[0];
  eq([h.reason, h.checkout_email, h.marketplace_program_id, h.sale.coach_payout_cents, h.sale.ls_event_id], ['no_account', 'new@lifter.test', 'mp1', 6320, 'evt-1'], 'the sale is kept ready to deliver');
  eq(MAILS.length, 1); eq(MAILS[0].to, ['new@lifter.test']); ok(/One step left/.test(MAILS[0].subject) && /Sign up or log in with this same email/.test(MAILS[0].text), MAILS[0].subject);
  const r2 = await post(MKT, order('order_created', { eventId: 'evt-retry', attrs: { user_email: 'new@lifter.test' }, custom: { marketplace_program_id: 'mp1' } }));
  eq([r2.body.held, r2.body.duplicate], [true, true], 'Lemon Squeezy sends it again: the same hold');
  eq([W.db.program_sale_holds.length, MAILS.length], [1, 1], 'one hold, one email');
}));
await t('safety: the webhook twice, or late, or after a failed try: one sale, one email', async () => withMail(async () => {
  const W = tokenWorld();
  // the first delivery hits a database that is down: 500, so Lemon Squeezy retries
  W.down = 'program_sales';
  eq((await post(MKT, order('order_created'))).status, 500, 'a database error is a 500: retried');
  W.down = null;
  eq((await post(MKT, order('order_created'))).status, 200, 'the retry records it');
  eq((await post(MKT, order('order_created'))).body.duplicate, true);
  eq((await post(MKT, order('order_created', { eventId: 'evt-9' }))).body.duplicate, true);
  eq([W.db.program_sales.length, MAILS.length, prog(W).sold_count], [1, 1, 3], 'one sale, one email, counted once');
}));
await t('safety: Resend down at the sale: the claim is put back, and the next delivery sends it (once)', async () => withMail(async () => {
  const W = tokenWorld();
  resendDown = true;
  const r = await post(MKT, order('order_created'));
  eq([r.status, r.body.email_sent], [200, false], 'the sale is recorded even when the email fails');
  ok(W.db.program_sales[0].purchase_email_at == null, 'not marked as sent');
  resendDown = false;
  await post(MKT, order('order_created'));
  eq(MAILS.length, 1, 'the retry sends it'); ok(W.db.program_sales[0].purchase_email_at, 'now marked');
  await post(MKT, order('order_created'));
  eq(MAILS.length, 1, 'and never again');
}));
await t('safety: a refund sends no email; a refunded sale never gets one later', async () => withMail(async () => {
  const W = tokenWorld();
  resendDown = true; await post(MKT, order('order_created')); resendDown = false;
  await post(MKT, order('order_refunded', { eventId: 'evt-r', custom: {} }));
  await post(MKT, order('order_created'));
  eq(MAILS.length, 0, 'nothing for a refunded sale');
  eq(W.db.program_sales[0].payout_status, 'cancelled');
}));
await t('safety: the listing taken off sale after the buyer tapped Buy: still theirs (the token); without a token, held', async () => {
  let W = tokenWorld({ mp: { status: 'unpublished' } });
  let r = await post(MKT, order('order_created', { custom: { checkout: TOK, marketplace_program_id: 'mp1' } }));
  eq([r.status, r.body.success, W.db.program_sales.length], [200, true, 1], 'delivered: it was on sale when they tapped');
  W = tokenWorld({ mp: { status: 'unpublished', ls_test_mode: false, ls_price_cents: 9900 } });
  r = await post(MKT, order('order_created', { custom: { checkout: TOK, marketplace_program_id: 'mp1' } }));
  eq([r.body.held, W.db.program_sale_holds[0].reason], [true, 'checkout_check'], 'the checkout checks still apply');
  W = tokenWorld({ mp: { status: 'unpublished' } });
  r = await post(MKT, order('order_created'));
  eq([r.body.held, W.db.program_sale_holds[0].reason, W.db.program_sale_holds[0].buyer_id], [true, 'not_on_sale', LIFTER], 'no token: held with the buyer known, for the admin');
});
await t('safety: opened the Lemon Squeezy link directly (no custom data): matched to the listing by its variant', async () => {
  const W = tokenWorld();
  const r = await post(MKT, order('order_created', { custom: {} }));
  eq([r.status, r.body.program_id, r.body.buyer_id], [200, 'mp1', LIFTER]);
});
await t('safety: before the migration (no holds or tokens table): unmatched orders still answer 200 and reach the error log', async () => {
  const W = world({ missing: ['program_sale_holds', 'program_checkouts'] });
  const r = await post(MKT, order('order_created', { custom: { checkout: TOK, marketplace_program_id: 'mp1' }, attrs: { user_email: 'stranger@x.test' } }));
  eq([r.status, r.body.held, r.body.hold_id], [200, true, null]);
  ok(/Run migration-purchase-safety/.test(W.db.client_errors[0].msg), W.db.client_errors[0].msg);
  // and the purchase email still goes once with the first recording (no purchase_email_at column)
  await withMail(async () => {
    const W2 = world({ noCols: ['purchase_email_at'] });
    await post(MKT, order('order_created'));
    await post(MKT, order('order_created'));
    eq([W2.db.program_sales.length, MAILS.length], [1, 1], 'one email with the first recording only');
  });
});

_log('payment-webhooks: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
