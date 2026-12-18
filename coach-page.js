// coach-page.js: a coach's public page (14 Dec 2026), drawn on coach-profile.html. Rules: coach-page-core.js.
//
// Who arrives: a lifter tapping the link in a coach's Instagram bio, on a phone, signed out. What they need, in
// order: who this coach is, what they offer, proof (meets of lifters who chose to show them, words lifters wrote
// themselves), then one action: Apply for coaching. Every section with nothing true to show is not drawn.
//
// Addresses: /@handle and /c/handle (vercel.json rewrites), coach-profile.html?h=handle, and the old
// coach-profile.html?id=<uuid> (a published page shows; otherwise the old profile, exactly as before).
// Data: coach_page_public() (sql/migration-coach-page-2026-12-14.sql): only a published page's public fields.
// Before that migration runs the function is missing and every address falls back to the old profile.
// Demo: coach-profile.html?demo=1 (&empty=1, &closed=1, &brand=1, &hostile=1): an invented coach, no network.
// Preview: coach-profile.html?preview=1, filled by the coach's editor (coach-page-editor.js) through
// CoachPageView.render(data, { preview: true }): nothing is sent from it.
//
// The apply form, the signed-in lifter's Request to join and the applicant's confirm link are the night C flow
// (moved here from coach-profile.html unchanged in behaviour; the apply-to-coach edge function).
(function () {
  'use strict';
  var C = window.CoachPageCore;
  var ARR = '<svg class="arr" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"/></svg>';
  var STORAGE_HOST = /^https:\/\/cxnotrikxvzncupswvio\.supabase\.co\/storage\/v1\/object\/public\//;
  var LOGO_RE = /^https:\/\/cxnotrikxvzncupswvio\.supabase\.co\/storage\/v1\/object\/public\/avatars\/[0-9a-f-]{36}\/brand[A-Za-z0-9._-]{0,60}(\?t=[0-9]{1,16})?$/;

  function native() { var c = document.documentElement.classList; return c.contains('native') && !c.contains('web-app'); }
  function first(name) { return String(name || 'the coach').trim().split(/\s+/)[0] || 'the coach'; }
  function q(name) { try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; } }
  function quiet(href, label, back, cls) {
    var a = el('a', { href: href, class: 'quiet' + (back ? ' quiet-back' : '') + (cls ? ' ' + cls : '') });
    a.innerHTML = back ? ARR + escHtml(label) : escHtml(label) + ARR;
    return a;
  }
  function lbs() { try { return typeof getUnit === 'function' && getUnit() === 'lbs'; } catch (e) { return false; } }
  function w(kg) {
    var n = Number(kg);
    if (!(n > 0)) return '';
    var v = lbs() ? n / 0.45359237 : n;
    return String(Math.round(v * 2) / 2).replace(/\.0$/, '');
  }
  function unit() { return lbs() ? 'lbs' : 'kg'; }
  function dateText(iso) {
    var t = Date.parse(String(iso || '').slice(0, 10) + 'T12:00:00Z');
    return isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
  function monthYear(iso) {
    var t = Date.parse(iso || '');
    return isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
  }
  function setMeta(sel, attr, val) { var m = document.querySelector(sel); if (m) m.setAttribute(attr, val); }
  function robots(content) {
    var m = document.querySelector('meta[name="robots"]');
    if (!content) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('meta'); m.setAttribute('name', 'robots'); document.head.appendChild(m); }
    m.setAttribute('content', content);
  }

  // ================= The night C apply flow (unchanged behaviour) =================
  var CP_YEARS = [['', 'Pick one'], ['0', 'Under a year'], ['1', '1 year'], ['2', '2 years'], ['3', '3 years'], ['4', '4 years'], ['5', '5 to 9 years'], ['10', '10 years or more']];
  function cpFine(f) {
    return el('p', { class: 'cp-fine' }, 'Only ' + f + ' sees what you send, once you confirm your email. Kept 90 days after ' + f + ' answers. ',
      el('a', { href: 'privacy.html#applications' }, 'Privacy'));
  }
  // opts: { preview: nothing is sent (the editor's preview and the demo) }
  function cpApplyForm(coach, opts) {
    opts = opts || {};
    var f = first(coach.name);
    var wrap = el('div', { class: 'cp-apply', id: 'apply-form' });
    if (!opts.preview && window._user && window._user.id === coach.id) {
      wrap.appendChild(el('p', { class: 'cp-apply-own' }, 'This is where lifters apply to you. Once they confirm their email, you get a push and an email, and the application waits on Lifters under New lifters, where Send an invite emails them your invite link.'));
      return wrap;
    }
    var form = el('form', { class: 'cp-apply-form', novalidate: '', 'aria-label': 'Apply to train with ' + f });
    var field = function (label, input, hint, cls) {
      var id = 'cpa-' + Math.random().toString(36).slice(2, 8);
      input.id = id;
      return el('div', { class: 'form-group cp-f' + (cls ? ' ' + cls : '') }, el('label', { for: id }, label), input, hint ? el('small', { class: 'cp-hint' }, hint) : null);
    };
    var name = el('input', { type: 'text', name: 'name', maxlength: '80', autocomplete: 'name', required: '' });
    var email = el('input', { type: 'email', name: 'email', maxlength: '254', autocomplete: 'email', inputmode: 'email', required: '' });
    var years = el('select', { name: 'years' });
    CP_YEARS.forEach(function (o) { years.appendChild(el('option', { value: o[0] }, o[1])); });
    var u = 'kg';
    var unitWord = el('span', { class: 'cp-u' }, 'kg');
    var num = function (n, label) { return el('input', { type: 'number', name: n, inputmode: 'decimal', min: '0', step: '0.5', 'aria-label': label }); };
    var sq = num('squat', 'Best squat'), be = num('bench', 'Best bench'), de = num('deadlift', 'Best deadlift');
    var bw = num('bodyweight', 'Bodyweight');
    var meet = el('input', { type: 'date', name: 'meet' });
    var unitSeg = el('div', { class: 'cp-unit', role: 'group', 'aria-label': 'Unit' });
    ['kg', 'lb'].forEach(function (x) {
      var word = x === 'lb' ? 'lbs' : x;   // D29: pounds read "lbs"; the value sent stays 'lb'
      var b = el('button', { type: 'button', class: x === u ? 'on' : '', 'aria-pressed': x === u ? 'true' : 'false', 'data-u': x }, word);
      b.addEventListener('click', function () { u = x; unitWord.textContent = word; unitSeg.querySelectorAll('button').forEach(function (y) { var on = y.getAttribute('data-u') === x; y.classList.toggle('on', on); y.setAttribute('aria-pressed', on ? 'true' : 'false'); }); });
      unitSeg.appendChild(b);
    });
    var goals = el('input', { type: 'text', name: 'goals', maxlength: '280', placeholder: 'A first meet, a total, a weight class' });
    var note = el('textarea', { name: 'note', maxlength: '1000', rows: '4', placeholder: 'Your schedule, what you’ve tried, anything that hurts. Anything ' + f + ' should know.' });
    var liftBox = function (label, input) { return el('label', { class: 'cp-liftbox' }, el('span', {}, label), input); };
    var lifts = el('div', { class: 'form-group cp-f cp-lifts is-wide' }, el('span', { class: 'cp-lbl', id: 'cpa-lifts' }, 'Best lifts'),
      el('div', { class: 'cp-lifts-row', role: 'group', 'aria-labelledby': 'cpa-lifts' }, liftBox('Squat', sq), liftBox('Bench', be), liftBox('Deadlift', de), unitSeg));
    var hp = el('input', { type: 'text', name: 'company', tabindex: '-1', autocomplete: 'off' });   // a bot fills it; a person never sees it
    form.appendChild(el('div', { class: 'cp-hp', 'aria-hidden': 'true' }, el('label', {}, 'Company ', hp)));
    bw.id = 'cpa-bw';
    form.appendChild(el('div', { class: 'cp-apply-grid' },
      field('Your name', name), field('Email', email, 'We email you a link to confirm it'),
      field('Training age', years), field('Goals', goals),
      el('div', { class: 'form-group cp-f cp-bw' }, el('label', { for: 'cpa-bw' }, 'Bodyweight'), el('div', { class: 'cp-bw-row' }, bw, unitWord)),
      field('Next meet', meet, 'If one is planned'),
      lifts, field('A note', note, null, 'is-wide')));
    var send = el('button', { type: 'submit', class: 'btn btn-primary btn-lg cp-send' }, 'Send my application');
    var status = el('p', { class: 'cp-apply-status', role: 'status', 'aria-live': 'polite' });
    form.appendChild(el('div', { class: 'cp-apply-foot' }, send, cpFine(f)));
    form.appendChild(status);
    var sent = function (em, demo) {
      wrap.innerHTML = '';
      wrap.appendChild(el('div', { class: 'cp-sent', role: 'status' },
        el('h3', {}, 'Check your email.'),
        el('p', {}, 'We sent a link to ' + em + '. Open it to send your application to ' + f + ': ' + f + ' sees nothing until you do. The link works for 48 hours.'),
        el('p', { class: 'cp-sent-next' }, demo ? 'This is a demo: nothing was sent.' : 'If it’s a fit, ' + f + ' emails you an invite link. It signs you up already linked to ' + f + '.')));
    };
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var bad = function (input, msg) { status.textContent = msg; status.classList.add('is-bad'); input.focus(); };
      status.classList.remove('is-bad');
      var nm = name.value.trim().replace(/\s+/g, ' ');
      if (!nm) return bad(name, 'Your name, please.');
      var em = email.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return bad(email, 'That email doesn’t look right.');
      var kg = function (input) {
        var v = parseFloat(String(input.value || '').replace(',', '.'));
        if (!(v > 0)) return null;
        var k = u === 'lb' ? v / 2.20462 : v;
        return Math.round(k * 100) / 100;
      };
      var L = { squat: kg(sq), bench: kg(be), deadlift: kg(de) };
      var over = [[sq, L.squat], [be, L.bench], [de, L.deadlift]].find(function (p) { return p[1] != null && p[1] > 700; });
      if (over) return bad(over[0], 'Best lifts are at most 700 kg (1,543 lbs).');
      var bwKg = kg(bw);
      if (bwKg != null && (bwKg < 30 || bwKg > 250)) return bad(bw, 'Bodyweight is 30 to 250 kg (66 to 551 lbs).');
      if (opts.preview) { sent(em, true); return; }
      send.disabled = true; send.textContent = 'Sending…'; status.textContent = '';
      var r = await DB.applyToCoach({ coachId: coach.id, name: nm, email: em, trainingYears: years.value === '' ? null : Number(years.value),
        squat: L.squat, bench: L.bench, deadlift: L.deadlift, bodyweight: bwKg, nextMeet: meet.value || null,
        goals: goals.value.trim(), note: note.value.trim(), company: hp.value });
      send.disabled = false; send.textContent = 'Send my application';
      if (r && r.ok) { sent(em, false); return; }
      status.classList.add('is-bad');
      status.textContent = r && r.notReady ? 'Applications aren’t open here yet. Reach ' + f + (coach.instagram ? ' on Instagram' : ' another way') + ' for now.'
        : r && r.reason ? r.reason
        : r && r.offline ? 'No connection. Check it and send again.'
        : 'That didn’t send. Try again in a minute.';
    });
    wrap.appendChild(form);
    return wrap;
  }
  // A signed-in lifter asks from their own account (the coach's Lifters › New lifters; coach_requests, already live).
  function cpRequestJoin(coach, me) {
    var f = first(coach.name);
    var wrap = el('div', { class: 'cp-apply cp-req', id: 'apply-form' });
    if (me.coachId === coach.id) { wrap.appendChild(el('p', { class: 'cp-apply-own' }, f + ' is your coach.')); return wrap; }
    var box = el('div', { class: 'cp-sent cp-req-box' });
    var btn = el('button', { type: 'button', class: 'btn btn-primary btn-lg cp-req-go' }, 'Request to join');
    var say = el('p', { class: 'cp-apply-status', role: 'status', 'aria-live': 'polite' });
    box.appendChild(el('h3', {}, 'Ask ' + f + ' to train you.'));
    box.appendChild(el('p', {}, 'You’re signed in as ' + (me.name || 'a lifter') + '. ' + f + ' sees your request on Lifters' + (me.coachId ? '; accepting it moves you from your current coach.' : '.')));
    box.appendChild(btn); box.appendChild(say);
    wrap.appendChild(box);
    var done = function (t) { btn.disabled = true; btn.className = 'btn btn-lg cp-req-go'; btn.textContent = t; };
    DB.listMyCoachRequests(me.id).then(function (rows) { var r = (rows || []).find(function (x) { return x.coachId === coach.id; }); if (r && r.status === 'pending') done('Requested'); }).catch(function () {});
    btn.addEventListener('click', async function () {
      btn.disabled = true;
      try { await DB.createCoachRequest(me.id, me.name, coach.id, ''); done('Requested'); say.textContent = 'Sent. ' + f + ' sees it on Lifters.'; }
      catch (e) { btn.disabled = false; say.classList.add('is-bad'); say.textContent = 'That didn’t send. Check your connection and try again.'; }
    });
    return wrap;
  }
  // The applicant's link (#confirm=…, taken out of the address by the head script): this sends the application.
  function cpConfirmBox(coach, token) {
    var f = first(coach.name);
    var wrap = el('div', { class: 'cp-apply', id: 'apply-form' });
    var box = el('div', { class: 'cp-sent', role: 'status', 'aria-live': 'polite' }, el('h3', {}, 'Sending your application…'));
    wrap.appendChild(box);
    DB.confirmApplication(token).then(function (r) {
      box.innerHTML = '';
      if (r && r.ok) {
        var who = (r.coach && r.coach !== 'the coach' ? r.coach : '') || f;
        box.appendChild(el('h3', {}, r.state === 'already' ? 'Already sent to ' + who + '.' : 'Sent to ' + who + '.'));
        box.appendChild(el('p', {}, who + ' has your application. If it’s a fit, ' + who + ' emails you an invite link. Open it to sign up: you land already linked to ' + who + ', with a few questions for ' + who + ' first.'));
      } else if (r && r.offline) {
        box.appendChild(el('h3', {}, 'No connection.'));
        box.appendChild(el('p', {}, 'Open the link in your email again once you’re back online.'));
      } else {
        box.appendChild(el('h3', {}, 'That link doesn’t work any more.'));
        box.appendChild(el('p', {}, 'A link works for 48 hours, and a newer application replaces it. Apply again from this page.'));
      }
    });
    return wrap;
  }
  var _confirm = null;
  try { _confirm = window.__cpConfirm || null; } catch (e) {}

  function renderError(title, message, back) {
    var root = document.getElementById('cpRoot');
    root.innerHTML = '';
    var wrap = el('div', { class: 'cp-error s-wrap' });
    wrap.appendChild(el('h1', {}, title));
    wrap.appendChild(el('p', {}, message));
    wrap.appendChild(back || quiet('index.html', 'Back to POWALIFTA', true));
    root.appendChild(wrap);
    document.title = title + ' | POWALIFTA';
    robots('noindex');
  }

  // ================= The page =================
  function avatar(coach, cls) {
    var av = el('div', { class: cls || 'cpg-av' });
    var url = String(coach.avatar_url || '');
    var showInitials = function () { av.innerHTML = ''; av.textContent = initials(coach.name || '?'); av.classList.add('is-initials'); };
    if (url && STORAGE_HOST.test(url)) {
      var img = el('img', { alt: '', src: url, width: '120', height: '120', decoding: 'async' });
      img.addEventListener('error', showInitials);
      av.appendChild(img);
    } else showInitials();
    return av;
  }
  // The action, by who is looking (the page's one crimson): apply | request | confirm | own | invite | none
  function actionFor(ctx, coach) {
    var f = first(coach.name);
    if (ctx.mode === 'confirm') return null;
    if (ctx.mode === 'request') return { label: 'Ask ' + f + ' to coach you', href: '#apply' };
    if (ctx.mode === 'apply' || ctx.mode === 'own') return { label: 'Apply for coaching', href: '#apply' };
    if (ctx.mode === 'invite') return { label: 'Join with an invite code', href: 'index.html#signup-athlete' };
    return null;
  }
  function sectionHead(h, p) {
    return el('div', { class: 'cpg-head' }, el('h2', {}, h), p ? el('p', {}, p) : null);
  }
  function services(page, coach) {
    var list = C.cleanServices(page.services);
    if (!list.length) return null;
    var f = first(coach.name);
    var sec = el('section', { class: 'cpg-sec', id: 'offer', 'aria-labelledby': 'cpg-offer-h' });
    var inner = el('div', { class: 's-wrap' });
    var head = sectionHead('What I offer', null);
    head.querySelector('h2').id = 'cpg-offer-h';
    inner.appendChild(head);
    var grid = el('ul', { class: 'cpg-offer', role: 'list' });
    var anyPrice = false;
    list.forEach(function (s) {
      var li = el('li', { class: 'cpg-svc' });
      li.appendChild(el('h3', {}, s.name));
      if (s.text) li.appendChild(el('p', {}, s.text));
      // A price is the coach's own words (POWALIFTA takes no money for it). Never inside the iPhone app (Apple 3.1.1).
      if (s.price) { anyPrice = true; li.appendChild(el('p', { class: 'cpg-price web-only' }, s.price)); }
      grid.appendChild(li);
    });
    inner.appendChild(grid);
    if (anyPrice) inner.appendChild(el('p', { class: 'cpg-note web-only' }, 'Prices are ' + f + '’s own. You agree them with ' + f + ' and pay ' + f + ' directly, not through POWALIFTA.'));
    sec.appendChild(inner);
    return sec;
  }
  function results(data, coach) {
    var rows = (data.results || []).filter(function (r) { return r && (r.squat_kg || r.bench_kg || r.deadlift_kg); });
    if (!rows.length) return null;
    var sec = el('section', { class: 'cpg-sec', id: 'results', 'aria-labelledby': 'cpg-res-h' });
    var inner = el('div', { class: 's-wrap' });
    var head = sectionHead('Meet results', 'Logged on POWALIFTA by ' + first(coach.name) + '’s lifters who chose to show them here.');
    head.querySelector('h2').id = 'cpg-res-h';
    inner.appendChild(head);
    var list = el('ol', { class: 'cpg-res', role: 'list' });
    rows.forEach(function (r) {
      var li = el('li', { class: 'cpg-r' });
      var top = el('div', { class: 'cpg-r-top' });
      top.appendChild(el('b', { class: 'cpg-r-name' }, r.name || 'A lifter'));
      if (r.total) top.appendChild(el('span', { class: 'cpg-r-total' }, el('b', {}, w(r.total)), ' ' + unit() + ' total'));
      li.appendChild(top);
      li.appendChild(el('p', { class: 'cpg-r-meet' }, [r.meet, dateText(r.meet_date), r.weight_class ? r.weight_class + ' kg class' : '', r.federation].filter(Boolean).join(' · ')));
      var lifts = el('p', { class: 'cpg-r-lifts' });
      [['sq', 'Squat', r.squat_kg], ['be', 'Bench', r.bench_kg], ['dl', 'Deadlift', r.deadlift_kg]].forEach(function (x) {
        if (!(x[2] > 0)) return;
        lifts.appendChild(el('span', { class: 'cpg-l is-' + x[0] }, el('i', { 'aria-hidden': 'true' }), x[1] + ' ', el('b', {}, w(x[2]))));
      });
      if (r.best_total) lifts.appendChild(el('span', { class: 'cpg-best' }, 'Best total yet'));
      li.appendChild(lifts);
      list.appendChild(li);
    });
    inner.appendChild(list);
    sec.appendChild(inner);
    return sec;
  }
  function words(data, coach) {
    var rows = (data.testimonials || []).filter(function (t) { return t && String(t.text || '').trim(); });
    if (!rows.length) return null;
    var f = first(coach.name);
    var sec = el('section', { class: 'cpg-sec', id: 'words', 'aria-labelledby': 'cpg-words-h' });
    var inner = el('div', { class: 's-wrap' });
    var head = sectionHead('What lifters say', 'Written in the app by lifters ' + f + ' coaches or has coached.');
    head.querySelector('h2').id = 'cpg-words-h';
    inner.appendChild(head);
    var grid = el('ul', { class: 'cpg-words', role: 'list' });
    rows.forEach(function (t) {
      var li = el('li', { class: 'cpg-q' });
      li.appendChild(el('blockquote', {}, el('p', {}, String(t.text).trim())));
      li.appendChild(el('p', { class: 'cpg-q-by' }, el('b', {}, t.name || 'A lifter'), el('span', {}, t.current === false ? 'Coached by ' + f + ' before' : 'Coached by ' + f)));
      grid.appendChild(li);
    });
    inner.appendChild(grid);
    sec.appendChild(inner);
    return sec;
  }
  function programs(list, coach) {
    if (!list || !list.length) return null;
    var sec = el('section', { class: 'cpg-sec web-only', id: 'programs', 'aria-labelledby': 'cpg-prog-h' });
    var inner = el('div', { class: 's-wrap' });
    var head = sectionHead('Programs by ' + first(coach.name), 'Ready-written blocks in the POWALIFTA shop, to run on your own.');
    head.querySelector('h2').id = 'cpg-prog-h';
    inner.appendChild(head);
    var ul = el('ul', { class: 'cpg-progs', role: 'list' });
    list.slice(0, 4).forEach(function (p) {
      var a = el('a', { class: 'cpg-prog', href: 'marketplace.html?id=' + encodeURIComponent(p.id) });
      a.appendChild(el('b', {}, p.title || 'Program'));
      a.appendChild(el('span', {}, (p.weekCount ? p.weekCount + ' weeks' : '') ));
      a.insertAdjacentHTML('beforeend', ARR);
      ul.appendChild(el('li', {}, a));
    });
    inner.appendChild(ul);
    sec.appendChild(inner);
    return sec;
  }
  function steps(ctx, coach) {
    var f = first(coach.name);
    return ctx.mode === 'request' ? [
      ['Ask to join.', 'Send ' + f + ' a request from your account, below.'],
      [f + ' accepts.', 'You’re linked: ' + f + ' writes your program and sees what you log.'],
      ['Start training.', 'Your program appears in your app.']
    ] : ctx.mode === 'invite' ? [
      ['Get an invite from ' + f + '.', 'A link or a 6-character code, sent from POWALIFTA.'],
      ['Sign up with it.', 'Free for lifters. You land already linked to ' + f + '.'],
      ['Start training.', 'A few questions for ' + f + ' first, then your program appears in your app.']
    ] : [
      ['Apply.', 'Where you are and where you want to go, in two minutes, below. Then confirm your email.'],
      ['Get your invite link.', 'If it’s a fit, ' + f + ' emails it to you from POWALIFTA.'],
      ['Sign up and start training.', 'You land linked to ' + f + '. Answer a few questions for ' + f + ', and your program appears in your app.']
    ];
  }
  function applySection(ctx, coach) {
    var f = first(coach.name);
    var sec = el('section', { class: 'cpg-sec cpg-apply', id: 'apply', 'aria-labelledby': 'cpg-apply-h' });
    var inner = el('div', { class: 's-wrap' });
    var p = ctx.mode === 'invite' ? (ctx.closedLine || f + ' isn’t taking applications right now.') + ' Already have an invite from ' + f + '? Join with it.'
      : ctx.mode === 'request' ? 'You’re signed in: ask ' + f + ' from your account.'
      : ctx.mode === 'none' ? (ctx.closedLine || f + ' isn’t taking new lifters right now.')
      : 'Apply here. If it’s a fit, ' + f + ' emails you an invite link.';
    var head = sectionHead('Train with ' + f, p);
    head.querySelector('h2').id = 'cpg-apply-h';
    inner.appendChild(head);
    if (ctx.mode !== 'none') {
      var grid = el('ol', { class: 's-steps cp-steps' });
      steps(ctx, coach).forEach(function (s) { grid.appendChild(el('li', {}, el('b', {}, s[0]), el('span', {}, s[1]))); });
      inner.appendChild(grid);
    }
    if (ctx.mode === 'apply' || ctx.mode === 'own') inner.appendChild(cpApplyForm({ id: coach.id, name: coach.name, instagram: coach.instagram }, { preview: ctx.preview || ctx.demo }));
    else if (ctx.mode === 'request') inner.appendChild(cpRequestJoin({ id: coach.id, name: coach.name }, ctx.me));
    else if (ctx.mode === 'confirm') inner.appendChild(cpConfirmBox({ id: coach.id, name: coach.name }, ctx.confirm));
    sec.appendChild(inner);
    return sec;
  }
  function seo(data) {
    var coach = data.coach, page = data.page;
    var url = page.handle ? C.pageUrl(page.handle) : 'https://www.powalifta.com/coach-profile.html?id=' + encodeURIComponent(coach.id);
    var title = coach.name + ' | Powerlifting coach on POWALIFTA';
    var desc = (page.headline ? page.headline + '. ' : '') + (coach.bio || 'Train with ' + coach.name + ' on POWALIFTA.');
    desc = desc.replace(/\s+/g, ' ').trim().slice(0, 158);
    document.title = coach.name + ' | POWALIFTA';
    setMeta('link[rel="canonical"]', 'href', url);
    setMeta('meta[property="og:url"]', 'content', url);
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="description"]', 'content', desc);
    setMeta('meta[property="og:description"]', 'content', desc);
    setMeta('meta[name="twitter:description"]', 'content', desc);
    robots(page.published && !data._preview && !data._demo ? '' : 'noindex');
    var old = document.getElementById('cpgLd');
    if (old) old.remove();
    if (!page.published || data._preview || data._demo) return;
    var person = { '@type': 'Person', name: coach.name, jobTitle: 'Powerlifting coach', url: url };
    if (coach.bio) person.description = String(coach.bio).slice(0, 300);
    if (coach.avatar_url && STORAGE_HOST.test(coach.avatar_url)) person.image = coach.avatar_url;
    var same = [];
    if (coach.instagram && typeof instagramUrl === 'function') same.push(instagramUrl(coach.instagram));
    if (coach.tiktok && typeof tiktokUrl === 'function') same.push(tiktokUrl(coach.tiktok));
    if (C.safeHttps(page.link_url)) same.push(C.safeHttps(page.link_url));
    same = same.filter(Boolean);
    if (same.length) person.sameAs = same;
    var svc = { '@type': 'ProfessionalService', name: (coach.brand_name || coach.name) + ' powerlifting coaching', url: url, provider: { '@type': 'Person', name: coach.name } };
    var list = C.cleanServices(page.services);
    if (list.length) svc.hasOfferCatalog = { '@type': 'OfferCatalog', name: 'What I offer', itemListElement: list.map(function (s) { return { '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, description: s.text || undefined } }; }) };
    var s = document.createElement('script');
    s.type = 'application/ld+json'; s.id = 'cpgLd';
    // JSON in a script element: "<" escaped so no text can close it.
    s.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': [person, svc] }).replace(/</g, '\\u003c');
    document.head.appendChild(s);
  }

  // data: coach_page_public()'s object. ctx: { mode, me, confirm, preview, demo, programs, closedLine, root }
  function render(data, ctx) {
    ctx = ctx || {};
    var root = ctx.root || document.getElementById('cpRoot');
    var coach = data.coach || {}, page = data.page || {};
    var f = first(coach.name);
    root.innerHTML = '';
    root.classList.add('cpg');
    var color = /^#[0-9a-f]{6}$/i.test(String(coach.brand_color || '')) ? coach.brand_color : '';
    var team = String(coach.brand_name || '').trim().slice(0, 40);
    document.body.classList.toggle('cpg-branded', !!(color || team));
    document.body.classList.toggle('cpg-brand-color', !!color);
    if (color) document.body.style.setProperty('--cpg-brand', color); else document.body.style.removeProperty('--cpg-brand');

    // Notes for the coach looking at their own page (or the editor's preview).
    if (ctx.mode === 'own' && !ctx.preview && !ctx.legacy) {
      var note = el('div', { class: 'cpg-own s-wrap' });
      note.appendChild(el('p', {}, page.published ? 'This is your page. Lifters see it at ' + C.pageShort(page.handle) + '.' : 'Only you can see this page until you publish it.'));
      note.appendChild(quiet('coach.html#page', 'Edit my page'));
      root.appendChild(note);
    }
    if (page.moved && page.handle) {
      root.appendChild(el('div', { class: 'cpg-own s-wrap' }, el('p', {}, f + '’s page moved to ' + C.pageShort(page.handle) + '. This old address works for a few more weeks.')));
    }

    // The coach.
    var hero = el('header', { class: 'cpg-hero' });
    var hi = el('div', { class: 's-wrap cpg-hero-in' });
    if (team || (coach.brand_logo_url && LOGO_RE.test(coach.brand_logo_url))) {
      var t = el('p', { class: 'cpg-team' });
      if (coach.brand_logo_url && LOGO_RE.test(coach.brand_logo_url)) {
        var li = el('img', { alt: '', src: coach.brand_logo_url, width: '28', height: '28' });
        li.addEventListener('error', function () { li.remove(); });
        t.appendChild(li);
      }
      if (team) t.appendChild(el('span', {}, team));
      hi.appendChild(t);
    }
    var id = el('div', { class: 'cpg-id' });
    id.appendChild(avatar(coach));
    var nm = el('div', { class: 'cpg-nm' });
    var h1 = el('h1', { class: 'cpg-name' }, coach.name || 'Coach');
    nm.appendChild(h1);
    nm.appendChild(el('p', { class: 'cpg-role' }, ['Powerlifting coach', coach.country_code && typeof flagEmoji === 'function' ? flagEmoji(coach.country_code) : ''].filter(Boolean).join(' ')));
    id.appendChild(nm);
    hi.appendChild(id);
    if (page.headline) hi.appendChild(el('p', { class: 'cpg-line' }, page.headline));
    if (coach.bio) hi.appendChild(el('p', { class: 'cpg-bio' }, coach.bio));
    var facts = [C.countsLine(data.counts), coach.since ? 'Coaching on POWALIFTA since ' + monthYear(coach.since) : ''].filter(Boolean);
    if (facts.length) {
      var fl = el('ul', { class: 'cpg-facts', role: 'list' });
      facts.forEach(function (x) { fl.appendChild(el('li', {}, x)); });
      hi.appendChild(fl);
    }
    var links = el('div', { class: 'cpg-links' });
    if ((coach.instagram || coach.tiktok) && typeof uiSocialChips === 'function') { var so = uiSocialChips(coach); if (so) links.appendChild(so); }
    var site = C.safeHttps(page.link_url);
    if (site) {
      var host = site.replace(/^https:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
      links.appendChild(el('a', { class: 'cpg-site', href: site, rel: 'nofollow noopener noreferrer', target: '_blank' }, host));
    }
    if (links.childNodes.length) hi.appendChild(links);
    var act = actionFor(ctx, coach);
    var go = null;
    if (act) {
      var row = el('div', { class: 'cpg-act' });
      go = el('a', { class: 'btn btn-primary btn-lg cpg-go', href: act.href, 'data-cpg-go': '1' }, act.label);
      if (act.href === '#apply') go.addEventListener('click', function (e) { e.preventDefault(); jumpToApply(); });
      row.appendChild(go);
      if (ctx.mode === 'apply' || ctx.mode === 'own') row.appendChild(el('p', { class: 'cpg-act-fine' }, 'Free to apply. ' + f + ' reads every application.'));
      hi.appendChild(row);
    } else if (ctx.mode === 'none') {
      hi.appendChild(el('p', { class: 'cpg-act-fine' }, ctx.closedLine || f + ' isn’t taking new lifters right now.'));
    }
    hero.appendChild(hi);
    root.appendChild(hero);

    [services(page, coach), results(data, coach), words(data, coach), programs(ctx.programs, coach)].forEach(function (s) { if (s) root.appendChild(s); });
    root.appendChild(applySection(ctx, coach));

    // Made with POWALIFTA: how a lifter (or another coach) finds the app from here.
    var made = el('div', { class: 'cpg-made s-wrap' });
    made.appendChild(el('p', {}, f + ' coaches on POWALIFTA, the powerlifting app for coaches and their lifters. Free for lifters.'));
    made.appendChild(quiet(native() ? 'index.html' : '/', 'About POWALIFTA'));
    root.appendChild(made);

    // On a phone: the action stays in reach once the hero scrolls away, and steps aside where the form is.
    if (go) stickyAction(root, go, act);
    if (!ctx.root) seo(Object.assign({ _preview: !!ctx.preview, _demo: !!ctx.demo }, data));
    if (ctx.mode === 'confirm') setTimeout(function () { var a = document.getElementById('apply'); if (a && a.scrollIntoView) a.scrollIntoView({ block: 'start' }); }, 60);
  }
  function jumpToApply() {
    var a = document.getElementById('apply');
    if (!a) return;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    a.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    var f = a.querySelector('input:not([tabindex="-1"]), .cp-req-go');
    if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) {} }, reduce ? 0 : 450);
  }
  // One crimson on screen: the hero's, the bar's (phone), or the form's own Send, never two at once.
  function stickyAction(root, go, act) {
    var old = document.getElementById('cpgBar');
    if (old) old.remove();
    var bar = el('div', { class: 'cpg-bar', id: 'cpgBar', 'aria-hidden': 'true' });
    var b = el('a', { class: 'btn btn-primary btn-lg cpg-bar-go', href: act.href, tabindex: '-1' }, act.label);
    if (act.href === '#apply') b.addEventListener('click', function (e) { e.preventDefault(); jumpToApply(); });
    bar.appendChild(b);
    document.body.appendChild(bar);
    if (!('IntersectionObserver' in window)) return;
    var heroSeen = true, applySeen = false;
    var paint = function () {
      var show = !heroSeen && !applySeen;
      bar.classList.toggle('is-on', show);
      bar.setAttribute('aria-hidden', show ? 'false' : 'true');
      b.setAttribute('tabindex', show ? '0' : '-1');
      // The hero's button gives up its crimson while the form (with its own crimson Send) is on screen.
      go.classList.toggle('btn-primary', !applySeen);
    };
    new IntersectionObserver(function (es) { es.forEach(function (e) { heroSeen = e.isIntersecting; }); paint(); }).observe(go);
    // The steps and the form (or the request / confirm box): while any of them is on screen, the action is there.
    var seen = new Set();
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); }); applySeen = seen.size > 0; paint(); }, { rootMargin: '0px 0px -12% 0px' });
    root.querySelectorAll('#apply .cp-steps, #apply-form').forEach(function (n) { io.observe(n); });
  }

  // ================= The old profile (no published page, or before the migration) =================
  async function renderLegacy(id) {
    var coaches = [];
    try { coaches = await DB.listCoaches(); } catch (e) { console.error(e); }
    var coach = coaches.find(function (c) { return c.id === id; });
    if (!coach) { renderError('Coach not found', 'We couldn\'t find a POWALIFTA coach with that ID. Double-check the link.'); return; }
    var revs = [], appsOpen = false;
    var both = await Promise.all([
      DB.listReviewsForCoach(id).catch(function () { return []; }),
      DB.applicationsOpen ? DB.applicationsOpen(id).catch(function () { return false; }) : Promise.resolve(false)]);
    revs = both[0] || []; appsOpen = both[1];
    var me = window._user || null;
    var mode = _confirm ? 'confirm' : me && me.userType === 'athlete' ? 'request' : me && me.id === coach.id ? (appsOpen ? 'own' : 'invite') : !me && appsOpen ? 'apply' : 'invite';
    var data = { coach: { id: coach.id, name: coach.name, bio: coach.bio || '', avatar_url: coach.avatarUrl, instagram: coach.instagram, tiktok: coach.tiktok, country_code: coach.countryCode },
      page: { handle: null, published: false, headline: '', services: [], applications_open: appsOpen }, results: [], testimonials: [], counts: null };
    render(data, { legacy: true, mode: mode, me: me, confirm: _confirm, closedLine: 'Reach ' + first(coach.name) + (coach.instagram ? ' on Instagram' : '') + ' to ask about coaching.' });
    // Marketplace reviews from verified buyers (the old page's social proof), after the page.
    var written = revs.filter(function (r) { return r.body && r.body.trim(); }).slice(0, 6);
    if (written.length) {
      var sec = el('section', { class: 'cpg-sec' });
      var inner = el('div', { class: 's-wrap' });
      inner.appendChild(sectionHead('Reviews of the programs', 'From verified buyers in the POWALIFTA shop.'));
      var grid = el('ul', { class: 'cpg-words', role: 'list' });
      written.forEach(function (r) {
        var li = el('li', { class: 'cpg-q' });
        li.appendChild(el('blockquote', {}, el('p', {}, r.body.trim())));
        li.appendChild(el('p', { class: 'cpg-q-by' }, el('b', {}, r.buyerName || 'Verified buyer')));
        grid.appendChild(li);
      });
      inner.appendChild(grid); sec.appendChild(inner);
      var ap = document.getElementById('apply');
      ap.parentNode.insertBefore(sec, ap);
    }
    robots('noindex');
  }

  // ================= Boot =================
  async function readPage(handle, id) {
    if (!window.sb || !sb.rpc) return { missing: true };
    try {
      var r = await sb.rpc('coach_page_public', { p_handle: handle || null, p_coach: id || null });
      if (r.error) return { missing: /PGRST202|42883|could not find|schema cache/i.test(String(r.error.code || '') + ' ' + String(r.error.message || '')), error: r.error };
      return { data: r.data || null };
    } catch (e) { return { error: e, offline: true }; }
  }
  async function shopPrograms(coachId) {
    if (native() || !window.DB || !DB.listPublishedPrograms) return [];
    try { return (await DB.listPublishedPrograms({})).filter(function (p) { return p.coachId === coachId; }); } catch (e) { return []; }
  }
  // The demo's programs are Sam's own published listings in the coach demo (app.js), title and length as sold there.
  function demoPrograms() {
    try {
      var mk = _buildCoachDemoData().store.marketplacePrograms || [];
      return mk.filter(function (p) { return p.status === 'published'; }).map(function (p) { return { id: p.id, title: p.title, weekCount: p.weekCount }; });
    } catch (e) { return []; }
  }
  async function boot() {
    var root = document.getElementById('cpRoot');
    if (q('preview') === '1') { root.innerHTML = ''; robots('noindex'); window.__cpgReady = true; return; }   // the editor fills it
    if (q('demo') === '1') {
      var demo = C.demoPage({ empty: q('empty') === '1', closed: q('closed') === '1', brand: q('brand') === '1', hostile: q('hostile') === '1' });
      render(demo, { mode: demo.page.applications_open ? 'apply' : 'invite', demo: true,
        programs: q('empty') === '1' ? [] : demoPrograms() });
      window.__cpgReady = true;
      return;
    }
    var handle = C.handleFromLocation(location.pathname, location.search);
    var id = !handle ? (q('id') || q('coach') || '') : '';
    if (!handle && !id) { renderError('No coach selected', 'This link is missing a coach. Ask your coach for their page link.'); window.__cpgReady = true; return; }
    var got = await readPage(handle, id);
    if (got.data && got.data.coach) {
      var data = got.data;
      var page = data.page || {};
      var me = window._user || null;
      var appsLive = page.applications_open && DB.applicationsOpen ? await DB.applicationsOpen(data.coach.id).catch(function () { return false; }) : false;
      var own = !!(me && me.id === data.coach.id);
      var mode = _confirm ? 'confirm' : own ? 'own' : me && me.userType === 'athlete' ? 'request' : appsLive ? 'apply' : 'invite';
      var closedLine = !page.applications_open ? first(data.coach.name) + ' isn’t taking applications right now.'
        : 'Applications open here soon. Reach ' + first(data.coach.name) + (data.coach.instagram ? ' on Instagram' : '') + ' for now.';
      render(data, { mode: mode, me: me, confirm: _confirm, closedLine: closedLine, programs: await shopPrograms(data.coach.id) });
      // An old handle or an ?id= link: the address bar shows the page's own address.
      if (page.published && page.handle && !page.moved && /coach-profile\.html/.test(location.pathname) && history.replaceState) {
        try { history.replaceState(null, '', '/@' + page.handle); } catch (e) {}
      }
      window.__cpgReady = true;
      return;
    }
    if (handle) {
      // Before the migration a handle can't be read: say so plainly, never "not found" for a page that may exist.
      if (got.missing || got.offline || got.error) renderError('This page isn’t ready yet', got.offline ? 'No connection. Check it and try again.' : 'Coach pages switch on with the next update. Ask the coach for their profile link for now.');
      else renderError('No coach page here', 'There’s no page at ' + C.pageShort(handle) + '. Check the spelling, or ask the coach for their link.',
        quiet(native() ? 'index.html' : '/', 'Back to POWALIFTA', true));
      window.__cpgReady = true;
      return;
    }
    await renderLegacy(id);
    window.__cpgReady = true;
  }

  window.CoachPageView = { render: render, boot: boot, applyForm: cpApplyForm, requestJoin: cpRequestJoin };
})();
