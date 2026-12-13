// apple-programs.js — buying a marketplace program inside the iPhone app with Apple in-app purchase (13 Dec 2026).
//
// On the web nothing here runs: programs are bought through Lemon Squeezy as before. Inside the app (html.native) a
// listing that carries an App Store product id (marketplace_programs.apple_product_id) is shown with the price the App
// Store returns for this Apple ID's country (StoreKit's localized displayPrice, never a price of ours), and bought as a
// non-consumable. Listings without a product id stay hidden in the app, as before. No web price, no Lemon Squeezy and no
// link out ever shows in the app (Apple 3.1.1 / 3.1.3).
//
// The flow: StoreKitPlugin.purchaseProgram → the signed transaction to apple-iap (DB.appleProgramSync), which verifies
// it and records the sale → My programs is re-read → the existing "You own it" sheet. The transaction is finished
// (PowaNative.iapFinishProgram) only once the server has recorded the sale or answered for good; until then StoreKit
// hands it back at every launch ("iapProgramTransaction") and it is sent again. Restore purchases re-sends every program
// this Apple ID owns, and at each start the ones this account doesn't show yet are sent quietly.
//
// window.ApplePrograms: start({ onChange }), on, priceOf(listing), buy(listing, btn, { onOwned }), restore(btn),
// visible(listings), and the pure words purchaseText(res) / afterServer(res) (test/apple-programs-ui.test.mjs).
// athlete.html draws the shop (renderMarketplaceList / openMarketplaceDetail) and asks this file.
(function () {
  'use strict';
  const AP = { on: false, loaded: false, byListing: {}, byProduct: {}, info: null, busy: false };

  // ---- pure: what each answer means, in plain words ---------------------------------------------------------------
  // StoreKit's answer before the server is asked. Apple charges only on a completed purchase, so none of these cost
  // anything. → { kind, text }
  AP.purchaseText = function (res) {
    const st = res && res.state;
    const m = String((res && res.message) || '');
    if (st === 'cancelled') return { kind: 'cancelled', text: 'Purchase cancelled. Nothing was charged.' };
    if (st === 'pending') return { kind: 'pending', text: 'Waiting for approval. The program lands in My programs once the purchase is approved; nothing is charged until then.' };
    if (st === 'unavailable' || /^unavailable$/.test(m)) return { kind: 'unavailable', text: 'Buying in the app needs iOS 15 or later. Nothing was charged.' };
    if (/unknown_product/.test(m)) return { kind: 'error', text: 'This program isn\'t on sale in your App Store country right now. Nothing was charged.' };
    if (/unverified/.test(m)) return { kind: 'error', text: 'The App Store couldn\'t verify the purchase. Nothing was charged.' };
    if (/appAccountToken/.test(m)) return { kind: 'error', text: 'The purchase couldn\'t start. Log out and back in, then try again. Nothing was charged.' };
    const apple = /purchase_failed:\s*(.+)$/.exec(m);
    if (apple && apple[1].trim()) return { kind: 'error', text: 'The App Store said: ' + apple[1].trim().replace(/\.?$/, '.') + ' Nothing was charged.' };
    return { kind: 'error', text: 'The purchase didn\'t go through. Nothing was charged.' };
  };
  AP.NOT_YET = 'Your purchase went through with Apple, but the program isn\'t in My programs yet. We\'ll keep trying. If it isn\'t there in an hour, tap Restore purchases or contact support.';
  // The server's answer after Apple charged (DB.appleProgramSync). finish = the transaction can be finished on the
  // phone: the sale is recorded, or the answer is final (retrying would change nothing). → { kind, text, finish }
  AP.afterServer = function (res) {
    const why = String((res && res.reason) || '');
    if (res && res.ok && res.kind === 'program') return res.duplicate
      ? { kind: 'already', finish: true, programId: res.programId, text: 'You already own this program. It\'s in My programs.' }
      : { kind: 'owned', finish: true, programId: res.programId, text: '' };
    if (why === 'refunded') return { kind: 'refunded', finish: true, text: 'Apple refunded this purchase, so the program is no longer yours.' };
    if (why === 'account_mismatch') return { kind: 'other_account', finish: true, text: 'This purchase belongs to a different POWALIFTA account. Log in with that account to use it.' };
    if (why === 'family_shared') return { kind: 'family', finish: true, text: 'Programs shared through Family Sharing can\'t be added. The person who bought it has it on their account.' };
    if (why === 'listing_not_on_sale') return { kind: 'not_on_sale', finish: true, text: 'Your purchase went through with Apple, but this program is no longer on sale, so it couldn\'t be added. We\'ve been told and will sort it out; contact support if you don\'t hear from us.' };
    if (why === 'sandbox_not_allowed') return { kind: 'sandbox', finish: true, text: 'This was a test purchase, and test purchases don\'t add programs to this account.' };
    if (why === 'revoked' || why === 'unknown_product') return { kind: 'refused', finish: true, text: 'The App Store says this purchase is no longer valid, so the program couldn\'t be added.' };
    // not_ready, record_failed, invalid_transaction (Apple's certificate not fetched on a cold start), the rate limit,
    // two-factor, offline: worth sending again.
    return { kind: 'retry', finish: false, text: AP.NOT_YET };
  };
  // The listings the app may show: those with an App Store product the App Store priced. Pure.
  AP.visibleIn = function (listings, byListing) {
    return (listings || []).filter(p => p && byListing && byListing[p.id] && byListing[p.id].displayPrice);
  };

  // ---- the app ----------------------------------------------------------------------------------------------------
  const inApp = () => document.documentElement.classList.contains('native') && !!(window.PowaNative && PowaNative.isNative && PowaNative.isNative());
  // The demo signs nobody in, so nothing can be owned: no purchase in the demo (a test may allow it on purpose).
  const allowed = () => inApp() && (!window._demoMode || window.__APPLE_PROGRAMS_DEMO_OK === true);
  const me = () => (typeof getCurrentUser === 'function' ? getCurrentUser() : null);
  const say = (text, ms) => { if (text && typeof toast === 'function') toast(text, ms); };
  const record = (msg, detail) => { try { if (window.__powaWarn) window.__powaWarn('apple program: ' + String(msg).slice(0, 160), detail || null); } catch (e) { /* none */ } };

  AP.priceOf = function (p) { const x = p && AP.byListing[p.id]; return x ? x.displayPrice : null; };
  AP.productOf = function (p) { const x = p && AP.byListing[p.id]; return x ? x.productId : null; };
  AP.visible = function (listings) { return AP.visibleIn(listings, AP.byListing); };

  // Which listings sell in the app, and the App Store's price for each. Sets html.apple-shop when at least one does.
  AP.load = async function () {
    AP.byListing = {}; AP.byProduct = {}; AP.on = false;
    if (!allowed()) { AP.loaded = true; return false; }
    try {
      if (PowaNative.iapSupported && !(await PowaNative.iapSupported())) { AP.loaded = true; return false; }
      const rows = await DB.listAppleProgramProducts();
      if (rows.length) {
        const info = await PowaNative.iapProgramProducts(rows.map(r => r.appleProductId));
        AP.info = info;
        const price = {}; (info.products || []).forEach(x => { if (x && x.id && x.displayPrice) price[x.id] = x.displayPrice; });
        rows.forEach(r => {
          AP.byProduct[r.appleProductId] = r.id;
          if (price[r.appleProductId]) AP.byListing[r.id] = { productId: r.appleProductId, displayPrice: price[r.appleProductId] };
        });
        if (info.error) record('products failed', { error: String(info.error).slice(0, 160), asked: rows.length });
      }
    } catch (e) { record('load failed', { message: String((e && e.message) || e).slice(0, 160) }); }
    AP.on = Object.keys(AP.byListing).length > 0;
    document.documentElement.classList.toggle('apple-shop', AP.on);
    AP.loaded = true;
    return AP.on;
  };

  // My programs from the server, with the sale just made kept in when the read lags behind it.
  async function refreshOwned(programId, saleId) {
    const u = me();
    if (!u || typeof Store === 'undefined') return;
    let rows = null;
    try { rows = await DB.listMyPurchases(u.id); } catch (e) { rows = null; }
    Store.update(s => {
      const list = Array.isArray(rows) ? rows : (s.myPurchases || []);
      if (programId && !list.some(x => x.marketplaceProgramId === programId && x.payoutStatus !== 'cancelled')) {
        list.unshift({ id: saleId || ('apple-' + Date.now()), marketplaceProgramId: programId, buyerId: u.id, payoutStatus: 'pending', provider: 'apple', createdAt: new Date().toISOString() });
      }
      s.myPurchases = list;
    });
  }

  // One signed transaction to the server; finished on the phone when the answer allows. → afterServer's answer
  async function send(jws, transactionId) {
    const res = await DB.appleProgramSync(jws);
    const out = AP.afterServer(res);
    out.server = res;
    if (out.finish && transactionId) { try { await PowaNative.iapFinishProgram(transactionId); } catch (e) { /* kept; sent again next launch */ } }
    return out;
  }

  // Buy one listing. opts.onOwned(listing, out) draws the ending ("You own it"). The button shows each step.
  AP.buy = async function (p, btn, opts) {
    opts = opts || {};
    const u = me();
    const productId = AP.productOf(p);
    if (!u || !productId) { say('This program can\'t be bought in the app right now.'); return { kind: 'unavailable' }; }
    if (AP.busy) return { kind: 'busy' };
    AP.busy = true;
    const label = btn ? btn.textContent : '';
    const step = (t) => { if (btn) { btn.disabled = true; btn.textContent = t; btn.setAttribute('aria-busy', 'true'); } };
    const done = () => { if (btn) { btn.disabled = false; btn.textContent = label; btn.removeAttribute('aria-busy'); } AP.busy = false; };
    // An earlier attempt's message never sits over this one's ending.
    try { document.querySelectorAll('.toast').forEach(x => x.remove()); } catch (e) { /* none */ }
    step('Waiting for the App Store…');
    let charged = false;
    try {
      const res = await PowaNative.iapPurchaseProgram(productId, u.id);
      if (res.state !== 'purchased' || !res.jws) {
        const t = AP.purchaseText(res.state === 'purchased' ? { state: 'error', message: 'unverified' } : res);
        done(); say(t.text, t.kind === 'pending' ? 9000 : 7000);
        if (t.kind === 'error' || t.kind === 'unavailable') record('purchase refused: ' + (res.message || res.state), { productId, state: res.state });
        return t;
      }
      charged = true;
      step('Adding it to My programs…');
      const out = await send(res.jws, res.transactionId);
      if (out.kind === 'owned' || out.kind === 'already') {
        await refreshOwned(out.programId || p.id, out.server && out.server.saleId);
        done();
        if (out.kind === 'already') say(out.text);
        if (opts.onOwned) opts.onOwned(p, out);
        return out;
      }
      done();
      say(out.text, 10000);
      record('purchased, not added: ' + String((out.server && out.server.reason) || out.kind), { productId, kind: out.kind, status: out.server && out.server.status });
      if (!out.finish) setTimeout(() => AP.syncOwned(), 60000);
      return out;
    } catch (e) {
      done();
      if (!charged) { const t = AP.purchaseText({ state: 'error', message: String((e && e.message) || e) }); say(t.text); return t; }
      say(AP.NOT_YET, 10000);
      record('purchased, client error', { productId, message: String((e && e.message) || e).slice(0, 160) });
      return { kind: 'retry' };
    }
  };

  // Restore purchases: every program this Apple ID owns, sent again. Says what happened.
  AP.restore = async function (btn) {
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Checking with the App Store…'; }
    const done = () => { if (btn) { btn.disabled = false; btn.textContent = label; } };
    try {
      const r = await PowaNative.iapProgramEntitlements(true);
      if (r.synced === false && r.syncError === 'userCancelled') { done(); return { kind: 'cancelled' }; }
      const ents = (r.entitlements || []).filter(e => e && e.jws);
      if (!ents.length) { done(); say(r.synced === false ? 'Couldn\'t reach the App Store. Try again.' : 'No programs were bought with this Apple ID.'); return { kind: 'none' }; }
      let added = 0, had = 0, other = 0, retry = 0, gone = 0;
      for (const e of ents) {
        const out = await send(e.jws, e.transactionId);
        if (out.kind === 'owned') added++; else if (out.kind === 'already') had++; else if (out.kind === 'other_account') other++; else if (out.kind === 'retry') retry++; else gone++;
      }
      if (added || had) await refreshOwned();
      done();
      const n = (k) => k + (k === 1 ? ' program' : ' programs');
      if (added) say('Restored: ' + n(added) + ' added to My programs.');
      else if (had && !retry && !other) say('Your programs are already in My programs.');
      else if (retry) say(AP.NOT_YET, 10000);
      else if (other) say('These purchases belong to a different POWALIFTA account. Log in with that account to use them.', 9000);
      else say('Nothing to restore: the App Store says those purchases are no longer valid.');
      if (AP.onChange) AP.onChange();
      return { kind: 'done', added, had, other, retry, gone };
    } catch (e) { done(); say('Couldn\'t restore. Try again later.'); return { kind: 'error' }; }
  };

  // Quietly, at start and after a failed send: programs this Apple ID owns that this account doesn't show yet.
  AP.syncOwned = async function () {
    if (!allowed() || !me()) return 0;
    let r;
    try { r = await PowaNative.iapProgramEntitlements(false); } catch (e) { return 0; }
    const owned = new Set(((typeof Store !== 'undefined' && Store.get().myPurchases) || []).filter(s => s.payoutStatus !== 'cancelled').map(s => s.marketplaceProgramId));
    let added = 0;
    for (const e of (r.entitlements || [])) {
      const listing = AP.byProduct[e.productId];
      if (listing && owned.has(listing)) { if (e.transactionId) PowaNative.iapFinishProgram(e.transactionId); continue; }
      const out = await send(e.jws, e.transactionId);
      if (out.kind === 'owned' || out.kind === 'already') added++;
    }
    if (added) { await refreshOwned(); if (AP.onChange) AP.onChange(); }
    return added;
  };

  // A program transaction StoreKit hands over by itself (Ask to Buy approved, a purchase left unfinished last time).
  AP.onTransaction = async function (ev) {
    if (!ev || !ev.jws || !allowed() || !me()) return;   // not signed in: left unfinished, sent at the next start
    const out = await send(ev.jws, ev.transactionId);
    if (out.kind === 'owned') {
      await refreshOwned(out.programId);
      const l = (typeof Store !== 'undefined' && (Store.get().marketplacePrograms || []).find(x => x.id === out.programId)) || null;
      say((l && l.title ? l.title : 'Your program') + ' is in My programs.');
      if (AP.onChange) AP.onChange();
    } else if (out.kind === 'already') { await refreshOwned(); }
    else if (out.kind !== 'retry') say(out.text, 9000);
  };

  AP.start = async function (opts) {
    opts = opts || {};
    AP.onChange = opts.onChange || null;
    if (!inApp()) return false;
    if (!AP._listening) {
      AP._listening = true;
      try {
        const P = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.PowaIAP;
        if (P && typeof P.addListener === 'function') P.addListener('iapProgramTransaction', (ev) => { AP.onTransaction(ev); });
      } catch (e) { /* an older shell */ }
    }
    const on = await AP.load();
    if (on) AP.syncOwned();
    if (AP.onChange) AP.onChange();
    return on;
  };

  window.ApplePrograms = AP;
})();
