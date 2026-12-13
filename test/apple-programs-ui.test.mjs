// apple-programs.js (the iPhone app's program purchase) and the admin's split, under Node in a vm, no browser:
//   - the words for every StoreKit outcome before Apple charges (each says nothing was charged) and for every server
//     answer after (owned, already owned, refunded, another account, Family Sharing, off sale, Sandbox, retry), and
//     which of them finish the transaction on the phone (only a recorded sale or a final answer; never a retry);
//   - ApplePrograms.buy end to end with PowaNative / DB / Store stubbed: the button's steps, the transaction finished
//     only after the server recorded the sale, My programs re-read (and the sale kept when the read lags), the
//     "You own it" callback, a server failure after the charge keeps the transaction and says so;
//   - load(): only listings with an App Store product the App Store priced are shown, at Apple's string; nothing on
//     the web, nothing in the demo; restore() and syncOwned();
//   - admin-train-like.js AdminTL.appleSplit agrees with the server's appleSaleSplit for every price and rate tried.
// Run: node test/apple-programs-ui.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

const SRC = fs.readFileSync(path.join(ROOT, 'apple-programs.js'), 'utf8');
const UID = '28b0a9d0-0000-4000-8000-000000000001';
const L = { id: 'mp-1', title: 'Peaking block', priceCents: 4999 };
const PROD = 'com.powalifta.app.program.peaking-block';

function world(o) {
  o = o || {};
  const W = { toasts: [], warns: [], finished: [], syncs: [], purchases: [], classes: new Set(o.web ? [] : ['native']), store: { myPurchases: (o.owned || []).slice(), marketplacePrograms: [] }, timers: [], reads: 0 };
  const sandbox = {
    console, Date, JSON, Math, Number, String, Object, Array, Promise, RegExp, Error, Set,
    setTimeout: (fn, ms) => { W.timers.push(ms); return 1; },
    document: { documentElement: { classList: { contains: (c) => W.classes.has(c), toggle: (c, on) => { if (on) W.classes.add(c); else W.classes.delete(c); } } } },
    toast: (m) => W.toasts.push(m),
    getCurrentUser: () => (o.signedOut ? null : { id: UID }),
    Store: { get: () => W.store, update: (fn) => fn(W.store) },
    PowaNative: {
      isNative: () => !o.web,
      iapSupported: async () => o.supported !== false,
      iapProgramProducts: async (ids) => { W.asked = ids; return o.products || { products: [{ id: PROD, displayPrice: '€54,99', price: 54.99 }] }; },
      iapPurchaseProgram: async (id, uid) => { W.purchases.push([id, uid]); return typeof o.purchase === 'function' ? o.purchase() : (o.purchase || { state: 'purchased', jws: 'jws-1', productId: id, transactionId: '777' }); },
      iapFinishProgram: async (tid) => { W.finished.push(tid); return true; },
      iapProgramEntitlements: async (restore) => { W.restored = restore; return o.ents || { entitlements: [], synced: true }; },
    },
    DB: {
      listAppleProgramProducts: async () => (o.rows || [{ id: 'mp-1', appleProductId: PROD }, { id: 'mp-2', appleProductId: 'com.powalifta.app.program.not-in-store' }]),
      appleProgramSync: async (jws) => { W.syncs.push(jws); return typeof o.server === 'function' ? o.server(jws, W) : (o.server || { ok: true, kind: 'program', programId: 'mp-1', saleId: 'sale-1', status: 200 }); },
      listMyPurchases: async () => { W.reads++; return o.reads ? o.reads(W) : [{ id: 'sale-1', marketplaceProgramId: 'mp-1', payoutStatus: 'pending' }]; },
    },
  };
  sandbox.window = sandbox; sandbox._demoMode = !!o.demo;
  sandbox.window.__powaWarn = (msg, detail) => W.warns.push({ msg, detail });
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'apple-programs.js' });
  W.AP = sandbox.ApplePrograms;
  return W;
}
const BTN = () => { const b = { disabled: false, textContent: 'Buy for €54,99', steps: [], attrs: {} };
  return new Proxy(b, { set(o, k, v) { if (k === 'textContent') o.steps.push(v); o[k] = v; return true; }, get(o, k) { if (k === 'setAttribute') return (a, v) => { o.attrs[a] = v; }; if (k === 'removeAttribute') return (a) => { delete o.attrs[a]; }; return o[k]; } }); };

