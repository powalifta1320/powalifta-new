/* =====================================================================
   meetday.js — the attempt planner and the meet-day board (brief M8, 2026-10-22)

   1. THE ATTEMPT PLANNER (ships on its own). Per lifter and lift: opener, second
      and third from the projected max (recent e1RM, recent singles), the bouncer's
      rule on the opener (bouncerOpener); plans by risk, Safe · Balanced · Bold
      (attemptPlans, 2026-10-27), one pick fills every attempt, and each attempt's odds
      of going (attemptOdds), live as the coach types; the total, the federation's score
      (meetScore: IPF GL or DOTS, named) and the class. The coach edits; the plan rides
      on the lifter's planned meet (meets.attempt_plan) and becomes their meet mode
      (athlete.html getMeetPlan reads MeetDay.lifterPlan). Shown in the viewer's unit.
   2. THE MEET-DAY BOARD. Lifters in lifting order (lift → flight → round, lightest
      bar first, lot breaks a tie), cells planned / declared / changed / good / no
      lift, attempts out, warm-up times from the flight's start, printable attempt
      cards, the lifter's "your next attempt" on their phone, and Finish meet
      (finish_meet_day writes the done meets; best totals and DOTS move only then).
      Local-first: every mark lands in this browser first (localStorage) and goes up
      through an outbox; offline for the whole flight, it reconciles per cell when
      the wifi is back (a result beats a declaration, otherwise the later mark wins,
      the server stamps every write; see localWins, mirrored in SQL).

   Entry points (window):
     openAttemptPlanner(meetId | athleteId)   the planner (a meet, or a lifter's next meet)
     openMeetDayBoard(meetDayId)              the board ('demo-md-1' in ?demo=1)
     renderMeetsScreen(host)                  the desk's Meets screen, drawn into host
     openMeetsScreen()                        the same screen as an overlay (phone, the lifter-page hook)
   Coach hook on a planned meet: MeetDay.plannerLink(meet) → "Plan attempts" (+ "Meet day" on the day).
   Lifter side: MeetDay.lifterPlan(athleteId, todayIso), MeetDay.lifterNextEl(),
   MeetDay.oddsMax(athleteId, lift) + window.attemptOdds (meet mode's minute shows the odds).
   Pure (unit-tested, tests.html "meet day (M8)" and "attempt odds"): MeetDay.pure.
   Attempt odds: the board's declaration and its Safe / Plan / Send carry them too.

   Data: sql/migration-meet-day-2026-10-22.sql through the db.js "MEET DAY hook"
   (attempt plans on meets.attempt_plan; meet_days, meet_day_lifters, meet_attempts;
   meet_day_sync + finish_meet_day). Until it runs: plans and boards stay on this
   device and Finish waits for it. ?demo=1 never touches the network: a demo meet
   day (six lifters, two flights) on an in-browser stand-in for the server.

   Hooks in shared files (each marked "MEET DAY hook"): coach.html + athlete.html
   (script tags), coach.html renderAthletePage + desk.js dkWsMeets (plannerLink on the planned meet),
   athlete.html (getMeetPlan, meet mode's next-attempt slab, the bouncer names the coach's plan),
   app.js _wipeLocalUserData (boards and plans leave with the account; a board with something not
   sent yet stays for it through a sign-out it didn't choose, and a log-out names it: _accountKeyKind),
   db.js (attempt_plan mapping + the DB methods at the end), sw.js (precache),
   tests.html + test/run-unit-tests.js, support-kb.js.
   ===================================================================== */
