/* coach-template-fit.js: a template's loads, fitted to the lifter who gets it (audit WIDE-C01, 9 Dec 2026).

   A template keeps the kilos it was written with. Handed as they are to another lifter, a 91 kg squatter
   got 3x5 at 155 kg. So when a template is applied (coach.html applyTemplateToLifters):
   - with the maxes it was written for (payload.reference1RMs, kept by saveProgramAsTemplate) and the
     lifter's own max, each load is scaled by lifter max / written-for max, rounded to a loadable weight.
     Accessories keep the kilos the coach wrote (D22, owner 13 Dec 2026: "accessories stay as written"): a row
     or a press is picked by feel and the gym's dumbbells, not by a squat max. Only the main lifts and their variants scale;
   - without them, the coach chooses: clear the loads (reps and RPE stay) or keep the kilos as written;
   - % sets are worked out afterwards from the lifter's max (applyPctLoads), as before;
   - every load over the lifter's estimated max is flagged before anything is saved.
   Pure: no Store, no DOM. The caller passes round (the gym's jump) and mult (variant multipliers). */
(function (root) {
  'use strict';
  var MAIN = ['squat', 'bench', 'deadlift'];
  var isMain = function (lift) { return MAIN.indexOf(lift) >= 0; };
  var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };

  // The maxes a template was written for: { squat, bench, deadlift } with only the known ones, or null.
  function refMaxes(tpl) {
    var r = tpl && tpl.payload && (tpl.payload.reference1RMs || tpl.payload.maxes);
    if (!r || typeof r !== 'object') return null;
    var out = {}, any = false;
    MAIN.forEach(function (l) { if (num(r[l]) > 0) { out[l] = num(r[l]); any = true; } });
    return any ? out : null;
  }

  // The ratio per main lift (lifter max / written-for max), and 'other' = their average for accessories.
  function ratios(ref, max) {
    var out = {}, sum = 0, n = 0;
    MAIN.forEach(function (l) {
      if (ref && max && num(ref[l]) > 0 && num(max[l]) > 0) { out[l] = num(max[l]) / num(ref[l]); sum += out[l]; n++; }
    });
    if (n) out.other = sum / n;
    return out;
  }

  // Does the block carry a main-lift load written in kilos (not a % the lifter's max works out)? Accessories don't
  // count: their kilos stay as written whatever the coach picks (D22), so they never need the clear/keep question.
  function hasKgLoads(weeks) {
    return (weeks || []).some(function (w) { return (w.days || []).some(function (d) { return (d.exercises || []).some(function (e) {
      return isMain(e.lift) && (e.sets || []).some(function (s) { return num(s.weight) > 0 && (s.pct == null || s.pct === ''); });
    }); }); });
  }

  // Does the block carry an accessory (not squat, bench or deadlift) with kilos written? The review says they stay.
  function hasAccKg(weeks) {
    return (weeks || []).some(function (w) { return (w.days || []).some(function (d) { return (d.exercises || []).some(function (e) {
      return !isMain(e.lift) && (e.sets || []).some(function (s) { return num(s.weight) > 0; });
    }); }); });
  }

  // Fit the block's loads in place. opts: { ref, max, fallback: 'clear' | 'keep', round(kg) → kg, barKg }.
  // A main lift (or its variant) with a ratio is scaled; one without follows fallback (default 'clear'). % sets are
  // left for applyPctLoads, except with no lifter max for that lift (their kilos were someone else's): fallback.
  // An accessory's kilos are copied exactly, whatever the ratios or the fallback (D22).
  // → { scaled, cleared, kept, accKept } (counts of sets; accKept: accessory sets with kilos, left as written)
  function fit(weeks, opts) {
    opts = opts || {};
    var rt = ratios(opts.ref, opts.max);
    var fallback = opts.fallback === 'keep' ? 'keep' : 'clear';
    var round = typeof opts.round === 'function' ? opts.round : function (kg) { return Math.round(kg / 2.5) * 2.5; };
    var bar = num(opts.barKg) > 0 ? num(opts.barKg) : 20;
    var out = { scaled: 0, cleared: 0, kept: 0, accKept: 0 };
    (weeks || []).forEach(function (w) { (w.days || []).forEach(function (d) { (d.exercises || []).forEach(function (e) {
      var main = isMain(e.lift);
      if (!main) { (e.sets || []).forEach(function (s) { if (!s.completed && num(s.weight) > 0) out.accKept++; }); return; }   // D22: as written
      var r = rt[e.lift];
      var hasMax = main && opts.max && num(opts.max[e.lift]) > 0;
      (e.sets || []).forEach(function (s) {
        if (s.completed || !(num(s.weight) > 0)) return;
        var pct = !(s.pct == null || s.pct === '');
        if (pct && hasMax) return;   // applyPctLoads works it out from the lifter's own max
        if (r > 0) {
          var kg = round(num(s.weight) * r);
          if (main && num(s.weight) >= bar && kg < bar) kg = bar;
          s.weight = kg > 0 ? kg : 0;
          if (num(s.weightHi) > 0) { var hi = round(num(s.weightHi) * r); if (hi > s.weight) s.weightHi = hi; else delete s.weightHi; }
          out.scaled++;
        } else if (fallback === 'clear') {
          s.weight = 0; delete s.weightHi; out.cleared++;
        } else out.kept++;
      });
    }); }); });
    return out;
  }

  // What changed between the block as written and as fitted (same shape, same order), one line per
  // exercise: { name, lift, from, to, sets } (from/to: its first changed set, kg; to 0 = cleared).
  function changes(before, after, nameOf) {
    var by = {}, order = [];
    nameOf = nameOf || function (e) { return e.exerciseName || e.lift || 'Exercise'; };
    (before || []).forEach(function (w, wi) { (w.days || []).forEach(function (d, di) { (d.exercises || []).forEach(function (e, ei) {
      var a = after && after[wi] && after[wi].days && after[wi].days[di] && after[wi].days[di].exercises && after[wi].days[di].exercises[ei];
      if (!a) return;
      (e.sets || []).forEach(function (s, si) {
        var t = (a.sets || [])[si];
        if (!t || Math.abs(num(s.weight) - num(t.weight)) < 0.001) return;
        var key = nameOf(e) + '|' + e.lift;
        if (!by[key]) { by[key] = { name: nameOf(e), lift: e.lift, from: num(s.weight), to: num(t.weight), sets: 0 }; order.push(key); }
        by[key].sets++;
      });
    }); }); });
    return order.map(function (k) { return by[k]; });
  }

  // Loads over the lifter's estimated max (competition-equivalent: weight x variant multiplier).
  // → [{ week, day, name, lift, kg, max }] one per exercise and week (its heaviest set).
  function overMax(weeks, max, mult, nameOf) {
    var out = [];
    mult = typeof mult === 'function' ? mult : function () { return 1; };
    nameOf = nameOf || function (e) { return e.exerciseName || e.lift || 'Exercise'; };
    (weeks || []).forEach(function (w, wi) { (w.days || []).forEach(function (d, di) { (d.exercises || []).forEach(function (e) {
      if (!isMain(e.lift) || !max || !(num(max[e.lift]) > 0)) return;
      var m = num(mult(e.lift, e.variant)) || 1;
      var top = 0;
      (e.sets || []).forEach(function (s) { var w8 = Math.max(num(s.weight), num(s.weightHi)); if (!s.completed && w8 > top) top = w8; });   // a range's top counts
      var cap = num(max[e.lift]) / m;
      if (top > cap + 0.01) out.push({ week: num(w.number) || wi + 1, day: di + 1, name: nameOf(e), lift: e.lift, kg: top, max: Math.round(cap * 10) / 10 });
    }); }); });
    return out;
  }

  var api = { refMaxes: refMaxes, ratios: ratios, hasKgLoads: hasKgLoads, hasAccKg: hasAccKg, fit: fit, changes: changes, overMax: overMax };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TemplateFit = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
