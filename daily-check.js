/* THE MORNING CHECK (27 Nov 2026). The owner: "the main question every day should be when they wake up
   or when they open the app, and they should get a notification as well asking them to weigh in. And if
   they don't weigh in, there should be option just saying that they didn't weigh in for the day. And then
   they can be asked, how do you feel today?"

   Where: athlete.html, phone layouts only (the iPhone app, html.native, and the phone web at 900 px and
   under). The laptop website (901 px and wider, not native) never sees any of it.

   1. Once a day, the first time the app opens or comes to the front on a new local date, a bottom sheet asks:
        step 1  What do you weigh today?   (skipped when today already has a weigh-in: typed, widget, Health)
                Save → athlete.html's saveBodyweightEntry, the one every weigh-in goes through.
                "Didn't weigh in today" → remembered for the day on this device (no bodyweight row).
        step 2  How do you feel today?     (skipped when already answered) → app.js setReadiness, as Train's card.
        step 3  only when the app already has more to ask today: the coach's own questions
                (dueCheckinQuestions → openCustomCheckinSheet) or the weekly check-in (openCheckinModal). Answer / Later.
      It never opens twice in a day (closing it counts), never over a session in progress (a set logged today,
      the rest timer, Lift mode, meet mode), another sheet or modal, a tour, or the intake. When it could not
      open or was closed, Train's strip carries it: the weigh-in tile moves in front of "How do you feel today?".
   2. The morning reminder (iPhone app): one local notification on each of the next 7 mornings at the lifter's
      time (default 07:00), stable ids 8101-8107, replaced at every open and resume; today's is left out once
      today's weigh-in is answered or skipped. Settings → Notifications has the row ("Morning weigh-in": on/off +
      time); the Weigh-in sheet's Morning reminder row is the same setting (powa-weigh-remind / powa-weigh-time).
      It replaces native-bridge.js's old repeating reminder (id 8080, cancelled here), so one notification a day.
      Never asks iOS at launch: only a tap on a switch asks. In a browser there is no reminder (a web push would
      need a server schedule).

   Day state: localStorage powa-daily-<user id> = { 'YYYY-MM-DD': { s: shown, w: didn't weigh in, x: step 3 offered } },
   the last 60 days. The pure core (PowaDaily.core) is unit-tested in tests.html "daily check".
   powa-daily-quiet = '1' (the scanners and picture scripts): never opens by itself. */
