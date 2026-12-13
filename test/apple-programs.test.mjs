// Marketplace programs bought in the iPhone app (13 Dec 2026): the server side under Node, no Deno and no network.
//   1. The pure money maths (supabase/functions/_shared/apple-programs.ts): Apple's cut first (30 % default, 15 % on the
//      Small Business Program, one setting), then the web's split of what is left; every sale's four parts add up to
//      the amount, in whole cents, for every price and rate tried; the USD amount from Apple's price; the refusals.
//   2. apple-iap's program path, run for real with Deno stubbed, the supabase client an in-memory fake (the two SQL
//      functions modelled as sql/migration-apple-programs-2026-12-13.sql has them; PGlite proves the SQL itself in
//      apple-programs-sql.test.mjs) and Apple's signature check (_shared/apple-jws.ts) replaced by a fake that accepts
//      only "fake." + base64(JSON): the real chain check is unchanged from the subscription path and needs Apple's
//      certificates, so it is NOT exercised here. Checked: the user comes from the JWT only; bundle, program product,
//      one-off type, account token, Family Sharing, revoked, Sandbox allow-list (test_mode), listing on sale, the
//      sale recorded once per original transaction (a restore answers duplicate), a refunded one never re-granted,
//      the database before the migration (503 not_ready), the subscription path untouched.
//   3. apple-notifications: REFUND / REVOKE voids the sale once, REFUND_REVERSED puts it back, a refund after the
//      payout is logged for the owner, other notifications change nothing.
// Run: node test/apple-programs.test.mjs
import { registerHooks } from 'node:module';

const LOGS = [];
console.warn = (...a) => LOGS.push(a.join(' '));
console.error = (...a) => LOGS.push(a.join(' '));
const _log = console.log;
console.log = (...a) => { if (/^apple notification/.test(String(a[0]))) LOGS.push(a.join(' ')); else _log(...a); };

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; _log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

const P = await import('../supabase/functions/_shared/apple-programs.ts');

// ================================================================ 1. money and rules (pure)
await t('commission: 30 % by default, 15 % when set, anything unreadable is 30 %', async () => {
  eq(P.commissionBps(undefined), 3000); eq(P.commissionBps(''), 3000); eq(P.commissionBps('15'), 1500); eq(P.commissionBps('15%'), 1500);
  eq(P.commissionBps(' 30 '), 3000); eq(P.commissionBps('0'), 0); eq(P.commissionBps('abc'), 3000); eq(P.commissionBps('-5'), 3000); eq(P.commissionBps('150'), 3000);
  eq(P.commissionBps('14.5'), 1450);
});
await t('a coach listing at $49.99: Apple 30 % first, then 80/20 of the rest', async () => {
  const s = P.appleSaleSplit(4999, { seller: 'coach' }, 3000);
  eq([s.storeFeeCents, s.platformFeeCents, s.coachPayoutCents, s.lifterPayoutCents], [1500, 700, 2799, 0]);
  eq(s.storeFeeBps, 3000); eq(s.seller, 'coach');
});
await t('the same at the Small Business 15 %: the coach is owed more', async () => {
  const s = P.appleSaleSplit(4999, { seller: 'coach' }, 1500);
  eq([s.storeFeeCents, s.platformFeeCents, s.coachPayoutCents], [750, 850, 3399]);
});
await t('a Train like listing: the lifter\'s share of what Apple leaves, no coach', async () => {
  const s = P.appleSaleSplit(7999, { seller: 'platform', lifter_share_pct: 40, featured_lifter_id: 'L1' }, 3000);
  eq([s.storeFeeCents, s.lifterPayoutCents, s.platformFeeCents, s.coachPayoutCents], [2400, 2240, 3359, 0]);
  eq(s.featuredLifterId, 'L1');
  eq(P.appleSaleSplit(7999, { seller: 'platform', lifter_share_pct: null }, 3000), null, 'no share: not sellable');
  eq(P.appleSaleSplit(7999, { seller: 'platform', lifter_share_pct: 120 }, 3000), null);
});
await t('every price, every rate: four whole-cent parts that add up to the amount, never negative', async () => {
  const rates = [0, 1500, 3000, 1450, 10000];
  for (let cents = 0; cents <= 30000; cents += 7) for (const r of rates) for (const prog of [{ seller: 'coach' }, { seller: 'platform', lifter_share_pct: 33.3 }, { seller: 'platform', lifter_share_pct: 100 }]) {
    const s = P.appleSaleSplit(cents, prog, r);
    const parts = [s.storeFeeCents, s.platformFeeCents, s.coachPayoutCents, s.lifterPayoutCents];
    if (parts.some(x => !Number.isInteger(x) || x < 0)) throw new Error('bad part ' + JSON.stringify([cents, r, prog, parts]));
    if (parts.reduce((a, b) => a + b, 0) !== cents) throw new Error('parts do not add up ' + JSON.stringify([cents, r, prog, parts]));
  }
  eq(P.appleSaleSplit(-50, { seller: 'coach' }, 3000).coachPayoutCents, 0, 'a negative amount is 0');
  eq(P.appleSaleSplit(1000, { seller: 'coach' }, 99999).storeFeeBps, 3000, 'an impossible rate falls back to 30 %');
});
await t('the amount: Apple\'s own USD price, else the listing\'s USD price', async () => {
  eq(P.appleAmountCents({ currency: 'USD', price: 49990 }, { price_cents: 4999 }), 4999);
  eq(P.appleAmountCents({ currency: 'USD', price: 39990 }, { price_cents: 4999 }), 3999, 'an offer price is what was paid');
  eq(P.appleAmountCents({ currency: 'EUR', price: 54990 }, { price_cents: 4999 }), 4999, 'another currency: the listing\'s USD price');
  eq(P.appleAmountCents({}, { price_cents: 2999 }), 2999, 'an older transaction without price');
});
const UID = 'a0000000-0000-4000-8000-0000000000a1', OTHER = 'b0000000-0000-4000-8000-0000000000b2';
const PROD = 'com.powalifta.app.program.peaking-block';
const goodTxn = (o) => Object.assign({ bundleId: 'com.powalifta.app', productId: PROD, type: 'Non-Consumable', appAccountToken: UID,
  transactionId: '2000000500', originalTransactionId: '2000000500', environment: 'Production', currency: 'USD', price: 49990, inAppOwnershipType: 'PURCHASED' }, o || {});
