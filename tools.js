/* tools.js: the free tools' maths and the five pages' glue (tools.html, tools-dots, tools-rpe, tools-plates,
 * tools-attempts). The public pages do not load the app's library, so the pure functions live here, copied from it
 * line for line. test/free-tools.test.mjs reads both files and asserts they agree over a table of inputs (calcE1RM,
 * weightForTarget, dotsScore, platesForSide / plateBreakdown / plateLoadout, meetAttempts, PLATE_LOOK, the three
 * strategies), so the two can never drift. Change a formula in the library: that test fails until this file follows.
 * No network, no account, no framework. The numbers never leave the page. */
(function (root) {
  'use strict';

  var KG_PER_LB = 0.45359237;

  /* ===== The maths (copies; each marked with the library function it must equal) ===== */

  // calcE1RM, with its constants (reps past 10 count half up to 14; RPE under 6 counts as 6; one-rep-max cap).
  var E1RM_FULL_REPS = 10, E1RM_MAX_REPS = 12, E1RM_MIN_RPE = 6, E1RM_MAX_ADJ = 10;
  function e1rmReps(reps) {
    var r = Number(reps) || 0;
    if (r <= E1RM_FULL_REPS) return r;
    return Math.min(E1RM_MAX_REPS, E1RM_FULL_REPS + (r - E1RM_FULL_REPS) / 2);
  }
  function calcE1RM(weight, reps, rpe) {
    if (!weight || !reps || !rpe) return 0;
    var felt = Math.min(10, Math.max(E1RM_MIN_RPE, Number(rpe)));
    var adj = Math.min(E1RM_MAX_ADJ, (e1rmReps(reps) - 1) + (10 - felt));
    if (adj <= 0) return weight;
    return weight / (1 - adj * 0.0333);
  }

  // weightForTarget (the library's, with its _roundToPlate): stepKg is the smallest jump in kg (the library reads it
  // from the gym's plates: loadStepKg).
  function roundToStep(kg, stepKg) {
    if (!kg || kg <= 0) return 0;
    return Math.round(Math.round(kg / stepKg) * stepKg * 1000) / 1000;
  }
  function weightForTarget(e1rm, reps, rpe, stepKg) {
    if (!e1rm || !reps || !rpe) return 0;
    var pct = 1 - ((reps - 1) + (10 - rpe)) * 0.0333;
    return roundToStep(e1rm * Math.max(0.4, pct), stepKg);
  }

  // dotsScore: the library's, split so the total needed for a score uses the same denominator.
  function dotsDenom(bwKg, sex) {
    var bw = Math.min(Math.max(bwKg, 40), sex === 'female' ? 150 : 210);
    var c = (sex === 'female')
      ? [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288]
      : [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076];
    return c[0] * Math.pow(bw, 4) + c[1] * Math.pow(bw, 3) + c[2] * bw * bw + c[3] * bw + c[4];
  }
  function dotsScore(totalKg, bwKg, sex) {
    if (!totalKg || !bwKg || bwKg <= 0) return 0;
    var denom = dotsDenom(bwKg, sex);
    if (!denom) return 0;
    return Math.round((500 / denom) * totalKg * 100) / 100;
  }
  // The smallest total (kg, on the loading step) that scores at least `target` at this bodyweight.
  function totalForDots(target, bwKg, sex, unit) {
    var denom = dotsDenom(bwKg, sex);
    var exact = target * denom / 500;
    var step = unit === 'lbs' ? 5 * KG_PER_LB : 2.5;
    var t = Math.ceil(exact / step - 1e-9) * step;
    for (var g = 0; g < 4 && dotsScore(t, bwKg, sex) < target; g++) t += step;
    return t;
  }

  // The DOTS score chart (tools-dots.html): the smallest loadable total for each score at each weight class limit.
  // The page carries the kg numbers as plain HTML (test/seo-pages.test.mjs holds them to this); lbs redraws them.
  var DOTS_CHART = { scores: [300, 350, 400, 450, 500], male: [59, 66, 74, 83, 93, 105, 120], female: [47, 52, 57, 63, 69, 76, 84] };
  function dotsChart(unit, sex) {
    return DOTS_CHART[sex].map(function (kg) {
      var totals = DOTS_CHART.scores.map(function (s) {
        var t = totalForDots(s, kg, sex, unit);
        return Math.round((unit === 'lbs' ? t / KG_PER_LB : t) * 10) / 10;
      });
      return { bw: unit === 'lbs' ? Math.round(kg / KG_PER_LB) : kg, totals: totals };
    });
  }

  // platesForSide: fewest plates that make one side, heavier first; when they can't, the heaviest load below.
  function platesForSide(perSide, sizes, unitStep) {
    var q = unitStep || 0.25;
    var coins = sizes.map(function (p) { return Math.round(p / q); });
    var target = Math.max(0, Math.floor(perSide / q + 1e-6));
    var INF = 1e9, best = new Array(target + 1).fill(INF), pick = new Array(target + 1).fill(-1);
    best[0] = 0;
    for (var v = 1; v <= target; v++) {
      for (var i = 0; i < coins.length; i++) {
        var c = coins[i];
        if (c > 0 && c <= v && best[v - c] + 1 < best[v]) { best[v] = best[v - c] + 1; pick[v] = i; }
      }
    }
    var w = target;
    while (w > 0 && best[w] >= INF) w--;
    var plates = [];
    for (var x = w; x > 0; x -= coins[pick[x]]) plates.push(sizes[pick[x]]);
    plates.sort(function (a, b) { return b - a; });
    return { plates: plates, made: w * q };
  }
  var PLATE_SIZES = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lbs: [45, 35, 25, 10, 5, 2.5] };
  var BARS = { kg: [20, 15, 25], lbs: [45, 35] };
  var COLLAR_KG = 2.5;   // competition collars (MEET_COLLAR_KG), each
  // The library's plateBreakdown on a target already in the display unit, plus the collars the way plateLoadout takes
  // them off first. plates = the plates this gym has (any order). collarEach is in the display unit.
  function plateLoad(target, unit, bar, plates, collarEach) {
    var isLbs = unit === 'lbs';
    var sizes = plates.slice().sort(function (a, b) { return b - a; });
    var collar = collarEach > 0 ? collarEach : 0;
    var eff = target - 2 * collar;
    if (!target || eff < bar) return { error: 'below', plates: [], perSide: 0, bar: bar, floor: bar + 2 * collar };
    var q = isLbs ? 0.5 : 0.25;
    var perSide = (eff - bar) / 2;
    var r = platesForSide(perSide, sizes, q);
    var short = perSide - r.made;
    var out = { error: null, plates: r.plates, perSide: perSide, made: r.made, bar: bar, collar: collar, total: target };
    if (short > 0.05) {
      out.error = 'short';
      out.below = { plates: r.plates, total: bar + 2 * r.made + 2 * collar };
      // The next load up the plates can make: walk up one step at a time.
      var limit = perSide + 2 * (sizes[0] || 0) + 1, x = r.made + q, above = null;
      for (var g = 0; g < 4000 && x <= limit; g++, x += q) {
        var a = platesForSide(x, sizes, q);
        if (Math.abs(a.made - x) < 1e-6) { above = { plates: a.plates, total: bar + 2 * a.made + 2 * collar }; break; }
      }
      out.above = above;
    }
    return out;
  }

  // PLATE_LOOK: [colour, height %, thickness] as the app draws each plate.
  var PLATE_LOOK = {
    kg:  { 25: ['#e5262f', 100, 15], 20: ['#2563eb', 100, 13], 15: ['#f5c518', 88, 11], 10: ['#1f9d55', 76, 10], 5: ['#ececef', 58, 8], 2.5: ['#2b2b30', 48, 7], 1.25: ['#b8bcc6', 40, 6] },
    lbs: { 45: ['#2563eb', 100, 14], 35: ['#f5c518', 92, 12], 25: ['#1f9d55', 80, 10], 10: ['#ececef', 60, 8], 5: ['#2b2b30', 50, 7], 2.5: ['#b8bcc6', 42, 6] }
  };

  // meetStep / roundMeet / meetAttempts: the lifter's meet planner (the library's), without the recent-set check.
  function meetStep(unit) { return unit === 'lbs' ? 5 * KG_PER_LB : 2.5; }
  function roundMeet(kg, unit) { var s = meetStep(unit); return Math.round(Number(kg) / s) * s; }
  var STRATEGIES = {
    conservative: { label: 'Conservative', pcts: [0.89, 0.945, 0.985] },
    standard:     { label: 'Standard',     pcts: [0.91, 0.96, 1.005] },
    aggressive:   { label: 'Aggressive',   pcts: [0.93, 0.975, 1.025] }
  };
  function meetAttempts(e1, refKg, pcts, unit) {
    var e = Number(e1) || 0, ref = Number(refKg) || 0, u = unit || 'kg';
    var recent = ref > 0 && (!(e > 0) || ref < e);
    var base = recent ? ref : e;
    var attempts = (pcts || [0.91, 0.96, 1.005]).map(function (p) { return roundMeet(base * p, u); });
    for (var i = 1; i < attempts.length; i++) if (attempts[i] < attempts[i - 1]) attempts[i] = attempts[i - 1];
    return { base: base, basis: recent ? 'recent' : 'e1rm', attempts: attempts };
  }

  /* ===== Reading and showing numbers ===== */

  // "182,5", "182.5", " 1 200 " -> a number; '' -> null; anything else -> NaN.
  function parseNum(v) {
    var s = String(v == null ? '' : v).trim().replace(/\s+/g, '').replace(',', '.');
    if (s === '') return null;
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  function fmt(n, dp) {
    if (!isFinite(n)) return '';
    var s = (Math.round(n * Math.pow(10, dp == null ? 1 : dp)) / Math.pow(10, dp == null ? 1 : dp)).toFixed(dp == null ? 1 : dp);
    return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  }
  var toDisp = function (kg, unit) { return unit === 'lbs' ? kg / KG_PER_LB : kg; };
  var toKg = function (v, unit) { return unit === 'lbs' ? v * KG_PER_LB : v; };

  root.PowaTools = {
    KG_PER_LB: KG_PER_LB, calcE1RM: calcE1RM, weightForTarget: weightForTarget, roundToStep: roundToStep,
    dotsDenom: dotsDenom, dotsScore: dotsScore, totalForDots: totalForDots, DOTS_CHART: DOTS_CHART, dotsChart: dotsChart,
    platesForSide: platesForSide, plateLoad: plateLoad, PLATE_SIZES: PLATE_SIZES, BARS: BARS, COLLAR_KG: COLLAR_KG, PLATE_LOOK: PLATE_LOOK,
    meetStep: meetStep, roundMeet: roundMeet, meetAttempts: meetAttempts, STRATEGIES: STRATEGIES,
    parseNum: parseNum, fmt: fmt
  };

  /* ===== The pages (browser only) ===== */
  if (typeof document === 'undefined') return;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage refused: the tool still works */ } }
  };
  function radioVal(name) { var c = $('input[name="' + name + '"]:checked'); return c ? c.value : null; }
  function setRadio(name, val) { var r = $('input[name="' + name + '"][value="' + val + '"]'); if (r) r.checked = true; }
  // The unit is remembered here (and falls back to the app's own choice on this device).
  function getUnit() {
    var u = store.get('powa-tools-unit') || store.get('powa-unit');
    return u === 'lbs' ? 'lbs' : 'kg';
  }
  function num(id) { var el = document.getElementById(id); return el ? parseNum(el.value) : null; }
  function paintUnit(unit) { $$('[data-u]').forEach(function (e) { e.textContent = unit; }); }
  function out(html) { var o = $('[data-out]'); if (o) o.innerHTML = html; }
  function wait(msg) { return '<p class="tl-wait">' + esc(msg) + '</p>'; }
  function warn(msg) { return '<p class="tl-warn" role="alert">' + esc(msg) + '</p>'; }
  // A field that holds something we can't read gets flagged; an empty one is just waiting.
  function flag(id, bad) { var el = document.getElementById(id); if (el) el.setAttribute('aria-invalid', bad ? 'true' : 'false'); }
  function read(id, lo, hi) {
    var v = num(id);
    if (v === null) { flag(id, false); return null; }
    if (isNaN(v) || v < lo || v > hi) { flag(id, true); return NaN; }
    flag(id, false); return v;
  }

  function init() {
    var page = document.body.getAttribute('data-tool');
    var unit = getUnit();
    setRadio('unit', unit);
    var run = { dots: dotsPage, rpe: rpePage, plates: platesPage, attempts: attemptsPage }[page];
    if (!run) return;
    var state = run(unit);
    var form = $('.tl-in');
    function go() { unit = radioVal('unit') || unit; paintUnit(unit); state.render(unit); }
    form.addEventListener('input', go);
    form.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'unit') { store.set('powa-tools-unit', e.target.value); if (state.unitChanged) state.unitChanged(e.target.value); }
      go();
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    if (state.unitChanged) state.unitChanged(unit);
    go();
  }

  /* ----- DOTS ----- */
  function dotsPage() {
    function modeSync() {
      var m = radioVal('mode');
      $$('[data-mode]').forEach(function (e) { e.hidden = e.getAttribute('data-mode') !== m; });
    }
    function drawChart(unit) {
      $$('[data-dots-chart]').forEach(function (body) {
        body.innerHTML = dotsChart(unit, body.getAttribute('data-dots-chart')).map(function (r) {
          return '<tr><th scope="row">' + r.bw + '</th>' + r.totals.map(function (t) { return '<td>' + t + '</td>'; }).join('') + '</tr>';
        }).join('');
      });
    }
    return {
      unitChanged: drawChart,
      render: function (unit) {
        modeSync();
        var sex = radioVal('sex') === 'female' ? 'female' : 'male';
        var bw = read('bw', 20, 400);
        var total;
        if (radioVal('mode') === 'lifts') {
          var s = read('sq', 0, 1500), b = read('bp', 0, 1500), d = read('dl', 0, 1500);
          total = (s === null || b === null || d === null) ? null : (isNaN(s) || isNaN(b) || isNaN(d)) ? NaN : s + b + d;
        } else total = read('tot', 0, 4000);
        if (bw === null || total === null) return out(wait('Enter your bodyweight and total to see your DOTS.'));
        if (isNaN(bw) || isNaN(total)) return out(warn('Check the numbers: use digits only, with a point or a comma for decimals.'));
        if (!(total > 0)) return out(wait('Enter a total above zero.'));
        var bwKg = toKg(bw, unit), totKg = toKg(total, unit);
        var score = dotsScore(totKg, bwKg, sex);
        var shown = Math.round(score * 10) / 10;
        var next = Math.floor(shown / 10) * 10 + 10;
        var needKg = totalForDots(next, bwKg, sex, unit);
        var need = toDisp(needKg, unit), more = need - total;
        var clamp = bwKg < 40 ? 'Bodyweight under 40 kg is scored as 40 kg, the lowest the formula covers.'
          : bwKg > (sex === 'female' ? 150 : 210) ? 'Bodyweight over ' + (sex === 'female' ? 150 : 210) + ' kg is scored as ' + (sex === 'female' ? 150 : 210) + ' kg, the highest the formula covers.' : '';
        out('<p class="tl-k">Your DOTS</p><p class="tl-big">' + fmt(shown, 1) + '</p>' +
          '<dl class="tl-facts"><div><dt>Total</dt><dd>' + fmt(total, 1) + ' ' + unit + '</dd></div><div><dt>Bodyweight</dt><dd>' + fmt(bw, 1) + ' ' + unit + '</dd></div></dl>' +
          '<p class="tl-next"><strong>Next round number: ' + next + '.</strong> At this bodyweight that is a total of ' + fmt(need, 1) + ' ' + unit + ', which is ' + fmt(more, 1) + ' ' + unit + ' more than you have now.</p>' +
          (clamp ? '<p class="tl-note">' + esc(clamp) + '</p>' : ''));
      }
    };
  }

  /* ----- RPE / e1RM ----- */
  var RPE_COLS = [10, 9.5, 9, 8.5, 8, 7.5, 7], REP_ROWS = [1, 2, 3, 4, 5, 6, 8, 10];
  var ROUND_OPTS = { kg: [2.5, 1.25, 1, 0.5], lbs: [5, 2.5, 1] };
  function rpePage() {
    function fillRound(unit) {
      var sel = document.getElementById('rnd'), opts = ROUND_OPTS[unit];
      sel.innerHTML = opts.map(function (o) { return '<option value="' + o + '">' + o + ' ' + unit + '</option>'; }).join('');
      sel.value = String(opts[0]);
    }
    return {
      unitChanged: fillRound,
      render: function (unit) {
        var w = read('w', 1, 1500), r = read('reps', 1, 30), rpe = Number(document.getElementById('rpe').value);
        if (w === null || r === null) return out(wait('Enter the weight and reps of a hard set to see your estimated max.'));
        if (isNaN(w) || isNaN(r) || r !== Math.floor(r)) return out(warn('Check the numbers: weight in digits, reps as a whole number from 1 to 30.'));
        var wKg = toKg(w, unit);
        var e1 = calcE1RM(wKg, r, rpe);
        var step = Number(document.getElementById('rnd').value) || ROUND_OPTS[unit][0];
        var stepKg = toKg(step, unit);
        var head = '<p class="tl-k">Estimated 1RM</p><p class="tl-big">' + fmt(toDisp(e1, unit), 1) + ' <span class="tl-unit">' + unit + '</span></p>' +
          '<p class="tl-sub">' + fmt(w, 1) + ' ' + unit + ' for ' + r + ' at RPE ' + fmt(rpe, 1) + (e1 > 0 ? ', which is ' + Math.round(wKg / e1 * 100) + '% of that max' : '') + '.</p>';
        var notes = '';
        if (r > 10) notes += '<p class="tl-note">Reps past 10 count for less each, and no set counts as more than 12 reps.</p>';
        var rows = REP_ROWS.map(function (n) {
          return '<tr><th scope="row">' + n + '</th>' + RPE_COLS.map(function (p) {
            return '<td>' + fmt(toDisp(weightForTarget(e1, n, p, stepKg), unit), 2) + '</td>';
          }).join('') + '</tr>';
        }).join('');
        var table = '<div class="tl-tablewrap" tabindex="0" role="region" aria-label="Loads for reps at each RPE"><table class="tl-table"><caption class="tl-cap">Loads in ' + unit + ', rounded to ' + fmt(step, 2) + ' ' + unit + '</caption>' +
          '<thead><tr><th scope="col">Reps</th>' + RPE_COLS.map(function (p) { return '<th scope="col">@' + fmt(p, 1) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
        out(head + notes + table);
      }
    };
  }

  /* ----- Plates ----- */
  function barSvg(plates, unit, collars) {
    var look = PLATE_LOOK[unit], mid = 50, gap = 1.6, x = 31, list = [];
    plates.forEach(function (p) { if (look[p]) { list.push({ p: p, x: x }); x += look[p][2] + gap; } });
    var collarX = (list.length ? x : 31) + 0.4, end = collarX + 7 + 16, W = end + 1;
    var body = list.map(function (o) {
      var l = look[o.p], h = l[1] * 0.92, w = l[2], y = mid - h / 2;
      return '<rect x="' + o.x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w + '" height="' + h.toFixed(1) + '" rx="2.2" fill="' + l[0] + '" stroke="rgba(128,128,136,' + (l[0] === '#2b2b30' ? '0.5' : '0.35') + ')" stroke-width="0.9"/>' +
        '<rect x="' + (o.x + w * 0.6).toFixed(1) + '" y="' + (y + 3).toFixed(1) + '" width="' + (w * 0.22).toFixed(1) + '" height="' + (h - 6).toFixed(1) + '" rx="1" fill="#fff" opacity="0.16"/>';
    }).join('');
    var collar = collars ? '<rect x="' + collarX.toFixed(1) + '" y="' + (mid - 10) + '" width="7" height="20" rx="1.8" fill="#d4d7dd" stroke="rgba(128,128,136,0.45)" stroke-width="0.8"/>' : '';
    return '<svg class="tl-bar" viewBox="0 0 ' + W.toFixed(1) + ' 100" preserveAspectRatio="xMinYMid meet" aria-hidden="true" focusable="false">' +
      '<rect x="0" y="' + (mid - 3.4) + '" width="26" height="6.8" rx="1.6" fill="#5d616a"/>' +
      '<rect x="23" y="' + (mid - 13) + '" width="7" height="26" rx="1.8" fill="#8e949e"/>' +
      '<rect x="30" y="' + (mid - 5.6) + '" width="' + (end - 30).toFixed(1) + '" height="11.2" rx="2.4" fill="#a3a9b3"/>' + body + collar + '</svg>';
  }
  function chips(plates, unit) {
    if (!plates.length) return '<span class="tl-chip is-bar">Just the bar</span>';
    var groups = [];
    plates.forEach(function (p) { var g = groups[groups.length - 1]; if (g && g.p === p) g.n++; else groups.push({ p: p, n: 1 }); });
    return groups.map(function (g) {
      var c = PLATE_LOOK[unit][g.p] ? PLATE_LOOK[unit][g.p][0] : '#9aa0aa';
      return '<span class="tl-chip" style="--pc:' + c + '">' + (g.n > 1 ? '<i>' + g.n + ' &times;</i> ' : '') + g.p + ' ' + unit + '</span>';
    }).join('');
  }
  function platesPage() {
    var have = { kg: PLATE_SIZES.kg.slice(), lbs: PLATE_SIZES.lbs.slice() };
    try { var sv = JSON.parse(store.get('powa-tools-plates') || '{}'); ['kg', 'lbs'].forEach(function (u) { if (Array.isArray(sv[u])) { var f = PLATE_SIZES[u].filter(function (p) { return sv[u].indexOf(p) >= 0; }); if (f.length) have[u] = f; } }); } catch (e) { /* ignore */ }
    var cur = 'kg';
    function drawPlateButtons(unit) {
      var box = $('[data-plates]');
      box.innerHTML = PLATE_SIZES[unit].map(function (p) {
        var on = have[unit].indexOf(p) >= 0;
        return '<button type="button" class="tl-plate" data-p="' + p + '" aria-pressed="' + on + '" style="--pc:' + PLATE_LOOK[unit][p][0] + '"><span>' + p + '</span></button>';
      }).join('');
    }
    function fillBars(unit) {
      var sel = document.getElementById('bar'), prev = sel.value;
      sel.innerHTML = BARS[unit].map(function (b) { return '<option value="' + b + '">' + b + ' ' + unit + '</option>'; }).join('');
      sel.value = BARS[unit].indexOf(Number(prev)) >= 0 ? prev : String(BARS[unit][0]);
    }
    $('[data-plates]').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.tl-plate') : null;
      if (!b) return;
      var p = Number(b.getAttribute('data-p')), i = have[cur].indexOf(p);
      if (i >= 0) { if (have[cur].length > 1) have[cur].splice(i, 1); } else have[cur].push(p);
      store.set('powa-tools-plates', JSON.stringify(have));
      drawPlateButtons(cur);
      $('[data-plates] [data-p="' + p + '"]').focus();
      document.querySelector('.tl-in').dispatchEvent(new Event('input', { bubbles: true }));
    });
    return {
      unitChanged: function (unit) { cur = unit; drawPlateButtons(unit); fillBars(unit); },
      render: function (unit) {
        cur = unit;
        var t = read('target', 1, 3000);
        if (t === null) return out(wait('Enter the weight you want on the bar.'));
        if (isNaN(t)) return out(warn('Check the number: use digits only, with a point or a comma for decimals.'));
        var bar = Number(document.getElementById('bar').value) || BARS[unit][0];
        var collarsOn = document.getElementById('collars').checked;
        var collarEach = collarsOn ? (unit === 'lbs' ? COLLAR_KG / KG_PER_LB : COLLAR_KG) : 0;
        var r = plateLoad(t, unit, bar, have[unit], collarEach);
        if (r.error === 'below') return out(warn('That is under the ' + (collarsOn ? 'bar and collars' : 'bar') + ': ' + fmt(r.floor, 1) + ' ' + unit + '.'));
        var use = r, msg = '';
        if (r.error === 'short') {
          var lo = r.below, hi = r.above;
          var dLo = t - lo.total, dHi = hi ? hi.total - t : Infinity;
          use = dHi < dLo ? hi : lo;
          msg = '<p class="tl-warn" role="status">These plates cannot make exactly ' + fmt(t, 2) + ' ' + unit + '. The closest you can load is <strong>' + fmt(use.total, 2) + ' ' + unit + '</strong>, ' + fmt(Math.abs(use.total - t), 2) + ' ' + unit + (use === lo ? ' under' : ' over') + '.' +
            (hi && use === lo ? ' The next load up is ' + fmt(hi.total, 2) + ' ' + unit + '.' : '') + (use === hi ? ' The next load down is ' + fmt(lo.total, 2) + ' ' + unit + '.' : '') + '</p>';
        }
        var total = r.error === 'short' ? use.total : t;
        var plates = r.error === 'short' ? use.plates : r.plates;
        out('<p class="tl-k">Each side</p><div class="tl-chips">' + chips(plates, unit) + '</div>' + barSvg(plates, unit, collarsOn) +
          '<dl class="tl-facts"><div><dt>Total loaded</dt><dd>' + fmt(total, 2) + ' ' + unit + '</dd></div><div><dt>Bar' + (collarsOn ? ' and collars' : '') + '</dt><dd>' + fmt(bar, 1) + ' ' + unit + (collarsOn ? ' + 2 &times; ' + fmt(collarEach, 1) : '') + '</dd></div></dl>' + msg);
      }
    };
  }

  /* ----- Attempts ----- */
  function attemptsPage() {
    return {
      render: function (unit) {
        var strat = STRATEGIES[radioVal('strat')] || STRATEGIES.standard;
        var lifts = [['sq', 'Squat'], ['bp', 'Bench'], ['dl', 'Deadlift']], rows = '', any = false, bad = false, totO = 0, totT = 0, all3 = true;
        lifts.forEach(function (L) {
          var v = read(L[0], 1, 1500);
          if (isNaN(v)) { bad = true; return; }
          if (v === null) { all3 = false; return; }
          any = true;
          var m = meetAttempts(toKg(v, unit), 0, strat.pcts, unit);
          var a = m.attempts.map(function (k) { return toDisp(k, unit); });
          totO += a[0]; totT += a[2];
          rows += '<tr><th scope="row">' + L[1] + '<span class="tl-sub2">max ' + fmt(v, 1) + '</span></th>' + a.map(function (x, i) { return '<td>' + fmt(x, 1) + '<span class="tl-sub2">' + Math.round(strat.pcts[i] * 1000) / 10 + '%</span></td>'; }).join('') + '</tr>';
        });
        if (bad) return out(warn('Check the numbers: use digits only, with a point or a comma for decimals.'));
        if (!any) return out(wait('Enter a recent heavy single or an estimated max for at least one lift.'));
        var sum = all3 ? '<dl class="tl-facts"><div><dt>Openers</dt><dd>' + fmt(totO, 1) + ' ' + unit + '</dd></div><div><dt>If every third goes in</dt><dd>' + fmt(totT, 1) + ' ' + unit + '</dd></div></dl>' : '';
        out('<p class="tl-k">' + esc(strat.label) + ' attempts, in ' + unit + '</p>' +
          '<div class="tl-tablewrap" tabindex="0" role="region" aria-label="Suggested attempts"><table class="tl-table tl-att"><caption class="tl-cap">Suggested attempts, in ' + unit + ', as a percentage of the max you entered</caption><thead><tr><th scope="col">Lift</th><th scope="col">Opener</th><th scope="col">Second</th><th scope="col">Third</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          sum + '<p class="tl-note">A starting point, not a prediction. Change it with how the warm-ups moved, the day and your coach.</p>');
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