// ---- words -----------------------------------------------------------------------------------------------------
await t('before the charge: every outcome says nothing was charged', async () => {
  const AP = world().AP;
  for (const [res, kind, re] of [
    [{ state: 'cancelled' }, 'cancelled', /cancelled\. Nothing was charged/],
    [{ state: 'pending' }, 'pending', /Waiting for approval.*nothing is charged until then/],
    [{ state: 'unavailable' }, 'unavailable', /iOS 15/],
    [{ state: 'error', message: 'unknown_product' }, 'error', /isn't on sale in your App Store country/],
    [{ state: 'error', message: 'unverified' }, 'error', /couldn't verify/],
    [{ state: 'error', message: 'appAccountToken required' }, 'error', /Log out and back in/],
    [{ state: 'error', message: 'purchase_failed: Cannot connect to iTunes Store' }, 'error', /The App Store said: Cannot connect to iTunes Store\. Nothing was charged/],
    [{ state: 'error', message: 'weird' }, 'error', /didn't go through\. Nothing was charged/],
  ]) {
    const out = AP.purchaseText(res);
    eq(out.kind, kind, JSON.stringify(res)); ok(re.test(out.text), out.text);
    if (kind !== 'pending') ok(/Nothing was charged/.test(out.text), out.text);
  }
});
await t('after the charge: what each server answer says, and which finish the transaction', async () => {
  const AP = world().AP;
  const cases = [
    [{ ok: true, kind: 'program', programId: 'mp-1' }, 'owned', true],
    [{ ok: true, kind: 'program', programId: 'mp-1', duplicate: true }, 'already', true, /already own this program/],
    [{ ok: false, reason: 'refunded' }, 'refunded', true, /refunded/],
    [{ ok: false, reason: 'account_mismatch' }, 'other_account', true, /different POWALIFTA account/],
    [{ ok: false, reason: 'family_shared' }, 'family', true, /Family Sharing/],
    [{ ok: false, reason: 'listing_not_on_sale' }, 'not_on_sale', true, /no longer on sale.*We've been told/],
    [{ ok: false, reason: 'sandbox_not_allowed' }, 'sandbox', true, /test purchase/],
    [{ ok: false, reason: 'revoked' }, 'refused', true],
    [{ ok: false, reason: 'not_ready', status: 503 }, 'retry', false, /went through with Apple.*Restore purchases/],
    [{ ok: false, reason: 'record_failed', status: 500 }, 'retry', false],
    [{ ok: false, reason: 'invalid_transaction', status: 400 }, 'retry', false],
    [{ ok: false, reason: 'Failed to fetch', status: 0 }, 'retry', false],
    [{ ok: false, reason: 'aal2_required', status: 403 }, 'retry', false],
    [{ ok: true, tier: 'pro' }, 'retry', false],   // a plan's answer is not a program's
    [null, 'retry', false],
  ];
  for (const [res, kind, finish, re] of cases) {
    const out = AP.afterServer(res);
    eq([out.kind, out.finish], [kind, finish], JSON.stringify(res));
    if (re) ok(re.test(out.text), out.text);
    ok(!/Lemon|\$\d|powalifta\.com/.test(out.text), 'no web price, checkout or site in the app: ' + out.text);
  }
});

// ---- load: what the app shows ------------------------------------------------------------------------------------
await t('load: only listings the App Store priced, at Apple\'s own string; html.apple-shop on', async () => {
  const W = world();
  eq(await W.AP.load(), true);
  eq(W.asked, [PROD, 'com.powalifta.app.program.not-in-store']);
  eq(W.AP.priceOf(L), '€54,99'); eq(W.AP.priceOf({ id: 'mp-2' }), null, 'not returned by the App Store: not shown');
  eq(W.AP.visible([L, { id: 'mp-2' }, { id: 'mp-3' }]).map(x => x.id), ['mp-1']);
  ok(W.classes.has('apple-shop'));
});
await t('load: nothing on the web, in the demo, on an old iPhone, with no product or no answer', async () => {
  for (const o of [{ web: true }, { demo: true }, { supported: false }, { rows: [] }, { products: { products: [], error: 'products_failed: offline' } }]) {
    const W = world(o);
    eq(await W.AP.load(), false, JSON.stringify(o));
    ok(!W.classes.has('apple-shop'), 'no shop: ' + JSON.stringify(o));
    eq(W.AP.visible([L]), []);
  }
  const W = world({ products: { products: [], error: 'products_failed: offline' } });
  await W.AP.load();
  ok(W.warns.some(w => /products failed/.test(w.msg)), 'a failed product request is on record');
});

// ---- buy --------------------------------------------------------------------------------------------------------
await t('buy: the account rides along, the steps show, the server records it, then finished, My programs re-read, You own it', async () => {
  const W = world(); await W.AP.load();
  let owned = null;
  const b = BTN();
  const out = await W.AP.buy(L, b, { onOwned: (p, o) => { owned = [p.id, o.kind, W.finished.slice()]; } });
  eq(out.kind, 'owned'); eq(W.purchases, [[PROD, UID]]); eq(W.syncs, ['jws-1']);
  eq(owned, ['mp-1', 'owned', ['777']], 'finished before the ending is drawn');
  eq(b.steps, ['Waiting for the App Store…', 'Adding it to My programs…', 'Buy for €54,99']); eq(b.disabled, false);
  eq(W.store.myPurchases.map(x => x.marketplaceProgramId), ['mp-1']); eq(W.toasts, []);
});
await t('buy: My programs read lags behind the sale: the sale is kept in', async () => {
  const W = world({ reads: () => [] }); await W.AP.load();
  await W.AP.buy(L, BTN(), {});
  eq(W.store.myPurchases.map(x => [x.marketplaceProgramId, x.id, x.provider]), [['mp-1', 'sale-1', 'apple']]);
});
await t('buy: already owned (Apple handed back the old purchase): says so, finished, no second sale', async () => {
  const W = world({ server: { ok: true, kind: 'program', programId: 'mp-1', saleId: 'sale-1', duplicate: true, status: 200 } }); await W.AP.load();
  let owned = null;
  const out = await W.AP.buy(L, BTN(), { onOwned: (p, o) => { owned = o.kind; } });
  eq([out.kind, owned], ['already', 'already']); eq(W.toasts, ['You already own this program. It\'s in My programs.']); eq(W.finished, ['777']);
});
await t('buy: cancelled / pending / refused before the sheet: nothing sent, nothing finished, plain words', async () => {
  for (const [purchase, re] of [[{ state: 'cancelled' }, /cancelled/], [{ state: 'pending' }, /Waiting for approval/], [{ state: 'error', message: 'unknown_product' }, /App Store country/],
    [{ state: 'purchased' }, /couldn't verify/]]) {
    const W = world({ purchase }); await W.AP.load();
    const b = BTN();
    await W.AP.buy(L, b, { onOwned: () => { throw new Error('no ending'); } });
    eq(W.syncs, [], JSON.stringify(purchase)); eq(W.finished, []); ok(re.test(W.toasts[0] || ''), W.toasts[0]); eq(b.disabled, false); eq(b.textContent, 'Buy for €54,99');
  }
});
await t('buy: the server fails after Apple charged: kept unfinished, says it went through, retried, on record', async () => {
  const W = world({ server: { ok: false, reason: 'record_failed', status: 500 } }); await W.AP.load();
  const out = await W.AP.buy(L, BTN(), { onOwned: () => { throw new Error('no ending'); } });
  eq(out.kind, 'retry'); eq(W.finished, [], 'not finished: StoreKit hands it back at the next launch');
  ok(/went through with Apple/.test(W.toasts[0]) && !/Nothing was charged/.test(W.toasts[0]), W.toasts[0]);
  ok(W.timers.includes(60000), 'a quiet retry is scheduled'); ok(W.warns.some(w => /purchased, not added: record_failed/.test(w.msg)));
});
await t('buy: off sale after the charge: final answer, finished, the owner told by the server, the buyer told plainly', async () => {
  const W = world({ server: { ok: false, reason: 'listing_not_on_sale', status: 200 } }); await W.AP.load();
  await W.AP.buy(L, BTN(), {});
  eq(W.finished, ['777']); ok(/no longer on sale/.test(W.toasts[0]));
});
await t('buy: a crash after the charge never says "nothing was charged"', async () => {
  const W = world({ server: () => { throw new Error('boom'); } }); await W.AP.load();
  await W.AP.buy(L, BTN(), {});
  ok(W.toasts.every(x => !/Nothing was charged/.test(x)) && /went through with Apple/.test(W.toasts[0]), W.toasts.join(' | '));
});
await t('buy: signed out, or a listing not sold in the app: nothing starts', async () => {
  let W = world({ signedOut: true }); await W.AP.load();
  eq((await W.AP.buy(L, BTN(), {})).kind, 'unavailable'); eq(W.purchases, []);
  W = world(); await W.AP.load();
  eq((await W.AP.buy({ id: 'mp-9' }, BTN(), {})).kind, 'unavailable'); eq(W.purchases, []);
});

// ---- restore, the quiet sync, the listener ------------------------------------------------------------------------
await t('restore: syncs with the App Store, sends each program, says how many came back', async () => {
  const W = world({ ents: { synced: true, entitlements: [{ productId: PROD, jws: 'jws-r1', transactionId: '11' }] } }); await W.AP.load();
  const out = await W.AP.restore(BTN());
  eq(W.restored, true); eq(W.syncs, ['jws-r1']); eq(W.finished, ['11']); eq(out.added, 1);
  eq(W.toasts, ['Restored: 1 program added to My programs.']);
  const W2 = world({ ents: { synced: true, entitlements: [] } }); await W2.AP.load();
  await W2.AP.restore(BTN()); eq(W2.toasts, ['No programs were bought with this Apple ID.']);
  const W3 = world({ ents: { synced: false, syncError: 'userCancelled', entitlements: [] } }); await W3.AP.load();
  await W3.AP.restore(BTN()); eq(W3.toasts, [], 'the Apple ID sheet cancelled: nothing to say');
  const W4 = world({ ents: { synced: true, entitlements: [{ productId: PROD, jws: 'j', transactionId: '1' }] }, server: { ok: false, reason: 'account_mismatch', status: 403 } }); await W4.AP.load();
  await W4.AP.restore(BTN()); ok(/different POWALIFTA account/.test(W4.toasts[0]), W4.toasts[0]);
  const W5 = world({ ents: { synced: true, entitlements: [{ productId: PROD, jws: 'j', transactionId: '1' }] }, server: { ok: true, kind: 'program', programId: 'mp-1', duplicate: true } }); await W5.AP.load();
  await W5.AP.restore(BTN()); eq(W5.toasts, ['Your programs are already in My programs.']);
});
await t('syncOwned: sends only what this account doesn\'t show yet; finishes what it already owns', async () => {
  const W = world({ owned: [{ marketplaceProgramId: 'mp-1', payoutStatus: 'pending' }],
    ents: { synced: true, entitlements: [{ productId: PROD, jws: 'jws-a', transactionId: '1' }, { productId: 'com.powalifta.app.program.not-in-store', jws: 'jws-b', transactionId: '2' }] } });
  await W.AP.load();
  await W.AP.syncOwned();
  eq(W.syncs, ['jws-b'], 'the owned one is not sent again'); ok(W.finished.includes('1'));
});
await t('a transaction StoreKit hands over (Ask to Buy approved): recorded, finished, said', async () => {
  const W = world(); await W.AP.load();
  await W.AP.onTransaction({ jws: 'jws-ask', productId: PROD, transactionId: '55' });
  eq(W.syncs, ['jws-ask']); eq(W.finished, ['55']); ok(/is in My programs/.test(W.toasts[0]), W.toasts[0]);
  const W2 = world({ signedOut: true }); await W2.AP.load();
  await W2.AP.onTransaction({ jws: 'jws-ask', transactionId: '55' }); eq(W2.syncs, [], 'signed out: left for the next start');
});

// ---- the admin's split agrees with the server's -------------------------------------------------------------------
await t('AdminTL.appleSplit = the server\'s appleSaleSplit for every price, rate and listing kind', async () => {
  const sb = { console, Math, Number, String, Object, Array, JSON, RegExp, escHtml: (s) => s };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'admin-train-like.js'), 'utf8'), sb, { filename: 'admin-train-like.js' });
  const A = sb.AdminTL;
  const P = await import('../supabase/functions/_shared/apple-programs.ts');
  for (let c = 0; c <= 20000; c += 13) for (const r of [0, 1500, 3000]) for (const pct of [null, 0, 25, 40, 100]) {
    const prog = pct === null ? { seller: 'coach' } : { seller: 'platform', lifter_share_pct: pct };
    const a = A.appleSplit(c, prog, r), s = P.appleSaleSplit(c, prog, r);
    const pick = (x) => x && [x.storeFeeCents, x.platformFeeCents, x.coachPayoutCents, x.lifterPayoutCents];
    if (JSON.stringify(pick(a)) !== JSON.stringify(pick(s))) throw new Error('differ at ' + JSON.stringify([c, r, pct, pick(a), pick(s)]));
  }
  ok(A.APPLE_PRODUCT_RE.test(PROD) && !A.APPLE_PRODUCT_RE.test('com.powalifta.app.coach.pro'));
  eq(A.providerLabel({ provider: 'apple', storeFeeCents: 1500, storeFeeBps: 3000 }), 'App Store, Apple kept $15.00 (30%)');
  eq(A.providerLabel({ provider: 'lemonsqueezy', lsOrderId: '42' }), 'Lemon Squeezy · order 42');
  eq(A.providerLabel({ provider: 'manual' }), 'Delivered by hand');
});

console.log('apple-programs-ui: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
