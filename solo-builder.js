// SOLO BUILDER RULES (9 Dec 2026, audit WIDE-B): the pure part of the phone program builder in athlete.html
// (renderSelfBuilder and the sb* helpers): what a set box takes, the − / + steps, next week from this one,
// weeks numbered by position, logged sets kept apart, last week's numbers, a forgiving exercise search.
// No DOM, no Store: unit-tested in test/solo-builder.test.mjs. window.SoloBuilder in the app.
(function (root) {
  'use strict';
  var MAIN = ['squat', 'bench', 'deadlift'];
  var KG_PER_LB = 0.45359237;

  // What each box takes. Load is in the lifter's unit (kg or lbs); minutes and km are cardio's.
  var LIMITS = {
    sets: { min: 1, max: 50, step: 1, whole: true },
    reps: { min: 1, max: 100, step: 1, whole: true },
    rpe: { min: 5, max: 10, step: 0.5, half: true, blank: true },
    load: { min: 0, maxKg: 600, maxLbs: 1320, blank: true },
    minutes: { min: 1, max: 600, step: 1 },
    km: { min: 0, max: 500, step: 0.5, blank: true }
  };

  // A number as typed: a comma is a decimal point ("102,5" is 102.5). '' → null, anything else unreadable → NaN.
  function parseNum(raw) {
    var s = String(raw == null ? '' : raw).trim().replace(',', '.');
    if (s === '') return null;
    if (!/^-?\d*\.?\d*$/.test(s) || s === '.' || s === '-') return NaN;
    return Number(s);
  }

  // Is this what the box can hold? → { ok, value, msg }. value: the number to store (load in the lifter's unit),
  // null for an emptied RPE, 0 for an emptied load. msg: what the box takes, in words, when it refuses.
  function checkField(field, raw, unit) {
    var L = LIMITS[field];
    if (!L) return { ok: false, value: null, msg: '' };
    var n = parseNum(raw);
    var max = field === 'load' ? (unit === 'lbs' ? L.maxLbs : L.maxKg) : L.max;
    var u = unit === 'lbs' ? 'lbs' : 'kg';
    var say = {
      sets: 'Sets: a whole number, 1 to 50',
      reps: 'Reps: a whole number, 1 to 100',
      rpe: 'RPE: 5 to 10, in halves',
      load: 'Load: 0 to ' + max + ' ' + u,
      minutes: 'Minutes: 1 to 600',
      km: 'Distance: 0 to 500 km'
    }[field];
    if (n === null) {
      if (field === 'rpe' || field === 'km') return { ok: true, value: null, msg: '' };
      if (field === 'load') return { ok: true, value: 0, msg: '' };
      return { ok: false, value: null, msg: say };
    }
    if (!isFinite(n)) return { ok: false, value: null, msg: say };
    if (L.whole && Math.round(n) !== n) return { ok: false, value: null, msg: say };
    if (L.half && Math.round(n * 2) !== n * 2) return { ok: false, value: null, msg: say };
    if (n < L.min || n > max) return { ok: false, value: null, msg: say };
    return { ok: true, value: n, msg: '' };
  }

  // − / + on a box. step: the load step in the lifter's unit for 'load'. An empty RPE starts at 7.
  function stepField(field, value, dir, opts) {
    var L = LIMITS[field];
    if (!L) return value;
    var step = field === 'load' ? (Number(opts && opts.step) || 2.5) : L.step;
    var max = field === 'load' ? ((opts && opts.unit) === 'lbs' ? L.maxLbs : L.maxKg) : L.max;
    var v = Number(value);
    if (value == null || value === '' || !isFinite(v)) {
      if (field === 'rpe') return 7;
      v = field === 'load' ? 0 : L.min;
      if (field !== 'load') return v;
    }
    // A load between two steps goes to the next step in that direction (101.3 → 102.5 or 100).
    var q = v / step;
    var n = field === 'load' ? (dir > 0 ? Math.floor(q + 1e-9) + 1 : Math.ceil(q - 1e-9) - 1) * step : v + dir * step;
    n = Math.max(L.min, Math.min(max, n));
    return Number(n.toFixed(2));
  }

  // Weeks are numbered by where they sit: Week 1, 2, 3 after any delete, copy or move.
  function renumberWeeks(weeks) {
    (weeks || []).forEach(function (w, i) { w.number = i + 1; });
    return weeks;
  }

  // Next week from this one: 'same', 'load' (the main lifts' loads up one step), 'rpe' (+0.5, top 10),
  // 'reps' (one rep fewer, never under 1). sets: the copied sets (changed in place and returned).
  var RULES = ['same', 'load', 'rpe', 'reps'];
  function progressSets(sets, rule, opts) {
    var main = opts && opts.main, step = Number(opts && opts.stepKg) || 2.5;
    (sets || []).forEach(function (s) {
      if (rule === 'load' && main && Number(s.weight) > 0) {
        s.weight = Number((Number(s.weight) + step).toFixed(2));
        if (Number(s.weightHi) > 0) s.weightHi = Number((Number(s.weightHi) + step).toFixed(2));
      } else if (rule === 'rpe' && s.rpe != null && s.rpe !== '') {
        s.rpe = Math.min(10, Number(s.rpe) + 0.5);
        if (s.rpeHi != null && s.rpeHi !== '') s.rpeHi = Math.min(10, Number(s.rpeHi) + 0.5);
      } else if (rule === 'reps' && Number(s.reps) > 1) {
        s.reps = Number(s.reps) - 1;
      }
    });
    return sets;
  }
  function isMain(lift) { return MAIN.indexOf(lift) >= 0; }

  // REV-L02: the PLAN of a week's sets, for "Copy to the next week": a set added on the day (an extra set, a PR
  // attempt, made or missed) is not part of the plan, and what happened on the day (done, felt RPE, a missed or
  // skipped set, the reps or load changed on the day) is never copied. Each copy is the set as written: its planned
  // load and reps, then the prescription fields. mk(weight, reps, rpe, tempo, set) builds a fresh set (in the app:
  // newSet + rxOf, as nextBlockWeeks does).
  function planCopy(sets, mk) {
    return (sets || []).filter(function (s) { return s && !s.extra && !s.attempt; }).map(function (s) {
      var w = s.plannedWeight != null ? s.plannedWeight : s.weight;
      var r = s.plannedReps != null && s.plannedReps !== '' ? s.plannedReps : s.reps;
      return mk(w, r, s.rpe, s.tempo, s);
    });
  }

  // Set blocks (groupSets in the shared library) split where logged sets meet open ones, so a logged set is
  // never edited along with the sets still to do. → [{ ...block, startIdx, count, done }]
  function splitByDone(blocks, sets) {
    var out = [];
    (blocks || []).forEach(function (b) {
      var start = b.startIdx, end = b.startIdx + b.count, i = start;
      while (i < end) {
        var done = !!(sets[i] && sets[i].completed);
        var j = i;
        while (j < end && !!(sets[j] && sets[j].completed) === done) j++;
        var nb = {};
        for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) nb[k] = b[k];
        nb.startIdx = i; nb.count = j - i; nb.done = done;
        out.push(nb);
        i = j;
      }
    });
    return out;
  }
  function loggedCount(sets) { return (sets || []).filter(function (s) { return s && s.completed; }).length; }

  // The same exercise in last week: same day first, then anywhere in that week. → the exercise or null.
  function exKey(ex) {
    return [ex.lift || '', String(ex.variant || '').toLowerCase(), String(ex.exerciseName || '').toLowerCase().trim()].join('|');
  }
  function matchPrev(prevWeek, dayIdx, ex) {
    if (!prevWeek || !ex) return null;
    var key = exKey(ex), days = prevWeek.days || [];
    var find = function (d) { return d && (d.exercises || []).filter(function (e) { return exKey(e) === key; })[0]; };
    return find(days[dayIdx]) || days.map(find).filter(Boolean)[0] || null;
  }

  // A forgiving search for the add-exercise list, used when the strict one (SoloStart.filterChoices) finds only
  // "add as typed": a common short name ("ohp", "rdl"), a word anywhere in the name ("quat"), or one slip of the
  // finger ("benhc"). → the matching items, in list order.
  var ALIAS = { ohp: 'overhead press', rdl: 'romanian deadlift', sldl: 'stiff leg deadlift', bss: 'bulgarian split squat',
    db: 'dumbbell', bb: 'barbell', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', lats: 'lat pulldown' };
  function _norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function _dist(a, b) {   // Damerau-Levenshtein (optimal string alignment)
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      var c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  function _wordHits(w, titleWords) {
    return titleWords.some(function (t) {
      if (t.indexOf(w) >= 0) return w.length >= 3 || t.indexOf(w) === 0;
      if (w.length < 4) return false;
      var cut = t.slice(0, Math.max(w.length, Math.min(t.length, w.length + 1)));
      return _dist(w, cut) <= (w.length >= 7 ? 2 : 1) || _dist(w, t) <= (w.length >= 7 ? 2 : 1);
    });
  }
  function looseFilter(items, q) {
    var typed = _norm(q);
    if (!typed) return [];
    var expanded = typed.split(' ').map(function (w) { return ALIAS[w] || w; }).join(' ');
    var words = expanded.split(' ').filter(Boolean);
    return (items || []).filter(function (it) {
      if (it.custom) return false;
      var tw = _norm(it.title + ' ' + (it.find || '')).split(' ');
      return words.every(function (w) { return _wordHits(w, tw); });
    });
  }

  // The tip on the phone builder ("easier on a laptop"): shown until the lifter taps Got it, once per lifter.
  function tipKey(userId) { return 'powa-sb-laptop-tip-' + (userId || 'me'); }

  // kg ↔ the lifter's unit, for the − / + step (the step comes from loadStepKg in the shared library).
  function kgToUnit(kg, unit) { return unit === 'lbs' ? kg / KG_PER_LB : kg; }

  var api = {
    LIMITS: LIMITS, RULES: RULES, parseNum: parseNum, checkField: checkField, stepField: stepField, renumberWeeks: renumberWeeks,
    progressSets: progressSets, planCopy: planCopy, isMain: isMain, splitByDone: splitByDone, loggedCount: loggedCount, exKey: exKey, matchPrev: matchPrev,
    looseFilter: looseFilter, tipKey: tipKey, kgToUnit: kgToUnit
  };
  root.SoloBuilder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
