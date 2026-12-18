// coach-page-editor.js: the coach's "My public page" (14 Dec 2026), loaded by coach.html. One sheet, phone and laptop:
// the address (powalifta.com/@handle, checked as typed), a short line, up to 4 services, an optional website,
// applications on or off, which results and lifters' words to show, Published, a live preview, Copy link, the
// Instagram bio hint and a QR code (qr.js, already in the app). Rules: coach-page-core.js; the database enforces them
// (sql/migration-coach-page-2026-12-14.sql). Before that migration runs the sheet says the page switches on with the
// next update and offers the old profile link.
//   CoachPage.youRow()                    the phone's You › Coaching row
//   CoachPage.deskRow(dkSetRow, dkBtn)    the laptop's Settings › Profile row
//   CoachPage.open()                      the sheet (coach.html#page opens it too)
// Published = reachable by its link. Find a coach = the separate "Show me in Find a coach" switch (directory_listed).
(function () {
  'use strict';
  var C = window.CoachPageCore;
  var S = { loaded: false, ready: null, row: null, lifters: [], loading: null };
  var BLANK = { handle: '', published: false, headline: '', services: [], link_url: '', show_results: true, show_counts: true, applications_open: true };

  function me() { try { if (typeof user !== 'undefined' && user) return user; } catch (e) {} return window._user || null; }
  function demo() { return !!window._demoMode; }
  function first(n) { return String(n || '').trim().split(/\s+/)[0] || 'the lifter'; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isDesk() { return document.documentElement.classList.contains('desk'); }

  function style() {
    if (document.getElementById('cpeStyle')) return;
    var s = document.createElement('style');
    s.id = 'cpeStyle';
    s.textContent = [
      '.cpe .cpe-sec{margin:22px 4px 0}.cpe .cpe-sec>h4{margin:0 0 8px;font-size:17px;font-weight:700;letter-spacing:-.01em}',
      '.cpe .cpe-p{margin:0 0 10px;font-size:14px;line-height:1.45;color:var(--text-3)}',
      '.cpe label.cpe-l{display:block;margin:12px 0 6px;font-size:14px;font-weight:650;color:var(--text-2);text-transform:none;letter-spacing:0}',
      '.cpe input[type=text],.cpe input[type=url],.cpe textarea{width:100%;box-sizing:border-box}',
      '.cpe .cpe-handle{display:flex;align-items:center;gap:0;border-radius:12px;box-shadow:inset 0 0 0 1px var(--line-2);padding-left:12px}',
      '.cpe .cpe-handle span{flex:none;color:var(--text-3);font-size:16px}.cpe .cpe-handle input{flex:1;min-width:0;border:0!important;box-shadow:none!important;background:none!important;padding-left:0!important;text-indent:0}',
      '.cpe .cpe-say{min-height:20px;margin:6px 0 0;font-size:14px;color:var(--text-3)}.cpe .cpe-say.is-ok{color:var(--ok,#34d982)}.cpe .cpe-say.is-bad{color:var(--soft-alert,#ff8f80)}',
      '.cpe .cpe-svc{padding:12px 0;border-top:1px solid var(--line)}.cpe .cpe-svc:first-of-type{border-top:0}',
      '.cpe .cpe-svc-h{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;font-weight:650;color:var(--text-2)}',
      '.cpe .cpe-svc input,.cpe .cpe-svc textarea{margin-top:8px}',
      '.cpe .cpe-link{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:14px;border-radius:14px;background:var(--fill-1,rgba(127,127,127,.08))}',
      '.cpe .cpe-link b{flex:1 1 100%;font-size:17px;word-break:break-all}.cpe .cpe-qr{width:132px;height:132px;border-radius:10px;overflow:hidden;background:#fff}',
      '.cpe .cpe-qr svg{width:100%;height:100%;display:block}',
      '.cpe .cpe-prev{margin-top:10px;border-radius:14px;overflow:hidden;box-shadow:0 0 0 1px var(--line-2)}',
      '.cpe .cpe-prev iframe{display:block;width:100%;height:560px;border:0;background:#fff}',
      '.cpe .cpe-foot{position:sticky;bottom:calc(-18px - env(safe-area-inset-bottom));margin:22px -16px 0;padding:12px 16px calc(14px + env(safe-area-inset-bottom));background:var(--bg-1,var(--bg));box-shadow:0 -1px 0 var(--line)}',
      '.cpe .cpe-foot .cpe-msg{min-height:18px;margin:0 0 8px;font-size:14px;color:var(--text-3)}.cpe .cpe-foot .cpe-msg.is-bad{color:var(--soft-alert,#ff8f80)}',
      '.cpe .ui-row .ui-row-sub{white-space:normal}',
      'html.desk .ui-sheet.cpe{max-width:640px;margin-inline:auto}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---------- data ----------
  function demoState() {
    var d = C.demoPage({});
    return {
      row: { handle: d.page.handle, published: true, headline: d.page.headline, services: d.page.services, link_url: '', show_results: true, show_counts: true, applications_open: true },
      lifters: [
        { athlete_id: 'demo-a1', display_name: 'Arjun M.', show_results: true, coach_hides_results: false, testimonial: null },
        { athlete_id: 'demo-a2', display_name: 'Sarah K.', show_results: true, coach_hides_results: false, testimonial: d.testimonials[0].text, coach_shows_testimonial: true },
        { athlete_id: 'demo-a3', display_name: 'Tom B.', show_results: true, coach_hides_results: false, testimonial: d.testimonials[1].text, coach_shows_testimonial: true },
        { athlete_id: 'demo-a4', display_name: 'Nina P.', show_results: true, coach_hides_results: true, testimonial: 'Sam rewrote my week twice when work went mad. Never made me feel bad about it.', coach_shows_testimonial: false }
      ]
    };
  }
  function load(force) {
    if (S.loading && !force) return S.loading;
    var u = me();
    if (!u) return Promise.resolve(S);
    if (demo()) {
      // The demo page is the demo coach's own (Sam Ellis, @sam.ellis). Any other demo account (?fresh=1, a brand-new
      // coach) has no page yet: it never shows another coach's handle.
      if (!S.loaded) {
        var mineDemo = u.id === 'demo-coach' && u.name === 'Sam Ellis', d = mineDemo ? demoState() : { row: null, lifters: [] };
        S.row = d.row; S.lifters = d.lifters; S.ready = true; S.loaded = true;
      }
      return Promise.resolve(S);
    }
    S.loading = Promise.all([
      sb.from('coach_pages').select('*').eq('coach_id', u.id).maybeSingle(),
      sb.from('coach_page_lifters').select('athlete_id, display_name, show_results, coach_hides_results, testimonial, testimonial_at, coach_shows_testimonial, coached_until').eq('coach_id', u.id)
    ]).then(function (rs) {
      var a = rs[0], b = rs[1];
      if (a.error) { S.ready = !notReady(a.error) ? null : false; return S; }
      S.ready = true; S.loaded = true;
      S.row = a.data || null;
      S.lifters = b.error ? [] : (b.data || []);
      return S;
    }).catch(function () { S.ready = null; return S; }).then(function (x) { S.loading = null; return x; });
    return S.loading;
  }
  function notReady(e) { return /does not exist|could not find|schema cache|PGRST20[0-9]|42P01|42883/i.test(String((e && (e.message || e.details)) || '') + ' ' + (e && e.code)); }
  function errText(e) {
    var m = String((e && (e.message || e.hint || e.details)) || e || '');
    if (/content_blocked/.test(m)) return typeof FILTER_MSG === 'string' ? FILTER_MSG : 'That has a word we don\'t allow on POWALIFTA. Please change it.';
    if (/handle_reserved/.test(m)) return C.handleMessage('reserved');
    if (/handle_taken|duplicate key|unique/.test(m)) return C.handleMessage('taken');
    if (/handle_invalid|coach_pages_handle_check/.test(m)) return C.handleMessage('invalid', '');
    if (/handle_needed|published_needs_handle/.test(m)) return 'Pick your address first: a page is published at its address.';
    if (/handle_changes/.test(m)) return 'You changed your address 3 times in 30 days. Keep this one, or take back an old one.';
    if (/service_too_long/.test(m)) return 'A service’s name is at most 60 characters, its line 200 and its price 40.';
    if (/link_url/.test(m)) return 'The website must start with https://';
    if (notReady(e)) return 'Your public page switches on with the next update.';
    return 'That didn’t save. Check your connection and try again.';
  }
  function check(h) {
    var shape = C.handleShape(h, typeof filterNameText === 'function' ? filterNameText : null);
    if (shape !== 'ok') return Promise.resolve(shape);
    if (S.row && C.handleNorm(S.row.handle) === C.handleNorm(h)) return Promise.resolve('yours');
    if (demo()) return Promise.resolve(/^(nina|coach\.nina|sarah)$/.test(C.handleNorm(h)) ? 'taken' : 'ok');
    return sb.rpc('coach_handle_available', { p_handle: C.handleNorm(h) }).then(function (r) {
      if (r.error) return /Too many/i.test(r.error.message || '') ? 'busy' : 'unknown';
      return r.data;
    }).catch(function () { return 'unknown'; });
  }
  function save(draft) {
    var u = me();
    var row = { coach_id: u.id, handle: C.handleNorm(draft.handle) || null, published: !!draft.published && !!C.handleNorm(draft.handle), headline: String(draft.headline || '').trim().slice(0, 90),
      services: C.cleanServices(draft.services), link_url: C.safeHttps(draft.link_url) || null,
      show_results: !!draft.show_results, show_counts: !!draft.show_counts, applications_open: !!draft.applications_open };
    var words = [row.headline].concat(row.services.map(function (s) { return s.name + ' ' + s.text + ' ' + s.price; }));
    if (typeof filterUserText === 'function' && words.some(function (t) { return filterUserText(t).ok === false; })) return Promise.resolve({ ok: false, error: new Error('content_blocked') });
    if (demo()) { S.row = Object.assign({}, row); return Promise.resolve({ ok: true, row: S.row }); }
    return sb.from('coach_pages').upsert(row, { onConflict: 'coach_id' }).select('*').maybeSingle().then(function (r) {
      if (r.error) return { ok: false, error: r.error };
      S.row = r.data; return { ok: true, row: r.data };
    }).catch(function (e) { return { ok: false, error: e }; });
  }
  function setLifter(l, patch) {
    Object.assign(l, patch);
    if (demo()) return Promise.resolve(true);
    return sb.from('coach_page_lifters').update(patch).eq('coach_id', me().id).eq('athlete_id', l.athlete_id).then(function (r) { return !r.error; }).catch(function () { return false; });
  }

  // ---------- the preview's data: the saved page's results and words, the draft's text ----------
  function previewData(draft) {
    var u = me() || {};
    var tierOk = typeof getCurrentTier === 'function' && /^(pro|premium)$/.test(String(getCurrentTier()));
    var shownLifters = S.lifters.filter(function (l) { return l.show_results && !l.coach_hides_results; });
    // The demo coach's saved page is Sam Ellis's; any other demo coach (?fresh=1) has saved nothing, as a new real
    // coach: no results, no counts, no "Coaching since" (never Sam's 18 lifters under their name).
    var samDemo = demo() && u.id === 'demo-coach' && u.name === 'Sam Ellis';
    var base = samDemo ? C.demoPage({}) : demo() ? { results: [], testimonials: [], counts: null, coach: {} } : (S.publicData || { results: [], testimonials: [], counts: null });
    var results = samDemo ? base.results.filter(function (r) { return shownLifters.some(function (l) { return l.display_name === r.name; }); }) : (base.results || []);
    var words = S.lifters.filter(function (l) { return l.testimonial && l.coach_shows_testimonial; }).map(function (l) { return { name: l.display_name, text: l.testimonial, current: !l.coached_until }; });
    return {
      coach: { id: u.id, name: u.name || 'You', bio: u.bio || '', avatar_url: u.avatarUrl || null, instagram: u.instagram || null, tiktok: u.tiktok || null, country_code: u.countryCode || null,
        since: samDemo ? base.coach.since : null, brand_name: tierOk ? u.brandName || null : null, brand_color: tierOk ? u.brandColor || null : null, brand_logo_url: tierOk ? u.brandLogoUrl || null : null },
      page: { handle: C.handleNorm(draft.handle) || null, published: !!draft.published, headline: draft.headline, services: C.cleanServices(draft.services), link_url: C.safeHttps(draft.link_url) || null, applications_open: !!draft.applications_open },
      results: draft.show_results ? results : [],
      testimonials: words,
      counts: draft.show_counts ? (demo() ? base.counts : base.counts) : null
    };
  }
  function fetchPublic() {
    if (demo() || !S.row) return Promise.resolve();
    return sb.rpc('coach_page_public', { p_handle: null, p_coach: me().id }).then(function (r) { if (!r.error && r.data) S.publicData = r.data; }).catch(function () {});
  }

  // ---------- the sheet ----------
  function switchRow(title, sub, on, onChange) {
    var row = el('div', { class: 'ui-row' });
    var main = el('span', { class: 'ui-row-main' }, el('span', { class: 'ui-row-title' }, title), sub ? el('span', { class: 'ui-row-sub' }, sub) : null);
    row.appendChild(main);
    row.appendChild(uiSwitch(on, onChange, title));
    return row;
  }
  function open() {
    var u = me();
    if (!u || typeof uiSheet !== 'function') return;
    style();
    uiSheet('My public page', function (sheet, close) {
      sheet.classList.add('cpe');
      var body = el('div', { class: 'cpe-body' }, el('p', { class: 'ui-sheet-sub' }, 'Loading…'));
      sheet.appendChild(body);
      load(true).then(function () { return fetchPublic(); }).then(function () { build(sheet, body, close); });
    }, { cls: 'cpe' });
  }
  function build(sheet, body, close) {
    var u = me();
    body.innerHTML = '';
    if (S.ready !== true) {
      body.appendChild(el('p', { class: 'ui-sheet-sub' }, S.ready === false ? 'Your public page switches on with the next update. Until then your profile link still works:' : 'Couldn’t load your page. Check your connection and try again.'));
      if (S.ready === false) body.appendChild(el('a', { class: 'btn btn-lg', href: 'coach-profile.html?id=' + encodeURIComponent(u.id), target: '_blank', rel: 'noopener' }, 'Open my profile'));
      return;
    }
    var draft = Object.assign(clone(BLANK), clone(S.row || {}));
    draft.services = C.cleanServices(draft.services);
    draft.link_url = draft.link_url || '';
    var dirty = false;
    var touch = function () { dirty = true; paintFoot(); schedulePreview(); };
    body.appendChild(el('p', { class: 'ui-sheet-sub' }, 'A page for your Instagram bio: who you are, what you offer and one button to apply. Your name, photo and bio come from your profile.'));

    // The address.
    var sec = el('div', { class: 'cpe-sec' }, el('h4', {}, 'Your address'));
    var hIn = el('input', { type: 'text', id: 'cpeHandle', maxlength: '31', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url', 'aria-label': 'Your address', 'aria-describedby': 'cpeHandleSay', value: draft.handle || '' });
    var say = el('p', { class: 'cpe-say', id: 'cpeHandleSay', 'aria-live': 'polite' }, draft.handle ? C.handleMessage('yours') : C.handleMessage('', ''));
    var hState = draft.handle ? 'yours' : '';
    var timer = null, seq = 0;
    hIn.addEventListener('input', function () {
      var v = C.handleNorm(hIn.value);
      if (hIn.value !== v) hIn.value = v;
      draft.handle = v; touch();
      var my = ++seq;
      clearTimeout(timer);
      hState = 'checking'; say.className = 'cpe-say'; say.textContent = v ? 'Checking…' : C.handleMessage('', '');
      timer = setTimeout(function () {
        check(v).then(function (st) {
          if (my !== seq) return;
          hState = st;
          say.className = 'cpe-say ' + (st === 'ok' || st === 'yours' ? 'is-ok' : 'is-bad');
          say.textContent = st === 'unknown' ? 'Couldn’t check that right now. Saving checks it again.' : C.handleMessage(st, v);
          paintFoot();
        });
      }, 350);
    });
    sec.appendChild(el('div', { class: 'cpe-handle' }, el('span', {}, 'powalifta.com/@'), hIn));
    sec.appendChild(say);
    body.appendChild(sec);

    // The link, once saved.
    var linkBox = el('div', { class: 'cpe-sec', id: 'cpeLink' });
    var paintLink = function () {
      linkBox.innerHTML = '';
      if (!S.row || !S.row.handle) return;
      var url = C.pageUrl(S.row.handle);
      var box = el('div', { class: 'cpe-link' });
      box.appendChild(el('b', {}, C.pageShort(S.row.handle)));
      var copy = el('button', { type: 'button', class: 'btn btn-sm', id: 'cpeCopy' }, 'Copy link');
      copy.addEventListener('click', function () {
        var done = function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy link'; }, 1600); };
        try { navigator.clipboard.writeText(url).then(done, function () { toast(url); }); } catch (e) { toast(url); }
      });
      box.appendChild(copy);
      // Open: a real coach's own /@handle. The demo coach's own page is the demo page (Sam Ellis); any other demo
      // coach (?fresh=1) has no page on the web, so Open shows their own page in the preview below, never Sam's.
      var samDemo = demo() && u && u.id === 'demo-coach' && u.name === 'Sam Ellis';
      if (demo() && !samDemo) {
        box.appendChild(el('button', { type: 'button', class: 'btn btn-sm', onclick: function () {
          var pb = document.getElementById('cpePrevBtn'), pv = pb && pb.parentNode && pb.parentNode.querySelector('.cpe-prev');
          if (pb && pv && pv.hidden) pb.click();
          if (pb) pb.parentNode.scrollIntoView({ block: 'start' });
        } }, 'Open'));
      } else box.appendChild(el('a', { class: 'btn btn-sm', href: samDemo ? 'coach-profile.html?demo=1' : '/@' + S.row.handle, target: '_blank', rel: 'noopener' }, 'Open'));
      linkBox.appendChild(el('h4', {}, S.row.published ? 'Your link' : 'Your link (not published yet)'));
      linkBox.appendChild(box);
      linkBox.appendChild(el('p', { class: 'cpe-p', style: 'margin-top:10px' }, 'Put this in your Instagram bio: Edit profile, then Links, then Add external link. Paste it and save.'));
      if (typeof qrSvg === 'function') linkBox.appendChild(el('div', { class: 'cpe-qr', html: qrSvg(url, { quiet: 2 }), title: 'QR code for ' + C.pageShort(S.row.handle) }));
    };
    paintLink();
    body.appendChild(linkBox);

    // The words.
    var words = el('div', { class: 'cpe-sec' }, el('h4', {}, 'About you'));
    var line = el('input', { type: 'text', id: 'cpeLine', maxlength: '90', value: draft.headline || '', placeholder: 'Online coaching for raw lifters, first meet to nationals' });
    line.addEventListener('input', function () { draft.headline = line.value; touch(); });
    words.appendChild(el('label', { class: 'cpe-l', for: 'cpeLine' }, 'A short line under your name'));
    words.appendChild(line);
    var site = el('input', { type: 'text', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', id: 'cpeSite', maxlength: '300', value: draft.link_url || '', placeholder: 'https://' });
    site.addEventListener('input', function () { draft.link_url = site.value.trim(); touch(); });
    words.appendChild(el('label', { class: 'cpe-l', for: 'cpeSite' }, 'Your website (optional)'));
    words.appendChild(site);
    words.appendChild(el('p', { class: 'cpe-p', style: 'margin-top:8px' }, 'Your bio, photo and Instagram come from your profile.'));
    body.appendChild(words);

    // Services.
    var svc = el('div', { class: 'cpe-sec' }, el('h4', {}, 'What you offer'), el('p', { class: 'cpe-p' }, 'Up to 4. A price is your own words (“from £120 a month”): lifters pay you directly, not through POWALIFTA. Prices never show inside the iPhone app.'));
    var list = el('div', { class: 'cpe-svcs' });
    var add = el('button', { type: 'button', class: 'ui-text-btn', id: 'cpeAdd' }, 'Add a service');
    var paintSvc = function () {
      list.innerHTML = '';
      draft.services.forEach(function (s, i) {
        var box = el('div', { class: 'cpe-svc' });
        var rm = el('button', { type: 'button', class: 'ui-text-btn' }, 'Remove');
        rm.addEventListener('click', function () { draft.services.splice(i, 1); paintSvc(); touch(); });
        box.appendChild(el('div', { class: 'cpe-svc-h' }, el('span', {}, 'Service ' + (i + 1)), rm));
        var n = el('input', { type: 'text', maxlength: '60', value: s.name, placeholder: 'Online coaching', 'aria-label': 'Service ' + (i + 1) + ' name' });
        var t = el('textarea', { rows: '2', maxlength: '200', placeholder: 'What they get, in a line or two', 'aria-label': 'Service ' + (i + 1) + ' description' });
        t.value = s.text || '';
        var p = el('input', { type: 'text', maxlength: '40', value: s.price || '', placeholder: 'Price, as you say it (optional)', 'aria-label': 'Service ' + (i + 1) + ' price' });
        n.addEventListener('input', function () { s.name = n.value; touch(); });
        t.addEventListener('input', function () { s.text = t.value; touch(); });
        p.addEventListener('input', function () { s.price = p.value; touch(); });
        box.appendChild(n); box.appendChild(t); box.appendChild(p);
        list.appendChild(box);
      });
      add.hidden = draft.services.length >= C.MAX_SERVICES;
    };
    add.addEventListener('click', function () { draft.services.push({ name: '', text: '', price: '' }); paintSvc(); var ins = list.querySelectorAll('input'); if (ins.length) ins[ins.length - 3].focus(); });
    paintSvc();
    svc.appendChild(list); svc.appendChild(add);
    body.appendChild(svc);

    // Proof: results and words, the lifters' own.
    var proof = el('div', { class: 'cpe-sec' }, el('h4', {}, 'Results and what lifters say'),
      el('p', { class: 'cpe-p' }, 'Only lifters who chose it in their app (You › Your coach’s page) appear here. You pick what shows; you never write their words.'));
    var rows = [
      switchRow('Show meet results', 'Meets your lifters logged while you coached them', draft.show_results, function (on) { draft.show_results = on; touch(); }),
      switchRow('Show how many lifters you’ve coached', 'Only from 5 lifters, so nobody can be picked out', draft.show_counts, function (on) { draft.show_counts = on; touch(); })
    ];
    var withMeets = S.lifters.filter(function (l) { return l.show_results; });
    withMeets.forEach(function (l) {
      rows.push(switchRow(l.display_name + '’s meets', l.coached_until ? 'Coached before' : 'On your roster', !l.coach_hides_results, function (on) { setLifter(l, { coach_hides_results: !on }).then(function (ok) { if (!ok) toast('Couldn’t save that.'); schedulePreview(); }); }));
    });
    S.lifters.filter(function (l) { return l.testimonial; }).forEach(function (l) {
      var r = switchRow('Show ' + first(l.display_name) + '’s words', '“' + String(l.testimonial).slice(0, 140) + (String(l.testimonial).length > 140 ? '…' : '') + '”', !!l.coach_shows_testimonial,
        function (on) { setLifter(l, { coach_shows_testimonial: on }).then(function (ok) { if (!ok) toast('Couldn’t save that.'); schedulePreview(); }); });
      rows.push(r);
    });
    proof.appendChild(uiList(rows));
    if (!S.lifters.length) proof.appendChild(el('p', { class: 'cpe-p', style: 'margin-top:10px' }, 'No lifter has chosen to show anything yet. Each one decides in their own app; the sections stay off your page until then.'));
    body.appendChild(proof);

    // Applications and publishing.
    var pub = el('div', { class: 'cpe-sec' }, el('h4', {}, 'Applications'));
    pub.appendChild(uiList([
      switchRow('Take applications', 'Off: your page offers “Join with an invite code” instead', draft.applications_open, function (on) { draft.applications_open = on; touch(); }),
      switchRow('Published', 'Anyone with the link sees your page. Find a coach is separate: it lists you only with its own switch on and a bio.', draft.published, function (on) { draft.published = on; touch(); })
    ]));
    body.appendChild(pub);

    // The live preview.
    var prevSec = el('div', { class: 'cpe-sec' });
    var prevBtn = el('button', { type: 'button', class: 'ui-text-btn', id: 'cpePrevBtn' }, 'Show preview');
    var prevBox = el('div', { class: 'cpe-prev', hidden: '' });
    var frame = null, pTimer = null;
    var paintPreview = function () {
      if (!frame || !frame.contentWindow || !frame.contentWindow.CoachPageView) return;
      try { frame.contentWindow.CoachPageView.render(previewData(draft), { mode: draft.applications_open ? 'apply' : 'invite', preview: true, programs: [] }); } catch (e) { console.warn('preview', e); }
    };
    function schedulePreview() { if (!frame) return; clearTimeout(pTimer); pTimer = setTimeout(paintPreview, 250); }
    prevBtn.addEventListener('click', function () {
      var showing = !prevBox.hidden;
      prevBox.hidden = showing;
      prevBtn.textContent = showing ? 'Show preview' : 'Hide preview';
      if (!showing && !frame) {
        frame = el('iframe', { title: 'Preview of your page', src: 'coach-profile.html?preview=1', loading: 'eager' });
        frame.addEventListener('load', function () {
          var tries = 0;
          (function wait() { if (frame.contentWindow && frame.contentWindow.__cpgReady) paintPreview(); else if (tries++ < 40) setTimeout(wait, 100); })();
        });
        prevBox.appendChild(frame);
      }
    });
    prevSec.appendChild(el('h4', {}, 'Preview'));
    prevSec.appendChild(el('p', { class: 'cpe-p' }, 'How lifters see it, as you type. Nothing is sent from the preview.'));
    prevSec.appendChild(prevBtn);
    prevSec.appendChild(prevBox);
    body.appendChild(prevSec);

    // Save: the sheet's one crimson.
    var foot = el('div', { class: 'cpe-foot' });
    var msg = el('p', { class: 'cpe-msg', role: 'status', 'aria-live': 'polite' });
    var go = el('button', { type: 'button', class: 'btn btn-primary btn-lg btn-block', id: 'cpeSave' });
    function paintFoot() {
      var bad = hState === 'invalid' || hState === 'reserved' || hState === 'blocked' || hState === 'taken';
      go.textContent = draft.published && !(S.row && S.row.published) ? 'Publish my page' : 'Save';
      go.disabled = !dirty || bad || hState === 'checking';
      if (draft.published && !C.handleNorm(draft.handle)) { msg.className = 'cpe-msg is-bad'; msg.textContent = 'Pick your address first: a page is published at its address.'; go.disabled = true; }
      else if (!msg.classList.contains('is-saved')) { msg.className = 'cpe-msg'; msg.textContent = dirty ? 'Not saved yet.' : (S.row && S.row.published ? 'Published. Changes show as soon as you save.' : ''); }
    }
    go.addEventListener('click', function () {
      go.disabled = true; go.textContent = 'Saving…';
      save(draft).then(function (r) {
        if (r.ok) {
          dirty = false; hState = r.row.handle ? 'yours' : ''; msg.className = 'cpe-msg is-saved'; msg.textContent = r.row.published ? 'Saved. Your page is live.' : 'Saved. Only you can see it until you publish.';
          setTimeout(function () { msg.classList.remove('is-saved'); }, 2500);
          paintLink(); paintFoot(); refreshEntry();
          return;
        }
        msg.className = 'cpe-msg is-bad'; msg.textContent = errText(r.error); paintFoot();
      });
    });
    foot.appendChild(msg); foot.appendChild(go);
    body.appendChild(foot);
    paintFoot();
  }

  // ---------- entry points ----------
  function rowValue() {
    if (S.ready === false) return '';
    if (!S.row || !S.row.handle) return 'Set up';
    return S.row.published ? '@' + S.row.handle : 'Not published';
  }
  function refreshEntry() {
    var v = document.querySelector('#youCoachPage .yr-value');
    if (v) v.textContent = rowValue();
  }
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>';
  function youRow() {
    if (!S.loaded && !S.loading) load().then(refreshEntry);
    return { label: 'My public page', value: rowValue(), icon: ICON, tint: 'teal', id: 'youCoachPage', onClick: function () { open(); } };
  }
  function deskRow(dkSetRow, dkBtn) {
    if (!S.loaded && !S.loading) load().then(refreshEntry);
    var r = dkSetRow('Public page', 'Your link for Instagram: who you are, what you offer, Apply', dkBtn('Edit', { cls: 'dk-btn-sm is-quiet', onClick: function () { open(); } }));
    return r;
  }
  // coach.html#page (the public page's "Edit my page"): open once the coach is in.
  var askedOnLoad = location.hash === '#page';   // read now: the desk's router moves the hash to #today at boot
  function openFromHash() {
    if (!askedOnLoad) return;
    askedOnLoad = false;
    var tries = 0;
    (function wait() {
      if (me() && typeof uiSheet === 'function' && (demo() || window.sb)) { if (location.hash === '#page') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} } open(); return; }
      if (tries++ < 60) setTimeout(wait, 250);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFromHash); else openFromHash();
  window.CoachPage = { open: open, youRow: youRow, deskRow: deskRow, _state: S, _previewData: previewData };
})();
