/* purchase-pending.js: buying a program can't end on a dead end (13 Dec 2026, the owner: "lets say they get a call mid
   purchase or post purchase... nothing should go wrong").
   - startCheckout(listing, user): asks the database for a checkout token for this account (program_checkout_start), puts
     it in the Lemon Squeezy URL (checkout[custom][checkout]) beside the old user_id + listing id, notes on this device
     that a purchase was started, then opens the checkout. The token makes the program reach THIS account whatever
     email is typed at checkout (ls-marketplace-webhook).
   - A purchase started here and not yet in the account shows in My programs as "Waiting for <program>", and the page
     checks by itself (3 s, 5 s, 8 s ... then every minute, and at once when the tab comes back) until it lands: then
     the existing "You own it" sheet. After 15 minutes it says it's taking longer and how to reach us; the buyer can
     remove it if they never finished paying. Nothing to reload, never an empty screen.
   - Held orders paid with this account's confirmed email (paid before signing up) are claimed on each check.
   Plain script, no build step. Reads window.DB; draws with plain DOM. Stored per account: localStorage
   'powa-pending-purchase' = [{ id, title, at, uid }] (24 h at most). */
(function () {
  'use strict';
  var KEY = 'powa-pending-purchase';
  var KEEP_MS = 24 * 3600000, SLOW_MS = 15 * 60000;
  var STEPS = [3000, 5000, 8000, 13000, 20000, 30000, 45000];
  var CONTACT = 'powalifta1320@gmail.com';

  function now() { return Date.now(); }
  function readAll() {
    try { var a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeAll(a) { try { if (a.length) localStorage.setItem(KEY, JSON.stringify(a.slice(-5))); else localStorage.removeItem(KEY); } catch (e) {} }
  // This account's purchases started on this device and not too old.
  function pending(uid) {
    var t = now();
    var all = readAll().filter(function (p) { return p && p.id && t - (p.at || 0) < KEEP_MS; });
    writeAll(all);
    return all.filter(function (p) { return !uid || !p.uid || p.uid === uid; });
  }
  function add(p) {
    var all = readAll().filter(function (x) { return x && x.id !== p.id; });
    all.push({ id: String(p.id), title: String(p.title || '').slice(0, 120), at: now(), uid: p.uid || null });
    writeAll(all);
  }
  function clear(id) { writeAll(readAll().filter(function (x) { return x && x.id !== id; })); }

  // Builds the Lemon Squeezy URL for one listing and one account (token optional).
  function checkoutUrl(base, listing, user, token) {
    var url = new URL(base);
    if (user.email) url.searchParams.set('checkout[email]', user.email);
    url.searchParams.set('checkout[custom][user_id]', user.id);
    url.searchParams.set('checkout[custom][marketplace_program_id]', listing.id);
    if (token) url.searchParams.set('checkout[custom][checkout]', token);
    if (user.name) url.searchParams.set('checkout[name]', user.name);
    return url.toString();
  }

  // Opens the checkout. opts.go(url) to navigate (tests), opts.onRefused(msg).
  async function startCheckout(listing, user, opts) {
    opts = opts || {};
    if (!listing || !listing.lsCheckoutUrl || !user || !user.id) return false;
    var res = null;
    try { res = window.DB && DB.programCheckoutStart ? await DB.programCheckoutStart(listing.id) : null; } catch (e) { res = null; }
    if (res && res.refused) { if (opts.onRefused) opts.onRefused(res.refused); return false; }
    add({ id: listing.id, title: listing.title, uid: user.id });
    var url = checkoutUrl(listing.lsCheckoutUrl, listing, user, res && res.token);
    (opts.go || function (u) { window.location.href = u; })(url);
    return true;
  }

  // Watches until every pending purchase is owned. opts: { uid, owned() -> Set of listing ids, refresh() -> Promise
  // (re-read the purchases into the Store), onOwned(id), onChange() }. Returns stop().
  var _timer = null, _stopped = false, _step = 0, _busy = false, _opts = null;
  function _onVis() { if (!document.hidden && _opts && !_stopped) { _step = 0; _tick(); } }
  async function _tick() {
    if (_stopped || !_opts || _busy) return;
    clearTimeout(_timer);
    var left = pending(_opts.uid).filter(function (p) { return !_opts.owned().has(p.id); });
    if (!left.length) { stop(); return; }
    _busy = true;
    try {
      try { if (window.DB && DB.claimHeldPurchases) await DB.claimHeldPurchases(); } catch (e) {}
      await _opts.refresh();
    } catch (e) { /* offline or a blip: the next tick tries again */ }
    _busy = false;
    var own = _opts.owned();
    left.forEach(function (p) { if (own.has(p.id)) { clear(p.id); try { _opts.onOwned && _opts.onOwned(p.id); } catch (e) {} } });
    try { _opts.onChange && _opts.onChange(); } catch (e) {}
    var still = pending(_opts.uid).filter(function (p) { return !own.has(p.id); });
    if (!still.length) { stop(); return; }
    var wait = _step < STEPS.length ? STEPS[_step] : 60000;
    _step++;
    _timer = setTimeout(_tick, wait);
  }
  function watch(opts) {
    stop();
    _opts = opts; _stopped = false; _step = 0;
    document.addEventListener('visibilitychange', _onVis);
    window.addEventListener('online', _onVis);
    _timer = setTimeout(_tick, 1200);
    return stop;
  }
  function stop() {
    _stopped = true; clearTimeout(_timer);
    document.removeEventListener('visibilitychange', _onVis);
    window.removeEventListener('online', _onVis);
  }
  function checkNow() { _step = 0; _stopped = false; if (_opts) { document.addEventListener('visibilitychange', _onVis); _tick(); } }

  // The card for one pending purchase: words that never claim the payment went through (the tab may have been closed
  // before paying), one action, a way out.
  function card(p, opts) {
    opts = opts || {};
    var slow = now() - (p.at || 0) > SLOW_MS;
    var box = document.createElement('div');
    box.className = 'pp-card' + (slow ? ' pp-slow' : '');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.dataset.pending = p.id;
    var h = document.createElement('p'); h.className = 'pp-title';
    h.textContent = slow ? (p.title || 'Your program') + ' is taking longer than usual' : 'Adding ' + (p.title || 'your program') + ' to your account';
    var t = document.createElement('p'); t.className = 'pp-text';
    t.textContent = slow
      ? 'Payments sometimes take a few minutes to reach us, and we keep checking. If you paid and it isn\'t here within the hour, email us and we\'ll add it by hand.'
      : 'If you finished paying, it lands here in a minute or two. This page updates by itself; you can leave it open or come back later.';
    box.appendChild(h); box.appendChild(t);
    var row = document.createElement('div'); row.className = 'pp-actions';
    if (slow) {
      var again = document.createElement('button'); again.type = 'button'; again.className = 'btn btn-primary pp-again'; again.textContent = 'Check again';
      again.addEventListener('click', function () { again.disabled = true; again.textContent = 'Checking…'; checkNow(); setTimeout(function () { again.disabled = false; again.textContent = 'Check again'; }, 4000); });
      row.appendChild(again);
      var mail = document.createElement('a'); mail.className = 'pp-mail'; mail.textContent = 'Email us';
      mail.href = 'mailto:' + CONTACT + '?subject=' + encodeURIComponent('My program purchase') + '&body=' + encodeURIComponent('I bought ' + (p.title || 'a program') + ' and it isn\'t in My programs yet.');
      row.appendChild(mail);
    } else {
      var dot = document.createElement('span'); dot.className = 'pp-dot'; dot.setAttribute('aria-hidden', 'true');
      row.appendChild(dot);
      var w = document.createElement('span'); w.className = 'pp-wait'; w.textContent = 'Checking';
      row.appendChild(w);
    }
    var x = document.createElement('button'); x.type = 'button'; x.className = 'ui-text-btn pp-remove'; x.textContent = 'I didn\'t finish paying';
    x.addEventListener('click', function () { clear(p.id); if (opts.onRemove) opts.onRemove(p.id); });
    row.appendChild(x);
    box.appendChild(row);
    return box;
  }

  window.PowaPurchase = { KEY: KEY, SLOW_MS: SLOW_MS, pending: pending, add: add, clear: clear, checkoutUrl: checkoutUrl, startCheckout: startCheckout,
    watch: watch, stop: stop, checkNow: checkNow, card: card };
})();
