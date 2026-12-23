/* athlete-today.js: TODAY, the lifter's session as one table (the owner, 18 Dec: "the train page is kinda useless
   cause no athlete will pull out their phone to do that ... rethink it from an athlete's POV").

   A powerlifter looks at the phone twice: once before the session (what's on the bar, what did coach say) and once
   after it (log it). So Today is a 5-second glance and a 20-second log:
   - the coach's note pinned on top; the meet takes the top from 8 weeks out (countdown, weigh-in, bodyweight vs class,
     the attempts, the kit);
   - the session as one table: exercise · sets × reps · RPE or % · YOUR load, with the plates per side printed under
     every working weight (no maths in the gym), warm-ups and the rack card one tap away;
   - Log the session (after, the default): everything written is pre-filled; the top set's RPE is asked first, the
     back-offs are one tap, only what differed changes (a missed rep, a skipped set, a pain flag);
   - Log live: the set-by-set Train screen (renderToday, Lift mode) exactly as it was, for those who want it.

   Built on the page's own state and functions: getProgram / getCurrentDay / getSessionDate, smartFor / carryFor (the
   load the old screen shows), toggleSet (the one way a set gets logged), skipSet, openPainSheet, buildWarmupHtml,
   plateLoadout, getMeetPlan. Nothing here writes the database except through those.
   Hooked in by athlete.html with one script tag after the page's glue: it wraps renderToday and _applyCoachShape. */
