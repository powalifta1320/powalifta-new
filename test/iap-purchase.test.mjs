// The iPhone app's App Store purchase, end to end in the shared library, with the StoreKit plugin (PowaNative) and the
// server (DB.appleIapSync) mocked: every StoreKit outcome (StoreKitPlugin.swift purchase: purchased / cancelled /
// pending / each reject) and every apple-iap answer after Apple charged. What the coach reads, whether the plan is
// shown as on, whether the transaction is kept and sent again, and what is recorded for client_errors (__powaWarn).
// 9 Dec 2026 audit PAY-02, PAY-03, PAY-04. Run: node test/iap-purchase.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = ['a', 'pp.js'].join('');

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

// Top-level declarations by name: app code sits at column 0, bodies are indented, so a declaration runs to the next
// line that starts another top-level statement.
const src = fs.readFileSync(path.join(ROOT, LIB), 'utf8').split('\n');
const START = /^(async function|function|const|let|var|window\.|\/\/|\/\*|document\.|if \(|try |\(function)/;
function grab(name) {
  const re = new RegExp('^(?:async function|function|const|let|var)\\s+' + name.replace(/\$/g, '\\$') + '\\b');
  const i = src.findIndex(l => re.test(l));
  if (i < 0) throw new Error('not found in the library: ' + name);
  let j = i + 1;
  while (j < src.length && !START.test(src[j])) j++;
  return src.slice(i, j).join('\n');
}
const NAMES = ['TIER_LIMITS', 'TIER_LABELS', 'TIER_RANK', 'APPLE_MANAGE_STEPS', 'IAP_TIER_META', 'iapBuy', 'IAP_NOT_ACTIVE_TEXT', 'iapAfterPurchase',
  '_iapRecord', 'IAP_PENDING_KEY', '_iapKeepPending', '_iapPending', '_iapDropPending', 'iapFailNote', 'iapFailText', '_billingChangeLater',
  'IAP_RESTORE_TIMEOUT_MS', 'iapRestorePurchases', '_rankEntitlements', '_appleSyncAt', 'syncAppleEntitlements'];
const code = NAMES.map(grab).join('\n') + '\n;globalThis.__api = { iapBuy, iapRestorePurchases, syncAppleEntitlements, IAP_NOT_ACTIVE_TEXT, IAP_PENDING_KEY };';

const UID = '28b0a9d0-0000-4000-8000-000000000001';
function world(o) {
  const W = { toasts: [], warns: [], syncs: [], closed: [], tier: o.tier || 'free', refreshes: 0, timers: [], store: new Map(), purchases: 0 };
  const sandbox = {
    console, Date, JSON, Math, Number, String, Object, Array, Promise, RegExp, Error, isFinite,
    localStorage: { getItem: k => W.store.has(k) ? W.store.get(k) : null, setItem: (k, v) => W.store.set(k, String(v)), removeItem: k => W.store.delete(k) },
    setTimeout: (fn, ms) => { W.timers.push(ms); return 1; }, clearTimeout: () => {},
    toast: (m) => W.toasts.push(m),
    closeModal: (id) => W.closed.push(id),
    getCurrentUser: () => ({ id: UID, userType: 'coach' }),
    getCurrentTier: () => W.tier,
    refreshMyPlan: async () => { W.refreshes++; if (W.serverTier) W.tier = W.serverTier; return true; },
    _isNativeShell: () => true,
    PowaNative: {
      iapPurchase: async (id, uid) => { W.purchases++; W.purchaseArgs = [id, uid]; return typeof o.purchase === 'function' ? o.purchase() : o.purchase; },
      iapEntitlements: async () => (o.entitlements || []),
      iapRestoreInfo: async () => ({ entitlements: o.entitlements || [], synced: true }),
    },
    DB: { appleIapSync: async (jws) => { W.syncs.push(jws); const a = typeof o.server === 'function' ? o.server(jws, W) : o.server; if (a && a.ok && a.expiresAt) W.serverTier = a.tier; return a; } },
  };
  sandbox.window = sandbox; sandbox.window._iapReady = true; sandbox.window._demoMode = false;
  sandbox.window.__powaWarn = (msg, detail) => W.warns.push({ msg, detail });
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'iap-slice.js' });
  W.api = sandbox.__api;
  return W;
}
const BTN = () => { const b = { disabled: false, textContent: 'Subscribe', getAttribute: () => 'Subscribe' }; return b; };
const PRO = 'com.powalifta.app.coach.pro';
const BOUGHT = { state: 'purchased', jws: 'jws-pro-new', productId: PRO };

