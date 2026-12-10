/* program-shelf.js (9 Dec 2026): the programs a lifter who trains alone can start, and the checker every
   program handed to a lifter goes through.

   The owner, after a generated day gave him 8 sets of deadlifts: "if you are incapable of understanding
   powerlifting and how to make programs, you need to find a better solution than coming up with random numbers."
   So the app no longer composes a lifter's program from formulas. It offers a short shelf of FIXED programs,
   written out below week by week, day by day, set by set (sets, reps, target RPE; never kilos). The only thing
   calculated is the load on the bar: the lifter's own recent max through the RPE chart the app already uses
   (the same arithmetic as the shared library's weightForTarget), rounded to the gym's plates, never under the
   empty bar and never over the max.

   These are an AI's reading of mainstream powerlifting practice, not a coach's sign-off: docs/program-rules.md
   says how to change a limit (LIMITS below) or a program (SHELF below).

   Pure: no DOM, no Store. Loaded by athlete.html, coach-preview/desk/programs.html (solo), tests.html and
   test/run-unit-tests.js; the shared library loads it on demand (ensureProgramShelf) where a page does not.
   window.PowaShelf = { LIMITS, SHELF, list, get, build, checkProgram, patternOf, pctOf, loadKg, weekTable, ... } */
(function (root) {
  'use strict';

  /* ================= THE LIMITS: every number the checker holds a program to ================= */
  var LIMITS = {
    // Working sets of one movement pattern in ONE session (any experience). A heavy deadlift day of a top set,
    // three back-offs and three RDLs is 7 hinge sets: over 5, refused.
    perDay: { squat: 7, bench: 7, hinge: 5, ohp: 4, row: 6 },
    // Working sets of one pattern in one WEEK, by experience.
    perWeek: {
      beginner:     { squat: 12, bench: 12, hinge: 6,  ohp: 6, row: 12 },
      intermediate: { squat: 16, bench: 20, hinge: 8,  ohp: 8, row: 15 },
      advanced:     { squat: 18, bench: 22, hinge: 10, ohp: 9, row: 18 }
    },
    // Days a week each main lift may appear on (any variant). A sanity ceiling; the shelf itself stays at
    // squat 2-3, bench 2-4, deadlift 1-2 (SHELF_FREQ, checked by the unit tests).
    freqMax: { squat: 4, bench: 6, deadlift: 3 },
    sessionSets: { beginner: 14, intermediate: 18, advanced: 20 },   // all sets in one session
    sessionExercises: 5,                                             // exercises in one session
    rpeMin: 6,                 // the app's scale starts at 6 (calcE1RM reads anything lower as 6)
    rpeMax: 9,                 // never above 9 outside a test or meet set (set.test)
    rpeMaxTest: 10,
    rpeTolerance: 1,           // a set's RPE against its load by the app's formula: within 1 RPE (or one plate step)
    maxWeeksWithoutDeload: 5,  // a lighter week (deload or taper) at least every 6th week; a test week counts
    deloadMaxRpe: 8,           // no set in a lighter week above RPE 8
    weekJump: { rpe: 1, loadPct: 0.075, sets: 4 },  // week to week: top RPE +1, top load +7.5% of the max, +4 sets a pattern
    // REV-L05: one main-lift set on its own. Reps 1 to 30; a set of 8 or more is never past RPE 9 or 85% of the max;
    // a % of the max from 30 to 105; a set the app's own RPE chart can't place (reps plus reps in reserve past 21,
    // where the chart would go under 30%) or a % no lifter can do for those reps (over the chart's RPE 10 for
    // them, within the tolerance) is refused.
    set: { repsMin: 1, repsMax: 30, hardReps: 8, hardRpe: 9, hardPct: 0.85, pctMin: 30, pctMax: 105, chartMax: 21 }
  };
  // The shelf's own frequencies (mainstream practice), days a week per main lift.
  var SHELF_FREQ = { squat: [2, 3], bench: [2, 4], deadlift: [1, 2] };
  var LEVELS = ['beginner', 'intermediate', 'advanced'];
  var MAIN = ['squat', 'bench', 'deadlift'];
  // Mirrors the shared library's VARIANTS (a unit test keeps them equal).
  var MULT = {
    squat: { Competition: 1.0, Paused: 1.07, Tempo: 1.12, Pin: 1.08 },
    bench: { Competition: 1.0, Paused: 1.06, 'Close Grip': 1.09, 'Pin Press': 1.08, Incline: 1.12 },
    deadlift: { Competition: 1.0, Paused: 1.07, Deficit: 1.06, RDL: 1.10 }
  };
  function multOf(lift, variant) { var m = MULT[lift] && MULT[lift][variant || 'Competition']; return m > 0 ? m : 1; }

  /* ================= patterns: what an exercise loads ================= */
  // squat | bench | hinge | ohp | row | other. The main lifts by their lift; anything else by its name. An exercise
  // the table doesn't know is 'other': it counts toward the session's totals only.
  var PATTERN_BY_NAME = [
    ['hinge', /deadlift|\brdl\b|good ?morning|hip thrust|back ext|hyperext|pull.?through/i],
    ['squat', /squat|lunge|leg press|step.?up/i],
    ['ohp', /overhead|military|shoulder press|push press|\bohp\b/i],
    ['bench', /bench|push.?ups?\b|\bdips?\b|chest press|floor press/i],
    ['row', /\brows?\b|pull.?ups?\b|chin.?ups?\b|pull.?downs?\b/i]
  ];
  function patternOf(ex) {
    if (!ex) return 'other';
    if (ex.lift === 'squat') return 'squat';
    if (ex.lift === 'bench') return 'bench';
    if (ex.lift === 'deadlift') return 'hinge';
    var n = String(ex.exerciseName || ex.name || '');
    for (var i = 0; i < PATTERN_BY_NAME.length; i++) if (PATTERN_BY_NAME[i][1].test(n)) return PATTERN_BY_NAME[i][0];
    return 'other';
  }

  /* ================= the RPE chart (the shared library's weightForTarget / calcE1RM) ================= */
  function pctOf(reps, rpe) {
    var r = Number(reps) || 0, e = Number(rpe) || 0;
    if (!r || !e) return 0;
    return Math.max(0.4, 1 - ((r - 1) + (10 - e)) * 0.0333);
  }
  // The load for reps @ rpe from a competition max e1 (kg): rounded to the plate step, never over the max of this
  // variation, never under the bar. 0 when there is no max (work up to the RPE) or the max is under the bar.
  function loadKg(e1, lift, variant, reps, rpe, stepKg, barKg) {
    if (!(e1 > 0)) return 0;
    var step = stepKg > 0 ? stepKg : 2.5, bar = barKg > 0 ? barKg : 20;
    var e = e1 / multOf(lift, variant);
    if (e < bar) return 0;
    var kg = Math.round(e * pctOf(reps, rpe) / step) * step;
    var cap = Math.floor(e / step + 1e-9) * step;
    if (kg > cap) kg = cap;
    if (Math.round(kg * 1000) / 1000 > e + 1e-9) kg -= step;   // stored to the gram: never a gram over the max
    if (kg < bar) kg = bar;
    return Math.round(kg * 1000) / 1000;
  }

  /* ================= THE SHELF ================= */
  // Exercises. Main lifts and their variations take a load from the lifter's max; accessories are RPE only
  // (machines, dumbbells and cables differ too much between gyms to guess a number).
  var EX = {
    SQ:   { lift: 'squat', variant: 'Competition' },
    PSQ:  { lift: 'squat', variant: 'Paused', note: 'Pause 2 s at the bottom' },
    BP:   { lift: 'bench', variant: 'Competition' },
    CGB:  { lift: 'bench', variant: 'Close Grip' },
    DL:   { lift: 'deadlift', variant: 'Competition' },
    RDL:  { lift: 'deadlift', variant: 'RDL' },
    OHP:  { lift: 'push', name: 'Overhead Press' },
    ROW:  { lift: 'pull', name: 'Barbell Row' },
    LAT:  { lift: 'pull', name: 'Lat Pulldown' },
    CROW: { lift: 'pull', name: 'Cable Row' },
    CURL: { lift: 'legs', name: 'Leg Curls' },
    TRI:  { lift: 'push', name: 'Tricep Pushdown' }
  };
  // A cell: sets x reps @ RPE, groups joined by " + " (a top set then back-offs). "!" after the RPE marks a test or
  // meet attempt (the only sets allowed past RPE 9). "-" = not done that week.
  // A line marked top: true names its first group "Top set" and its second "Back-off sets".

  // ---- First 8 weeks: new to the barbell or to RPE. Three full-body days, sets of 5, effort climbing slowly.
  var N_K = ['Build', 'Build', 'Build', 'Build', 'Lighter', 'Build', 'Build', 'Build'];
  var N_SQ = ['3x5@6', '3x5@6.5', '3x5@7', '3x5@7.5', '2x5@6', '3x5@7.5', '3x5@8', '3x5@8.5'];
  var N_SQ2 = ['2x5@6', '2x5@6.5', '2x5@7', '2x5@7.5', '1x5@6', '2x5@7.5', '2x5@8', '2x5@8.5'];
  var N_ACC8 = ['3x8@7', '3x8@7', '3x8@7.5', '3x8@7.5', '2x8@6', '3x8@7.5', '3x8@8', '3x8@8'];
  var N_ACC10 = ['3x10@7', '3x10@7', '3x10@7.5', '3x10@7.5', '2x10@6', '3x10@7.5', '3x10@8', '3x10@8'];

  // ---- Strength base: a top set and back-offs, fives then triples, a lighter week every 4th.
  var B_K = ['Build', 'Build', 'Build', 'Lighter', 'Build', 'Build', 'Build', 'Build', 'Lighter'];
  var B_TOP = ['1x5@7 + 3x5@6', '1x5@7.5 + 3x5@6.5', '1x5@8 + 3x5@7', '2x5@6', '1x4@7.5 + 3x4@6.5', '1x3@8 + 3x3@7', '1x3@8.5 + 3x3@7.5', '1x2@9 + 3x3@7.5', '2x3@6'];
  var B_TOPD = ['1x5@7 + 2x5@6', '1x5@7.5 + 2x5@6.5', '1x5@8 + 2x5@7', '2x5@6', '1x4@7.5 + 2x4@6.5', '1x3@8 + 2x3@7', '1x3@8.5 + 2x3@7.5', '1x2@9 + 2x3@7.5', '2x3@6'];
  var B_BV = ['3x6@6.5', '3x6@7', '3x6@7.5', '2x6@6', '3x5@7', '3x5@7.5', '3x4@8', '3x4@8', '2x4@6'];
  var B_PSQ = ['3x4@6.5', '3x4@7', '3x4@7.5', '2x4@6', '3x3@7', '3x3@7.5', '3x3@8', '3x3@8', '2x3@6'];
  var B_CGB = ['3x6@7', '3x6@7', '3x6@7.5', '2x6@6', '3x5@7.5', '3x5@7.5', '3x5@8', '3x5@8', '2x5@6'];
  var B_RDL = ['3x8@7', '3x8@7', '3x8@7.5', '2x8@6', '3x6@7.5', '3x6@7.5', '3x6@8', '3x6@8', '2x6@6'];
  var B_ACC8 = ['3x8@7', '3x8@7', '3x8@7.5', '2x8@6', '3x8@7.5', '3x8@7.5', '3x8@8', '3x8@8', '2x8@6'];
  var B_ACC10 = ['3x10@7', '3x10@7', '3x10@7.5', '2x10@6', '3x10@7.5', '3x10@7.5', '3x10@8', '3x10@8', '2x10@6'];

  // ---- Build muscle: more sets of 6 to 8, five weeks then a lighter one.
  var V_K = ['Build', 'Build', 'Build', 'Build', 'Build', 'Lighter'];
  var V_MAIN = ['4x8@6.5', '4x8@7', '4x8@7.5', '4x6@7.5', '4x6@8', '2x6@6'];
  var V_DL = ['3x6@6.5', '3x6@7', '3x6@7.5', '3x5@7.5', '3x5@8', '2x5@6'];
  var V_PSQ = ['3x6@6.5', '3x6@7', '3x6@7', '3x5@7.5', '3x5@7.5', '2x5@6'];
  var V_RDL = ['3x10@7', '3x10@7', '3x10@7.5', '3x8@7.5', '3x8@8', '2x8@6'];
  var V_ACC10 = ['3x10@7', '3x10@7.5', '3x10@8', '3x10@8', '3x10@8', '2x10@6'];
  var V_ACC12 = ['3x12@7', '3x12@7.5', '3x12@8', '3x10@8', '3x10@8', '2x10@6'];
  var V_ROW4 = ['4x10@7', '4x10@7.5', '4x10@8', '4x10@8', '4x10@8', '2x10@6'];

  // ---- Peak for a meet or a test: triples, doubles, a heavy single, a lighter week, then the day.
  var P_K = ['Heavy', 'Heavy', 'Heavy', 'Peak', 'Taper', 'Test'];
  var P_TOP = ['1x3@8 + 3x3@7', '1x3@8.5 + 3x3@7.5', '1x2@8.5 + 3x2@7.5', '1x1@9 + 2x2@7.5', '1x1@8 + 2x2@6.5', '-'];
  var P_TOPD = ['1x3@8 + 2x3@7', '1x3@8.5 + 2x3@7.5', '1x2@8.5 + 2x2@7.5', '1x1@9 + 2x2@7.5', '1x1@8 + 1x2@6.5', '-'];
  var P_BV = ['3x4@7', '3x4@7.5', '3x3@7.5', '2x3@7.5', '2x3@6', '-'];
  var P_SQ2 = ['3x3@7', '3x3@7.5', '3x2@7.5', '2x2@7.5', '2x2@6', '-'];
  var P_ACC = ['3x8@7', '3x8@7', '3x8@7', '2x8@7', '1x8@6', '-'];
  var ATTEMPTS = '1x1@7! + 1x1@8.5! + 1x1@9.5!';
  var P_TEST_WEEK = [
    { name: 'Openers', lines: [['SQ', '1x1@7'], ['BP', '1x1@7']] },
    { name: 'Meet or test day', lines: [['SQ', ATTEMPTS], ['BP', ATTEMPTS], ['DL', ATTEMPTS]] }
  ];

  var SHELF = [
    { id: 'first8', name: 'First 8 weeks', levels: ['beginner'], simpleEffort: true,
      for: 'New to the barbell, or new to RPE', how: 'Three full-body days. Sets of 5 that get a little harder each week, with a lighter week in the middle.',
      kinds: N_K,
      versions: {
        3: [
          { name: 'Squat and bench', lines: [['SQ', N_SQ], ['BP', N_SQ], ['ROW', N_ACC8]] },
          { name: 'Squat and deadlift', lines: [['SQ', N_SQ2], ['DL', N_SQ2], ['OHP', N_ACC8], ['LAT', N_ACC10]] },
          { name: 'Squat and bench', lines: [['SQ', N_SQ], ['BP', N_SQ], ['CROW', N_ACC10]] }
        ]
      } },
    { id: 'base', name: 'Strength base', levels: ['beginner', 'intermediate'],
      for: 'A year or more of lifting', how: 'A heavy set, then lighter sets. Fives, then triples, with a lighter week every fourth.',
      kinds: B_K,
      versions: {
        3: [
          { name: 'Squat and bench', lines: [['SQ', B_TOP, 1], ['BP', B_BV], ['ROW', B_ACC8]] },
          { name: 'Deadlift and bench', lines: [['DL', B_TOPD, 1], ['BP', B_TOP, 1], ['LAT', B_ACC10]] },
          { name: 'Squat and bench', lines: [['PSQ', B_PSQ], ['CGB', B_CGB], ['OHP', B_ACC8], ['CROW', B_ACC10]] }
        ],
        4: [
          { name: 'Squat', lines: [['SQ', B_TOP, 1], ['RDL', B_RDL], ['ROW', B_ACC8]] },
          { name: 'Bench', lines: [['BP', B_TOP, 1], ['OHP', B_ACC8], ['LAT', B_ACC10]] },
          { name: 'Deadlift', lines: [['DL', B_TOPD, 1], ['CGB', B_CGB], ['CROW', B_ACC10]] },
          { name: 'Squat and bench', lines: [['PSQ', B_PSQ], ['BP', B_BV], ['LAT', B_ACC10]] }
        ]
      } },
    { id: 'volume', name: 'Build muscle', levels: ['intermediate', 'advanced'],
      for: 'More size and work capacity', how: 'More sets of 6 to 8 at a moderate effort. Five weeks, then a lighter one.',
      kinds: V_K,
      versions: {
        3: [
          { name: 'Squat and bench', lines: [['SQ', V_MAIN], ['BP', V_MAIN], ['LAT', V_ACC12]] },
          { name: 'Deadlift', lines: [['DL', V_DL], ['OHP', V_ACC10], ['ROW', V_ACC10], ['CURL', V_ACC12]] },
          { name: 'Squat and bench', lines: [['PSQ', V_PSQ], ['BP', V_MAIN], ['RDL', V_RDL], ['CROW', V_ACC12]] }
        ],
        4: [
          { name: 'Squat', lines: [['SQ', V_MAIN], ['RDL', V_RDL], ['CURL', V_ACC12]] },
          { name: 'Bench', lines: [['BP', V_MAIN], ['ROW', V_ROW4], ['OHP', V_ACC10]] },
          { name: 'Deadlift and squat', lines: [['DL', V_DL], ['PSQ', V_PSQ], ['CURL', V_ACC12]] },
          { name: 'Bench', lines: [['CGB', V_MAIN], ['LAT', V_ACC12], ['CROW', V_ACC12], ['TRI', V_ACC12]] }
        ]
      } },
    { id: 'peak', name: 'Peak for a meet or test', levels: ['intermediate', 'advanced'], endsOnTest: true,
      for: 'A meet or a max test', how: 'Triples, doubles, then a heavy single. A lighter week, then openers and the day itself.',
      kinds: P_K,
      versions: {
        3: [
          { name: 'Squat and bench', lines: [['SQ', P_TOP, 1], ['BP', P_BV], ['ROW', P_ACC]] },
          { name: 'Deadlift and bench', lines: [['DL', P_TOPD, 1], ['BP', P_TOP, 1], ['LAT', P_ACC]] },
          { name: 'Squat and bench', lines: [['SQ', P_SQ2], ['CGB', P_BV], ['CROW', P_ACC]] }
        ],
        4: [
          { name: 'Squat', lines: [['SQ', P_TOP, 1], ['BP', P_BV], ['ROW', P_ACC]] },
          { name: 'Bench', lines: [['BP', P_TOP, 1], ['LAT', P_ACC]] },
          { name: 'Deadlift', lines: [['DL', P_TOPD, 1], ['CGB', P_BV], ['CROW', P_ACC]] },
          { name: 'Squat and bench', lines: [['PSQ', P_SQ2], ['BP', P_SQ2]] }
        ]
      },
      weekDays: { 5: P_TEST_WEEK } }
  ];

  function get(id) { for (var i = 0; i < SHELF.length; i++) if (SHELF[i].id === id) return SHELF[i]; return null; }
  function daysOf(p) { return Object.keys(p.versions).map(Number).sort(function (a, b) { return a - b; }); }
  function list() {
    return SHELF.map(function (p) {
      return { id: p.id, name: p.name, for: p.for, how: p.how, weeks: p.kinds.length, days: daysOf(p), levels: p.levels.slice(), endsOnTest: !!p.endsOnTest };
    });
  }

  // "1x5@7 + 3x5@6" → [{ n, reps, rpe, test }]
  function parseCell(cell) {
    var s = String(cell == null ? '-' : cell).trim();
    if (!s || s === '-') return [];
    return s.split('+').map(function (g) {
      var m = g.trim().match(/^(\d+)x(\d+)@(\d+(?:\.\d+)?)(!?)$/);
      if (!m) throw new Error('program-shelf: bad cell "' + cell + '"');
      return { n: +m[1], reps: +m[2], rpe: +m[3], test: m[4] === '!' };
    });
  }

  // The week-by-week days of one version, as [{ kind, deload, test, days: [{ name, lines: [[key, cell, top]] }] }].
  function weeksOf(p, days) {
    var ver = p.versions[days] || p.versions[daysOf(p)[daysOf(p).length - 1]];
    return p.kinds.map(function (kind, w) {
      var custom = p.weekDays && p.weekDays[w];
      var dd = custom ? custom.map(function (d) { return { name: d.name, lines: d.lines.map(function (l) { return [l[0], l[1], 0]; }) }; })
        : ver.map(function (d) { return { name: d.name, lines: d.lines.map(function (l) { return [l[0], l[1][w], l[2] || 0]; }) }; });
      return { kind: kind, deload: kind === 'Lighter' || kind === 'Taper', test: kind === 'Test', days: dd };
    });
  }

  /* ================= build: a shelf program with loads, in the app's program shape =================
     opts = { days, e1rms: { squat, bench, deadlift } (kg, competition max; a missing one = blank loads),
              stepKg (the gym's smallest jump, kg), barKg, uid?: (prefix) => id, athleteId?, coachId? }
     → { id, name, shelf, weeks: [{ id, number, kind, deload?, test?, days: [{ id, name, exercises: [...] }] }], blank: [lifts] } */
  var _n = 0;
  function defUid(p) { _n++; return (p || 'id') + '-' + Date.now().toString(36) + '-' + _n.toString(36); }
  function build(id, opts) {
    opts = opts || {};
    var p = get(id);
    if (!p) return null;
    var days = daysOf(p).indexOf(Number(opts.days)) >= 0 ? Number(opts.days) : daysOf(p)[daysOf(p).length - 1];
    var mk = typeof opts.uid === 'function' ? opts.uid : defUid;
    var e1 = opts.e1rms || {};
    var step = opts.stepKg > 0 ? opts.stepKg : 2.5, bar = opts.barKg > 0 ? opts.barKg : 20;
    var blank = MAIN.filter(function (l) { return !(Number(e1[l]) > 0); });
    var weeks = weeksOf(p, days).map(function (wk, w) {
      var out = { id: mk('wk'), number: w + 1, kind: wk.kind, days: [] };
      if (wk.deload) out.deload = true;
      if (wk.test) out.test = true;
      wk.days.forEach(function (d) {
        var day = { id: mk('day'), name: d.name + (wk.deload ? ' · lighter week' : ''), exercises: [] };
        d.lines.forEach(function (ln) {
          var groups = parseCell(ln[1]);
          if (!groups.length) return;
          var def = EX[ln[0]];
          var main = MAIN.indexOf(def.lift) >= 0;
          var ex = { id: mk('ex'), lift: def.lift, variant: main ? def.variant : '', exerciseName: main ? '' : def.name, note: '', sets: [] };
          var t = 0;
          groups.forEach(function (g, gi) {
            for (var s = 0; s < g.n; s++) {
              var kg = main ? loadKg(Number(e1[def.lift]) || 0, def.lift, def.variant, g.reps, g.rpe, step, bar) : 0;
              var set = { id: mk('set'), weight: kg, reps: g.reps, rpe: g.rpe, tempo: '', completed: false, actualRpe: null, completedAt: null, note: '' };
              if (g.test) {
                set.test = true;
                set.note = ['Opener: fast and easy', 'Second attempt', 'Last attempt: only if the second moved well'][Math.min(2, t++)];
              } else if (s === 0 && ln[2] && groups.length > 1) set.note = gi === 0 ? 'Top set' : 'Back-off sets';
              ex.sets.push(set);
            }
          });
          var first = ex.sets[0];
          var extra = [];
          if (def.note) extra.push(def.note);
          if (wk.deload && !first.note) extra.push('Lighter week: easy, fast reps');
          if (main && !(first.weight > 0)) extra.push('No max yet: work up to the RPE');
          if (extra.length) first.note = (first.note ? first.note + '. ' : '') + extra.join('. ');
          day.exercises.push(ex);
        });
        out.days.push(day);
      });
      return out;
    });
    return { id: mk('prog'), athleteId: opts.athleteId || null, coachId: opts.coachId || null, name: p.name, shelf: p.id, shelfDays: days,
      weeks: weeks, blank: blank };
  }

  /* ================= the checker =================
     checkProgram(program, opts) → [{ code, week, day, msg }] (empty = fine)
     opts = { experience: 'beginner' | 'intermediate' | 'advanced' (default intermediate; 'new' = beginner),
              e1rms?: competition maxes in kg the loads were built from (checks each load against its RPE),
              stepKg?, barKg? } */
  function isDeloadWeek(wk) {
    if (!wk) return false;
    if (wk.deload) return true;
    return (wk.days || []).some(function (d) { return /deload|lighter week|taper/i.test(String(d.name || '')); });
  }
  function isTestWeek(wk) {
    if (!wk) return false;
    if (wk.test || wk.meet) return true;
    return (wk.days || []).some(function (d) { return (d.exercises || []).some(function (e) { return (e.sets || []).some(function (s) { return s && s.test; }); }); });
  }
  // REV-L06: the shape of a program before anything is read from it. → where it is damaged ('Week 2, day 1'), or ''.
  function damagedAt(program) {
    var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
    if (program == null) return '';   // nothing at all: "no weeks" (checkProgramUnsafe)
    if (!isObj(program)) return 'the program itself';
    if (program.weeks == null) return '';
    if (!Array.isArray(program.weeks)) return 'its weeks';
    for (var w = 0; w < program.weeks.length; w++) {
      var wk = program.weeks[w], at = 'Week ' + (w + 1);
      if (!isObj(wk)) return at;
      if (wk.days != null && !Array.isArray(wk.days)) return at + ', its days';
      for (var d = 0; d < (wk.days || []).length; d++) {
        var day = wk.days[d], dat = at + ', day ' + (d + 1);
        if (!isObj(day)) return dat;
        if (day.exercises != null && !Array.isArray(day.exercises)) return dat + ', its exercises';
        for (var e = 0; e < (day.exercises || []).length; e++) {
          var ex = day.exercises[e], eat = dat + ', exercise ' + (e + 1);
          if (!isObj(ex)) return eat;
          if (ex.sets != null && !Array.isArray(ex.sets)) return eat + ', its sets';
          for (var k = 0; k < (ex.sets || []).length; k++) if (!isObj(ex.sets[k])) return eat + ', set ' + (k + 1);
        }
      }
    }
    return '';
  }
  function damaged(where) { return [{ code: 'damaged', week: null, day: null, msg: 'This program\'s data is damaged: ' + where + '.' }]; }
  // Never throws: a malformed program is one problem, 'damaged', saying where.
  function checkProgram(program, opts) {
    var at = damagedAt(program);
    if (at) return damaged(at);
    try { return checkProgramUnsafe(program, opts); } catch (e) { return damaged('somewhere in it (' + String((e && e.message) || e).slice(0, 80) + ')'); }
  }
  function checkProgramUnsafe(program, opts) {
    opts = opts || {};
    var exp = opts.experience === 'new' ? 'beginner' : (LEVELS.indexOf(opts.experience) >= 0 ? opts.experience : 'intermediate');
    var e1 = opts.e1rms || {};
    var step = opts.stepKg > 0 ? opts.stepKg : 2.5, bar = opts.barKg > 0 ? opts.barKg : 20;
    var tol = LIMITS.rpeTolerance;
    var out = [];
    var add = function (code, w, d, msg) { out.push({ code: code, week: w + 1, day: d == null ? null : d + 1, msg: msg }); };
    var weeks = (program && program.weeks) || [];
    if (!weeks.length) { out.push({ code: 'empty', week: null, day: null, msg: 'The program has no weeks.' }); return out; }
    var where = function (w, d) { return 'Week ' + (w + 1) + (d == null ? '' : ', day ' + (d + 1)); };
    // REV-L05: one main-lift set on its own (LIMITS.set). → false when the set can't be read any further.
    var L = LIMITS.set;
    var setChecks = function (ex, s, reps, rpe, w, d) {
      var lift = ex.lift, at = where(w, d) + ': ' + lift + ' ';
      var r = Number(s.reps);
      if (s.reps == null || s.reps === '' || !isFinite(r) || r < L.repsMin || Math.floor(r) !== r) { add('bad-reps', w, d, at + 'set of ' + (s.reps == null || s.reps === '' ? 'no' : String(s.reps).slice(0, 12)) + ' reps (a set is ' + L.repsMin + ' to ' + L.repsMax + ' whole reps).'); return false; }
      if (r > L.repsMax) add('reps-range', w, d, at + 'set of ' + r + ' reps (limit ' + L.repsMax + ').');
      var mult = multOf(lift, ex.variant), max = Number(e1[lift]) || 0, w8 = Number(s.plannedWeight > 0 ? s.plannedWeight : s.weight) || 0;
      var pct = s.pct == null || s.pct === '' ? null : Number(s.pct);
      if (pct != null && !(pct > 0)) { add('bad-set', w, d, at + 'set at ' + String(s.pct).slice(0, 12) + '% of the max.'); pct = null; }
      if (pct != null && (pct < L.pctMin || pct > L.pctMax)) add('pct-range', w, d, at + 'set at ' + pct + '% of the max (' + L.pctMin + ' to ' + L.pctMax + ').');
      // Of the competition max. The empty bar is never too heavy (a light max puts every set on it).
      var share = pct != null ? pct / 100 : (w8 > bar + 0.01 && max > 0 ? w8 * mult / max : null);
      if (r >= L.hardReps && !s.test && (rpe != null && rpe > L.hardRpe || share != null && share > L.hardPct + 1e-9)) add('reps-heavy', w, d, at + r + ' reps at ' + (rpe != null && rpe > L.hardRpe ? 'RPE ' + rpe : Math.round(share * 100) + '% of the max') + ' (a set of ' + L.hardReps + ' or more stays at RPE ' + L.hardRpe + ' and ' + Math.round(L.hardPct * 100) + '% or under).');
      if (rpe != null && (r - 1) + (10 - rpe) > L.chartMax) add('reps-chart', w, d, at + r + ' reps at RPE ' + rpe + ' is past what the RPE chart can place.');
      if (pct != null && rpe == null && pct / 100 > pctOf(r, 10) + 0.0333 * tol + 1e-9) add('pct-reps', w, d, at + r + ' reps at ' + pct + '% can\'t be done (about ' + Math.round(pctOf(r, 10) * 100) + '% is a true max for ' + r + ').');
      return true;
    };

    // Per week: sets per pattern, total sets, each main lift's top intensity (share of its max) and top RPE.
    var stats = weeks.map(function (wk, w) {
      var st = { pat: {}, sets: 0, top: {}, topW: {}, topP: {}, rpe: {}, days: {} };
      var testWeek = isTestWeek(wk);
      (wk.days || []).forEach(function (day, d) {
        var exs = (day.exercises || []).filter(function (e) { return e && (e.sets || []).length; });
        if (!exs.length) return;
        var dayPat = {}, daySets = 0, hasMain = false;
        if (exs.length > LIMITS.sessionExercises) add('exercises', w, d, where(w, d) + ': ' + exs.length + ' exercises in one session (limit ' + LIMITS.sessionExercises + ').');
        exs.forEach(function (ex) {
          var pat = patternOf(ex), main = MAIN.indexOf(ex.lift) >= 0;
          if (main) { hasMain = true; st.days[ex.lift] = (st.days[ex.lift] || 0) + (dayPat['_' + ex.lift] ? 0 : 1); dayPat['_' + ex.lift] = 1; }
          var mult = multOf(ex.lift, ex.variant);
          (ex.sets || []).forEach(function (s) {
            daySets++;
            if (pat !== 'other') dayPat[pat] = (dayPat[pat] || 0) + 1;
            var reps = Number(s.reps) || 0, rpe = s.rpe == null || s.rpe === '' ? null : Number(s.rpe);
            var w8 = Number(s.plannedWeight > 0 ? s.plannedWeight : s.weight) || 0;
            if (rpe != null && !isFinite(rpe)) { add('bad-set', w, d, where(w, d) + ': an RPE that is not a number (' + String(s.rpe).slice(0, 12) + ').'); rpe = null; }
            var rawW = s.plannedWeight > 0 ? s.plannedWeight : s.weight;
            if (rawW != null && rawW !== '' && !(Number(rawW) >= 0)) add('bad-set', w, d, where(w, d) + ': a load that is not a number of kilos (' + String(rawW).slice(0, 12) + ').');
            if (main && setChecks(ex, s, reps, rpe, w, d) === false) reps = 0;   // unreadable reps: nothing reads them below
            if (rpe != null) {
              if (rpe < LIMITS.rpeMin) add('rpe-low', w, d, where(w, d) + ': RPE ' + rpe + ' is under the scale (6 to 10).');
              if (rpe > (s.test || testWeek ? LIMITS.rpeMaxTest : LIMITS.rpeMax)) add('rpe-high', w, d, where(w, d) + ': RPE ' + rpe + (s.test || testWeek ? ' is past 10.' : ' outside a test (limit ' + LIMITS.rpeMax + ').'));
            } else if (main && !(Number(s.pct) > 0)) add('no-effort', w, d, where(w, d) + ': a ' + ex.lift + ' set with no RPE and no %.');
            if (!main) return;
            var max = Number(e1[ex.lift]) || 0, eV = max / mult;
            // How hard the set is, as a share of the competition max: from its load when there is one, else its RPE.
            var inten = null;
            if (w8 > 0 && max > 0) inten = w8 * mult / max;
            else if (Number(s.pct) > 0) inten = Number(s.pct) / 100;
            else if (rpe != null && reps) inten = pctOf(reps, rpe) / mult;
            if (inten != null && !(st.top[ex.lift] >= inten)) st.top[ex.lift] = inten;
            if (!(st.topW[ex.lift] >= w8)) st.topW[ex.lift] = w8;
            var planned = Number(s.pct) > 0 ? Number(s.pct) / 100 : (rpe != null && reps ? pctOf(reps, rpe) / mult : null);   // as written, before plates
            if (planned != null && !(st.topP[ex.lift] >= planned)) st.topP[ex.lift] = planned;
            if (rpe != null && !s.test && !(st.rpe[ex.lift] >= rpe)) st.rpe[ex.lift] = rpe;
            // The label must match the load by the app's own chart.
            // A load over the max is a problem unless the set is a test or an attempt (REV-L05: it was only read with an RPE).
            if (w8 > 0 && max > 0 && w8 > eV + 0.01 && (!(s.test || s.attempt) || rpe != null && reps)) add('over-max', w, d, where(w, d) + ': ' + w8 + ' kg on ' + ex.lift + ' is over the max of ' + Math.round(eV * 10) / 10 + ' kg.');
            if (w8 > 0 && max > 0 && rpe != null && reps) {
              var want = eV * pctOf(reps, rpe);
              var ok = Math.abs(w8 - want) <= Math.max(step, eV * 0.0333 * tol) || (want < bar && w8 <= bar + 0.01);
              if (!ok) add('rpe-load', w, d, where(w, d) + ': ' + reps + ' reps at ' + w8 + ' kg is not RPE ' + rpe + ' (that RPE is about ' + Math.round(want) + ' kg).');
            }
            if (Number(s.pct) > 0 && rpe != null && reps && Math.abs(Number(s.pct) / 100 - pctOf(reps, rpe)) > 0.0333 * tol + 1e-9) {
              add('rpe-pct', w, d, where(w, d) + ': ' + reps + ' reps at ' + s.pct + '% is not RPE ' + rpe + '.');
            }
          });
        });
        if (!hasMain && !/accessor|rest|recovery|mobility|conditioning|cardio/i.test(String(day.name || ''))) add('no-main', w, d, where(w, d) + ': no squat, bench or deadlift in "' + (day.name || 'this session') + '".');
        if (daySets > LIMITS.sessionSets[exp]) add('session-sets', w, d, where(w, d) + ': ' + daySets + ' sets in one session (limit ' + LIMITS.sessionSets[exp] + ').');
        Object.keys(LIMITS.perDay).forEach(function (pat) {
          var n = dayPat[pat] || 0;
          if (n > LIMITS.perDay[pat]) add('day-pattern', w, d, where(w, d) + ': ' + n + ' ' + pat + ' sets in one session (limit ' + LIMITS.perDay[pat] + ').');
          st.pat[pat] = (st.pat[pat] || 0) + n;
        });
        st.sets += daySets;
      });
      Object.keys(LIMITS.perWeek[exp]).forEach(function (pat) {
        if ((st.pat[pat] || 0) > LIMITS.perWeek[exp][pat]) add('week-pattern', w, null, where(w) + ': ' + st.pat[pat] + ' ' + pat + ' sets in the week (limit ' + LIMITS.perWeek[exp][pat] + ' for ' + exp + ').');
      });
      MAIN.forEach(function (l) {
        if ((st.days[l] || 0) > LIMITS.freqMax[l]) add('frequency', w, null, where(w) + ': ' + l + ' on ' + st.days[l] + ' days (limit ' + LIMITS.freqMax[l] + ').');
      });
      return st;
    });

    // Across weeks: lighter weeks, how long between them, and how fast things climb.
    var run = 0, flagged = false, prevWork = -1;
    weeks.forEach(function (wk, w) {
      var deload = isDeloadWeek(wk), test = isTestWeek(wk), st = stats[w];
      if (deload) {
        var pw = w - 1, ps = stats[pw];
        if (ps && ps.sets > 0) {
          if (!(st.sets < ps.sets)) add('deload-sets', w, null, where(w) + ': the lighter week has ' + st.sets + ' sets, not fewer than the ' + ps.sets + ' the week before.');
          MAIN.forEach(function (l) {
            // Lighter as written (reps and RPE), and no heavier on the bar (plates can round two loads to the same one).
            var heavier = st.topW[l] > 0 && ps.topW[l] > 0 && st.topW[l] > ps.topW[l] + 0.01;
            var notLighter = st.topP[l] != null && ps.topP[l] != null && !(st.topP[l] < ps.topP[l] - 1e-9);
            if (heavier || notLighter) add('deload-load', w, null, where(w) + ': the lighter week\'s ' + l + ' is not lighter than the week before.');
          });
        }
        (wk.days || []).forEach(function (day, d) { (day.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { if (Number(s.rpe) > LIMITS.deloadMaxRpe) add('deload-rpe', w, d, where(w, d) + ': RPE ' + s.rpe + ' in a lighter week (limit ' + LIMITS.deloadMaxRpe + ').'); }); }); });
        run = 0;
        return;
      }
      if (test) run = 0;
      else if (st.sets > 0) {
        run++;
        if (run > LIMITS.maxWeeksWithoutDeload && !flagged) { flagged = true; add('no-deload', w, null, where(w) + ': ' + run + ' weeks in a row with no lighter week (limit ' + LIMITS.maxWeeksWithoutDeload + ').'); }
      }
      if (st.sets === 0) return;
      if (prevWork >= 0) {
        var p = stats[prevWork];
        MAIN.forEach(function (l) {
          var slack = Number(e1[l]) > 0 ? step / Number(e1[l]) : 0;   // a plate step of rounding on a light max
          if (st.top[l] != null && p.top[l] != null && st.top[l] - p.top[l] > LIMITS.weekJump.loadPct + slack + 1e-9) add('jump-load', w, null, where(w) + ': the heaviest ' + l + ' jumps ' + Math.round((st.top[l] - p.top[l]) * 100) + '% of the max in a week (limit ' + Math.round(LIMITS.weekJump.loadPct * 1000) / 10 + '%).');
          if (st.rpe[l] != null && p.rpe[l] != null && st.rpe[l] - p.rpe[l] > LIMITS.weekJump.rpe + 1e-9) add('jump-rpe', w, null, where(w) + ': ' + l + ' goes from RPE ' + p.rpe[l] + ' to ' + st.rpe[l] + ' in a week (limit +' + LIMITS.weekJump.rpe + ').');
        });
        Object.keys(LIMITS.perDay).forEach(function (pat) {
          var dn = (st.pat[pat] || 0) - (p.pat[pat] || 0);
          if (!test && dn > LIMITS.weekJump.sets) add('jump-sets', w, null, where(w) + ': ' + dn + ' more ' + pat + ' sets than the week before (limit +' + LIMITS.weekJump.sets + ').');
        });
      }
      prevWork = w;
    });
    return out;
  }

  /* ================= read-outs for the docs and the notes ================= */
  // Sets per pattern per day and per week for one version: [{ week, kind, days: [{ name, pat: {...}, sets }], total: {...} }]
  function weekTable(id, days) {
    var p = get(id); if (!p) return [];
    var prog = build(id, { days: days });
    return prog.weeks.map(function (wk) {
      var total = {};
      var dd = wk.days.map(function (d) {
        var pat = {}, sets = 0;
        d.exercises.forEach(function (e) { var k = patternOf(e); pat[k] = (pat[k] || 0) + e.sets.length; total[k] = (total[k] || 0) + e.sets.length; sets += e.sets.length; });
        return { name: d.name, pat: pat, sets: sets };
      });
      return { week: wk.number, kind: wk.kind, days: dd, total: total };
    });
  }

  var api = { LIMITS: LIMITS, SHELF: SHELF, SHELF_FREQ: SHELF_FREQ, LEVELS: LEVELS, MULT: MULT, EX: EX,
    list: list, get: get, daysOf: daysOf, build: build, parseCell: parseCell, checkProgram: checkProgram,
    patternOf: patternOf, pctOf: pctOf, loadKg: loadKg, multOf: multOf, weekTable: weekTable,
    isDeloadWeek: isDeloadWeek, isTestWeek: isTestWeek,
    NO_PROGRAM: 'Couldn\'t build a sensible program from that. Pick one from the shelf or write your own.' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PowaShelf = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
