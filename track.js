/* track.js: the funnel's custom events (13 Dec 2026), one tiny file for every page.

   powaTrack(name, props, opts)  sends one Plausible custom event, or does nothing. Returns true when it was sent.
   powaTrackOnce(name, marker, props, opts)  the same, at most once per account in this browser: a milestone.
   powaTrackSource()  where the reader came from to sign up (hero, bar, pricing, close, a page's name), else 'direct'.

   It does nothing (silently) when: Plausible isn't on the page (an ad-blocker, the iPhone bundle, where
   native/copy-web.sh strips the tag; the stub's queue then just stays unsent), inside the iPhone app (html.native),
   the reader chose "Essential only" (Plausible's own plausible_ignore flag, cookie-consent.js), the page is framed
   (the test harness, a demo in an iframe), or the host is not powalifta.com (localhost, previews, staging). An event
   marked as a sign-up, program, invite, session or plan milestone never fires in a demo (?demo=1, window._demoMode)
   unless opts.demo is true (the demo's own events).

   Never personal data: props are a short allow-list of keys (role, kind, plan, source, method, action, store), each a
   short plain word; anything else, or any value that looks like an email, a long number or an id, is dropped.
   powaTrackOnce keys its flag by a one-way hash (FNV-1a, 32 bit) of the marker (an account id or an email), kept only
   in this browser's localStorage ('powa-ev:<event>:<hash>'); the marker itself is never stored or sent.

   Plausible's script (script.manual.js, the legacy tag) accepts plausible('Event name', { props, callback }). A goal of
   the same name must exist in Plausible's site settings for the event to show (docs/funnel-tracking.md). */
(function () {
  'use strict';
  var W = window, D = document;
  var KEYS = { role: 1, kind: 1, plan: 1, source: 1, method: 1, action: 1, store: 1 };
  var VALUE = /^[a-z][a-z0-9-]{0,31}$/;   // a plain word or two joined by a hyphen: 'coach', 'vs-google-sheets'

  function hostOk() {
    if (W.__powaTrackTest) return true;   // the browser test's switch (test/site-trust.browser.mjs), never set on the site
    return /(^|\.)powalifta\.com$/.test(location.hostname);
  }
  function framed() { try { return W.top !== W.self; } catch (e) { return true; } }
  function optedOut() { try { return localStorage.getItem('plausible_ignore') === 'true'; } catch (e) { return false; } }
  function inDemo() { return !!W._demoMode || /[?&]demo=1\b/.test(location.search); }
  function off(opts) {
    if (typeof W.plausible !== 'function') return true;
    if (D.documentElement.classList.contains('native') && !D.documentElement.classList.contains('web-app')) return true;
    if (!hostOk() || framed() || optedOut()) return true;
    if (inDemo() && !(opts && opts.demo)) return true;
    return false;
  }
  function clean(props) {
    var out = {}, n = 0;
    if (!props || typeof props !== 'object') return null;
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (!KEYS[k] || v == null) return;
      v = String(v).toLowerCase();
      if (!VALUE.test(v) || /\d{5,}/.test(v)) return;
      out[k] = v; n++;
    });
    return n ? out : null;
  }

  function powaTrack(name, props, opts) {
    opts = opts || {};
    var done = typeof opts.callback === 'function' ? opts.callback : null;
    try {
      if (!name || off(opts)) { if (done) done(); return false; }
      var o = {}, p = clean(props);
      if (p) o.props = p;
      if (done) {
        // Plausible calls back once sent (or ignored); a script that never loaded never does, so a link waits 350 ms at most.
        var called = false, once = function () { if (!called) { called = true; done(); } };
        o.callback = once;
        setTimeout(once, 350);
      }
      W.plausible(String(name), o);
      return true;
    } catch (e) { if (done) done(); return false; }
  }

  function fnv(s) {
    var h = 0x811c9dc5;
    s = String(s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function powaTrackOnce(name, marker, props, opts) {
    var key = 'powa-ev:' + String(name).toLowerCase().replace(/\s+/g, '-') + ':' + fnv(marker == null ? 'browser' : String(marker).trim().toLowerCase());
    try { if (localStorage.getItem(key)) { if (opts && opts.callback) opts.callback(); return false; } } catch (e) {}
    var sent = powaTrack(name, props, opts);
    if (sent) { try { localStorage.setItem(key, '1'); } catch (e) {} }
    return sent;
  }

  // Where a sign-up began: the control the reader pressed (data-track-source on it or around it), else a source another
  // page left for this one (a Start free on an inside page sets it as it is clicked), else 'direct'.
  function powaTrackSource(el) {
    var s = el && el.closest ? el.closest('[data-track-source]') : null;
    if (s) return s.getAttribute('data-track-source');
    try { var left = sessionStorage.getItem('powa-track-src'); if (left) return left; } catch (e) {}
    return 'direct';
  }

  // Declared links: <a data-track="Demo opened" data-track-props="role:coach"> (source from data-track-source around
  // it). A plain left click waits for the event (350 ms at most) before it leaves; a new-tab click just sends it.
  D.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var src = t.closest('a[href][data-track-source]');
    if (src && /#signup/.test(src.getAttribute('href') || '')) { try { sessionStorage.setItem('powa-track-src', src.getAttribute('data-track-source')); } catch (x) {} }
    var a = t.closest('[data-track]');
    if (!a || e.defaultPrevented) return;
    var props = {};
    String(a.getAttribute('data-track-props') || '').split(',').forEach(function (kv) { var i = kv.indexOf(':'); if (i > 0) props[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); });
    if (!props.source) props.source = powaTrackSource(a);
    var href = a.tagName === 'A' ? a.getAttribute('href') : null;
    var plain = href && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && (!a.target || a.target === '_self') && !/^#/.test(href);
    if (plain && !off()) {
      e.preventDefault();
      powaTrack(a.getAttribute('data-track'), props, { callback: function () { location.href = a.href; } });
    } else {
      powaTrack(a.getAttribute('data-track'), props);
    }
  }, true);

  W.powaTrack = powaTrack;
  W.powaTrackOnce = powaTrackOnce;
  W.powaTrackSource = powaTrackSource;
  W.__powaTrackHash = fnv;
})();