// ---- StoreKit outcomes before Apple charges: nothing kept, nothing on, the reason on record -------------------------
await t('cancelled: no message, button back', async () => {
  const W = world({ purchase: { state: 'cancelled' } }); const b = BTN();
  await W.api.iapBuy(PRO, b);
  eq(W.toasts, []); eq(b.disabled, false); eq(b.textContent, 'Subscribe'); eq(W.syncs, []); eq(W.store.size, 0);
  eq(W.purchaseArgs, [PRO, UID], 'the account rides along as appAccountToken');
});
await t('pending (Ask to Buy): says it waits for approval', async () => {
  const W = world({ purchase: { state: 'pending' } });
  await W.api.iapBuy(PRO, BTN());
  eq(W.toasts, ['Purchase pending approval. Your plan switches on once it\'s approved.']); eq(W.syncs, []);
});
for (const [msg, words] of [
  ['purchase_failed: Cannot connect to iTunes Store', 'The App Store said: Cannot connect to iTunes Store. Nothing was charged.'],
  ['unknown_product', 'This plan isn\'t on sale in your App Store country right now. Nothing was charged.'],
  ['unverified', 'The App Store couldn\'t verify the purchase. Nothing was charged.'],
  ['appAccountToken required', 'The purchase couldn\'t start. Log out and back in, then try again. Nothing was charged.'],
  ['unknown_state', 'Purchase didn\'t complete: nothing was charged. (unknown_state)'],
]) {
  await t('refused before the sheet (' + msg + '): says what Apple answered and records it', async () => {
    const W = world({ purchase: { state: 'error', message: msg } });
    await W.api.iapBuy(PRO, BTN());
    eq(W.toasts, [words]); eq(W.syncs, []); eq(W.store.size, 0, 'nothing kept: nothing was bought');
    eq(W.warns.length, 1); ok(W.warns[0].msg.startsWith('iap purchase refused: '), W.warns[0].msg); eq(W.warns[0].detail.productId, PRO);
  });
}
await t('no plugin / old iOS: unavailable', async () => {
  const W = world({ purchase: { state: 'unavailable' } });
  await W.api.iapBuy(PRO, BTN());
  eq(W.toasts, ['In-app purchases need iOS 15 or later. Nothing was charged.']);
});
await t('"purchased" without a signed transaction is not a purchase', async () => {
  const W = world({ purchase: { state: 'purchased' } });
  await W.api.iapBuy(PRO, BTN());
  eq(W.syncs, []); ok(/nothing was charged/i.test(W.toasts[0]), W.toasts[0]);
});

