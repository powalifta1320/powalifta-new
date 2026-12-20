/* pay-links.js: GET PAID (beta, 19 Dec 2026). POWALIFTA never touches the money.
   - The coach keeps their own payment link (any https URL: a Stripe payment link, PayPal.me, Wise, Revolut) and/or a
     short "How to pay me", for every lifter or for one (Clients › How lifters pay you; a client's sheet).
   - When a lifter's next payment (the coach's ledger, client_billing.next_due) is 3 days away or less, the lifter's
     Coach screen shows "{Coach} · {package}", "{amount} due {date}", Pay (the coach's link, a new tab / Safari) or How
     to pay, and "I've paid". "I've paid" leaves a claim; the coach confirms it with one tap (Clients, the lifter's
     Client tile), which records the payment and moves the next due date one period on.
   - Apple 3.1.1: inside the iPhone app (_inRealApp on the lifter's side, html.native without web-app on the coach's)
     nothing about paying outside the App Store shows: the lifter sees at most "Payment due {date}" and "See your
     coach", the coach's link settings wear .web-only.
   - Before sql/migration-pay-links-2026-12-19.sql runs, every read says ready: false and the feature hides.
   - ?demo=1 (both dashboards): seeded here, no network.
   Coach-authored text: every link must pass safeUrl (https only), every word goes through esc(). */