await t('refusals: bundle, product, type, account, Family Sharing, revoked', async () => {
  eq(P.programTxnRefusal(goodTxn(), UID, 'com.powalifta.app'), null);
  eq(P.programTxnRefusal(goodTxn(), UID.toUpperCase(), 'com.powalifta.app'), null, 'the token compares case-blind');
  eq(P.programTxnRefusal(goodTxn({ bundleId: 'com.other' }), UID, 'com.powalifta.app'), 'unknown_product');
  eq(P.programTxnRefusal(goodTxn({ productId: 'com.powalifta.app.coach.pro' }), UID, 'com.powalifta.app'), 'unknown_product');
  eq(P.programTxnRefusal(goodTxn({ type: 'Consumable' }), UID, 'com.powalifta.app'), 'unknown_product');
  eq(P.programTxnRefusal(goodTxn({ appAccountToken: OTHER }), UID, 'com.powalifta.app'), 'account_mismatch');
  eq(P.programTxnRefusal(goodTxn({ appAccountToken: undefined }), UID, 'com.powalifta.app'), 'account_mismatch');
  eq(P.programTxnRefusal(goodTxn({ inAppOwnershipType: 'FAMILY_SHARED' }), UID, 'com.powalifta.app'), 'family_shared');
  eq(P.programTxnRefusal(goodTxn({ revocationDate: 1765000000000 }), UID, 'com.powalifta.app'), 'revoked');
  ok(P.isProgramProduct('com.powalifta.app.program.a1') && !P.isProgramProduct('com.powalifta.app.program.') && !P.isProgramProduct('com.powalifta.app.program.A'));
  eq(P.saleKey({ transactionId: '9', originalTransactionId: '7' }), '7', 'recorded under the original transaction');
  eq(P.programNotificationAction('REFUND', false), 'refund'); eq(P.programNotificationAction('REVOKE', false), 'refund');
  eq(P.programNotificationAction('REFUND_REVERSED', false), 'reverse'); eq(P.programNotificationAction('CONSUMPTION_REQUEST', false), null);
  eq(P.programNotificationAction('ONE_TIME_CHARGE', true), 'refund', 'any notification for a revoked transaction');
});