(function () {
  'use strict';

  var KEEP_DAYS = 60;
  var IDS = [8101, 8102, 8103, 8104, 8105, 8106, 8107];
  var LEGACY_ID = 8080;                  // native-bridge.js's old daily repeat
  var DEFAULT_TIME = '07:00';
  var ON_KEY = 'powa-weigh-remind', TIME_KEY = 'powa-weigh-time';

  // ---------------------------------------------------------------- pure core
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(iso, n) { var p = iso.split('-').map(Number); return isoOf(new Date(p[0], p[1] - 1, p[2] + n)); }
  function parseTime(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) m = /^(\d{1,2}):(\d{2})$/.exec(DEFAULT_TIME);
    return { hh: Number(m[1]), mm: Number(m[2]) };
  }
  // The days kept: the last KEEP_DAYS up to today, nothing older, nothing malformed.
  function prune(days, today) {
    var out = {}, from = addDays(today, -(KEEP_DAYS - 1));
    Object.keys(days || {}).filter(function (k) { return /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= from && k <= today; })
      .sort().slice(-KEEP_DAYS).forEach(function (k) { out[k] = days[k]; });
    return out;
  }
  // o: { today, weighIns: [{ date }], readiness (today's answer or null), day ({ w, x }), extra (null | { kind }) }
  // → 'weigh' | 'feel' | 'extra' | null.
  function weighResolved(o) {
    return !!(o.day && o.day.w) || (o.weighIns || []).some(function (b) { return b && b.date === o.today && Number(b.weight) > 0; });
  }
  function nextStep(o) {
    if (!weighResolved(o)) return 'weigh';
    if (!o.readiness) return 'feel';
    if (o.extra && !(o.day && o.day.x)) return 'extra';
    return null;
  }
  // The steps still to answer, in order (the sheet's "1 of 2").
  function steps(o) {
    var s = [];
    if (!weighResolved(o)) s.push('weigh');
    if (!o.readiness) s.push('feel');
    if (o.extra && !(o.day && o.day.x)) s.push('extra');
    return s;
  }
  // Whether the sheet opens by itself now. o: { phone, day, busy, next, fromTap, quiet }
  function shouldOpen(o) {
    if (!o.phone || o.busy || !o.next || o.quiet && !o.fromTap) return false;
    if (o.day && o.day.s && !o.fromTap) return false;
    return true;
  }
  // A session under way: a set logged today, the rest timer, Lift or meet mode.
  function sessionBusy(o) {
    return !!(o.loggedToday || o.resting || o.liftMode || o.meetMode);
  }
  // The next 7 mornings to remind, as ms timestamps, from `now` (ms), the time 'HH:MM', and whether today's
  // weigh-in is already answered or skipped. Today counts only while its time is still ahead and it is open.
  function reminderTimes(now, time, todayDone) {
    var t = parseTime(time), d0 = new Date(now), out = [];
    for (var i = 0; out.length < IDS.length && i <= IDS.length; i++) {
      var at = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i, t.hh, t.mm, 0, 0);
      if (i === 0 && (todayDone || at.getTime() <= now)) continue;
      out.push(at.getTime());
    }
    return out;
  }

  var core = { prune: prune, nextStep: nextStep, steps: steps, shouldOpen: shouldOpen, sessionBusy: sessionBusy,
    reminderTimes: reminderTimes, parseTime: parseTime, addDays: addDays, KEEP_DAYS: KEEP_DAYS, IDS: IDS, DEFAULT_TIME: DEFAULT_TIME };

  // ---------------------------------------------------------------- the page
  var ctx = {};            // athlete.html's hooks (start())
  var started = false;
  var openClose = null;    // the open sheet's close()
  var pendingTap = false;  // the reminder was tapped: open even after a closed sheet today

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function me() { try { return (typeof getCurrentUser === 'function' && getCurrentUser()) || window._user || null; } catch (e) { return null; } }
  function today() { return typeof todayISO === 'function' ? todayISO() : isoOf(new Date()); }
  function isDemo() { return !!window._demoMode; }
  function native() { return !!(window.PowaNative && PowaNative.isNative && PowaNative.isNative()); }
  function plugin() { var P = window.Capacitor && window.Capacitor.Plugins; return P && P.LocalNotifications ? P.LocalNotifications : null; }
  function isPhone() {
    var h = document.documentElement;
    if (h.classList.contains('native')) return true;
    if (window.LifterSide && LifterSide.isLaptop) return !LifterSide.isLaptop();
    try { return !matchMedia('(min-width: 901px)').matches; } catch (e) { return true; }
  }
  function athlete() { var u = me(); return u && u.id && u.userType !== 'coach' ? u : null; }

  function dayKey() { var u = me(); return 'powa-daily-' + ((u && u.id) || 'anon'); }
  function readDays() { try { return JSON.parse(lsGet(dayKey()) || '{}') || {}; } catch (e) { return {}; } }
  function dayState() { return readDays()[today()] || {}; }
  function markDay(patch) {
    var t = today(), all = readDays(), d = Object.assign({}, all[t] || {}, patch);
    all[t] = d;
    lsSet(dayKey(), JSON.stringify(prune(all, t)));
    return d;
  }

  function weighIns() {
    var u = me(); if (!u || typeof Store === 'undefined') return [];
    return (Store.get().bodyweight || []).filter(function (b) { return b.athleteId === u.id && b.weight > 0; })
      .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }
  function readinessToday() { return typeof getReadiness === 'function' ? getReadiness(today()) : null; }
  function coachFirst() {
    var u = me(), c = u && typeof Store !== 'undefined' ? (Store.get().coaches || []).find(function (x) { return x.id === u.coachId; }) : null;
    return c && c.name ? c.name.split(' ')[0] : 'Your coach';
  }
  // What else the app already asks today: the coach's own questions first, then the weekly check-in.
  function extraDue() {
    var u = me(); if (!u || !u.coachId || typeof Store === 'undefined') return null;
    var s = Store.get();
    try {
      var due = typeof dueCheckinQuestions === 'function' ? dueCheckinQuestions(s.checkinQuestions, s.checkinAnswers, u.id) : [];
      if (due && due.length && typeof openCustomCheckinSheet === 'function') return { kind: 'custom', n: due.length };
    } catch (e) {}
    try {
      var wk = typeof mondayOf === 'function' ? mondayOf(today()) : null;
      var sent = wk && (s.checkins || []).some(function (c) { return c.athleteId === u.id && c.weekStart === wk; });
      if (wk && !sent && typeof openCheckinModal === 'function') return { kind: 'weekly', week: wk };
    } catch (e) {}
    return null;
  }
  function state() {
    return { today: today(), weighIns: weighIns(), readiness: readinessToday(), day: dayState(), extra: extraDue() };
  }

  function busyNow() {
    var u = me(), t = today();
    var logged = !!(u && typeof Store !== 'undefined' && (Store.get().workoutLogs || []).some(function (l) { return l.athleteId === u.id && l.date === t; }));
    var b = document.body;
    if (sessionBusy({ loggedToday: logged, resting: b.classList.contains('rest-open'),
      liftMode: !!document.querySelector('.lift-mode'), meetMode: !!document.querySelector('.meet-mode') })) return true;
    // Something else is on screen: a sheet, a modal, a tour, the onboarding, a full-screen mode.
    if (document.querySelector('.ui-sheet-veil:not(.leaving), .modal-backdrop.open, .ob-sheet, .dtour, .tour-overlay, .tour-pop, .cmd-mode, .wrap-mode, .wnd, .pr-toast.pr-moment')) return true;
    // The app's first-run tour (real accounts) or the demo's guided tour that hasn't run yet: their visit.
    if (!isDemo() && typeof isTourDone === 'function' && !isTourDone('athlete')) return true;
    if (isDemo()) {
      var solo = /[?&]solo=1\b/.test(location.search || '');
      if (lsGet('powa-demo-tour-seen-' + (solo ? 'solo' : 'lifter')) !== '1') return true;
    }
    if (document.visibilityState === 'hidden') return true;
    return false;
  }

  // Train's strip: the weigh-in tile goes first while today's weigh-in is still open (phone only).
  function weighOpen() {
    if (!isPhone() || !athlete()) return false;   // not tied to start(): Train's first render already has the order
    return !weighResolved({ today: today(), weighIns: weighIns(), day: dayState() });
  }

  function maybeOpen(why) {
    if (!started || openClose || !athlete()) return false;
    var st = state(), next = nextStep(st);
    var go = shouldOpen({ phone: isPhone(), day: st.day, busy: busyNow(), next: next, fromTap: why === 'tap' || pendingTap, quiet: lsGet('powa-daily-quiet') === '1' });
    if (!go) return false;
    pendingTap = false;
    open(st);
    return true;
  }

  // ---------------------------------------------------------------- the sheet
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function unitWord() { return typeof unitLabel === 'function' ? unitLabel() : 'kg'; }
  function toDisplay(kg) { return typeof kgToDisplay === 'function' ? Number(kgToDisplay(kg, 1)) : Math.round(kg * 10) / 10; }
  function toKg(v) { return typeof displayToKg === 'function' ? displayToKg(v) : v; }
  function say(m, ms) { try { if (typeof toast === 'function') toast(m, ms); } catch (e) {} }
  function tick() { try { if (typeof hapticTick === 'function') hapticTick(); } catch (e) {} }
  function rerender() {
    try { if (typeof renderToday === 'function') renderToday(); } catch (e) {}
    try { if (typeof renderAthleteYou === 'function') renderAthleteYou(); } catch (e) {}
  }
  function relDay(iso) {
    var d = Math.round((Date.parse(today()) - Date.parse(iso)) / 86400000);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 7 ? d + ' days ago' : (typeof fmtDateShort === 'function' ? fmtDateShort(iso) : iso);
  }

  function open(st0) {
    markDay({ s: 1 });
    var plan = steps(st0);          // the count shown ("1 of 2") is fixed at open
    var said = { weigh: null, feel: null };
    var poll = null;
    var close = uiSheet(null, function (sheet, closeSheet) {
      sheet.classList.add('dc-sheet');
      var body = h('div', { class: 'dc-body' });
      sheet.appendChild(body);
      function head(step, title) {
        var i = plan.indexOf(step);
        body.appendChild(h('div', { class: 'dc-count', text: plan.length > 1 ? 'Morning check · ' + (i + 1) + ' of ' + plan.length : 'Morning check' }));
        body.appendChild(h('h3', { class: 'ui-sheet-h dc-h', text: title }));
      }
      function finish() {
        closeSheet();
        if (said.feelKey === 'rough') return;                // the Beat up toast says what matters
        var bits = [];
        if (said.weigh != null) bits.push(said.weigh);
        if (said.feel) bits.push(said.feel);
        say(bits.length ? 'Morning check done · ' + bits.join(' · ') : 'Morning check done');
      }
      function draw() {
        body.innerHTML = '';
        clearInterval(poll); poll = null;
        var st = state(), next = nextStep(st);
        if (!next || (next === 'extra' && plan.indexOf('extra') < 0)) { finish(); return; }
        if (next === 'weigh') drawWeigh(st);
        else if (next === 'feel') drawFeel();
        else drawExtra(st.extra);
      }
      function drawWeigh(st) {
        var list = st.weighIns, last = list.filter(function (b) { return b.date < st.today; }).pop();
        head('weigh', 'What do you weigh today?');
        body.appendChild(h('p', { class: 'ui-sheet-sub dc-sub', text: last ? 'Last ' + toDisplay(last.weight).toFixed(1) + ' ' + unitWord() + ', ' + relDay(last.date) + '.' : 'First thing, before you eat, is the steadiest number.' }));
        var input = h('input', { type: 'text', inputmode: 'decimal', enterkeyhint: 'done', autocomplete: 'off', class: 'dc-input',
          'aria-label': 'Your weight today in ' + unitWord(), placeholder: last ? toDisplay(last.weight).toFixed(1) : '' });
        var field = h('label', { class: 'dc-field' }, [input, h('span', { class: 'dc-unit', 'aria-hidden': 'true', text: unitWord() })]);
        body.appendChild(field);
        var save = h('button', { class: 'btn btn-primary btn-lg btn-block dc-save', type: 'button', text: 'Save' });
        var skip = h('button', { class: 'ui-text-btn dc-quiet dc-skip', type: 'button', text: 'Didn\'t weigh in today' });
        body.appendChild(save); body.appendChild(skip);
        var doSave = function () {
          var v = parseFloat(String(input.value).replace(',', '.'));
          var lo = unitWord() === 'lbs' ? 44 : 20, hi = unitWord() === 'lbs' ? 990 : 450;
          if (!isFinite(v) || v < lo || v > hi) { say(input.value.trim() ? 'That doesn\'t look like a bodyweight' : 'Type your weight, or tap Didn\'t weigh in today'); try { input.focus(); } catch (e) {} return; }
          save.disabled = true; skip.disabled = true;
          var kg = toKg(Math.round(v * 10) / 10);
          var p = ctx.saveWeighIn ? ctx.saveWeighIn(kg) : (typeof saveBodyweightEntry === 'function' ? saveBodyweightEntry(today(), kg) : Promise.resolve(false));
          Promise.resolve(p).then(function (ok) {
            if (!ok) { save.disabled = false; skip.disabled = false; return; }
            said.weigh = (Math.round(v * 10) / 10).toFixed(1) + ' ' + unitWord();
            try { if (window.PowaNative && PowaNative.isNative && PowaNative.isNative()) PowaNative.haptic('MEDIUM'); } catch (e) {}
            rerender(); draw();           // saveBodyweightEntry resyncs the reminders itself
          });
        };
        save.addEventListener('click', doSave);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSave(); } });
        skip.addEventListener('click', function () {
          markDay({ w: 1 }); tick();
          said.weigh = 'no weigh-in';
          rerender(); syncReminders(); draw();
        });
        // Apple Health or the widget brought today's weigh-in while this was open: on to the next step.
        poll = setInterval(function () { if (!input.value && nextStep(state()) !== 'weigh') draw(); }, 1000);
      }
      function drawFeel() {
        head('feel', 'How do you feel today?');
        // As Train's card: last night and the heart rate from Apple Health (when on), and the answer they point to.
        var line = '', sug = null;
        try {
          var rec = window.PowaHealthJS ? PowaHealthJS.cachedRecovery() : null;
          var rd = typeof myReadiness === 'function' ? myReadiness() : null;
          line = rd && rd.state === 'low' ? rd.line + (rec && rec.sleepMin != null ? ' · slept ' + PowaHealthJS.sleepText(rec.sleepMin) : '') : rec ? PowaHealthJS.recoveryLine(rec) : '';
          sug = rec ? PowaHealthJS.suggestReadiness(rec) : null;
        } catch (e) {}
        body.appendChild(h('p', { class: 'ui-sheet-sub dc-sub', text: line || 'Sleep, soreness, the lot. Beat up starts today 5% lighter.' }));
        var row = h('div', { class: 'dc-feel', role: 'group', 'aria-label': 'How do you feel today?' });
        var R = typeof READINESS !== 'undefined' ? READINESS : { fresh: { label: 'Fresh' }, normal: { label: 'Normal' }, rough: { label: 'Beat up' } };
        Object.keys(R).forEach(function (k) {
          var b = h('button', { type: 'button', class: 'dc-opt' + (k === sug ? ' is-suggested' : ''), 'data-k': k, text: R[k].label });
          if (k === sug) b.setAttribute('aria-description', 'Suggested from your sleep and heart rate in Apple Health');
          b.addEventListener('click', function () {
            tick();
            said.feel = R[k].label; said.feelKey = k;
            if (ctx.answerReadiness) ctx.answerReadiness(k); else if (typeof setReadiness === 'function') { setReadiness(today(), k); rerender(); }
            draw();
          });
          row.appendChild(b);
        });
        body.appendChild(row);
        var later = h('button', { class: 'ui-text-btn dc-quiet', type: 'button', text: 'Not now' });
        later.addEventListener('click', closeSheet);
        body.appendChild(later);
      }
      function drawExtra(x) {
        var first = coachFirst();
        head('extra', x.kind === 'custom' ? first + ' asks ' + x.n + (x.n === 1 ? ' question' : ' questions') : 'Your weekly check-in');
        body.appendChild(h('p', { class: 'ui-sheet-sub dc-sub', text: x.kind === 'custom' ? first + ' sees your answers. Skip any you like.' : '30 seconds for ' + first + ': sleep, soreness, stress and how training feels.' }));
        var go = h('button', { class: 'btn btn-primary btn-lg btn-block dc-save', type: 'button', text: 'Answer' });
        var later = h('button', { class: 'ui-text-btn dc-quiet', type: 'button', text: 'Later' });
        body.appendChild(go); body.appendChild(later);
        go.addEventListener('click', function () {
          markDay({ x: 1 });
          closeSheet();
          // After this sheet has left (uiSheet takes 200 ms), so the next one isn't swallowed by it.
          setTimeout(function () {
            try { if (x.kind === 'custom') openCustomCheckinSheet(); else openCheckinModal(x.week); } catch (e) {}
          }, 280);
        });
        later.addEventListener('click', function () { markDay({ x: 1 }); finish(); });
      }
      draw();
    }, { cls: 'dc-sheet', onClose: function () { clearInterval(poll); openClose = null; } });
    openClose = close;
  }

  // ---------------------------------------------------------------- the reminder (iPhone app)
  function reminderOn() { return lsGet(ON_KEY) !== '0'; }
  function reminderTime() { var t = lsGet(TIME_KEY); return t && /^\d{1,2}:\d{2}$/.test(t) ? t : DEFAULT_TIME; }
  function cancelAll(LN) {
    var list = IDS.concat([LEGACY_ID]).map(function (id) { return { id: id }; });
    return Promise.resolve(LN.cancel({ notifications: list })).catch(function () {});
  }
  function setPerm(p) { try { if (window.PowaNative) PowaNative._displayPerm = p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt'; } catch (e) {} }
  var _sync = Promise.resolve(true);
  // { ask: true } only from a tap (a switch): asks iOS when it hasn't been asked. Resolves true when the
  // reminders are as they should be (scheduled, or off by choice), false when iOS doesn't allow them.
  function syncReminders(opts) {
    _sync = _sync.then(function () { return doSync(opts || {}); }, function () { return doSync(opts || {}); });
    return _sync;
  }
  async function doSync(opts) {
    var LN = plugin();
    if (!native() || !LN) return false;
    try {
      await cancelAll(LN);
      if (!athlete()) return true;                           // signed out, or a coach: none
      if (isDemo() && !core._allowDemo) return false;        // the demo is a preview: nothing on the phone
      if (!reminderOn()) return true;
      var perm = await LN.checkPermissions();
      if (perm.display !== 'granted' && opts.ask && perm.display !== 'denied') perm = await LN.requestPermissions();
      setPerm(perm.display);
      if (perm.display !== 'granted') return false;
      try {
        await LN.registerActionTypes({ types: [{ id: 'POWA_WEIGH_IN', actions: [
          { id: 'log', title: 'Log weight', input: true, inputButtonTitle: 'Save', inputPlaceholder: "Today's weight", foreground: true }
        ] }] });
      } catch (e) {}
      var t = today();
      var done = weighResolved({ today: t, weighIns: weighIns(), day: dayState() });
      var times = reminderTimes(Date.now(), reminderTime(), done);
      await LN.schedule({ notifications: times.map(function (at, i) {
        return { id: IDS[i], title: 'Morning weigh-in', body: 'What do you weigh today?',
          schedule: { at: new Date(at), allowWhileIdle: true }, actionTypeId: 'POWA_WEIGH_IN',
          extra: { url: 'athlete.html', kind: 'weigh-in', day: isoOf(new Date(at)) } };
      }) });
      return true;
    } catch (e) { try { console.warn('morning reminder schedule failed', e); } catch (x) {} return false; }
  }
  async function cancelReminders() { var LN = plugin(); if (LN) await cancelAll(LN); }

  // Every caller of the old reminder (the Weigh-in sheet's switch, the allow-notifications card, the launch)
  // now schedules these: one reminder a day, one setting.
  if (window.PowaNative) {
    PowaNative.scheduleWeightReminder = function (o) { return syncReminders({ ask: !(o && o.quiet) }); };
    PowaNative.cancelWeightReminder = cancelReminders;
  }
  // Tapping the reminder opens the app (native-bridge.js), where the sheet is waiting.
  (function listen() {
    var LN = plugin();
    if (!native() || !LN || !LN.addListener) return;
    try {
      LN.addListener('localNotificationActionPerformed', function (a) {
        var ex = a && a.notification && a.notification.extra;
        if (!ex || ex.kind !== 'weigh-in' || (a.actionId && a.actionId !== 'tap')) return;
        pendingTap = true;
        if (started) setTimeout(function () { maybeOpen('tap'); }, 700);
      });
    } catch (e) {}
  })();

  // ---------------------------------------------------------------- Settings → Notifications
  function permNow() {
    if (window.PowaNative && PowaNative.notifyPermission) return Promise.resolve(PowaNative.notifyPermission()).catch(function () { return null; });
    return Promise.resolve(null);
  }
  // The row wears the push rows' own look (app.js's pref row markup and its switch), the time under its line.
  var PREF = 'email' + '-pref-row';
  function settingsRow(sheet) {
    if (!native() || !athlete()) return null;
    var box = h('div', { class: 'set-sheet-box dc-set' });
    box.appendChild(h('p', { class: 'dim text-sm mb-8', text: 'On this iPhone' }));
    var input = h('input', { type: 'checkbox', id: 'dcRemind', 'aria-label': 'Morning weigh-in reminder' });
    var sw = { input: input };
    var sub = h('span', { class: 'epr-sub dim text-xs' });
    var time = h('input', { type: 'time', class: 'bw-remind-time dc-time', 'aria-label': 'Morning weigh-in time' });
    time.value = reminderTime();
    var text = h('span', { class: 'epr-text' }, [h('span', { class: 'epr-label', text: 'Morning weigh-in' }), sub, time]);
    var row = h('label', { class: PREF + ' dc-remind', for: 'dcRemind' }, [text, input]);
    var perm = window.PowaNative ? PowaNative._displayPerm : null;
    var paint = function () {
      var on = input.checked;
      time.disabled = !on || perm === 'denied';
      time.hidden = perm === 'denied' || !on;
      sub.textContent = perm === 'denied' ? 'Notifications are off for POWALIFTA. Turn them on in iPhone Settings → Notifications → POWALIFTA.'
        : on ? 'Asks what you weigh each morning at this time, except on a day you\'ve already answered.' : 'Off. Turn it on for a nudge each morning.';
    };
    var busy = false;
    input.checked = reminderOn() && perm === 'granted';
    input.addEventListener('change', async function () {
      var want = input.checked;
      try { if (typeof hapticTick === 'function') hapticTick(); } catch (e) {}
      if (isDemo()) { paint(); say('Preview only in demo mode.'); return; }
      lsSet(ON_KEY, want ? '1' : '0');
      paint();
      if (!want) { syncReminders(); return; }
      busy = true;
      var ok = await syncReminders({ ask: true });   // iOS asks now if it hasn't yet
      busy = false;
      perm = window.PowaNative ? PowaNative._displayPerm : perm;
      if (!ok) { sw.input.checked = false; if (perm !== 'denied') say('Couldn\'t set the reminder. Try again in a minute.', 4000); }
      paint();
    });
    // A tap on the time opens iOS's picker, not the switch (the row is a label).
    time.addEventListener('click', function (e) { e.stopPropagation(); });
    time.addEventListener('change', function () {
      if (isDemo()) { say('Preview only in demo mode.'); return; }
      lsSet(TIME_KEY, time.value || DEFAULT_TIME);
      syncReminders();
      say('Morning weigh-in at ' + (time.value || DEFAULT_TIME));
    });
    paint();
    box.appendChild(row);
    if (sheet) sheet.appendChild(box);
    // What iOS says right now (iPhone Settings may have changed it since the app last asked).
    permNow().then(function (p) {
      if (busy || p == null) return;
      perm = p;
      if (!isDemo()) sw.input.checked = reminderOn() && p === 'granted';
      paint();
    });
    return box;
  }

  // ---------------------------------------------------------------- start
  // athlete.html calls this once at boot, with { answerReadiness(k), saveWeighIn(kg) }.
  function start(hooks) {
    if (started) return;
    ctx = hooks || {};
    started = true;
    syncReminders();
    // After the first render has settled and anything that opens by itself at launch has (the intake at 0.9 s,
    // Apple Health's weigh-ins at 1.5 s): the sheet never lands on top of them.
    setTimeout(function () { maybeOpen('boot'); }, 2200);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      syncReminders();
      setTimeout(function () { maybeOpen('resume'); }, 900);
    });
  }

  window.PowaDaily = { core: core, start: start, maybeOpen: maybeOpen, weighOpen: weighOpen, settingsRow: settingsRow,
    syncReminders: syncReminders, cancelReminders: cancelReminders, dayState: dayState, markDay: markDay,
    reminderTime: reminderTime, isOpen: function () { return !!openClose; } };
})();