(function () {
  'use strict';
  var WINDOW_DAYS = 3;
  var DAY = 86400000;
  function esc(s) { return typeof escHtml === 'function' ? escHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { return typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10); }
  function addDays(iso, n) { var t = Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z'); return isNaN(t) ? null : new Date(t + n * DAY).toISOString().slice(0, 10); }
  function daysBetween(a, b) { var x = Date.parse(String(a).slice(0, 10) + 'T12:00:00Z'), y = Date.parse(String(b).slice(0, 10) + 'T12:00:00Z'); return isNaN(x) || isNaN(y) ? null : Math.round((y - x) / DAY); }
  function first(n) { return String(n || '').trim().split(' ')[0] || 'Your coach'; }
  function money(c, cur) { return window.Clients && Clients.formatMoney ? Clients.formatMoney(c, cur) : (cur || 'USD') + ' ' + ((Number(c) || 0) / 100).toFixed(2); }
  function dateShort(iso) {
    if (!iso) return '';
    var d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
    if (isNaN(d)) return '';
    var o = { day: 'numeric', month: 'short' };
    if (String(iso).slice(0, 4) !== today().slice(0, 4)) o.year = 'numeric';
    return d.toLocaleDateString(undefined, o);
  }
  function localDay(ts) { var d = new Date(ts); return isNaN(d) ? String(ts || '').slice(0, 10) : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function agoWord(ts) { var n = daysBetween(localDay(ts), today()); return n == null ? '' : n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? n + ' days ago' : dateShort(localDay(ts)); }
  function demo() { return !!window._demoMode; }
  function reduced() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }

  // ===================================================================== pure (tests.html "pay links")
  // The coach's link as it may be opened: https only, a real host, no spaces, quotes, angle brackets, backticks or
  // backslashes, no user@ part, at most 500 characters (the table's own check, sql coach_pay_links_url_https). → the
  // link, or null.
  var URL_RE = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([\/?#][^\s<>"'`\\]*)?$/;
  function safeUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (s.length < 12 || s.length > 500 || !URL_RE.test(s)) return null;
    return s;
  }
  // The host a coach reads back ("pay.example.com"), never the whole link.
  function hostOf(u) { var s = safeUrl(u); if (!s) return ''; var m = /^https:\/\/([^\/?#:]+)/.exec(s); return m ? m[1].replace(/^www\./, '') : ''; }
  // Is a due date inside the card's window (3 days ahead, today, or overdue)?
  function inWindow(nextDue, todayIso) { var d = daysBetween(todayIso || today(), nextDue); return d != null && d <= WINDOW_DAYS; }
  // The lifter's card, in words. due: myPaymentDue's shape; o: { today, inApp }. → null (nothing to show) or
  // { inApp, title, line, when, state: 'due' | 'claimed', url, howTo }.
  function cardModel(due, o) {
    o = o || {};
    if (!due || !due.nextDue || !(Number(due.amountCents) > 0)) return null;
    var t = o.today || today(), days = daysBetween(t, due.nextDue);
    if (days == null || days > WINDOW_DAYS) return null;
    var when = days < 0 ? 'was due ' + dateShort(due.nextDue) : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : 'due ' + dateShort(due.nextDue);
    if (o.inApp) return { inApp: true, title: 'Payment ' + (days < 0 ? 'was due ' + dateShort(due.nextDue) : days === 0 ? 'due today' : 'due ' + dateShort(due.nextDue)), line: 'See your coach', state: 'due' };
    return {
      inApp: false,
      title: first(due.coachName) + ' \u00b7 ' + (due.package || 'Coaching'),
      line: money(due.amountCents, due.currency) + ' ' + when,
      when: when,
      state: due.claimedAt ? 'claimed' : 'due',
      claimedOn: due.claimedAt ? localDay(due.claimedAt) : null,
      url: safeUrl(due.url),
      howTo: due.howTo ? String(due.howTo).slice(0, 500) : null,
      coach: first(due.coachName)
    };
  }
  // The link a lifter gets: their own row, else the coach's usual one.
  function linkFor(links, aid) {
    var list = links || [];
    return list.find(function (l) { return l && l.athleteId === aid; }) || list.find(function (l) { return l && !l.athleteId; }) || null;
  }

  // ===================================================================== state
  var S = { coach: { ready: false, loaded: false, loading: null, links: [], claims: [] }, lifter: { ready: false, at: 0, due: null, loading: null } };

  // ===================================================================== the lifter (athlete.html, Coach)
  function inRealApp() {
    if (typeof _inRealApp === 'function') { try { return !!_inRealApp(); } catch (e) {} }
    var c = document.documentElement.classList;
    return c.contains('native') && !c.contains('web-app') && !c.contains('web-demo');
  }
  function lifterDemoDue() {
    var s = (window.Store && Store.get()) || {}, me = typeof user !== 'undefined' && user ? user : {};
    var coach = (s.coaches || []).find(function (c) { return c && c.id === me.coachId; }) || { name: 'Your coach' };
    return { coachName: coach.name, package: 'Online coaching', amountCents: 18000, currency: 'USD', nextDue: addDays(today(), 2),
      url: 'https://pay.example.com/demo-coach', howTo: 'Or by bank transfer: Demo Coaching Ltd, account 0000 0000 (demo details).', claimedAt: null };
  }
  function loadLifter(force) {
    var L = S.lifter;
    if (demo()) { if (!L.ready) { L.ready = true; L.due = lifterDemoDue(); } return Promise.resolve(L); }
    if (!force && L.at && Date.now() - L.at < 60000) return Promise.resolve(L);
    if (L.loading) return L.loading;
    if (!window.DB || !DB.myPaymentDue) return Promise.resolve(L);
    L.loading = DB.myPaymentDue().then(function (r) { L.ready = !!(r && r.ready); L.due = r && r.due; L.at = Date.now(); L.loading = null; return L; },
      function () { L.loading = null; return L; });
    return L.loading;
  }
  function lifterCardNode() {
    var L = S.lifter;
    if (!L.ready) return null;
    var m = cardModel(L.due, { inApp: inRealApp() });
    // Inside the iPhone app the lifter sees nothing about paying (Apple 3.1.1, owner's build of 20 Dec: safest is silence).
    if (!m || m.inApp) return null;
    var box = el('div', { class: 'ac-week pl-due' + (m.inApp ? ' is-app' : '') });
    var lab = uiLabel('Payment');
    lab.classList.add('ac-lab');
    if (!m.inApp) lab.appendChild(el('span', { class: 'pl-beta' }, 'Beta'));
    box.appendChild(lab);
    if (m.inApp) {
      var l0 = uiList([uiRow({ title: m.title, sub: m.line })]);
      l0.classList.add('ac-list');
      box.appendChild(l0);
      return box;
    }
    var row = uiRow({ title: m.title, sub: m.state === 'claimed' ? m.line + ' \u00b7 you told ' + m.coach + ' you paid ' + agoWord(L.due.claimedAt) : m.line });
    var list = uiList([row]);
    list.classList.add('ac-list');
    box.appendChild(list);
    if (m.state === 'claimed') {
      box.appendChild(el('p', { class: 'pl-fine' }, m.coach + ' confirms it on their side. Nothing more to do.'));
      return box;
    }
    var acts = el('div', { class: 'pl-acts' });
    if (m.url) {
      var pay = el('a', { class: 'btn btn-primary pl-pay', href: m.url, target: '_blank', rel: 'noopener noreferrer' }, 'Pay ' + money(L.due.amountCents, L.due.currency));
      acts.appendChild(pay);
    }
    var how = null, hb = null;
    if (m.howTo) {
      how = el('p', { class: 'pl-how', hidden: '' }, m.howTo);
      if (!m.url) how.removeAttribute('hidden');
      else {
        hb = el('button', { type: 'button', class: 'pl-quiet pl-other', 'aria-expanded': 'false' }, 'Other ways to pay');
        hb.addEventListener('click', function () { var open = how.hasAttribute('hidden'); if (open) how.removeAttribute('hidden'); else how.setAttribute('hidden', ''); hb.setAttribute('aria-expanded', open ? 'true' : 'false'); });
      }
    }
    var paid = el('button', { type: 'button', class: m.url ? 'pl-quiet pl-paid' : 'btn btn-primary pl-paid' }, 'I\u2019ve paid');
    paid.addEventListener('click', function () { claim(paid); });
    acts.appendChild(paid);
    if (hb) acts.appendChild(hb);
    if (how && !m.url) box.appendChild(how);
    box.appendChild(acts);
    if (how && m.url) box.appendChild(how);
    if (!m.url && !m.howTo) box.appendChild(el('p', { class: 'pl-fine' }, 'Pay ' + m.coach + ' the way you agreed, then tap I\u2019ve paid.'));
    else box.appendChild(el('p', { class: 'pl-fine' }, 'You pay ' + m.coach + ' directly. POWALIFTA never sees the money.'));
    return box;
  }
  function claim(btn) {
    var L = S.lifter, f = L.due ? first(L.due.coachName) : 'your coach';
    btn.disabled = true;
    var done = function (at) { L.due = Object.assign({}, L.due, { claimedAt: at || new Date().toISOString() }); paintLifter(); };
    if (demo()) { done(); toast('Demo: nothing sent. ' + f + ' would be asked to confirm.'); return; }
    DB.claimPayment().then(function (r) {
      if (r && r.ok) { done(r.claimedAt); toast('Sent. ' + f + ' will confirm it.'); }
      else { btn.disabled = false; toast('Couldn\u2019t send that. Check your connection and try again.'); }
    }, function () { btn.disabled = false; toast('Couldn\u2019t send that. Check your connection and try again.'); });
  }
  // Put the card in the Coach screen: under the coach's name (and bio), above This week.
  function placeLifter(area) {
    if (!area) return;
    var old = area.querySelector('.pl-due');
    var node = lifterCardNode();
    if (!node) { if (old) old.remove(); return; }
    if (old) { old.replaceWith(node); return; }
    var head = area.querySelector('.coach-head');
    if (!head) return;
    var after = area.querySelector('.coach-bio') || head;
    after.parentNode.insertBefore(node, after.nextSibling);
    if (!reduced() && typeof node.animate === 'function') { try { node.animate([{ opacity: 0.5, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }); } catch (e) {} }
  }
  function paintLifter() { placeLifter(document.getElementById('coachArea')); }
  // athlete-coach.js calls this after each Coach render: draw from what is known now, then read again (at most once a minute).
  function lifterCard(area) {
    if (typeof user === 'undefined' || !user || !user.coachId) return;
    placeLifter(area);
    loadLifter(false).then(function () { if (area.isConnected) placeLifter(area); });
  }

  // ===================================================================== the coach (coach.html)
  function coachId() { try { if (typeof user !== 'undefined' && user && user.id) return user.id; } catch (e) {} return (window._user && window._user.id) || null; }
  function st() { return (window.Store && Store.get()) || {}; }
  function rosterIds() { return (st().athletes || []).filter(function (a) { return a && a.id; }).map(function (a) { return a.id; }); }
  function athleteOf(aid) { return (st().athletes || []).find(function (a) { return a && a.id === aid; }) || { id: aid, name: 'Lifter' }; }
  function billingOf(aid) { return (st().clientBilling || []).find(function (b) { return b.athleteId === aid; }) || null; }
  function seedCoachDemo() {
    var C = S.coach, t = today();
    C.ready = true; C.loaded = true;
    C.links = [{ id: 'demo-pl-usual', athleteId: null, url: 'https://pay.example.com/demo-coach', howTo: 'Bank transfer: Demo Coaching Ltd, account 0000 0000 (demo details).' }];
    // One lifter told the coach they paid yesterday: the first whose payment is due within the card's window.
    var b = (st().clientBilling || []).filter(function (x) { return x && x.status === 'active' && x.nextDue && inWindow(x.nextDue, t) && rosterIds().indexOf(x.athleteId) >= 0; })
      .sort(function (x, y) { return String(x.nextDue).localeCompare(String(y.nextDue)); })[0];
    C.claims = b ? [{ id: 'demo-claim-1', athleteId: b.athleteId, dueOn: b.nextDue, amountCents: b.amountCents, currency: b.currency || 'USD', claimedAt: new Date(Date.now() - DAY).toISOString() }] : [];
  }
  function loadCoach(force) {
    var C = S.coach;
    if (demo()) { if (!C.loaded && (st().clientBilling || []).length) seedCoachDemo(); return Promise.resolve(C); }
    if (C.loading) return C.loading;
    if (C.loaded && !force) return Promise.resolve(C);
    var id = coachId();
    if (!id || !window.DB || !DB.listPayLinks || !DB.listPayClaims) return Promise.resolve(C);
    C.loading = Promise.all([DB.listPayLinks(id), DB.listPayClaims(id)]).then(function (r) {
      C.ready = !!(r[0].ready && r[1].ready); C.links = r[0].links || []; C.claims = r[1].claims || []; C.loaded = true; C.loading = null;
      changed();
      return C;
    }, function () { C.loading = null; return C; });
    return C.loading;
  }
  function changed() {
    if (window.ClientsUI && ClientsUI.refresh) { try { ClientsUI.refresh(); } catch (e) {} }
    if (typeof dkPaintRail === 'function') { try { dkPaintRail(); } catch (e) {} }
  }
  // Claims of lifters on the roster now, the oldest first.
  function claims() {
    var ids = rosterIds();
    return (S.coach.claims || []).filter(function (c) { return ids.indexOf(c.athleteId) >= 0; });
  }
  function claimCount() { return S.coach.ready ? claims().length : 0; }
  function claimOf(aid) { return claims().find(function (c) { return c.athleteId === aid; }) || null; }
  function avHtml(a) {
    var name = a.name || '?';
    if (a.avatarUrl) return '<span class="ui-av cs-face"><img src="' + esc(a.avatarUrl) + '" alt=""></span>';
    var hue = typeof avatarHue === 'function' ? avatarHue(name) : 0, ini = typeof initials === 'function' ? initials(name) : name.slice(0, 2).toUpperCase();
    return '<span class="ui-av cs-face av-h' + hue + '" data-name="' + esc(name) + '">' + esc(ini) + '</span>';
  }
  function claimLine(c) { return money(c.amountCents, c.currency) + ' \u00b7 due ' + dateShort(c.dueOn) + ' \u00b7 told you ' + agoWord(c.claimedAt); }

  // The Clients screen's block: lifters who say they paid (Confirm, Not yet), then how lifters pay you (web only).
  // o: { phone, part: 'claims' (only who says they paid) | 'setup' (only How lifters pay you) | both when not given }.
  function clientsBlockHtml(o) {
    o = o || {};
    var C = S.coach;
    if (!C.loaded) loadCoach(false);
    if (!C.ready) return '';
    var list = claims(), html = '<div class="pl-zone pl-block' + (o.phone ? ' is-phone' : ' is-desk') + (o.part === 'setup' ? ' is-setup web-only' : '') + '">';
    if (o.part === 'setup') list = [];
    if (o.part === 'claims' && !list.length) return '';
    if (list.length) {
      html += '<div class="pl-claims' + (o.phone ? ' ca-sec' : '') + '"><div class="pl-h' + (o.phone ? ' ca-h' : '') + '"><h2>Says they paid</h2><span class="pl-beta">Beta</span><span class="pl-h-n">' + list.length + '</span></div>' +
        list.map(function (c) {
          var a = athleteOf(c.athleteId);
          return '<div class="pl-claim">' + avHtml(a) + '<span class="pl-claim-tx"><b>' + esc(a.name) + '</b><span>' + esc(claimLine(c)) + '</span></span>' +
            '<span class="pl-claim-acts"><button type="button" class="pl-quiet" data-pl="dismiss" data-id="' + esc(c.id) + '">Not yet</button>' +
            '<button type="button" class="cl-btn pl-confirm" data-pl="confirm" data-id="' + esc(c.id) + '">Confirm</button></span></div>';
        }).join('') + '</div>';
    }
    if (o.part === 'claims') return html + '</div>';
    var usual = (C.links || []).find(function (l) { return !l.athleteId; }) || null;
    var own = (C.links || []).filter(function (l) { return l.athleteId && rosterIds().indexOf(l.athleteId) >= 0; }).length;
    var sub = usual ? [usual.url ? hostOf(usual.url) : '', usual.howTo ? 'How to pay text' : ''].filter(Boolean).join(' \u00b7 ') + (own ? ' \u00b7 ' + own + ' lifter' + (own === 1 ? '' : 's') + ' with their own' : '')
      : 'Not set up: lifters see their due date and no Pay button';
    html += '<button type="button" class="pl-set web-only" data-pl="settings"><span class="pl-set-tx"><b>How lifters pay you <span class="pl-beta">Beta</span></b><span>' + esc(sub) + '</span></span>' +
      '<span class="pl-set-go">' + (usual ? 'Edit' : 'Set up') + '</span></button>';
    return html + '</div>';
  }
  // A lifter's Client tile: one line when they say they paid.
  function sectionLineHtml(aid) {
    var c = S.coach.ready ? claimOf(aid) : null;
    if (!c) return '';
    return '<div class="pl-zone pl-tline"><span><b>Says they paid</b> ' + esc(claimLine(c)) + '</span><button type="button" class="pl-quiet" data-pl="dismiss" data-id="' + esc(c.id) + '">Not yet</button>' +
      '<button type="button" class="cl-btn pl-confirm" data-pl="confirm" data-id="' + esc(c.id) + '">Confirm</button></div>';
  }
  // A client's sheet: their link (theirs, or your usual one). Web only; null before the file runs.
  function clientRow(aid, close) {
    var C = S.coach;
    if (!C.ready || typeof uiRow !== 'function') return null;
    var mine = (C.links || []).find(function (l) { return l.athleteId === aid; }), usual = (C.links || []).find(function (l) { return !l.athleteId; });
    var sub = mine ? 'Their own' + (mine.url ? ': ' + hostOf(mine.url) : ': how to pay text') : usual ? 'Your usual' + (usual.url ? ': ' + hostOf(usual.url) : ' how to pay text') : 'Not set up';
    var r = uiRow({ title: 'Payment link', sub: sub, end: 'Beta', chevron: true, onClick: function () { if (close) close(); openSettings(aid); } });
    r.classList.add('web-only', 'pl-crow');
    return r;
  }

  // The settings sheet: the usual link (aid null) or one lifter's.
  function openSettings(aid) {
    if (typeof uiSheet !== 'function') return;
    var C = S.coach, a = aid ? athleteOf(aid) : null, cur = (C.links || []).find(function (l) { return aid ? l.athleteId === aid : !l.athleteId; }) || null;
    var deskNow = typeof isDesk === 'function' && isDesk();
    uiSheet(a ? 'How ' + first(a.name) + ' pays you' : 'How lifters pay you', function (sheet, close) {
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, a
        ? 'Only for ' + first(a.name) + '. Leave both empty to use your usual link.'
        : 'Beta. Your own link: a Stripe payment link, PayPal.me, Wise, Revolut. Lifters see Pay from 3 days before a payment is due. POWALIFTA never touches the money.'));
      var url = el('input', { type: 'url', class: 'cs-in', maxlength: '500', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://', 'aria-label': 'Payment link', value: (cur && cur.url) || '' });
      var how = el('textarea', { class: 'cs-in pl-ta', maxlength: '500', rows: '3', placeholder: 'Bank transfer: name, account number, reference', 'aria-label': 'How to pay me' });
      how.value = (cur && cur.howTo) || '';
      var f1 = el('label', { class: 'cs-field' }, el('span', { class: 'cs-fl' }, 'Payment link'), url, el('span', { class: 'cs-fh' }, 'Starts with https://'));
      var f2 = el('label', { class: 'cs-field' }, el('span', { class: 'cs-fl' }, 'How to pay me'), how, el('span', { class: 'cs-fh' }, 'Optional. Shown when there\u2019s no link, or under Other ways to pay.'));
      sheet.appendChild(f1); sheet.appendChild(f2);
      var save = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button' }, 'Save');
      save.addEventListener('click', function () {
        var u = url.value.trim(), h = how.value.trim();
        if (u && !/^https?:\/\//i.test(u) && /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(\/.*)?$/.test(u)) u = 'https://' + u;   // "paypal.me/name"
        if (u && !safeUrl(u)) { url.focus(); toast('Use a link that starts with https://'); return; }
        save.disabled = true;
        saveLink(aid, u || null, h || null).then(function (ok) { save.disabled = false; if (ok) close(); });
      });
      if (cur) {
        var rm = el('button', { type: 'button', class: 'ui-text-btn cs-lead-no' }, a ? 'Use my usual link' : 'Remove');
        rm.addEventListener('click', function () { saveLink(aid, null, null).then(function (ok) { if (ok) close(); }); });
        if (deskNow) sheet.appendChild(el('div', { class: 'cs-lead-acts is-desk' }, rm, save));
        else { sheet.appendChild(save); sheet.appendChild(el('div', { class: 'pl-rmrow' }, rm)); }
      } else sheet.appendChild(save);
    }, { cls: 'cs-sheet pl-sheet' });
  }
  function saveLink(aid, url, how) {
    var C = S.coach;
    var apply = function (id) {
      C.links = (C.links || []).filter(function (l) { return aid ? l.athleteId !== aid : !!l.athleteId; });
      if (url || how) C.links.push({ id: id || 'local-pl-' + Date.now(), athleteId: aid || null, url: url, howTo: how });
      changed();
    };
    if (demo()) { apply(); toast(url || how ? 'Saved (demo: nothing sent)' : 'Removed (demo)'); return Promise.resolve(true); }
    return DB.savePayLink(aid || null, url, how).then(function (r) {
      if (r && r.ok) { apply(r.id); toast(url || how ? 'Saved' : 'Removed'); return true; }
      toast(r && r.notReady ? 'Get paid switches on with the next update' : 'Couldn\u2019t save that. Check the link and your connection.');
      return false;
    }, function () { toast('Couldn\u2019t save that. Check your connection.'); return false; });
  }

  // Confirm: the payment in the ledger, the next due date one period on, the claim gone.
  function confirm(id, btn) {
    var C = S.coach, c = (C.claims || []).find(function (x) { return x.id === id; });
    if (!c) return;
    var a = athleteOf(c.athleteId), b = billingOf(c.athleteId);
    if (btn) btn.disabled = true;
    var land = function (payment, nextDue, dueDay) {
      C.claims = (C.claims || []).filter(function (x) { return x.id !== id; });
      Store.update(function (s) {
        s.clientPayments = [Object.assign({ coachId: coachId(), athleteId: c.athleteId }, payment)].concat(s.clientPayments || []);
        (s.clientBilling || []).forEach(function (x) { if (x.athleteId === c.athleteId && x.nextDue === c.dueOn) { x.nextDue = nextDue; x.dueDay = dueDay; } });
      });
      changed();
      toast(first(a.name) + ' paid ' + money(c.amountCents, c.currency) + (nextDue ? ' \u00b7 next ' + dateShort(nextDue) : ''));
    };
    if (demo()) {
      var paidOn = localDay(c.claimedAt), nb = b && window.Clients ? Clients.recordPayment(b, { paidOn: paidOn }) : null;
      land({ id: 'demo-cpay-claim-' + Date.now(), amountCents: c.amountCents, currency: c.currency, paidOn: paidOn, method: null, period: null, note: 'Lifter said they paid', createdAt: new Date().toISOString() },
        b && b.nextDue === c.dueOn && nb ? nb.nextDue : b && b.nextDue, nb ? nb.dueDay : b && b.dueDay);
      return;
    }
    DB.confirmPayClaim(id, null).then(function (r) {
      if (r && r.ok) land(r.payment, r.nextDue, r.dueDay);
      else { if (btn) btn.disabled = false; toast('Couldn\u2019t confirm that. Check your connection and try again.'); }
    }, function () { if (btn) btn.disabled = false; toast('Couldn\u2019t confirm that. Check your connection and try again.'); });
  }
  // Not yet: the claim goes; the lifter can say so again.
  function dismiss(id) {
    var C = S.coach, c = (C.claims || []).find(function (x) { return x.id === id; });
    if (!c) return;
    var put = C.claims.slice();
    C.claims = C.claims.filter(function (x) { return x.id !== id; });
    changed();
    var f = first(athleteOf(c.athleteId).name);
    if (demo()) { toast('Cleared. ' + f + ' can tell you again (demo).'); return; }
    DB.dismissPayClaim(id).then(function (r) {
      if (r && r.ok) toast('Cleared. ' + f + ' can tell you again.');
      else { C.claims = put; changed(); toast('Couldn\u2019t clear that. Try again.'); }
    }, function () { C.claims = put; changed(); });
  }

  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('[data-pl]');
    if (!b || !b.closest('.pl-zone')) return;
    e.stopPropagation();
    var k = b.getAttribute('data-pl'), id = b.getAttribute('data-id');
    if (k === 'confirm') confirm(id, b);
    else if (k === 'dismiss') dismiss(id);
    else if (k === 'settings') openSettings(null);
  });

  // The coach's page: read once the coach is known (the demo seeds once the ledger is in the Store).
  if (window.ClientsUI !== undefined || /coach\.html/.test(location.pathname)) {
    var tries = 0, t = setInterval(function () {
      if (coachId() && (demo() ? (st().clientBilling || []).length : true)) { clearInterval(t); loadCoach(false).then(changed); }
      else if (++tries > 100) clearInterval(t);
    }, 150);
  }

  window.PayLinks = {
    safeUrl: safeUrl, hostOf: hostOf, inWindow: inWindow, cardModel: cardModel, linkFor: linkFor,
    lifterCard: lifterCard, loadLifter: loadLifter,
    loadCoach: loadCoach, clientsBlockHtml: clientsBlockHtml, sectionLineHtml: sectionLineHtml, clientRow: clientRow,
    claimCount: claimCount, openSettings: openSettings, confirm: confirm, dismiss: dismiss,
    _state: S
  };
})();