// ================================================================ 2./3. the functions, with fakes
const FAKE_JWS = `export async function verifyAppleJws(jws) {
  if (typeof jws !== 'string' || !jws.startsWith('fake.')) throw new Error('bad_header');
  return JSON.parse(Buffer.from(jws.slice(5), 'base64').toString('utf8'));
}`;
const FAKE_SUPABASE = `
class Q {
  constructor(W, t) { this.W = W; this.t = t; this.f = []; this.op = 'select'; this.lim = null; this.cols = '*'; }
  select(c) { if (this.op === 'select') this.cols = c || '*'; return this; }
  eq(c, v) { this.f.push([c, v]); return this; }
  or() { return this; }
  is(c, v) { this.f.push([c, v, 'is']); return this; }
  limit(n) { this.lim = n; return this; }
  update(p) { this.op = 'update'; this.patch = p; return this; }
  insert(p) { this.op = 'insert'; this.patch = p; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
  run() {
    const W = this.W;
    W.calls.push(this.t + ':' + this.op);
    if (W.notReady && (this.t === 'program_sales' || this.t === 'marketplace_programs') && this.f.some(([c]) => /^apple_/.test(c)))
      return { data: null, error: { code: '42703', message: 'column ' + this.t + '.' + this.f[0][0] + ' does not exist' } };
    const rows = W.db[this.t] || (W.db[this.t] = []);
    if (this.op === 'insert') { rows.push(Object.assign({ id: this.t + '-' + (rows.length + 1) }, this.patch)); return { data: null, error: null }; }
    const hit = rows.filter(r => this.f.every(([c, v, k]) => k === 'is' ? (r[c] == null ? null : r[c]) === v : r[c] === v));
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
    async rpc(name, args) {
      W.calls.push('rpc:' + name);
      if (name === 'rl_bump') return { data: null, error: { message: 'no limiter here' } };
      if (W.noRpc) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
      const sales = W.db.program_sales, mps = W.db.marketplace_programs;
      if (name === 'apple_program_sale_record') {
        const p = args.p;
        const old = sales.find(s => s.apple_transaction_id === p.transaction_id);
        if (old) return { data: { status: 'duplicate', sale_id: old.id, buyer_id: old.buyer_id, cancelled: old.payout_status === 'cancelled' }, error: null };
        const l = mps.find(m => m.apple_product_id === p.product_id);
        if (!l || l.status !== 'published' || l.id !== p.listing_id) return { data: { status: 'not_on_sale' }, error: null };
        if (p.store_fee_cents + p.platform_fee_cents + p.coach_payout_cents + p.lifter_payout_cents !== p.amount_cents) return { data: null, error: { message: 'shares do not add up' } };
        const row = { id: 'sale-' + (sales.length + 1), marketplace_program_id: l.id, buyer_id: p.buyer_id, coach_id: l.coach_id, amount_cents: p.amount_cents,
          platform_fee_cents: p.platform_fee_cents, coach_payout_cents: p.coach_payout_cents, lifter_payout_cents: p.lifter_payout_cents, seller: l.seller || 'coach',
          payout_status: 'pending', paid_at: null, test_mode: !!p.test_mode, provider: 'apple', apple_transaction_id: p.transaction_id, apple_environment: p.environment,
          apple_currency: p.currency, apple_price_milli: p.price_milli, store_fee_bps: p.store_fee_bps, store_fee_cents: p.store_fee_cents };
        sales.push(row);
        if (!p.test_mode) l.sold_count = (l.sold_count || 0) + 1;
        return { data: { status: 'recorded', sale_id: row.id, listing_id: l.id }, error: null };
      }
      if (name === 'apple_program_sale_refund') {
        const s = sales.find(x => x.apple_transaction_id === args.p_transaction_id);
        if (!s) return { data: { status: 'no_sale' }, error: null };
        const l = mps.find(m => m.id === s.marketplace_program_id);
        if (args.p_reversed) {
          if (s.payout_status !== 'cancelled') return { data: { status: 'unchanged' }, error: null };
          s.payout_status = s.paid_at ? 'paid' : 'pending'; s.refunded_at = null; if (!s.test_mode) l.sold_count++;
          return { data: { status: 'restored', sale_id: s.id }, error: null };
        }
        if (s.payout_status === 'cancelled') return { data: { status: 'already' }, error: null };
        s.payout_status = 'cancelled'; s.refunded_at = 'now'; if (!s.test_mode) l.sold_count = Math.max(0, l.sold_count - 1);
        return { data: { status: 'voided', sale_id: s.id, after_payout: !!s.paid_at, owed_cents: s.coach_payout_cents + (s.lifter_payout_cents || 0), seller: s.seller }, error: null };
      }
      return { data: null, error: { message: 'unknown rpc ' + name } };
    }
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
await import('../supabase/functions/apple-notifications/index.ts');
const NOTE = handler;
ok(IAP && NOTE && IAP !== NOTE, 'both handlers registered');

const COACH = 'c0000000-0000-4000-8000-0000000000c1', ADMIN = 'ad000000-0000-4000-8000-0000000000ad';
const MP = 'mp-1', PL = 'mp-2', OFF = 'mp-3';
function world(o) {
  o = o || {};
  const W = { calls: [], notReady: !!o.notReady, noRpc: !!o.noRpc, tokens: { 'tok-buyer': UID, 'tok-other': OTHER, 'tok-coach': COACH }, db: {
    profiles: [{ id: UID, user_type: 'athlete', subscription_tier: 'free', subscription_status: 'inactive', subscription_updated_at: null, ls_subscription_id: null, apple_original_transaction_id: null },
      { id: OTHER, user_type: 'athlete' }, { id: COACH, user_type: 'coach', subscription_tier: 'free', subscription_status: 'inactive', subscription_updated_at: null, ls_subscription_id: null, apple_original_transaction_id: null }],
    marketplace_programs: [
      { id: MP, coach_id: COACH, title: 'Peaking block', price_cents: 4999, status: 'published', seller: 'coach', sold_count: 3, apple_product_id: PROD },
      { id: PL, coach_id: ADMIN, title: 'Train like Demo', price_cents: 7999, status: 'published', seller: 'platform', featured_lifter_id: 'L1', lifter_share_pct: 40, sold_count: 0, apple_product_id: 'com.powalifta.app.program.train-like-demo' },
      { id: OFF, coach_id: COACH, title: 'Old block', price_cents: 1999, status: 'unpublished', seller: 'coach', sold_count: 9, apple_product_id: 'com.powalifta.app.program.old-block' }],
    program_sales: (o.sales || []).slice(), client_errors: [],
  } };
  globalThis.__W = W;
  return W;
}
const fake = (obj) => 'fake.' + Buffer.from(JSON.stringify(obj)).toString('base64');
async function buy(txnOrJws, tok = 'tok-buyer') {
  const body = typeof txnOrJws === 'string' ? txnOrJws : fake(txnOrJws);
  const res = await IAP(new Request('https://fn.test/apple-iap', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ signedTransaction: body, user_id: OTHER }) }));
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, body: j };
}
async function note(type, txn, o) {
  const payload = Object.assign({ notificationType: type, subtype: '', signedDate: Date.now(), data: { bundleId: 'com.powalifta.app', environment: 'Production', signedTransactionInfo: fake(txn) } }, o || {});
  const res = await NOTE(new Request('https://fn.test/apple-notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: fake(payload) }) }));
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, body: j };
}

await t('apple-iap: a program purchase is recorded for the JWT\'s user, Apple\'s 30 % on the row, sold_count +1', async () => {
  const W = world();
  const r = await buy(goodTxn());
  eq(r.status, 200); eq(r.body, { ok: true, kind: 'program', programId: MP, saleId: 'sale-1' });
  const s = W.db.program_sales[0];
  eq([s.buyer_id, s.provider, s.apple_transaction_id, s.amount_cents, s.store_fee_bps, s.store_fee_cents, s.platform_fee_cents, s.coach_payout_cents, s.test_mode],
    [UID, 'apple', '2000000500', 4999, 3000, 1500, 700, 2799, false], 'the user from the JWT, not the body\'s user_id');
  eq(W.db.marketplace_programs[0].sold_count, 4);
  eq(W.db.profiles[0].subscription_tier, 'free', 'no plan written for a program');
});
await t('apple-iap: APPLE_COMMISSION_PCT=15 puts 15 % on the row', async () => {
  const W = world(); ENV.APPLE_COMMISSION_PCT = '15';
  try { await buy(goodTxn()); } finally { delete ENV.APPLE_COMMISSION_PCT; }
  const s = W.db.program_sales[0];
  eq([s.store_fee_bps, s.store_fee_cents, s.platform_fee_cents, s.coach_payout_cents], [1500, 750, 850, 3399]);
});
await t('apple-iap: the same purchase again (a retry, a restore with another transaction id): duplicate, nothing added', async () => {
  const W = world();
  await buy(goodTxn());
  const again = await buy(goodTxn({ transactionId: '2000000999' }));   // a restore on another iPhone: same original id
  eq(again.body, { ok: true, kind: 'program', programId: MP, saleId: 'sale-1', duplicate: true });
  eq(W.db.program_sales.length, 1); eq(W.db.marketplace_programs[0].sold_count, 4);
});
await t('apple-iap: a Train like listing pays the featured lifter after Apple, no coach', async () => {
  const W = world();
  const r = await buy(goodTxn({ productId: 'com.powalifta.app.program.train-like-demo', price: 79990, transactionId: '2000000600', originalTransactionId: '2000000600' }));
  eq(r.body.ok, true); const s = W.db.program_sales[0];
  eq([s.seller, s.store_fee_cents, s.lifter_payout_cents, s.platform_fee_cents, s.coach_payout_cents], ['platform', 2400, 2240, 3359, 0]);
});
await t('apple-iap: refusals never record a sale', async () => {
  for (const [o, status, reason, tok] of [
    [{ appAccountToken: OTHER }, 403, 'account_mismatch'],
    [{}, 403, 'account_mismatch', 'tok-other'],
    [{ inAppOwnershipType: 'FAMILY_SHARED' }, 400, 'family_shared'],
    [{ revocationDate: Date.now() }, 400, 'revoked'],
    [{ bundleId: 'com.evil.app' }, 400, 'unknown_product'],
    [{ type: 'Consumable' }, 400, 'unknown_product'],
  ]) {
    const W = world();
    const r = await buy(goodTxn(o), tok);
    eq([r.status, r.body.error], [status, reason], JSON.stringify(o));
    eq(W.db.program_sales.length, 0, reason + ': no sale');
  }
  const W = world();
  eq((await buy('not-a-jws')).body.error, 'invalid_transaction', 'a JWS that fails Apple\'s check');
  eq(W.db.program_sales.length, 0);
  const noAuth = await IAP(new Request('https://fn.test/apple-iap', { method: 'POST', headers: { Authorization: 'Bearer nope' }, body: JSON.stringify({ signedTransaction: fake(goodTxn()) }) }));
  eq(noAuth.status, 401, 'no session, no purchase');
});
await t('apple-iap: Sandbox only for APPLE_SANDBOX_UIDS, and then a test sale (owned, unpaid, uncounted)', async () => {
  ENV.APPLE_SANDBOX_UIDS = OTHER;
  try {
    let W = world();
    let r = await buy(goodTxn({ environment: 'Sandbox' }));
    eq(r.body, { ok: false, reason: 'sandbox_not_allowed' }); eq(W.db.program_sales.length, 0);
    ENV.APPLE_SANDBOX_UIDS = UID + ',someone-else';
    W = world();
    r = await buy(goodTxn({ environment: 'Sandbox' }));
    eq(r.body.ok, true); eq(W.db.program_sales[0].test_mode, true); eq(W.db.marketplace_programs[0].sold_count, 3, 'not counted');
  } finally { delete ENV.APPLE_SANDBOX_UIDS; }
});
await t('apple-iap: a listing off sale or with no product: nothing recorded, the owner told, final answer', async () => {
  let W = world();
  let r = await buy(goodTxn({ productId: 'com.powalifta.app.program.old-block' }));
  eq(r.body, { ok: false, reason: 'listing_not_on_sale' }); eq(W.db.program_sales.length, 0);
  ok(W.db.client_errors.length === 1 && /listing not on sale/.test(W.db.client_errors[0].msg) && W.db.client_errors[0].kind === 'apple-program-refused', JSON.stringify(W.db.client_errors));
  ok(!/a0000000/.test(W.db.client_errors[0].msg), 'never the buyer in the log line');
  W = world();
  r = await buy(goodTxn({ productId: 'com.powalifta.app.program.nobody-has-this' }));
  eq(r.body.reason, 'listing_not_on_sale'); ok(/no listing has this product id/.test(W.db.client_errors[0].msg));
  W = world(); W.db.marketplace_programs[1].lifter_share_pct = null;
  r = await buy(goodTxn({ productId: 'com.powalifta.app.program.train-like-demo' }));
  eq(r.body.reason, 'listing_not_on_sale', 'a platform listing without a share');
});
await t('apple-iap: a restore of an unpublished listing the buyer already owns still answers owned', async () => {
  const W = world({ sales: [{ id: 'sale-9', marketplace_program_id: OFF, buyer_id: UID, payout_status: 'pending', apple_transaction_id: '2000000700' }] });
  const r = await buy(goodTxn({ productId: 'com.powalifta.app.program.old-block', transactionId: '2000000700', originalTransactionId: '2000000700' }));
  eq(r.body, { ok: true, kind: 'program', programId: OFF, saleId: 'sale-9', duplicate: true });
  eq(W.db.client_errors.length, 0);
});
await t('apple-iap: a refunded purchase is never re-granted; another account\'s sale is not handed over', async () => {
  let W = world({ sales: [{ id: 'sale-9', marketplace_program_id: MP, buyer_id: UID, payout_status: 'cancelled', apple_transaction_id: '2000000500' }] });
  eq((await buy(goodTxn())).body, { ok: false, reason: 'refunded' });
  W = world({ sales: [{ id: 'sale-9', marketplace_program_id: MP, buyer_id: OTHER, payout_status: 'pending', apple_transaction_id: '2000000500' }] });
  eq((await buy(goodTxn())).body.error, 'account_mismatch');
});
await t('apple-iap: before the migration: 503 not_ready (the app keeps the transaction), nothing written', async () => {
  let W = world({ notReady: true });
  let r = await buy(goodTxn());
  eq([r.status, r.body.error], [503, 'not_ready']); eq(W.db.program_sales.length, 0);
  W = world({ noRpc: true });
  r = await buy(goodTxn());
  eq([r.status, r.body.error], [503, 'not_ready']);
});
await t('apple-iap: the coach-plan path is unchanged (an athlete is refused a plan as before)', async () => {
  const W = world();
  const r = await buy(goodTxn({ productId: 'com.powalifta.app.coach.pro', type: 'Auto-Renewable Subscription', expiresDate: Date.now() + 864e5 }));
  eq([r.status, r.body.error], [403, 'coach_only']); eq(W.db.program_sales.length, 0);
  const c = await buy(goodTxn({ productId: 'com.powalifta.app.coach.pro', type: 'Auto-Renewable Subscription', appAccountToken: COACH, expiresDate: Date.now() + 864e5 }), 'tok-coach');
  eq([c.status, c.body.ok, c.body.tier], [200, true, 'pro']); eq(W.db.profiles[2].subscription_tier, 'pro');
});

const refundTxn = goodTxn({ transactionId: '2000000500', originalTransactionId: '2000000500' });
await t('apple-notifications: REFUND voids the sale once, sold_count back; REFUND_REVERSED restores it', async () => {
  const W = world();
  await buy(goodTxn());
  let r = await note('REFUND', Object.assign({}, refundTxn, { revocationDate: Date.now() }));
  eq(r.body, { ok: true, kind: 'program', action: 'refund', result: 'voided' });
  eq([W.db.program_sales[0].payout_status, W.db.marketplace_programs[0].sold_count], ['cancelled', 3]);
  r = await note('REFUND', Object.assign({}, refundTxn, { revocationDate: Date.now() }));
  eq(r.body.result, 'already'); eq(W.db.marketplace_programs[0].sold_count, 3);
  eq((await buy(goodTxn())).body, { ok: false, reason: 'refunded' }, 'the app sending it again gets nothing back');
  r = await note('REFUND_REVERSED', refundTxn);
  eq(r.body.result, 'restored'); eq([W.db.program_sales[0].payout_status, W.db.marketplace_programs[0].sold_count], ['pending', 4]);
  eq(W.db.profiles[0].subscription_tier, 'free', 'no plan touched');
});
await t('apple-notifications: REVOKE voids too; a refund after the payout is logged for the owner', async () => {
  const W = world();
  await buy(goodTxn());
  W.db.program_sales[0].payout_status = 'paid'; W.db.program_sales[0].paid_at = '2026-12-12';
  const r = await note('REVOKE', refundTxn);
  eq(r.body.result, 'voided');
  ok(W.db.client_errors.length === 1 && W.db.client_errors[0].kind === 'mkt-refund-after-payout' && /\$27\.99/.test(W.db.client_errors[0].msg) && /coach/.test(W.db.client_errors[0].msg), JSON.stringify(W.db.client_errors));
});
await t('apple-notifications: other notifications for a program change nothing; a bad signature is refused', async () => {
  const W = world();
  await buy(goodTxn());
  for (const type of ['ONE_TIME_CHARGE', 'CONSUMPTION_REQUEST', 'DID_RENEW']) {
    const r = await note(type, refundTxn);
    eq(r.body, { ok: true, unchanged: type, kind: 'program' });
  }
  eq(W.db.program_sales[0].payout_status, 'pending');
  const bad = await NOTE(new Request('https://fn.test/x', { method: 'POST', body: JSON.stringify({ signedPayload: 'forged' }) }));
  eq(bad.status, 400);
  const other = await note('REFUND', Object.assign({}, refundTxn, { bundleId: 'com.evil.app' }));
  ok(other.body.ignored, 'another bundle\'s transaction: ' + JSON.stringify(other.body));
  eq(W.db.program_sales[0].payout_status, 'pending');
});


// ================================================================ 13 Dec: the purchase email and the hold
await t('apple-iap: "You bought" goes once to the account\'s email, with a text part, no price, no Lemon Squeezy; a restore sends none', async () => {
  const W = world(); W.db.profiles[0].email = 'ana@lift.test'; W.db.profiles[0].name = 'Ana Silva'; W.db.profiles[2].name = 'Coach Sam';
  const MAILS = []; const _f = globalThis.fetch;
  globalThis.fetch = async (u, i) => { if (String(u).startsWith('https://api.resend.com/')) { MAILS.push(JSON.parse(i.body)); return new Response('{"id":"e1"}', { status: 200 }); } return _f(u, i); };
  ENV.RESEND_API_KEY = 're_test';
  try {
    eq((await buy(goodTxn())).body.ok, true);
    eq((await buy(goodTxn({ transactionId: '2000000501' }))).body.duplicate, true, 'a restore');
    eq(MAILS.length, 1, 'one email');
    const m = MAILS[0];
    eq(m.to, ['ana@lift.test']);
    ok(m.subject === 'You bought Peaking block' && /Ana, Peaking block is yours/.test(m.html) && /By Coach Sam/.test(m.text), m.subject);
    ok(/Apple sends your receipt/.test(m.text) && !/Lemon|payment partner|\$\d/.test(m.html + m.text), 'Apple\'s receipt line, no web price, no Lemon Squeezy');
    ok(/href="https:\/\/www\.powalifta\.com\/open\/programs"/.test(m.html) && /Open your program: https:\/\/www\.powalifta\.com\/open\/programs/.test(m.text), 'the one button');
    ok(W.db.program_sales[0].purchase_email_at, 'marked sent');
  } finally { delete ENV.RESEND_API_KEY; globalThis.fetch = _f; }
});
await t('apple-iap: paid for a listing off sale: kept as a hold with the buyer and Apple\'s cut, for the admin to deliver', async () => {
  const W = world();
  await buy(goodTxn({ productId: 'com.powalifta.app.program.old-block', price: 19990 }));
  const h = (W.db.program_sale_holds || [])[0];
  ok(h && h.provider === 'apple' && h.apple_transaction_id === '2000000500' && h.buyer_id === UID && h.reason === 'not_on_sale', JSON.stringify(h));
  eq([h.sale.store_fee_cents + h.sale.platform_fee_cents + h.sale.coach_payout_cents + h.sale.lifter_payout_cents, h.sale.amount_cents], [1999, 1999], 'the parts add up');
});

_log('apple-programs: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
