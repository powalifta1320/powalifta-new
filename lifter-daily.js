// LIFTER DAILY (9 Dec 2026, audit WIDE-L01, L02, L10 and "next week follows what was logged"): the pure rules
// behind the lifter's day on Train. No DOM, no Store: athlete.html passes the facts in, tests.html checks the
// answers ("lifter daily (lifter-daily.js)"). window.LifterDaily.
(function (root) {
  'use strict';

  var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
  var rated = function (s) { var r = num(s && s.actualRpe); return r >= 1 && r <= 10 ? r : null; };

  // CARRY FORWARD (WIDE-L01, Tesler). The load a set the lifter writes starts from, when its own box is empty:
  // the nearest set of this exercise already logged today, else the same set last time (or last time's last
  // set), else a suggestion (kg, 0 = none). { kg, reps, from: 'set' | 'last' | 'suggest' } or null.
  // reps comes along only when opts.reps (a training log: a free session has no written reps to keep).
  function carry(sets, si, last, suggestKg, opts) {
    opts = opts || {};
    var list = sets || [];
    for (var i = Math.min(si, list.length) - 1; i >= 0; i--) {
      var p = list[i];
      if (p && p.completed && num(p.weight) > 0) return { kg: num(p.weight), reps: opts.reps ? num(p.reps) || null : null, from: 'set' };
    }
    var l = (last || []).filter(function (x) { return x && num(x.weight) > 0; });
    if (l.length) {
      var hit = l[Math.min(si, l.length - 1)];
      return { kg: num(hit.weight), reps: opts.reps ? num(hit.reps) || null : null, from: 'last' };
    }
    if (num(suggestKg) > 0) return { kg: num(suggestKg), reps: null, from: 'suggest' };
    return null;
  }

  // Last time's sets of one exercise: the latest date before `beforeIso` that has any, in the order logged.
  // logs: that exercise's log rows ({ weight, reps, rpe, date }).
  function lastSession(logs, beforeIso) {
    var best = '';
    (logs || []).forEach(function (l) { var d = String(l.date || '').slice(0, 10); if (d && d < beforeIso && d > best) best = d; });
    if (!best) return null;
    return { date: best, sets: (logs || []).filter(function (l) { return String(l.date || '').slice(0, 10) === best; }) };
  }

  // GOAL-GRADIENT. "Week 3 of 8" for a written program (the weeks the lifter can see), null for a training log.
  function weekOf(weeks, weekId) {
    var ws = weeks || [];
    if (!ws.length || ws.every(function (w) { return (w.days || []).every(function (d) { return d && d.log; }); })) return null;
    var at = -1;
    ws.forEach(function (w, i) { if (at < 0 && String(w.id) === String(weekId)) at = i; });
    return at < 0 ? null : { n: at + 1, of: ws.length };
  }
  var hasWork = function (d) { return d && !/\b(rest|off|recovery)\b/i.test(d.name || '') && (d.exercises || []).some(function (e) { return (e.sets || []).length; }); };
  var dayDone = function (d) {
    var all = []; (d.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { all.push(s); }); });
    return all.length > 0 && all.some(function (s) { return s.completed; }) && all.every(function (s) { return s.completed || s.skipped; });
  };
  // "Session 2 of 4 this week": the sessions of this week done (this one included once it is), of its training days.
  function sessionOf(week) {
    var days = ((week && week.days) || []).filter(hasWork);
    if (!days.length) return null;
    return { n: days.filter(dayDone).length, of: days.length, last: days.every(dayDone) };
  }
  // P3-05: "this week" meant two weeks (Progress counted Mon–Sun, Train and Busy week the program's week). One meaning
  // now: the PROGRAM's week, always labelled with its number ("Week 3 · 1 of 3 sessions"). A calendar count is only
  // ever said as "since Monday". -> { n: sessions done, of: training days, left: untouched ones, sets, kg } or null.
  function weekCount(week) {
    var days = ((week && week.days) || []).filter(hasWork);
    if (!days.length) return null;
    var sets = 0, kg = 0, left = 0;
    days.forEach(function (d) {
      var all = []; (d.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { all.push({ s: s, cardio: e.lift === 'cardio' }); }); });
      // Untouched, as Busy week counts it (busy-week.js sessionsLeft): nothing logged and something still to do.
      if (!all.some(function (x) { return x.s && x.s.completed; }) && all.some(function (x) { return x.s && !x.s.completed && !x.s.skipped; })) left++;
      all.forEach(function (x) { if (x.s && x.s.completed) { sets++; if (!x.cardio) kg += num(x.s.weight) * num(x.s.reps); } });
    });
    return { n: days.filter(dayDone).length, of: days.length, left: left, sets: sets, kg: Math.round(kg * 10) / 10 };
  }
  // Sets of a session: logged (or skipped) of all.
  function setsDone(exercises) {
    var n = 0, of = 0;
    (exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { of++; if (s.completed) n++; }); });
    return { n: n, of: of };
  }

  // THE SESSION'S ENDING (WIDE-L02, Peak-end). Per main lift: today's best set and estimate against last time
  // and against the best before today. todayLogs / beforeLogs: log rows ({ lift, variant, weight, reps, rpe,
  // e1rmComp, date }). An unrated set (rpe 0) has no estimate (the honest RPE rule).
  function sessionBests(todayLogs, beforeLogs, lifts) {
    var out = [];
    (lifts || ['squat', 'bench', 'deadlift']).forEach(function (lift) {
      var t = (todayLogs || []).filter(function (l) { return l.lift === lift && num(l.weight) > 0; });
      if (!t.length) return;
      var top = t.reduce(function (a, l) { return num(l.weight) > num(a.weight) || (num(l.weight) === num(a.weight) && num(l.reps) > num(a.reps)) ? l : a; });
      var e1 = t.reduce(function (m, l) { return num(l.rpe) >= 1 ? Math.max(m, num(l.e1rmComp)) : m; }, 0);
      var before = (beforeLogs || []).filter(function (l) { return l.lift === lift; });
      var bestBefore = before.reduce(function (m, l) { return num(l.rpe) >= 1 ? Math.max(m, num(l.e1rmComp)) : m; }, 0);
      var last = lastSession(before, '9999-12-31');
      var lastE1 = last ? last.sets.reduce(function (m, l) { return num(l.rpe) >= 1 ? Math.max(m, num(l.e1rmComp)) : m; }, 0) : 0;
      out.push({ lift: lift, top: { weight: num(top.weight), reps: num(top.reps) }, e1: e1,
        pr: e1 > 0 && bestBefore > 0 && e1 > bestBefore + 0.05, first: e1 > 0 && !(bestBefore > 0),
        vsLast: e1 > 0 && lastE1 > 0 ? Math.round((e1 - lastE1) * 10) / 10 : null });
    });
    return out;
  }
  // Logged sets with no RPE in a session (cardio has none to give).
  function unratedSets(exercises) {
    var out = [];
    (exercises || []).forEach(function (e) {
      if (e.lift === 'cardio') return;
      (e.sets || []).forEach(function (s, si) { if (s.completed && rated(s) == null) out.push({ exId: e.id, si: si }); });
    });
    return out;
  }

  // NEXT WEEK FOLLOWS WHAT WAS LOGGED (solo, Tesler). One call per main lift (by lift and variant) once a week of a
  // program with loads is done:
  //   every set logged, every prescribed rep hit, every set rated at or under its target RPE -> one load step up;
  //   a set over its target (by more than a quarter point) or reps missed or a set skipped -> hold;
  //   the same two weeks running -> one step down;
  //   sets left unrated -> hold (an unrated set is not an easy one);
  //   never into a lighter week (next week's top load under 95% of this one's, or a deload/light/taper week).
  // o: { week, prevWeek, nextWeek, stepKg }. -> [{ key, lift, variant, dir: 'up'|'hold'|'down', fromKg, toKg, reason }]
  var MAIN = ['squat', 'bench', 'deadlift'];
  var exKey = function (e) { return e.lift + '|' + (e.variant || 'Competition'); };
  var planOf = function (s) { return s && s.plannedWeight != null ? num(s.plannedWeight) : num(s && s.weight); };
  var targetOf = function (s) { var hi = num(s.rpeHi), lo = num(s.rpe); return hi >= 1 ? hi : lo >= 1 ? lo : null; };
  function weekVerdict(week, key) {
    var sets = [];
    ((week && week.days) || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { if (exKey(e) === key) (e.sets || []).forEach(function (s) { if (!s.extra && !s.attempt) sets.push(s); }); }); });
    if (!sets.length) return null;
    var reps = 0, over = null, short = null, skipped = 0, unrated = 0, target = null, rLo = null, rHi = null, tLo = null, tHi = null;
    sets.forEach(function (s, i) {
      if (!s.completed) { skipped++; return; }
      reps += num(s.reps);
      var want = s.plannedReps != null ? num(s.plannedReps) : num(s.reps);
      if (s.missed || num(s.reps) < want) short = short || { set: i + 1, by: Math.max(1, want - num(s.reps)) };
      var r = rated(s), t = targetOf(s);
      if (t != null) target = target == null ? t : Math.min(target, t);
      if (r == null) { unrated++; return; }
      if (t != null && r > t + 0.25 && !over) over = { set: i + 1, rpe: r, target: t };
      // WALK2-F5: what was rated and what was written, each as the range it spans (the reason says both).
      if (t != null) { rLo = rLo == null ? r : Math.min(rLo, r); rHi = rHi == null ? r : Math.max(rHi, r); tLo = tLo == null ? t : Math.min(tLo, t); tHi = tHi == null ? t : Math.max(tHi, t); }
    });
    var top = sets.reduce(function (m, s) { return Math.max(m, planOf(s)); }, 0);
    if (skipped) return { kind: 'hold', why: skipped === 1 ? 'A set was skipped' : skipped + ' sets were skipped', top: top };
    if (short) return { kind: 'hold', why: (short.by === 1 ? 'A rep' : short.by + ' reps') + ' short on set ' + short.set, top: top };
    if (over) return { kind: 'hold', why: 'Set ' + over.set + ' felt RPE ' + over.rpe + ', planned ' + over.target, top: top, over: true };
    if (unrated) return { kind: 'unrated', why: unrated === 1 ? 'A set has no RPE' : unrated + ' sets have no RPE', top: top };
    if (target == null) return { kind: 'unrated', why: 'No target RPE written', top: top };
    // WALK2-F5: the true comparison. It said "at or under RPE 6" (the lowest target of the week) when sets were rated
    // 6.5 and 7 against targets of 7: each set is held to its own written RPE, and the reason says so.
    var span = function (lo, hi) { return lo === hi ? String(lo) : lo + ' to ' + hi; };
    return { kind: 'up', why: 'All ' + reps + ' reps hit, rated RPE ' + span(rLo, rHi) + (tLo === tHi && rHi <= tHi
      ? ', at or under the ' + tHi + ' written' : ' against ' + span(tLo, tHi) + ' written, each set at or under its own'), top: top };
  }
  // REV-L03: a week the program marks lighter, deload, taper, test or meet. The flags the shelf (program-shelf.js
  // weeksOf: kind, deload, test) and the app's generators (deload, meet) write, then older programs by their words:
  // the week's label or a day's name ("· lighter week", "· deload", "openers", "Meet or test day").
  function isLighterWeek(w) {
    if (!w) return false;
    if (w.deload || w.taper || w.test || w.meet) return true;
    if (/^(lighter|light|deload|taper|test|meet|recovery)$/i.test(String(w.kind || '').trim())) return true;
    return /\b(deload|light(er)?|taper|recovery|test|meet|openers?)\b/i.test(String(w.label || w.name || '') + ' ' + ((w.days || []).map(function (d) { return (d && d.name) || ''; }).join(' ')));
  }
  // Next week starts on the coming Monday; it is one of the last two weeks before the meet when the meet is under
  // 14 days after that Monday (a meet this week counts too). meetDate / today: 'YYYY-MM-DD' (today defaults to now).
  function nearMeet(meetDate, today) {
    var m = String(meetDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m)) return false;
    var t = String(today || '').slice(0, 10);
    var td = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(t + 'T12:00:00Z') : new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 12));
    var md = new Date(m + 'T12:00:00Z');
    var dow = (td.getUTCDay() + 6) % 7;                          // Monday 0
    var nextMon = new Date(td.getTime() + (7 - dow) * 86400000);
    var toMeet = Math.round((md - td) / 86400000), fromNext = Math.round((md - nextMon) / 86400000);
    return toMeet >= 0 && fromNext < 14;
  }
  function nextWeekCalls(o) {
    o = o || {};
    var step = num(o.stepKg) || 2.5, out = [], seen = {};
    var next = o.nextWeek;
    if (!o.week || !next) return out;
    if (isLighterWeek(next) || nearMeet(o.meetDate, o.today)) return out;   // REV-L03: written lighter, or the last two weeks before a meet
    ((o.week.days || [])).forEach(function (d) {
      (d.exercises || []).forEach(function (e) {
        if (MAIN.indexOf(e.lift) < 0) return;
        var key = exKey(e);
        if (seen[key]) return;
        seen[key] = 1;
        var v = weekVerdict(o.week, key);
        if (!v) return;
        var nextTop = 0;
        (next.days || []).forEach(function (nd) { (nd.exercises || []).forEach(function (ne) { if (exKey(ne) === key) (ne.sets || []).forEach(function (s) { nextTop = Math.max(nextTop, planOf(s)); }); }); });
        if (!(nextTop > 0)) return;                       // nothing with a load next week to move
        if (v.top > 0 && nextTop < v.top * 0.95) return;   // a lighter week stays as written
        var pv = o.prevWeek ? weekVerdict(o.prevWeek, key) : null;
        var dir = v.kind === 'up' ? 'up' : 'hold', why = v.why;
        if (v.kind === 'hold' && pv && (pv.over || /short|skipped/.test(pv.why)) && (v.over || /short|skipped/.test(v.why))) { dir = 'down'; why = 'Over the plan two weeks running'; }
        var delta = dir === 'up' ? step : dir === 'down' ? -step : 0;
        out.push({ key: key, lift: e.lift, variant: e.variant || 'Competition', dir: dir, fromKg: nextTop, toKg: Math.round((nextTop + delta) * 1000) / 1000, deltaKg: delta, reason: why });
      });
    });
    return out;
  }
  // Apply the accepted calls to next week (mutates): each set of that lift with a load moves by the call's delta.
  // -> the undo list [{ dayId, exId, si, weight }].
  function applyCalls(nextWeek, calls) {
    var undo = [];
    var by = {};
    (calls || []).forEach(function (c) { if (c && num(c.deltaKg)) by[c.key] = num(c.deltaKg); });
    ((nextWeek && nextWeek.days) || []).forEach(function (d) {
      (d.exercises || []).forEach(function (e) {
        var dl = by[exKey(e)];
        if (!dl) return;
        (e.sets || []).forEach(function (s, si) {
          if (s.completed || !(num(s.weight) > 0)) return;
          undo.push({ dayId: d.id, exId: e.id, si: si, weight: s.weight, weightHi: s.weightHi });
          s.weight = Math.max(0, Math.round((num(s.weight) + dl) * 1000) / 1000);
          // REV-L07: a range moves as one (140-142.5 up 5 is 145-147.5, never 145-142.5); low never above high.
          if (num(s.weightHi) > 0) s.weightHi = Math.max(s.weight, Math.round((num(s.weightHi) + dl) * 1000) / 1000);
        });
      });
    });
    return undo;
  }
  function undoCalls(nextWeek, undo) {
    (undo || []).forEach(function (u) {
      ((nextWeek && nextWeek.days) || []).forEach(function (d) {
        if (String(d.id) !== String(u.dayId)) return;
        (d.exercises || []).forEach(function (e) { if (String(e.id) === String(u.exId) && e.sets[u.si] && !e.sets[u.si].completed) { e.sets[u.si].weight = u.weight; if ('weightHi' in u) e.sets[u.si].weightHi = u.weightHi; } });
      });
    });
  }

  // THE PROGRESSION HINT, read by sessions (one top set per day, the heaviest rated one), not by sets.
  // logs: one exercise's rows. -> { kind: 'easy'|'hard', n } or null. Unrated rows (rpe 0) never count.
  function hintFrom(logs, prescribedKg, prescribedRpe) {
    var rpe = num(prescribedRpe);
    if (!(rpe >= 1)) return null;
    var byDate = {};
    (logs || []).forEach(function (l) {
      if (!(num(l.rpe) >= 1)) return;
      var d = String(l.date || '').slice(0, 10);
      if (!byDate[d] || num(l.weight) > num(byDate[d].weight)) byDate[d] = l;
    });
    var recent = Object.keys(byDate).sort().reverse().slice(0, 3).map(function (d) { return byDate[d]; });
    if (recent.length < 2) return null;
    var w = num(prescribedKg);
    if (recent.every(function (l) { return num(l.weight) >= w && num(l.rpe) <= rpe - 1; })) return { kind: 'easy', n: recent.length };
    if (recent.every(function (l) { return num(l.weight) <= w && num(l.rpe) >= rpe + 1; })) return { kind: 'hard', n: recent.length };
    return null;
  }

  // GOALS (WIDE-L10): one measure per goal, the best e1RM against the target. -> { pct, toGo } (kg).
  function goalGap(targetKg, bestKg) {
    var t = num(targetKg), b = num(bestKg);
    if (!(t > 0)) return null;
    return { pct: Math.max(0, Math.min(1, b / t)), toGo: Math.max(0, Math.round((t - b) * 10) / 10), reached: b >= t };
  }

  // P3-03: what a goal row says. Lifted on the bar wins; past it on the estimate only, a coached lifter reads
  // "Passed on estimate" (the coach decides when to test, often at the end of a peak), a solo lifter "Ready to test"
  // (the row then offers the Peak program). -> { key: 'lifted'|'passed'|'test'|'togo', toGo } or null.
  function goalVerdict(targetKg, estKg, liftedKg, coached) {
    var g = goalGap(targetKg, estKg);
    if (!g) return null;
    if (num(liftedKg) >= num(targetKg)) return { key: 'lifted', toGo: 0 };
    if (g.reached) return { key: coached ? 'passed' : 'test', toGo: 0 };
    return { key: 'togo', toGo: g.toGo };
  }

  // THE WEEK, LOOKED BACK (solo; coached lifters get the check-in). logs: the lifter's rows; mondayIso: the week.
  // -> { sessions, sets, best: [{ lift, weight, reps }], moved: [{ lift, delta }] } (moved = best e1RM against the
  // week before, rated sets only).
  function weekLookBack(logs, mondayIso, addDays) {
    var end = addDays(mondayIso, 7), prevStart = addDays(mondayIso, -7);
    var inW = (logs || []).filter(function (l) { var d = String(l.date || '').slice(0, 10); return d >= mondayIso && d < end; });
    var prev = (logs || []).filter(function (l) { var d = String(l.date || '').slice(0, 10); return d >= prevStart && d < mondayIso; });
    var days = {};
    inW.forEach(function (l) { days[String(l.date).slice(0, 10)] = 1; });
    var best = [], moved = [];
    MAIN.forEach(function (lift) {
      var t = inW.filter(function (l) { return l.lift === lift && num(l.weight) > 0; });
      if (!t.length) return;
      var top = t.reduce(function (a, l) { return num(l.weight) > num(a.weight) ? l : a; });
      best.push({ lift: lift, weight: num(top.weight), reps: num(top.reps) });
      var e = function (rows) { return rows.filter(function (l) { return l.lift === lift && num(l.rpe) >= 1; }).reduce(function (m, l) { return Math.max(m, num(l.e1rmComp)); }, 0); };
      var a = e(inW), b = e(prev);
      if (a > 0 && b > 0) moved.push({ lift: lift, delta: Math.round((a - b) * 10) / 10 });
    });
    return { sessions: Object.keys(days).length, sets: inW.length, best: best, moved: moved };
  }

  var api = { carry: carry, lastSession: lastSession, weekOf: weekOf, sessionOf: sessionOf, weekCount: weekCount, setsDone: setsDone,
    sessionBests: sessionBests, unratedSets: unratedSets, weekVerdict: weekVerdict, nextWeekCalls: nextWeekCalls,
    applyCalls: applyCalls, undoCalls: undoCalls, isLighterWeek: isLighterWeek, nearMeet: nearMeet, hintFrom: hintFrom, goalGap: goalGap, goalVerdict: goalVerdict, weekLookBack: weekLookBack };
  root.LifterDaily = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