var MeetDay = (function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var hasDom = typeof document !== 'undefined' && !!(document && document.createElement);

  // ------------------------------------------------------------ constants
  var LIFTS = ['squat', 'bench', 'deadlift'];
  var LIFT_SHORT = { squat: 'SQ', bench: 'BP', deadlift: 'DL' };
  var LIFT_NAME = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
  // The same three lines as the lifter's meet-day sheet (athlete.html MEET_STRATEGIES).
  var STRATS = {
    conservative: { label: 'Conservative', pcts: [0.89, 0.945, 0.985] },
    standard: { label: 'Standard', pcts: [0.91, 0.96, 1.005] },
    aggressive: { label: 'Aggressive', pcts: [0.93, 0.975, 1.025] }
  };
  var STEP = 2.5;              // federations load in 2.5 kg (0.5 kg only for a record)
  var RECENT_DAYS = 42, HEAVY_DAYS = 28;
  var MIN_BAR = 20, MAX_KG = 600;
  var SEC_PER_ATTEMPT = 60, BREAK_SEC = 600;

  // ------------------------------------------------------------ pure: small helpers
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function rStep(kg, step) { step = step || STEP; return Math.round(Math.round(num(kg) / step) * step * 100) / 100; }
  function kgText(kg) { if (kg == null || kg === '' || !isFinite(Number(kg))) return '–'; var v = Math.round(Number(kg) * 100) / 100; return String(v); }
  function iso(d) { return String(d || '').slice(0, 10); }
  function addDays(isoDay, n) { var d = new Date(isoDay + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000); }
  function isResult(s) { return s === 'good' || s === 'no'; }
  function rank(s) { return isResult(s) ? 2 : s === 'declared' ? 1 : 0; }
  function attemptKey(lifterId, lift, n) { return String(lifterId) + '|' + lift + '|' + n; }
  function planned(m) { return typeof root.isPlannedMeet === 'function' ? root.isPlannedMeet(m) : (m && m.status === 'planned'); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  // ------------------------------------------------------------ pure: the planner
  // The max a plan is built on, from the last six weeks (a peak is planned on where the lifter is
  // now, not on a year-old number): the heavy sets (1-3 reps) when there are any, since a set of
  // five overstates a meet max for most lifters; else the best recent e1RM; else the best of the
  // all-time e1RM and a real meet result. Also the best competition single in those six weeks
  // (what has actually been on the bar) and the heavy-set reference the bouncer compares the
  // opener with (sets of three or fewer, last four weeks), the same one meet mode uses.
  function projectedMax(logs, meets, lift, today) {
    var since = addDays(today, -RECENT_DAYS), heavySince = addDays(today, -HEAVY_DAYS);
    var mine = (logs || []).filter(function (l) { return l && l.lift === lift && l.date && iso(l.date) <= today && num(l.e1rmComp) > 0; });
    var recent = 0, heavy = 0, all = 0, ref = 0, single = null;
    mine.forEach(function (l) {
      var d = iso(l.date), e = num(l.e1rmComp);
      if (e > all) all = e;
      if (d >= since && e > recent) recent = e;
      if (d >= since && num(l.reps) <= 3 && e > heavy) heavy = e;
      if (d >= heavySince && num(l.reps) <= 3 && e > ref) ref = e;
      if (d >= since && num(l.reps) === 1 && String(l.variant || 'Competition') === 'Competition') {
        var kg = num(l.weight);
        if (kg > 0 && (!single || kg > single.kg)) single = { kg: kg, date: d };
      }
    });
    var meetBest = 0;
    (meets || []).forEach(function (m) { if (m && !planned(m) && iso(m.date) <= today) meetBest = Math.max(meetBest, num(m[lift])); });
    if (heavy > 0) return { max: heavy, source: 'heavy', single: single, refKg: ref };
    if (recent > 0) return { max: recent, source: 'recent', single: single, refKg: ref };
    if (all > 0 || meetBest > 0) return { max: Math.max(all, meetBest), source: meetBest > all ? 'meet' : 'e1rm', single: single, refKg: ref };
    return { max: 0, source: null, single: single, refKg: ref };
  }
  function climb(kg) {
    var out = kg.slice();
    for (var i = 1; i < 3; i++) if (out[i] < out[i - 1] + STEP) out[i] = rStep(out[i - 1] + STEP);
    return out;
  }
  // { max, refKg, strategy } → { kg: [o, s, t], pct, basis, bounced } (null without a max).
  // An opener past 95% of this month's heavy sets is a max, not an opener (bouncerOpener):
  // the plan is rebuilt on the recent reference, the way meet mode rebuilds it on the day.
  function planLift(o) {
    var max = num(o && o.max);
    if (!(max > 0)) return null;
    var p = (STRATS[o.strategy] || STRATS.standard).pcts;
    var kg = climb(p.map(function (x) { return rStep(max * x); }));
    var basis = 'max', base = max, bounced = null;
    var ref = num(o.refKg);
    var b = ref > 0 && typeof root.bouncerOpener === 'function' ? root.bouncerOpener({ openerKg: kg[0], refKg: ref }, 'kg') : null;
    if (b) {
      bounced = b; basis = 'recent'; base = ref;
      kg = climb([b.suggestKg, rStep(ref * p[1]), rStep(ref * p[2])]);
    }
    return { kg: kg, pct: kg.map(function (k) { return Math.round(k / base * 100); }), basis: basis, base: base, bounced: bounced };
  }
  // Sanity checks on a plan (P3 review #2, #3), warnings only, never a block. o:
  //   plan { squat: [o, s, t], … } (kg), max { squat: kg, … } (the working max), lastMeet { total, name, date } | null,
  //   lifted { squat: [{ kg, reps, date }], … } (competition sets from training, the last 8 weeks).
  // → [{ kind, lift, n, text }]:
  //   'total'  the planned total (all three lifts' thirds) is under the last meet's total
  //   'light'  an opener under 88% of the max      'heavy'  a third over 103% of the max
  //   'lifted' an attempt at or under a weight lifted for 3+ reps (or under one lifted for 2): per lift, the
  //            heaviest such attempt is named, "Opener 177.5 is a weight he did for 5"
  var WARN_OPENER = 0.88, WARN_THIRD = 1.03;
  function attemptWarnings(o) {
    o = o || {};
    var plan = o.plan || {}, out = [], NAMES = ['Opener', 'Second', 'Third'];
    var w = function (k) { return kgText(k); }, mw = function (k) { return String(Math.round(num(k))); };
    var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var day = function (d) { var p = iso(d).split('-'); return p.length === 3 ? MON[Number(p[1]) - 1] + ' ' + Number(p[2]) : iso(d); };
    LIFTS.forEach(function (l) {
      var a = plan[l], max = num(o.max && o.max[l]);
      if (!Array.isArray(a)) return;
      if (max > 0 && num(a[0]) > 0 && num(a[0]) < max * WARN_OPENER - 1e-9)
        out.push({ kind: 'light', lift: l, n: 1, text: LIFT_NAME[l] + ' opener ' + w(a[0]) + ' is ' + Math.round(num(a[0]) / max * 100) + '% of the ' + mw(max) + ' max: light for an opener (88% or more is usual)' });
      if (max > 0 && num(a[2]) > max * WARN_THIRD + 1e-9)
        out.push({ kind: 'heavy', lift: l, n: 3, text: LIFT_NAME[l] + ' third ' + w(a[2]) + ' is ' + Math.round(num(a[2]) / max * 100) + '% of the ' + mw(max) + ' max: past 103%' });
      var sets = (o.lifted && o.lifted[l]) || [], hit = null;
      [2, 1, 0].forEach(function (i) {
        var k = num(a[i]);
        if (hit || !(k > 0)) return;
        var by = null;
        sets.forEach(function (x) {
          var r = num(x.reps), kg = num(x.kg);
          if (!((r >= 3 && k <= kg + 1e-9) || (r === 2 && k < kg - 1e-9))) return;
          if (!by || r > by.reps || (r === by.reps && kg > by.kg)) by = { kg: kg, reps: r, date: x.date };   // the most reps says it best
        });
        if (by) hit = { i: i, by: by };
      });
      if (hit) out.push({ kind: 'lifted', lift: l, n: hit.i + 1, by: hit.by,
        text: LIFT_NAME[l] + ' ' + NAMES[hit.i].toLowerCase() + ' ' + w(a[hit.i]) + (num(a[hit.i]) === hit.by.kg ? ' is a weight' : ' is under ' + w(hit.by.kg) + ',') + ' lifted for ' + hit.by.reps + ' in training' + (hit.by.date ? ' (' + day(hit.by.date) + ')' : '') });
    });
    var lm = o.lastMeet;
    if (lm && num(lm.total) > 0 && LIFTS.every(function (l) { return Array.isArray(plan[l]) && plan[l].some(function (k) { return num(k) > 0; }); })) {
      var tot = planTotals(plan, {}).total;
      if (tot > 0 && tot < num(lm.total) - 1e-9) out.unshift({ kind: 'total', lift: null, n: null, text: 'Planned total ' + w(tot) + ' is under the last meet\'s ' + w(lm.total) + (lm.name ? ' (' + lm.name + ')' : '') });
    }
    return out;
  }
  // The second and third as the minute offers them on the day (meetAttemptOptions):
  // after a good previous attempt, SAFE (the smallest jump), PLAN, SEND (a PR in reach).
  function planAlternatives(prevKg, plannedNext, best) {
    if (typeof root.meetAttemptOptions !== 'function') return [];
    return root.meetAttemptOptions({ kg: prevKg, result: 'good', plannedNext: plannedNext, best: best, unit: 'kg' });
  }
  // Total of the thirds, the opening total, the score the meet's federation uses (named), the class.
  function planTotals(plan, o) {
    o = o || {};
    var total = 0, opening = 0;
    LIFTS.forEach(function (l) {
      var a = plan && plan[l];
      if (!a || !a.length) return;
      var best = 0; a.forEach(function (k) { if (num(k) > best) best = num(k); });
      total += best; opening += num(a[0]);
    });
    total = r1(total); opening = r1(opening);
    var score = typeof root.meetScore === 'function' ? root.meetScore(total, num(o.bw), o.sex || 'male', { federation: o.federation, division: o.division, age: o.age })
      : { label: 'DOTS', points: 0 };
    var cls = o.weightClass || (num(o.bw) > 0 && typeof root.weightClassFor === 'function' ? root.weightClassFor(num(o.bw), o.sex, { division: o.division, age: o.age }) : '') || '';
    return { total: total, opening: opening, score: { label: score.label, points: score.points || 0, formula: score.formula }, cls: cls };
  }
  // The sex an IPF class belongs to ('63 kg' → female, '120 kg+' → male). 52 is also a USPA men's
  // class and anything with a half kilo is USPA / WRPF, so those say nothing (null).
  var CLS_F = [43, 47, 57, 63, 69, 76, 84], CLS_M = [53, 59, 66, 74, 83, 93, 105, 120];   // 43 and 53: sub-junior / junior
  function sexFromClass(cls) {
    var m = /^\s*(\d+(?:\.\d+)?)\s*(?:kg)?\s*\+?\s*$/i.exec(String(cls == null ? '' : cls));
    if (!m) return null;
    var n = Number(m[1]);
    return CLS_F.indexOf(n) >= 0 ? 'female' : CLS_M.indexOf(n) >= 0 ? 'male' : null;
  }
  // What a plan may hold (coach-authored JSON that lands in the lifter's meet mode): three
  // numbers per lift on 0.5 kg (null where blank), a strategy, a sex, a short note.
  function normalizePlan(p) {
    p = p || {};
    var out = { v: 1, strategy: STRATS[p.strategy] ? p.strategy : 'standard', sex: p.sex === 'male' || p.sex === 'female' ? p.sex : null };
    LIFTS.forEach(function (l) {
      if (!Array.isArray(p[l])) return;
      out[l] = [0, 1, 2].map(function (i) {
        var v = Number(p[l][i]);
        return isFinite(v) && v >= MIN_BAR && v <= MAX_KG ? rStep(v, 0.5) : null;
      });
    });
    // Aim for a total: the total the coach aimed the attempts at (kg on 0.5, 20–1500).
    var tg = Number(p.target);
    if (p.target != null && p.target !== '' && isFinite(tg) && tg >= TGT_MIN && tg <= TGT_MAX) out.target = rStep(tg, 0.5);
    if (p.note) out.note = String(p.note).replace(/[<>]/g, '').slice(0, 280);
    if (p.at) out.at = String(p.at).slice(0, 30);
    if (p.by) out.by = String(p.by).slice(0, 60);
    // Whose plan it is: 'lifter' for a self-coached lifter's own (13 Dec); the coach's otherwise.
    if (p.src === 'lifter') out.src = 'lifter';
    return out;
  }

  // ------------------------------------------------------------ pure: attempt odds, plans by risk
  // The chance of making a single at a load, given the lifter's current max (the e1RM a plan is built
  // on), read the way RPE reads a single: at the max it is a coin flip; at 96% (a single at RPE 9)
  // about 85%; at 92% (RPE 8) about 95%; at 90% and under about 98%; at 102% about 30%; at 105%
  // about 10%. One logistic curve on the percent of the max:
  //     p = 1 / (1 + e^(ODDS_K × (pct − 100))),   ODDS_K = 0.4
  // so every 1% past the max multiplies the odds against making it by e^0.4 ≈ 1.5. Shown rounded to
  // 0.05 and held between 1% and 99%: never certain, never hopeless. No load or no max: no odds
  // (null), never a guess.
  //     attemptOdds(weightKg, e1rmKg) → { p, pct, word } | null
  var ODDS_K = 0.4, ODDS_LO = 0.01, ODDS_HI = 0.99;
  function oddsRaw(weightKg, e1rmKg) {
    var w = num(weightKg), e = num(e1rmKg);
    if (!(w > 0) || !(e > 0)) return null;
    return 1 / (1 + Math.exp(ODDS_K * (w / e * 100 - 100)));
  }
  function oddsWord(p) { return p >= 0.9 ? 'Very likely' : p >= 0.7 ? 'Likely' : p >= 0.4 ? 'Even' : 'Reach'; }
  function oddsRound(raw, step) {
    var p = Math.round(Math.round(raw / step) * step * 100) / 100;
    p = Math.min(ODDS_HI, Math.max(ODDS_LO, p));
    return { p: p, pct: Math.round(p * 100), word: oddsWord(p) };
  }
  function attemptOdds(weightKg, e1rmKg) {
    var raw = oddsRaw(weightKg, e1rmKg);
    return raw == null ? null : oddsRound(raw, 0.05);
  }
  // The max the plans and their odds stand on: this block's top sets (projectedMax), held to this
  // month's heavy sets when a Balanced opener (91%) would be past 95% of them, the bouncer's rule
  // (planLift holds a plan the same way). e: a projectedMax result → { kg, held }.
  function oddsBase(e) {
    var max = num(e && e.max), ref = num(e && e.refKg);
    if (!(max > 0)) return { kg: 0, held: false };
    // A max the coach set on the block (workingMax 'block') is theirs: the plan stands on it, only the
    // opener steps down under this month's heavy sets (attemptPlans' refByLift).
    var held = e.source !== 'block' && ref > 0 && rStep(max * 0.91) / ref > 0.95;
    return { kg: held ? ref : max, held: held };
  }
  // Three plans by risk. Openers about 90 / 91 / 92% of the max, seconds 95 / 96 / 97.5%, thirds 98 /
  // 100 / 102.5% (Safe / Balanced / Bold), on 2.5 kg (meet plates: the federation's smallest jump),
  // each attempt at least 2.5 kg over the one before. strategy: what a plan saves as (normalizePlan).
  var PLANS = [
    { key: 'safe', label: 'Safe', strategy: 'conservative', pcts: [0.90, 0.95, 0.98] },
    { key: 'balanced', label: 'Balanced', strategy: 'standard', pcts: [0.91, 0.96, 1.00] },
    { key: 'bold', label: 'Bold', strategy: 'aggressive', pcts: [0.92, 0.975, 1.025] }
  ];
  // e1rmByLift: { squat: kg, bench: kg, deadlift: kg }; a lift with no max is left out of every plan.
  // opts.refByLift: this month's heavy sets (projectedMax refKg): an opener past 95% of them steps down
  // 2.5 at a time, so the lifter's own bouncer never calls the coach's opener a max.
  // → [{ key, label, strategy, lifts: { squat: [{ kg, p, pct, word } × 3], … }, total (the thirds, kg),
  //     totalP: the chance every third goes (three singles, independent: the product of their odds,
  //       to 0.01, held to 1%–99%; null without a lift),
  //     thirds: { p, pct, word } (the typical third: the mean of their odds, rounded like attemptOdds) }]
  // Plans are computed in kg; loadText shows them in the viewer's unit.
  function attemptPlans(e1rmByLift, opts) {
    var refs = (opts && opts.refByLift) || {};
    return PLANS.map(function (pl) {
      var out = { key: pl.key, label: pl.label, strategy: pl.strategy, lifts: {}, total: 0, totalP: null, thirds: null };
      var prod = 1, sum = 0, n = 0;
      LIFTS.forEach(function (l) {
        var e1 = num(e1rmByLift && e1rmByLift[l]);
        if (!(e1 > 0)) return;
        var kg = pl.pcts.map(function (x) { return Math.max(MIN_BAR, rStep(e1 * x)); });
        var ref = num(refs[l]);
        while (ref > 0 && kg[0] / ref > 0.95 && kg[0] - STEP >= MIN_BAR) kg[0] = rStep(kg[0] - STEP);
        kg = climb(kg);
        out.lifts[l] = kg.map(function (k) { var o = attemptOdds(k, e1); return { kg: k, p: o.p, pct: o.pct, word: o.word }; });
        var third = oddsRaw(kg[2], e1);
        out.total += kg[2]; prod *= third; sum += third; n++;
      });
      out.total = r1(out.total);
      if (n) {
        out.totalP = Math.min(ODDS_HI, Math.max(ODDS_LO, Math.round(prod * 100) / 100));
        out.thirds = oddsRound(sum / n, 0.05);
      }
      return out;
    });
  }
  // The plan a lifter's attempts are, to the kg (every lift the plan has), or null: the coach's own.
  function planMatch(plans, draft) {
    for (var i = 0; i < (plans || []).length; i++) {
      var pl = plans[i], ls = Object.keys(pl.lifts || {});
      var same = ls.length && ls.every(function (l) {
        var a = draft && draft[l];
        return Array.isArray(a) && [0, 1, 2].every(function (j) { return a[j] != null && num(a[j]) === pl.lifts[l][j].kg; });
      });
      if (same) return pl.key;
    }
    return null;
  }
  // What the plans stand on, in words: honest about a lift with no top sets in this block.
  var WM_BASIS = { block: 'Based on the maxes set on the block', e1rm: 'Based on this block\'s top sets', meet: 'Based on meet bests: no training in the last 8 weeks',
    older: 'Based on older maxes: no top sets in the last 8 weeks', intake: 'Based on the lifter\'s intake' };
  function basisText(ev) {
    var have = LIFTS.filter(function (l) { return ev && ev[l] && num(ev[l].max) > 0; });
    if (!have.length) return '';
    // The working max (app.js workingMax) carries its own source: say it, lift by lift when they differ.
    if (have.some(function (l) { return ev[l].wm; })) {
      var srcs = []; have.forEach(function (l) { var x = ev[l].wm ? ev[l].wm.source : 'e1rm'; if (srcs.indexOf(x) < 0) srcs.push(x); });
      if (srcs.length === 1 && WM_BASIS[srcs[0]]) return WM_BASIS[srcs[0]];
      return 'Based on ' + have.map(function (l) { return LIFT_NAME[l].toLowerCase() + ' ' + (ev[l].wm ? ev[l].wm.short : 'e1RM'); }).join(', ');
    }
    var fresh = have.filter(function (l) { return ev[l].source === 'heavy' || ev[l].source === 'recent'; });
    if (fresh.length === have.length) return 'Based on this block\'s top sets';
    if (!fresh.length) return 'Based on older maxes: no top sets in this block yet';
    return 'Based on this block\'s top sets, and older maxes where there are none';
  }
  // Loads are computed in kg and shown in the viewer's unit (app.js getUnit: 'kg' | 'lbs'), the way
  // app.js kgToDisplay shows them: kg as planned, lb to one place (decimals 0 for a total).
  var KG_PER_LB_ = 0.45359237;
  function isLb(unit) { return unit === 'lbs' || unit === 'lb'; }
  function loadNum(kg, unit, decimals) {
    var v = num(kg);
    if (!isLb(unit)) return Math.round(v * 100) / 100;
    var f = Math.pow(10, decimals == null ? 1 : decimals);
    return Math.round(v / KG_PER_LB_ * f) / f;
  }
  function unitWord(unit) { return isLb(unit) ? 'lbs' : 'kg'; }
  function loadText(kg, unit, decimals) { return loadNum(kg, unit, decimals) + ' ' + unitWord(unit); }
  // A typed attempt (in the viewer's unit) → kg: on 0.5 kg in kg (records go up in 0.5), on the
  // 2.5 kg plates in lb (a pound figure never lands on a legal bar by itself). null when not a number.
  function inputKg(text, unit) {
    var v = parseFloat(String(text == null ? '' : text).replace(',', '.'));
    if (!isFinite(v)) return null;
    return isLb(unit) ? rStep(v * KG_PER_LB_, STEP) : rStep(v, 0.5);
  }

  // ------------------------------------------------------------ pure: aim for a total (2026-10-28)
  // The chance a set of attempts makes a target total. Every attempt goes with its own odds (oddsRaw
  // against its lift's max, each independent of the others); a lift's result is its heaviest made
  // attempt, or 0 when all three miss (a bomb-out). Exact: a lift has at most four results (each
  // attempt, or nothing), so three lifts have at most 64 totals.
  //   lifts: { squat: [kg, kg, kg], … } (null = not taken) · bases: { squat: kg, … } (oddsBase)
  //   results (live, meet day): { squat: ['good' | 'no' | null, …] }: made counts, missed is gone.
  // → P(total ≥ target), 0..1 | null (no target, nothing planned, or an attempt still to come on a
  //   lift with no max: never a guess)
  var TGT_MIN = 20, TGT_MAX = 1500;
  function madeOf(r) { return r === 'good' || r === true ? 1 : r === 'no' || r === false ? 0 : null; }
  // One lift's results, heaviest first: [{ kg, p }] ending with { kg: 0 } (the bomb-out). null when an
  // attempt still to come has no max. Equal bars (a repeat after a miss) are one result.
  function liftOutcomes(att, base, res) {
    var list = [];
    for (var i = 0; i < (att || []).length; i++) {
      var k = num(att[i]);
      if (!(k > 0)) continue;
      var made = res ? madeOf(res[i]) : null;
      var p = made != null ? made : oddsRaw(k, base);
      if (p == null) return null;
      list.push({ kg: k, p: p });
    }
    list.sort(function (a, b) { return b.kg - a.kg; });
    var out = [], none = 1;
    list.forEach(function (a) {
      var pr = none * a.p, last = out[out.length - 1];   // made, and every heavier one missed
      if (last && Math.abs(last.kg - a.kg) < 1e-9) last.p += pr; else out.push({ kg: a.kg, p: pr });
      none *= 1 - a.p;
    });
    out.push({ kg: 0, p: none });
    return out;
  }
  // The totals of independent lifts: [{ kg, p }] (every combination, unmerged).
  function sumDist(dists) {
    var acc = [{ kg: 0, p: 1 }];
    dists.forEach(function (d) {
      var nx = [];
      acc.forEach(function (a) { d.forEach(function (b) { if (a.p * b.p > 0) nx.push({ kg: a.kg + b.kg, p: a.p * b.p }); }); });
      acc = nx;
    });
    return acc;
  }
  function totalChanceLive(lifts, results, bases, target) {
    var t = num(target);
    if (!(t > 0) || !lifts) return null;
    var dists = [];
    for (var i = 0; i < LIFTS.length; i++) {
      var l = LIFTS[i], att = lifts[l];
      if (!Array.isArray(att) || !att.some(function (k) { return num(k) > 0; })) continue;
      var d = liftOutcomes(att, num(bases && bases[l]), results && results[l]);
      if (!d) return null;
      dists.push(d);
    }
    if (!dists.length) return null;
    var p = 0;
    sumDist(dists).forEach(function (x) { if (x.kg >= t - 1e-9) p += x.p; });
    return Math.min(1, Math.max(0, p));
  }
  function totalChance(lifts, bases, target) { return totalChanceLive(lifts, null, bases, target); }

  // The attempts with the best chance of a target total (the planner's Aim for a total). Openers as
  // Safe has them (90% of the max, stepped down under 95% of this month's heavy sets: the bouncer's
  // rule); seconds and thirds on 2.5 kg from 93% to 106% of the max, each at least 2.5 over the one
  // before. Exact, and under 20 ms for any input (checked against every choice, tests.html):
  //   · dominated choices go first (pruneDominated): a third too light to ever count, or seconds
  //     that differ only below what could count;
  //   · a lift's chance given the others is p3·f(t) + q3·[p2·f(s) + q2·C] (f(x): the chance the
  //     other lifts make target − x; C: the opener's share), so for every third the best second is a
  //     running best: the last lift's best second and third take one pass, not every pair;
  //   · a branch goes when even its best case can't beat the plan in hand (the best case: every other
  //     lift at the most it could make each total, which no real choice of attempts beats);
  //   · maxes past any lifter's (over AIM_WORK steps): seconds and thirds on 5 kg, then two lifts at a
  //     time on 2.5 kg with the third held, until nothing moves;
  //   · Safe, Balanced and Bold are in the running too, so the aim is never worse than any of them.
  //   target: kg · e1rmByLift: the max each lift's odds stand on (oddsBase) · opts.refByLift: this
  //   month's heavy sets (projectedMax refKg). A lift with no max is left out, as in attemptPlans.
  // → { lifts: { squat: [opener, second, third], … }, p (0..1), total (the thirds) }
  //   | { outOfReach: true, likely } (under 1% at best; likely: the heaviest total, on 2.5 kg, one of
  //     Safe, Balanced or Bold makes at least 70% of the time: "Likely" in the odds' words, or null)
  //   | null (no target, or no max at all)
  var AIM_LO = 0.93, AIM_HI = 1.06, AIM_FLOOR = 0.01, AIM_LIKELY = 0.7, AIM_WORK = 1500000, EPS = 1e-12;
  function safeOpener(e1, ref) {
    var o = Math.max(MIN_BAR, rStep(e1 * PLANS[0].pcts[0]));
    while (ref > 0 && o / ref > 0.95 && o - STEP >= MIN_BAR) o = rStep(o - STEP);
    return o;
  }
  // One lift's choices: the opener, the loads a second or third may take, and every (second, third)
  // as four results (third, second, opener, nothing) in flat arrays: kg[4i..4i+3], p[4i..4i+3].
  function aimLift(l, e1, ref, canned) {
    var o = safeOpener(e1, ref), seen = {}, vals = [];
    var add = function (v) { v = rStep(v); if (v >= o + STEP - 1e-9 && v <= MAX_KG + 1e-9 && !seen[v]) { seen[v] = 1; vals.push(v); } };
    var lo = Math.ceil(e1 * AIM_LO / STEP - 1e-9) * STEP, hi = Math.floor(e1 * AIM_HI / STEP + 1e-9) * STEP;
    for (var v = lo; v <= hi + 1e-9; v += STEP) add(v);
    canned.forEach(function (pl) { if (pl.lifts[l]) { add(pl.lifts[l][1].kg); add(pl.lifts[l][2].kg); } });
    if (vals.length < 2) { add(o + STEP); add(o + 2 * STEP); }   // a tiny max: room to climb
    return aimFrom(l, e1, o, vals);
  }
  function aimFrom(l, e1, o, list) {
    var vals = list.slice().sort(function (a, b) { return a - b; });
    var po = oddsRaw(o, e1), p = vals.map(function (x) { return oddsRaw(x, e1); });
    var n = vals.length * (vals.length - 1) / 2, kg = new Float64Array(n * 4), pr = new Float64Array(n * 4), si = new Int32Array(n), ti = new Int32Array(n), k = 0;
    for (var i = 0; i < vals.length; i++) for (var j = i + 1; j < vals.length; j++) {
      var ps = p[i], pt = p[j];
      kg[4 * k] = vals[j]; pr[4 * k] = pt;
      kg[4 * k + 1] = vals[i]; pr[4 * k + 1] = ps * (1 - pt);
      kg[4 * k + 2] = o; pr[4 * k + 2] = po * (1 - ps) * (1 - pt);
      kg[4 * k + 3] = 0; pr[4 * k + 3] = (1 - po) * (1 - ps) * (1 - pt);
      si[k] = i; ti[k] = j; k++;
    }
    return { lift: l, e1: e1, o: o, po: po, vals: vals, p: p, n: n, kg: kg, pr: pr, si: si, ti: ti };
  }
  // A choice's four results, heaviest first, into kg/p at `at`.
  function choiceAtoms(L, sv, tv, kg, p, at) {
    var ps = oddsRaw(sv, L.e1), pt = oddsRaw(tv, L.e1);
    kg[at] = tv; p[at] = pt; kg[at + 1] = sv; p[at + 1] = ps * (1 - pt);
    kg[at + 2] = L.o; p[at + 2] = L.po * (1 - ps) * (1 - pt); kg[at + 3] = 0; p[at + 3] = (1 - L.po) * (1 - ps) * (1 - pt);
  }
  // Dominated choices go before the search. A result lighter than the target less the most the
  // other lifts could make can never count (it is as good as a bomb-out), so a choice whose third is
  // that light is beaten by any other, and choices that differ only in a second that light are the
  // same choice: one of them stays. → the choices left (indexes), and L.live is set to them.
  function pruneDominated(L, lo) {
    var keep = [], dead2 = {};
    for (var k = 0; k < L.n; k++) {
      var t = L.kg[4 * k], sv = L.kg[4 * k + 1];
      if (t < lo - 1e-9) continue;
      if (sv < lo - 1e-9) { if (dead2[t]) continue; dead2[t] = 1; }
      keep.push(k);
    }
    if (!keep.length) for (var k2 = 0; k2 < L.n; k2++) keep.push(k2);
    L.live = keep;
    return keep;
  }
  // Totals on a 0.5 kg grid (every load is on 0.5): a survival table, P(X ≥ x) = surv[ceil(2x)].
  function H(x) { return Math.ceil(x * 2 - 1e-6); }
  function survTable(kgs, ps, len) {
    var size = 0, i;
    for (i = 0; i < len; i++) size = Math.max(size, H(kgs[i]) + 1);
    var t = new Float64Array(size + 1);
    for (i = 0; i < len; i++) if (ps[i] > 0) t[H(kgs[i])] += ps[i];
    for (i = size - 1; i >= 0; i--) t[i] += t[i + 1];
    return t;
  }
  function survLook(t, x) { var h = H(x); return h <= 0 ? 1 : h >= t.length ? 0 : t[h]; }
  // A lift's best case at every load it could end on (the most likely of its choices to make at
  // least that much), as results: no real choice beats it at any total. → { kg: [], p: [] }
  function envelope(L) {
    var pts = [0, L.o].concat(L.vals), s = pts.map(function (x) {
      if (x <= 1e-9) return 1;
      var best = 0;
      for (var k = 0; k < L.n; k++) {
        var b = 4 * k, sv = x <= L.kg[b] + 1e-9 ? (x <= L.kg[b + 1] + 1e-9 ? (x <= L.o + 1e-9 ? 1 - L.pr[b + 3] : L.pr[b] + L.pr[b + 1]) : L.pr[b]) : 0;
        if (sv > best) best = sv;
      }
      return best;
    });
    var kg = [], p = [];
    for (var i = 0; i < pts.length; i++) { var d = s[i] - (i + 1 < pts.length ? s[i + 1] : 0); if (d > 0) { kg.push(pts[i]); p.push(d); } }
    return { kg: kg, p: p };
  }
  function conv(a, b) {
    var kg = [], p = [];
    for (var i = 0; i < a.kg.length; i++) for (var j = 0; j < b.kg.length; j++) { kg.push(a.kg[i] + b.kg[j]); p.push(a.p[i] * b.p[j]); }
    return { kg: kg, p: p };
  }
  // The last lift's best second and third, given the other lifts' totals (n results in okg/op,
  // heaviest first): its chance is p3·f(t) + q3·[p2·f(s) + q2·C] (f(x): the chance the others make
  // target − x), so for every third the best second is a running best, and f is one walk down.
  function bestInner(C, okg, op, n, T, res) {
    var ptr = 0, cum = 0, need = T - 1e-9;
    while (ptr < n && okg[ptr] >= need) { cum += op[ptr]; ptr++; }
    var f0 = cum;
    need = T - C.o - 1e-9;
    while (ptr < n && okg[ptr] >= need) { cum += op[ptr]; ptr++; }
    var base = C.po * cum + (1 - C.po) * f0, run = -1, sArg = -1, bestP = -1, bs = -1, bt = -1, fPrev = 0;
    var vals = C.vals, pv = C.p, nv = vals.length;
    for (var j = 0; j < nv; j++) {
      need = T - vals[j] - 1e-9;
      while (ptr < n && okg[ptr] >= need) { cum += op[ptr]; ptr++; }
      if (j > 0) {
        var ps = pv[j - 1], w = ps * fPrev + (1 - ps) * base;
        if (w > run) { run = w; sArg = j - 1; }
        var pt = pv[j], v = pt * cum + (1 - pt) * run;
        if (v > bestP) { bestP = v; bs = sArg; bt = j; }
      }
      fPrev = cum;
    }
    res.p = bestP; res.s = bs; res.t = bt;
    return res;
  }
  // The heaviest total (on 2.5 kg) a plan makes at least `atLeast` of the time.
  function quantileTotal(dist, atLeast) {
    var s = dist.slice().sort(function (x, y) { return y.kg - x.kg; }), cum = 0;
    for (var i = 0; i < s.length; i++) { cum += s[i].p; if (cum >= atLeast - EPS) return s[i].kg; }
    return null;
  }
  function planForTotal(target, e1rmByLift, opts) {
    var T = num(target), refs = (opts && opts.refByLift) || {};
    if (!(T > 0)) return null;
    var have = LIFTS.filter(function (l) { return num(e1rmByLift && e1rmByLift[l]) > 0; });
    if (!have.length) return null;
    var bases = {}; have.forEach(function (l) { bases[l] = num(e1rmByLift[l]); });
    var canned = attemptPlans(bases, { refByLift: refs });
    // The plans in hand: Safe, Balanced, Bold, exactly.
    var cand = canned.map(function (pl) {
      var kg = {}; have.forEach(function (l) { kg[l] = pl.lifts[l].map(function (a) { return a.kg; }); });
      return { lifts: kg, p: totalChance(kg, bases, T) || 0 };
    });
    var bestP = Math.max.apply(null, cand.map(function (c) { return c.p; }));
    var full = have.map(function (l) { return aimLift(l, bases[l], num(refs[l]), canned); });
    // The lift with the most loads goes last (one pass); the others take every choice.
    full.sort(function (a, b) { return a.vals.length - b.vals.length; });
    var envs = full.map(envelope);
    // Every lift at its best case at once: under 1% there, no plan gets there.
    var all = envs.reduce(function (acc, e) { return conv(acc, e); }, { kg: [0], p: [1] });
    var reach = survLook(survTable(all.kg, all.p, all.kg.length), T);
    var res = { p: -1, s: -1, t: -1 }, ok = new Float64Array(16), op = new Float64Array(16), found = null;
    var prune = function (Ls) {
      var tops = Ls.map(function (L) { return L.vals[L.vals.length - 1]; }), sumTop = tops.reduce(function (a, b) { return a + b; }, 0);
      Ls.forEach(function (L, i) { pruneDominated(L, T - (sumTop - tops[i])); });
    };
    var search = function (Ls, envs2) {
      prune(Ls);
      var C = Ls[Ls.length - 1], outer = Ls.slice(0, -1);
      if (!outer.length) {
        ok[0] = 0; op[0] = 1;
        bestInner(C, ok, op, 1, T, res);
        if (res.s >= 0 && res.p > bestP + EPS) { bestP = res.p; found = [[C, C.vals[res.s], C.vals[res.t]]]; }
        return;
      }
      if (outer.length === 1) {
        var A1 = outer[0];
        for (var ai = 0; ai < A1.live.length; ai++) {
          var a = A1.live[ai];
          for (var q3 = 0; q3 < 4; q3++) { ok[q3] = A1.kg[4 * a + q3]; op[q3] = A1.pr[4 * a + q3]; }
          bestInner(C, ok, op, 4, T, res);
          if (res.s >= 0 && res.p > bestP + EPS) { bestP = res.p; found = [[A1, A1.vals[A1.si[a]], A1.vals[A1.ti[a]]], [C, C.vals[res.s], C.vals[res.t]]]; }
        }
        return;
      }
      var A = outer[0], B = outer[1], envC = envs2[2];
      // Each outer choice's best case (the other two lifts at theirs), best first: once one can't
      // beat the plan in hand, none after it can.
      var rank = function (L, envX, envY) {
        var xy = conv(envX, envY), tab = survTable(xy.kg, xy.p, xy.kg.length), out = [];
        for (var ki = 0; ki < L.live.length; ki++) { var k = L.live[ki], u = 0; for (var q2 = 0; q2 < 4; q2++) u += L.pr[4 * k + q2] * survLook(tab, T - L.kg[4 * k + q2]); out.push({ k: k, ub: u }); }
        return out.sort(function (x, y) { return y.ub - x.ub; });
      };
      var rA = rank(A, envs2[1], envC), rB = rank(B, envs2[0], envC);
      for (var i = 0; i < rA.length; i++) {
        if (rA[i].ub < bestP - EPS) break;
        var ka = rA[i].k, ba = 4 * ka;
        for (var j2 = 0; j2 < rB.length; j2++) {
          if (rB[j2].ub < bestP - EPS) break;
          var kb = rB[j2].k, bb = 4 * kb, m = 0;
          for (var x1 = 0; x1 < 4; x1++) for (var x2 = 0; x2 < 4; x2++) {
            var kv = A.kg[ba + x1] + B.kg[bb + x2], pv2 = A.pr[ba + x1] * B.pr[bb + x2], z = m++;
            while (z > 0 && ok[z - 1] < kv) { ok[z] = ok[z - 1]; op[z] = op[z - 1]; z--; }
            ok[z] = kv; op[z] = pv2;
          }
          bestInner(C, ok, op, 16, T, res);
          if (res.s >= 0 && res.p > bestP + EPS) {
            bestP = res.p;
            found = [[A, A.vals[A.si[ka]], A.vals[A.ti[ka]]], [B, B.vals[B.si[kb]], B.vals[B.ti[kb]]], [C, C.vals[res.s], C.vals[res.t]]];
          }
        }
      }
    };
    if (reach >= AIM_FLOOR) {
      prune(full);
      var work = full.length === 3 ? full[0].live.length * full[1].live.length * full[2].vals.length : 0;
      if (work <= AIM_WORK) search(full, envs);
      else {
        // Maxes past any lifter's (a window of 25+ loads on every lift): seconds and thirds on 5 kg
        // first, then each lift's best second and third on 2.5 kg given the other two, until none moves.
        var coarse = full.map(function (L) {
          var v5 = L.vals.filter(function (v) { return Math.abs(v / 5 - Math.round(v / 5)) < 1e-9; });
          return aimFrom(L.lift, L.e1, L.o, v5.length >= 2 ? v5 : L.vals);
        });
        search(coarse, coarse.map(envelope));
        if (found) {
          // Then two lifts at a time on 2.5 kg, the third held: every choice of one, the other's best in
          // one pass. Round after round, until no pair moves.
          var cur = found.map(function (x) { return [full.filter(function (L) { return L.lift === x[0].lift; })[0], x[1], x[2]]; });
          var hk = new Float64Array(4), hp = new Float64Array(4);
          for (var round = 0; round < 12; round++) {
            var moved = false;
            for (var hold = 0; hold < cur.length; hold++) {
              var rest = cur.filter(function (_, ii) { return ii !== hold; }).sort(function (x, y) { return x[0].n - y[0].n; });
              var P = rest[0][0], Q = rest[1][0], pick = null;
              choiceAtoms(cur[hold][0], cur[hold][1], cur[hold][2], hk, hp, 0);
              for (var a2 = 0; a2 < P.n; a2++) {
                var m2 = 0;
                for (var y1 = 0; y1 < 4; y1++) for (var y2 = 0; y2 < 4; y2++) {
                  var kv2 = hk[y1] + P.kg[4 * a2 + y2], pv3 = hp[y1] * P.pr[4 * a2 + y2], z2 = m2++;
                  while (z2 > 0 && ok[z2 - 1] < kv2) { ok[z2] = ok[z2 - 1]; op[z2] = op[z2 - 1]; z2--; }
                  ok[z2] = kv2; op[z2] = pv3;
                }
                bestInner(Q, ok, op, 16, T, res);
                if (res.s >= 0 && res.p > bestP + EPS) { bestP = res.p; pick = [P, P.vals[P.si[a2]], P.vals[P.ti[a2]], Q, Q.vals[res.s], Q.vals[res.t]]; }
              }
              if (pick) {
                cur = cur.map(function (x) { return x[0] === pick[0] ? [pick[0], pick[1], pick[2]] : x[0] === pick[3] ? [pick[3], pick[4], pick[5]] : x; });
                moved = true;
              }
            }
            if (!moved) break;
          }
          found = cur;
        }
      }
    }
    var best = null;
    if (found) {
      var kgs = {};
      found.forEach(function (x) { kgs[x[0].lift] = [x[0].o, x[1], x[2]]; });
      best = { lifts: kgs, p: totalChance(kgs, bases, T) || 0 };
    }
    cand.forEach(function (c) { if (!best || c.p > best.p + EPS) best = c; });
    if (best.p < AIM_FLOOR) {
      var likely = null;
      cand.forEach(function (c) {
        var d = sumDist(have.map(function (l) { return liftOutcomes(c.lifts[l], bases[l], null); }));
        var qv = quantileTotal(d, AIM_LIKELY);
        if (qv != null && qv > 0 && (likely == null || qv > likely)) likely = rStep(qv);
      });
      return { outOfReach: true, likely: likely };
    }
    var lifts = {}, total = 0;
    LIFTS.forEach(function (l) { if (best.lifts[l]) { lifts[l] = best.lifts[l].slice(); total += lifts[l][2]; } });
    return { lifts: lifts, p: best.p, total: r1(total) };
  }
  // The target as the coach types it, in their unit → kg on 0.5 (20–1500 kg), or null.
  function targetKg(text, unit) {
    var v = parseFloat(String(text == null ? '' : text).replace(',', '.'));
    if (!isFinite(v)) return null;
    var kg = rStep(isLb(unit) ? v * KG_PER_LB_ : v, 0.5);
    return kg >= TGT_MIN && kg <= TGT_MAX ? kg : null;
  }
  // …and back: kg as stored; lb to the pound, a round five when the 0.5 kg it was stored on came from one.
  function targetShown(kg, unit) {
    var k = num(kg);
    if (!(k > 0)) return '';
    if (!isLb(unit)) return String(Math.round(k * 100) / 100);
    var lb = k / KG_PER_LB_, five = Math.round(lb / 5) * 5;
    return String(Math.abs(lb - five) <= 0.56 ? five : Math.round(lb));
  }

  // ------------------------------------------------------------ pure: the board
  // cells: { 'lifterId|lift|n': { lifterId, lift, n, kg, status, changes, at, srvAt } }
  // lifters: [{ id, name, flight, lot, ... }]. Lift by lift; flight by flight; in each round
  // the lightest bar goes first and the lower lot number breaks a tie (IPF / USAPL).
  // flights (optional): the day's { A: { start, size } }. size = everyone in that flight at the venue,
  // the coach's lifters included. The others are not on the board, so each round spreads them evenly
  // around this coach's lifters: e.pre = others lifting just before e, e.post = others after the last
  // of the round. Attempts out and every clock time count them (outFor, etas).
  function liftingOrder(lifters, cells, flightInfo) {
    var flights = [];
    (lifters || []).forEach(function (l) { var f = String(l.flight || 'A'); if (flights.indexOf(f) < 0) flights.push(f); });
    flights.sort();
    var out = [];
    LIFTS.forEach(function (lift) {
      flights.forEach(function (f) {
        var ls = lifters.filter(function (l) { return String(l.flight || 'A') === f; });
        var size = Math.round(num(flightInfo && flightInfo[f] && flightInfo[f].size));
        var others = Math.max(0, size - ls.length);
        [1, 2, 3].forEach(function (n) {
          var round = [];
          ls.forEach(function (l) {
            var k = attemptKey(l.id, lift, n), c = cells[k];
            if (!c) return;
            round.push({ key: k, lifterId: l.id, lift: lift, n: n, flight: f, kg: c.kg == null ? null : num(c.kg), status: c.status || 'planned', lot: num(l.lot) || 999, name: l.name || '', pre: 0, post: 0 });
          });
          round.sort(function (a, b) {
            var ka = a.kg == null ? Infinity : a.kg, kb = b.kg == null ? Infinity : b.kg;
            return ka - kb || a.lot - b.lot || String(a.name).localeCompare(String(b.name));
          });
          if (others && round.length) {
            var k2 = round.length, before = function (j) { return Math.floor(others * j / (k2 + 1)); };
            round.forEach(function (e, j) { e.pre = before(j + 1) - before(j); });
            round[k2 - 1].post = others - before(k2);
          }
          out.push.apply(out, round);
        });
      });
    });
    return out;
  }
  // The attempt on the platform: the first one without a result (-1 when the meet is over).
  function position(order) { for (var i = 0; i < order.length; i++) if (!isResult(order[i].status)) return i; return -1; }
  // Has anyone on the board been called in this lift of this flight? Until then the others who
  // open lighter than the first of the coach's lifters are still to lift (the flight hasn't begun).
  function segmentStarted(order, i) {
    var e = order[i];
    for (var j = 0; j < order.length; j++) { var x = order[j]; if (x.lift === e.lift && x.flight === e.flight && isResult(x.status)) return true; }
    return false;
  }
  // The first attempt still to go, once its flight has begun this lift: the venue's lifters after the last
  // called attempt (its post) and before this one (its pre) still lift first (P3 review: the board put a lifter
  // straight back on the platform with nine still to go in her flight, and the clock jumped back).
  function gapAfterCalled(order, i) {
    var e = order[i], p = i > 0 ? order[i - 1] : null;
    if (!p || p.lift !== e.lift || p.flight !== e.flight) return num(e.pre);
    return num(p.post) + num(e.pre);
  }
  // A lifter's next attempt and how many attempts are still to go before it (the venue's other
  // lifters in the flight included, see liftingOrder).
  function outFor(order, lifterId) {
    var out = 0, prev = null;
    for (var i = 0; i < order.length; i++) {
      var e = order[i];
      if (isResult(e.status)) continue;
      if (prev) out += num(prev.post) + num(e.pre);
      else if (!segmentStarted(order, i)) out += num(e.pre);
      else out += gapAfterCalled(order, i);
      if (e.lifterId === lifterId) return { out: out, index: i, entry: e };
      out++; prev = e;
    }
    return null;
  }
  // When each attempt still to go should happen (ms): sec an attempt (the venue's others too), a
  // flight never before its scheduled start (squat), a break between lifts. Resolved attempts are null.
  function etas(order, o) {
    o = o || {};
    var sec = (o.sec || SEC_PER_ATTEMPT) * 1000, brk = (o.breakSec == null ? BREAK_SEC : o.breakSec) * 1000;
    var t = o.now, prev = null, starts = o.starts || {};
    return order.map(function (e, i) {
      if (isResult(e.status)) return null;
      if (prev) t += num(prev.post) * sec;
      if (prev && prev.lift !== e.lift) t += brk;
      var st = starts[e.flight];
      if (e.lift === 'squat' && st && (!prev || prev.flight !== e.flight || prev.lift !== e.lift)) t = Math.max(t, st);
      if (prev || !segmentStarted(order, i)) t += num(e.pre) * sec;
      else t += gapAfterCalled(order, i) * sec;
      var at = t; t += sec; prev = e;
      return at;
    });
  }
  // The warm-up ladder (app.js warmupCaller: by attempts out) with a clock time for each, counted
  // back from the lifter's attempt: the one to take now is the latest whose time has come.
  function warmups(openerKg, eta, sec, now) {
    var list = typeof root.warmupCaller === 'function' ? root.warmupCaller(num(openerKg), 'kg') : [];
    sec = (sec || SEC_PER_ATTEMPT) * 1000;
    var rows = list.map(function (w) { return { kg: w.kg, reps: w.reps, out: w.out, at: eta == null ? null : eta - w.out * sec, state: 'next' }; });
    if (eta == null) return rows;
    var cur = -1;
    rows.forEach(function (w, i) { if (w.at <= now) cur = i; });
    rows.forEach(function (w, i) { w.state = i < cur ? 'past' : i === cur ? 'now' : 'next'; });
    return rows;
  }
  // The lightest the next attempt may be: +2.5 after a good lift, the same bar after a miss.
  function floorFor(cells, lifterId, lift, n) {
    if (n <= 1) return null;
    var p = cells[attemptKey(lifterId, lift, n - 1)];
    if (!p || !isResult(p.status)) return null;
    return p.status === 'good' ? rStep(num(p.kg) + STEP, 0.5) : num(p.kg);
  }
  // One mark on the board. action: { type: 'declare' | 'adjust' | 'good' | 'no' | 'undo',
  // lifterId, lift, n, kg?, delta? }. Pure: → { ok, cells (a new map), keys (what changed), reason }.
  function applyAction(cells, a, now) {
    var k = attemptKey(a.lifterId, a.lift, a.n), cur = cells[k];
    if (!cur) return { ok: false, reason: 'missing', cells: cells, keys: [] };
    var next = Object.assign({}, cells), keys = [];
    var put = function (key, patch) { next[key] = Object.assign({}, next[key], patch, { at: now }); keys.push(key); };
    var floor = floorFor(cells, a.lifterId, a.lift, a.n);
    if (a.type === 'declare' || a.type === 'adjust') {
      var kg = a.type === 'adjust' ? rStep(num(cur.kg) + num(a.delta), 0.5) : (a.kg == null ? num(cur.kg) : rStep(a.kg, 0.5));
      if (!(kg >= MIN_BAR) || kg > MAX_KG) return { ok: false, reason: 'range', cells: cells, keys: [] };
      if (floor != null && kg < floor) return { ok: false, reason: 'floor', floor: floor, cells: cells, keys: [] };
      if (isResult(cur.status)) return { ok: false, reason: 'taken', cells: cells, keys: [] };
      var status = a.type === 'declare' ? 'declared' : cur.status || 'planned';
      var changes = num(cur.changes) + (cur.status === 'declared' && kg !== num(cur.kg) ? 1 : 0);
      put(k, { kg: kg, status: status, changes: changes });
    } else if (a.type === 'good' || a.type === 'no') {
      put(k, { status: a.type });
      // A planned next attempt under the new floor is lifted to it (a declared one is the table's).
      var nk = attemptKey(a.lifterId, a.lift, a.n + 1), nx = next[nk];
      var f2 = a.type === 'good' ? rStep(num(cur.kg) + STEP, 0.5) : num(cur.kg);
      if (nx && (nx.status || 'planned') === 'planned' && num(nx.kg) < f2) put(nk, { kg: f2 });
    } else if (a.type === 'undo') {
      if (!isResult(cur.status)) return { ok: false, reason: 'nothing', cells: cells, keys: [] };
      put(k, { status: 'declared' });
    } else return { ok: false, reason: 'type', cells: cells, keys: [] };
    return { ok: true, cells: next, keys: keys, cell: next[k] };
  }

  // ------------------------------------------------------------ pure: offline reconcile
  // Does a mark made on this device (local, with `base` = the server stamp it last saw) win over
  // what the server has now? Nobody else wrote since → yes. Otherwise a result (good / no) beats a
  // declaration either way: a call from the platform is never lost to a weight change. Two of a
  // kind: the later mark (when it was made, `at`) wins; a tie stays with the server.
  // Mirrored in SQL (meet_day_sync); the server stamps every write it keeps.
  function localWins(server, local) {
    if (!server) return true;
    if (!local) return false;
    var sb = Date.parse(server.srvAt), lb = Date.parse(local.base);
    if (isFinite(sb) && isFinite(lb) && sb <= lb) return true;
    var rs = rank(server.status), rl = rank(local.status);
    if (rl === 2 && rs < 2) return true;
    if (rs === 2 && rl < 2) return false;
    return num(local.at) > num(server.at);
  }
  function reconcileCell(server, local) {
    var w = localWins(server, local) ? local : server;
    return Object.assign({}, w, { changes: Math.max(num(server && server.changes), num(local && local.changes)) });
  }
  // Cells waiting to go up: key → { base } (the server stamp the first unsent edit was made on).
  function queue(outbox, keys, cells) {
    var o = Object.assign({}, outbox);
    (keys || []).forEach(function (k) { if (!o[k]) o[k] = { base: (cells[k] && cells[k].srvAt) || null }; });
    return o;
  }
  function outgoing(outbox, cells) {
    return Object.keys(outbox || {}).filter(function (k) { return cells[k]; }).map(function (k) {
      var c = cells[k];
      return { key: k, lifterId: c.lifterId, lift: c.lift, n: c.n, kg: c.kg, status: c.status || 'planned', changes: num(c.changes), at: num(c.at), base: outbox[k].base };
    });
  }
  // The in-browser stand-in for meet_day_sync (demo, and the tests): the same rule, a stamp per write.
  function serverApply(srv, incoming, stamp) {
    var next = Object.assign({}, srv), rows = [];
    (incoming || []).forEach(function (inc) {
      var k = inc.key || attemptKey(inc.lifterId, inc.lift, inc.n), cur = next[k];
      if (localWins(cur, inc)) {
        var row = { key: k, lifterId: inc.lifterId, lift: inc.lift, n: inc.n, kg: inc.kg, status: inc.status || 'planned',
          changes: Math.max(num(cur && cur.changes), num(inc.changes)), at: num(inc.at), srvAt: stamp() };
        if (cur) ['id', 'by'].forEach(function (f) { if (cur[f] != null) row[f] = cur[f]; });
        next[k] = row;
      } else if (cur && num(inc.changes) > num(cur.changes)) {
        next[k] = Object.assign({}, cur, { changes: num(inc.changes), srvAt: stamp() });
      }
      rows.push(next[k]);
    });
    return { srv: next, rows: rows };
  }
  // What the server answered: each row replaces the local cell unless the cell was edited again
  // while the request was out (then that edit stays queued, now based on the server's row).
  // lost: the marks this device sent that the server did not keep (another device's call won the
  // cell), so the board can say so instead of a call vanishing without a word.
  function afterFlush(cells, outbox, sent, rows) {
    var c = Object.assign({}, cells), o = Object.assign({}, outbox), lost = [];
    var sentBy = {}; (sent || []).forEach(function (s) { sentBy[s.key] = s; });
    (rows || []).forEach(function (r) {
      var k = r.key || attemptKey(r.lifterId, r.lift, r.n), s = sentBy[k];
      if (num(c[k] && c[k].at) > num(s && s.at)) { o[k] = { base: r.srvAt || (o[k] && o[k].base) || null }; c[k] = Object.assign({}, c[k], { srvAt: r.srvAt, changes: Math.max(num(c[k].changes), num(r.changes)) }); return; }
      if (s && ((r.status || 'planned') !== (s.status || 'planned') || num(r.kg) !== num(s.kg))) lost.push({ key: k, lifterId: s.lifterId, lift: s.lift, n: s.n, mine: s.status, kept: r.status || 'planned', kg: r.kg });
      c[k] = Object.assign({}, c[k] || {}, r); delete c[k].key; delete o[k];
    });
    return { cells: c, outbox: o, lost: lost };
  }
  // ---- lifter rows (weigh-in, class, flight, lot, rack): dirty per FIELD, never per row ----
  // dirty: { bodyweight: 1, rack: { squat: 1 }, _new: 1, _v: n }. Two laptops editing different
  // fields of one lifter offline both keep their edit; rack keys merge on the server too.
  var LIFTER_FIELDS = ['name', 'sex', 'flight', 'lot', 'bodyweight', 'weightClass'];
  function markDirty(dirty, patch) {
    var d = Object.assign({}, dirty);
    Object.keys(patch || {}).forEach(function (f) {
      if (f === 'rack') { d.rack = Object.assign({}, d.rack); Object.keys(patch.rack || {}).forEach(function (rk) { d.rack[rk] = 1; }); }
      else if (LIFTER_FIELDS.indexOf(f) >= 0) d[f] = 1;
    });
    d._v = num(d._v) + 1;
    return d;
  }
  // What goes up for one lifter: only its dirty fields (rack: only its dirty keys).
  function lifterPatch(l, dirty) {
    var p = {};
    LIFTER_FIELDS.forEach(function (f) { if (dirty && dirty[f]) p[f] = l[f] == null ? null : l[f]; });
    if (dirty && dirty.rack) { p.rack = {}; Object.keys(dirty.rack).forEach(function (rk) { p.rack[rk] = (l.rack && l.rack[rk]) || ''; }); }
    return p;
  }
  // A server row with this device's unsent fields laid over it (and nothing else of the local row).
  function mergeLifter(server, local, dirty) {
    if (!local || !dirty) return server;
    var out = Object.assign({}, server);
    LIFTER_FIELDS.forEach(function (f) { if (dirty[f]) out[f] = local[f]; });
    if (dirty.rack) { out.rack = Object.assign({}, server.rack); Object.keys(dirty.rack).forEach(function (rk) { out.rack[rk] = (local.rack || {})[rk] || ''; }); }
    return out;
  }
  // Rows from realtime (or a reload): a cell with an edit still queued keeps that edit.
  function mergeIncoming(cells, outbox, rows) {
    var c = Object.assign({}, cells);
    (rows || []).forEach(function (r) {
      var k = r.key || attemptKey(r.lifterId, r.lift, r.n);
      if (outbox && outbox[k]) return;
      var cur = c[k];
      if (cur && cur.srvAt && r.srvAt && Date.parse(cur.srvAt) > Date.parse(r.srvAt)) return;   // an older echo
      c[k] = Object.assign({}, cur || {}, r); delete c[k].key;
    });
    return c;
  }

  // ------------------------------------------------------------ pure: results
  // The done meet each lifter gets from finish_meet_day (mirrored in SQL): the best good lift per
  // discipline (null = none made), made of taken, the attempts in the notes ("x" = missed).
  function finishResults(day, lifters, cells) {
    var out = [];
    (lifters || []).forEach(function (l) {
      var best = {}, made = 0, taken = 0, bombed = [], parts = [];
      LIFTS.forEach(function (lift) {
        var att = [1, 2, 3].map(function (n) { return cells[attemptKey(l.id, lift, n)]; }).filter(function (c) { return c && isResult(c.status); });
        var good = att.filter(function (c) { return c.status === 'good'; }).map(function (c) { return num(c.kg); });
        taken += att.length; made += good.length;
        best[lift] = good.length ? Math.max.apply(null, good) : null;
        if (att.length === 3 && !good.length) bombed.push(lift);
        if (att.length) parts.push(LIFT_NAME[lift] + ' ' + att.map(function (c) { return (c.status === 'no' ? 'x' : '') + kgText(c.kg); }).join(', '));
      });
      if (!taken) return;
      var total = r1(LIFTS.reduce(function (s, k) { return s + (best[k] || 0); }, 0));
      out.push({ lifterId: l.id, athleteId: l.athleteId || null, meetId: l.meetId || null, name: (day && day.name) || 'Meet', date: day && day.date,
        federation: (day && day.federation) || '', division: (day && day.division) || '', weightClass: l.weightClass || '',
        bodyweight: l.bodyweight == null || l.bodyweight === '' ? null : num(l.bodyweight),
        squat: best.squat, bench: best.bench, deadlift: best.deadlift, total: total, made: made, taken: taken, bombed: bombed,
        notes: made + ' of ' + taken + ' made · ' + parts.join(' · ') + ' kg · Meet day board' });
    });
    return out;
  }
  // The Meets list: planned meets from today on, grouped by meet (same name and date), lifters on
  // the roster only, and how many of them have an attempt plan.
  function groupMeets(meets, athletes, today) {
    var names = {}; (athletes || []).forEach(function (a) { names[a.id] = a.name || ''; });
    var groups = {};
    (meets || []).forEach(function (m) {
      if (!m || !planned(m) || !m.date || iso(m.date) < today || names[m.athleteId] == null) return;
      var key = String(m.name || 'Meet').trim().toLowerCase() + '|' + iso(m.date);
      var g = groups[key] || (groups[key] = { key: key, name: String(m.name || 'Meet').trim(), date: iso(m.date), daysOut: daysBetween(today, iso(m.date)),
        federation: m.federation || '', division: m.division || '', weighIn: m.weighIn || null, weighInAt: m.weighInAt || null, rows: [], planned: 0 });
      var has = !!(m.attemptPlan && LIFTS.some(function (l) { return Array.isArray(m.attemptPlan[l]); }));
      g.rows.push({ meetId: m.id, athleteId: m.athleteId, name: names[m.athleteId], weightClass: m.weightClass || '', planned: has, weighIn: m.weighIn || null, weighInAt: m.weighInAt || null });
      if (has) g.planned++;
    });
    return Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name); })
      .map(function (g) { g.rows.sort(function (a, b) { return a.name.localeCompare(b.name); }); return g; });
  }

  // A lifter from another team in the flight (a guest row): their openers off the venue's board; the
  // second and third are a guess (+5% / +10%) until the table declares them. Only lifts with an opener.
  function guestCells(lifterId, openers) {
    var c = {};
    LIFTS.forEach(function (lift) {
      var op = num(openers && openers[lift]);
      if (!(op >= MIN_BAR && op <= MAX_KG)) return;
      var kg = climb([rStep(op, 0.5), rStep(op * 1.05), rStep(op * 1.1)]).map(function (k) { return Math.min(MAX_KG, k); });
      [1, 2, 3].forEach(function (n) { c[attemptKey(lifterId, lift, n)] = { lifterId: lifterId, lift: lift, n: n, kg: kg[n - 1], status: 'planned', changes: 0, at: 0 }; });
    });
    return c;
  }
  // Ids made on the device, so a board (and a guest) started offline already has its server id.
  function uuid() {
    var c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    var b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b); else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  var pure = {
    LIFTS: LIFTS, STRATS: STRATS, attemptKey: attemptKey, kgText: kgText, rStep: rStep,
    projectedMax: projectedMax, planLift: planLift, sexFromClass: sexFromClass, planAlternatives: planAlternatives, planTotals: planTotals, normalizePlan: normalizePlan,
    liftingOrder: liftingOrder, position: position, outFor: outFor, etas: etas, warmups: warmups, floorFor: floorFor, applyAction: applyAction,
    localWins: localWins, reconcileCell: reconcileCell, queue: queue, outgoing: outgoing, serverApply: serverApply, afterFlush: afterFlush, mergeIncoming: mergeIncoming,
    markDirty: markDirty, lifterPatch: lifterPatch, mergeLifter: mergeLifter, guestCells: guestCells, uuid: uuid,
    finishResults: finishResults, groupMeets: groupMeets, calendarMeet: calendarMeet, calendarKey: calendarKey,
    ODDS_K: ODDS_K, PLANS: PLANS, attemptOdds: attemptOdds, oddsBase: oddsBase, attemptPlans: attemptPlans, planMatch: planMatch, basisText: basisText, attemptWarnings: attemptWarnings, demoClock: function (o, d) { return demoClock(o, d); },
    loadNum: loadNum, loadText: loadText, inputKg: inputKg,
    totalChance: totalChance, totalChanceLive: totalChanceLive, planForTotal: planForTotal, targetKg: targetKg, targetShown: targetShown,
    chancePct: chancePct, chanceNowText: chanceNowText
  };

  // =====================================================================
  // Everything below touches the Store, the network or the DOM.
  // =====================================================================
  var DEMO_ID = 'demo-md-1', DEMO_SRV = 'powa-md-demo-srv', LOCAL_PLANS = 'powa-attempt-plans';
  function S() { return root.Store && root.Store.get ? root.Store.get() : {}; }
  function me() { return root._user || null; }
  function isDemo() { return !!root._demoMode; }
  function today() { return typeof root.todayISO === 'function' ? root.todayISO() : new Date().toISOString().slice(0, 10); }
  // Text nodes (el's string children) are already safe; anything that becomes markup goes through esc.
  function esc(s) { return typeof root.escHtml === 'function' ? root.escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function E() { return root.el.apply(null, arguments); }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function say(m) { if (typeof root.toast === 'function') root.toast(m); }
  function online() { return typeof navigator === 'undefined' || navigator.onLine !== false; }
  function first(name) { return String(name || '').trim().split(/\s+/)[0] || 'They'; }
  function ord(n) { return ['1st', '2nd', '3rd'][n - 1] || n + 'th'; }
  function clock(ms) { if (ms == null) return ''; var d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function dayText(isoDay) {
    if (!isoDay) return '';
    var d = new Date(isoDay + 'T12:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function athlete(id) { return (S().athletes || []).find(function (a) { return a.id === id; }) || (me() && me().id === id ? me() : null); }
  // The latest weigh-in in the lifter's log: { kg, date } | null.
  function lastWeighIn(id) {
    var w = null;
    (S().bodyweight || []).forEach(function (b) { if (b.athleteId === id && num(b.weight) > 0 && (!w || String(b.date) > w.date)) w = { kg: num(b.weight), date: String(b.date).slice(0, 10) }; });
    return w;
  }
  function latestBw(id) { return typeof root.latestBodyweight === 'function' ? root.latestBodyweight(id) : null; }
  // The sex a total is scored as: the plan's (the coach set it), the profile's, else what the lifter's
  // class says (IPF classes never overlap between the sexes), else the lifter's own preference.
  function sexOf(id, plan, meet) {
    var a = athlete(id);
    if (plan && plan.sex) return plan.sex;
    if (a && a.sex) return a.sex;
    var byCls = sexFromClass(meet && meet.weightClass);
    if (!byCls) { var g = (S().goals || []).find(function (x) { return x.athleteId === id; }); byCls = sexFromClass(g && g.targetClass); }
    if (byCls) return byCls;
    return me() && me().id === id && typeof root.getSexPref === 'function' ? root.getSexPref() : null;
  }
  function haptic(s) { try { if (typeof root.hapticTap === 'function') root.hapticTap(s); } catch (e) {} }

  // ------------------------------------------------------------ plans in the Store
  function localPlans() { return lsGet(LOCAL_PLANS) || {}; }
  function planOf(meet) { return meet ? (meet.attemptPlan || localPlans()[meet.id] || null) : null; }
  function hasPlan(meet) { var p = planOf(meet); return !!(p && LIFTS.some(function (l) { return Array.isArray(p[l]); })); }
  // The lifter's numbers, the way the planner reads them.
  function evidence(athleteId) {
    var s = S(), t = today();
    var logs = (s.workoutLogs || []).filter(function (l) { return l.athleteId === athleteId; });
    var meets = (s.meets || []).filter(function (m) { return m.athleteId === athleteId; });
    var out = {};
    LIFTS.forEach(function (l) {
      var e = projectedMax(logs, meets, l, t);
      // The one max every screen shows (app.js workingMax: the block's, else recent training, else a meet).
      // The heavy sets stay the bouncer's reference for the opener (refKg).
      var w = typeof root.workingMax === 'function' ? root.workingMax(athleteId, l) : null;
      if (w && w.kg > 0) { e.max = w.kg; e.source = w.source; e.wm = w; }
      out[l] = e;
    });
    return out;
  }
  // What the plan's warnings read (attemptWarnings): the competition sets of 2+ reps from the last 8 weeks
  // and the last meet done with all three lifts.
  function warnInputs(athleteId) {
    var s = S(), t = today(), since = addDays(t, -56), lifted = {}, last = null;
    LIFTS.forEach(function (l) { lifted[l] = []; });
    (s.workoutLogs || []).forEach(function (x) {
      if (x.athleteId !== athleteId || !lifted[x.lift] || String(x.variant || 'Competition') !== 'Competition') return;
      var d = iso(x.date);
      if (d < since || d > t || num(x.reps) < 2 || !(num(x.weight) > 0)) return;
      lifted[x.lift].push({ kg: num(x.weight), reps: num(x.reps), date: d });
    });
    (s.meets || []).forEach(function (m) {
      if (m.athleteId !== athleteId || planned(m) || iso(m.date) > t) return;
      var tot = num(m.total) || (num(m.squat) && num(m.bench) && num(m.deadlift) ? num(m.squat) + num(m.bench) + num(m.deadlift) : 0);
      if (tot > 0 && (!last || iso(m.date) > iso(last.date))) last = { total: r1(tot), name: m.name || 'last meet', date: iso(m.date) };
    });
    return { lifted: lifted, lastMeet: last };
  }
  // The max each lift's plans and odds stand on (oddsBase over that evidence), and the heavy sets the
  // bouncer reads. → { ev, kg: { squat: … }, ref: { … }, held: { … } }
  function oddsBases(athleteId) {
    var ev = evidence(athleteId), out = { ev: ev, kg: {}, ref: {}, held: {} };
    LIFTS.forEach(function (l) { var b = oddsBase(ev[l]); out.kg[l] = b.kg; out.ref[l] = num(ev[l].refKg); out.held[l] = b.held; });
    return out;
  }
  // One lift's max for the odds on the day (the board, the lifter's meet mode). 0: no odds, never a guess.
  function oddsMax(athleteId, lift) { return athleteId && LIFTS.indexOf(lift) >= 0 ? oddsBase(evidence(athleteId)[lift]).kg : 0; }
  // A fresh plan is the Balanced one (attemptPlans); a saved strategy name picks its own.
  function computePlan(athleteId, strategy, sex) {
    var ob = oddsBases(athleteId), key = { conservative: 'safe', aggressive: 'bold' }[strategy] || 'balanced';
    var pl = attemptPlans(ob.kg, { refByLift: ob.ref }).filter(function (x) { return x.key === key; })[0];
    var p = { v: 1, strategy: pl.strategy, sex: sex || null };
    LIFTS.forEach(function (l) { if (pl.lifts[l]) p[l] = pl.lifts[l].map(function (a) { return a.kg; }); });
    return p;
  }
  // The coach's plan for the lifter's next meet, shaped like athlete.html getMeetPlan (meet mode lifts from it).
  function lifterPlan(athleteId, todayIso) {
    var t = todayIso || today();
    var next = (S().meets || []).filter(function (m) { return m.athleteId === athleteId && planned(m) && iso(m.date) >= t; })
      .sort(function (a, b) { return iso(a.date) < iso(b.date) ? -1 : 1; })[0];
    var p = planOf(next);
    if (!p || !LIFTS.some(function (l) { return Array.isArray(p[l]) && p[l][0]; })) return null;
    var own = p.src === 'lifter';
    var out = { lifts: {}, total: 0, label: own ? 'Your plan' : 'Your coach\'s plan', coach: !own, own: own, meet: next, target: num(p.target) > 0 ? num(p.target) : null };
    LIFTS.forEach(function (l) {
      var a = p[l];
      if (!a || !a[0]) return;
      var att = [0, 1, 2].map(function (i) { return num(a[i]) || rStep(num(a[0]) + i * STEP); });
      out.lifts[l] = { e1: oddsMax(athleteId, l) || (typeof root.bestE1RM === 'function' ? root.bestE1RM(athleteId, l) : 0), attempts: att };
      out.total += Math.max.apply(null, att);
    });
    return out;
  }

  // Aim for a total: the total the field starts on. The lifter's goal total; else where this block's
  // e1RM total is heading by the meet (strengthProjection, as on the lifter page), held to the Balanced
  // plan's total (every third at today's max): the odds stand on today's maxes, and a total-series
  // projection (sets of five in it) can run far past them, so the field would open out of reach.
  // On 2.5 kg; else nothing. → kg | null
  function aimDefault(athleteId, meet) {
    var g = (S().goals || []).filter(function (x) { return x.athleteId === athleteId; })[0];
    var tg = num(g && g.total);
    if (tg >= TGT_MIN && tg <= TGT_MAX) return rStep(tg, 0.5);
    if (meet && meet.date && typeof root.strengthSeries === 'function' && typeof root.strengthProjection === 'function') {
      try {
        var logs = (S().workoutLogs || []).filter(function (l) { return l.athleteId === athleteId; });
        var pr = root.strengthProjection(root.strengthSeries(logs, 'total', { weeks: 12, today: today() }), iso(meet.date));
        var v = pr ? num(pr.value) : 0;
        var ob = oddsBases(athleteId), bal = attemptPlans(ob.kg, { refByLift: ob.ref })[1];
        if (bal && bal.total > 0 && v > bal.total) v = bal.total;
        v = rStep(v);
        if (v >= TGT_MIN && v <= TGT_MAX) return v;
      } catch (e) {}
    }
    return null;
  }
  // A chance in whole percent, never certain and never nothing ("under 1%" below half a percent).
  function chancePct(p) { var n = Math.round(num(p) * 100); return n < 1 ? 'under 1%' : Math.min(99, n) + '%'; }
  // "Chance of 600 now: 52%" for meet day (the board's declare card, the lifter's meet mode): the plan's
  // target against the results so far and the attempts left. lifts / results / bases as totalChanceLive.
  // Banked (the made attempts reach it): "600 made"; past what is left to lift: "600 is out of reach now".
  function chanceNowText(target, lifts, results, bases, unit) {
    var t = num(target);
    if (!(t > 0)) return '';
    var p = totalChanceLive(lifts, results, bases, t);
    if (p == null) return '';
    var tt = targetShown(t, unit), bank = 0, most = 0;
    LIFTS.forEach(function (l) {
      var a = (lifts && lifts[l]) || [], r = (results && results[l]) || [], b = 0, m = 0;
      a.forEach(function (kg, i) { var k = num(kg); if (!(k > 0)) return; var made = madeOf(r[i]); if (made === 1 && k > b) b = k; if (made !== 0 && k > m) m = k; });
      bank += b; most += m;
    });
    if (bank >= t - 1e-9) return tt + ' made';
    if (most < t - 1e-9) return tt + ' is out of reach now';
    return 'Chance of ' + tt + ' now: ' + chancePct(p);
  }

  // ------------------------------------------------------------ the overlay shell
  var openShells = [];
  function shell(title, sub, opts) {
    opts = opts || {};
    var rootEl = E('div', { class: 'md-root' + (opts.cls ? ' ' + opts.cls : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    var head = E('div', { class: 'md-head' });
    var x = E('button', { class: 'md-x', type: 'button', 'aria-label': 'Close' });
    x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    var titles = E('div', { class: 'md-titles' }, E('h2', { class: 'md-title' }, title), sub ? E('div', { class: 'md-sub' }, sub) : null);
    var tools = E('div', { class: 'md-tools' });
    head.appendChild(x); head.appendChild(titles); head.appendChild(tools);
    var body = E('div', { class: 'md-body' });
    rootEl.appendChild(head); rootEl.appendChild(body);
    var closed = false;
    // Captured on document, so the page under the overlay (the desk's single-key shortcuts, its
    // Cmd-K palette) never acts on a key meant for the board. A sheet over the shell has the keys.
    var onKey = function (e) {
      if (openShells[openShells.length - 1] !== api || document.querySelector('.ui-sheet-veil, .md-sheet')) return;
      var t = e.target, typing = !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (opts.onKey) opts.onKey(e);
      if (!typing && (e.metaKey || e.ctrlKey || (e.key.length === 1 && e.key !== ' '))) e.stopPropagation();
    };
    var close = function (force) {
      if (closed) return;
      // The planner asks first when a plan is not saved (opts.beforeClose returns true to hold).
      if (force !== true && opts.beforeClose && opts.beforeClose(function () { close(true); })) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      openShells = openShells.filter(function (s) { return s !== api; });
      rootEl.classList.add('is-leaving');
      setTimeout(function () { rootEl.remove(); }, 160);
      if (!openShells.length) document.documentElement.classList.remove('md-open');
      if (opts.onClose) opts.onClose();
    };
    x.addEventListener('click', function () { close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(rootEl);
    document.documentElement.classList.add('md-open');
    var api = { el: rootEl, head: head, body: body, tools: tools, titles: titles, close: close,
      setTitle: function (t, s) { titles.innerHTML = ''; titles.appendChild(E('h2', { class: 'md-title' }, t)); if (s) titles.appendChild(E('div', { class: 'md-sub' }, s)); } };
    openShells.push(api);
    rootEl.setAttribute('tabindex', '-1');
    setTimeout(function () { try { rootEl.focus({ preventScroll: true }); } catch (e) {} }, 40);
    return api;
  }
  // A small in-shell sheet (confirmations, forms). → close()
  function sheet(title, build) {
    var veil = E('div', { class: 'md-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    var card = E('div', { class: 'md-sheet-card' }, E('h3', { class: 'md-sheet-h' }, title));
    veil.appendChild(card);
    // Removed with the same capture flag it was added with, or every closed sheet keeps eating Escape.
    var close = function () { document.removeEventListener('keydown', onKey, true); veil.remove(); };
    var onKey = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil);
    build(card, close);
    setTimeout(function () { var f = card.querySelector('input, button.md-btn-primary, button'); try { if (f) f.focus({ preventScroll: true }); } catch (e) {} }, 40);
    return close;
  }
  function btn(label, cls, onClick, attrs) {
    var b = E('button', Object.assign({ type: 'button', class: 'md-btn' + (cls ? ' ' + cls : '') }, attrs || {}), label);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function liftDot(l) { return E('span', { class: 'md-dot md-' + l, 'aria-hidden': 'true' }); }
  function unitNow() { return typeof root.getUnit === 'function' ? root.getUnit() : 'kg'; }
  // The odds as every screen shows them: the word, then the chance. Reach (past the max) in amber.
  function oddsTag(o, extra) {
    if (!o) return null;
    return E('span', { class: 'md-odds' + (o.word === 'Reach' ? ' is-reach' : '') + (extra ? ' ' + extra : '') }, E('b', {}, o.word), ' ' + o.pct + '%');
  }
  // The planner's plans by risk as one choice: each with its total and the odds of its thirds. Picked
  // = the plan the attempts are now (planMatch); the coach's own numbers pick none.
  function planChooser(plans, picked, ev, unit, onPick, own, aiming) {
    var wrap = E('div', { class: 'md-plans' });
    var have = plans.length ? LIFTS.filter(function (l) { return plans[0].lifts[l]; }) : [];
    if (!have.length) { wrap.appendChild(E('p', { class: 'md-plans-note' }, 'Plans and their odds show once this block has top sets.')); return wrap; }
    var grp = E('div', { class: 'md-opts', role: 'radiogroup', 'aria-label': 'Attempt plans by risk' });
    plans.forEach(function (pl) {
      var on = picked === pl.key, tot = loadNum(pl.total, unit, 0);
      var odds = pl.thirds.word.toLowerCase() + ', about ' + pl.thirds.pct + '%';
      var said = pl.label + ': ' + tot + ' ' + unitWord(unit) + ' total. ' + (have.length === 1 ? 'The third ' + odds :
        'Each third ' + odds + '; ' + (have.length === 3 ? 'all three' : 'both') + ' about ' + Math.round(pl.totalP * 100) + '%');
      var b = E('button', { type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', class: 'md-opt is-' + pl.key + (on ? ' on' : ''), 'aria-label': said, title: said });
      b.appendChild(E('span', { class: 'md-opt-k' }, pl.label));
      b.appendChild(E('span', { class: 'md-opt-n' }, E('b', {}, String(tot)), E('small', {}, unitWord(unit))));
      b.appendChild(oddsTag(pl.thirds));
      b.addEventListener('click', function () { if (!on) onPick(pl); });
      grp.appendChild(b);
    });
    wrap.appendChild(grp);
    var missing = LIFTS.filter(function (l) { return have.indexOf(l) < 0; });
    // own: the attempts are the coach's own numbers (none of the three), said so the pick isn't thought lost.
    wrap.appendChild(E('p', { class: 'md-plans-note' }, (aiming ? 'Aiming for ' + aiming + '. ' : '') + basisText(ev) + '. Odds shown are for the thirds' +
      (missing.length ? '; no ' + missing.map(function (l) { return LIFT_NAME[l].toLowerCase(); }).join(' or ') + ' max yet' : '') + '.' +
      (own && !aiming ? ' The attempts below are your own.' : '')));
    return wrap;
  }

  // =====================================================================
  // 1. THE ATTEMPT PLANNER
  // =====================================================================
  function openAttemptPlanner(idOrAthlete) {
    var s = S(), t = today();
    var meet = (s.meets || []).find(function (m) { return m.id === idOrAthlete; });
    var athleteId = meet ? meet.athleteId : idOrAthlete;
    if (!meet) {
      meet = (s.meets || []).filter(function (m) { return m.athleteId === athleteId && planned(m) && iso(m.date) >= t; })
        .sort(function (a, b) { return iso(a.date) < iso(b.date) ? -1 : 1; })[0] || null;
    }
    if (!meet) { if (athlete(athleteId)) return planNewMeet(athleteId); say('No lifter or meet to plan'); return null; }
    // Everyone on the roster at the same meet (same name, same day): one planner, a list down the side.
    var grp = groupMeets(s.meets, s.athletes || [], '0000-00-00').find(function (g) { return g.rows.some(function (r) { return r.meetId === meet.id; }); });
    var rows = grp ? grp.rows : [{ meetId: meet.id, athleteId: meet.athleteId, name: (athlete(meet.athleteId) || {}).name || 'Lifter' }];
    // dirty: not saved (a suggested plan too); edited: the coach changed it. Only the coach's own
    // changes are worth a question on close: an untouched suggestion comes back as it was.
    // aim: per meet, Aim for a total ({ kg, text, on }): on once the coach fills the attempts for it (or
    // the saved plan has a target); then the row reads the attempts' own chance and the target saves.
    var st = { sel: meet.id, drafts: {}, dirty: {}, edited: {}, aim: {}, flash: null };
    // The maxes the plans and the odds stand on, read once per lifter while the planner is open: a set
    // logged meanwhile (a lifter training right now, the desk demo's live lifter) counts from the next
    // open, so a pick or Fill never moves the plans under the coach's hand.
    var obs = {};
    var obOf = function (athleteId) { return obs[athleteId] || (obs[athleteId] = oddsBases(athleteId)); };
    rows.forEach(function (r) { obOf(r.athleteId); });
    var dirtyIds = function () { return Object.keys(st.dirty).filter(function (k) { return st.dirty[k]; }); };
    var editedN = function () { return dirtyIds().filter(function (k) { return st.edited[k]; }).length; };
    var touch = function () { st.dirty[st.sel] = true; st.edited[st.sel] = true; };
    var sh = shell(String(meet.name || 'Meet'), [dayText(iso(meet.date)), meet.federation, meet.division].filter(Boolean).join(' · '), { cls: 'md-planner',
      beforeClose: function (leave) {
        var n = dirtyIds().length;
        if (!n || !editedN()) return false;
        sheet(n === 1 ? 'This plan is not saved' : n + ' plans are not saved', function (card, closeSheet) {
          card.appendChild(E('p', { class: 'md-sheet-sub' }, 'Lifters see a plan in meet mode once it is saved.'));
          card.appendChild(btn(n === 1 ? 'Save plan' : 'Save ' + n + ' plans', 'md-btn-primary md-btn-block', function () { closeSheet(); saveAll(leave); }));
          card.appendChild(btn('Close without saving', 'md-btn-quiet md-btn-block', function () { closeSheet(); leave(); }));
        });
        return true;
      } });
    var draft = function (meetId) {
      if (!st.drafts[meetId]) {
        var m = (S().meets || []).find(function (x) { return x.id === meetId; });
        var saved = planOf(m);
        st.drafts[meetId] = saved ? normalizePlan(saved) : computePlan(m.athleteId, 'standard', sexOf(m.athleteId, null, m));
        if (!saved) st.dirty[meetId] = true;   // a fresh plan is unsaved until the coach saves it
      }
      return st.drafts[meetId];
    };
    rows.forEach(function (r) { draft(r.meetId); });
    var list = E('nav', { class: 'md-pl-list', 'aria-label': 'Lifters at this meet' });
    var main = E('div', { class: 'md-pl-main' });
    var foot = E('div', { class: 'md-pl-foot' });
    // One lifter at this meet: no list down the side, the plan has the room.
    sh.body.appendChild(E('div', { class: 'md-pl' + (rows.length < 2 ? ' is-single' : '') }, list, main));
    sh.el.appendChild(foot);

    var paintList = function () {
      list.innerHTML = '';
      rows.forEach(function (r) {
        var m = (S().meets || []).find(function (x) { return x.id === r.meetId; }) || {};
        var d = st.drafts[r.meetId], tot = planTotals(d, {}).total;
        var b = E('button', { type: 'button', class: 'md-pl-item' + (r.meetId === st.sel ? ' on' : ''), 'aria-current': r.meetId === st.sel ? 'true' : 'false' },
          E('span', { class: 'md-pl-name' }, r.name),
          E('span', { class: 'md-pl-meta' }, [m.weightClass || '', tot ? loadText(tot, unitNow(), 0) : 'No numbers yet'].filter(Boolean).join(' · ')),
          E('span', { class: 'md-pl-state' + (st.dirty[r.meetId] && st.edited[r.meetId] ? ' is-dirty' : !st.dirty[r.meetId] && hasPlan(m) ? ' is-saved' : '') },
            st.dirty[r.meetId] ? (st.edited[r.meetId] ? 'Not saved' : 'Suggested') : hasPlan(m) ? 'Planned' : ''));
        b.addEventListener('click', function () { st.sel = r.meetId; paint(); });
        list.appendChild(b);
      });
    };
    var paintMain = function () {
      main.innerHTML = '';
      aimEls = null;
      var m = (S().meets || []).find(function (x) { return x.id === st.sel; });
      var a = athlete(m.athleteId) || { name: 'Lifter' };
      var d = st.drafts[st.sel], unit = unitNow(), ob = obOf(m.athleteId), ev = ob.ev;
      var bw = latestBw(m.athleteId), sex = d.sex || sexOf(m.athleteId, null, m) || 'male';
      var tot = planTotals(d, { bw: bw, sex: sex, federation: m.federation, division: m.division, weightClass: m.weightClass });
      // A max in words, in the viewer's unit (the number only: the unit is the screen's).
      var mx = function (kg) { return String(Math.round(loadNum(kg, unit))); };
      var head = E('div', { class: 'md-pl-head' });
      head.appendChild(E('h3', { class: 'md-pl-who' }, a.name));
      var clsLine = (tot.cls ? tot.cls + ' class' : 'No class yet') + (bw ? ' · weighs ' + kgText(r1(bw)) + ' kg' : '');
      var oc = bw && tot.cls ? overClass(bw, tot.cls) : null;
      head.appendChild(E('div', { class: 'md-pl-cls' }, clsLine, oc && oc.over ? E('span', { class: 'md-pl-over' }, oc.text) : null));
      main.appendChild(head);
      // Plans by risk (Safe · Balanced · Bold), each with its total and the odds of its thirds. A pick
      // fills every attempt below, still the coach's to change; nothing moves until one is picked.
      var plans = attemptPlans(ob.kg, { refByLift: ob.ref }), aim = aimOf(m, d, unit);
      var picked = aim.on ? null : planMatch(plans, d);
      var hasNums = LIFTS.some(function (l) { return (d[l] || []).some(function (v) { return v != null; }); });
      var plansEl = planChooser(plans, picked, ev, unit, function (pl) {
        LIFTS.forEach(function (l) { if (pl.lifts[l]) d[l] = pl.lifts[l].map(function (x) { return x.kg; }); });
        d.strategy = pl.strategy;
        // A plan by risk is a pick of its own: the aim stays in the field, waiting for Fill.
        aim.on = false; delete d.target;
        touch(); haptic('LIGHT'); paint();
      }, !picked && hasNums, aim.on && aim.kg ? targetShown(aim.kg, unit) + ' ' + unitWord(unit) : null);
      // Aim for a total: a target, its chance, Fill, right under the plans by risk (the other way to pick
      // the attempts), the note under both. Only with a max for every lift (the odds need them).
      var aimEl = LIFTS.every(function (l) { return ob.kg[l] > 0; }) ? aimRow(m, d, ob, unit, aim) : null;
      if (aimEl) plansEl.insertBefore(aimEl, plansEl.lastChild);
      main.appendChild(plansEl);
      var grid = E('div', { class: 'md-pl-grid', role: 'table', 'aria-label': 'Attempts' });
      grid.appendChild(E('div', { class: 'md-pl-row md-pl-th', role: 'row' }, E('span', { role: 'columnheader' }, 'Lift'),
        E('span', { role: 'columnheader' }, 'Opener'), E('span', { role: 'columnheader' }, 'Second'), E('span', { role: 'columnheader' }, 'Third')));
      LIFTS.forEach(function (l) {
        var e = ev[l], kg = d[l] || [null, null, null], base = ob.kg[l];
        var row = E('div', { class: 'md-pl-row', role: 'row' });
        var lab = E('div', { class: 'md-pl-lift', role: 'rowheader' }, E('span', { class: 'md-pl-liftname' }, liftDot(l), LIFT_NAME[l]));
        var facts = [];
        if (e.max) facts.push(e.wm ? 'Max ' + mx(e.max) + ', ' + e.wm.label + (e.wm.source === 'meet' && e.wm.meet ? ' (' + e.wm.meet + ')' : '')
          : (e.source === 'heavy' ? 'Max ' + mx(e.max) + ' from heavy sets' : e.source === 'recent' ? 'e1RM ' + mx(e.max) + ', no heavy sets lately' : e.source === 'meet' ? 'Meet best ' + mx(e.max) : 'Best e1RM ' + mx(e.max) + ', none lately'));
        if (e.single) facts.push('single ' + loadNum(e.single.kg, unit) + ', ' + daysBetween(e.single.date, today()) + ' d ago');
        lab.appendChild(E('span', { class: 'md-pl-facts' }, facts.join(' · ') || 'No sets logged yet'));
        if (ob.held[l]) lab.appendChild(E('span', { class: 'md-pl-bounce' }, 'Held to this month\'s heavy sets: ' + mx(base) + ', not ' + mx(e.max)));
        row.appendChild(lab);
        [0, 1, 2].forEach(function (i) {
          var cell = E('div', { class: 'md-pl-cell' + (i === 2 ? ' is-third' : ''), role: 'cell' });
          var setKg = function (v) {
            var a2 = (d[l] || [null, null, null]).slice(); a2[i] = v == null ? null : Math.max(MIN_BAR, Math.min(MAX_KG, rStep(v, 0.5)));
            d[l] = a2; touch(); paint();
          };
          var minus = E('button', { type: 'button', class: 'md-step', 'aria-label': LIFT_NAME[l] + ' ' + ord(i + 1) + ' lighter' }, '−');
          var plus = E('button', { type: 'button', class: 'md-step', 'aria-label': LIFT_NAME[l] + ' ' + ord(i + 1) + ' heavier' }, '+');
          var inp = E('input', { type: 'text', inputmode: 'decimal', class: 'md-kg-in', value: kg[i] == null ? '' : String(loadNum(kg[i], unit)), 'aria-label': LIFT_NAME[l] + ' ' + ord(i + 1) + ' attempt, ' + unitWord(unit), placeholder: '–' });
          // The odds of this attempt, live as the coach types (the same rounding the number gets on Enter).
          var odds = E('span', { class: 'md-pl-odds' });
          var showOdds = function (k) {
            odds.innerHTML = '';
            var o = base > 0 && k >= MIN_BAR && k <= MAX_KG ? attemptOdds(k, base) : null;
            if (o) { odds.appendChild(oddsTag(o)); odds.title = Math.round(k / base * 100) + '% of ' + mx(base) + ' ' + unitWord(unit) + ', the max the odds stand on'; }
            else odds.removeAttribute('title');
          };
          showOdds(num(kg[i]));
          minus.addEventListener('click', function () { setKg(num(kg[i] || (kg[0] || 60)) - STEP); });
          plus.addEventListener('click', function () { setKg(num(kg[i] || (kg[0] || 60)) + STEP); });
          inp.addEventListener('input', function () { var v = inputKg(inp.value, unit); showOdds(num(v)); aimLive(l, i, v); });
          if (st.flash && st.flash[l + i]) inp.classList.add('is-filled');
          inp.addEventListener('change', function () { setKg(inputKg(inp.value, unit)); });
          cell.appendChild(E('span', { class: 'md-pl-n', 'aria-hidden': 'true' }, ['Opener', 'Second', 'Third'][i]));
          cell.appendChild(E('div', { class: 'md-kg-edit' }, minus, inp, plus));
          cell.appendChild(odds);
          row.appendChild(cell);
        });
        grid.appendChild(row);
      });
      main.appendChild(grid);
      // Sanity checks (attemptWarnings): said under the attempts, never a block; the cell they name is marked.
      var wi = warnInputs(m.athleteId), maxBy = {};
      LIFTS.forEach(function (l) { maxBy[l] = num(ev[l] && ev[l].max); });
      var warns = attemptWarnings({ plan: d, max: maxBy, lastMeet: wi.lastMeet, lifted: wi.lifted });
      if (warns.length) {
        var wl = E('ul', { class: 'md-pl-warn', role: 'status', 'aria-label': 'Check these attempts' });
        warns.forEach(function (x) {
          wl.appendChild(E('li', {}, x.text));
          if (x.lift && x.n) {
            var inp = grid.querySelector('input[aria-label^="' + LIFT_NAME[x.lift] + ' ' + ord(x.n) + ' "]');
            if (inp) { inp.classList.add('is-warn'); if (inp.parentNode) inp.parentNode.classList.add('is-warn'); inp.title = x.text; }
          }
        });
        main.appendChild(wl);
      }
      // One line of totals: every number once.
      var sum = E('div', { class: 'md-pl-sum' });
      sum.appendChild(E('div', { class: 'md-sum-cell' }, E('span', {}, 'Total'), E('b', {}, tot.total ? String(loadNum(tot.total, unit, 0)) : '–'), E('small', {}, unitWord(unit))));
      sum.appendChild(E('div', { class: 'md-sum-cell' }, E('span', {}, 'Opening'), E('b', {}, tot.opening ? String(loadNum(tot.opening, unit, 0)) : '–'), E('small', {}, unitWord(unit))));
      sum.appendChild(E('div', { class: 'md-sum-cell' }, E('span', {}, tot.score.label), E('b', {}, tot.score.points ? tot.score.points.toFixed(1) : '–')));
      var sexBtn = E('button', { type: 'button', class: 'md-link', 'aria-label': 'Scored as ' + sex + '. Change' }, 'Scored as ' + (sex === 'female' ? 'female' : 'male'));
      sexBtn.addEventListener('click', function () { d.sex = sex === 'female' ? 'male' : 'female'; touch(); paint(); });
      sum.appendChild(E('div', { class: 'md-sum-note' }, bw ? '' : 'Score after a weigh-in · ', sexBtn));
      main.appendChild(sum);
      var note = E('textarea', { class: 'md-note', rows: '2', maxlength: '280', placeholder: 'A note for ' + first(a.name) + ' (optional): “Open light, the third is the meet.”', 'aria-label': 'Note for the lifter' });
      note.value = d.note || '';
      note.addEventListener('input', function () { d.note = note.value; touch(); paintFoot(); paintList(); });
      main.appendChild(note);
    };
    // ---------- Aim for a total ----------
    var aimEls = null;   // the row's chance line, while it is on screen (aimLive writes it in place)
    var aimOf = function (m, d, unit) {
      if (!st.aim[m.id]) {
        var kg = d.target ? num(d.target) : aimDefault(m.athleteId, m);
        st.aim[m.id] = { kg: kg || null, text: kg ? targetShown(kg, unit) : '', on: !!d.target };
      }
      return st.aim[m.id];
    };
    // What the row says: { text, likely } (likely: the out-of-reach total worth aiming at instead).
    var aimSays = function (d, ob, aim, override) {
      if (!(aim.kg > 0)) return { text: 'Type a total' };
      var best = planForTotal(aim.kg, ob.kg, { refByLift: ob.ref });
      if (!best) return { text: '' };
      if (best.outOfReach) return { text: 'Out of reach', likely: best.likely };
      if (!aim.on) return { text: chancePct(best.p) + ' chance', best: best };
      var lifts = {};
      LIFTS.forEach(function (l) { lifts[l] = (d[l] || []).slice(); });
      if (override) lifts[override.lift][override.i] = override.kg;
      var p = totalChance(lifts, ob.kg, aim.kg), u = unitNow();
      // Thirds that don't add up to the target can never make it: say what they come to.
      var top = 0; LIFTS.forEach(function (l) { top += Math.max.apply(null, [0].concat(lifts[l].map(num))); });
      if (top < aim.kg - 1e-9) return { text: 'Thirds add up to ' + targetShown(top, u), best: best };
      return { text: p == null ? '' : 'Chance of ' + targetShown(aim.kg, u) + ': ' + chancePct(p), best: best };
    };
    var paintAim = function (said, unit) {
      if (!aimEls) return;
      aimEls.p.innerHTML = '';
      aimEls.p.appendChild(document.createTextNode(said.text));
      if (said.likely) {
        var lk = E('button', { type: 'button', class: 'md-link md-aim-likely' }, targetShown(said.likely, unit) + ' is likely');
        lk.addEventListener('click', function () { aimEls.setTarget(targetShown(said.likely, unit)); });
        aimEls.p.appendChild(document.createTextNode(' · '));
        aimEls.p.appendChild(lk);
      }
      aimEls.p.classList.toggle('is-out', !!said.likely || said.text === 'Out of reach');
      aimEls.fill.disabled = !said.best;
      aimEls.fill.title = said.best ? 'Fill the attempts with the best chance of ' + targetShown(aimEls.aim.kg, unit) + ' ' + unitWord(unit) + ' (' + chancePct(said.best.p) + ')' : '';
    };
    // An attempt being typed: the aimed chance follows it, in place.
    var aimLive = function (lift, i, kg) {
      if (!aimEls || !aimEls.aim.on) return;
      var m = (S().meets || []).find(function (x) { return x.id === st.sel; });
      paintAim(aimSays(st.drafts[st.sel], obOf(m.athleteId), aimEls.aim, kg == null ? null : { lift: lift, i: i, kg: kg }), unitNow());
    };
    var aimRow = function (m, d, ob, unit, aim) {
      var row = E('div', { class: 'md-aim', role: 'group', 'aria-label': 'Aim for a total' });
      var words = E('div', { class: 'md-aim-k' }, E('span', { class: 'md-aim-t' }, 'Aim for a total'));
      var chance = E('span', { class: 'md-aim-p', role: 'status', 'aria-live': 'polite' });
      words.appendChild(chance);
      var inp = E('input', { type: 'text', inputmode: 'decimal', class: 'md-aim-kg', value: aim.text, placeholder: '–', 'aria-label': 'Total to aim for, ' + unitWord(unit), maxlength: '7' });
      var fill = btn('Fill', 'md-aim-fill', function () {
        var r = aim.kg > 0 ? planForTotal(aim.kg, ob.kg, { refByLift: ob.ref }) : null;
        if (!r || r.outOfReach) return;
        var flash = {};
        LIFTS.forEach(function (l) {
          if (!r.lifts[l]) return;
          r.lifts[l].forEach(function (kg, i) { if (num((d[l] || [])[i]) !== kg) flash[l + i] = 1; });
          d[l] = r.lifts[l].slice();
        });
        d.strategy = 'conservative'; d.target = aim.kg; aim.on = true;
        st.flash = flash;
        touch(); haptic('MEDIUM'); paint();
        st.flash = null;
      });
      aimEls = { p: chance, fill: fill, aim: aim, setTarget: function (text) {
        inp.value = text; aim.text = text; aim.kg = targetKg(text, unit);
        if (aim.on) { if (aim.kg) d.target = aim.kg; else { aim.on = false; delete d.target; } touch(); }
        paint();
      } };
      inp.addEventListener('input', function () {
        aim.text = inp.value; aim.kg = targetKg(inp.value, unit);
        paintAim(aimSays(d, ob, aim), unit);
      });
      inp.addEventListener('change', function () { aimEls.setTarget(inp.value); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
      row.appendChild(words);
      row.appendChild(E('div', { class: 'md-aim-in' }, inp, E('span', { class: 'md-aim-u', 'aria-hidden': 'true' }, unitWord(unit))));
      row.appendChild(fill);
      paintAim(aimSays(d, ob, aim), unit);
      return row;
    };
    var paintFoot = function () {
      foot.innerHTML = '';
      var n = Object.keys(st.dirty).filter(function (k) { return st.dirty[k]; }).length;
      var m = (S().meets || []).find(function (x) { return x.id === st.sel; });
      var who = first((athlete(m.athleteId) || {}).name);
      var note = !n ? who + ' sees this plan in meet mode'
        : editedN() ? (n === 1 ? 'One plan not saved' : n + ' plans not saved')
        : n === 1 ? 'Suggested from the block. Save it and ' + who + ' sees it in meet mode' : n + ' suggested plans. Save them and your lifters see them in meet mode';
      foot.appendChild(E('span', { class: 'md-foot-note' }, note));
      var save = btn(n > 1 ? 'Save ' + n + ' plans' : 'Save plan', 'md-btn-primary', function () { saveAll(); });
      if (!n) save.disabled = true;
      foot.appendChild(save);
    };
    var paint = function () { paintList(); paintMain(); paintFoot(); };
    var saveAll = function (then) {
      var ids = Object.keys(st.dirty).filter(function (k) { return st.dirty[k]; });
      var by = me() && me().name ? String(me().name).slice(0, 60) : '';
      var chain = Promise.resolve(), local = 0;
      ids.forEach(function (id) {
        var dd = Object.assign({}, st.drafts[id], { at: new Date().toISOString(), by: by });
        if (!(st.aim[id] && st.aim[id].on)) delete dd.target;
        var plan = normalizePlan(dd);
        chain = chain.then(function () {
          var put = function () { if (root.Store) root.Store.update(function (x) { (x.meets || []).forEach(function (mm) { if (mm.id === id) mm.attemptPlan = plan; }); }); st.dirty[id] = false; st.edited[id] = false; };
          if (isDemo() || !root.DB || !root.DB.saveAttemptPlan) { put(); return; }
          return root.DB.saveAttemptPlan(id, plan).then(function (r) {
            if (r && r.ok) { put(); var lp = localPlans(); if (lp[id]) { delete lp[id]; lsSet(LOCAL_PLANS, lp); } return; }
            if (r && r.notReady) { var lp2 = localPlans(); lp2[id] = plan; lsSet(LOCAL_PLANS, lp2); put(); local++; return; }
            throw (r && r.error) || new Error('save failed');
          });
        });
      });
      chain.then(function () {
        say(local ? 'Saved on this laptop. Lifters see plans once the meet-day update is installed' : ids.length > 1 ? ids.length + ' plans saved' : 'Plan saved');
        if (typeof then === 'function') then(); else paint();
      }, function (e) { console.warn('saveAttemptPlan', e); say('Could not save. Try again'); paint(); });
    };
    paint();
    return sh;
  }
  // No planned meet yet: name it and date it first (a planned meet, never a result).
  function planNewMeet(athleteId) {
    var a = athlete(athleteId) || { name: 'Lifter' };
    sheet('Plan a meet for ' + first(a.name), function (card, close) {
      var name = E('input', { type: 'text', class: 'md-in', maxlength: '80', placeholder: 'Meet name', 'aria-label': 'Meet name' });
      var date = E('input', { type: 'date', class: 'md-in', 'aria-label': 'Meet date', min: today() });
      var fed = E('input', { type: 'text', class: 'md-in', maxlength: '40', placeholder: 'Federation (USAPL, Powerlifting America…)', 'aria-label': 'Federation' });
      card.appendChild(E('div', { class: 'md-form' }, name, date, fed));
      var go = btn('Plan attempts', 'md-btn-primary md-btn-block', function () {
        var m = { athleteId: athleteId, name: String(name.value || '').trim().slice(0, 80), date: date.value, federation: String(fed.value || '').trim().slice(0, 40), status: 'planned', planned: true,
          weightClass: '', division: '', bodyweight: null, squat: null, bench: null, deadlift: null, notes: '' };
        if (!m.name || !m.date) { say('Give the meet a name and a date'); return; }
        go.disabled = true;
        var put = function (saved) { root.Store.update(function (x) { (x.meets = x.meets || []).push(saved); }); close(); openAttemptPlanner(saved.id); };
        if (isDemo() || !root.DB || !root.DB.savePlannedMeet) { put(Object.assign({ id: 'demo-pm-' + Date.now() }, m)); return; }
        root.DB.savePlannedMeet(m).then(function (r) {
          if (r && r.ok) put(r.meet);
          else { go.disabled = false; say(r && r.notReady ? 'Planned meets need the meet-calendar update first' : 'Could not save. Try again'); }
        });
      });
      card.appendChild(go);
    });
    return null;
  }

  // =====================================================================
  // 2. THE MEET-DAY BOARD: data (demo stand-in / Supabase / this device)
  // =====================================================================
  function boardKey(id) { return 'powa-md-' + id; }
  function localBoardsKey() { return 'powa-md-local-' + ((me() && me().id) || 'x'); }
  var _lastStamp = 0;
  function stamp() { var t = Math.max(Date.now(), _lastStamp + 1); _lastStamp = t; return new Date(t).toISOString(); }
  // The demo meet day: today's meet for the lifters whose planned meet IS today, and only them, so the
  // demo tells one story (their blocks end this week and count down to it; everyone else's programs
  // and the Meets list follow their own meets). Tom (the phone demo's), Priya and Callum (the desk's:
  // a guest row on the phone) and the lifter demo's own Demo Lifter, so a second tab on
  // athlete.html?demo=1 sees its next attempt move as the board is marked.
  var DEMO_LIFTERS = [
    { id: 'md-l1', athleteId: 'demo-d2', name: 'Priya Shah', sex: 'female', flight: 'A', lot: 1, bodyweight: 62.4, base: [115, 67.5, 147.5] },
    { id: 'md-l2', athleteId: 'demo-athlete', name: 'Demo Lifter', sex: 'male', flight: 'A', lot: 2, bodyweight: 81.9, base: [180, 122.5, 215] },
    { id: 'md-l3', athleteId: 'demo-a3', name: 'Tom Boyle', sex: 'male', flight: 'B', lot: 3, bodyweight: 103.8, base: [215, 145, 262.5] },
    { id: 'md-l4', athleteId: 'demo-d7', name: 'Callum Ward', sex: 'male', flight: 'B', lot: 4, bodyweight: 92.4, base: [195, 135, 240] }
  ];
  var DEMO_V = 6;   // a day seeded by an older demo (other lifters, the old plans, USAPL before 18 Dec) is seeded again
  function demoSeed() {
    var srv = lsGet(DEMO_SRV);
    if (srv && srv.day && srv.day.date === today() && srv.v === DEMO_V) return srv;
    // A fixed morning, like a real schedule (P3 review: it started 25 minutes from whenever the demo opened):
    // weigh-ins from 8:00, flight A on the platform at 10:00, flight B after A's squats at 10:45.
    var t = today(), start = new Date(t + 'T10:00:00').getTime();
    var day = { id: DEMO_ID, name: 'Riverside Open', date: t, federation: 'British Powerlifting', division: 'Classic Open', status: 'setup', sec: 60,
      breakSec: BREAK_SEC,
      // The venue's flights are bigger than the coach's team: ten in A and twelve in B, two of each ours.
      flights: { A: { start: new Date(start).toISOString(), size: 10 }, B: { start: new Date(start + 45 * 60000).toISOString(), size: 12 } } };
    var lifters = DEMO_LIFTERS.map(function (d) {
      var a = athlete(d.athleteId);
      // One bodyweight per lifter (P3 review #4): a lifter on the roster weighs what their latest weigh-in says, the
      // number Overview and Messages show, with its date; the class is the one their meet entry says.
      var wi = a ? lastWeighIn(d.athleteId) : null, bw = wi ? wi.kg : d.bodyweight;
      var entry = (S().meets || []).find(function (m) { return m.id === 'demo-md-meet-' + d.id; });
      return { id: d.id, athleteId: d.athleteId, name: d.name, sex: d.sex, flight: d.flight, lot: d.lot, bodyweight: bw, bwAt: wi ? wi.date : null,
        weightClass: (entry && entry.weightClass) || (typeof root.weightClassFor === 'function' ? root.weightClassFor(bw, d.sex) : ''), meetId: 'demo-md-meet-' + d.id,
        rack: d.flight === 'A' ? { squat: '9', safety: '4', bench: '3', blocks: d.sex === 'female' ? 'yes' : '' } : { squat: '12', safety: '6', bench: '4', blocks: '' }, known: !!a };
    });
    var cells = {};
    // Each lifter's Balanced plan (attemptPlans), on their own block where this demo has one, else on
    // the demo's numbers for them: the planner then opens on the same plan, Balanced picked.
    lifters.forEach(function (l, i) {
      var ob = oddsBases(l.athleteId), base = {}, ref = {};
      LIFTS.forEach(function (lift, li) {
        if (ob.kg[lift] > 0) { base[lift] = ob.kg[lift]; ref[lift] = ob.ref[lift]; } else base[lift] = DEMO_LIFTERS[i].base[li];
      });
      var bal = attemptPlans(base, { refByLift: ref })[1];
      LIFTS.forEach(function (lift) {
        [1, 2, 3].forEach(function (n) {
          cells[attemptKey(l.id, lift, n)] = { lifterId: l.id, lift: lift, n: n, kg: bal.lifts[lift][n - 1].kg, status: 'planned', changes: 0, at: 0, srvAt: stamp() };
        });
      });
    });
    srv = { v: DEMO_V, day: day, lifters: lifters, srv: cells };
    lsSet(DEMO_SRV, srv);
    lsSet(boardKey(DEMO_ID), null);
    return srv;
  }
  // The demo coach's roster carries the board's planned meets (dates, never results) so Finish has
  // something to turn into a result, and the Meets list shows today's meet.
  function demoStoreMeets(srv) {
    if (!root.Store || !isDemo()) return;
    var ids = (S().athletes || []).map(function (a) { return a.id; }).concat(me() ? [me().id] : []);
    root.Store.update(function (x) {
      x.meets = x.meets || [];
      srv.lifters.forEach(function (l) {
        if (ids.indexOf(l.athleteId) < 0) return;
        var plan = { v: 1, strategy: 'standard', sex: l.sex };
        LIFTS.forEach(function (lift) { plan[lift] = [1, 2, 3].map(function (n) { var c = srv.srv[attemptKey(l.id, lift, n)]; return c ? c.kg : null; }); });
        // Aim for a total: the coach aimed each plan a little under its thirds (5 kg steps), so the board
        // and the lifter's meet mode show "Chance of … now" from the first attempt.
        var thirds = planTotals(plan, {}).total;
        if (thirds > 0) plan.target = Math.floor((thirds - 7.5) / 5) * 5;
        // The demo seeds already plan today's meet for these lifters (same id): it gets the attempts.
        var had = x.meets.find(function (m) { return m.id === l.meetId; });
        if (had) { if (!had.attemptPlan) had.attemptPlan = plan; return; }
        x.meets.push({ id: l.meetId, athleteId: l.athleteId, name: srv.day.name, date: srv.day.date, status: 'planned', planned: true, federation: srv.day.federation,
          division: srv.day.division, weightClass: l.weightClass, weighIn: '2h', weighInAt: null, bodyweight: null, squat: null, bench: null, deadlift: null, notes: '', attemptPlan: plan });
      });
    });
  }

  // The shared demo seed carries every demo's lifters (the lifter demo's own Demo Lifter rides along for
  // a second tab on athlete.html?demo=1). A board shows only this viewer's own: their roster, themselves
  // and the guests added on it, so a coach never sees a stranger on their board.
  function demoOwn(lifters) { return (lifters || []).filter(function (l) { return !l.athleteId || !!athlete(l.athleteId); }); }
  // Writing the board back keeps the other demo's lifters in the seed.
  function demoShared(had) { return B.lifters.concat((had || []).filter(function (l) { return l.athleteId && !athlete(l.athleteId); })); }

  // Board state. mode: 'demo' (the stand-in above), 'remote' (Supabase), 'local' (this device only:
  // before the migration). Everything is kept in localStorage first: the board opens and marks
  // offline, and the outbox goes up when the wifi is back.
  var B = null;
  function persist() {
    if (B) lsSet(boardKey(B.id), { day: B.day, lifters: B.lifters, cells: B.cells, outbox: B.outbox, lastLive: B.lastLive || {}, dirtyLifters: B.dirtyLifters || {},
      dirtyDay: !!B.dirtyDay, pendingCreate: !!B.pendingCreate, at: Date.now() });
  }
  function loadBoard(id) {
    var saved = lsGet(boardKey(id)) || {};
    var mode = id === DEMO_ID ? 'demo' : String(id).indexOf('local-') === 0 ? 'local' : 'remote';
    var b = { id: id, mode: mode, day: saved.day || null, lifters: saved.lifters || [], cells: saved.cells || {}, outbox: saved.outbox || {}, lastLive: saved.lastLive || {},
      dirtyLifters: saved.dirtyLifters || {}, dirtyDay: !!saved.dirtyDay, pendingCreate: !!saved.pendingCreate,
      sync: 'idle', err: null, retry: 0, view: 'board', flight: null, sel: null, draft: null };
    if (mode === 'demo') {
      var srv = demoSeed();
      demoStoreMeets(srv);
      b.day = srv.day; b.lifters = demoOwn(srv.lifters);
      b.cells = mergeIncoming(b.cells, b.outbox, Object.keys(srv.srv).map(function (k) { return Object.assign({ key: k }, srv.srv[k]); }));
    }
    return b;
  }
  // The order on the board and the clock it runs on (the venue's other lifters, the seconds an
  // attempt and the break between lifts are the coach's settings on the Lifters tab).
  function boardOrder() { return liftingOrder(B.lifters, B.cells, B.day && B.day.flights); }
  // The board's clock. A real meet runs on the wall clock. The demo runs on its own morning (P3 review: its
  // clock was the time of day the demo opened): 20 minutes before the first flight until anything is called,
  // then the moment the last called attempt finished, on the meet's schedule, so it only ever moves forward.
  function boardNow() { return B && B.mode === 'demo' ? demoClock(boardOrder(), B.day) : Date.now(); }
  function demoClock(order, day) {
    var st = flightStarts(day), first = Infinity;
    Object.keys(st).forEach(function (k) { if (st[k] < first) first = st[k]; });
    if (!isFinite(first)) return Date.now();
    var t0 = first - 20 * 60000, last = -1;
    order.forEach(function (e, i) { if (isResult(e.status)) last = i; });
    if (last < 0) return t0;
    var sched = etas(order.map(function (e) { return Object.assign({}, e, { status: 'planned' }); }), clockOpts(day, t0));
    return sched[last] + ((day && day.sec) || SEC_PER_ATTEMPT) * 1000;
  }
  function clockOpts(day, now) { return { now: now, starts: flightStarts(day), sec: (day && day.sec) || SEC_PER_ATTEMPT, breakSec: day && day.breakSec != null ? day.breakSec : BREAK_SEC }; }
  // Server lifters with this laptop's unsent fields kept (per field), plus lifters added here and not sent yet.
  function mergeLifters(serverLifters, b) {
    var local = {}; b.lifters.forEach(function (l) { local[l.id] = l; });
    var seen = {};
    var out = serverLifters.map(function (l) { seen[l.id] = 1; return b.dirtyLifters[l.id] ? mergeLifter(l, local[l.id], b.dirtyLifters[l.id]) : l; });
    b.lifters.forEach(function (l) { if (!seen[l.id] && b.dirtyLifters[l.id] && b.dirtyLifters[l.id]._new) out.push(l); });
    return out;
  }
  function pull() {
    if (!B || B.mode !== 'remote' || B.pendingCreate || !online() || !root.DB || !root.DB.getMeetDay) return Promise.resolve();
    var id = B.id;
    return root.DB.getMeetDay(id).then(function (r) {
      if (!B || B.id !== id || !r || !r.ok) return;
      // A flight start or setting still waiting to go up keeps this laptop's version.
      B.day = B.dirtyDay && B.day ? Object.assign({}, r.day, { flights: B.day.flights, sec: B.day.sec, breakSec: B.day.breakSec }) : r.day;
      B.lifters = mergeLifters(r.lifters, B);
      B.cells = mergeIncoming(B.cells, B.outbox, r.attempts.map(function (a) { return Object.assign({ key: attemptKey(a.lifterId, a.lift, a.n) }, a); }));
      if (B.day.status === 'done') dropOutbox(B, true);
      persist(); paintBoard();
    }).catch(function () {});
  }
  // What each lifter's phone shows (pushed with the marks in remote mode; computed in the demo).
  function liveFor(lifters, cells, day, now) {
    var order = liftingOrder(lifters, cells, day && day.flights), t = etas(order, clockOpts(day, now)), out = {};
    lifters.forEach(function (l) {
      var o = outFor(order, l.id);
      if (!o) { out[l.id] = { done: true }; return; }
      var opener = cells[attemptKey(l.id, o.entry.lift, 1)];
      out[l.id] = { lift: o.entry.lift, n: o.entry.n, kg: o.entry.kg, status: o.entry.status, out: o.out, eta: t[o.index], flight: o.entry.flight, opener: opener ? opener.kg : null };
    });
    return out;
  }
  function flightStarts(day) {
    var o = {}, f = (day && day.flights) || {};
    Object.keys(f).forEach(function (k) { var ms = Date.parse(f[k] && f[k].start); if (isFinite(ms)) o[k] = ms; });
    return o;
  }
  // The meet was finished on another device: marks still queued here can never go up. Say so once.
  function dropOutbox(b, quiet) {
    var n = Object.keys(b.outbox).length;
    b.outbox = {}; b.day = Object.assign({}, b.day, { status: 'done' }); b.sync = 'saved';
    if (n) say('The meet was finished on another device. ' + (n === 1 ? 'One mark made here was' : n + ' marks made here were') + ' not saved');
    else if (!quiet) say('The meet was finished on another device');
  }
  function lostText(lost) {
    var x = lost[0], l = B.lifters.find(function (y) { return y.id === x.lifterId; }) || {};
    var what = x.kept === 'good' ? 'a good lift' : x.kept === 'no' ? 'no lift' : x.kept === 'declared' ? kgText(x.kg) + ' kg' : 'planned';
    return (l.name || 'A lifter') + '\'s ' + ord(x.n) + ' ' + LIFT_NAME[x.lift].toLowerCase() + ' was called ' + what + ' on the other laptop' + (lost.length > 1 ? ' (and ' + (lost.length - 1) + ' more)' : '');
  }
  var flushTimer = null, flushing = null;
  function scheduleFlush(ms) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms == null ? 250 : ms); }
  function retryLater(b) { b.retry = Math.min(5, b.retry + 1); b.sync = online() ? 'retry' : 'offline'; paintSync(); scheduleFlush([2, 5, 10, 20, 30, 30][b.retry] * 1000); }
  // A board started on this laptop goes up first (its ids were made here, so marks made before that
  // are already keyed to the server's rows). Before the migration it waits: the board works here.
  function ensureCreated(b) {
    if (!b.pendingCreate) return Promise.resolve(true);
    return root.DB.createMeetDay(b.day, b.lifters).then(function (r) {
      if (B !== b) return false;
      if (r && r.ok) {
        b.pendingCreate = false;
        Object.keys(b.dirtyLifters).forEach(function (id) { var d = Object.assign({}, b.dirtyLifters[id]); delete d._new; b.dirtyLifters[id] = d; });
        forgetPending(b.id); persist();
        if (_meetsHost && document.body.contains(_meetsHost)) try { renderMeetsScreen(_meetsHost); } catch (e) {}
        return true;
      }
      if (r && r.notReady) { b.sync = 'local'; paintSync(); return false; }
      retryLater(b); return false;
    }, function () { retryLater(b); return false; });
  }
  // Lifter fields and day settings changed here (online or not) go up before the marks: a guest's
  // row must exist before its attempts can.
  function pushLifters(b) {
    var jobs = [];
    if (b.dirtyDay) {
      var dv = b.dirtyDayV || 0;
      jobs.push(root.DB.updateMeetDay(b.id, { flights: b.day.flights, sec: b.day.sec, breakSec: b.day.breakSec }).then(function (r) { if (r && r.ok && (b.dirtyDayV || 0) === dv) b.dirtyDay = false; }));
    }
    Object.keys(b.dirtyLifters).forEach(function (id) {
      var d = b.dirtyLifters[id], l = b.lifters.find(function (x) { return x.id === id; });
      if (!l) { delete b.dirtyLifters[id]; return; }
      var v = d._v;
      var q = d._new ? root.DB.insertMeetDayLifter(l, b.id) : root.DB.patchMeetDayLifter(id, b.id, lifterPatch(l, d));
      jobs.push(q.then(function (r) {
        if (!r || !r.ok) return;
        var now2 = b.dirtyLifters[id];
        if (now2 && now2._v === v) delete b.dirtyLifters[id];
        else if (now2) { now2 = Object.assign({}, now2); delete now2._new; b.dirtyLifters[id] = now2; }
      }, function () {}));
    });
    return Promise.all(jobs).then(function () { if (B === b) persist(); });
  }
  function flush() {
    if (!B) return Promise.resolve();
    if (flushing) return flushing.then(function () { return flush(); });
    var b = B;
    if (b.mode === 'local') { b.sync = 'local'; paintSync(); return Promise.resolve(); }
    if (!online()) { b.sync = 'offline'; paintSync(); return Promise.resolve(); }
    var sent = outgoing(b.outbox, b.cells);
    if (b.mode === 'demo') {
      if (!sent.length) { b.sync = 'saved'; paintSync(); return Promise.resolve(); }
      var srv = lsGet(DEMO_SRV) || demoSeed();
      var s = serverApply(srv.srv, sent, stamp);
      srv.srv = s.srv;
      if (s.rows.some(function (r) { return isResult(r.status); }) && srv.day.status === 'setup') srv.day.status = 'live';
      lsSet(DEMO_SRV, srv);
      var af = afterFlush(b.cells, b.outbox, sent, s.rows);
      b.cells = af.cells; b.outbox = af.outbox; b.day = Object.assign({}, b.day, { status: srv.day.status }); b.sync = Object.keys(b.outbox).length ? 'pending' : 'saved';
      persist(); paintBoard();
      return Promise.resolve();
    }
    var run = ensureCreated(b).then(function (created) {
      if (!created || B !== b) return;
      return pushLifters(b).then(function () {
        if (B !== b) return;
        // remote: the marks and what changed on each lifter's phone.
        // A guest whose row has not gone up yet keeps its cells queued (the server would skip them).
        sent = outgoing(b.outbox, b.cells).filter(function (c) { return !(b.dirtyLifters[c.lifterId] && b.dirtyLifters[c.lifterId]._new); });
        var live = liveFor(b.lifters, b.cells, b.day, b.mode === 'demo' ? demoClock(liftingOrder(b.lifters, b.cells, b.day && b.day.flights), b.day) : Date.now()), liveRows = [];
        Object.keys(live).forEach(function (id) {
          if (b.dirtyLifters[id] && b.dirtyLifters[id]._new) return;   // not on the server yet
          var v = Object.assign({}, live[id]); if (v.eta) v.eta = Math.round(v.eta / 60000) * 60000;   // a minute is precise enough
          if (JSON.stringify(v) !== JSON.stringify(b.lastLive[id])) { liveRows.push({ id: id, live: v }); }
        });
        var pendingL = Object.keys(b.dirtyLifters).length;
        if (!sent.length && !liveRows.length) { b.sync = pendingL ? 'pending' : 'saved'; paintSync(); if (pendingL) retryLater(b); return; }
        b.sync = 'saving'; paintSync();
        return root.DB.syncMeetDay(b.id, sent, liveRows).then(function (r) {
          if (B !== b) return;
          if (r && r.ok) {
            var af2 = afterFlush(b.cells, b.outbox, sent, r.cells.map(function (c) { return Object.assign({ key: attemptKey(c.lifterId, c.lift, c.n) }, c); }));
            b.cells = af2.cells; b.outbox = af2.outbox; b.retry = 0;
            // Sent and not answered: the server refused the cell (a lifter no longer on the roster, a
            // row removed). It never goes up, so it leaves the outbox instead of retrying forever.
            var answered = {}; r.cells.forEach(function (c) { answered[attemptKey(c.lifterId, c.lift, c.n)] = 1; });
            var refused = sent.filter(function (c) { return !answered[c.key] && b.outbox[c.key] && num(b.cells[c.key] && b.cells[c.key].at) <= num(c.at); });
            refused.forEach(function (c) { delete b.outbox[c.key]; });
            if (refused.some(function (c) { return c.status !== 'planned'; })) say(refused.length === 1 ? 'One mark was not saved: that lifter is no longer on your roster' : refused.length + ' marks were not saved: those lifters are no longer on your roster');
            var lost = af2.lost.filter(function (x) { return x.mine !== 'planned'; });
            if (lost.length) say(lostText(lost));
            liveRows.forEach(function (x) { b.lastLive[x.id] = x.live; });
            b.sync = Object.keys(b.outbox).length || Object.keys(b.dirtyLifters).length ? 'pending' : 'saved';
            persist(); paintBoard();
            if (Object.keys(b.outbox).length || Object.keys(b.dirtyLifters).length) scheduleFlush(Object.keys(b.dirtyLifters).length ? 3000 : 400);
          } else if (r && r.finished) { dropOutbox(b); persist(); paintBoard(); pull(); }
          else if (r && r.notReady) { b.sync = 'local'; paintSync(); }
          else retryLater(b);
        });
      });
    }).catch(function (e) { console.warn('meetday flush', e); if (B === b) retryLater(b); });
    flushing = run.then(function () { flushing = null; }, function () { flushing = null; });
    return run;
  }
  function act(action) {
    if (!B || B.day.status === 'done') return false;
    var r = applyAction(B.cells, action, Date.now());
    if (!r.ok) {
      if (r.reason === 'floor') say('At least ' + kgText(r.floor) + ' kg for this attempt');
      else if (r.reason === 'taken') say('That attempt is done. Undo the call first');
      return false;
    }
    B.cells = r.cells; B.outbox = queue(B.outbox, r.keys, B.cells);
    persist();
    if (action.type === 'good' || action.type === 'no') haptic(action.type === 'good' ? 'MEDIUM' : 'HEAVY');
    paintBoard(); scheduleFlush();
    return true;
  }

  // =====================================================================
  // 2b. THE BOARD (UI)
  // =====================================================================
  var BS = null;   // the board's shell + panes
  function openMeetDayBoard(meetDayId) {
    if (!meetDayId) return null;
    if (BS) { try { BS.sh.close(); } catch (e) {} }
    B = loadBoard(meetDayId);
    if (!B.day && B.mode !== 'remote') { say('That meet day is not on this device'); B = null; return null; }
    var sh = shell(B.day ? B.day.name : 'Meet day', '', { cls: 'md-board-root', onKey: boardKey_, onClose: function () {
      if (BS && BS.unsub) BS.unsub();
      window.removeEventListener('storage', onStorage); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline);
      clearInterval(BS && BS.tick); BS = null; B = null;
    } });
    BS = { sh: sh, tick: null, unsub: null };
    var syncChip = E('span', { class: 'md-sync', role: 'status', 'aria-live': 'polite' });
    var printB = btn('Print cards', 'md-btn-quiet', function () { printCards(); }, { title: 'Attempt cards for the table (P)' });
    var finB = btn('Finish meet', 'md-btn-quiet', function () { openFinish(); });
    // The iPhone app's web view can't print (window.print does nothing there): the cards print from a laptop.
    var canPrint = !inAppShell();
    sh.tools.appendChild(syncChip); if (canPrint) sh.tools.appendChild(printB); sh.tools.appendChild(finB);
    var tabs = E('div', { class: 'md-tabs', role: 'tablist', 'aria-label': 'Meet day' });
    var main = E('div', { class: 'md-board-main' });
    sh.body.appendChild(tabs); sh.body.appendChild(main);
    Object.assign(BS, { syncChip: syncChip, tabs: tabs, main: main, printB: printB, finB: finB });
    var onStorage = function (e) {
      if (!B || B.mode !== 'demo' || e.key !== DEMO_SRV) return;
      var srv = lsGet(DEMO_SRV); if (!srv) return;
      B.day = srv.day; B.lifters = demoOwn(srv.lifters);
      B.cells = mergeIncoming(B.cells, B.outbox, Object.keys(srv.srv).map(function (k) { return Object.assign({ key: k }, srv.srv[k]); }));
      persist(); paintBoard();
    };
    var onOnline = function () { if (B) { B.sync = 'pending'; B.retry = 0; scheduleFlush(50); pull(); } };
    var onOffline = function () { if (B) { B.sync = 'offline'; paintSync(); } };
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (B.mode === 'remote' && root.DB && root.DB.subscribeMeetDay) {
      BS.unsub = root.DB.subscribeMeetDay(B.id, function (row) {
        if (!B) return;
        B.cells = mergeIncoming(B.cells, B.outbox, [Object.assign({ key: attemptKey(row.lifterId, row.lift, row.n) }, row)]);
        persist(); paintBoard();
      }, function (l, gone) {
        if (!B) return;
        if (gone) B.lifters = B.lifters.filter(function (x) { return x.id !== l.id; });
        else if (!B.lifters.some(function (x) { return x.id === l.id; })) B.lifters = B.lifters.concat([l]);
        else B.lifters = B.lifters.map(function (x) { return x.id === l.id ? mergeLifter(Object.assign({}, x, l), x, B.dirtyLifters[x.id]) : x; });
        persist(); if (B.view !== 'lifters') paintBoard();
      }, function (d) {
        // The day itself: another laptop moved a flight start, a setting, or finished the meet.
        if (!B || !B.day || !d) return;
        var wasDone = B.day.status === 'done';
        B.day = B.dirtyDay ? Object.assign({}, d, { flights: B.day.flights, sec: B.day.sec, breakSec: B.day.breakSec }) : Object.assign({}, B.day, d);
        if (d.status === 'done' && !wasDone) dropOutbox(B);
        persist(); if (B.view !== 'lifters' || d.status === 'done') paintBoard();
      });
    }
    BS.tick = setInterval(function () { if (B && B.view === 'board') paintSide(); }, 15000);
    paintBoard();
    if (B.mode === 'remote') pull().then(function () { scheduleFlush(50); }); else scheduleFlush(50);
    return sh;
  }
  function boardKey_(e) {
    if (!B || !BS || !B.day) return;
    var tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key;
    if (k === 'p' || k === 'P') { e.preventDefault(); printCards(); return; }
    if (B.view === 'board' && B.day.status === 'done' && B.fix && /^Arrow/.test(k)) { e.preventDefault(); moveSel(k); return; }
    if (B.view !== 'board' || B.day.status === 'done') return;
    var cur = currentEntry();
    // A called attempt picked on the board: G and N change its call (a mis-tap, set right).
    var picked = B.sel && B.cells[B.sel] && isResult(B.cells[B.sel].status) ? B.cells[B.sel] : null;
    if (picked && /^[gGnN]$/.test(k)) { e.preventDefault(); act({ type: /g/i.test(k) ? 'good' : 'no', lifterId: picked.lifterId, lift: picked.lift, n: picked.n }); return; }
    if ((k === 'g' || k === 'G') && cur) { e.preventDefault(); act({ type: 'good', lifterId: cur.lifterId, lift: cur.lift, n: cur.n }); }
    else if ((k === 'n' || k === 'N') && cur) { e.preventDefault(); act({ type: 'no', lifterId: cur.lifterId, lift: cur.lift, n: cur.n }); }
    else if (k === '+' || k === '=' || k === '-' || k === '−') { e.preventDefault(); nudgeDraft(k === '+' || k === '=' ? STEP : -STEP); }
    else if (k === 'Enter') { var t = target(); if (t) { e.preventDefault(); declareTarget(); } }
    else if (/^Arrow/.test(k)) { e.preventDefault(); moveSel(k); }
  }
  function currentEntry() { var o = boardOrder(), i = position(o); return i < 0 ? null : o[i]; }
  // The attempt to declare: the one the coach picked, else the next attempt of whoever lifted last
  // (that minute is running), else the attempt on the platform if nobody has declared it.
  function target() {
    if (B.sel && B.cells[B.sel] && !isResult(B.cells[B.sel].status)) return B.cells[B.sel];
    var last = null;
    Object.keys(B.cells).forEach(function (k) { var c = B.cells[k]; if (isResult(c.status) && (!last || num(c.at) > num(last.at))) last = c; });
    if (last && last.n < 3) { var nx = B.cells[attemptKey(last.lifterId, last.lift, last.n + 1)]; if (nx && nx.status === 'planned') return nx; }
    var cur = currentEntry();
    return cur ? B.cells[cur.key] : null;
  }
  function nudgeDraft(delta) {
    var t = target(); if (!t) return;
    var k = attemptKey(t.lifterId, t.lift, t.n);
    if (!B.draft || B.draft.key !== k) B.draft = { key: k, kg: num(t.kg) };
    B.draft.kg = Math.max(MIN_BAR, rStep(B.draft.kg + delta, 0.5));
    paintSide();
  }
  function declareTarget() {
    var t = target(); if (!t) return;
    var k = attemptKey(t.lifterId, t.lift, t.n);
    var kg = B.draft && B.draft.key === k ? B.draft.kg : num(t.kg);
    if (act({ type: 'declare', lifterId: t.lifterId, lift: t.lift, n: t.n, kg: kg })) { B.draft = null; B.sel = null; paintBoard(); }
  }
  function moveSel(k) {
    var flight = shownFlight(), rows = rowsFor(flight);
    if (!rows.length) return;
    var cols = []; LIFTS.forEach(function (l) { [1, 2, 3].forEach(function (n) { cols.push([l, n]); }); });
    var c = B.sel ? B.cells[B.sel] : target();
    var ri = c ? rows.findIndex(function (r) { return r.id === c.lifterId; }) : 0, ci = c ? cols.findIndex(function (x) { return x[0] === c.lift && x[1] === c.n; }) : 0;
    if (ri < 0) ri = 0; if (ci < 0) ci = 0;
    if (k === 'ArrowDown') ri = Math.min(rows.length - 1, ri + 1); else if (k === 'ArrowUp') ri = Math.max(0, ri - 1);
    else if (k === 'ArrowRight') ci = Math.min(8, ci + 1); else if (k === 'ArrowLeft') ci = Math.max(0, ci - 1);
    B.sel = attemptKey(rows[ri].id, cols[ci][0], cols[ci][1]); B.draft = null;
    paintBoard();
    var cell = BS.main.querySelector('[data-key="' + B.sel.replace(/"/g, '') + '"]'); if (cell) try { cell.focus({ preventScroll: false }); } catch (e) {}
  }
  function shownFlight() {
    var flights = flightList();
    if (B.flight && flights.indexOf(B.flight) >= 0) return B.flight;
    var cur = currentEntry();
    return cur ? cur.flight : flights[0];
  }
  function flightList() { var f = []; B.lifters.forEach(function (l) { if (f.indexOf(l.flight || 'A') < 0) f.push(l.flight || 'A'); }); return f.sort(); }
  // Rows of a flight in lifting order for the round on the platform (lot order otherwise).
  function rowsFor(flight) {
    var ls = B.lifters.filter(function (l) { return (l.flight || 'A') === flight; });
    var cur = currentEntry(), order = boardOrder();
    if (cur && cur.flight === flight) {
      var round = order.filter(function (e) { return e.flight === flight && e.lift === cur.lift && e.n === cur.n; }).map(function (e) { return e.lifterId; });
      return ls.slice().sort(function (a, b) { return round.indexOf(a.id) - round.indexOf(b.id); });
    }
    return ls.slice().sort(function (a, b) { return num(a.lot) - num(b.lot); });
  }
  function paintSync() {
    if (!BS || !B) return;
    var n = Object.keys(B.outbox).length + (B.mode === 'remote' ? Object.keys(B.dirtyLifters || {}).length : 0), s = B.sync;
    var text = s === 'local' ? 'On this laptop only' : !online() || s === 'offline' ? 'Offline · ' + (n ? n + (n === 1 ? ' change' : ' changes') + ' kept here' : 'marks kept here')
      : s === 'saving' ? 'Saving…' : s === 'retry' ? 'Retrying · ' + n + ' waiting' : n ? n + ' waiting' : B.mode === 'demo' ? 'Saved · demo' : 'All marks saved';
    BS.syncChip.textContent = text;
    BS.syncChip.className = 'md-sync' + (!online() || s === 'offline' || s === 'retry' ? ' is-off' : n || s === 'saving' ? ' is-busy' : ' is-ok');
  }
  function paintBoard() {
    if (!BS || !B) return;
    if (!B.day) { BS.main.innerHTML = ''; BS.main.appendChild(E('p', { class: 'md-quiet md-loading' }, online() ? 'Loading the board…' : 'This board has not been opened on this laptop yet. It needs the wifi once.')); paintSync(); return; }
    var day = B.day;
    var cur = currentEntry();
    var done = day.status === 'done';
    BS.sh.setTitle(day.name, [dayText(day.date), day.federation, day.division].filter(Boolean).join(' · '));
    BS.finB.disabled = done; BS.finB.textContent = done ? 'Finished' : 'Finish meet';
    BS.tabs.innerHTML = '';
    // The desk draws Board | Lifters as its one segmented control; the phone keeps its tabs.
    var tabHost = onDesk() ? BS.tabs.appendChild(E('div', { class: 'md-seg', role: 'presentation' })) : BS.tabs;
    [['board', 'Board'], ['lifters', 'Lifters · ' + B.lifters.length]].forEach(function (t) {
      var on = B.view === t[0];
      var b = E('button', { type: 'button', role: 'tab', class: 'md-tab' + (on ? ' on' : ''), 'aria-selected': on ? 'true' : 'false' }, t[1]);
      b.addEventListener('click', function () { B.view = t[0]; paintBoard(); });
      tabHost.appendChild(b);
    });
    if (!done) {
      var where = cur ? LIFT_NAME[cur.lift] + ' · flight ' + cur.flight + ' · round ' + cur.n : 'All attempts called';
      BS.tabs.appendChild(E('span', { class: 'md-where' }, where));
    }
    BS.main.innerHTML = '';
    if (B.view === 'lifters') { paintLifters(); paintSync(); return; }
    var grid = E('div', { class: 'md-board' + (done ? ' is-done' : '') });
    var left = E('div', { class: 'md-board-left' }), side = E('aside', { class: 'md-side', 'aria-label': 'On the platform and next' });
    grid.appendChild(left); grid.appendChild(side);
    BS.main.appendChild(grid); BS.side = side;
    if (done) left.appendChild(finishedNote());
    // Flights
    var flights = flightList(), shown = shownFlight();
    if (flights.length > 1) {
      var fl = E('div', { class: 'md-flights', role: 'tablist', 'aria-label': 'Flights' });
      flights.forEach(function (f) {
        var n = B.lifters.filter(function (l) { return (l.flight || 'A') === f; }).length;
        var on = f === shown, live = cur && cur.flight === f;
        var b = E('button', { type: 'button', role: 'tab', class: 'md-flight' + (on ? ' on' : ''), 'aria-selected': on ? 'true' : 'false' },
          'Flight ' + f, E('small', {}, n + (B.day.flights && B.day.flights[f] && B.day.flights[f].size > n ? ' of ' + B.day.flights[f].size : '') + (live ? ' · lifting' : '')));
        b.addEventListener('click', function () { B.flight = f; B.sel = null; paintBoard(); });
        fl.appendChild(b);
      });
      left.appendChild(fl);
    }
    if (onDesk()) { left.appendChild(boardLifters(shown, cur)); var ro = roundOrder(shown, cur); if (ro) left.appendChild(ro); }
    else left.appendChild(boardTable(shown, cur));
    paintSide();
    paintSync();
  }
  function boardTable(flight, cur) {
    var wrap = E('div', { class: 'md-table-wrap' });
    var tb = E('table', { class: 'md-table' });
    var thead = E('thead');
    var hr = E('tr', {}, E('th', { scope: 'col', class: 'md-th-lot' }, 'Lot'), E('th', { scope: 'col', class: 'md-th-name' }, 'Lifter'));
    LIFTS.forEach(function (l) { [1, 2, 3].forEach(function (n) { hr.appendChild(E('th', { scope: 'col', class: 'md-th-att md-' + l + (n === 1 ? ' md-lift-start' : '') }, LIFT_SHORT[l] + n)); }); });
    hr.appendChild(E('th', { scope: 'col', class: 'md-th-tot' }, 'Total'));
    thead.appendChild(hr); tb.appendChild(thead);
    var tbody = E('tbody');
    var tgt = target(), tgtKey = tgt ? attemptKey(tgt.lifterId, tgt.lift, tgt.n) : null;
    rowsFor(flight).forEach(function (l) {
      var tr = E('tr', { class: cur && cur.lifterId === l.id ? 'is-up' : '' });
      tr.appendChild(E('td', { class: 'md-lot' }, l.lot ? String(l.lot) : '–'));
      tr.appendChild(E('td', { class: 'md-name' }, E('b', {}, l.name), E('small', {}, [l.weightClass, l.bodyweight ? kgText(l.bodyweight) : ''].filter(Boolean).join(' · '))));
      var best = {};
      LIFTS.forEach(function (lift) {
        [1, 2, 3].forEach(function (n) {
          var k = attemptKey(l.id, lift, n), c = B.cells[k];
          var st = c ? (c.status === 'declared' && c.changes ? 'changed' : c.status) : 'empty';
          if (c && c.status === 'good') best[lift] = Math.max(best[lift] || 0, num(c.kg));
          var isCur = cur && cur.key === k, isSel = B.sel === k, isTgt = !B.sel && tgtKey === k;
          var label = l.name + ', ' + LIFT_NAME[lift] + ' ' + ord(n) + ': ' + (c && c.kg ? kgText(c.kg) + ' kg, ' : '') + ({ planned: 'planned', declared: 'declared', changed: 'declared, changed', good: 'good lift', no: 'no lift', empty: 'empty' }[st]) + (isCur ? ', on the platform' : '');
          var td = E('td', { class: 'md-cell is-' + st + (n === 1 ? ' md-lift-start' : '') + (isCur ? ' is-cur' : '') + (isSel ? ' is-sel' : '') + (isTgt ? ' is-tgt' : ''), 'data-key': k, tabindex: '0', role: 'button', 'aria-label': label });
          td.appendChild(E('span', { class: 'md-cell-kg' }, c && c.kg ? kgText(c.kg) : '–'));
          if (st === 'changed') td.appendChild(E('i', { class: 'md-chg', 'aria-hidden': 'true' }, c.changes > 1 ? '×' + c.changes : '•'));
          td.addEventListener('click', function () { B.sel = B.sel === k ? null : k; B.draft = null; paintBoard(); });
          td.addEventListener('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); td.click(); } });
          tr.appendChild(td);
        });
      });
      var tot = LIFTS.every(function (x) { return best[x]; }) ? kgText(r1(best.squat + best.bench + best.deadlift)) : LIFTS.some(function (x) { return best[x]; }) ? kgText(r1((best.squat || 0) + (best.bench || 0) + (best.deadlift || 0))) : '–';
      tr.appendChild(E('td', { class: 'md-tot' }, tot));
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    wrap.appendChild(tb);
    wrap.appendChild(E('div', { class: 'md-legend', 'aria-hidden': 'true' },
      E('span', { class: 'is-planned' }, 'Planned'), E('span', { class: 'is-declared' }, 'Declared'), E('span', { class: 'is-changed' }, 'Changed'),
      E('span', { class: 'is-good' }, 'Good'), E('span', { class: 'is-no' }, 'No lift'),
      E('span', { class: 'md-keys' }, 'G good · N no lift · + − · Enter declares · P prints')));
    return wrap;
  }
  // ---------- the laptop desk: the same board, lifter first ----------
  // One row per lifter (name and class), then three attempts per lift, each a round outcome mark
  // with its number beside it: planned hollow, declared ink, good the ok dot, no lift an alert
  // ring. No cell borders, no column rules. Every attempt keeps its data-key, focus and click.
  function onDesk() { return hasDom && document.documentElement.classList.contains('desk'); }
  var ST_WORD = { planned: 'planned', declared: 'declared', changed: 'declared, changed', good: 'good lift', no: 'no lift', empty: 'empty' };
  function attemptEl(l, lift, n, cur, tgtKey, best) {
    var k = attemptKey(l.id, lift, n), c = B.cells[k];
    var st = c ? (c.status === 'declared' && c.changes ? 'changed' : c.status) : 'empty';
    if (c && c.status === 'good') best[lift] = Math.max(best[lift] || 0, num(c.kg));
    var isCur = cur && cur.key === k, isSel = B.sel === k, isTgt = !B.sel && tgtKey === k;
    var label = l.name + ', ' + LIFT_NAME[lift] + ' ' + ord(n) + ': ' + (c && c.kg ? kgText(c.kg) + ' kg, ' : '') + ST_WORD[st] + (isCur ? ', on the platform' : '');
    var a = E('div', { class: 'md-cell md-att is-' + st + (isCur ? ' is-cur' : '') + (isSel ? ' is-sel' : '') + (isTgt ? ' is-tgt' : ''), 'data-key': k, tabindex: '0', role: 'button', 'aria-label': label, title: LIFT_NAME[lift] + ' ' + ord(n) + ' · ' + ST_WORD[st] + (c && c.changes ? ' · changed ' + (c.changes === 1 ? 'once' : c.changes + ' times') : '') });
    a.appendChild(E('i', { class: 'md-att-m', 'aria-hidden': 'true' }));
    a.appendChild(E('span', { class: 'md-cell-kg' }, c && c.kg ? kgText(c.kg) : ''));
    a.addEventListener('click', function () { B.sel = B.sel === k ? null : k; B.draft = null; paintBoard(); });
    a.addEventListener('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); a.click(); } });
    return a;
  }
  function boardLifters(flight, cur) {
    var wrap = E('div', { class: 'md-lb', role: 'grid', 'aria-label': 'Flight ' + flight + ' attempts' });
    var head = E('div', { class: 'md-lb-row is-head', role: 'row' }, E('span', { role: 'columnheader', class: 'md-lb-who' }, 'Lifter'));
    LIFTS.forEach(function (l) { head.appendChild(E('span', { role: 'columnheader', class: 'md-lb-lift md-' + l }, E('i', { class: 'md-lb-ld', 'aria-hidden': 'true' }), LIFT_NAME[l])); });
    head.appendChild(E('span', { role: 'columnheader', class: 'md-lb-tot' }, 'Total'));
    wrap.appendChild(head);
    var tgt = target(), tgtKey = tgt ? attemptKey(tgt.lifterId, tgt.lift, tgt.n) : null;
    rowsFor(flight).forEach(function (l) {
      var up = cur && cur.lifterId === l.id;
      var row = E('div', { class: 'md-lb-row' + (up ? ' is-up' : ''), role: 'row' });
      var id = E('span', { class: 'md-lb-id' }, E('b', {}, l.name), E('small', {}, ['Lot ' + (l.lot || '–'), l.weightClass, l.bodyweight ? kgText(l.bodyweight) + ' kg' : ''].filter(Boolean).join(' · ')));
      row.appendChild(E('div', { class: 'md-lb-who', role: 'rowheader' }, id, up ? E('span', { class: 'md-lb-up' }, 'Up') : null));
      var best = {};
      LIFTS.forEach(function (lift) {
        var g = E('div', { class: 'md-lb-lift md-' + lift, role: 'gridcell' });
        [1, 2, 3].forEach(function (n) { g.appendChild(attemptEl(l, lift, n, cur, tgtKey, best)); });
        row.appendChild(g);
      });
      var any = LIFTS.some(function (x) { return best[x]; });
      row.appendChild(E('div', { class: 'md-lb-tot', role: 'gridcell' }, any ? kgText(r1((best.squat || 0) + (best.bench || 0) + (best.deadlift || 0))) : ''));
      wrap.appendChild(row);
    });
    var lg = E('div', { class: 'md-lb-legend', 'aria-hidden': 'true' });
    [['planned', 'Planned'], ['declared', 'Declared'], ['changed', 'Changed'], ['good', 'Good lift'], ['no', 'No lift']].forEach(function (x) { lg.appendChild(E('span', { class: 'md-att is-' + x[0] }, E('i', { class: 'md-att-m' }), x[1])); });
    lg.appendChild(E('span', { class: 'md-keys' }, 'G good · N no lift · + − · Enter declares · P prints'));
    wrap.appendChild(lg);
    return wrap;
  }
  // The order of the round on the platform (or the flight's first round), with each lifter's time.
  function roundOrder(flight, cur) {
    var order = boardOrder(), now = boardNow(), t = etas(order, clockOpts(B.day, now));
    var lift = cur && cur.flight === flight ? cur.lift : null, n = cur && cur.flight === flight ? cur.n : null;
    if (!lift) { var f0 = order.find(function (e) { return e.flight === flight && !isResult(e.status); }); if (!f0) return null; lift = f0.lift; n = f0.n; }
    var byId = {}; B.lifters.forEach(function (l) { byId[l.id] = l; });
    var box = E('div', { role: 'region', class: 'md-ro', 'aria-label': 'Lifting order' });
    box.appendChild(E('div', { class: 'md-ro-h' }, E('b', {}, 'Lifting order'), E('span', {}, LIFT_NAME[lift] + ' · ' + ord(n) + ' attempts · flight ' + flight)));
    var ol = E('ol', { class: 'md-ro-list' });
    order.forEach(function (e, i) {
      if (e.flight !== flight || e.lift !== lift || e.n !== n) return;
      var c = B.cells[e.key], st = c ? (c.status === 'declared' && c.changes ? 'changed' : c.status) : 'empty', isCur = cur && cur.key === e.key;
      ol.appendChild(E('li', { class: (isCur ? 'is-cur' : '') + (isResult(e.status) ? ' is-done' : '') },
        E('span', { class: 'md-att is-' + st }, E('i', { class: 'md-att-m', 'aria-hidden': 'true' })),
        E('b', {}, (byId[e.lifterId] || {}).name || ''),
        E('span', { class: 'md-ro-kg' }, e.kg ? kgText(e.kg) + ' kg' : ''),
        E('span', { class: 'md-ro-at' }, isCur && !(t[i] > now + 60000) ? 'On the platform' : isResult(e.status) ? ST_WORD[st] : t[i] ? clock(t[i]) : '')));
    });
    if (!ol.children.length) return null;
    box.appendChild(ol);
    var others = flightList().filter(function (f) { return f !== flight; });
    others.forEach(function (f) {
      var st = flightStarts(B.day)[f];
      var nf = B.lifters.filter(function (l) { return (l.flight || 'A') === f; }).length;
      box.appendChild(E('p', { class: 'md-ro-next' }, 'Flight ' + f + ' · ' + nf + (nf === 1 ? ' lifter' : ' lifters') + (st ? ' · starts ' + clock(st) : '')));
    });
    return box;
  }
  // A lifter's rack for a lift, in words ("Rack 9 · safeties 4"; bench "Rack 3 · blocks"), '' when not set.
  function rackText(r, lift) {
    r = r || {};
    if (lift === 'squat') return [r.squat ? 'Rack ' + r.squat : '', r.safety ? 'safeties ' + r.safety : ''].filter(Boolean).join(' · ');
    if (lift === 'bench') return [r.bench ? 'Rack ' + r.bench : '', r.blocks ? (r.blocks === 'yes' ? 'blocks' : 'blocks ' + r.blocks) : ''].filter(Boolean).join(' · ');
    return '';
  }
  // Competition loading: a 20 kg bar and 2.5 kg collars; plates per side, change plates down to 0.25.
  function platesPerSide(kg) {
    var side = (num(kg) - 25) / 2, out = [];
    if (side <= 0) return out;
    [25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25].forEach(function (p) { while (side >= p - 1e-9) { out.push(p); side = Math.round((side - p) * 100) / 100; } });
    return out;
  }
  function platesHtml(kg) {
    var p = platesPerSide(kg);
    if (!p.length) return '<span class="md-plate is-bar">Bar and collars</span>';
    var g = []; p.forEach(function (x) { var last = g[g.length - 1]; if (last && last.p === x) last.n++; else g.push({ p: x, n: 1 }); });
    return g.map(function (x) {
      var c = typeof root.plateColor === 'function' ? root.plateColor(x.p, 'kg') : '#9aa0aa';
      return '<span class="md-plate" style="--pc:' + esc(c) + '">' + (x.n > 1 ? '<i>' + x.n + '×</i>' : '') + esc(kgText(x.p)) + '</span>';
    }).join('') + '<span class="md-plate is-collar">collar</span>';
  }
  function paintSide() {
    if (!BS || !B || !BS.side || B.view !== 'board') return;
    var side = BS.side; side.innerHTML = '';
    var now = boardNow(), order = boardOrder(), pos = position(order), cur = pos < 0 ? null : order[pos];
    var t = etas(order, clockOpts(B.day, now));
    var byId = {}; B.lifters.forEach(function (l) { byId[l.id] = l; });
    if (B.day.status === 'done') { paintFixSide(side, byId); return; }
    // On the platform
    var up = E('div', { role: 'region', class: 'md-card md-up' + (cur ? ' md-' + cur.lift : ''), 'aria-label': 'On the platform' });
    if (cur) {
      var l = byId[cur.lifterId] || {}, c = B.cells[cur.key];
      var startsLater = t[pos] != null && t[pos] > now + 60000;
      // The venue's lifters still to go first (outFor): never "on the platform" while the flight has others to lift.
      var ahead = (outFor(order, cur.lifterId) || {}).out || 0;
      up.appendChild(E('div', { class: 'md-card-k' }, startsLater || ahead ? (segmentStarted(order, pos) ? 'Up next · ' : 'First up · ') + clock(t[pos]) + (ahead ? ' · ' + ahead + ' out' : '') : 'On the platform'));
      up.appendChild(E('div', { class: 'md-up-who' }, E('b', {}, l.name || ''), E('span', {}, LIFT_NAME[cur.lift] + ' · ' + ord(cur.n) + ' attempt')));
      // Rack heights, when the Lifters tab has them: what the loaders set before the lifter walks out.
      var rk = rackText(l.rack, cur.lift);
      if (rk) up.appendChild(E('div', { class: 'md-up-rack' }, rk));
      up.appendChild(E('div', { class: 'md-up-kg md-' + cur.lift }, E('b', {}, kgText(c.kg)), E('small', {}, 'kg'), c.status === 'planned' ? E('em', {}, 'not declared') : null));
      up.appendChild(E('div', { class: 'md-plates', html: platesHtml(c.kg) }));
      var calls = E('div', { class: 'md-calls' });
      calls.appendChild(btn('Good lift', 'md-btn-good', function () { act({ type: 'good', lifterId: cur.lifterId, lift: cur.lift, n: cur.n }); }, { 'aria-keyshortcuts': 'G', title: 'Good lift (G)' }));
      calls.appendChild(btn('No lift', 'md-btn-no', function () { act({ type: 'no', lifterId: cur.lifterId, lift: cur.lift, n: cur.n }); }, { 'aria-keyshortcuts': 'N', title: 'No lift (N)' }));
      up.appendChild(calls);
      var lastRes = null; Object.keys(B.cells).forEach(function (k) { var x = B.cells[k]; if (isResult(x.status) && (!lastRes || num(x.at) > num(lastRes.at))) lastRes = x; });
      if (lastRes) {
        var undo = E('button', { type: 'button', class: 'md-link md-undo' }, 'Undo ' + first((byId[lastRes.lifterId] || {}).name) + '\'s ' + (lastRes.status === 'good' ? 'good lift' : 'no lift'));
        undo.addEventListener('click', function () { act({ type: 'undo', lifterId: lastRes.lifterId, lift: lastRes.lift, n: lastRes.n }); });
        up.appendChild(undo);
      }
    } else {
      up.appendChild(E('div', { class: 'md-card-k' }, 'Every attempt is called'));
      up.appendChild(E('p', { class: 'md-quiet' }, 'Finish the meet to write the results into each lifter\'s meets.'));
      up.appendChild(btn('Finish meet', 'md-btn-primary md-btn-block', function () { openFinish(); }));
    }
    side.appendChild(up);
    // A called attempt picked on the board: its call can be changed (a mis-tap on the platform, set right).
    var pk = B.sel && B.cells[B.sel] && isResult(B.cells[B.sel].status) ? B.cells[B.sel] : null;
    if (pk) side.appendChild(callCard(pk, byId));
    // Declare: the one red action on the board.
    var tg = target();
    if (tg && cur && !pk) {
      var k = attemptKey(tg.lifterId, tg.lift, tg.n), tl = byId[tg.lifterId] || {};
      var dk = B.draft && B.draft.key === k ? B.draft.kg : num(tg.kg);
      var floor = floorFor(B.cells, tg.lifterId, tg.lift, tg.n);
      var dec = E('div', { role: 'region', class: 'md-card md-dec', 'aria-label': 'Declare' });
      dec.appendChild(E('div', { class: 'md-card-k' }, tg.status === 'declared' ? 'Change ' + first(tl.name) + '\'s ' + ord(tg.n) : 'Declare ' + first(tl.name) + '\'s ' + ord(tg.n)));
      dec.appendChild(E('div', { class: 'md-dec-sub' }, LIFT_NAME[tg.lift] + (floor != null ? ' · at least ' + kgText(floor) : '') + (tg.changes ? ' · changed ' + (tg.changes === 1 ? 'once' : tg.changes + ' times') : '')));
      var minus = btn('−', 'md-step md-step-lg', function () { nudgeDraft(-STEP); }, { 'aria-label': 'Lighter by 2.5', 'aria-keyshortcuts': '-' });
      var plus = btn('+', 'md-step md-step-lg', function () { nudgeDraft(STEP); }, { 'aria-label': 'Heavier by 2.5', 'aria-keyshortcuts': '+' });
      dec.appendChild(E('div', { class: 'md-dec-kg' }, minus, E('b', { class: floor != null && dk < floor ? 'is-low' : '' }, kgText(dk)), plus));
      // The odds of the bar being declared, live as it is nudged (none for another team's lifter).
      var oddsKg = boardMax(tl, tg.lift);
      if (oddsKg > 0) dec.appendChild(E('div', { class: 'md-dec-odds', title: 'The chance of making ' + kgText(dk) + ' kg, based on this block\'s top sets' }, oddsTag(attemptOdds(dk, oddsKg))));
      // Aim for a total, on the day: the chance of the plan's target from the results so far and the
      // attempts left (this one at the bar being declared), as the bar is nudged.
      var aimNow = boardAimText(tl, k, dk);
      if (aimNow) dec.appendChild(E('div', { class: 'md-dec-aim', role: 'status' }, aimNow));
      var prev = B.cells[attemptKey(tg.lifterId, tg.lift, tg.n - 1)];
      if (prev && isResult(prev.status) && typeof root.meetAttemptOptions === 'function') {
        var best = 0;
        var ath = tl.athleteId ? evidence(tl.athleteId)[tg.lift] : null;
        best = ath ? Math.max(num(ath.max), ath.single ? ath.single.kg : 0) : 0;
        var plannedNext = (planOf((S().meets || []).find(function (m) { return m.id === tl.meetId; })) || {})[tg.lift];
        var opts = root.meetAttemptOptions({ kg: num(prev.kg), result: prev.status, plannedNext: plannedNext ? plannedNext[tg.n - 1] : num(tg.kg), best: best, unit: 'kg' });
        var row = E('div', { class: 'md-opts', role: 'group', 'aria-label': 'Choices' });
        opts.forEach(function (o) {
          var od = oddsKg > 0 ? attemptOdds(o.kg, oddsKg) : null, name = o.key === 'safe' ? 'Safe' : o.key === 'plan' ? 'Plan' : 'Send';
          var c = E('button', { type: 'button', class: 'md-opt' + (o.kg === dk ? ' on' : '') + (o.key === 'send' ? ' is-send' : ''), 'aria-pressed': o.kg === dk ? 'true' : 'false',
            'aria-label': name + ' ' + kgText(o.kg) + ' kg' + (od ? ', ' + od.word.toLowerCase() + ', ' + od.pct + '%' : ''), title: o.prBy ? 'A PR by ' + kgText(o.prBy) + ' kg' : o.why },
            E('span', { class: 'md-opt-k' }, name), E('span', { class: 'md-opt-n' }, E('b', {}, kgText(o.kg))), oddsTag(od));
          c.addEventListener('click', function () { B.draft = { key: k, kg: o.kg }; paintSide(); });
          row.appendChild(c);
        });
        dec.appendChild(row);
      }
      var same = tg.status === 'declared' && dk === num(tg.kg);
      var go = btn(same ? 'Declared ' + kgText(dk) : (tg.status === 'declared' ? 'Change to ' : 'Declare ') + kgText(dk), 'md-btn-primary md-btn-block', function () { declareTarget(); }, { 'aria-keyshortcuts': 'Enter' });
      if (same || (floor != null && dk < floor)) go.disabled = true;
      dec.appendChild(go);
      if (B.sel) { var back = E('button', { type: 'button', class: 'md-link' }, 'Back to the next declaration'); back.addEventListener('click', function () { B.sel = null; B.draft = null; paintBoard(); }); dec.appendChild(back); }
      side.appendChild(dec);
    }
    // Up next, with attempts out and the warm-up to take now (before a first attempt).
    var nx = E('div', { role: 'region', class: 'md-card md-next', 'aria-label': 'Up next' });
    nx.appendChild(E('div', { class: 'md-card-k' }, 'Up next'));
    var list = E('ol', { class: 'md-next-list' });
    var seen = {}, shownN = 0;
    if (cur) seen[cur.lifterId] = 1;
    for (var i = pos + 1; i < order.length && shownN < 6; i++) {
      var e = order[i]; if (isResult(e.status) || seen[e.lifterId]) continue;
      seen[e.lifterId] = 1; shownN++;
      var o2 = outFor(order, e.lifterId), ln = byId[e.lifterId] || {};
      var li = E('li', {}, E('span', { class: 'md-next-who' }, E('b', {}, ln.name || ''), E('small', {}, LIFT_SHORT[e.lift] + e.n + ' · ' + kgText(e.kg))),
        E('span', { class: 'md-next-out' }, o2.out + ' out'));
      if (e.n === 1) {
        var w = warmups(e.kg, t[i], B.day.sec || SEC_PER_ATTEMPT, now).filter(function (x) { return x.state === 'now'; })[0];
        if (w) li.appendChild(E('span', { class: 'md-next-warm' }, 'Warm-up now: ' + kgText(w.kg) + ' × ' + w.reps));
      }
      list.appendChild(li);
    }
    if (!shownN) list.appendChild(E('li', { class: 'md-quiet' }, 'Nobody after this attempt'));
    nx.appendChild(list);
    side.appendChild(nx);
    // Warm-ups for the selected lifter (or the first lifter of the next flight/lift still to start).
    var focusId = B.sel && B.cells[B.sel] ? B.cells[B.sel].lifterId : null;
    if (!focusId) { var nxt = order.find(function (x, j) { return j > pos && x.n === 1 && !isResult(x.status); }); focusId = nxt ? nxt.lifterId : null; }
    if (focusId) {
      var o3 = outFor(order, focusId);
      if (o3) {
        var firstOf = order.findIndex(function (x) { return x.lifterId === focusId && x.lift === o3.entry.lift && x.n === 1; });
        var opener = order[firstOf], eta = t[firstOf];
        if (opener && !isResult(opener.status)) {
          var wu = E('div', { role: 'region', class: 'md-card md-warm', 'aria-label': 'Warm-ups' });
          wu.appendChild(E('div', { class: 'md-card-k' }, first((byId[focusId] || {}).name) + '\'s ' + LIFT_NAME[opener.lift].toLowerCase() + ' warm-ups' + (eta ? ' · opener ' + clock(eta) : '')));
          var ul = E('ol', { class: 'md-warm-list' });
          warmups(opener.kg, eta, B.day.sec || SEC_PER_ATTEMPT, now).forEach(function (w) {
            ul.appendChild(E('li', { class: 'is-' + w.state }, E('span', { class: 'md-warm-at' }, w.at ? clock(w.at) : w.out + ' out'), E('b', {}, kgText(w.kg) + ' × ' + w.reps), E('small', {}, w.out + ' out')));
          });
          ul.appendChild(E('li', { class: 'is-next' }, E('span', { class: 'md-warm-at' }, eta ? clock(eta) : 'Up'), E('b', {}, kgText(opener.kg)), E('small', {}, 'opener')));
          wu.appendChild(ul);
          side.appendChild(wu);
        }
      }
    }
  }
  // ---------- changing a call (13 Dec: editable attempts) ----------
  // While the meet runs: a called attempt picked on the board shows its call with Good lift / No lift (the other one
  // is a tap: act, the board's outbox, as any call) and Undo back to declared (then its weight can change).
  function callCard(c, byId) {
    var l = byId[c.lifterId] || {}, k = attemptKey(c.lifterId, c.lift, c.n);
    var card = E('div', { role: 'region', class: 'md-card md-fix', 'aria-label': 'Change the call' });
    card.appendChild(E('div', { class: 'md-card-k' }, 'Change ' + first(l.name) + '\'s ' + ord(c.n) + ' ' + LIFT_NAME[c.lift].toLowerCase()));
    card.appendChild(E('div', { class: 'md-dec-sub' }, kgText(c.kg) + ' kg · called ' + (c.status === 'good' ? 'good lift' : 'no lift')));
    var calls = E('div', { class: 'md-calls' });
    var g = btn('Good lift', 'md-btn-good' + (c.status === 'good' ? ' is-on' : ''), function () { if (c.status !== 'good') act({ type: 'good', lifterId: c.lifterId, lift: c.lift, n: c.n }); }, { 'aria-pressed': c.status === 'good' ? 'true' : 'false', 'aria-keyshortcuts': 'G' });
    var n = btn('No lift', 'md-btn-no' + (c.status === 'no' ? ' is-on' : ''), function () { if (c.status !== 'no') act({ type: 'no', lifterId: c.lifterId, lift: c.lift, n: c.n }); }, { 'aria-pressed': c.status === 'no' ? 'true' : 'false', 'aria-keyshortcuts': 'N' });
    calls.appendChild(g); calls.appendChild(n);
    card.appendChild(calls);
    var undo = E('button', { type: 'button', class: 'md-link' }, 'Undo the call, back to declared');
    undo.addEventListener('click', function () { if (act({ type: 'undo', lifterId: c.lifterId, lift: c.lift, n: c.n })) { B.sel = k; paintBoard(); } });
    card.appendChild(undo);
    var back = E('button', { type: 'button', class: 'md-link' }, 'Back to the next declaration');
    back.addEventListener('click', function () { B.sel = null; B.draft = null; paintBoard(); });
    card.appendChild(back);
    return card;
  }
  // A finished meet: its results are locked, and correcting one is a step of its own (Edit results), never a tap on
  // the board by accident. Each correction goes to the server (correct_meet_day_attempt, which rewrites the lifter's
  // result); offline it waits in the app's outbox and says so; before the update is installed nothing changes.
  function paintFixSide(side, byId) {
    var card = E('div', { role: 'region', class: 'md-card md-fixmode', 'aria-label': 'Results' });
    if (!B.fix) {
      card.appendChild(E('div', { class: 'md-card-k' }, 'Finished'));
      card.appendChild(E('p', { class: 'md-quiet' }, 'The results are in each lifter\'s meets. A call that went in wrong can be corrected.'));
      card.appendChild(btn('Edit results', 'md-btn-quiet md-btn-block', function () { B.fix = true; B.sel = null; B.fixDraft = null; paintBoard(); }));
      side.appendChild(card);
      return;
    }
    card.appendChild(E('div', { class: 'md-card-k' }, 'Editing results'));
    var c = B.sel && B.cells[B.sel] ? B.cells[B.sel] : null;
    if (!c) card.appendChild(E('p', { class: 'md-quiet' }, 'Pick the attempt to correct on the board. Each correction rewrites that lifter\'s result.'));
    else if (!isResult(c.status)) card.appendChild(E('p', { class: 'md-quiet' }, 'That attempt was never called, so it is not in the results.'));
    else {
      var l = byId[c.lifterId] || {}, k = attemptKey(c.lifterId, c.lift, c.n);
      var d = B.fixDraft && B.fixDraft.key === k ? B.fixDraft : (B.fixDraft = { key: k, kg: num(c.kg), status: c.status });
      card.appendChild(E('div', { class: 'md-fix-who' }, E('b', {}, first(l.name) + '\'s ' + ord(c.n) + ' ' + LIFT_NAME[c.lift].toLowerCase()),
        E('small', {}, 'In the results: ' + kgText(c.kg) + ' kg, ' + (c.status === 'good' ? 'good lift' : 'no lift') + (c.pending ? ' · correction not sent yet' : ''))));
      var minus = btn('−', 'md-step md-step-lg', function () { d.kg = Math.max(MIN_BAR, rStep(d.kg - STEP, 0.5)); paintSide(); }, { 'aria-label': 'Lighter by 2.5' });
      var plus = btn('+', 'md-step md-step-lg', function () { d.kg = Math.min(MAX_KG, rStep(d.kg + STEP, 0.5)); paintSide(); }, { 'aria-label': 'Heavier by 2.5' });
      card.appendChild(E('div', { class: 'md-dec-kg' }, minus, E('b', {}, kgText(d.kg)), plus));
      var calls = E('div', { class: 'md-calls' });
      calls.appendChild(btn('Good lift', 'md-btn-good' + (d.status === 'good' ? ' is-on' : ''), function () { d.status = 'good'; paintSide(); }, { 'aria-pressed': d.status === 'good' ? 'true' : 'false' }));
      calls.appendChild(btn('No lift', 'md-btn-no' + (d.status === 'no' ? ' is-on' : ''), function () { d.status = 'no'; paintSide(); }, { 'aria-pressed': d.status === 'no' ? 'true' : 'false' }));
      card.appendChild(calls);
      var same = d.kg === num(c.kg) && d.status === c.status;
      var save = btn(same ? 'Nothing to correct' : 'Save correction', 'md-btn-primary md-btn-block', function () {
        save.disabled = true; save.textContent = 'Saving…';
        fixAttempt(k, d.kg, d.status).then(function (done) { if (done) { B.fixDraft = null; paintBoard(); } else { save.disabled = false; save.textContent = 'Save correction'; } });
      });
      if (same) save.disabled = true;
      card.appendChild(save);
    }
    card.appendChild(btn('Done editing', 'md-btn-quiet md-btn-block', function () { B.fix = false; B.sel = null; B.fixDraft = null; paintBoard(); }));
    side.appendChild(card);
  }
  // The lifter's result in the Store after a correction: the server's numbers when it sent them, else worked out from
  // the board the way finish_meet_day writes them (finishResults).
  function updateResultMeet(lifterId, srv) {
    var l = B.lifters.filter(function (x) { return x.id === lifterId; })[0];
    if (!l || !l.athleteId || !root.Store) return;
    var res = finishResults(B.day, [l], B.cells)[0];
    if (!res) return;
    var patch = srv && srv.meetId ? { squat: srv.squat == null ? null : num(srv.squat), bench: srv.bench == null ? null : num(srv.bench), deadlift: srv.deadlift == null ? null : num(srv.deadlift), notes: srv.notes || res.notes }
      : { squat: res.squat, bench: res.bench, deadlift: res.deadlift, notes: res.notes };
    root.Store.update(function (x) {
      (x.meets || []).forEach(function (m, i) {
        var hit = srv && srv.meetId ? m.id === srv.meetId : m.athleteId === l.athleteId && iso(m.date) === iso(B.day.date) && !planned(m);
        if (hit) x.meets[i] = Object.assign({}, m, patch);
      });
    });
  }
  function fixAttempt(k, kg, status) {
    var c = B.cells[k];
    if (!c || !isResult(c.status)) return Promise.resolve(false);
    var who = first(((B.lifters.filter(function (x) { return x.id === c.lifterId; })[0]) || {}).name);
    var put = function (srv, pending) {
      B.cells = Object.assign({}, B.cells);
      B.cells[k] = Object.assign({}, c, { kg: kg, status: status, changes: num(c.changes) + 1, at: Date.now(), pending: !!pending });
      if (!pending) delete B.cells[k].pending;
      persist();
      updateResultMeet(c.lifterId, srv);
    };
    if (B.mode === 'demo') {
      put(null, false);
      var srv0 = lsGet(DEMO_SRV); if (srv0 && srv0.srv) { srv0.srv[k] = Object.assign({}, srv0.srv[k] || {}, { kg: kg, status: status }); lsSet(DEMO_SRV, srv0); }
      say('Corrected. ' + who + '\'s result is updated');
      return Promise.resolve(true);
    }
    if (B.mode !== 'remote' || !root.DB || !root.DB.correctMeetAttempt) { say('Correcting a finished meet needs the meet-corrections update. Nothing was changed'); return Promise.resolve(false); }
    return root.DB.correctMeetAttempt(B.id, c.lifterId, c.lift, c.n, kg, status).then(function (r) {
      if (r && r.ok) { put(r, false); say('Corrected. ' + who + '\'s result is updated'); return true; }
      if (r && r.notReady) { say('Correcting a finished meet needs the meet-corrections update. Nothing was changed'); return false; }
      if (r && r.offline && typeof root._enqueueOutbox === 'function') {
        root._enqueueOutbox('meetFix', { dayId: B.id, lifterId: c.lifterId, lift: c.lift, n: c.n, kg: kg, status: status }, 'meetFix:' + B.id + ':' + k);
        put(null, true);
        say('Saved on this device, not sent yet. It goes up when you are back online');
        return true;
      }
      say('Not corrected: ' + ((r && r.error && r.error.message) || 'try again'));
      return false;
    });
  }
  // A self-coached lifter's own attempts for their planned meet (athlete.html's Meet day sheet). plan: normalizePlan's
  // shape; src 'lifter' is set here. → Promise<{ state: 'saved' | 'local' | 'queued' | 'failed', why? }>: saved = in
  // the account; local = kept on this device (the meet-corrections update isn't installed, or the server put it back);
  // queued = offline, in the app's outbox. Nothing says saved unless it is.
  function saveLifterPlan(meetId, plan) {
    var p = plan ? normalizePlan(Object.assign({}, plan, { src: 'lifter', at: new Date().toISOString() })) : null;
    var put = function () { if (root.Store) root.Store.update(function (x) { (x.meets || []).forEach(function (m) { if (m.id === meetId) m.attemptPlan = p; }); }); };
    var keepLocal = function () { var lp = localPlans(); if (p) lp[meetId] = p; else delete lp[meetId]; lsSet(LOCAL_PLANS, lp); };
    if (isDemo()) { var lp0 = localPlans(); if (lp0[meetId]) { delete lp0[meetId]; lsSet(LOCAL_PLANS, lp0); } put(); return Promise.resolve({ state: 'saved' }); }
    if (!root.DB || !root.DB.saveAttemptPlan) { keepLocal(); put(); return Promise.resolve({ state: 'local' }); }
    return root.DB.saveAttemptPlan(meetId, p).then(function (r) {
      if (r && r.ok && !r.refused) { var lp = localPlans(); if (lp[meetId]) { delete lp[meetId]; lsSet(LOCAL_PLANS, lp); } put(); return { state: 'saved' }; }
      if (r && (r.notReady || r.refused)) { keepLocal(); put(); return { state: 'local' }; }
      if (r && r.offline && typeof root._enqueueOutbox === 'function') { root._enqueueOutbox('attemptPlan', { meetId: meetId, plan: p }, 'attemptPlan:' + meetId); keepLocal(); put(); return { state: 'queued' }; }
      return { state: 'failed', why: r && r.error && r.error.message };
    }, function (e) {
      if (typeof root._enqueueOutbox === 'function') { root._enqueueOutbox('attemptPlan', { meetId: meetId, plan: p }, 'attemptPlan:' + meetId); keepLocal(); put(); return { state: 'queued' }; }
      return { state: 'failed', why: e && e.message };
    });
  }
  // "Chance of 600 now: 52%" for one lifter on the board, when their saved plan has a target: their cells
  // (made, missed, to come; the attempt being declared at draftKg) against the board's maxes. '' otherwise.
  function boardAimText(l, draftKey, draftKg) {
    if (!l || !l.meetId) return '';
    var pl = planOf((S().meets || []).find(function (m) { return m.id === l.meetId; }));
    if (!pl || !(num(pl.target) > 0)) return '';
    var lifts = {}, res = {}, bases = {};
    LIFTS.forEach(function (lift) {
      lifts[lift] = []; res[lift] = []; bases[lift] = boardMax(l, lift);
      [1, 2, 3].forEach(function (n) {
        var key = attemptKey(l.id, lift, n), c = B.cells[key];
        lifts[lift].push(key === draftKey ? draftKg : c && c.kg != null ? num(c.kg) : null);
        res[lift].push(c && isResult(c.status) ? c.status : null);
      });
    });
    return chanceNowText(pl.target, lifts, res, bases, 'kg');
  }
  // The max the board's odds stand on for one lifter: their own block (oddsMax). A demo lifter who is
  // not on this demo's roster has the demo's numbers; a guest from another team has none: no odds.
  function boardMax(l, lift) {
    var kg = l && l.athleteId ? oddsMax(l.athleteId, lift) : 0;
    if (!(kg > 0) && B && B.mode === 'demo' && l) {
      var dl = DEMO_LIFTERS.filter(function (x) { return x.id === l.id; })[0];
      if (dl) kg = dl.base[LIFTS.indexOf(lift)] || 0;
    }
    return kg;
  }
  // ---------- Lifters tab: flights, lots, weigh-in against class, rack heights ----------
  // patch: the fields this edit changed (rack: { key: value }). Remote: dirty per field, up on the next flush.
  function saveLifter(l, patch) {
    if (B.mode === 'demo') { persist(); var srv = lsGet(DEMO_SRV); if (srv) { srv.lifters = demoShared(srv.lifters); lsSet(DEMO_SRV, srv); } return; }
    if (B.mode !== 'remote' || !root.DB) { persist(); return; }
    B.dirtyLifters[l.id] = markDirty(B.dirtyLifters[l.id], patch || {});
    persist(); paintSync();
    if (online()) scheduleFlush(500);
  }
  function saveDay() {
    if (B.mode === 'demo') { persist(); var srv = lsGet(DEMO_SRV); if (srv) { srv.day = B.day; lsSet(DEMO_SRV, srv); } return; }
    if (B.mode === 'remote' && root.DB) { B.dirtyDay = true; B.dirtyDayV = (B.dirtyDayV || 0) + 1; persist(); if (online()) scheduleFlush(500); }
    else persist();
  }
  function paintLifters() {
    var wrap = E('div', { class: 'md-lifters' });
    var done = B.day.status === 'done';
    // The venue's clock: each flight's start and how many lift in it (the coach's lifters are only some
    // of them: the others count in attempts out and in every warm-up time), seconds an attempt, the break.
    var fs = E('div', { class: 'md-fstarts', role: 'group', 'aria-label': 'Flights at the venue' });
    var setFlight = function (f, patch) {
      B.day.flights = Object.assign({}, B.day.flights);
      var nx = Object.assign({}, B.day.flights[f], patch);
      Object.keys(nx).forEach(function (k) { if (nx[k] == null) delete nx[k]; });
      if (Object.keys(nx).length) B.day.flights[f] = nx; else delete B.day.flights[f];
      saveDay();
    };
    flightList().forEach(function (f) {
      var fl = (B.day.flights && B.day.flights[f]) || {};
      var cur = fl.start ? new Date(fl.start) : null;
      var val = cur && isFinite(cur.getTime()) ? String(cur.getHours()).padStart(2, '0') + ':' + String(cur.getMinutes()).padStart(2, '0') : '';
      var inp = E('input', { type: 'time', class: 'md-in md-in-time', value: val, 'aria-label': 'Flight ' + f + ' starts at' });
      inp.addEventListener('change', function () {
        var m = /^(\d\d):(\d\d)$/.exec(inp.value);
        if (!m) { setFlight(f, { start: null }); return; }
        var d = new Date(B.day.date + 'T00:00:00'); d.setHours(Number(m[1]), Number(m[2]), 0, 0);
        setFlight(f, { start: d.toISOString() });
      });
      var mine = B.lifters.filter(function (l) { return (l.flight || 'A') === f; }).length;
      var size = E('input', { type: 'number', inputmode: 'numeric', min: String(mine), max: '60', class: 'md-in md-in-s', value: fl.size ? String(fl.size) : '', placeholder: String(mine), 'aria-label': 'Lifters in flight ' + f + ' at the venue, all teams' });
      size.addEventListener('change', function () {
        var v = Math.round(num(size.value));
        setFlight(f, { size: v > mine && v <= 60 ? v : null });
        paintBoard();
      });
      [inp, size].forEach(function (x) { if (done) x.disabled = true; });
      var others = Math.max(0, num(fl.size) - mine);
      fs.appendChild(E('div', { class: 'md-fstart' }, E('b', {}, 'Flight ' + f),
        E('label', {}, E('span', {}, 'Starts'), inp),
        E('label', {}, E('span', {}, 'Lifters in the flight'), size),
        E('small', { class: 'md-fsize-note' }, others ? mine + ' yours · ' + others + ' from other teams counted in attempts out' : 'Only yours counted. Add the flight size from the venue\'s list')));
    });
    var secIn = E('input', { type: 'number', inputmode: 'numeric', min: '30', max: '300', step: '5', class: 'md-in md-in-s', value: String(B.day.sec || SEC_PER_ATTEMPT), 'aria-label': 'Seconds an attempt' });
    secIn.addEventListener('change', function () { var v = Math.round(num(secIn.value)); B.day.sec = v >= 30 && v <= 300 ? v : SEC_PER_ATTEMPT; secIn.value = String(B.day.sec); saveDay(); });
    var brkIn = E('input', { type: 'number', inputmode: 'numeric', min: '0', max: '60', class: 'md-in md-in-s', value: String(Math.round((B.day.breakSec != null ? B.day.breakSec : BREAK_SEC) / 60)), 'aria-label': 'Break between lifts, minutes' });
    brkIn.addEventListener('change', function () { var v = Math.round(num(brkIn.value)); B.day.breakSec = (v >= 0 && v <= 60 ? v : BREAK_SEC / 60) * 60; brkIn.value = String(B.day.breakSec / 60); saveDay(); });
    [secIn, brkIn].forEach(function (x) { if (done) x.disabled = true; });
    fs.appendChild(E('div', { class: 'md-fstart md-fclock' }, E('b', {}, 'Clock'),
      E('label', {}, E('span', {}, 'Seconds an attempt'), secIn), E('label', {}, E('span', {}, 'Break between lifts, min'), brkIn)));
    wrap.appendChild(fs);
    if (!done) wrap.appendChild(E('div', { class: 'md-lifters-acts' }, btn('Add a lifter from another team', 'md-btn-quiet', function () { openAddGuest(); })));
    var tb = E('table', { class: 'md-ltable' });
    tb.appendChild(E('thead', {}, E('tr', {}, E('th', { scope: 'col' }, 'Flight'), E('th', { scope: 'col' }, 'Lot'), E('th', { scope: 'col' }, 'Lifter'),
      E('th', { scope: 'col' }, 'Weigh-in'), E('th', { scope: 'col' }, 'Class'), E('th', { scope: 'col' }, 'Squat rack'), E('th', { scope: 'col' }, 'Safeties'),
      E('th', { scope: 'col' }, 'Bench rack'), E('th', { scope: 'col' }, 'Blocks'))));
    var tbody = E('tbody');
    B.lifters.slice().sort(function (a, b) { return String(a.flight).localeCompare(String(b.flight)) || num(a.lot) - num(b.lot); }).forEach(function (l) {
      var tr = E('tr');
      var upd = function (patch, repaint) {
        B.lifters = B.lifters.map(function (x) { return x.id === l.id ? Object.assign({}, x, patch, patch.rack ? { rack: Object.assign({}, x.rack, patch.rack) } : {}) : x; });
        l = B.lifters.find(function (x) { return x.id === l.id; });
        saveLifter(l, patch); if (repaint) paintBoard();
      };
      var fsel = E('select', { class: 'md-in md-in-s', 'aria-label': l.name + ' flight' });
      ['A', 'B', 'C', 'D'].forEach(function (f) { var o = E('option', { value: f }, f); if ((l.flight || 'A') === f) o.selected = true; fsel.appendChild(o); });
      fsel.addEventListener('change', function () { upd({ flight: fsel.value }, true); });
      var lot = E('input', { type: 'number', min: '1', max: '999', class: 'md-in md-in-s', value: l.lot || '', 'aria-label': l.name + ' lot number' });
      lot.addEventListener('change', function () { var v = Math.round(num(lot.value)); upd({ lot: v >= 1 && v <= 999 ? v : null }); });
      var bw = E('input', { type: 'text', inputmode: 'decimal', class: 'md-in md-in-m', value: l.bodyweight ? kgText(l.bodyweight) : '', placeholder: 'kg', 'aria-label': l.name + ' weigh-in, kg' });
      var clsInfo = E('small', { class: 'md-cls-line' });
      var paintCls = function () {
        var o = overClass(l.bodyweight, l.weightClass);
        var info = l.bodyweight && typeof root.weightClassInfo === 'function' ? root.weightClassInfo(num(l.bodyweight), l.sex) : null;
        var lw = !l.bodyweight && l.athleteId ? lastWeighIn(l.athleteId) : null;
        clsInfo.textContent = !l.bodyweight ? (lw ? 'Last weighed ' + kgText(lw.kg) + ' kg, ' + dayText(lw.date) : 'No weigh-in yet')
          : (o ? o.text : info ? info.cls : '') + (l.bwAt ? ' · weighed ' + (l.bwAt === today() ? 'today' : dayText(l.bwAt)) : '');
        clsInfo.className = 'md-cls-line' + (o && o.over ? ' is-over' : '');
      };
      bw.addEventListener('change', function () {
        var v = parseFloat(String(bw.value).replace(',', '.'));
        var patch = { bodyweight: v >= 20 && v <= 300 ? Math.round(v * 100) / 100 : null, bwAt: null };
        if (patch.bodyweight && !l.weightClass && typeof root.weightClassFor === 'function') patch.weightClass = root.weightClassFor(patch.bodyweight, l.sex) || '';
        upd(patch); paintCls();
      });
      var cls = E('input', { type: 'text', class: 'md-in md-in-m', value: l.weightClass || '', maxlength: '12', 'aria-label': l.name + ' class' });
      cls.addEventListener('change', function () { upd({ weightClass: String(cls.value).trim().slice(0, 12) }); paintCls(); });
      paintCls();
      var rackIn = function (key, label) {
        var i = E('input', { type: 'text', class: 'md-in md-in-s', maxlength: '8', value: (l.rack && l.rack[key]) || '', 'aria-label': l.name + ' ' + label });
        i.addEventListener('change', function () { var r = {}; r[key] = String(i.value).trim().slice(0, 8); upd({ rack: r }); });
        if (done) i.disabled = true;
        return i;
      };
      [fsel, lot, bw, cls].forEach(function (x) { if (done) x.disabled = true; });
      tr.appendChild(E('td', {}, fsel)); tr.appendChild(E('td', {}, lot));
      var nameTd = E('td', { class: 'md-name' }, E('b', {}, l.name), E('small', {}, l.athleteId ? (l.sex === 'female' ? 'Female' : l.sex === 'male' ? 'Male' : '') : 'Other team'));
      if (!l.athleteId && !done) {
        var rm = E('button', { type: 'button', class: 'md-link md-rm', 'aria-label': 'Remove ' + l.name + ' from the board' }, 'Remove');
        rm.addEventListener('click', function () { removeGuest(l); });
        nameTd.appendChild(rm);
      }
      tr.appendChild(nameTd);
      tr.appendChild(E('td', {}, bw, clsInfo)); tr.appendChild(E('td', {}, cls));
      tr.appendChild(E('td', {}, rackIn('squat', 'squat rack height'))); tr.appendChild(E('td', {}, rackIn('safety', 'safety height')));
      tr.appendChild(E('td', {}, rackIn('bench', 'bench rack height'))); tr.appendChild(E('td', {}, rackIn('blocks', 'foot blocks')));
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    wrap.appendChild(E('div', { class: 'md-table-wrap' }, tb));
    BS.main.appendChild(wrap);
  }
  // Over or under the class limit ('74 kg', '84+' never over). → { over, text } | null
  function overClass(bw, weightClass) {
    var lim = parseFloat(weightClass);
    if (!(num(bw) > 0) || !isFinite(lim)) return null;
    var plus = /\+/.test(String(weightClass));
    var over = !plus && num(bw) > lim;
    return { over: over, text: plus ? String(weightClass) : over ? kgText(r1(num(bw) - lim)) + ' over ' + weightClass : kgText(r1(lim - num(bw))) + ' under ' + weightClass };
  }
  // A lifter from another team: on the board so the order, attempts out and the warm-up clock are the
  // venue's, never part of the results (finish skips guests).
  function openAddGuest() {
    sheet('Add a lifter to a flight', function (card, close) {
      card.appendChild(E('p', { class: 'md-sheet-sub' }, 'From the venue\'s flight list. Their openers set the order; the table\'s declarations change it on the day.'));
      var name = E('input', { type: 'text', class: 'md-in', maxlength: '80', placeholder: 'Name', 'aria-label': 'Lifter name' });
      var fsel = E('select', { class: 'md-in', 'aria-label': 'Flight' });
      var fl = flightList(); ['A', 'B', 'C', 'D'].forEach(function (f) { var o = E('option', { value: f }, 'Flight ' + f); if (f === (B.flight || fl[0] || 'A')) o.selected = true; fsel.appendChild(o); });
      var lot = E('input', { type: 'number', inputmode: 'numeric', min: '1', max: '999', class: 'md-in', placeholder: 'Lot', 'aria-label': 'Lot number' });
      var ops = {};
      var row = E('div', { class: 'md-form-row' });
      LIFTS.forEach(function (l) { ops[l] = E('input', { type: 'text', inputmode: 'decimal', class: 'md-in', placeholder: LIFT_NAME[l], 'aria-label': LIFT_NAME[l] + ' opener, kg' }); row.appendChild(ops[l]); });
      card.appendChild(E('div', { class: 'md-form' }, name, E('div', { class: 'md-form-row' }, fsel, lot), E('span', { class: 'md-form-k' }, 'Openers, kg'), row));
      var go = btn('Add to the board', 'md-btn-primary md-btn-block', function () {
        var nm = String(name.value || '').trim().replace(/\s+/g, ' ').slice(0, 80);
        var openers = {}; LIFTS.forEach(function (l) { var v = parseFloat(String(ops[l].value).replace(',', '.')); if (v >= MIN_BAR && v <= MAX_KG) openers[l] = v; });
        if (!nm) { say('Give the lifter a name'); return; }
        if (!Object.keys(openers).length) { say('Add at least one opener'); return; }
        var lv = Math.round(num(lot.value));
        addGuest({ name: nm, flight: fsel.value, lot: lv >= 1 && lv <= 999 ? lv : null }, openers);
        close();
      });
      card.appendChild(go);
      card.appendChild(btn('Cancel', 'md-btn-quiet md-btn-block', close));
    });
  }
  function addGuest(o, openers) {
    if (!B || B.day.status === 'done') return;
    var id = B.mode === 'demo' ? 'md-g-' + uuid().slice(0, 8) : uuid();
    var l = { id: id, athleteId: null, meetId: null, name: o.name, sex: null, flight: o.flight || 'A', lot: o.lot, bodyweight: null, weightClass: '', rack: {} };
    var cells = guestCells(id, openers), keys = Object.keys(cells);
    B.lifters = B.lifters.concat([l]);
    keys.forEach(function (k) { cells[k].at = Date.now(); B.cells[k] = cells[k]; });
    if (B.mode === 'demo') {
      var srv = lsGet(DEMO_SRV); if (srv) { srv.lifters = demoShared(srv.lifters); lsSet(DEMO_SRV, srv); }
    } else if (B.mode === 'remote') B.dirtyLifters[id] = { _new: 1, _v: 1 };
    B.outbox = queue(B.outbox, keys, B.cells);
    persist(); paintBoard(); scheduleFlush(50);
    say(first(l.name) + ' is on the board in flight ' + l.flight);
  }
  function removeGuest(l) {
    var drop = function () {
      B.lifters = B.lifters.filter(function (x) { return x.id !== l.id; });
      Object.keys(B.cells).forEach(function (k) { if (B.cells[k].lifterId === l.id) { delete B.cells[k]; delete B.outbox[k]; } });
      delete B.dirtyLifters[l.id];
      persist(); paintBoard();
    };
    if (B.mode === 'demo') {
      drop();
      var srv = lsGet(DEMO_SRV);
      if (srv) { srv.lifters = demoShared(srv.lifters); Object.keys(srv.srv).forEach(function (k) { if (srv.srv[k].lifterId === l.id) delete srv.srv[k]; }); lsSet(DEMO_SRV, srv); }
      return;
    }
    if (B.mode !== 'remote' || (B.dirtyLifters[l.id] && B.dirtyLifters[l.id]._new) || B.pendingCreate) { drop(); return; }
    if (!online()) { say('Removing a lifter needs the wifi'); return; }
    root.DB.deleteMeetDayLifter(l.id).then(function (r) { if (r && r.ok) drop(); else say('Could not remove. Try again'); });
  }
  function finishedNote() {
    return E('div', { class: 'md-finished' }, E('b', {}, 'Finished'), E('span', {}, 'Results are in each lifter\'s meets. Best totals and DOTS count them from now on.'));
  }
  // ---------- Finish ----------
  function openFinish() {
    if (!B || B.day.status === 'done') return;
    var res = finishResults(B.day, B.lifters, B.cells);
    var open = boardOrder().filter(function (e) { return !isResult(e.status); }).length;
    sheet('Finish ' + B.day.name, function (card, close) {
      card.appendChild(E('p', { class: 'md-sheet-sub' }, (res.length ? 'Each result goes into the lifter\'s meets. Their best total and DOTS count it from now on.' : 'Nobody has a called attempt yet.') +
        (open ? ' ' + open + (open === 1 ? ' attempt is' : ' attempts are') + ' not called and will not count.' : '')));
      var ul = E('ul', { class: 'md-fin-list' });
      res.forEach(function (r) {
        var l = B.lifters.find(function (x) { return x.id === r.lifterId; }) || {};
        var sc = typeof root.meetScore === 'function' && l.bodyweight && !r.bombed.length && r.squat && r.bench && r.deadlift ? root.meetScore(r.total, num(l.bodyweight), l.sex || 'male', { federation: B.day.federation, division: B.day.division }) : null;
        ul.appendChild(E('li', {}, E('span', { class: 'md-fin-who' }, E('b', {}, l.name || ''), E('small', {}, r.made + ' of ' + r.taken + (r.bombed.length ? ' · no ' + r.bombed.map(function (x) { return LIFT_NAME[x].toLowerCase(); }).join(', ') : '') + (l.athleteId ? '' : ' · guest, not saved'))),
          E('span', { class: 'md-fin-tot' }, E('b', {}, kgText(r.total)), E('small', {}, sc && sc.points ? sc.label + ' ' + sc.points.toFixed(1) : 'kg'))));
      });
      card.appendChild(ul);
      var go = btn('Write results', 'md-btn-primary md-btn-block', function () {
        go.disabled = true;
        finishBoard(res).then(function (ok) { if (ok) close(); else go.disabled = false; });
      });
      if (!res.length) go.disabled = true;
      card.appendChild(go);
      card.appendChild(btn('Not yet', 'md-btn-quiet md-btn-block', close));
    });
  }
  function finishBoard(res) {
    if (B.mode === 'local') { say('Finishing writes results once the meet-day update is installed. The board is kept on this laptop'); return Promise.resolve(false); }
    var b0 = B;
    var done = function (text) {
      B.day = Object.assign({}, B.day, { status: 'done', finishedAt: new Date().toISOString() });
      persist(); paintBoard(); say(text);
      try { if (typeof root.renderMeetsScreen === 'function' && _meetsHost && document.body.contains(_meetsHost)) root.renderMeetsScreen(_meetsHost); } catch (e) {}
      return true;
    };
    if (B.mode === 'demo') {
      var ids = (S().athletes || []).map(function (a) { return a.id; }).concat(me() ? [me().id] : []);
      var written = 0;
      root.Store.update(function (x) {
        x.meets = x.meets || [];
        res.forEach(function (r) {
          if (!r.athleteId || ids.indexOf(r.athleteId) < 0) return;
          var row = { athleteId: r.athleteId, name: r.name, date: r.date, federation: r.federation, division: r.division, weightClass: r.weightClass, bodyweight: r.bodyweight,
            squat: r.squat, bench: r.bench, deadlift: r.deadlift, notes: r.notes, status: 'done', planned: false };
          var i = x.meets.findIndex(function (m) { return m.id === r.meetId && planned(m); });
          if (i >= 0) x.meets[i] = Object.assign({}, x.meets[i], row);
          else x.meets.push(Object.assign({ id: 'demo-md-res-' + r.lifterId + '-' + Date.now() }, row));
          written++;
        });
      });
      var srv = lsGet(DEMO_SRV); if (srv) { srv.day = Object.assign({}, srv.day, { status: 'done' }); lsSet(DEMO_SRV, srv); }
      return Promise.resolve(done(written === 1 ? 'One result written' : written + ' results written'));
    }
    // remote: everything up first, then the RPC.
    if (!online()) { say('Finishing needs the wifi. Every mark is kept here until then'); return Promise.resolve(false); }
    return flush().then(function () {
      if (B !== b0) return false;
      if (B.day.status === 'done') return false;   // finished on another device meanwhile (flush said so)
      if (B.pendingCreate) { say(B.sync === 'local' ? 'Finishing needs the meet-day update first. The board is kept on this laptop' : 'The board has not reached the server yet. Try again in a moment'); return false; }
      if (Object.keys(B.outbox).length || Object.keys(B.dirtyLifters).length) { say('Some changes have not gone up yet. Try again in a moment'); return false; }
      return root.DB.finishMeetDay(B.id).then(function (r) {
        if (!r || !r.ok) { say(r && r.notReady ? 'Finishing needs the meet-day update first' : r && r.finished ? 'This meet was already finished' : 'Could not finish. Try again'); return false; }
        // Each lifter hears their result is in (best effort; the push function decides who may be told).
        if (!r.already && root.DB.sendPush) (r.results || []).forEach(function (x) {
          if (x.athleteId) root.DB.sendPush({ toUserId: x.athleteId, title: B.day.name + ': your result is in', body: 'Your coach finished the meet. The result is in your meets.', url: '/athlete.html', tag: 'powa-meetday-' + B.id, category: 'program' }).catch(function () {});
        });
        // The done meets: fetch them so best totals move now.
        var ath = (r.results || []).map(function (x) { return x.athleteId; }).filter(Boolean);
        var after = ath.length && root.DB.listMeetsForAthletes ? root.DB.listMeetsForAthletes(ath).then(function (ms) {
          root.Store.update(function (x) { x.meets = (x.meets || []).filter(function (m) { return ath.indexOf(m.athleteId) < 0; }).concat(ms); });
        }) : Promise.resolve();
        return after.then(function () {
          var sk = (r.skipped || []).filter(function (x) { return x.reason !== 'guest'; });
          return done((r.results || []).length + ((r.results || []).length === 1 ? ' result written' : ' results written') + (sk.length ? '. Not written: ' + sk.map(function (x) { return first(x.name) + ' (' + x.reason + ')'; }).join(', ') : ''));
        });
      });
    });
  }
  // ---------- Printable attempt cards ----------
  function buildPrint(day, lifters, cells) {
    var old = document.querySelector('.md-print'); if (old) old.remove();
    var wrap = E('div', { class: 'md-print', 'aria-hidden': 'true' });
    var html = '';
    lifters.slice().sort(function (a, b) { return String(a.flight).localeCompare(String(b.flight)) || num(a.lot) - num(b.lot); }).forEach(function (l) {
      LIFTS.forEach(function (lift) {
        var c1 = cells[attemptKey(l.id, lift, 1)], c2 = cells[attemptKey(l.id, lift, 2)], c3 = cells[attemptKey(l.id, lift, 3)];
        var rack = lift === 'squat' ? [l.rack && l.rack.squat ? 'Rack ' + l.rack.squat : '', l.rack && l.rack.safety ? 'Safeties ' + l.rack.safety : ''] :
          lift === 'bench' ? [l.rack && l.rack.bench ? 'Rack ' + l.rack.bench : '', l.rack && l.rack.blocks ? 'Blocks ' + l.rack.blocks : ''] : [];
        var box = function (c, n) {
          var written = c && (n === 1 || c.status !== 'planned') ? kgText(c.kg) : '';
          var plan = c && !written && c.kg ? 'plan ' + kgText(c.kg) : '';
          return '<div class="mdp-box"><span class="mdp-n">' + ord(n) + '</span><b>' + esc(written) + '</b>' + (plan ? '<small>' + esc(plan) + '</small>' : '') + '</div>';
        };
        html += '<div class="mdp-card mdp-' + lift + '">' +
          '<header><span class="mdp-lift">' + esc(LIFT_NAME[lift]) + '</span><span class="mdp-meta">Flight ' + esc(l.flight || 'A') + (l.lot ? ' · Lot ' + esc(l.lot) : '') + '</span></header>' +
          '<div class="mdp-name">' + esc(l.name) + '</div>' +
          '<div class="mdp-sub">' + esc([l.weightClass, l.bodyweight ? kgText(l.bodyweight) + ' kg' : '', day.name, dayText(day.date)].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="mdp-boxes">' + box(c1, 1) + box(c2, 2) + box(c3, 3) + '</div>' +
          '<footer><span>' + esc(rack.filter(Boolean).join(' · ')) + '</span><span class="mdp-sign">Coach</span></footer>' +
          '</div>';
      });
    });
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    return wrap;
  }
  // Inside the iPhone app (html.native without web-demo: a phone browser's ?demo=1 borrows the app's layout, and its browser prints).
  function inAppShell() { var c = document.documentElement.classList; return c.contains('native') && !c.contains('web-demo') && !c.contains('web-app'); }
  function printCards() {
    if (!B || inAppShell()) return;
    buildPrint(B.day, B.lifters, B.cells);
    document.documentElement.classList.add('md-printing');
    var clean = function () { document.documentElement.classList.remove('md-printing'); var p = document.querySelector('.md-print'); if (p) p.remove(); window.removeEventListener('afterprint', clean); };
    window.addEventListener('afterprint', clean);
    try { window.print(); } catch (e) {}
  }

  // =====================================================================
  // 3. THE MEETS SCREEN (desk nav: Meets)
  // =====================================================================
  var _meetsHost = null;
  function listBoards() {
    var out = [];
    if (isDemo() && !freshDemo() && me() && me().userType !== 'athlete') { var srv = demoSeed(); demoStoreMeets(srv); out.push({ id: DEMO_ID, name: srv.day.name, date: srv.day.date, status: srv.day.status, lifters: demoOwn(srv.lifters).length, local: false }); }
    (lsGet(localBoardsKey()) || []).forEach(function (d) {
      var sv = lsGet(boardKey(d.id));
      if (sv && sv.day) d = Object.assign({}, d, { status: sv.day.status || d.status, name: sv.day.name || d.name });
      out.push(Object.assign({ local: true }, d));
    });
    return out;
  }
  function renderMeetsScreen(host) {
    if (!host) return null;
    _meetsHost = host;
    host.innerHTML = '';
    host.classList.add('md-screen');
    var s = S(), t = today();
    var boards = listBoards();
    // A meet with a board already is on the board (or under Meet days), not under Coming up.
    var boarded = {}; boards.forEach(function (b) { boarded[String(b.name || '').trim().toLowerCase() + '|' + b.date] = 1; });
    var groups = groupMeets(S().meets || [], s.athletes || [], t).filter(function (g) { return !boarded[g.key]; });
    var lifters = 0; groups.forEach(function (g) { lifters += g.rows.length; });
    // Today's board first: the one red action on this screen. The header counts it too (it isn't under Coming up).
    var live = boards.filter(function (b) { return b.date === t && b.status !== 'done'; })[0];
    var ahead = groups.length ? groups.length + (groups.length === 1 ? ' meet' : ' meets') + ' ahead · ' + lifters + (lifters === 1 ? ' lifter' : ' lifters') : '';
    // C13: "Plan a lifter's meet" is a button in the head (it was a quiet link under the list). With nothing planned it
    // stays in the empty state's card instead, the one place it is asked for.
    host.appendChild(E('div', { class: 'md-screen-head' + (groups.length ? ' has-act' : '') },
      E('div', { class: 'md-screen-hd' }, E('h1', { class: 'md-screen-title' }, 'Meets'),
        E('p', { class: 'md-screen-sub' }, live ? (ahead ? '1 today · ' + ahead : '1 meet today') : ahead || 'Nothing on the calendar')),
      groups.length ? pickLifterButton('md-head-act') : null));
    if (live) {
      var band = E('div', { role: 'region', class: 'md-today', 'aria-label': 'Today' });
      band.appendChild(E('div', { class: 'md-today-txt' }, E('span', { class: 'md-today-k' }, 'Today'), E('b', {}, live.name), E('small', {}, live.lifters + ' lifters' + (live.status === 'live' ? ' · lifting now' : ' · not started'))));
      band.appendChild(btn('Open the board', 'md-btn-primary', function () { openMeetDayBoard(live.id); }));
      host.appendChild(band);
    }
    var sec = E('div', { role: 'region', class: 'md-sec', 'aria-label': 'Coming up' });
    sec.appendChild(E('h2', { class: 'md-sec-h' }, 'Coming up'));
    if (!groups.length) {
      sec.appendChild(E('div', { class: 'md-empty' }, E('b', {}, 'No meet planned'), E('span', {}, 'Plan one from a lifter: attempts, the total and the score in one place.'), pickLifterButton()));
    } else {
      var ul = E('ul', { class: 'md-meets' });
      groups.forEach(function (g) {
        var li = E('li', { class: 'md-meet' });
        var d = new Date(g.date + 'T12:00:00');
        li.appendChild(E('div', { class: 'md-meet-date', 'aria-hidden': 'true' }, E('b', {}, String(d.getDate())), E('small', {}, d.toLocaleDateString(undefined, { month: 'short' }))));
        var weigh = g.weighIn ? (g.weighIn === '2h' ? '2 h weigh-in' : '24 h weigh-in') + (g.weighInAt ? ' ' + clock(Date.parse(g.weighInAt)) : '') : '';
        // The phone's narrow line never breaks "weigh-in" at its hyphen ("2 h weigh-" / "in 07:00"): "2 h weigh-in 07:00"
        // holds together and goes to the next line whole (no-break spaces, a no-break hyphen). The desk's line is as it was.
        if (weigh && !onDesk()) weigh = weigh.replace('weigh-in', 'weigh\u2011in').replace(/ /g, '\u00a0');
        var metaTxt = [g.federation, g.division, weigh].filter(Boolean).join(' · ') || dayText(g.date);
        var whoTxt = g.rows.map(function (r) { return r.name; }).join(', ');
        li.appendChild(E('div', { class: 'md-meet-main' }, E('b', { class: 'md-meet-name' }, g.name),
          // The desk: who is lifting first, then the federation, on one line.
          onDesk() ? E('span', { class: 'md-meet-who' }, E('span', {}, whoTxt), E('span', { class: 'md-meet-meta' }, ' · ' + metaTxt)) : E('span', { class: 'md-meet-meta' }, metaTxt),
          onDesk() ? null : E('span', { class: 'md-meet-who' }, whoTxt),
          // The desk: the season against this meet (does the block take them there?), one lifter at a time.
          onDesk() && g.rows.length === 1 && typeof root.deskMeetSeason === 'function' && g.daysOut > 0 ? E('span', { class: 'md-meet-season' }, root.deskMeetSeason(g.rows[0].athleteId, g.date)) : null));
        li.appendChild(E('div', { class: 'md-meet-side' }, E('span', { class: 'md-meet-count' }, g.daysOut === 0 ? 'Today' : g.daysOut === 1 ? 'Tomorrow' : g.daysOut + ' days'),
          E('span', { class: 'md-meet-plans' + (g.planned === g.rows.length ? ' is-all' : '') }, onDesk() ? (!g.planned ? 'No attempts yet' : g.planned === g.rows.length ? 'Attempts planned' : g.planned + ' of ' + g.rows.length + ' planned') : 'Attempts ' + g.planned + '/' + g.rows.length)));
        var acts = E('div', { class: 'md-meet-acts' });
        acts.appendChild(btn(g.planned ? 'Attempts' : 'Plan attempts', 'md-btn-quiet', function () { openAttemptPlanner(g.rows[0].meetId); }));
        if (g.daysOut <= 1 && !boards.some(function (b) { return b.date === g.date && String(b.name).trim().toLowerCase() === g.name.toLowerCase(); }))
          acts.appendChild(btn('Start meet day', 'md-btn-quiet', function () { startMeetDay(g); }));
        // Meets to calendar (night C): the meet and its weigh-in as an .ics (a download; the share sheet in the app).
        if (typeof root.saveMeetToCalendar === 'function')
          acts.appendChild(btn('Add to calendar', 'md-btn-quiet md-cal', function () { root.saveMeetToCalendar(calendarMeet(g), { uidKey: calendarKey(g), who: g.rows.map(function (r) { return first(r.name); }) }); }, { 'aria-label': 'Add to calendar: ' + g.name }));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
    host.appendChild(sec);
    var past = boards.filter(function (b) { return !(b.date === t && b.status !== 'done'); });
    if (past.length) {
      var ps = E('div', { role: 'region', class: 'md-sec', 'aria-label': 'Meet days' });
      ps.appendChild(E('h2', { class: 'md-sec-h' }, 'Meet days'));
      var pl = E('ul', { class: 'md-days' });
      past.forEach(function (b) {
        var li = E('li', {}, E('span', {}, E('b', {}, b.name), E('small', {}, dayText(b.date) + ' · ' + (b.status === 'done' ? 'finished' : b.local ? 'on this laptop, not sent yet' : 'not finished'))));
        li.appendChild(btn('Open', 'md-btn-quiet', function () { openMeetDayBoard(b.id); }));
        pl.appendChild(li);
      });
      ps.appendChild(pl);
      host.appendChild(ps);
    }
    // Real boards from the server (the list above shows local and demo ones at once).
    if (!isDemo() && root.DB && root.DB.listMeetDays && online()) {
      root.DB.listMeetDays().then(function (r) {
        if (!r || !r.ok || !r.days.length || _meetsHost !== host) return;
        var have = {}; boards.forEach(function (b) { have[b.id] = 1; });
        var fresh = r.days.filter(function (d) { return !have[d.id]; });
        if (!fresh.length) return;
        var cache = fresh.map(function (d) { return { id: d.id, name: d.name, date: d.date, status: d.status, lifters: 0 }; });
        _remoteBoards = cache;
        renderRemote(host, cache);
      });
    }
    return host;
  }
  var _remoteBoards = [];
  function renderRemote(host, list) {
    var t = today();
    var todayB = list.filter(function (b) { return b.date === t && b.status !== 'done'; })[0];
    if (todayB && !host.querySelector('.md-today')) {
      var band = E('div', { role: 'region', class: 'md-today', 'aria-label': 'Today' }, E('div', { class: 'md-today-txt' }, E('span', { class: 'md-today-k' }, 'Today'), E('b', {}, todayB.name), E('small', {}, todayB.status === 'live' ? 'Lifting now' : 'Not started')),
        btn('Open the board', 'md-btn-primary', function () { openMeetDayBoard(todayB.id); }));
      host.insertBefore(band, host.children[1] || null);
    }
    var ps = E('div', { role: 'region', class: 'md-sec' }, E('h2', { class: 'md-sec-h' }, 'Meet days'));
    var ul = E('ul', { class: 'md-days' });
    list.filter(function (b) { return b !== todayB; }).forEach(function (b) {
      ul.appendChild(E('li', {}, E('span', {}, E('b', {}, b.name), E('small', {}, dayText(b.date) + ' · ' + (b.status === 'done' ? 'finished' : 'not finished'))), btn('Open', 'md-btn-quiet', function () { openMeetDayBoard(b.id); })));
    });
    if (ul.children.length) { ps.appendChild(ul); host.appendChild(ps); }
  }
  // A grouped meet as one calendar event: one lifter's class when only one lifts at it; its lifters' weigh-ins by time
  // (one event per time, each naming its lifters: review m2). Pure: tested.
  function calendarMeet(g) {
    var byTime = {}, order = [];
    (g.rows || []).forEach(function (r) {
      var wi = r.weighIn || g.weighIn || null, at = r.weighInAt || (r.weighIn ? null : g.weighInAt) || null;
      var k = (wi || '') + '|' + (at || '');
      if (!byTime[k]) { byTime[k] = { weighIn: wi, weighInAt: at, who: [], ids: [] }; order.push(k); }
      byTime[k].who.push(first(r.name)); byTime[k].ids.push(String(r.meetId || ''));
    });
    var weighIns = order.map(function (k) { var x = byTime[k]; return { weighIn: x.weighIn, weighInAt: x.weighInAt, who: x.who, key: x.ids.filter(Boolean).sort()[0] || k }; });
    return { name: g.name, date: g.date, federation: g.federation, division: g.division, weighIn: g.weighIn, weighInAt: g.weighInAt,
      weighIns: weighIns.length > 1 ? weighIns : null, weightClass: (g.rows || []).length === 1 ? g.rows[0].weightClass : '' };
  }
  // The calendar file's id for a grouped meet: its first meet's id (the smallest), so renaming or moving the meet
  // updates the event instead of adding a copy (the name and date were the id: review m3). Pure: tested.
  function calendarKey(g) {
    var ids = (g.rows || []).map(function (r) { return String(r.meetId || ''); }).filter(Boolean).sort();
    return ids.length ? 'm-' + ids[0] : g.key;
  }
  function pickLifterButton(cls) {
    var b = btn('Plan a lifter\'s meet', cls || 'md-btn-quiet', function () {
      var ath = (S().athletes || []).slice().sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); });
      sheet('Whose meet?', function (card, close) {
        var ul = E('ul', { class: 'md-pick' });
        ath.forEach(function (a) { var li = E('li'); li.appendChild(btn(a.name || 'Lifter', 'md-pick-b', function () { close(); openAttemptPlanner(a.id); })); ul.appendChild(li); });
        if (!ath.length) ul.appendChild(E('li', { class: 'md-quiet' }, 'Nobody on your roster yet'));
        card.appendChild(ul);
      });
    });
    return b;
  }
  // A board from a planned meet: its lifters (flights of up to ten, lots in name order), the planned
  // attempts (the coach's plan, else the projected one), the first flight at the meet's start.
  function startMeetDay(g) {
    var s = S(), s0Today = today();
    var lifters = g.rows.map(function (r, i) {
      var m = (s.meets || []).find(function (x) { return x.id === r.meetId; }) || {};
      var sex = sexOf(r.athleteId, planOf(m), m);
      // One bodyweight: a weigh-in logged today is the board's (the same number Overview shows); else blank until typed.
      var wi = lastWeighIn(r.athleteId), bwToday = wi && wi.date === s0Today ? wi.kg : null;
      return { id: 'tmp-' + i, athleteId: r.athleteId, meetId: r.meetId, name: r.name, sex: sex, flight: String.fromCharCode(65 + Math.floor(i / 10)), lot: i + 1,
        bodyweight: bwToday, bwAt: bwToday ? wi.date : null, weightClass: m.weightClass || '', rack: {} };
    });
    var cells = {};
    lifters.forEach(function (l) {
      var m = (s.meets || []).find(function (x) { return x.id === l.meetId; });
      var p = planOf(m) || computePlan(l.athleteId, 'standard', l.sex);
      LIFTS.forEach(function (lift) { (p[lift] || []).forEach(function (kg, i) { if (kg) cells[attemptKey(l.id, lift, i + 1)] = { lifterId: l.id, lift: lift, n: i + 1, kg: kg, status: 'planned', changes: 0, at: 0 }; }); });
    });
    var startAt = new Date(g.date + 'T09:00:00');
    if (g.weighIn === '2h' && g.weighInAt && isFinite(Date.parse(g.weighInAt))) startAt = new Date(Date.parse(g.weighInAt) + 2 * 3600000);
    var flights = {}; lifters.forEach(function (l) { if (!flights[l.flight]) flights[l.flight] = { start: new Date(startAt.getTime() + (l.flight.charCodeAt(0) - 65) * 45 * 60000).toISOString() }; });
    if (isDemo()) { say('The demo has its own meet day: Riverside Open'); openMeetDayBoard(DEMO_ID); return; }
    // Every id is made here, so the board works at once, wifi or not: the day, its lifters and every
    // planned attempt go up through the board's own outbox (ensureCreated, then the marks), and a board
    // started before the meet-day update goes up the first time it opens after it.
    var id = uuid(), map = {};
    lifters.forEach(function (l) { map[l.id] = uuid(); l.id = map[l.id]; });
    var c2 = {};
    Object.keys(cells).forEach(function (k) { var c = cells[k]; c.lifterId = map[c.lifterId]; c2[attemptKey(c.lifterId, c.lift, c.n)] = c; });
    var day = { id: id, name: g.name, date: g.date, federation: g.federation, division: g.division, flights: flights, sec: SEC_PER_ATTEMPT, breakSec: BREAK_SEC, status: 'setup' };
    lsSet(boardKey(id), { day: day, lifters: lifters, cells: c2, outbox: queue({}, Object.keys(c2), c2), dirtyLifters: {}, pendingCreate: true, at: Date.now() });
    var list = lsGet(localBoardsKey()) || []; list.push({ id: id, name: day.name, date: day.date, status: 'setup', lifters: lifters.length, pending: true }); lsSet(localBoardsKey(), list);
    openMeetDayBoard(id);
    if (_meetsHost && document.body.contains(_meetsHost)) renderMeetsScreen(_meetsHost);
  }
  // A board that reached the server leaves the "on this laptop" list (the server's list has it now).
  function forgetPending(id) {
    var list = lsGet(localBoardsKey()) || [];
    var nx = list.filter(function (x) { return x.id !== id; });
    if (nx.length !== list.length) lsSet(localBoardsKey(), nx.length ? nx : null);
  }
  // The hook on a lifter's planned meet (coach.html's lifter page, the desk's workspace): plan the
  // attempts; on the day (or the day before) the Meets screen with the board. → element | null
  // opts.before: run first (the phone's lifter sheet closes, so the overlay has the keys).
  function plannerLink(meet, opts) {
    if (!hasDom || !meet || !meet.id || !planned(meet) || !meet.date || iso(meet.date) < today()) return null;
    var before = function () { try { if (opts && typeof opts.before === 'function') opts.before(); } catch (e) {} };
    var wrap = E('div', { class: 'md-hook' });
    wrap.appendChild(btn(hasPlan(meet) ? 'Attempts' : 'Plan attempts', 'md-btn-quiet', function (e) { e.stopPropagation(); before(); setTimeout(function () { openAttemptPlanner(meet.id); }, opts && opts.before ? 220 : 0); }));
    if (daysBetween(today(), iso(meet.date)) <= 1) wrap.appendChild(btn('Meet day', 'md-btn-quiet', function (e) { e.stopPropagation(); before(); setTimeout(function () { openMeetsScreen(); }, opts && opts.before ? 220 : 0); }));
    return wrap;
  }
  // Today's board, if one is set up and not finished (the demo has Riverside Open): open it; else the Meets screen,
  // where today's meet can be started. The phone's "Open meet day" lands here.
  function openTodayBoard() {
    var t = today(), live = null;
    try { live = listBoards().filter(function (b) { return b.date === t && b.status !== 'done'; })[0] || null; } catch (e) { live = null; }
    if (live) { openMeetDayBoard(live.id); return; }
    openMeetsScreen();
  }
  function openMeetsScreen() {
    var sh = shell('Meets', '', { cls: 'md-meets-root' });
    sh.titles.innerHTML = '';
    renderMeetsScreen(sh.body);
    return sh;
  }

  // =====================================================================
  // 4. THE LIFTER'S PHONE: "your next attempt"
  // =====================================================================
  var _next = { el: null, unsub: null, state: null, timer: null };
  function lifterNextEl() {
    var u = me();
    if (!u || !hasDom) return null;
    if (!_next.el) {
      _next.el = E('div', { role: 'region', class: 'md-next-slab', role: 'status', 'aria-live': 'polite', hidden: '' });
      window.addEventListener('storage', function (e) { if (e.key === DEMO_SRV) refreshLifter(); });
      _next.timer = setInterval(function () { if (_next.el && document.body.contains(_next.el)) { if (isDemo()) refreshLifter(); else paintLifter(); } }, 20000);
      refreshLifter();
    }
    return _next.el;
  }
  function refreshLifter() {
    var u = me(); if (!u) return;
    if (isDemo()) {
      var srv = lsGet(DEMO_SRV);
      if (!srv || srv.day.date !== today()) { _next.state = null; paintLifter(); return; }
      var l = srv.lifters.find(function (x) { return x.athleteId === u.id; });
      if (!l) { _next.state = null; paintLifter(); return; }
      var cells = {}; Object.keys(srv.srv).forEach(function (k) { cells[k] = srv.srv[k]; });
      _next.state = { day: srv.day, lifter: l, live: liveFor(srv.lifters, cells, srv.day, Date.now())[l.id], cells: cells };
      paintLifter(); return;
    }
    if (!root.DB || !root.DB.myMeetDay || !online()) return;
    root.DB.myMeetDay().then(function (r) {
      if (!r || !r.ok || !r.lifter) { _next.state = null; paintLifter(); return; }
      var cells = {}; (r.attempts || []).forEach(function (a) { cells[attemptKey(a.lifterId, a.lift, a.n)] = a; });
      _next.state = { day: r.day, lifter: r.lifter, live: r.lifter.live, cells: cells };
      paintLifter();
      if (!_next.unsub && root.DB.subscribeMyMeetDay) _next.unsub = root.DB.subscribeMyMeetDay(r.lifter.id, function (kind, row) {
        if (!_next.state) return;
        if (kind === 'lifter') { _next.state.lifter = row; _next.state.live = row.live; }
        else _next.state.cells[attemptKey(row.lifterId, row.lift, row.n)] = row;
        paintLifter();
      });
    });
  }
  function paintLifter() {
    var host = _next.el; if (!host) return;
    var st = _next.state;
    host.innerHTML = '';
    if (!st || !st.live) { host.hidden = true; return; }
    host.hidden = false;
    var v = st.live, now = Date.now();
    host.appendChild(E('div', { class: 'mdn-rule', 'aria-hidden': 'true' }));
    if (st.day.status === 'done' || v.done) {
      var tot = finishResults(st.day, [st.lifter], st.cells)[0];
      host.appendChild(E('div', { class: 'mdn-top' }, E('span', {}, 'Your meet is done')));
      host.appendChild(E('div', { class: 'mdn-kg' }, E('b', {}, tot ? kgText(tot.total) : '–'), E('small', {}, 'kg total')));
      host.appendChild(E('div', { class: 'mdn-line' }, tot ? tot.made + ' of ' + tot.taken + ' made' : ''));
      return;
    }
    var onDeck = v.out === 0;
    host.appendChild(E('div', { class: 'mdn-top' }, E('span', {}, onDeck ? 'You\'re on the platform' : 'Your next attempt'),
      E('b', { class: 'mdn-out' }, onDeck ? 'Now' : v.out + ' out')));
    host.appendChild(E('div', { class: 'mdn-kg' }, E('b', {}, kgText(v.kg)), E('small', {}, 'kg')));
    host.appendChild(E('div', { class: 'mdn-line' }, LIFT_NAME[v.lift] + ' · ' + ord(v.n) + ' · flight ' + v.flight + (v.status === 'planned' ? ' · not declared yet' : '')));
    if (v.n === 1 && v.opener) {
      var w = warmups(v.opener, v.eta, (st.day && st.day.sec) || SEC_PER_ATTEMPT, now);
      var cur = w.filter(function (x) { return x.state === 'now'; })[0], nx = w.filter(function (x) { return x.state === 'next'; })[0];
      var parts = [];
      if (cur) parts.push('Take ' + kgText(cur.kg) + ' kg × ' + cur.reps + ' now');
      if (nx) parts.push((cur ? 'then ' : 'First warm-up: ') + kgText(nx.kg) + ' kg at ' + clock(nx.at));
      if (!cur && !nx && !onDeck) parts.push('Last warm-up done. Chalk up');
      if (parts.length) host.appendChild(E('div', { class: 'mdn-warm' }, parts.join(' · ')));
    } else if (v.eta && v.eta > now + 60000) host.appendChild(E('div', { class: 'mdn-warm' }, 'About ' + clock(v.eta)));
  }
  // athlete.html?demo=1&meetday=1: the lifter's side of the demo meet day on its own (a planned
  // meet today carrying the coach's plan, and the board's state), no coach tab needed.
  function bootLifterDemo() {
    if (!isDemo() || !/[?&]meetday=1/.test(location.search) || !me()) return;
    var srv = demoSeed(); demoStoreMeets(srv);
  }

  // The stylesheet comes with the script (one tag per page), like video-review.css.
  function ensureCss() {
    try {
      if (!hasDom || !document.head || document.getElementById('mdCss')) return;
      var l = document.createElement('link'); l.id = 'mdCss'; l.rel = 'stylesheet'; l.href = 'meetday.css';
      document.head.appendChild(l);
    } catch (e) {}
  }
  if (hasDom && typeof location !== 'undefined' && /^https?:|^capacitor:|^file:/.test(String(location.protocol || ''))) ensureCss();
  Object.assign(root, { openAttemptPlanner: openAttemptPlanner, openMeetDayBoard: openMeetDayBoard, renderMeetsScreen: renderMeetsScreen, openMeetsScreen: openMeetsScreen,
    attemptOdds: attemptOdds, attemptPlans: attemptPlans, totalChance: totalChance, totalChanceLive: totalChanceLive, planForTotal: planForTotal });
  if (hasDom && typeof location !== 'undefined' && /[?&]meetday=1/.test(String(location.search || ''))) {
    var bootTry = 0;
    var boot = function () { if (me()) bootLifterDemo(); else if (++bootTry < 40) setTimeout(boot, 250); };
    if (typeof setTimeout === 'function') setTimeout(boot, 300);
  }


  // planFor(athleteId): the attempt planner for one lifter (the desk's "Plan a meet" on a lifter with none).
  function planFor(athleteId) { if (hasDom && athleteId) openAttemptPlanner(athleteId); }
  // The desk demo: today's meet day and its planned meets in the roster from the start.
  // ?fresh=1 (a brand-new coach) has no meets, so no Riverside Open board either.
  function freshDemo() { return typeof root.isFreshDemo === 'function' && root.isFreshDemo(); }
  function deskDemo() { if (isDemo() && !freshDemo() && me() && me().userType !== 'athlete') demoStoreMeets(demoSeed()); }
  return { pure: pure, lifterPlan: lifterPlan, saveLifterPlan: saveLifterPlan, fixAttempt: function (k, kg, st) { return B ? fixAttempt(k, kg, st) : Promise.resolve(false); }, lifterNextEl: lifterNextEl, openMeetsScreen: openMeetsScreen, openTodayBoard: openTodayBoard, plannerLink: plannerLink, planFor: planFor, deskDemo: deskDemo, buildPrint: buildPrint,
    oddsMax: oddsMax,
    platesPerSide: platesPerSide, DEMO_ID: DEMO_ID, _board: function () { return B; } };
})();
(typeof window !== 'undefined' ? window : globalThis).MeetDay = MeetDay;