// ---- Apple charged: the server's answer decides the words ------------------------------------------------------------
await t('the server takes it: on, paywall closed, the kept transaction dropped', async () => {
  const W = world({ purchase: BOUGHT, entitlements: [{ productId: PRO, jws: 'jws-pro-new' }], server: { ok: true, tier: 'pro', expiresAt: '2027-01-09T00:00:00Z' } });
  await W.api.iapBuy(PRO, BTN());
  eq(W.toasts, ['You\'re on Pro. Welcome aboard.']); eq(W.closed, ['iapPaywallModal']); eq(W.store.size, 0); eq(W.warns, []);
});
await t('PAY-04: "ok" but older than the last event, plan still Free: never "You\'re on Free. Welcome aboard."', async () => {
  const W = world({ purchase: BOUGHT, entitlements: [{ productId: PRO, jws: 'jws-pro-new' }], server: { ok: true, tier: 'free' } });
  await W.api.iapBuy(PRO, BTN());
  eq(W.toasts, [W.api.IAP_NOT_ACTIVE_TEXT]); eq(W.closed, [], 'the paywall stays');
  eq(W.warns.length, 1); ok(/plan not on: ok_but_free/.test(W.warns[0].msg), W.warns[0].msg);
  ok(W.store.has(W.api.IAP_PENDING_KEY), 'the transaction is kept for the next try');
});
for (const [status, body] of [[200, { ok: false, reason: 'sandbox_not_allowed' }], [400, { ok: false, reason: 'invalid_transaction' }], [500, { ok: false, reason: 'update_failed' }],
  [0, { ok: false, reason: 'Failed to fetch' }], [429, { ok: false, reason: 'rate_limited' }], [403, { ok: false, reason: 'aal2_required' }]]) {
  await t('PAY-03: server answers ' + (status || 'nothing') + ' ' + body.reason + ': "went through with Apple, not on yet", kept, retried, recorded', async () => {
    const W = world({ purchase: BOUGHT, entitlements: [{ productId: PRO, jws: 'jws-pro-new' }], server: body });
    const b = BTN();
    await W.api.iapBuy(PRO, b);
    eq(W.toasts, [W.api.IAP_NOT_ACTIVE_TEXT]); ok(!/nothing was charged|Welcome|switches on in a moment/i.test(W.toasts[0]));
    eq(b.disabled, false); eq(W.closed, []);
    eq(W.warns.length, 1); eq(W.warns[0].detail.server.reason, body.reason, 'the server\'s own answer is on record');
    const kept = JSON.parse(W.store.get(W.api.IAP_PENDING_KEY)); eq([kept.uid, kept.productId, kept.jws], [UID, PRO, 'jws-pro-new']);
    ok(W.timers.length >= 1, 'a retry is scheduled');
  });
}
await t('PAY-03: StoreKit doesn\'t list the purchase yet: the kept transaction is sent at the next sync and dropped once taken', async () => {
  let accept = false;
  const W = world({ purchase: BOUGHT, entitlements: [], server: (jws) => accept ? { ok: true, tier: 'pro', expiresAt: '2027-01-09T00:00:00Z' } : { ok: false, reason: 'invalid_transaction' } });
  await W.api.iapBuy(PRO, BTN());
  ok(W.store.has(W.api.IAP_PENDING_KEY));
  ok(W.syncs.filter(j => j === 'jws-pro-new').length >= 2, 'the kept one went with the entitlement sync too');
  accept = true;
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));   // the retry iapBuy started (now accepted) has finished
  eq(W.syncs, ['jws-pro-new', 'jws-pro-new', 'jws-pro-new'], 'sync, the direct send, the retry: the kept transaction each time');
  ok(!W.store.has(W.api.IAP_PENDING_KEY), 'dropped once the server wrote the plan');
  eq(W.tier, 'pro', 'the plan re-read after the retry');
  eq(await W.api.syncAppleEntitlements(true), null, 'nothing left to send');
});
await t('web billing active / another account / coach only: their own words, recorded, not retried for ever', async () => {
  for (const [reason, re] of [['web_billing_active', /billed outside the App Store/], ['account_mismatch', /different POWALIFTA account/], ['coach_only', /isn't a coach/]]) {
    const W = world({ purchase: BOUGHT, entitlements: [{ productId: PRO, jws: 'jws-pro-new' }], server: { ok: false, reason } });
    await W.api.iapBuy(PRO, BTN());
    ok(re.test(W.toasts[0]), reason + ': ' + W.toasts[0]); eq(W.warns.length, 1, reason);
    ok(!W.store.has(W.api.IAP_PENDING_KEY), reason + ': nothing left to retry');
  }
});
await t('a crash after Apple charged says the purchase went through, never "nothing was charged"', async () => {
  const W = world({ purchase: BOUGHT, entitlements: [{ productId: PRO, jws: 'jws-pro-new' }], server: () => { throw new Error('boom'); } });
  await W.api.iapBuy(PRO, BTN());
  ok(/went through with Apple/.test(W.toasts[W.toasts.length - 1]), W.toasts.join(' | '));
  ok(W.toasts.every(x => !/nothing was charged/i.test(x)), W.toasts.join(' | '));
});
await t('a downgrade: the lower plan starts at the renewal', async () => {
  const W = world({ tier: 'pro', purchase: { state: 'purchased', jws: 'jws-basic', productId: 'com.powalifta.app.coach.basic' },
    entitlements: [{ productId: PRO, jws: 'jws-pro-old' }], server: { ok: true, tier: 'pro', expiresAt: '2027-01-09T00:00:00Z' } });
  await W.api.iapBuy('com.powalifta.app.coach.basic', BTN());
  eq(W.toasts, ['Basic starts at your next renewal. Pro stays on until then.']);
});
await t('restore: "ok" that left the plan on Free is not "restored: you\'re on Free"', async () => {
  const W = world({ entitlements: [{ productId: PRO, jws: 'jws-pro' }], server: { ok: true, tier: 'free' } });
  await W.api.iapRestorePurchases(BTN());
  ok(/isn't on yet/.test(W.toasts[0]) && !/restored/i.test(W.toasts[0]), W.toasts[0]); eq(W.warns.length, 1);
  const W2 = world({ entitlements: [{ productId: PRO, jws: 'jws-pro' }], server: { ok: true, tier: 'pro', expiresAt: '2027-01-09T00:00:00Z' } });
  await W2.api.iapRestorePurchases(BTN());
  eq(W2.toasts, ['Subscription restored: you\'re on Pro.']);
});

console.log('iap-purchase: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
