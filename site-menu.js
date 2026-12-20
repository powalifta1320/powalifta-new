/* site-menu.js — the website bar's menu (19 Dec 2026), loaded by every public page with a bar and by the homepage's
   website (never inside the iPhone app, html.native, which shows its own welcome).

   Under 880 px the bar has room for the brand, Start free and one button: the menu. It opens a panel under the bar with
   the inside pages' four links (Coach demo, Guides, Questions, Pricing) and Log in. The markup is the same on every page
   (header.bar#nav: button.bar-menu, #siteMenu, .bar-scrim); site.css draws and animates it. Here: open and close, Esc and
   a tap outside close it and hand focus back to the button, the page under it doesn't scroll while it's open, and the
   page you're on is marked. No library. */
(function () {
  'use strict';
  var html = document.documentElement;
  if (html.classList.contains('native')) return;

  function init() {
    var btn = document.querySelector('.bar .bar-menu');
    var panel = btn && document.getElementById(btn.getAttribute('aria-controls'));
    if (!panel || btn.dataset.ready) return;
    btn.dataset.ready = '1';
    var bar = btn.closest('.bar');
    var scrim = bar.querySelector('.bar-scrim');
    var wide = window.matchMedia ? window.matchMedia('(min-width: 880px)') : null;
    var isOpen = false;

    // The page you're on (Guides, Questions): the same mark the bar's own links carry on a laptop.
    var here = location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
    panel.querySelectorAll('a[href]').forEach(function (a) {
      var u;
      try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return; }
      if (u.hash || u.search || u.pathname === '/') return;
      if (u.pathname.replace(/\.html$/, '') === here) a.setAttribute('aria-current', 'page');
    });

    function onKey(e) {
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); close(true); }
    }
    // A tap anywhere outside the panel and the button closes it (the scrim takes it, so nothing under it is pressed).
    function onDown(e) {
      var t = e.target;
      if (panel.contains(t) || btn.contains(t)) return;
      close(true);
      // Nothing to focus where the finger landed (the scrim, the bar's glass): keep the browser from moving focus off the button.
      if (!(t.closest && t.closest('a[href], button, input, select, textarea, [tabindex]'))) e.preventDefault();
    }
    // Focus leaving the panel by Tab (past its last link, or back before the button) closes it.
    function onFocusOut(e) {
      var to = e.relatedTarget;
      if (!to || panel.contains(to) || to === btn) return;
      close(false);
    }

    function open(byKey) {
      if (isOpen) return;
      isOpen = true;
      btn.setAttribute('aria-expanded', 'true');
      bar.classList.add('menu-on');
      html.classList.add('menu-open');
      document.addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onDown, true);
      bar.addEventListener('focusout', onFocusOut);
      // From the keyboard, straight into the list; from a finger, focus stays on the button (no ring flashes up).
      if (byKey) { var first = panel.querySelector('a:not([hidden])'); if (first) first.focus({ preventScroll: true }); }
    }
    function close(refocus) {
      if (!isOpen) return;
      isOpen = false;
      btn.setAttribute('aria-expanded', 'false');
      bar.classList.remove('menu-on');
      html.classList.remove('menu-open');
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
      bar.removeEventListener('focusout', onFocusOut);
      if (refocus) btn.focus({ preventScroll: true });
    }

    // detail 0: Enter or Space on the button, not a pointer.
    btn.addEventListener('click', function (e) { if (isOpen) close(false); else open(e.detail === 0); });
    // A link closes it first, so the page can scroll to #pricing and the homepage's Log in can open in place.
    panel.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a[href]')) close(false); });
    if (scrim) scrim.addEventListener('click', function () { close(true); btn.focus({ preventScroll: true }); });
    // Widened past the phone's bar (a tablet turned, a window dragged): the links are back in the bar.
    if (wide) {
      var onWide = function (e) { if (e.matches) close(false); };
      if (wide.addEventListener) wide.addEventListener('change', onWide); else if (wide.addListener) wide.addListener(onWide);
    }
    // Back from the next page (bfcache): never return to a locked page.
    window.addEventListener('pagehide', function () { close(false); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