(function () {
  'use strict';
  var LIVE_KEY = 'powa-at-live';
  var KIT_KEY = 'powa-meet-kit-';
  var IC = {
    rack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M9.5 7h5M9.5 11h5M9.5 15h3"/></svg>',
    film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3"/></svg>',
    tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 12.5l4 4 9-9.5"/></svg>',
    pain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  // ---------- small pure helpers ----------
  function num(v) { var n = Number(v); return isFinite(n) ? String(Math.round(n * 100) / 100) : String(v == null ? '' : v); }
  function disp(kg) { var v = kgToDisplay(kg); return v == null ? '' : num(v); }
  function esc(s) { return escHtml(String(s == null ? '' : s)); }
  function isMain(ex) { return MAIN_LIFTS.indexOf(ex.lift) >= 0; }
  function liftCls(ex) { return isMain(ex) ? ' lift-' + ex.lift : ''; }
  function dayLabel(iso) { return new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }

  // The effort as a coach writes it: "@8", "@8–9", "2 RIR", "75%", "75% @8".
  function effortOf(s) {
    var out = [];
    if (s.pct != null && s.pct !== '' && Number(s.pct) > 0) out.push(num(s.pct) + (Number(s.pctHi) > Number(s.pct) ? '–' + num(s.pctHi) : '') + '%');
    if (s.rpe != null && s.rpe !== '' && Number(s.rpe) > 0) {
      if (s.rir) out.push(setEffortText(s));
      else out.push('@' + num(s.rpe) + (Number(s.rpeHi) > Number(s.rpe) ? '–' + num(s.rpeHi) : ''));
    }
    return out.join(' ');
  }
  // The effort in the table's narrow column: it may break between the % and the RPE, never inside "2 RIR".
  function effHtml(t) { return esc(t).replace(/ RIR/g, '\u00a0RIR'); }
  // The load this set goes on the bar at (what the old Train card shows): logged → what was lifted; the smart next set
  // or a beat-up morning → its moved load; the written load; else the carry (same as last set / last time / suggested).
  function loadOf(ex, si) {
    var s = ex.sets[si];
    if (!s) return { kg: 0 };
    if (s.completed) return { kg: Number(s.weight) || 0, done: true };
    var sm = null; try { sm = smartFor(ex, si); } catch (e) {}
    if (sm && sm.kg > 0) return { kg: sm.kg, moved: true, from: sm.fromKg };
    if (Number(s.weight) > 0) return { kg: loadKg(Number(s.weight)) };
    var c = null; try { c = carryFor(ex, si); } catch (e) {}
    if (c && c.kg > 0) return { kg: c.kg, carry: c.from };
    return { kg: 0 };
  }
  function meetDayToday() {
    var m = nextMeet();
    return !!(m && m.days === 0);
  }
  // Plates on one side, grouped: "3×25 5 1.25". Meet day loads with 2.5 kg collars.
  function platesText(kg) {
    if (!(kg > 0)) return '';
    var r = plateLoadout(kg, meetDayToday() ? { collarKg: 2.5 } : null);
    if (r.error && !r.plates.length) return '';
    if (!r.plates.length) return 'bar';
    var g = [];
    r.plates.forEach(function (p) { var last = g[g.length - 1]; if (last && last.p === p) last.n++; else g.push({ p: p, n: 1 }); });
    return g.map(function (x) { return (x.n > 1 ? x.n + '×' : '') + num(x.p); }).join(' ');
  }
  // Group a lift's sets into rows: consecutive sets with the same reps, effort, load and state share one row ("3 × 5").
  function groupsOf(ex) {
    var out = [];
    (ex.sets || []).forEach(function (s, i) {
      var L = loadOf(ex, i);
      var st = s.completed ? 'done' : s.skipped ? 'skip' : 'open';
      var reps = s.completed ? s.reps : s.reps;
      var eff = effortOf(s);
      var felt = s.completed && Number(s.actualRpe) > 0 ? '@' + num(s.actualRpe) : '';
      var key = [st, reps, eff, L.kg, felt, s.extra ? 'x' : ''].join('|');
      var last = out[out.length - 1];
      if (last && last.key === key) { last.n++; last.idx.push(i); return; }
      out.push({ key: key, n: 1, idx: [i], reps: reps, eff: eff, felt: felt, kg: L.kg, st: st, moved: !!L.moved, carry: L.carry || '', set: s });
    });
    return out;
  }
  // The top set: the heaviest working set to come (or done) on a main lift, the first of equals.
  function topIndex(ex) {
    var best = -1, bk = 0;
    (ex.sets || []).forEach(function (s, i) { if (s.skipped) return; var k = loadOf(ex, i).kg; if (k > bk + 0.01) { bk = k; best = i; } });
    return best;
  }

  // ---------- state: which view ----------
  function sessKey(cur, date) { return date + '|' + cur.week.id + '|' + cur.day.id; }
  function liveOn(cur, date) { try { return sessionStorage.getItem(LIVE_KEY) === sessKey(cur, date); } catch (e) { return false; } }
  function setLive(cur, date, on) { try { if (on) sessionStorage.setItem(LIVE_KEY, sessKey(cur, date)); else sessionStorage.removeItem(LIVE_KEY); } catch (e) {} }
  // The same conditions renderToday draws a session under (anything else, it keeps the screen: rest day, first run,
  // a training log, nothing on this date).
  function sessionNow() {
    try {
      var prog = getProgram();
      if (!prog) return null;
      var date = getSessionDate();
      if (isRestDay(user.id, date)) return null;
      if (!user.coachId && window.SoloStart && (SoloStart.isEmptyProgram(prog) && !SoloStart.isLogProgram(prog))) return null;
      if (window.SoloStart && SoloStart.isLogProgram(prog)) return null;   // a free training log: lifts are added as you go
      if (typeof _setupOpen !== 'undefined' && _setupOpen && !user.coachId) return null;
      var cur = getCurrentDay();
      if (!cur || !_dayBound(cur, date)) return null;
      if (!(cur.day.exercises || []).length) return null;
      return { prog: prog, cur: cur, date: date };
    } catch (e) { return null; }
  }

  // ---------- the meet ----------
  function nextMeet() {
    var m = null;
    try { m = lifterCalendarMeet(); } catch (e) {}
    var date = m && m.date ? String(m.date).slice(0, 10) : null;
    if (!date) { try { date = localStorage.getItem('powa-meet-date'); } catch (e) {} }
    if (!date) return null;
    var d = daysUntil(date);
    if (d == null || d < 0) return null;
    return { meet: m || { name: 'Your meet', date: date }, date: date, days: d };
  }
  function kitItems() {
    return [['singlet', 'Singlet'], ['tee', 'T-shirt (IPF list)'], ['belt', 'Belt'], ['sleeves', 'Knee sleeves'], ['wraps', 'Wrist wraps'],
      ['socks', 'Deadlift socks'], ['shoes', 'Squat and deadlift shoes'], ['id', 'ID and membership card'], ['food', 'Food and water'], ['chalk', 'Chalk, tape']];
  }
  function kitState(date) { try { return JSON.parse(localStorage.getItem(KIT_KEY + date) || '{}') || {}; } catch (e) { return {}; } }
  function openKit(date, after) {
    uiSheet('Meet kit', function (sheet, close) {
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'IPF kit for the day. Ticks stay on this phone.'));
      var st = kitState(date);
      var list = el('div', { class: 'at-kit', role: 'group', 'aria-label': 'Meet kit' });
      kitItems().forEach(function (k) {
        var b = el('button', { type: 'button', class: 'at-kit-row' + (st[k[0]] ? ' on' : ''), 'aria-pressed': st[k[0]] ? 'true' : 'false' });
        b.innerHTML = '<span class="at-kit-box">' + IC.tick + '</span><span>' + esc(k[1]) + '</span>';
        b.addEventListener('click', function () {
          st[k[0]] = !st[k[0]];
          try { localStorage.setItem(KIT_KEY + date, JSON.stringify(st)); } catch (e) {}
          b.classList.toggle('on', !!st[k[0]]); b.setAttribute('aria-pressed', st[k[0]] ? 'true' : 'false');
          try { hapticTick(); } catch (e) {}
        });
        list.appendChild(b);
      });
      sheet.appendChild(list);
      var done = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button' }, 'Done');
      done.addEventListener('click', close);
      sheet.appendChild(done);
    }, { cls: 'at-sheet', onClose: after });
  }
  function bwRows() { try { return _bwSeries(); } catch (e) { return []; } }
  function spark(rows, limitKg) {
    var pts = rows.slice(-14);
    if (pts.length < 2) return '';
    var ys = pts.map(function (r) { return Number(r.weight); });
    if (limitKg) ys.push(limitKg);
    var lo = Math.min.apply(null, ys) - 0.3, hi = Math.max.apply(null, ys) + 0.3, W = 96, H = 28;
    var y = function (v) { return (H - 2 - (v - lo) / (hi - lo) * (H - 4)).toFixed(1); };
    var d = pts.map(function (r, i) { return (i ? 'L' : 'M') + (i / (pts.length - 1) * W).toFixed(1) + ' ' + y(Number(r.weight)); }).join(' ');
    var lim = limitKg ? '<path class="at-spark-lim" d="M0 ' + y(limitKg) + 'H' + W + '"/>' : '';
    return '<svg class="at-spark" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">' + lim + '<path d="' + d + '"/></svg>';
  }
  function meetBlock(m) {
    var wrap = el('div', { class: 'at-meet' + (m.days <= 56 ? ' is-on' : ' is-far') });
    var name = (m.meet && m.meet.name) || 'Your meet';
    var go = function () { try { if (m.days === 0 || meetLiveToday()) openMeetMode(); else openMeetModal(); } catch (e) {} };
    if (m.days > 56) {
      // Further out than 8 weeks: one quiet line. The meet takes the top of Today from 8 weeks out.
      var r = el('button', { class: 'at-meet-line', type: 'button' });
      r.innerHTML = '<span class="at-meet-ic">' + IC.flag + '</span><span class="at-meet-lt"><b>' + esc(name) + '</b> · ' + esc(dayLabel(m.date)) + '</span><span class="at-meet-n">' + Math.round(m.days / 7) + ' wk</span>';
      r.addEventListener('click', go);
      wrap.appendChild(r);
      return wrap;
    }
    var head = el('button', { class: 'at-meet-head', type: 'button', 'aria-label': 'Open the meet plan' });
    var big = m.days === 0 ? 'Meet day' : m.days + (m.days === 1 ? ' day' : ' days');
    head.innerHTML = '<span class="at-meet-count"><b>' + big + '</b>' + (m.days > 0 ? '<span>' + (m.days >= 14 ? Math.floor(m.days / 7) + ' weeks ' + (m.days % 7 ? m.days % 7 + ' days' : '') : 'to go') + '</span>' : '') + '</span>' +
      '<span class="at-meet-name"><b>' + esc(name) + '</b><span>' + esc(dayLabel(m.date)) + (m.meet && m.meet.federation ? ' · ' + esc(m.meet.federation) : '') + '</span></span>' + IC.chev;
    head.addEventListener('click', go);
    wrap.appendChild(head);
    var rows = el('div', { class: 'at-meet-rows' });
    // Weigh-in: IPF rules, 2 hours before your flight.
    var wi = m.meet && m.meet.weighInAt ? new Date(m.meet.weighInAt) : null;
    var wiTxt = wi && !isNaN(wi) ? wi.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) + ' · 2 h before lifting' : '2 hours before your flight (IPF)';
    rows.appendChild(meetRow('Weigh-in', wiTxt));
    // Bodyweight vs class.
    var bws = bwRows(), last = bws[bws.length - 1];
    var sex = getSexPref();
    var tc = targetClassOf(user.id) || (m.meet && parseFloat(m.meet.weightClass)) || null;
    if (last) {
      var cls = tc ? tc + ' kg' : weightClassFor(last.weight, sex);
      var limit = tc || parseFloat(cls);
      var gap = limit ? Math.round((Number(last.weight) - limit) * 10) / 10 : null;
      var gapTxt = gap == null ? 'class ' + cls : gap > 0 ? disp(gap) + ' over ' + cls : gap === 0 ? 'on ' + cls : disp(-gap) + ' under ' + cls;
      var r2 = meetRow('Bodyweight', disp(last.weight) + ' ' + unitLabel() + ' · ' + gapTxt, spark(bws, limit && getUnit() === 'kg' ? limit : null));
      if (gap != null && gap > 0) r2.classList.add('is-warn');
      rows.appendChild(r2);
    } else rows.appendChild(meetRow('Bodyweight', 'Log a weigh-in to see it against your class'));
    wrap.appendChild(rows);
    // The attempts: the coach's plan when there is one, else the app's from your e1RM (said which).
    var plan = null; try { plan = getMeetPlan(); } catch (e) {}
    var lifts = plan && plan.lifts ? ['squat', 'bench', 'deadlift'].filter(function (l) { return plan.lifts[l] && plan.lifts[l].attempts; }) : [];
    if (lifts.length) {
      var coachPlan = !!(window.MeetDay && MeetDay.lifterPlan && MeetDay.lifterPlan(user.id));
      var t = el('table', { class: 'at-tbl at-att' });
      var h = '<thead><tr><th scope="col">' + (coachPlan ? 'Coach\'s attempts' : 'Attempts from your e1RM') + '</th><th scope="col">1st</th><th scope="col">2nd</th><th scope="col">3rd</th></tr></thead><tbody>';
      var tot = 0, meId = user.id;
      lifts.forEach(function (l) {
        var a = plan.lifts[l].attempts; tot += Number(a[2]) || 0;
        // Each attempt as a % of the working max (app.js workingMax, the coach's number), so a light third shows.
        var wmx = null; try { wmx = typeof workingMax === 'function' ? workingMax(meId, l) : null; } catch (e) {}
        var pc = function (k) { return wmx && wmx.kg > 0 ? '<small>' + Math.round(Number(k) / wmx.kg * 100) + '%</small>' : ''; };
        h += '<tr><th scope="row" class="lift-' + l + '"><span class="at-lift">' + esc(LIFT_LABELS[l]) + '</span>' + (wmx && wmx.kg > 0 ? '<small>max ' + disp(wmx.kg) + ', ' + esc(wmx.short || '') + '</small>' : '') + '</th>' + a.map(function (k, i) { return '<td' + (i === 2 ? ' class="b"' : '') + '>' + disp(k) + pc(k) + '</td>'; }).join('') + '</tr>';
      });
      if (lifts.length === 3) h += '<tr class="at-tot"><th scope="row">Total</th><td></td><td></td><td class="b">' + disp(tot) + '</td></tr>';
      t.innerHTML = h + '</tbody>';
      wrap.appendChild(t);
    }
    // The kit.
    var st = kitState(m.date), items = kitItems(), n = items.filter(function (k) { return st[k[0]]; }).length;
    var kit = el('button', { class: 'at-meet-kit', type: 'button' });
    kit.innerHTML = '<span>Meet kit</span><span class="at-dim">' + n + ' of ' + items.length + ' packed</span>' + IC.chev;
    kit.addEventListener('click', function () { openKit(m.date, function () { api.render(); }); });
    wrap.appendChild(kit);
    return wrap;
  }
  function meetRow(k, v, extra) {
    var r = el('div', { class: 'at-mrow' });
    r.innerHTML = '<span class="at-mk">' + esc(k) + '</span><span class="at-mv">' + esc(v) + '</span>' + (extra || '');
    return r;
  }

  // ---------- readiness: one tap before the first set ----------
  function readyBlock(date, cur) {
    if (date !== todayISO()) return null;
    var started = cur.day.exercises.some(function (e) { return e.sets.some(function (s) { return s.completed; }); });
    var have = getReadiness(date);
    if (started && !have) return null;
    var r = el('div', { class: 'at-ready' });
    r.appendChild(el('span', { class: 'at-ready-k' }, have ? 'Morning' : 'How do you feel?'));
    var seg = el('div', { class: 'at-seg', role: 'group', 'aria-label': 'How do you feel today?' });
    Object.keys(READINESS).forEach(function (k) {
      var b = el('button', { type: 'button', class: k === have ? 'on' : '', 'aria-pressed': k === have ? 'true' : 'false' }, READINESS[k].label);
      b.addEventListener('click', function () {
        setReadiness(date, k);
        try { Object.keys(_readyLoad).forEach(function (x) { delete _readyLoad[x]; }); } catch (e) {}
        try { hapticTick(); } catch (e) {}
        renderToday();
        if (k === 'rough') toastAction('Today starts 5% lighter', 'Something hurt?', function () { openPainSheet({ phase: 'warmup', where: 'Before training' }); });
      });
      seg.appendChild(b);
    });
    r.appendChild(seg);
    return r;
  }

  // ---------- the coach's note ----------
  function coachNote(date) {
    if (!user.coachId) return null;
    var n = (Store.get().sessionNotes || []).find(function (x) { return x.athleteId === user.id && x.date === date && x.coachComment; });
    if (!n && date === todayISO()) { try { n = coachWordSince(Store.get().sessionNotes, (Store.get().workoutLogs || []).filter(function (l) { return l.athleteId === user.id; }), user.id, date); } catch (e) {} }
    if (!n || !n.coachComment) return null;
    var coach = (Store.get().coaches || []).find(function (c) { return c.id === user.coachId; });
    var who = coach ? coach.name : 'Your coach';
    var b = el('div', { class: 'at-note' });
    b.innerHTML = '<span class="at-note-who">' + esc(who) + (n.date !== date ? ' · ' + esc(sessionDayWord(n.date)) : '') + '</span><p>' + esc(n.coachComment) + '</p>';
    return b;
  }

  // ---------- the table ----------
  function sessionTable(cur) {
    var t = el('table', { class: 'at-tbl at-sess' });
    t.innerHTML = '<thead><tr><th scope="col">Exercise</th><th scope="col" class="r">Sets</th><th scope="col" class="r">RPE / %</th><th scope="col" class="r">Load · ' + esc(unitLabel()) + '</th></tr></thead>';
    var tb = el('tbody');
    cur.day.exercises.forEach(function (ex) {
      ensureExerciseShape(ex);
      var gs = groupsOf(ex), ti = isMain(ex) ? topIndex(ex) : -1;
      var doneN = ex.sets.filter(function (s) { return s.completed; }).length, allDone = doneN && ex.sets.every(function (s) { return !setOpen(s); });
      gs.forEach(function (g, gi) {
        var tr = el('tr', { class: (gi === 0 ? 'at-first' : 'at-more') + ' st-' + g.st + (allDone ? ' ex-done' : '') });
        var name = el('th', { scope: 'row', class: 'at-ex' + liftCls(ex) });
        if (gi === 0) {
          var nb = el('button', { type: 'button', class: 'at-exname' }, exTitleOf(ex));
          nb.addEventListener('click', function () { try { openExerciseDetail(ex.id); } catch (e) {} });
          name.appendChild(nb);
          var sf = ''; try { sf = setFieldsShort(ex.sets[0]); if (Array.isArray(sf)) sf = sf.join(' · '); } catch (e) {}
          if (sf) name.appendChild(el('span', { class: 'at-sub at-sf' }, String(sf)));
          var tools = el('span', { class: 'at-tools' });
          var top = ti >= 0 ? loadOf(ex, ti).kg : 0;
          if (isMain(ex) && top > 0 && !allDone) {
            var wu = el('button', { type: 'button', class: 'at-tool' }, 'Warm-ups');
            wu.addEventListener('click', function () { openWarmups(ex, top, ex.sets[ti]); });
            tools.appendChild(wu);
          }
          if (isMain(ex) && user.coachId && ti >= 0) {
            var fl = el('button', { type: 'button', class: 'at-tool', 'aria-label': 'Film the top set for your coach' });
            fl.innerHTML = IC.film + '<span>Film</span>';
            fl.addEventListener('click', function () { filmSet(ex, ti, cur); });
            tools.appendChild(fl);
          }
          if (doneN) tools.appendChild(el('span', { class: 'at-tool-done' }, doneN + '/' + ex.sets.length + ' logged'));
          if (tools.childNodes.length) name.appendChild(tools);
        } else if (g.idx.indexOf(ti) < 0 && isMain(ex)) {
          name.appendChild(el('span', { class: 'at-sub' }, g.set.extra ? 'Extra' : 'Back-off'));
        } else name.appendChild(el('span', { class: 'at-sub' }, ''));
        tr.appendChild(name);
        var setsTd = el('td', { class: 'r at-sets' });
        setsTd.innerHTML = (g.st === 'done' ? '<span class="at-tick">' + IC.tick + '</span>' : '') + '<b>' + g.n + '</b> × ' + esc(g.reps);
        tr.appendChild(setsTd);
        var effTd = el('td', { class: 'r at-eff' });
        effTd.innerHTML = g.st === 'done' && g.felt ? '<b>' + esc(g.felt) + '</b>' + (g.eff && g.eff !== g.felt ? '<small>' + effHtml(g.eff) + ' written</small>' : '') : g.st === 'skip' ? '<span class="at-dim">skipped</span>' : '<span class="at-effv">' + effHtml(g.eff || '–') + '</span>';
        tr.appendChild(effTd);
        var ld = el('td', { class: 'r at-load' });
        if (g.kg > 0) {
          var b = el('button', { type: 'button', class: 'at-kg', 'aria-label': disp(g.kg) + ' ' + unitLabel() + ', plates per side ' + platesText(g.kg) });
          b.innerHTML = '<b>' + disp(g.kg) + '</b>' + (ex.lift !== 'cardio' && g.kg >= 20 ? '<small>' + esc(platesText(g.kg)) + '</small>' : '');
          b.addEventListener('click', function () { try { openPlateSheet(g.kg); } catch (e) {} });
          ld.appendChild(b);
          if (g.moved && g.st === 'open') ld.appendChild(el('small', { class: 'at-moved' }, getReadiness(getSessionDate()) === 'rough' ? '−5% today' : 'moved'));
          else if (g.carry && g.st === 'open') ld.appendChild(el('small', { class: 'at-moved' }, g.carry === 'last' ? 'last time' : g.carry === 'set' ? 'as set 1' : 'suggested'));
        } else ld.innerHTML = '<span class="at-dim">' + (isMain(ex) ? 'you pick' : 'BW') + '</span>';
        tr.appendChild(ld);
        tb.appendChild(tr);
      });
    });
    t.appendChild(tb);
    return t;
  }

  function openWarmups(ex, kg, set) {
    uiSheet('Warm-ups · ' + exTitleOf(ex), function (sheet, close) {
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'To your top set, ' + disp(kg) + ' ' + unitLabel() + ' × ' + num(set && set.reps) + '. Plates per side on every row.'));
      var box = el('div', { class: 'at-warm' });
      box.innerHTML = buildWarmupHtml(kg, set ? '× ' + num(set.reps) + (effortOf(set) ? ' ' + effortOf(set) : '') : '', { lift: ex.lift, reps: set ? set.reps : null, rpe: set ? set.rpe : null });
      sheet.appendChild(box);
      var done = el('button', { class: 'btn btn-lg btn-block', type: 'button' }, 'Close');
      done.addEventListener('click', close);
      sheet.appendChild(done);
    }, { cls: 'at-sheet' });
  }

  // Film this set: a form check with the set it belongs to written in, sent from the Coach tab's Form checks.
  function filmSet(ex, si, cur) {
    var s = ex.sets[si], kg = loadOf(ex, si).kg;
    var note = exTitleOf(ex) + ' top set ' + (kg > 0 ? disp(kg) + ' ' + unitLabel() + ' × ' : '× ') + num(s.reps) + (effortOf(s) ? ' ' + effortOf(s) : '') +
      ' · Week ' + cur.week.number + ' ' + (cur.day.name || '') + ' · ' + dayLabel(getSessionDate());
    try { sessionStorage.setItem('powa-coach-view', 'forms'); } catch (e) {}
    var t = document.getElementById('tab-coach'); if (t) t.click();
    var tries = 0;
    (function fill() {
      var lift = document.querySelector('#coachArea .fc-lift'), box = document.querySelector('#coachArea .fc-note');
      if (lift && box) {
        lift.value = ex.lift; box.value = note;
        var f = document.querySelector('#coachArea .fc-form'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'center' });
        toast('Pick the clip. The set is written in for your coach');
        return;
      }
      if (++tries < 20) setTimeout(fill, 100);
    })();
  }

  // ---------- the rack card: the next lifts, big, for a glance between sets ----------
  function openRack(cur) {
    var nexts = cur.day.exercises.filter(function (ex) { return ex.sets.some(setOpen); }).slice(0, 3);
    if (!nexts.length) nexts = cur.day.exercises.slice(0, 3);
    var root = el('div', { class: 'at-rack', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Rack card' });
    var close = function () { document.removeEventListener('keydown', onKey); root.remove(); document.documentElement.classList.remove('at-rack-open'); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    var x = el('button', { class: 'at-rack-x', type: 'button', 'aria-label': 'Close' }); x.innerHTML = IC.x; x.addEventListener('click', close);
    root.appendChild(x);
    root.appendChild(el('div', { class: 'at-rack-day' }, (cur.day.name || 'Today') + ' · Week ' + cur.week.number));
    nexts.forEach(function (ex) {
      var card = el('div', { class: 'at-rack-ex' + liftCls(ex) });
      card.appendChild(el('div', { class: 'at-rack-name' }, exTitleOf(ex)));
      groupsOf(ex).filter(function (g) { return g.st === 'open'; }).slice(0, 3).forEach(function (g) {
        var row = el('div', { class: 'at-rack-row' });
        row.innerHTML = '<span class="at-rack-sr">' + g.n + ' × ' + esc(g.reps) + (g.eff ? ' <i>' + esc(g.eff) + '</i>' : '') + '</span>' +
          '<span class="at-rack-kg">' + (g.kg > 0 ? '<b>' + disp(g.kg) + '</b>' + (g.kg >= 20 && ex.lift !== 'cardio' ? '<small>' + esc(platesText(g.kg)) + ' a side</small>' : '') : '') + '</span>';
        card.appendChild(row);
      });
      root.appendChild(card);
    });
    root.appendChild(el('p', { class: 'at-rack-foot' }, 'Screenshot it for the lock screen. Tap × when you’re done.'));
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('at-rack-open');
    document.body.appendChild(root);
  }

  // ---------- LOG THE SESSION: after training, everything as written, change only what differed ----------
  function openLogAfter(cur) {
    var chips = [7, 7.5, 8, 8.5, 9, 9.5, 10];
    // state per set: { on, reps, kg, rpe }
    var st = {};
    cur.day.exercises.forEach(function (ex) {
      ex.sets.forEach(function (s, i) {
        if (!setOpen(s)) return;
        st[ex.id + '_' + i] = { ex: ex, si: i, on: true, reps: Number(s.reps) || 0, kg: loadOf(ex, i).kg, rpe: null, target: Number(s.rpe) || null };
      });
    });
    var keys = Object.keys(st);
    if (!keys.length) return;
    var noteText = '';
    var sendToCoach = !!user.coachId;
    uiSheet('Log the session', function (sheet, close) {
      // A main lift with no load written (a block in RPE or %, a lifter with no maxes yet) cannot be saved as written:
      // there is no weight to save. Those sets open with an empty weight box and Save waits for them (23 Dec: the
      // sheet said "saved 12 sets" and the six squat sets were never logged).
      var needKg = function (x) { return x.on && isMain(x.ex) && !(x.kg > 0); };
      var readKg = function (x) { if (!x.w) return; var p = parseLoadInput(String(x.w.value || '')); x.kg = p && p.lo > 0 ? displayToKg(p.lo) : 0; };
      var anyNeed = keys.some(function (k) { return needKg(st[k]); });
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, anyNeed
        ? 'Type the weight you used where none is written. The rest is filled in as written: rate the top sets, then change only what was different.'
        : 'Everything is filled in as written. Rate the top sets, then change only what was different.'));
      var body = el('div', { class: 'at-log' });
      sheet.appendChild(body);
      cur.day.exercises.forEach(function (ex) {
        var mine = ex.sets.map(function (s, i) { return st[ex.id + '_' + i]; }).filter(Boolean);
        if (!mine.length) return;
        var blk = el('div', { class: 'at-log-ex' + liftCls(ex) });
        blk.appendChild(el('div', { class: 'at-log-name' }, exTitleOf(ex)));
        var ti = topIndex(ex);
        // A top set is asked first only when there is one: a main lift whose heaviest set stands apart (a top single
        // or triple, then back-offs). Straight sets and accessories are one question.
        var distinct = isMain(ex) && ti >= 0 && ex.sets.some(function (s2, j) { return j !== ti && !s2.skipped && Math.abs(loadOf(ex, j).kg - loadOf(ex, ti).kg) > 0.01; });
        var top = distinct ? st[ex.id + '_' + ti] : null;
        var rest = mine.filter(function (x) { return x !== top; });
        var rpeRow = function (label, sub, targets, onPick, current) {
          var r = el('div', { class: 'at-log-q' });
          r.innerHTML = '<div class="at-log-ql"><b>' + esc(label) + '</b><span>' + esc(sub) + '</span></div>';
          var seg = el('div', { class: 'at-chips', role: 'group', 'aria-label': label + ' RPE' });
          targets.forEach(function (v) {
            var b = el('button', { type: 'button', class: v.val === current() ? 'on' : '' }, v.label);
            b.addEventListener('click', function () { onPick(v.val === current() ? null : v.val); seg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b && current() != null); }); try { hapticTick(); } catch (e) {} });
            seg.appendChild(b);
          });
          r.appendChild(seg);
          return r;
        };
        if (top && ex.lift !== 'cardio') {
          blk.appendChild(rpeRow('Top set', (top.kg > 0 ? disp(top.kg) + ' ' + unitLabel() + ' × ' : '× ') + top.reps + (top.target ? ' · written @' + num(top.target) : '') + ' · how hard?',
            chips.map(function (v) { return { val: v, label: num(v) }; }), function (v) { top.rpe = v; }, function () { return top.rpe; }));
        }
        if (rest.length && ex.lift !== 'cardio') {
          var tgt = rest[0].target;
          var opts = tgt ? [{ val: tgt - 1, label: 'Easier' }, { val: tgt, label: 'As written @' + num(tgt) }, { val: Math.min(10, tgt + 1), label: 'Harder' }]
            : [7, 8, 9, 10].map(function (v) { return { val: v, label: '@' + v }; });
          var restLbl = top ? 'Back-offs' : 'Sets';
          var g = rest.length + ' × ' + rest[0].reps + (rest[0].kg > 0 ? ' · ' + disp(rest[0].kg) + ' ' + unitLabel() : '');
          var cur0 = function () { return rest[0].rpe; };
          blk.appendChild(rpeRow(restLbl, g, opts, function (v) { rest.forEach(function (x) { x.rpe = v; }); }, cur0));
        }
        // Change a set: reps, load, or not done.
        var more = el('button', { type: 'button', class: 'at-log-more', 'aria-expanded': 'false' }, 'Something different? Change a set');
        var sets = el('div', { class: 'at-log-sets', hidden: '' });
        mine.forEach(function (x) {
          var row = el('div', { class: 'at-log-set' });
          row.appendChild(el('span', { class: 'at-log-sn' }, 'Set ' + (x.si + 1)));
          var w = el('input', { type: 'text', inputmode: 'decimal', 'data-dec': '1', autocomplete: 'off', class: 'at-in', value: x.kg > 0 ? disp(x.kg) : '', 'aria-label': 'Set ' + (x.si + 1) + ' weight' });
          x.w = w;
          if (needKg(x)) { w.classList.add('is-need'); w.setAttribute('placeholder', unitLabel()); }
          w.addEventListener('change', function () {
            readKg(x);
            w.classList.toggle('is-need', needKg(x));
            // One weight typed fills the later sets of the lift that still have none.
            if (x.kg > 0) mine.forEach(function (y) { if (y.si > x.si && y.w && !(y.kg > 0) && !String(y.w.value || '').trim()) { y.kg = x.kg; y.w.value = String(disp(x.kg)); y.w.classList.remove('is-need'); } });
          });
          row.appendChild(w);
          row.appendChild(el('span', { class: 'at-dim' }, '×'));
          var minus = el('button', { type: 'button', class: 'at-step', 'aria-label': 'One rep fewer' }, '−');
          var rv = el('b', { class: 'at-reps' }, String(x.reps));
          var plus = el('button', { type: 'button', class: 'at-step', 'aria-label': 'One rep more' }, '+');
          minus.addEventListener('click', function () { if (x.reps > 0) x.reps--; rv.textContent = String(x.reps); row.classList.toggle('is-changed', x.reps !== (Number(x.ex.sets[x.si].reps) || 0)); });
          plus.addEventListener('click', function () { x.reps++; rv.textContent = String(x.reps); row.classList.toggle('is-changed', x.reps !== (Number(x.ex.sets[x.si].reps) || 0)); });
          row.appendChild(minus); row.appendChild(rv); row.appendChild(plus);
          var sk = el('button', { type: 'button', class: 'at-skip', 'aria-pressed': 'false' }, 'Not done');
          sk.addEventListener('click', function () { x.on = !x.on; sk.setAttribute('aria-pressed', x.on ? 'false' : 'true'); row.classList.toggle('is-off', !x.on); w.classList.toggle('is-need', needKg(x)); });
          row.appendChild(sk);
          sets.appendChild(row);
        });
        more.addEventListener('click', function () { var open = sets.hasAttribute('hidden'); if (open) sets.removeAttribute('hidden'); else sets.setAttribute('hidden', ''); more.setAttribute('aria-expanded', open ? 'true' : 'false'); });
        if (mine.some(needKg)) {
          sets.removeAttribute('hidden'); more.setAttribute('aria-expanded', 'true');
          blk.appendChild(el('p', { class: 'at-log-need' }, 'No weight is written for this lift. Type what you used.'));
        }
        blk.appendChild(more);
        blk.appendChild(sets);
        body.appendChild(blk);
      });
      // Pain: the body map, sent with the log (the existing sheet: tap where, how bad).
      var pain = el('button', { type: 'button', class: 'at-log-pain' });
      pain.innerHTML = '<span class="at-log-pain-ic">' + IC.pain + '</span><span><b>Something hurt?</b><span>' + (user.coachId ? 'Tap where. Your coach gets it with this log' : 'Tap where. It comes up next session') + '</span></span>' + IC.chev;
      pain.addEventListener('click', function () { openPainSheet({ phase: 'after', where: cur.day.name || 'Session' }); });
      sheet.appendChild(pain);
      var ta = el('textarea', { class: 'at-log-note', rows: '2', maxlength: '600', placeholder: user.coachId ? 'A note for your coach (optional)' : 'A note for yourself (optional)' });
      ta.addEventListener('input', function () { noteText = ta.value; });
      sheet.appendChild(ta);
      if (user.coachId) {
        var sw = el('div', { class: 'ui-row at-log-send' });
        var m = el('span', { class: 'ui-row-main' }); m.appendChild(el('span', { class: 'ui-row-title' }, 'Send the summary to your coach'));
        sw.appendChild(m);
        sw.appendChild(uiSwitch(true, function (on) { sendToCoach = on; }, 'Send the summary to your coach'));
        sheet.appendChild(sw);
      }
      var save = el('button', { class: 'btn btn-primary btn-lg btn-block at-log-save', type: 'button' }, 'Save the session');
      save.addEventListener('click', function () {
        keys.forEach(function (k) { readKg(st[k]); });
        var miss = keys.map(function (k) { return st[k]; }).filter(needKg)[0];
        if (miss) {
          keys.forEach(function (k) { var y = st[k]; if (y.w) y.w.classList.toggle('is-need', needKg(y)); });
          var box = miss.w && miss.w.closest('.at-log-sets'); if (box) box.removeAttribute('hidden');
          try { miss.w.scrollIntoView({ block: 'center' }); miss.w.focus(); } catch (e) {}
          // Said in the sheet: a toast is hidden while a sheet is open.
          var why = sheet.querySelector('.at-log-why');
          if (!why) { why = el('p', { class: 'at-log-need at-log-why', role: 'alert' }); save.parentNode.insertBefore(why, save); }
          why.textContent = 'Type the weight for ' + exTitleOf(miss.ex) + ', or mark the set Not done.';
          return;
        }
        save.disabled = true; save.textContent = 'Saving…';
        commit(cur, st, noteText, sendToCoach).then(function () { close(); }, function () { close(); });
      });
      sheet.appendChild(save);
    }, { cls: 'at-sheet at-log-sheet' });
  }

  // Log every set through toggleSet (the one way a set gets logged), quietly: no rest timer, no full-screen moment per
  // set; one line at the end says what the session did (a new estimated max included).
  async function commit(cur, st, noteText, sendToCoach) {
    var held = {}, prs = [];
    var quiet = ['showPRToast', 'showPlateMoment', 'showBwMoment', 'toast', 'toastAction', 'startRestTimer', 'getSmartLoadOn'];
    quiet.forEach(function (k) { held[k] = window[k]; });
    window.showPRToast = function (lift, v, log) { prs.push({ lift: lift, kg: log && log.e1rmComp ? log.e1rmComp : v }); };
    window.showPlateMoment = function (lift, p, log, isPR) { if (isPR && log) prs.push({ lift: lift, kg: log.e1rmComp }); };
    window.showBwMoment = function (m, log, isPR) { if (isPR && log) prs.push({ lift: log.lift, kg: log.e1rmComp }); };
    window.toast = function () {}; window.toastAction = function () {}; window.startRestTimer = function () {};
    window.getSmartLoadOn = function () { return false; };
    var n = 0, skipped = 0, refused = 0;
    var m0 = 0; try { m0 = _sessMoments.length; } catch (e) {}   // the session's new bests (P3-01) land here, celebrated on Session done
    try {
      var list = Object.keys(st).map(function (k) { return st[k]; });
      for (var i = 0; i < list.length; i++) {
        var x = list[i];
        if (!x.on) {
          try { _mutDayEx(x.ex.id, function (e) { var s = e.sets[x.si]; if (s && !s.completed) s.skipped = true; }); } catch (e) {}
          skipped++; continue;
        }
        var w = document.getElementById('wt_' + x.ex.id + '_' + x.si); if (w && x.kg > 0) w.value = String(disp(x.kg));
        var r = document.getElementById('rp_' + x.ex.id + '_' + x.si); if (r && x.reps > 0) r.value = String(x.reps);
        var o = { noRest: true, repsOk: true };
        if (x.rpe != null) o.rpe = x.rpe;
        if (x.reps > 0) o.reps = x.reps;
        if (x.kg > 0) o.weightKg = x.kg;
        await toggleSet(x.ex.id, x.si, true, o);
        // Count what was really logged: toggleSet can refuse a set (no weight, a weight to check first).
        var now = null;
        try { var cd = getCurrentDay(); var e2 = cd && cd.day.exercises.filter(function (e) { return e.id === x.ex.id; })[0]; now = e2 && e2.sets[x.si]; } catch (e) {}
        if (now && now.completed) n++; else refused++;
      }
    } finally {
      quiet.forEach(function (k) { window[k] = held[k]; });
    }
    try { stopRestTimer(); } catch (e) {}
    if (skipped) { try { persistProgram(getProgram().id); } catch (e) {} }
    // The note: the lifter's words, with how they felt this morning, for the coach (session_notes).
    var ready = getReadiness(getSessionDate());
    var txt = String(noteText || '').trim();
    if (txt || (ready && user.coachId)) {
      var nt = (ready ? 'Felt ' + READINESS[ready].label.toLowerCase() + ' this morning. ' : '') + txt;
      var note = { id: uid('note'), athleteId: user.id, weekId: cur.week.id, dayId: cur.day.id, note: nt.trim(), date: getSessionDate() };
      Store.update(function (s) { s.sessionNotes.push(note); });
      try { persistAddNote(note); } catch (e) {}
    }
    var fresh = getCurrentDay();
    if (sendToCoach && fresh) { try { await sendSessionToCoach(fresh); } catch (e) {} }
    var best = {};
    try { _sessMoments.slice(m0).forEach(function (mo) { if (mo && mo.log && mo.lift && (mo.kind === 'pr' || mo.kind === 'single')) prs.push({ lift: mo.lift, kg: mo.kind === 'single' ? mo.log.weight : mo.log.e1rmComp }); }); } catch (e) {}
    prs.forEach(function (p) { if (p.kg > 0 && (!best[p.lift] || p.kg > best[p.lift])) best[p.lift] = p.kg; });
    var prTxt = Object.keys(best).map(function (l) { return (LIFT_LABELS[l] || l) + ' ' + Math.round(kgToDisplay(best[l])); }).join(', ');
    renderToday();
    toast('Session saved · ' + n + (n === 1 ? ' set' : ' sets') + (skipped ? ', ' + skipped + ' not done' : '') + (refused ? ', ' + refused + ' still to log' : '') + (prTxt ? ' · new estimated max: ' + prTxt + ' ' + unitLabel() : '') + (sendToCoach ? ' · sent to your coach' : ''), 4200);
  }

  // ---------- render ----------
  function render() {
    var pane = document.getElementById('pane-today');
    var area = document.getElementById('todayArea');
    if (!pane || !area) return;
    var host = document.getElementById('atToday');
    if (!host) { host = el('div', { id: 'atToday', class: 'at-today' }); area.parentNode.insertBefore(host, area); }
    var back = area.querySelector('.at-back'); if (back) back.remove();
    var now = sessionNow();
    // The meet strip in the old screen is replaced by ours (above the table, or the live screen's own).
    if (!now) { pane.classList.remove('at-table'); host.innerHTML = ''; host.hidden = true; return; }
    var cur = now.cur, date = now.date;
    if (liveOn(cur, date)) {
      pane.classList.remove('at-table'); host.innerHTML = ''; host.hidden = true;
      var b = el('button', { type: 'button', class: 'at-back' });
      b.innerHTML = IC.back + '<span>Session table</span>';
      b.addEventListener('click', function () { setLive(cur, date, false); renderToday(); window.scrollTo(0, 0); });
      area.insertBefore(b, area.firstChild);
      return;
    }
    pane.classList.add('at-table');
    host.hidden = false;
    host.innerHTML = '';
    var m = nextMeet();
    if (m) host.appendChild(meetBlock(m));
    var note = coachNote(date); if (note) host.appendChild(note);
    var rd = readyBlock(date, cur); if (rd) host.appendChild(rd);
    var all = cur.day.exercises.reduce(function (a, e) { return a.concat(e.sets); }, []);
    var done = all.filter(function (s) { return s.completed; }).length, open = all.filter(setOpen).length;
    var head = el('div', { class: 'at-head' });
    head.appendChild(el('div', { class: 'at-head-t' }, el('b', {}, 'Week ' + cur.week.number), el('span', {}, ' · ' + cur.day.exercises.length + (cur.day.exercises.length === 1 ? ' lift · ' : ' lifts · ') + (done ? done + ' of ' + all.length + ' sets logged' : all.length + ' sets'))));
    if (open) {
      var rk = el('button', { type: 'button', class: 'at-icbtn', 'aria-label': 'Rack card: the next lifts, big' });
      rk.innerHTML = IC.rack + '<span>Rack card</span>';
      rk.addEventListener('click', function () { openRack(cur); });
      head.appendChild(rk);
    }
    host.appendChild(head);
    host.appendChild(sessionTable(cur));
    var acts = el('div', { class: 'at-acts' });
    if (open) {
      var go = el('button', { type: 'button', class: 'btn btn-primary btn-lg at-go' }, done ? 'Log the rest' : 'Log the session');
      go.addEventListener('click', function () { openLogAfter(cur); });
      // Its own block straight in the column, so on a phone it can sit just above the tab bar while the table scrolls.
      host.appendChild(el('div', { class: 'at-gowrap' }, go));
      var live = el('button', { type: 'button', class: 'at-live' }, 'Log live, set by set');
      live.addEventListener('click', function () { setLive(cur, date, true); renderToday(); window.scrollTo(0, 0); });
      acts.appendChild(live);
      acts.appendChild(el('p', { class: 'at-hint' }, 'Train first, log after: it takes about 20 seconds.'));
    } else {
      var sum = el('div', { class: 'at-done' });
      sum.innerHTML = '<span class="at-tick">' + IC.tick + '</span><span><b>Session logged</b><span>' + done + ' of ' + all.length + ' sets' + (all.length - done ? ', ' + (all.length - done) + ' not done' : '') + '</span></span>';
      acts.appendChild(sum);
      var see = el('button', { type: 'button', class: 'at-live' }, 'See the summary');
      see.addEventListener('click', function () { setLive(cur, date, true); renderToday(); window.scrollTo(0, 0); });
      acts.appendChild(see);
    }
    host.appendChild(acts);
  }

  // ---------- the five places: Today · Program · Progress · Coach · You ----------
  function shape() {
    var solo = !user.coachId;
    try { BTAB_SHORT.today = 'Today'; BTAB_SHORT.coach = solo ? 'Guide' : 'Coach'; } catch (e) {}
    _setTabLabel('tab-today', ICONS.today, 'Today');
    _setTabLabel('tab-program', ICONS.program, 'Program');
    _setTabLabel('tab-coach', ICONS.chat, solo ? 'Guide' : 'Coach');
    var tp = document.getElementById('tab-program'), tc = document.getElementById('tab-coach'), tcl = document.getElementById('tab-club');
    if (tp) delete tp.dataset.parent;
    if (tc) delete tc.dataset.parent;
    if (tcl) tcl.dataset.parent = 'you';
    var pt = document.getElementById('programTitle'); if (pt) pt.textContent = 'Program';
    ['bottomTabs', 'btabSheet'].forEach(function (id) { var n = document.getElementById(id); if (n) n.remove(); });
    try { buildBottomTabs(['today', 'program', 'progress', 'coach', 'you']); } catch (e) {}
    try { syncPaneBack(); } catch (e) {}
    // The bottom bar marks the tab on show: after a rebuild, light the one that's open.
    try { var act = document.querySelector('.sidebar-tab.active'); var bt = act && document.querySelector('#bottomTabs [data-tab="' + (act.dataset.parent || act.dataset.tab) + '"]'); if (bt) bt.classList.add('active'); } catch (e) {}
  }

  var api = window.AthleteToday = {
    render: render, openLogAfter: function () { var n = sessionNow(); if (n) openLogAfter(n.cur); }, openRack: function () { var n = sessionNow(); if (n) openRack(n.cur); },
    nextMeet: nextMeet, platesText: platesText, groupsOf: groupsOf, effortOf: effortOf, loadOf: loadOf, kitItems: kitItems, openKit: openKit, shape: shape
  };

  function boot() {
    if (typeof renderToday !== 'function' || typeof user === 'undefined' || !user) return false;
    document.body.classList.add('at-v2');
    var orig = renderToday;
    window.renderToday = function () { var r = orig.apply(this, arguments); try { render(); } catch (e) { console.error('athlete-today', e); } return r; };
    if (typeof _applyCoachShape === 'function') {
      var oShape = _applyCoachShape;
      window._applyCoachShape = function () { var r = oShape.apply(this, arguments); try { shape(); } catch (e) {} return r; };
    }
    shape();
    try { render(); } catch (e) { console.error('athlete-today', e); }
    return true;
  }
  if (!boot()) {
    var tries = 0;
    var t = setInterval(function () { if (boot() || ++tries > 50) clearInterval(t); }, 100);
  }
})();
