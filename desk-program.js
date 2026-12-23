/* desk-program.js: the laptop's program editor, "the week as a program" (2 Nov 2026, coach-desk-v3; rebuilt 3 Nov, the
   owner: "clean understandable and easy to edit/rebuild", "no coach would wanna work on it" as it was).
   A coach writes twenty lifters' weeks every weekend: the whole week in view, every set read at a glance, a load changed in
   one keystroke, Publish, next lifter. 9 Dec: the page as the website's coach desk draws it (coach-preview/desk/
   programs.html, the spec; desk-programs.css). Programs opens on the overview (every lifter's card, what's due, your
   programs, the starters: THE OVERVIEW below); a card opens the editor, top to bottom: a toolbar on the page title's line
   that stays (‹ Programs, the lifters up and down, n of N,
   Block | Week; Preview, ⋯ and the one crimson at the top right; the lifter's name in it once theirs has scrolled away),
   who they are (the face, the name, one line of facts, the maxes at the right), "The block" (a week a column, a lift a
   row: the top set and the hard sets; a week picked there is the week written), then the Block sheet (bsSheet) or the
   Week sheet: ‹ Week 2 ›, its dates and state, the rebuild tools (Copy, Progress with a preview, Clear, undo and redo,
   last week's suggestions as a chip), then the days as bands and each line of sets a row on the sheet's columns
   (Exercise · Lifted · Sets · Reps · RPE or % · Load · Notes), each cell a real input that reads as text until it's
   touched: Tab along a row, Enter down a column, a % in "RPE or %" fills the load from the max. A lifter opens on their
   week to write (a draft, the week last week's suggestions go into, the next empty week). Exercises drag within a day
   and between days; + Add exercise opens a picker that also takes a typed line ("Paused bench 3x4 @7").
   Drafts (the owner's poll, "When I press Publish"): a week the lifter hasn't started can carry draft: true; only trailing
   weeks can be drafts (app.js liftWeeks hides them from the lifter). The one crimson says the next job, in this order:
   Take N suggestions, Publish week N, Send the changes to Arjun, Write week N (brief, 3 Nov); with nothing left to do,
   Next: the next lifter with a week to write.
   desk.js hands its builder over (deskBuilderHead / deskBuilderBody; D23, 13 Dec 2026: Block and Week are the two ways to
   write a block, the previous editor and the set-by-set view are gone); the Teams screen's program and loads come from team(). Every edit is one
   path, apply(op): the same app.js block loops the phone's helpers use (blockPatch / blockResize / blockAppend / blockRemove),
   one undo entry (desk.js dkPbRemember), persistProgram (the demo writes nothing). Coach-authored text is drawn as text.
   The pure part (model, cells, the planner, mutate, drafts, the demo's accessories) is unit-tested in tests.html
   "desk program (desk-program.js)"; no top-level function declarations (test/run-unit-tests.js checks names). */
(function () {
  'use strict';
  // The week sheet (9 Dec, the spec's): the day card before it (4 Nov, "C · Like the lifter app": each exercise a band,
  // the load the big number, the effort as Train's pill) is now a day band and a row a line, one cell a field, as the
  // owner writes in his Google Sheet; what was lifted is the Lifted column, the circles a set at its end.
  var MAIN = ['squat', 'bench', 'deadlift'];
  var REST_RX = /\b(rest|off|recovery)\b/i;   // the builder's isRestDay heuristic (coach.html, critical fix #1)
  var RX_KEYS = ['weight', 'reps', 'rpe', 'rpeHi', 'rir', 'pct', 'pctHi', 'weightHi', 'pctFeel'];
  var FIELD_KEYS = ['tempo', 'pause', 'pauseAt', 'acc', 'accTxt', 'accKg'];

  /* ====================================================================================================
     PURE
     ==================================================================================================== */
  function n2(v) { var x = Number(v); return isFinite(x) ? Math.round(x * 100) / 100 : 0; }
  function num(v) { return v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null; }
  function isMain(lift) { return MAIN.indexOf(lift) >= 0; }
  function isLogged(s) { return !!(s && (s.completed || s.skipped || s.missed)); }
  // The editor's draft UI (the Draft mark, Publish week N, "Week 3 draft") waits on app.js DRAFTS_ON, as making one does;
  // the lifter's side hides a flagged week whatever the switch (app.js weekIsDraft).
  function isDraft(w) { return draftsOn() && typeof weekIsDraft === 'function' ? weekIsDraft(w) : false; }
  function draftsOn() { return typeof DRAFTS_ON !== 'undefined' && !!DRAFTS_ON && !onTpl(); }   // a template has no drafts
  function isRest(day) { return !!day && !(day.exercises || []).length && REST_RX.test(day.name || ''); }
  function weekSets(w) { var out = []; ((w && w.days) || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) { out.push(s); }); }); }); return out; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  // What the coach wrote for each set (a logged set keeps its planned load and reps beside what was lifted).
  function planOf(ex) { return ((ex && ex.sets) || []).map(function (s) { return Object.assign({}, s, { weight: typeof planWeight === 'function' ? planWeight(s) : s.weight, reps: s.plannedReps || s.reps }); }); }
  function titleOf(ex) {
    if (!ex) return '';
    if (typeof _exShortTitle === 'function') return _exShortTitle(ex);
    return isMain(ex.lift) ? ((ex.variant && ex.variant !== 'Competition' ? ex.variant + ' ' : '') + ex.lift) : (ex.exerciseName || ex.lift || 'Exercise');
  }
  function swapOf(ex) { var sw = typeof exSwap === 'function' ? exSwap(ex) : null; return sw && sw.to !== sw.from ? sw : null; }
  function topRpe(g) { var lo = num(g.rpe); if (lo == null) return null; var hi = num(g.rpeHi); return hi != null && hi > lo ? hi : lo; }
  // -1 lighter, 1 heavier, 0 the same or not comparable (a % against a %, else kg against kg).
  function cmpLoad(a, b) {
    var pa = num(a.pct), pb = num(b.pct);
    if (pa != null && pb != null) return pa < pb ? -1 : pa > pb ? 1 : 0;
    var wa = Number(a.weight) || 0, wb = Number(b.weight) || 0;
    if (wa > 0 && wb > 0) return wa < wb ? -1 : wa > wb ? 1 : 0;
    return 0;
  }
  // An exercise's lines: one per block of sets as written (groupSets). Sets the lifter added on the day (extra) are never
  // a written line: an all-extra block counts toward "+1 extra". → { lines: [{ g, start, count, real }], extras }
  function exLines(ex) {
    var sets = (ex && ex.sets) || [];
    var groups = typeof groupSets === 'function' ? groupSets(planOf(ex)) : [];
    var lines = [], extras = 0;
    groups.forEach(function (g) {
      var real = sets.slice(g.startIdx, g.startIdx + g.count);
      var nx = real.filter(function (s) { return s && s.extra; }).length;
      if (nx === real.length) { extras += nx; return; }
      lines.push({ g: g, start: g.startIdx, count: g.count - nx, real: real });
    });
    return { lines: lines, extras: extras };
  }
  // The role a line plays: one line says nothing; the first single is "top set" ("single" for one rep); a later line
  // lighter or easier than the first is "back-off".
  function roleOf(lines, i) {
    if (!lines || lines.length < 2) return '';
    var g0 = lines[0].g, g = lines[i].g;
    if (i === 0) return lines[0].count === 1 ? (Number(g0.reps) === 1 ? 'single' : 'top set') : '';
    var e0 = topRpe(g0), e = topRpe(g);
    return cmpLoad(g, g0) < 0 || (e != null && e0 != null && e < e0) ? 'back-off' : '';
  }
  // A logged set against its block's written RPE: + over its top, − under its bottom, 0 inside (desk.js _dkSetGap).
  function setGap(s, g) {
    if (!s || !s.completed || s.actualRpe == null || s.actualRpe === '' || g.rir || g.rpe == null || g.rpe === '') return null;
    var lo = Number(g.rpe), hi = Number(g.rpeHi) > lo ? Number(g.rpeHi) : lo, f = Number(s.actualRpe);
    return f > hi ? Math.round((f - hi) * 10) / 10 : f < lo ? Math.round((f - lo) * 10) / 10 : 0;
  }
  // The gap's colour: alert ≥1 over (coral), warn ≥0.5 over (amber), cool ≤ −0.5 (blue), '' on target (plain).
  function gapCls(gap) { return gap == null ? '' : gap >= 1 ? 'alert' : gap >= 0.5 ? 'warn' : gap <= -0.5 ? 'cool' : ''; }
  function rangeText(lo, hi, show, sep) { return show(lo) + (Number(hi) > Number(lo) ? (sep || '–') + show(hi) : ''); }
  // The day card's gap and circles (one colour a meaning, the owner's rule: red is only the logo and the one action).
  // gapTone: over (a point or more over what was written: solid amber) · half (half a point over: an amber outline) ·
  // under (half a point or more under: blue) · ok (on it: green) · done (lifted, nothing written to compare with: grey) ·
  // todo (not logged, or skipped: a hollow circle).
  function gapTone(gap) { return gap == null ? 'done' : gap >= 1 ? 'over' : gap >= 0.5 ? 'half' : gap <= -0.5 ? 'under' : 'ok'; }
  // The gap as its badge says it: "+1.5", "+0.5", "−1", 'ok' (a check), '' (nothing to say).
  function gapWord(gap) { var t = gapTone(gap); return t === 'over' || t === 'half' ? '+' + n2(gap) : t === 'under' ? '−' + n2(-gap) : t === 'ok' ? 'ok' : ''; }
  // A set's circle: its own RPE against its block's (g).
  function setTone(s, g) { return s && s.completed ? gapTone(setGap(s, g)) : 'todo'; }
  // The load cell. env: { unit, show(kg), maxKg(lift), estKg(ex, g), team }.
  // → { text (at rest), edit (when typing), ph (a placeholder), kind: kg | pct | rpe | feel, noMax }
  function loadCell(g, ex, env) {
    var show = env.show || n2, u = env.unit || 'kg';
    var pct = num(g.pct), w = Number(g.weight) > 0 ? Number(g.weight) : 0, wHi = Number(g.weightHi) > w ? Number(g.weightHi) : 0;
    if (pct != null) {
      var pTxt = rangeText(pct, g.pctHi, n2) + '%', pEdit = rangeText(pct, g.pctHi, n2, '-') + '%';
      if (env.team) return { text: pTxt, edit: pEdit, ph: '', kind: 'pct', noMax: false };
      var mx = isMain(ex.lift) && env.maxKg ? Number(env.maxKg(ex.lift)) || 0 : 0;
      var kg = w || (mx && typeof pctLoadKg === 'function' ? pctLoadKg(pct, mx) : 0);
      var kgHi = w ? wHi : (mx && num(g.pctHi) > pct && typeof pctLoadKg === 'function' ? pctLoadKg(g.pctHi, mx) : 0);
      return { text: kg ? pTxt + ' · ' + rangeText(kg, kgHi, show) : pTxt, edit: pEdit, ph: '', kind: 'pct', noMax: !kg && isMain(ex.lift) };
    }
    if (w) return { text: rangeText(w, wHi, show) + ' ' + u, edit: rangeText(w, wHi, show, '-'), ph: '', kind: 'kg', noMax: false };
    if (num(g.rpe) != null) {
      var est = !env.team && env.estKg ? Number(env.estKg(ex, g)) || 0 : 0;
      return { text: '', edit: '', ph: est ? '≈' + show(est) + ' ' + u : '', kind: 'rpe', noMax: false, est: est };
    }
    return { text: '', edit: '', ph: 'by feel', kind: 'feel', noMax: false };
  }
  function effortCell(g) {
    if (num(g.rpe) == null) return { text: '', edit: '', rir: !!g.rir };
    var r = !!g.rir, t = typeof effortInputText === 'function' ? effortInputText(g, r) : String(g.rpe);
    return r ? { text: t.replace('-', '–') + ' RIR', edit: t + ' RIR', rir: true } : { text: '@' + t.replace('-', '–'), edit: '@' + t, rir: false };
  }
  function fieldsCell(g, unit) {
    return { text: typeof setFieldsShort === 'function' ? setFieldsShort(g) : '', edit: typeof setFieldsCellText === 'function' ? setFieldsCellText(g, unit === 'lb' || unit === 'lbs' ? 'lbs' : 'kg') : '' };
  }
  // What they lifted on a line: "185 × 3 @9" (one set), "3 × 5 @7.5" (+ " · 165" when the load wasn't what was written),
  // "2 of 3 × 5", "Skipped". gap: the colour of the line's top set against the RPE written. null: nothing logged.
  function liftedOf(line, env) {
    var real = line.real || [], g = line.g, show = env.show || n2;
    if (!real.some(isLogged)) return null;
    var done = real.filter(function (s) { return s.completed; });
    if (!done.length) return { text: real.some(function (s) { return s.skipped; }) ? 'Skipped' : 'Missed', gap: '', top: null };
    var top = done.reduce(function (b, s) { var w = Number(s.weight) || 0, bw = Number(b.weight) || 0; return w > bw || (w === bw && (Number(s.actualRpe) || 0) > (Number(b.actualRpe) || 0)) ? s : b; }, done[0]);
    var rpe = top.actualRpe != null && top.actualRpe !== '' ? ' @' + n2(top.actualRpe) : '';
    var w = Number(top.weight) || 0, reps = Number(top.reps) || 0, text;
    if (line.count === 1 && done.length === 1) text = (w ? show(w) + ' × ' : '') + reps + (w ? '' : reps === 1 ? ' rep' : ' reps') + rpe;
    else if (done.length >= line.count) text = done.length + ' × ' + reps + rpe + (w && Math.abs(w - (Number(g.weight) || 0)) >= 0.05 ? ' · ' + show(w) : '');
    else text = done.length + ' of ' + line.count + ' × ' + (Number(g.reps) || reps) + rpe;
    return { text: text, gap: gapCls(setGap(top, g)), gapN: setGap(top, g), top: top };
  }
  /* ---------- the week at a glance: each day's status, date, size and length ---------- */
  function d10(v) { return String(v == null ? '' : v).slice(0, 10); }
  function isIso(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function isoAdd(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function monISO(iso) { var d = new Date(d10(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); }
  function topOf(lo, hi) { var a = num(lo), b = num(hi); return b != null && a != null && b > a ? b : a; }
  // A session's length from what's written: a warm-up for each main lift (15 min for the first, 5 for each after; 5 for a
  // day of accessories), then about 5 min a heavy main-lift set (@8 and up, 3 reps or fewer, or 80% and up), 4 any other
  // main-lift set, 2.5 an accessory set; to the nearest 5, 15 at least. → minutes (0: nothing written)
  function dayMinutes(D) {
    var m = 0, mains = {};
    ((D && D.exercises) || []).forEach(function (e) {
      var sets = (e.sets || []).filter(function (s) { return !s.extra; });
      if (!sets.length) return;
      var main = isMain(e.lift);
      if (main && !mains[e.lift]) { m += Object.keys(mains).length ? 5 : 15; mains[e.lift] = 1; }
      sets.forEach(function (s) {
        if (!main) { m += 2.5; return; }
        var r = topOf(s.rpe, s.rpeHi), reps = Number(s.plannedReps || s.reps) || 0, p = topOf(s.pct, s.pctHi);
        m += (r != null && r >= 8) || (reps > 0 && reps <= 3) || (p != null && p >= 80) ? 5 : 4;
      });
    });
    if (!m) return 0;
    if (!Object.keys(mains).length) m += 5;
    return Math.max(15, Math.round(m / 5) * 5);
  }
  // A day as its card and its chip say it. ctx: { today, start (its week's Monday), live (a set landed in the last half
  // hour) }. The date is only one we know: the day it was lifted, else the day it's pinned to (never a guessed weekday).
  // → { rest, empty, total, done, skipped, lifts, sets, minutes, liftsIn, date, dateKind: done | pinned | '',
  //     status: rest | empty | live | done | part | today | missed | planned }
  function daySummary(D, ctx) {
    ctx = ctx || {};
    var exs = (D && D.exercises) || [], all = [], doneOn = '', liftsIn = [];
    exs.forEach(function (e) {
      (e.sets || []).forEach(function (s) {
        if (!s.extra) all.push(s);
        if (s.completed && s.completedAt) { var x = d10(s.completedAt); if (x > doneOn) doneOn = x; }
      });
      if (isMain(e.lift) && (e.sets || []).length && liftsIn.indexOf(e.lift) < 0) liftsIn.push(e.lift);
    });
    var done = all.filter(function (s) { return s.completed; }).length, skipped = all.filter(function (s) { return !s.completed && (s.skipped || s.missed); }).length;
    var pinned = isIso(d10(D && D.scheduledDate)) ? d10(D.scheduledDate) : '';
    var rest = isRest(D), t = d10(ctx.today), ended = !!(ctx.start && t && isoAdd(d10(ctx.start), 7) <= t);
    var out = { rest: rest, empty: !rest && !all.length, total: all.length, done: done, skipped: skipped, lifts: exs.length, sets: all.length,
      minutes: dayMinutes(D), liftsIn: liftsIn, date: doneOn || pinned, dateKind: doneOn ? 'done' : pinned ? 'pinned' : '', status: 'planned' };
    if (rest) out.status = 'rest';
    else if (!all.length) out.status = 'empty';
    else if (ctx.live) out.status = 'live';
    else if (done >= all.length) out.status = 'done';
    else if (done) out.status = doneOn === t && !ended ? 'today' : 'part';
    else if (skipped) out.status = 'missed';
    else if (pinned && pinned === t) out.status = 'today';
    else if (ended) out.status = 'missed';
    return out;
  }
  /* ---------- the block strip: a tile per week ---------- */
  // The week's effort as written: the average of each main-lift exercise's top set, '@8.3' (RPE; RIR counts as the RPE it
  // equals), else the average top % ('78%'), else ''. → { text, n, kind: rpe | pct | '' }
  function weekEffort(W) {
    var rs = [], ps = [];
    ((W && W.days) || []).forEach(function (d) {
      (d.exercises || []).forEach(function (e) {
        if (!isMain(e.lift)) return;
        var r = null, p = null;
        (e.sets || []).forEach(function (s) {
          if (s.extra) return;
          var a = topOf(s.rpe, s.rpeHi), q = topOf(s.pct, s.pctHi);
          if (a != null && (r == null || a > r)) r = a;
          if (q != null && (p == null || q > p)) p = q;
        });
        if (r != null) rs.push(r); else if (p != null) ps.push(p);
      });
    });
    var avg = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    if (rs.length) { var v = Math.round(avg(rs) * 10) / 10; return { text: '@' + v, n: v, kind: 'rpe' }; }
    if (ps.length) { var q2 = Math.round(avg(ps)); return { text: q2 + '%', n: q2, kind: 'pct' }; }
    return { text: '', n: null, kind: '' };
  }
  // The block as tiles. o: { today, starts: [Monday | null per week], nowIdx, meet: { date, name } | null, gap: the weeks
  // between the block's end and the meet }. A week's phase is its intensity against the block's (app.js teamWeekPhases:
  // build · heavy · peak · deload), said only when the block has a shape (a flat block says nothing).
  // → { tiles: [{ idx, n, start, end, state, draft, now, written, sessions: [{ name, state: done | part | missed | todo }],
  //      done, planned, effort, phase, wOut }], gap: { from, to, n } | null, meet: { name, date, wOut } | null }
  function stripModel(weeks, o) {
    o = o || {};
    weeks = weeks || [];
    var starts = o.starts || [], nowIdx = o.nowIdx == null ? -1 : o.nowIdx;
    var phases = typeof teamWeekPhases === 'function' ? teamWeekPhases(weeks) : [];
    var shaped = phases.some(function (p) { return p && p !== 'build'; });
    var meetMon = o.meet && isIso(d10(o.meet.date)) ? monISO(o.meet.date) : null;
    var outOf = function (st) { if (!meetMon || !st) return null; var w = Math.round((Date.parse(meetMon) - Date.parse(st)) / 6048e5); return w >= 0 && w <= 52 ? w : null; };
    var tiles = weeks.map(function (W, i) {
      var st = isIso(starts[i]) ? starts[i] : null, sessions = [];
      (W.days || []).forEach(function (D) {
        var ds = daySummary(D, { today: o.today, start: st });
        if (ds.status === 'rest' || ds.status === 'empty') return;
        sessions.push({ name: D.name || '', state: ds.status === 'done' ? 'done' : ds.status === 'part' || (ds.status === 'today' && ds.done) ? 'part' : ds.status === 'missed' ? 'missed' : 'todo' });
      });
      return { idx: i, n: Number(W.number) || i + 1, start: st, end: st ? isoAdd(st, 6) : null, state: weekState(W, i, nowIdx), draft: isDraft(W), now: i === nowIdx,
        written: weekSets(W).length > 0, sessions: sessions, done: sessions.filter(function (x) { return x.state === 'done' || x.state === 'part'; }).length,
        planned: sessions.length, effort: weekEffort(W), phase: shaped ? (phases[i] || '') : '', wOut: outOf(st) };
    });
    var last = tiles[tiles.length - 1];
    var gap = o.gap >= 1 && last ? { from: last.n + 1, to: last.n + o.gap, n: o.gap } : null;
    var meet = o.meet && isIso(d10(o.meet.date)) ? { name: o.meet.name || 'Meet', date: d10(o.meet.date), wOut: last && last.start ? outOf(last.start) : null } : null;
    return { tiles: tiles, gap: gap, meet: meet };
  }
  /* ---------- the block as a sheet (20 Nov 2026): the Block view's rows, its deload, the clipboard ---------- */
  // An exercise's identity across weeks: the same lift, variant and name (matchIn's rule); a day that has it twice counts.
  function exIdOf(ex) { return (ex.lift || '') + '|' + (ex.variant || '') + '|' + String(ex.exerciseName || '').trim().toLowerCase(); }
  // The block's rows: per day position, every exercise any week has there, in the order the weeks write them (an exercise
  // a later week adds sits after the one it follows there). at[w]: its place in week w's day, -1 when that week hasn't it.
  // → { days: [{ di, name, rest, rows: [{ key, id, k, di, lift, variant, exerciseName, title, at }] }] }
  function blockRows(weeks) {
    weeks = weeks || [];
    var nDays = weeks.reduce(function (m, w) { return Math.max(m, (w.days || []).length); }, 0), days = [];
    for (var di = 0; di < nDays; di++) {
      var rows = [], name = '', anyEx = false, allRest = true, has = false;
      weeks.forEach(function (W, wi) {
        var D = (W.days || [])[di];
        if (!D) return;
        has = true;
        if (D.name) name = D.name;
        if (!isRest(D)) allRest = false;
        var seen = {}, prev = -1;
        (D.exercises || []).forEach(function (ex, ei) {
          anyEx = true;
          var id = exIdOf(ex), k = seen[id] = (seen[id] || 0) + 1;
          var ri = -1;
          for (var j = 0; j < rows.length; j++) if (rows[j].id === id && rows[j].k === k) { ri = j; break; }
          if (ri < 0) {
            ri = prev + 1;
            rows.splice(ri, 0, { key: di + ':' + id + ':' + k, id: id, k: k, di: di, lift: ex.lift, variant: ex.variant || '', exerciseName: ex.exerciseName || '',
              title: titleOf(ex), at: weeks.map(function () { return -1; }) });
          }
          rows[ri].at[wi] = ei;
          prev = ri;
        });
      });
      days.push({ di: di, name: name || 'Day ' + (di + 1), rest: has && allRest && !anyEx, rows: rows });
    }
    return { days: days };
  }
  // A deload of a cell's sets: about 60% of each line's sets (one at least), 10% lighter (a % of the max, or a load to the
  // lifter's jump), 1.5 RPE easier (not under 5). A back-off ("-10%") keeps its words: its load comes from the top set.
  // → fresh sets, nothing logged (the caller reads them back through gridReadCell).
  function deloadSets(sets, stepKg) {
    stepKg = Number(stepKg) > 0 ? Number(stepKg) : 2.5;
    var groups = typeof groupSets === 'function' ? groupSets(sets || []) : [], out = [];
    var kg = function (v) { return Math.round(Math.round(Number(v) * 0.9 / stepKg) * stepKg * 100) / 100; };
    groups.forEach(function (g) {
      var n = Math.max(1, Math.round(g.count * 0.6));
      for (var i = 0; i < n; i++) {
        var s = Object.assign({}, sets[g.startIdx], { completed: false, actualRpe: null, completedAt: null });
        if (!(Number(s.off) > 0)) {
          if (s.pct != null && s.pct !== '') {
            // To the 2.5% steps coaches write (82.5% → 75%, not 74.25%).
            s.pct = Math.round(Number(s.pct) * 0.9 / 2.5) * 2.5; s.weight = 0; delete s.weightHi;
            if (s.pctHi != null && s.pctHi !== '') s.pctHi = Math.round(Number(s.pctHi) * 0.9 / 2.5) * 2.5;
          } else if (Number(s.weight) > 0) {
            s.weight = kg(s.weight);
            if (Number(s.weightHi) > 0) s.weightHi = kg(s.weightHi);
          }
        }
        if (s.rpe != null && s.rpe !== '') {
          s.rpe = Math.max(5, Number(s.rpe) - 1.5);
          if (s.rpeHi != null && s.rpeHi !== '') { s.rpeHi = Math.max(5, Number(s.rpeHi) - 1.5); if (s.rpeHi <= s.rpe) delete s.rpeHi; }
        }
        out.push(s);
      }
    });
    return out;
  }
  // A step a week that composes: a target written the same way (the same lines) keeps everything but the fields this step
  // moves (+0.5 RPE then +2.5% gives both; the old Progress wrote each from the source again, the second undid the first).
  // A target written another way, or empty, takes the stepped source. cur, stepped: plan sets. → sets
  var STEP_FIELDS = { rpe: ['rpe', 'rpeHi'], pct: ['pct', 'pctHi', 'weight', 'weightHi'], kg1: ['weight', 'weightHi'], kg2: ['weight', 'weightHi'] };
  function stepInto(cur, stepped, kind) {
    var keys = STEP_FIELDS[kind];
    if (!keys || !cur || !cur.length || cur.length !== stepped.length) return stepped;
    for (var i = 0; i < cur.length; i++) if (Number(cur[i].reps) !== Number(stepped[i].reps) || !!cur[i].off !== !!stepped[i].off) return stepped;
    return cur.map(function (s, i) {
      var o = Object.assign({}, s), n = stepped[i];
      if (kind === 'pct' && (n.pct == null || n.pct === '')) return o;
      if ((kind === 'kg1' || kind === 'kg2') && (n.pct != null && n.pct !== '' || !(Number(n.weight) > 0))) return o;
      if (kind === 'rpe' && (n.rpe == null || n.rpe === '')) return o;
      keys.forEach(function (k) { if (n[k] == null || n[k] === '') delete o[k]; else o[k] = n[k]; });
      return o;
    });
  }
  // Cells copied from Sheets, Excel or Numbers: tab-separated rows, a cell with a tab, a line break or a quote in quotes.
  // → [[cell text]] (each cell's whitespace collapsed; a trailing empty row dropped)
  function tsvParse(text) {
    var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n'), rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
      if (ch === '"' && cur === '') { q = true; continue; }
      if (ch === '\t') { row.push(cur); cur = ''; continue; }
      if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; continue; }
      cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.map(function (r) { return r.map(function (c) { return c.replace(/\s+/g, ' ').trim(); }); });
  }
  /* ---------- the add-exercise picker ---------- */
  var ALIASES = [[/\bpause\b/g, 'paused'], [/\bcg\b/g, 'close grip'], [/\bohp\b/g, 'overhead press'], [/\bdb\b/g, 'dumbbell'], [/\bcomp\b/g, 'competition'],
    [/\bdl\b/g, 'deadlift'], [/\bdeads?\b/g, 'deadlift'], [/\bsquats\b/g, 'squat'], [/\bbp\b/g, 'bench'], [/\bsldl\b/g, 'stiff leg deadlift']];
  function normQ(s) { var t = String(s == null ? '' : s).toLowerCase().replace(/[-_/]+/g, ' ').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim(); ALIASES.forEach(function (a) { t = t.replace(a[0], a[1]); }); return t; }
  // Everything the picker offers: what's in this block (latest first, up to five), each main lift's variants, then the
  // accessories by group. o: { recent: [{ lift, variant, exerciseName }], variants(lift), accessories: { push: [..] } }.
  // → [{ key, group: recent | squat | bench | deadlift | push | pull | legs, lift, variant, exerciseName, title, hay }]
  function pickerItems(o) {
    o = o || {};
    var out = [], seen = {};
    var vs = o.variants || (typeof variantsFor === 'function' ? variantsFor : function () { return ['Competition']; });
    var acc = o.accessories || (typeof ACCESSORY_EXERCISES !== 'undefined' ? ACCESSORY_EXERCISES : {});
    var add = function (x) { x.hay = normQ(x.title + ' ' + (x.variant && x.variant !== 'Competition' ? x.variant : '') + ' ' + (isMain(x.lift) ? x.lift + ' competition' : x.lift)); out.push(x); };
    (o.recent || []).forEach(function (r) {
      if (!r || !r.lift) return;
      var t = titleOf(r), k = t.toLowerCase();
      if (!t || seen[k] || Object.keys(seen).length >= 5) return;
      seen[k] = 1;
      add({ key: 'recent:' + k, group: 'recent', lift: r.lift, variant: r.variant || '', exerciseName: r.exerciseName || '', title: t });
    });
    MAIN.forEach(function (L) { vs(L).forEach(function (v) { var x = { lift: L, variant: v, exerciseName: '' }; add({ key: L + ':' + v, group: L, lift: L, variant: v, exerciseName: '', title: titleOf(x) }); }); });
    ['push', 'pull', 'legs'].forEach(function (G) { (acc[G] || []).forEach(function (n) { add({ key: G + ':' + n, group: G, lift: G, variant: '', exerciseName: n, title: n }); }); });
    return out;
  }
  // The picker's search: every word typed starts a word of the exercise (pause, cg, ohp, db, rdl understood), a name that
  // starts with it first, this block's own before the rest among equals; one entry per exercise. → items, best first
  function pickerSearch(items, q) {
    var t = normQ(q);
    var once = function (list) { var seen = {}; return list.filter(function (x) { var k = String(x.title).toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; }); };
    if (!t) return once((items || []).slice());
    var words = t.split(' '), scored = [];
    (items || []).forEach(function (x, i) {
      var hw = String(x.hay || normQ(x.title)).split(' ');
      var all = words.every(function (w) { return hw.some(function (h) { return h.indexOf(w) === 0; }); });
      var sub = !all && String(x.hay || '').indexOf(t) >= 0;
      if (!all && !sub) return;
      scored.push({ x: x, i: i, s: (normQ(x.title).indexOf(t) === 0 ? 4 : 0) + (all ? 2 : 1) + (x.group === 'recent' ? 0.5 : 0) });
    });
    scored.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    return once(scored.map(function (o2) { return o2.x; }));
  }
  // A line typed into the picker: "Pause squat 3x4 @7" → { name: 'Pause squat', rx: '3x4 @7' }.
  function splitTyped(v) {
    var s = String(v == null ? '' : v).trim(), m = s.match(/^(.*?)[\s:–-]*(\d+\s*(?:x|×|\*|sets?\b).*)$/i);
    return { name: (m ? m[1] : s).replace(/[\s:–-]+$/, '').trim(), rx: m ? m[2].trim() : '' };
  }
  // A week's state on its tab: write (nothing written) · done (every set logged) · now (the week they're in) · past · next.
  function weekState(w, i, nowIdx) {
    var sets = weekSets(w).filter(function (s) { return !s.extra; });
    if (!sets.length) return 'write';
    if (sets.every(isLogged)) return 'done';
    if (i === nowIdx) return 'now';
    return nowIdx >= 0 && i < nowIdx ? 'past' : 'next';
  }
  // The week as the editor draws it. weeks: the block's; wi: the week; env: { unit, show, maxKg, estKg, nowIdx, team,
  // today, starts (each week's Monday), live(set) }.
  // → { weeks: [{ idx, n, state, draft }], week: { idx, n, state, draft, empty, lifted }, days: [{ key, idx, name, rest,
  //     empty, total, done, skipped, doneOn, sum (daySummary), exercises: [{ key, idx, cell, title, full, name, tag, lift,
  //     main, maxKg, note, athleteNote, swap, lock, lines: [{ key, idx, start, count, sid, role, sets, reps, load, effort,
  //     fields, lock, lifted }], extras }] }] }
  function model(weeks, wi, env) {
    env = env || {};
    weeks = weeks || [];
    var nowIdx = env.nowIdx == null ? -1 : env.nowIdx;
    var W = weeks[wi] || null;
    var out = { weeks: weeks.map(function (w, i) { return { idx: i, n: Number(w.number) || i + 1, state: weekState(w, i, nowIdx), draft: isDraft(w) }; }), week: null, days: [] };
    if (!W) return out;
    out.week = Object.assign({}, out.weeks[wi], { empty: !weekSets(W).length, lifted: !env.team && weekSets(W).some(isLogged), prevLifted: false });
    // A week nothing's been lifted in yet shows, beside each line, what the same line lifted the week before.
    var PW = !env.team && !out.week.lifted && wi > 0 ? weeks[wi - 1] : null;
    var start = env.starts && isIso(env.starts[wi]) ? env.starts[wi] : null;
    (W.days || []).forEach(function (D, di) {
      var exs = D.exercises || [];
      var all = []; exs.forEach(function (e) { (e.sets || []).forEach(function (s) { all.push(s); }); });
      var doneOn = '';
      all.forEach(function (s) { if (s.completed && s.completedAt) { var x = String(s.completedAt).slice(0, 10); if (x > doneOn) doneOn = x; } });
      var live = !env.team && typeof env.live === 'function' && all.some(function (s) { return env.live(s); });
      var day = { key: String(D.id != null ? D.id : 'd' + di), idx: di, name: D.name || '', rest: isRest(D), empty: !exs.length, total: all.length,
        done: all.filter(function (s) { return s.completed; }).length, skipped: all.filter(function (s) { return s.skipped || s.missed; }).length, doneOn: doneOn,
        sum: daySummary(D, { today: env.team ? '' : env.today, start: env.team ? null : start, live: live }), wkLifted: !!out.week.lifted, exercises: [] };
      var pd = PW && (PW.days || [])[di];
      exs.forEach(function (ex, ei) {
        var sw = env.team ? null : swapOf(ex), wx = sw && typeof exAsWritten === 'function' ? exAsWritten(ex) : ex;
        var pm = pd ? matchIn(pd, ex, ei) : -1, prevL = pm >= 0 ? exLines(pd.exercises[pm]).lines : [];
        var L = exLines(wx), anyDone = (ex.sets || []).some(function (s) { return s.completed; });
        var main = isMain(ex.lift), vr = main && wx.variant && wx.variant !== 'Competition' ? String(wx.variant) : '';
        var X = { key: String(ex.id != null ? ex.id : 'e' + ei), idx: ei, cell: wi + '.' + di + '.' + ei, title: titleOf(wx), full: typeof exTitle === 'function' ? exTitle(wx) : titleOf(wx),
          // the title row: the lift's name in its ink and the variant as a tag ("Squat" · "Paused"); an accessory by its own name
          name: main ? (typeof LIFT_LABELS !== 'undefined' && LIFT_LABELS[ex.lift]) || ex.lift : titleOf(wx), tag: vr ? vr.split(' ').map(function (w, k) { return /^[A-Z]{2,}$/.test(w) || !k ? w : w.toLowerCase(); }).join(' ') : '',
          maxKg: main && !env.team && env.maxKg ? Number(env.maxKg(ex.lift)) || 0 : 0,
          lift: ex.lift, variant: wx.variant || 'Competition', main: main, accMode: env.team && !main && typeof teamAccMode === 'function' ? teamAccMode(ex) : null, note: ex.note || '', athleteNote: env.team ? '' : (ex.athleteNote || ''), lock: !env.team && (!!sw || anyDone), swapped: !!sw,
          swap: sw ? (anyDone && typeof variantName === 'function' ? 'Lifted as ' + variantName(ex.lift, sw.to) : (typeof swapLine === 'function' ? swapLine(ex) : 'Swapped')) : '',
          extras: env.team ? 0 : L.extras, lines: [] };
        L.lines.forEach(function (ln, li) {
          var g = ln.g, s0 = (ex.sets || [])[ln.start] || {};
          var lockd = !env.team && (!!sw || ln.real.some(isLogged));
          X.lines.push({ key: X.key + ':' + String(s0.id != null ? s0.id : ln.start), idx: li, start: ln.start, count: ln.count, sid: s0.id != null ? String(s0.id) : '',
            role: roleOf(L.lines, li), sets: String(ln.count), reps: g.reps != null && g.reps !== '' ? String(n2(g.reps)) : '', g: g,
            load: loadCell(g, ex, env), effort: effortCell(g), fields: fieldsCell(g, env.unit), lock: lockd,
            lifted: env.team ? null : liftedOf(ln, env), prev: prevL[li] ? liftedOf(prevL[li], env) : null,
            real: env.team ? null : ln.real });   // the line's own sets: the day card draws a circle each
          if (X.lines[X.lines.length - 1].prev) out.week.prevLifted = true;
        });
        day.exercises.push(X);
      });
      out.days.push(day);
    });
    return out;
  }

  /* ---------- cells: what a coach types, read back ---------- */
  // A load as typed: "160", "140-145", "75%", "70-75%", "" (by feel). The display text pasted back reads too ("~185 kg
  // est." is the estimate: nothing written).
  // → { kind: kg | pct | feel, lo, hi } in the typed unit, or null when it doesn't read.
  function parseLoadCell(text) {
    var t = String(text == null ? '' : text).trim();
    if (/^[≈~].*\best\.?$/i.test(t)) return { kind: 'feel', lo: null, hi: null };
    t = t.replace(/^[≈~]\s*/, '');
    if (!t || /^by\s*feel$/i.test(t)) return { kind: 'feel', lo: null, hi: null };
    var pct = /%/.test(t);
    t = t.split('·')[0].replace(/%/g, '').replace(/\s*(kgs?|lbs?)\s*$/i, '').trim();
    var r = typeof parseLoadInput === 'function' ? parseLoadInput(t) : null;
    if (!r || r.lo == null) return null;
    if (pct && (r.lo > 150 || (r.hi != null && r.hi > 150))) return null;
    if (!pct && (r.lo > 1500 || (r.hi != null && r.hi > 1500))) return null;
    return { kind: pct ? 'pct' : 'kg', lo: r.lo, hi: r.hi };
  }
  // An effort as typed: "8", "@8.5", "7-8", "2 RIR", "1-2rir", "" (none). wasRir: the line is in RIR, so a bare "2" is 2 RIR.
  // → { rpe, rpeHi, rir: true | null } or null.
  function parseEffortCell(text, wasRir) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return { rpe: null, rpeHi: null, rir: null };
    var rir = /rir/i.test(t);
    var x = t.replace(/rir/ig, '').replace(/^@\s*/, '').replace(/^rpe\s*/i, '').trim();
    var r = typeof parseEffortInput === 'function' ? parseEffortInput(x, rir) : null;
    if ((!r || r.rpe == null) && !rir && wasRir) { r = parseEffortInput(x, true); if (r && r.rpe != null) rir = true; }
    if (!r || r.rpe == null) return null;
    return { rpe: r.rpe, rpeHi: r.rpeHi != null ? r.rpeHi : null, rir: rir ? true : null };
  }
  // Set fields as typed (the grid's words): a patch for applySetFieldPatch that also clears the fields the text dropped.
  // g: the line's block (its current fields). null when part of the text doesn't read as a field.
  function fieldsPatch(g, text, o) {
    o = o || {};
    var r = typeof parseSetFields === 'function' ? parseSetFields(text, { anywhere: true, unit: o.unit === 'lb' || o.unit === 'lbs' ? 'lbs' : 'kg', cols: o.cols || [] }) : { fields: {}, rest: text };
    if (String(r.rest || '').replace(/[\s·|;,+]+/g, '')) return null;
    var f = r.fields || {}, old = typeof setFieldsOf === 'function' ? setFieldsOf(g) : {}, p = {};
    FIELD_KEYS.forEach(function (k) { p[k] = f[k] != null ? f[k] : (k === 'tempo' ? '' : null); });
    Object.keys(old.cx || {}).forEach(function (k) { p['cx:' + k] = null; });
    Object.keys(f.cx || {}).forEach(function (k) { p['cx:' + k] = f.cx[k]; });
    return p;
  }
  // One cell typed into → the change it means for its line, or why it can't.
  // line: a model line; col: n (sets) | r (reps) | l (load) | e (effort) | f (fields);
  // ctx: { unit, toKg(v), maxKg (this lift's, 0 = none), main, team, cols }.
  // → { t: 'resize', to } | { t: 'patch', patch } | { t: 'fields', patch } | { none: true } | { error }
  function planCell(line, col, text, ctx) {
    ctx = ctx || {};
    var t = String(text == null ? '' : text).trim(), g = line.g || {};
    if (col === 'n') {
      if (!/^\d{1,2}$/.test(t) || +t < 1 || +t > 50) return { error: 'Sets: a number from 1 to 50' };
      return +t === line.count ? { none: true } : { t: 'resize', to: +t };
    }
    if (col === 'r') {
      if (!/^\d{1,3}$/.test(t) || +t < 1 || +t > 100) return { error: 'Reps: a number from 1 to 100' };
      return +t === Number(g.reps) ? { none: true } : { t: 'patch', patch: { reps: +t } };
    }
    if (col === 'l') {
      var L = parseLoadCell(t);
      if (!L) return { error: 'A load: 160, 140-145 or 75%' };
      var toKg = ctx.toKg || function (v) { return v; };
      var kg = function (v) { return Math.round(Number(toKg(v)) * 100) / 100; };
      var patch;
      if (L.kind === 'feel') patch = { weight: 0, weightHi: null, pct: null, pctHi: null, pctFeel: null };
      else if (L.kind === 'kg') patch = { weight: kg(L.lo), weightHi: L.hi ? kg(L.hi) : null, pct: null, pctHi: null, pctFeel: null };
      else {
        patch = { pct: L.lo, pctHi: L.hi || null, pctFeel: null };
        if (ctx.main) {
          // The team's main lifts carry no kg (each lifter's comes from their own max: desk-season.js dsParseMaster).
          var mx = ctx.team ? 0 : Number(ctx.maxKg) || 0;
          var lo = mx && typeof pctLoadKg === 'function' ? pctLoadKg(L.lo, mx) : 0, hi = mx && L.hi && typeof pctLoadKg === 'function' ? pctLoadKg(L.hi, mx) : 0;
          patch.weight = lo; patch.weightHi = hi > lo ? hi : null;
        }
      }
      var same = Object.keys(patch).every(function (k) { var a = patch[k], b = g[k]; return (a == null || a === 0) && (b == null || b === 0 || b === '') ? true : Number(a) === Number(b); });
      if (same) return { none: true };
      // A load typed over a % (P3 review #13): the % gives way to the kg, the effort (@7) stays, and the cell says so.
      var hadPct = g.pct != null && g.pct !== '' && Number(g.pct) > 0;
      return { t: 'patch', patch: patch, dropped: hadPct && L.kind === 'kg' ? num(g.pct) + (Number(g.pctHi) > Number(g.pct) ? '-' + num(g.pctHi) : '') + '%' : null };
    }
    if (col === 'e') {
      var E = parseEffortCell(t, !!g.rir);
      if (!E) return { error: 'Effort: @8, @7-8 or 2 RIR' };
      if (Number(E.rpe) === Number(g.rpe) && (E.rpeHi == null ? g.rpeHi == null : Number(E.rpeHi) === Number(g.rpeHi)) && !!E.rir === !!g.rir && !(E.rpe == null && g.rpe != null)) return { none: true };
      // A written load moves with its effort (P3 review #13: 160 for 5 @7.5 stayed 160 at 4 RIR): the kg scales by
      // what the RPE chart asks of those reps (rpeLoadPct), on the lifter's plates, and the cell says so. A % line
      // keeps its % (its kg comes from the max).
      var moved = effortLoad(g, E, ctx);
      return moved ? { t: 'patch', patch: Object.assign({}, E, moved.patch), moved: moved } : { t: 'patch', patch: E };
    }
    if (col === 'f') {
      var P = fieldsPatch(g, t, ctx);
      if (!P) return { error: 'Set fields read like tempo 3-1-0, paused 2s, + light bands, Bar: SSB' };
      var cur = fieldsCell(g, ctx.unit).edit;
      return t === cur ? { none: true } : { t: 'fields', patch: P };
    }
    return { error: 'That cell can’t be changed here' };
  }
  // A written kg on a line whose effort changes, scaled to the new effort. → { patch: { weight, weightHi? }, from, to } | null
  function effortLoad(g, E, ctx) {
    var w0 = num(g.weight), reps = num(g.reps);
    var top = function (lo, hi) { return num(hi) != null && num(hi) > num(lo) ? num(hi) : num(lo); };
    var r0 = top(g.rpe, g.rpeHi), r1 = top(E.rpe, E.rpeHi);
    if (!(w0 > 0) || !(reps > 0) || r0 == null || r1 == null || r0 === r1 || (g.pct != null && g.pct !== '' && Number(g.pct) > 0) || typeof rpeLoadPct !== 'function') return null;
    var step = typeof loadStepKg === 'function' ? loadStepKg(ctx && ctx.unit === 'lbs' ? 'lbs' : 'kg') : 2.5;
    var f = rpeLoadPct(reps, r1) / rpeLoadPct(reps, r0);
    var at = function (kg) { return Math.round(Math.round(kg * f / step) * step * 100) / 100; };
    var patch = { weight: at(w0) };
    if (num(g.weightHi) > w0) patch.weightHi = at(num(g.weightHi));
    return patch.weight === w0 ? null : { patch: patch, from: w0, to: patch.weight };
  }
  // The week sheet's "RPE or %" cell (9 Dec, the spec): "@8", "7-8", "2 RIR", "75%", "70-75% @7". A % is the line's load
  // (its kg from the max, as the Load cell takes a %); the rest is its effort. A line that had a % and is typed without
  // one goes back to RPE (the % and the load it came to go). → planCell's shape.
  var PCT_RX = /(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)\s*%/;
  function planEffort(line, text, ctx) {
    var t = String(text == null ? '' : text).trim(), g = (line && line.g) || {}, m = PCT_RX.exec(t);
    if (!m && num(g.pct) == null) return planCell(line, 'e', t, ctx);
    var rest = m ? (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() : t;
    var lp = planCell(line, 'l', m ? m[1].replace(/\s+/g, '').replace('–', '-').replace(/,/g, '.') + '%' : '', ctx);
    if (lp.error) return { error: 'RPE or %: 8, 2 RIR, 75% or 70-75% @7' };
    var ep = planCell(line, 'e', rest, ctx);
    if (ep.error) return { error: 'RPE or %: 8, 2 RIR, 75% or 70-75% @7' };
    if (lp.none && ep.none) return { none: true };
    var epPatch = ep.none ? {} : Object.assign({}, ep.patch);
    if (m && ep.moved) { delete epPatch.weight; delete epPatch.weightHi; }
    return { t: 'patch', patch: Object.assign({}, lp.none ? {} : lp.patch, epPatch), moved: m ? null : ep.moved || null, dropped: lp.dropped || null };
  }
  // ↑ / ↓ in that cell: a % by 2.5, else the effort by half a step.
  function stepEffort(text, dir, o) {
    var t = String(text == null ? '' : text);
    if (PCT_RX.test(t)) return t.replace(PCT_RX, function (all, p) { return stepCell('l', p.replace(/\s+/g, '').replace('–', '-') + '%', dir, o) || all; });
    return stepCell('e', t, dir, o);
  }
  // ↑ / ↓ on a cell: sets and reps by 1, load by the lifter's jump (2.5 kg, 5 lb) or 2.5 for a %, RPE by 0.5 (5 to 10),
  // RIR by 0.5 (0 to 5). → the new text, or null when there's nothing to step.
  function stepCell(col, text, dir, o) {
    o = o || {};
    var t = String(text == null ? '' : text).trim(), d = dir > 0 ? 1 : -1;
    var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    if (col === 'n' || col === 'r') { var v = parseInt(t, 10); if (!(v >= 0)) v = col === 'n' ? 1 : 5; return String(clamp(v + d, 1, col === 'n' ? 50 : 100)); }
    if (col === 'l') {
      var L = parseLoadCell(t);
      if (!L || L.kind === 'feel') { if (o.est > 0 && o.show) return String(o.show(o.est)); return null; }
      var st = L.kind === 'pct' ? 2.5 : (o.unit === 'lb' || o.unit === 'lbs' ? 5 : 2.5);
      var f = function (x) { return n2(Math.max(0, Math.round((x + d * st) / st * 100) / 100 * st)); };
      var a = f(L.lo), b = L.hi != null ? f(L.hi) : null;
      return a + (b != null && b > a ? '-' + b : '') + (L.kind === 'pct' ? '%' : '');
    }
    if (col === 'e') {
      var E = parseEffortCell(t, !!o.rir);
      if (!E || E.rpe == null) return o.rir ? '2 RIR' : '@8';
      if (E.rir) {
        var r0 = 10 - (E.rpeHi != null ? E.rpeHi : E.rpe), r1 = 10 - E.rpe;
        var lo = clamp(r0 + d * 0.5, 0, 5), hi = clamp(r1 + d * 0.5, 0, 5);
        return n2(lo) + (hi > lo ? '-' + n2(hi) : '') + ' RIR';
      }
      var p0 = clamp(E.rpe + d * 0.5, 5, 10), p1 = E.rpeHi != null ? clamp(E.rpeHi + d * 0.5, 5, 10) : null;
      return '@' + n2(p0) + (p1 != null && p1 > p0 ? '-' + n2(p1) : '');
    }
    return null;
  }
  // A whole line typed (the add row, ⌘D, an exercise with nothing written yet): the parsed sets into the old ones. A set
  // not yet lifted keeps its id (a merge matches sets by id) and takes every prescription field of the new one, ranges
  // included (140-145 → 140-150 used to be dropped, 2 Nov); a logged set is never rewritten here.
  function typedLineSets(oldSets, parsed) {
    oldSets = oldSets || [];
    return (parsed || []).map(function (ns, i) {
      var old = oldSets[i];
      if (!old || isLogged(old)) return ns;
      var changed = false;
      RX_KEYS.forEach(function (k) {
        var v = ns[k], has = v != null && v !== '' && v !== false;
        if (k === 'weight' || k === 'reps') { if (Number(old[k]) !== (Number(v) || 0)) changed = true; old[k] = Number(v) || 0; return; }
        if (k === 'rpe') { var nv = has ? Number(v) : null; if (old.rpe !== nv) changed = true; old.rpe = nv; return; }
        if (has) { if (old[k] !== v) changed = true; old[k] = v; } else if (k in old) { changed = true; delete old[k]; }
      });
      if (changed) delete old.adj;   // a suggestion's mark answered the old load, not this one
      return typeof assignSetFields === 'function' ? assignSetFields(old, ns) : old;
    });
  }

  /* ---------- ops on a block's weeks (both the lifter's program and a team's) ---------- */
  function exAt(weeks, op) {
    var W = (weeks || [])[op.wi], D = W && (W.days || [])[op.di], ex = D && (D.exercises || [])[op.ei];
    if (!ex || (op.exId != null && String(ex.id) !== String(op.exId))) return null;
    return { W: W, D: D, ex: ex };
  }
  function dayAt(weeks, op) {
    var W = (weeks || [])[op.wi], D = W && (W.days || [])[op.di];
    if (!D || (op.dayId != null && String(D.id) !== String(op.dayId))) return null;
    return { W: W, D: D };
  }
  // The line an op points at, from the live block: the same start and the same first set. null = stale.
  function lineAt(ex, op) {
    var L = exLines(ex).lines;
    var i = L.findIndex(function (l) { return l.start === op.start && String(((ex.sets || [])[l.start] || {}).id) === String(op.sid); });
    return i < 0 ? null : { line: L[i], idx: i, all: L };
  }
  var LINE_OPS = { patch: 1, resize: 1, fields: 1, removeGroup: 1 };
  // Why an op can't run on these weeks: 'stale' (it moved), 'logged' (a set in it was lifted), 'swapped' (lifted as a
  // variant that day), 'only' (the last block of an exercise), or '' when it can.
  function refuse(weeks, op, o) {
    o = o || {};
    if (LINE_OPS[op.t] || op.t === 'addGroup' || op.t === 'addSet' || op.t === 'sets') {
      var at = exAt(weeks, op);
      if (!at) return 'stale';
      if (!o.team && swapOf(at.ex)) return 'swapped';
      if (op.t === 'addGroup') return '';
      if (op.t === 'addSet') return !o.team && (at.ex.sets || []).some(isLogged) ? 'logged' : '';
      if (op.t === 'sets') return !o.team && (at.ex.sets || []).some(isLogged) ? 'logged' : '';
      var ln = lineAt(at.ex, op);
      if (!ln) return 'stale';
      if (!o.team && ln.line.real.some(isLogged)) return 'logged';
      if (op.t === 'removeGroup' && ln.all.length <= 1) return 'only';
      return '';
    }
    if (/^(note|removeEx|moveEx|dupEx|variant|pick)$/.test(op.t)) { var a2 = exAt(weeks, op); if (!a2) return 'stale'; if (op.t === 'variant' && !o.team && (a2.ex.sets || []).some(isLogged)) return 'logged'; return ''; }
    // Moved to another place or day: what was lifted stays on the day it was lifted; a rest day takes nothing.
    if (op.t === 'moveExTo') {
      var a3 = exAt(weeks, op), to = dayAt(weeks, { wi: op.wi, di: op.toDi, dayId: op.toDayId });
      if (!a3 || !to) return 'stale';
      if (!o.team && (a3.ex.sets || []).some(isLogged)) return 'logged';
      return isRest(to.D) ? 'rest' : '';
    }
    if (/^(renameDay|removeDay|moveDay|dupDay|addEx|clearDay|dateDay)$/.test(op.t)) return dayAt(weeks, op) ? '' : 'stale';
    // The Block view's new cell: into a day that's there and isn't a rest day.
    if (op.t === 'insertEx') { var di0 = dayAt(weeks, op); return !di0 ? 'stale' : isRest(di0.D) ? 'rest' : ''; }
    if (op.t === 'addDay' || op.t === 'addRest' || op.t === 'clearWeek') return (weeks || [])[op.wi] ? '' : 'stale';
    return 'stale';
  }
  // Clear a day: every exercise nothing was lifted in goes (what was lifted stays). → how many went
  function clearOut(D) {
    var before = (D.exercises || []).length;
    D.exercises = (D.exercises || []).filter(function (e) { return (e.sets || []).some(isLogged); });
    return before - D.exercises.length;
  }
  // The same exercise in another week's day: at its place, else the same lift, variant and name (desk.js _dkPbMatch).
  function matchIn(day, src, ei) {
    var same = function (e) { return !!e && e.lift === src.lift && (e.variant || '') === (src.variant || '') && String(e.exerciseName || '') === String(src.exerciseName || ''); };
    var exs = (day && day.exercises) || [];
    if (same(exs[ei])) return ei;
    return exs.findIndex(same);
  }
  function planWeightOf(s) { return typeof planWeight === 'function' ? planWeight(s) : s.weight; }
  function cloneEx(ex) {
    var uidF = typeof uid === 'function' ? uid : function (p) { return p + Math.random().toString(36).slice(2); };
    return { id: uidF('ex'), lift: ex.lift, variant: ex.variant || '', exerciseName: ex.exerciseName || '', note: ex.note || '',
      sets: (ex.sets || []).filter(function (s) { return !s.extra; }).map(function (s) {
        return Object.assign({ id: uidF('set'), weight: typeof planWeight === 'function' ? planWeight(s) : s.weight, reps: s.plannedReps || s.reps, rpe: s.rpe == null ? null : s.rpe, tempo: s.tempo || '', completed: false, actualRpe: null, completedAt: null, note: '' }, typeof rxOf === 'function' ? rxOf(s) : {});
      }) };
  }
  function moveIn(arr, i, dir) { var j = i + dir; if (j < 0 || j >= arr.length) return false; var x = arr.splice(i, 1)[0]; arr.splice(j, 0, x); return true; }
  // Run an op on a block's weeks, in place. op.claim: a team program's exercise changed for this lifter is theirs from
  // now on (ovr: the next push asks). → true when it ran, false when it's stale or refused (nothing changed).
  function mutate(weeks, op, o) {
    o = o || {};
    if (!op || refuse(weeks, op, o)) return false;
    var at, ln;
    if (LINE_OPS[op.t] || op.t === 'addGroup' || op.t === 'addSet' || op.t === 'sets' || /^(note|removeEx|moveEx|moveExTo|dupEx|variant|pick)$/.test(op.t)) at = exAt(weeks, op);
    switch (op.t) {
      case 'patch': ln = lineAt(at.ex, op); blockPatch(at.ex.sets, ln.line.start, ln.line.count, op.patch); break;
      case 'resize': ln = lineAt(at.ex, op); blockResize(at.ex.sets, ln.line.start, ln.line.count, op.to); break;
      case 'fields': ln = lineAt(at.ex, op); for (var i = ln.line.start; i < ln.line.start + ln.line.count; i++) applySetFieldPatch(at.ex.sets[i], op.patch); break;
      case 'removeGroup': ln = lineAt(at.ex, op); blockRemove(at.ex.sets, ln.line.start, ln.line.count); break;
      case 'addGroup': blockAppend(at.ex.sets = at.ex.sets || []); break;
      // + Set: one more set like the last one written, every prescription field with it (3 × 4 → 4 × 4)
      case 'addSet': {
        var ss = at.ex.sets = at.ex.sets || [], lastW = null;
        for (var k = ss.length - 1; k >= 0 && !lastW; k--) if (!ss[k].extra) lastW = ss[k];
        if (!lastW) { blockAppend(ss); break; }
        var nw = Object.assign(typeof newSet === 'function' ? newSet(planWeightOf(lastW), lastW.plannedReps || lastW.reps, lastW.rpe, lastW.tempo) : { weight: planWeightOf(lastW), reps: lastW.reps, rpe: lastW.rpe, tempo: lastW.tempo || '', completed: false }, typeof rxOf === 'function' ? rxOf(lastW) : {});
        ss.push(nw);
        break;
      }
      case 'sets': at.ex.sets = typedLineSets(at.ex.sets, op.sets); break;
      case 'note': at.ex.note = String(op.text || '').slice(0, 300); break;
      case 'variant': at.ex.variant = op.variant; break;
      // A team's accessory: the lifter picks the weight by RPE, or the coach sets each lifter's. Every week's copy of the
      // same exercise follows, so the block doesn't switch back and forth.
      case 'pick': {
        var pn = String(at.ex.exerciseName || '').trim().toLowerCase();
        weeks.forEach(function (w) { (w.days || []).forEach(function (dd) { (dd.exercises || []).forEach(function (e) {
          if (e !== at.ex && !(pn && e.lift === at.ex.lift && String(e.exerciseName || '').trim().toLowerCase() === pn)) return;
          if (op.on) e.pick = true; else delete e.pick;
        }); }); });
        break;
      }
      case 'removeEx': at.D.exercises.splice(op.ei, 1); break;
      case 'moveEx': if (!moveIn(at.D.exercises, op.ei, op.dir)) return false; break;
      // To place toEi of day toDi (counted without the one moving); the same place is no change.
      case 'moveExTo': {
        var dst = weeks[op.wi].days[op.toDi];
        var ti = Math.max(0, Math.min(((dst.exercises || []).length) - (dst === at.D ? 1 : 0), Number(op.toEi) || 0));
        if (dst === at.D && ti === op.ei) return false;
        var mv = at.D.exercises.splice(op.ei, 1)[0];
        (dst.exercises = dst.exercises || []).splice(ti, 0, mv);
        break;
      }
      case 'clearDay': if (!clearOut(dayAt(weeks, op).D)) return false; break;
      case 'clearWeek': { var gone = 0; (weeks[op.wi].days || []).forEach(function (d) { gone += clearOut(d); }); if (!gone) return false; break; }
      case 'dupEx': at.D.exercises.splice(op.ei + 1, 0, cloneEx(at.ex)); break;
      case 'addEx': { var d0 = dayAt(weeks, op); (d0.D.exercises = d0.D.exercises || []).push(op.ex); break; }
      // After the exercise op.after (by id; first in the day when there's none, or it's gone).
      case 'insertEx': {
        var dI = dayAt(weeks, op).D, xs = dI.exercises = dI.exercises || [];
        var aI = op.after != null ? xs.findIndex(function (e) { return String(e.id) === String(op.after); }) : -1;
        xs.splice(aI + 1, 0, op.ex);
        break;
      }
      case 'renameDay': dayAt(weeks, op).D.name = String(op.name || '').slice(0, 60); break;
      // The day on a date (the same field the lifter's pin writes, athlete.html pinDayToDate: day.scheduledDate), or none.
      // One day per date (REV-C05): the lifter's Train opens the first day on a date, so a date another day holds
      // is refused unless the op says where that day goes (op.swap: { dayId, date }, date null = no date).
      case 'dateDay': { var dD = dayAt(weeks, op).D;
        if (isIso(op.date)) {
          var cl = dateClash(weeks, dD.id, op.date);
          if (cl && !(op.swap && String(op.swap.dayId) === String(cl.D.id))) return false;
          if (cl) { if (isIso(op.swap.date) && op.swap.date !== op.date) cl.D.scheduledDate = op.swap.date; else delete cl.D.scheduledDate; }
          dD.scheduledDate = op.date;
        } else delete dD.scheduledDate; break; }
      case 'removeDay': weeks[op.wi].days.splice(op.di, 1); break;
      case 'moveDay': if (!moveIn(weeks[op.wi].days, op.di, op.dir)) return false; break;
      case 'dupDay': { var d1 = dayAt(weeks, op).D, uidF = typeof uid === 'function' ? uid : String;
        weeks[op.wi].days.splice(op.di + 1, 0, { id: uidF('day'), name: d1.name, exercises: (d1.exercises || []).map(cloneEx) }); break; }
      case 'addDay': weeks[op.wi].days.push(newDay(op.name || 'Day ' + (weeks[op.wi].days.length + 1))); break;
      case 'addRest': weeks[op.wi].days.push(newDay('Rest')); break;
      default: return false;
    }
    if (op.claim && at && at.ex && at.ex.srcId != null && op.t !== 'removeEx') at.ex.ovr = true;
    return true;
  }

  /* ---------- weeks: write, copy, append, publish ---------- */
  // The week "Write week N" copies: the nearest week before it with something written. -1 when there's none.
  function writeSource(weeks, wi) {
    for (var i = Math.min(wi, (weeks || []).length) - 1; i >= 0; i--) if (weekSets(weeks[i]).length) return i;
    return -1;
  }
  // Write week wi: a copy of its source week (app.js deskCopyWeekDays: rxOf, fresh ids, a swap undone, team links kept),
  // a draft when it can be (canDraftWeek). Refused when the week has logged sets or nothing comes before it.
  // Mutates weeks. → { ok, from, draft, why }
  function writeWeek(weeks, wi) {
    var W = (weeks || [])[wi];
    if (!W) return { ok: false, why: 'stale' };
    if (weekSets(W).some(isLogged)) return { ok: false, why: 'logged' };
    var src = writeSource(weeks, wi);
    if (src < 0) return { ok: false, why: 'nothing' };
    W.days = deskCopyWeekDays(weeks[src].days, W.days);
    return { ok: true, from: src, draft: draftWeekFrom(weeks, wi) };
  }
  // Append n empty weeks to the block (the same day names as its last week), numbered on: drafts while drafts are on
  // (app.js appendBlockWeek, the one append every path uses). → the first index.
  function appendWeeks(weeks, n) {
    var last = weeks[weeks.length - 1], at = weeks.length;
    var num = last ? (Number(last.number) || weeks.length) : 0;
    var uidF = typeof uid === 'function' ? uid : String;
    for (var i = 0; i < n; i++) {
      var w = { id: uidF('wk'), number: num + 1 + i, days: ((last && last.days) || [{ name: 'Day 1' }, { name: 'Day 2' }, { name: 'Day 3' }]).map(function (d) { return { id: uidF('day'), name: d.name || 'Day', exercises: [] }; }) };
      if (typeof appendBlockWeek === 'function') appendBlockWeek(weeks, w, { draft: true }); else weeks.push(w);
    }
    return at;
  }
  // The trailing rule, repaired (app.js keepWeeksDraftsTrailing, also run on every save). → changes
  function keepDraftsTrailing(weeks) { return typeof keepWeeksDraftsTrailing === 'function' ? keepWeeksDraftsTrailing(weeks) : 0; }

  /* ---------- the Programs list: a lifter's status ---------- */
  // o: { prog, week (status.week), reasons, live, toWrite (a week number with suggestions), today, nowIdx }
  // → { write: bool, text, line } ("Week 3 to write", "Week 3 draft", "Block ends Sun"; line: "Strength · week 2 of 3").
  function listStatus(o) {
    o = o || {};
    var prog = o.prog, wk = o.week;
    var name = prog ? String(prog.name || 'Program').replace(/\s+block$/i, '') || 'Program' : '';
    var weeksN = prog ? (prog.weeks || []).length : 0;
    var nowN = prog && o.nowIdx != null && o.nowIdx >= 0 && prog.weeks[o.nowIdx] ? (Number(prog.weeks[o.nowIdx].number) || o.nowIdx + 1) : null;
    var line = !prog ? 'No program' : name + (nowN != null ? ' · week ' + nowN + ' of ' + weeksN : wk ? (wk.finished ? ' · done' : ' · week ' + wk.number + ' of ' + wk.total) : '');
    if (!prog && o.team) return { write: true, text: 'On ' + (o.team.name || 'a team') + ', not pushed yet', line: line };   // 18 Dec: the team's push, not a block by hand
    if (!prog) return { write: true, text: 'No block yet', line: line };
    var weeks = prog.weeks || [];
    var dr = weeks.findIndex(function (w) { return isDraft(w) && weekSets(w).length; });
    if (dr >= 0) return { write: true, text: 'Week ' + (Number(weeks[dr].number) || dr + 1) + ' draft', line: line };
    var from = wk && !wk.finished && wk.idx != null ? wk.idx : -1;
    for (var i = Math.max(0, from + 1); from >= 0 && i < weeks.length; i++) if (!weekSets(weeks[i]).length) return { write: true, text: 'Week ' + (Number(weeks[i].number) || i + 1) + ' to write', line: line };
    if (o.toWrite) return { write: true, text: 'Week ' + o.toWrite + ' suggestions', line: line };
    var rs = o.reasons || [];
    if (rs.some(function (x) { return x.type === 'blockdone'; })) return { write: true, text: 'Block done', line: line };
    if (rs.some(function (x) { return x.type === 'blockend'; })) return { write: true, text: 'Block ends ' + (o.endDay || 'this week'), line: line };
    if (o.live) return { write: false, text: 'Training now', line: line };
    return { write: false, text: '', line: line };
  }

  /* ---------- the demo: accessories under each main lift ---------- */
  // Two or three accessories after each day's main lift (which stays first), loads from the lifter's own base, the
  // variant up 2.5 kg a week, logged on the days the main lift was (actualRpe null, no workout logs: e1RM, PRs, the
  // roster's lines and next week's suggestions read exactly as before). opts.skip: athlete ids left as they are.
  function seedAccessories(store, opts) {
    opts = opts || {};
    var skip = opts.skip || [], n = 0;
    var r25 = function (v) { return Math.max(0, Math.round(v / 2.5) * 2.5); };
    var uidF = typeof uid === 'function' ? uid : function (p) { return p + (++n); };
    var mk = function (lift, variant, name, count, reps, o2) {
      var ex = { id: uidF('ex'), lift: lift, variant: variant || '', exerciseName: name || '', note: '', sets: [] };
      for (var i = 0; i < count; i++) {
        var s = { id: uidF('set'), weight: o2.kg || 0, reps: reps, rpe: o2.rpe == null ? null : o2.rpe, tempo: o2.tempo || '', completed: false, actualRpe: null, completedAt: null, note: '' };
        if (o2.pct) s.pct = o2.pct;
        if (o2.pause) s.pause = o2.pause;
        ex.sets.push(s);
      }
      return ex;
    };
    ((store && store.programs) || []).forEach(function (p) {
      if (!p || !/^demo-d\d+$/.test(String(p.athleteId)) || skip.indexOf(p.athleteId) >= 0) return;
      (p.weeks || []).forEach(function (w, wi) {
        (w.days || []).forEach(function (d) {
          var main = (d.exercises || [])[0];
          if (!main || !isMain(main.lift) || (d.exercises || []).length > 1) return;
          var top = Number(((main.sets || [])[0] || {}).weight) || 0;
          if (!(top > 0)) return;
          var max = top / 0.86, add = [];
          if (main.lift === 'squat') add = [mk('squat', 'Paused', '', 3, 4, { pct: 70 + 2.5 * wi, kg: r25(max * (0.70 + 0.025 * wi)), rpe: 7, pause: 2 }), mk('legs', '', 'Leg Press', 3, 10, { kg: r25(top * 1.4), rpe: 8 }), mk('legs', '', 'Hanging Leg Raise', 3, 12, {})];
          else if (main.lift === 'bench') add = [mk('bench', 'Close Grip', '', 3, 6, { kg: r25(top * 0.78) + 2.5 * wi, rpe: 8 }), mk('pull', '', 'Dumbbell Row', 3, 10, { kg: r25(top * 0.3), rpe: 8 }), mk('push', '', 'Tricep Pushdown', 3, 12, { kg: r25(top * 0.25) })];
          else add = [mk('deadlift', 'RDL', '', 3, 8, { kg: r25(top * 0.6) + 2.5 * wi, rpe: 7, tempo: '3-1-0' }), mk('pull', '', 'Lat Pulldown', 3, 10, { kg: r25(top * 0.3), rpe: 8 }), mk('legs', '', 'Back Extension', 3, 12, {})];
          // Logged when the main lift was: the same day, felt not asked.
          var done = (main.sets || []).filter(function (s) { return s.completed; });
          if (done.length === (main.sets || []).length && done.length) {
            var at = done[done.length - 1].completedAt;
            add.forEach(function (ex) { ex.sets.forEach(function (s) { s.completed = true; s.completedAt = at; s.actualRpe = null; }); });
          }
          d.exercises = d.exercises.concat(add);
        });
      });
    });
    return store;
  }

  /* ====================================================================================================
     DOM: the editor (desk only; every global it reaches for is desk.js's or coach.html's, used inside functions)
     ==================================================================================================== */
  var S = { aid: null, prog: null, wi: 0, adopted: null, root: null, head: null, busy: false, sug: null, sugOff: {}, sugSkip: {}, teamUndo: [], team: null, teamWi: 0,
    view: 'sessions', pv: false, pvDay: null, drag: null, pub: null, pop: null, actions: null };
  function svg(d, w, fill) { return '<svg viewBox="0 0 24 24" fill="' + (fill ? 'currentColor' : 'none') + '"' + (fill ? '' : ' stroke="currentColor" stroke-width="' + (w || 1.9) + '" stroke-linecap="round" stroke-linejoin="round"') + ' aria-hidden="true">' + d + '</svg>'; }
  var IC = {
    copy: svg('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>'),
    up: svg('<path d="m4 16 5-5 4 3 7-7"/><path d="M15 7h5v5"/>'),
    layers: svg('<path d="M12 4 3.5 8.5 12 13l8.5-4.5z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/><path d="m3.5 16.5 8.5 4.5 8.5-4.5"/>'),
    undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
    check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 2.4),
    flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>', 2.1),
    prev: svg('<path d="M15 6l-6 6 6 6"/>', 2.2),
    next: svg('<path d="M9 6l6 6-6 6"/>', 2.2),
    chev: svg('<path d="M6 9l6 6 6-6"/>', 2.2),
    chevU: svg('<path d="M6 15l6-6 6 6"/>', 2.2),
    more: svg('<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>', 0, true),
    grip: svg('<circle cx="9" cy="6.5" r="1.6"/><circle cx="15" cy="6.5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="17.5" r="1.6"/><circle cx="15" cy="17.5" r="1.6"/>', 0, true),
    eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
    clear: svg('<path d="M20 20H9.5l-5-5a2 2 0 0 1 0-2.8l8.7-8.7a2 2 0 0 1 2.8 0l4.3 4.3a2 2 0 0 1 0 2.8L13.5 20"/><path d="m8 11.5 5.5 5.5"/>'),
    print: svg('<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/>'),
    x: svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.1),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    spark: svg('<path d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7z"/>'),
    push: svg('<path d="M12 20V9"/><path d="m7 13 5-5 5 5"/><path d="M5 4h14"/>', 2.2),
    pull: svg('<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>', 2.2),
    legs: svg('<path d="M8 3v7.5l6 3.5-1.5 6.5"/><path d="M12.5 20.5H17"/>', 2.2),
    other: svg('<circle cx="12" cy="12" r="4"/>', 2)
  };
  var LIFT_GLYPH = { squat: 'S', bench: 'B', deadlift: 'D' };
  function E() { return window.el.apply(window, arguments); }
  function mac() { return typeof _dkMac === 'function' ? _dkMac() : /Mac/.test(navigator.platform || ''); }
  function undoKey() { return mac() ? '⌘Z' : 'Ctrl Z'; }
  function reduced() { return typeof _dkReduced === 'function' && _dkReduced(); }
  function first(n) { return typeof _dkFirst === 'function' ? _dkFirst(n) : String(n || '').split(' ')[0]; }
  function tip(node, text, kbd) { if (typeof dkTip === 'function') dkTip(node, text, kbd); else if (text) node.title = text; return node; }
  function say(t, ms) { if (typeof toast === 'function') toast(t, ms); }
  function progOf(aid) { return (Store.get().programs || []).find(function (p) { return p.athleteId === aid; }) || (isTpl(aid) && onTpl() ? openTemplateProgram(tplIdOf(aid)) : null); }
  // A template open here (desk.js dkPaintTemplate, openTemplateProgram): 'tpl:<id>' stands where a lifter's id does.
  function isTpl(aid) { return typeof isTplAid === 'function' && isTplAid(aid); }
  function onTpl() { return typeof _dk !== 'undefined' && _dk.pbMode === 'templates' && _dk.screen === 'programs'; }
  // WIDE-C05: an invited lifter (aid 'invite:CODE', app.js pendingLifterOf) reads as a lifter here too.
  function athleteOf(aid) { return (Store.get().athletes || []).find(function (a) { return a.id === aid; }) || (isTpl(aid) ? { id: aid, name: ((Store.get().programTemplates || []).find(function (t) { return t.id === tplIdOf(aid); }) || {}).name || 'Template', isTpl: true } : null) || (typeof pendingLifterOf === 'function' ? pendingLifterOf(aid) : null); }
  function invited(aid) { return typeof isInviteAid === 'function' && isInviteAid(aid); }
  function wn(prog, wi) { var w = prog && prog.weeks[wi]; return w ? Number(w.number) || wi + 1 : wi + 1; }
  function unitTag() { return typeof getUnit === 'function' && getUnit() === 'lbs' ? 'lbs' : 'kg'; }   // D29: the word on screen is "lbs"
  function showKg(kg) { return n2(typeof kgToDisplay === 'function' ? kgToDisplay(kg) : kg); }
  function today() { return typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10); }
  function fmtDay(iso) { return iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : ''; }
  function fmtWd(iso) { return iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }) : ''; }
  function fmtMd(iso) { return iso ? (typeof fmtDateShort === 'function' ? fmtDateShort(iso) : iso) : ''; }
  function fmtRange(a, b) {
    if (!a || !b) return fmtMd(a);
    var x = new Date(a + 'T12:00:00'), y = new Date(b + 'T12:00:00');
    return x.getMonth() === y.getMonth() ? fmtMd(a) + '–' + y.getDate() : fmtMd(a) + ' – ' + fmtMd(b);
  }
  function daysTo(iso) { return Math.round((Date.parse(d10(iso) + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 864e5); }
  function envFor(prog, aid) {
    var starts = typeof dkPbStarts === 'function' ? dkPbStarts(prog) : [];
    var now = typeof dkPbNow === 'function' ? dkPbNow(prog, starts) : { now: -1 };
    return { unit: unitTag(), show: showKg, toKg: function (v) { return typeof displayToKg === 'function' ? displayToKg(v) : v; },
      maxKg: function (lift) { return isMain(lift) && typeof programMaxKg === 'function' ? programMaxKg(prog, aid, lift) : 0; },
      estKg: function (ex, g) { return typeof _dkBxEstKg === 'function' ? _dkBxEstKg(prog, aid, ex, g) : 0; },
      nowIdx: now.now, starts: starts, today: today(), live: function (s) { return typeof _dkLiveSet === 'function' && _dkLiveSet(s); },
      cols: typeof programSetFields === 'function' ? programSetFields(prog).cols : [] };
  }
  // The week on show: the desk's (_dk.pbWk), adopting activeWeekIdx when something else moved it since the last paint.
  function curWeek(prog) {
    var wi = typeof dkPbWeekIdx === 'function' ? dkPbWeekIdx(prog) : 0;
    try {
      if (S.adopted && S.adopted.prog === prog.id && typeof activeWeekIdx === 'number' && activeWeekIdx !== S.adopted.awi && activeWeekIdx >= 0 && activeWeekIdx < prog.weeks.length) {
        wi = activeWeekIdx; _dk.pbWk = { prog: prog.id, wi: wi };
      }
    } catch (e) {}
    return wi;
  }
  function setWeek(prog, wi) {
    wi = Math.max(0, Math.min(prog.weeks.length - 1, wi));
    _dk.pbWk = { prog: prog.id, wi: wi };
    try { activeWeekIdx = wi; } catch (e) {}
    S.adopted = { prog: prog.id, awi: wi };
    return wi;
  }
  // The lifter's own session length (their intake), in minutes, or 0.
  function intakeMinutes(aid) {
    var ik = (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; });
    var m = ik && Number(ik.answers.sessionMinutes);
    return m > 0 ? m : 0;
  }

  /* ---------- the crimson: one per screen, the next job ---------- */
  // Next week's suggestions still to take: the week about to be trained (deskWeekReview's nextIdx), less the ones put off
  // with Not now. → { wi, rows, last } | null
  function pendingSuggestions(prog) {
    if (typeof deskWeekReview !== 'function' || isTpl(prog.athleteId)) return null;
    var rev = deskWeekReview(prog);
    if (rev.nextIdx < 0) return null;
    var skip = (S.sugSkip || {})[prog.id + ':' + rev.nextIdx] || {};
    var rows = rev.rows.filter(function (x) { return (typeof deskSuggestActionable === 'function' ? deskSuggestActionable(x) : !!(x.suggest && x.suggest.delta)) && !skip[x.key]; });
    return rows.length ? { wi: rev.nextIdx, rows: rows, last: rev.lastIdx } : null;
  }
  // The weeks between the block's last week and the meet (0 when there's no meet ahead, or none between).
  function meetGap(prog, aid) {
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null;
    var starts = typeof dkPbStarts === 'function' ? dkPbStarts(prog) : [];
    var ls = starts[starts.length - 1];
    if (!meet || !ls) return 0;
    var g = Math.round((Date.parse(monISO(meet.date)) - Date.parse(ls)) / 6048e5) - 1;
    return g >= 1 && g <= 12 ? g : 0;
  }
  // 1 Take N suggestions (the week about to be trained: what's lifted next comes first, and a draft takes them before it
  // goes out) · 2 Publish week N (a draft, drafts on) · 3 Send the changes to Arjun · 4 Write week N (an unwritten week in
  // the block, or the next one up to the meet) · 5 Start the next block (a finished block, as the phone) · else no crimson:
  // a quiet "Next: <name> ›" (a block written ahead isn't nagged).
  function crimson(prog, aid, wi, o) {
    o = o || {};
    var weeks = prog.weeks || [], a = athleteOf(aid) || { name: '' };
    var W = weeks[wi];
    var sug = invited(aid) ? null : o.sug !== undefined ? o.sug : pendingSuggestions(prog);   // an invited lifter has logged nothing
    if (sug && !(S.sugOff && S.sugOff[prog.id + ':' + sug.wi])) return { k: 'take', wi: sug.wi, rows: sug.rows, label: sug.rows.length === 1 ? 'Take 1 suggestion' : 'Take ' + sug.rows.length + ' suggestions' };
    var drafts = weeks.map(function (w, i) { return isDraft(w) && weekSets(w).length ? i : -1; }).filter(function (i) { return i >= 0; });
    if (drafts.length) { var pi = isDraft(W) && weekSets(W).length ? wi : drafts[0]; return { k: 'publish', wi: pi, label: 'Publish week ' + wn(prog, pi) }; }
    var ch = !invited(aid) && typeof dkPbChanges === 'function' ? dkPbChanges(prog).length : 0;   // nobody to send to yet
    // 16 Dec: a block the lifter has never had says what will happen, "Send to Hannah", and waits (off, with why) until
    // week 1 has a whole day written; an empty block never offers "Write week 1" (there's nothing to write it from)
    var never = !invited(aid) && neverSent(prog);
    var anySets = weeks.some(function (w) { return weekSets(w).length; });
    // WALK3-X1: a block the server refused (or holds only on this device) can't be announced: the button stays where
    // it is (the primary action never moves) but is off, and a press says why. Every Send wording reads it, the first
    // send ("Send to Hannah") as much as "Send the changes".
    var ss = typeof programSaveState === 'function' ? programSaveState(prog.id) : null;
    var unsaved = ss && (ss.state === 'refused' || ss.state === 'failed') && typeof programUnsavedWhy === 'function' ? programUnsavedWhy(ss, false, first(a.name)) : '';
    if (never && (ch || !anySets)) {
      var d1 = ((weeks[0] && weeks[0].days) || []).some(function (D) { var xs = D.exercises || []; return xs.length && xs.every(function (e) { return (e.sets || []).filter(function (x) { return !x.extra && Number(x.reps) > 0; }).length; }); });
      return { k: 'send', first: true, label: 'Send to ' + first(a.name), n: ch, off: unsaved || (d1 ? '' : (anySets ? 'Finish one day of week ' + wn(prog, 0) + ' first (every exercise with its sets and reps): then ' + first(a.name) + ' gets the block' : 'Nothing written yet: start the block below, then send it to ' + first(a.name))) };
    }
    if (ch) return { k: 'send', label: 'Send the changes to ' + first(a.name), n: ch, off: unsaved };
    var wlab = function (i) { var src = writeSource(weeks, i); return src >= 0 ? 'Write week ' + wn(prog, i) + ' from week ' + wn(prog, src) : 'Write week ' + wn(prog, i); };
    if (W && !weekSets(W).length && writeSource(weeks, wi) >= 0) return { k: 'write', wi: wi, label: wlab(wi) };
    var empty = weeks.findIndex(function (w, i) { return !weekSets(w).length && writeSource(weeks, i) >= 0; });
    if (empty >= 0) return { k: 'write', wi: empty, label: wlab(empty) };
    var gap = o.gap !== undefined ? o.gap : meetGap(prog, aid);
    if (gap >= 1 && weeks.length) return { k: 'next', wi: weeks.length, label: 'Add week ' + (wn(prog, weeks.length - 1) + 1) + ' from week ' + wn(prog, weeks.length - 1) };
    if (weeks.length && weeks.every(function (w) { var st = weekSets(w).filter(function (x) { return !x.extra; }); return st.length && st.every(isLogged); })) return { k: 'block', label: 'Start the next block' };
    return { k: 'none', label: '' };
  }
  // The lifter has never been sent this block: what they were last told about has nothing written in it.
  function neverSent(prog) {
    if (typeof dkPbSnap !== 'function') return false;
    var sn = dkPbSnap(prog) || {};
    return !Object.keys(sn).some(function (k) { return !/\|$/.test(String(sn[k])); });
  }
  function runCrimson(c) {
    var aid = S.aid;
    if (!commitOpen()) return;
    closePop();
    if (c.k === 'publish') publishWeek(aid, c.wi);
    else if (c.k === 'take') { if (S.wi !== c.wi) pickWeek(c.wi, false); takeSuggestions(aid, c.wi, c.rows); }
    else if (c.k === 'send') { if (typeof dkPublish === 'function') dkPublish(aid); repaintHead(); }
    else if (c.k === 'write') doWriteWeek(aid, c.wi);
    else if (c.k === 'next') addWeek(aid, true);
    else if (c.k === 'block' && typeof openNextBlockSheet === 'function') openNextBlockSheet(S.prog, aid);
  }

  /* ---------- the head: who, the block, the week they're in, the meet; Preview, the crimson, ⋯; the maxes, the save
     state, Week | Block. It stays on screen while the week scrolls under it. ---------- */
  function head(prog, aid, actions, view) {
    // a lifter just opened (from the list, ‹ ›, J K, or Programs itself): their week to write, else the week they're in
    if (typeof _dk !== 'undefined' && (!_dk.pbWk || _dk.pbWk.prog !== prog.id)) {
      var ww = writeWi(prog);
      if (ww >= 0) { _dk.pbWk = { prog: prog.id, wi: ww }; try { activeWeekIdx = ww; } catch (e) {} S.adopted = { prog: prog.id, awi: ww }; }
    }
    S.aid = aid; S.prog = prog.id; S.actions = actions; S.view = view === 'progress' ? 'progress' : 'sessions';
    S.over = false;
    pushHash();   // any way in (the list's action, a lifter's page, the finder, an invite): the address says who
    var h = E('div', { class: 'dp-head ds-thead dp-phead' });
    S.head = h;
    paintHeadInto(h, prog, aid);
    return h;
  }
  // A quiet tool: an icon and its words (short words on a narrower centre, the icon alone below that; the name stays in
  // its tooltip and for assistive tech). o: { label, short, icon, tip, kbd, cls, menu }. A disabled one says why on click.
  function toolBtn(o, run) {
    var b = E('button', { type: 'button', class: 'dp-tool' + (o.cls ? ' ' + o.cls : ''), 'aria-label': o.label });
    if (o.icon) b.insertAdjacentHTML('beforeend', o.icon);
    if (!o.iconOnly) {
      b.appendChild(E('span', { class: 'dp-tool-l' }, o.label));
      b.appendChild(E('span', { class: 'dp-tool-s', 'aria-hidden': 'true' }, o.short || o.label));
    }
    if (o.menu) { b.setAttribute('aria-haspopup', o.menu === 'dialog' ? 'dialog' : 'menu'); b.setAttribute('aria-expanded', 'false'); if (o.menu !== 'dialog') b.insertAdjacentHTML('beforeend', '<span class="dp-tool-caret" aria-hidden="true">' + IC.chev + '</span>'); }
    tip(b, o.tip || o.label, o.kbd);
    hold(b);
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (b.getAttribute('aria-disabled') === 'true') { say(b._why || ''); return; }
      if (!commitOpen()) return;
      // The commit may have drawn the row again: a menu anchors to the button that's on screen now.
      var live = b, lab = b.getAttribute('aria-label');
      if (!b.isConnected) live = (S.root && S.root.querySelector('.dp-tool[aria-label="' + lab + '"]')) || (S.head && S.head.querySelector('.dp-tool[aria-label="' + lab + '"]')) || b;
      run(live);
    });
    return b;
  }
  function offTool(b, why) { b.setAttribute('aria-disabled', 'true'); b.classList.add('is-off'); b._why = why; tip(b, why); return b; }
  // The head as every desk page draws a page beside its list (9 Dec, the spec: coach-preview/desk/programs.html, and
  // Lifters' page): a toolbar on the page title's line (‹ n of N ›, Block | Week; Preview, ⋯ and the one crimson at the
  // top right) that stays while the page scrolls, the lifter's name in it once their own has gone; under it who they are
  // (the face, the name in the 32 px cut, one line of facts) with the maxes the loads come from at the right.
  // 15 Dec (the owner: "why Teams has a really good program builder, but the programs page doesn't"): the lifter's head is
  // the Teams head (desk-season.js dsTeamHead), one builder for one lifter or a team: the name and one line of facts at the
  // left, the quiet tools and the one crimson at the top right; then the weeks as one strip that stays (each week's state
  // in a word, the block's shape under it, + a week, the weeks still to write up to the meet, the meet), Block | Week at
  // its right. No face, no boxed maxes: the maxes are words on the facts line, a click opens them.
  // 16 Dec (the owner: the sheet "only takes up like a fourth of the screen, even tho its the main thing"): the head is
  // ONE compact row (the name, the block, the maxes, the meet, the save state; the tools and the crimson at its right),
  // then ONE row for the weeks, Block | Week and the sheet's own tools. How the block is going rides on the weeks' strip
  // (its tooltip) and the Lifted head. Full screen (F) hides the rail and the name row: the sheet gets the window.
  function paintHeadInto(h, prog, aid) {
    var a = athleteOf(aid) || { name: '' };
    var wi = curWeek(prog), env = envFor(prog, aid);
    h.innerHTML = '';
    fsApply();
    var ha = E('div', { class: 'dp-head-a' });
    var who = E('div', { class: 'dp-who' });
    var tplOn = isTpl(aid);
    h.classList.toggle('is-tpl', tplOn);
    // a template's name is its title, typed in place; a lifter's title is them, and the block's name leads the facts
    who.appendChild(E('h1', { class: 'dp-name' }, tplOn ? blockChip(prog) : a.name || 'Lifter'));
    var facts = E('div', { class: 'dp-sub dp-facts is-one' });
    if (tplOn) facts.appendChild(stateEl(prog, wi, a));   // did it save leads the line; then the maxes, then its size
    else facts.appendChild(blockChip(prog));
    facts.appendChild(maxesEl(prog, aid));
    if (tplOn) facts.appendChild(E('span', { class: 'dp-fact' }, plural(prog.weeks.length, 'week') + ' · ' + plural(prog.weeks.reduce(function (n, W) { return n + weekSets(W).length; }, 0), 'set')));
    var mt = meetFact(prog, aid);
    if (mt) facts.appendChild(mt);
    if (!tplOn) facts.appendChild(stateEl(prog, wi, a));
    var ik0 = (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; });
    if (ik0) {
      var ikb = E('button', { type: 'button', class: 'dp-fact dp-intake', 'aria-haspopup': 'dialog' }, 'Intake');
      var ikw = intakeWords(ik0.answers);
      tip(ikb, 'Their intake: ' + ikw.join(' · '));
      ikb.addEventListener('click', function () { dkPopMenu(ikb, [{ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, first(a.name) + '’s intake') }].concat(ikw.map(function (w) { return { node: E('div', { class: 'dp-ik-line' }, w) }; }))); });
      facts.appendChild(ikb);
    }
    who.appendChild(facts);
    ha.appendChild(who);
    var tools = headTools(prog, aid, wi, a);
    ha.appendChild(tools);
    h.appendChild(ha);
    var going = goingLine(prog, aid, env);
    S.going = going;
    h.appendChild(stripEl(prog, aid, wi, env, a, going));
    var row = typeof dkRow === 'function' ? dkRow(aid) : null;
    if (row && row.live) ha.classList.add('is-live');
    mountBar();
    watchHead(h);
  }
  // The head's right end: ‹ back and the lifters up and down, the actions, Full screen before the menu. One place, so the
  // redraw after a save (powa:program-save) keeps them all (22 Dec: it dropped ‹ Programs and Full screen).
  function headTools(prog, aid, wi, a) {
    var tools = actionsEl(prog, aid, wi, a);
    tools.insertBefore(navEl(aid), tools.firstChild);   // ‹ Programs, the lifters up and down (J K): the press keeps the focus
    var fs = toolBtn({ label: 'Full screen', icon: IC.full || svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), iconOnly: true, cls: 'dp-fsbtn', kbd: 'F', tip: 'The sheet on the whole window' }, function () { fsToggle(true); });
    var more = tools.querySelector('.dp-more');
    tools.insertBefore(fs, more || null);
    return tools;
  }
  // The sheet's own tools (the Block's Fill right… or the Week's Copy…), drawn with the sheet, sit in the weeks' row.
  function mountBar() {
    var slot = S.head && S.head.querySelector('.dp-vtools');
    if (!slot) return;
    slot.innerHTML = '';
    if (S.vbar && S.vbarFor === S.view) slot.appendChild(S.vbar);
    setTimeout(function () { bsPickState(); stripOver(); }, 0);
    // the strip's room changes with full screen, the side list, the window: checked again whenever it does
    var hb = S.head && S.head.querySelector('.dp-head-b');
    if (hb && window.ResizeObserver && !hb._soRO) { hb._soRO = new ResizeObserver(function () { stripOver(); }); hb._soRO.observe(hb); }
  }
  // Full screen: no rail, no name row; one thin bar (the lifter, the weeks, Exit). Kept per coach.
  function fsKey() { var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : ''; return 'powa-pb-full:' + (me || 'me'); }
  function fsOn() { try { return localStorage.getItem(fsKey()) === '1'; } catch (e) { return false; } }
  function fsApply() { var on = fsOn() && typeof _dk !== 'undefined' && _dk.screen === 'programs' && !S.over; document.documentElement.classList.toggle('pb-full', !!on); return on; }
  function fsToggle(on) {
    if (on == null) on = !fsOn();
    try { if (on) localStorage.setItem(fsKey(), '1'); else localStorage.removeItem(fsKey()); } catch (e) {}
    fsApply();
    if (S.view === 'progress') setTimeout(bsFit, 0);
    say(on ? 'Full screen: F or Exit to come back' : 'Full screen off');
  }
  // The weeks, as Teams draws them: a tab a week (Week 2 · Now, Draft, To write; the block's shape as a line under it), then
  // + a week, the weeks still to write up to the meet, the meet's date; Block | Week at the right. In the Week view a tab
  // opens that week; in the Block view it picks that week's column in the sheet.
  function stripEl(prog, aid, wi, env, a, going) {
    var row = E('div', { class: 'dp-head-b' });
    // full screen only: who, at the row's start
    row.appendChild(E('span', { class: 'dp-fsname' }, (a && a.name) || ''));
    var weeks = prog.weeks || [], block = S.view === 'progress';
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null;
    var sm = stripModel(weeks, { today: env.today, starts: env.starts, nowIdx: env.nowIdx, meet: meet, gap: meetGap(prog, aid) });
    var phases = typeof teamWeekPhases === 'function' ? teamWeekPhases(weeks) : [];
    var PH = { build: 'build', heavy: 'heavy', peak: 'peak (the heaviest)', deload: 'deload' };
    var bar = E('div', { class: 'dp-weeks' + (weeks.length > 3 ? ' is-long' : '') });
    bar.addEventListener('scroll', function () { stripOver(); }, { passive: true, capture: true });
    var strip = E('div', { class: 'dp-wks', role: 'tablist', 'aria-label': 'Weeks of ' + (prog.name || 'the block') });
    var short = weeks.length > 6;
    var selC = block ? -1 : wi;
    sm.tiles.forEach(function (tl) {
      var on = tl.idx === selC;
      var pub = S.pub && S.pub.prog === prog.id && S.pub.wi === tl.idx && Date.now() - S.pub.at < 4000;
      var st = pub ? ['live', 'Live'] : tl.draft ? ['draft', 'Draft'] : tl.now ? ['now', 'Now'] : !tl.written ? ['write', 'To write'] : null;
      var ph = phases[tl.idx];
      var b = E('button', { type: 'button', class: 'dp-wk' + (on ? ' is-sel' : '') + (tl.now ? ' is-now' : '') + (ph ? ' ph-' + ph : '') + (st ? ' st-' + st[0] : ''), role: 'tab', 'aria-selected': String(on), tabindex: on || (selC < 0 && tl.idx === 0) ? '0' : '-1', 'data-wi': String(tl.idx) });
      b.appendChild(E('span', { class: 'dp-wk-n' }, 'W', short ? null : E('span', { class: 'dp-wk-w' }, 'eek '), String(tl.n)));
      if (st) b.appendChild(E('span', { class: 'dp-wk-m' }, st[1]));
      var missed = tl.sessions.filter(function (s) { return s.state === 'missed'; }).length;
      var said = 'Week ' + tl.n + (ph ? ', ' + PH[ph] : '') + (tl.start ? ', ' + fmtRange(tl.start, tl.end) : '') + (tl.now ? ', this week' : '') + (tl.draft ? ', a draft' : '') +
        (!tl.written ? ', nothing written' : tl.planned ? ', ' + tl.done + ' of ' + plural(tl.planned, 'session') + ' done' + (missed ? ', ' + missed + ' missed' : '') : '') +
        (tl.wOut != null ? (tl.wOut === 0 ? ', meet week' : ', ' + plural(tl.wOut, 'week') + ' to the meet') : '');
      b.setAttribute('aria-label', said);
      tip(b, said.replace(/^Week \d+, /, '').replace(/^./, function (c) { return c.toUpperCase(); }) + (block ? '. Picks its column' : ''));
      hold(b, true);
      // the tab picked keeps the focus (the strip is drawn again): ← → go on from it, as on Teams
      b.addEventListener('click', function (e) { if (on && !block) return; S.keyPick = e.detail === 0; sumPick(prog, tl.idx, block, true); });
      strip.appendChild(b);
    });
    strip.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      var n = weeks.length, cur = selC < 0 ? 0 : selC;
      var to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
      S.keyPick = true;
      sumPick(prog, to, block, true);
    });
    bar.appendChild(strip);
    var nx = (weeks.length ? wn(prog, weeks.length - 1) : 0) + 1;
    var add = E('button', { type: 'button', class: 'dp-wk dp-wk-add', 'aria-label': 'Add week ' + nx, html: IC.plus });
    tip(add, 'Add week ' + nx + (draftsOn() ? ' as a draft' : '') + ': its days, nothing written yet');
    hold(add);
    add.addEventListener('click', function () { if (commitOpen()) addWeek(aid, false); });
    bar.appendChild(add);
    if (sm.gap) {
      var g = sm.gap, gb = E('button', { type: 'button', class: 'dp-wk dp-wk-gap' });
      gb.appendChild(E('span', { class: 'dp-wk-n' }, 'W', E('span', { class: 'dp-wk-w' }, g.n === 1 ? 'eek ' : 'eeks '), g.n === 1 ? String(g.from) : g.from + '–' + g.to));
      gb.appendChild(E('span', { class: 'dp-wk-m' }, 'Write'));
      gb.setAttribute('aria-label', (g.n === 1 ? 'Week ' + g.from : 'Weeks ' + g.from + ' to ' + g.to) + ', not written. Write ' + (g.n === 1 ? 'it' : 'them'));
      tip(gb, 'The weeks between the block’s end and ' + (meet ? meet.name : 'the meet') + '. Adds them to this block' + (draftsOn() ? ' as drafts' : '') + ' and writes the first from the week before');
      hold(gb);
      gb.addEventListener('click', function () { if (commitOpen()) writeThem(aid, g.n); });
      bar.appendChild(gb);
    }
    if (sm.meet) {
      var mt = E('span', { class: 'dp-meet', tabindex: '0', role: 'note', html: IC.flag });
      mt.appendChild(E('span', { class: 'dp-meet-n' }, fmtMd(sm.meet.date)));
      mt.setAttribute('aria-label', sm.meet.name + ', ' + fmtDay(sm.meet.date));
      tip(mt, sm.meet.name + ' · ' + fmtDay(sm.meet.date) + (daysTo(sm.meet.date) > 0 ? ' · in ' + daysTo(sm.meet.date) + ' days' : ''));
      bar.appendChild(mt);
    }
    if (going) { bar.title = going; bar.setAttribute('aria-description', going); }
    row.appendChild(bar);
    row.appendChild(viewSeg());
    row.appendChild(E('div', { class: 'dp-vtools' }));
    var ex = E('button', { type: 'button', class: 'dk-btn is-quiet dp-fsexit', 'aria-label': 'Exit full screen' }, 'Exit');
    tip(ex, 'The rail and the name row back', 'F');
    ex.addEventListener('click', function () { fsToggle(false); });
    row.appendChild(ex);
    // the week on show stays in view in a long block
    requestAnimationFrame(function () {
      var sel = strip.querySelector('.dp-wk.is-sel');
      if (sel && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = Math.max(0, sel.offsetLeft - strip.clientWidth / 2 + sel.offsetWidth / 2);
    });
    return row;
  }
  // The block's name as a chip, typed in place: Enter or leaving saves, Esc puts it back, ⌘Z undoes it.
  function blockChip(prog) {
    var tw = isTpl(prog.athleteId) ? 'template' : 'block';
    var bn = E('input', { type: 'text', class: 'dp-bname', 'aria-label': tw === 'block' ? 'Block name' : 'Template name', spellcheck: 'false', maxlength: '80', placeholder: 'Name the ' + tw, 'data-k': 'head:bname' });
    bn.value = prog.name || '';
    var save = function () {
      var cur = progOf(S.aid);
      if (!cur) return true;
      var v = bn.value.trim().slice(0, 80);
      if (!v) { bn.value = cur.name || ''; return true; }
      if (v === (cur.name || '')) return true;
      dkPbRemember(cur, 'Rename the ' + tw);
      Store.update(function (s) { var x = s.programs.find(function (y) { return y.id === cur.id; }); if (x) x.name = v; });
      persistProgram(cur.id);
      var l = document.getElementById('dkPbList'); if (l && typeof dkPaintPbRows === 'function') dkPaintPbRows(l);
      if (typeof dkPbPaintUndo === 'function') dkPbPaintUndo();
      return true;
    };
    bn._commit = save;
    bn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); bn.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); var cur = progOf(S.aid); bn.value = (cur && cur.name) || ''; bn.blur(); }
    });
    bn.addEventListener('blur', function () { if (bn.isConnected) save(); });
    tip(bn, (tw === 'template' && String(prog.name || '').length > 24 ? prog.name + '. ' : 'The ' + tw + '’s name. ') + 'Click to rename it');
    return bn;
  }
  // How the block is going, in one plain line (15 Dec, third pass: "W1 lifted, W2 lifted… is not helping me understand"):
  // "Week 1 lifted: 6 of 7 sets as written, 1 harder · Week 2 not started". Nothing lifted yet: weekFact's words.
  function goingLine(prog, aid, env) {
    if (isTpl(aid)) return '';
    var weeks = prog.weeks || [], lw = -1;
    weeks.forEach(function (W, i) { if (weekSets(W).some(isLogged)) lw = i; });
    if (lw < 0) return weekFact(prog, aid, env);
    var tot = 0, ok = 0, hard = 0, easy = 0, miss = 0, todo = 0;
    (weeks[lw].days || []).forEach(function (D) { (D.exercises || []).forEach(function (ex) {
      exLines(ex).lines.forEach(function (ln) { ln.real.forEach(function (st) {
        if (!st || st.extra) return;
        tot++;
        if (st.skipped || st.missed) { miss++; return; }
        if (!st.completed) { todo++; return; }
        var t = setTone(st, ln.g);
        if (t === 'over' || t === 'half') hard++; else if (t === 'under') easy++; else ok++;
      }); });
    }); });
    var past = env.nowIdx < 0 || lw < env.nowIdx;
    if (past) { miss += todo; todo = 0; }
    var parts = [];
    if (hard) parts.push(hard + ' harder'); if (easy) parts.push(easy + ' easier'); if (miss) parts.push(miss + ' missed');
    var line = 'Week ' + wn(prog, lw) + (todo ? ' so far: ' + (tot - todo) + ' of ' + plural(tot, 'set') + ' done, ' + ok + ' as written' : ' lifted: ' + ok + ' of ' + plural(tot, 'set') + ' as written') + (parts.length ? ', ' + parts.join(', ') : '');
    var nx = lw + 1;
    if (!todo && nx < weeks.length && !weekSets(weeks[nx]).some(isLogged)) line += ' · Week ' + wn(prog, nx) + (weekSets(weeks[nx]).length ? ' not started' : ' not written');
    else if (!todo && nx >= weeks.length) line += ' · the block is done';
    return line;
  }
  // "Week 2 of 3", "Starts Nov 9", "Block done", "3 weeks".
  function weekFact(prog, aid, env) {
    if (env.nowIdx >= 0) return 'Week ' + wn(prog, env.nowIdx) + ' of ' + prog.weeks.length;
    var st = env.starts[0];
    if (st && env.today < st) return 'Starts ' + fmtMd(st);
    var r = typeof dkRow === 'function' ? dkRow(aid) : null, wk = r && r.status && r.status.week;
    if (wk && wk.finished) return 'Block done';
    return plural(prog.weeks.length, 'week');
  }
  function meetFact(prog, aid) {
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null;
    if (!meet) return null;
    var d = daysTo(meet.date);
    var s = E('span', { class: 'dp-fact dp-meetf', tabindex: '0' });
    s.insertAdjacentHTML('beforeend', IC.flag);
    s.appendChild(E('span', { class: 'dp-meetf-n' }, meet.name));
    s.appendChild(E('span', { class: 'dp-meetf-d' }, ' · ' + (d <= 0 ? 'today' : d === 1 ? 'tomorrow' : d + ' days')));
    s.setAttribute('aria-label', meet.name + ', ' + fmtDay(meet.date) + ', ' + (d <= 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days'));
    tip(s, meet.name + ' · ' + fmtDay(meet.date));
    return s;
  }
  // Preview (as the lifter sees it), the one crimson (the next job, or a quiet "Next: Callum" when nothing's due), ⋯.
  function actionsEl(prog, aid, wi, a) {
    var act = E('div', { class: 'dp-tools dp-hact' });
    if (isTpl(aid)) {
      // a template: its one crimson hands it to a lifter (their loads shown first); everything else is in its menu
      var tplNow = function () { return (Store.get().programTemplates || []).find(function (t) { return t.id === tplIdOf(aid); }); };
      var use = dkBtn('Use for a lifter', { primary: true, cls: 'dp-cta', onClick: function () { if (commitOpen() && tplNow()) openApplyTemplate(tplNow()); } });
      hold(use);
      tip(use, 'Pick who gets it. You see their loads, on their own maxes, before anything is sent');
      act.appendChild(use);
      act.appendChild(moreBtn(aid, 'More for this template'));
      return act;
    }
    var pv = toolBtn({ label: 'Preview', icon: IC.eye, tip: 'Week ' + wn(prog, wi) + ' as ' + first(a.name) + ' sees it in the app', cls: 'dp-pvbtn', menu: 'dialog' }, function () { togglePreview(); });
    pv.setAttribute('aria-pressed', String(!!S.pv));
    pv.removeAttribute('aria-expanded');
    act.appendChild(pv);
    var c = crimson(prog, aid, wi);
    // Nothing left to do for this lifter (written, sent): the next lifter with a week to write is the crimson (the spec's
    // "Next: Priya", the owner's "Send sends it and opens the next lifter due"); with nobody due, a quiet Next.
    var due = c.k === 'none' ? nextDue(aid) : null;
    if (due) {
      var nb = (typeof dkBtn === 'function' ? dkBtn : function (l) { return E('button', { type: 'button' }, l); })('Next: ' + first(due.a.name), { primary: true, cls: 'dp-cta dp-next-due', onClick: function () { if (commitOpen()) openLifter(due.a.id); } });
      hold(nb);
      tip(nb, first(a.name) + '’s block is written and sent. ' + due.a.name + ' is next: ' + (due.s.text || due.s.line || 'a week to write'), 'J');
      act.appendChild(nb);
    } else if (c.k === 'none') {
      var ids = order(), at = ids.indexOf(aid), nx = ids.length > 1 ? athleteOf(ids[(at + 1 + ids.length) % ids.length]) : null;
      if (nx) {
        var q = E('button', { type: 'button', class: 'dp-tool dp-next' }, 'Next: ' + first(nx.name));
        q.insertAdjacentHTML('beforeend', IC.next);
        tip(q, first(a.name) + '’s block is written ahead. ' + nx.name + ' next', 'J');
        hold(q);
        q.addEventListener('click', function () { step(1); });
        act.appendChild(q);
      }
    } else {
      var b = (typeof dkBtn === 'function' ? dkBtn : function (l) { return E('button', { type: 'button' }, l); })(c.label, { primary: true, cls: 'dp-cta' + (c.off ? ' is-off' : ''), onClick: function () { if (c.off) { say(c.off); return; } runCrimson(c); } });
      if (c.off) b.setAttribute('aria-disabled', 'true');
      // 17 Dec: a narrow head shortens the crimson before the block's name gives way ("Write week 5"); the whole
      // sentence is its tooltip and its name for a screen reader
      var shortL = c.label.replace(/ from week \d+$/, '').replace(/^Send the changes to .*/, 'Send changes');
      if (shortL !== c.label) {
        var lab0 = [].slice.call(b.childNodes).filter(function (n) { return n.nodeType === 3 || (n.nodeType === 1 && !n.matches('svg')); });
        lab0.forEach(function (n) { n.remove(); });
        b.appendChild(E('span', { class: 'dp-cta-l' }, c.label));
        b.appendChild(E('span', { class: 'dp-cta-s', 'aria-hidden': 'true' }, shortL));
        b.setAttribute('aria-label', c.label);
      }
      hold(b);
      tip(b, c.k === 'publish' ? first(a.name) + ' sees week ' + wn(prog, c.wi) + ' once it’s published, with a heads-up. Until then it’s your draft'
        : c.k === 'take' ? 'Writes ' + (c.rows.length === 1 ? 'the suggestion' : 'the ' + c.rows.length + ' suggestions') + ' from how week ' + wn(prog, Math.max(0, c.wi - 1)) + ' was lifted into week ' + wn(prog, c.wi)
        : c.k === 'write' || c.k === 'next' ? c.label + ': ' + (c.k === 'next' ? 'a week added after week ' + wn(prog, c.wi - 1) + ', its lines copied in to change' : 'week ' + wn(prog, c.wi) + ' written from the week before it, to change')
        : c.k === 'send' && c.off ? c.off
        : c.k === 'send' && c.first ? first(a.name) + ' gets the block in the app, with a heads-up'
        : c.k === 'send' ? 'Your edits are live as you type. This sends ' + first(a.name) + ' a heads-up about the ' + plural(c.n, 'change')
        : c.k === 'write' ? 'Copies the week before it' + (draftsOn() ? ' as a draft: change it, then publish' : ': change what needs changing')
        : c.k === 'block' ? 'Every set of this block is lifted. The next block, from a template or this one moved on'
        : 'Adds week ' + c.label.replace(/\D+/g, '') + (draftsOn() ? ' as a draft' : '') + ', a copy of the last week');
      act.appendChild(b);
    }
    act.appendChild(moreBtn(aid, 'More for this block'));
    return act;
  }
  function moreBtn(aid, label) {
    var more = E('button', { type: 'button', class: 'dp-tool dp-more', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false', html: IC.more });
    tip(more, 'More');
    hold(more);
    more.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!commitOpen()) return;
      var live = more.isConnected ? more : (S.head && S.head.querySelector('.dp-hact .dp-more')) || more;
      dkPopMenu(live, isTpl(aid) ? tplMenu(aid, S.wi) : blockMenu(aid, S.wi), { alignRight: true });
    });
    return more;
  }
  // The menu of a template: the week on show, then the template itself.
  function tplMenu(aid, wi) {
    var prog = progOf(aid), n = wn(prog, wi), id = tplIdOf(aid), items = [];
    var title = function (t) { return { node: E('div', { class: 'dk-menu-title', role: 'presentation' }, t) }; };
    items.push(title('Week ' + n));
    items.push({ label: 'Add a training day', run: function () { dkPbRemember(progOf(aid), 'Add a day'); addDay(wi); } });
    items.push({ label: 'Add a rest day', run: function () { dkPbRemember(progOf(aid), 'Add a rest day'); addRestDay(wi); } });
    if (prog.weeks.length > 1) items.push({ label: 'Remove week ' + n, danger: true, run: function () { removeWeek(aid, wi); } });
    items.push('-', title('The template'));
    items.push({ label: 'Rename it', run: function () { var bn = S.head && S.head.querySelector('.dp-bname'); if (bn) { bn.focus(); bn.select(); } } });
    items.push({ label: 'Make a copy', run: function () { dkTplCopy(id); } });
    items.push({ label: 'Maxes it was written from…', run: function () { openMaxesSheet(prog.id, aid); } });
    items.push({ label: 'Set fields…', run: function () { openSetFieldsSheet(prog.id, function () { loadProgram(); }); } });
    if (!document.documentElement.classList.contains('native') && typeof openPublishModal === 'function') items.push({ label: 'Sell it…', run: function () { openPublishModal((Store.get().programTemplates || []).find(function (t) { return t.id === id; })); } });
    items.push('-', { label: 'Delete the template', danger: true, run: function () { dkTplDelete(id); } });
    return items;
  }
  // The next lifter with a week to write after this one, in the list's order. → { a, s } | null
  function nextDue(aid) {
    var R = listRows(), ids = order(), at = ids.indexOf(aid);
    var due = R.write.filter(function (x) { return x.a.id !== aid; });
    if (!due.length) return null;
    due.sort(function (x, y) { var i = (ids.indexOf(x.a.id) - at + ids.length) % ids.length, j = (ids.indexOf(y.a.id) - at + ids.length) % ids.length; return i - j; });
    return due[0];
  }
  // The maxes % loads and the estimates come from, a lift dot beside each; a click opens them.
  function maxesEl(prog, aid) {
    var b = E('button', { type: 'button', class: 'dp-maxes' });
    var said = [], srcs = [], cols = [];
    MAIN.forEach(function (L) {
      // The working max (app.js workingMax), the same number the lifter page and the meet planner show.
      var w = typeof workingMax === 'function' ? workingMax(aid, L, { prog: prog }) : { kg: programMaxKg(prog, aid, L), source: 'block', short: 'block max', label: 'from the block' };
      var v = w.kg;
      if (!(v > 0)) return;
      if (srcs.indexOf(w.short) < 0) srcs.push(w.short);
      var t = String(Math.round(typeof kgToDisplay === 'function' ? kgToDisplay(v) : v));
      var nm = (typeof LIFT_LABELS !== 'undefined' && LIFT_LABELS[L]) || L;
      said.push(nm + ' ' + t + ' (' + w.short + ')');
      // the spec's maxes: the lift's name in its colour over the number; where it comes from on hover
      cols.push(E('span', { class: 'dp-max lift-' + L, title: nm + ' ' + t + ' ' + unitTag() + ', ' + w.label }, E('span', { class: 'dp-max-l' }, E('span', { class: 'dp-max-full' }, nm), E('span', { class: 'dp-max-s', 'aria-hidden': 'true' }, nm.charAt(0))), E('b', { class: 'dp-max-v' }, t)));
    });
    if (said.length) { b.appendChild(E('span', { class: 'dp-max-u' }, 'Maxes, ' + unitTag(), E('span', { class: 'dp-max-est' }, srcs.join(' · ')))); cols.forEach(function (c) { b.appendChild(c); }); }
    else b.appendChild(E('span', { class: 'dp-max-none' }, isTpl(aid) ? 'Set its maxes' : 'Set maxes for % sets'));
    b.setAttribute('aria-label', said.length ? 'Maxes: ' + said.join(', ') + ' ' + unitTag() + '. Change them' : 'Set maxes for % sets');
    tip(b, isTpl(aid) ? 'The maxes this was written from' + (said.length ? ': ' + said.join(', ') : '') + '. Each lifter’s kilos are scaled from these to their own' : 'The maxes % loads and the estimates work from: ' + said.join(', ') + '. Click to change them');
    hold(b);
    b.addEventListener('click', function () { if (commitOpen() && typeof openMaxesSheet === 'function') openMaxesSheet(prog.id, aid); });
    return b;
  }
  // WALK2-F1: "Saved · Lou sees it" only once the server took the save (app.js programSaveState). A save on its way
  // says Saving; one queued offline says so; one the server refused says it wasn't saved, why, and Save again.
  // the state's words for a screen reader (and its tooltip), also when a narrow head shows "Saved" as its dot alone
  function stateWords(s) {
    var w = s.querySelector('span') ? s.querySelector('span').textContent.replace(/\s+/g, ' ').trim() : '';
    if (w) { s.setAttribute('aria-label', w); var t0 = s.dataset.tip || ''; if (t0.indexOf(w) !== 0) tip(s, w + (t0 ? '. ' + t0 : '')); }
    return s;
  }
  function stateEl(prog, wi, a) { return stateWords(stateEl0(prog, wi, a)); }
  function stateEl0(prog, wi, a) {
    var draft = isDraft(prog.weeks[wi]), tplOn = isTpl(prog.athleteId);
    var ss = typeof programSaveState === 'function' ? programSaveState(prog.id) : null;
    var st = ss ? ss.state : 'saved';
    var s;
    if (st === 'refused' || st === 'failed') {
      var refused = st === 'refused';
      s = E('span', { class: 'dp-state is-bad', role: 'status', 'data-prog': prog.id, 'data-wi': String(wi) }, E('i', { class: 'dp-sdot', 'aria-hidden': 'true' }),
        E('span', {}, 'Not saved', E('span', { class: 'dp-state-x' }, tplOn ? ' · on this screen only' : refused ? ' · ' + first(a.name) + ' doesn\'t see it' : ' · it goes up when you\'re back online')));
      tip(s, refused ? (ss.why || 'The server turned this save down') : 'No connection: kept on this computer and sent when it\'s back');
      if (refused) {
        var again = E('button', { type: 'button', class: 'dk-btn is-quiet dp-state-again' }, 'Save again');
        again.addEventListener('click', function () { if (typeof persistProgram === 'function') persistProgram(prog.id); });
        s.appendChild(again);
      }
      return s;
    }
    if (st === 'waiting' || st === 'saving') {
      s = E('span', { class: 'dp-state', role: 'status', 'data-prog': prog.id, 'data-wi': String(wi) }, E('i', { class: 'dp-sdot', 'aria-hidden': 'true' }), E('span', {}, 'Saving…'));
      return s;
    }
    if (tplOn) {
      s = E('span', { class: 'dp-state', role: 'status', 'data-prog': prog.id, 'data-wi': String(wi) }, E('i', { class: 'dp-sdot', 'aria-hidden': 'true' }), E('span', {}, 'Saved', E('span', { class: 'dp-state-x' }, ' · in your templates')));
      tip(s, 'Saved as you type. Lifters who already have it keep the version they got');
      return s;
    }
    // WIDE-C05: written for an invited lifter: nobody sees it yet, and the head says so (never "Saved · sees it").
    if (a && a.pending) {
      s = E('span', { class: 'dp-state is-invite', role: 'status', 'data-prog': prog.id, 'data-wi': String(wi) }, E('i', { class: 'dp-sdot', 'aria-hidden': 'true' }), E('span', {}, inviteWaitText(a.name)));
      tip(s, 'Saved with the invite. ' + inviteLoadsText(a.name));
      return s;
    }
    s = E('span', { class: 'dp-state' + (draft ? ' is-draft' : ''), role: 'status', 'data-prog': prog.id, 'data-wi': String(wi) }, E('i', { class: 'dp-sdot', 'aria-hidden': 'true' }), E('span', {}, draft ? 'Draft' : 'Saved', E('span', { class: 'dp-state-x' }, draft ? ' · only you see it' : ' · ' + first(a.name) + ' sees it')));
    tip(s, draft ? 'Week ' + wn(prog, wi) + ' is your draft: ' + first(a.name) + ' sees it once you publish it' : 'Saved as you type: ' + first(a.name) + ' sees every change in the app');
    return s;
  }
  // The state line follows each save as it lands (not only on the next paint).
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('powa:program-save', function (ev) {
    var id = ev && ev.detail && ev.detail.id;
    if (!id) return;
    document.querySelectorAll('.dp-state[data-prog]').forEach(function (n) {
      if (n.getAttribute('data-prog') !== String(id)) return;
      var prog = (Store.get().programs || []).find(function (p) { return p.id === id; });
      var a = prog && athleteOf(prog.athleteId);
      if (!prog || !a) return;
      var wi = Number(n.getAttribute('data-wi')) || 0;
      if (!prog.weeks[wi]) wi = 0;
      if (prog.weeks[wi]) n.replaceWith(stateEl(prog, wi, a));
    });
    // WALK3-X1: the crimson follows the save too (Send is off while the block isn't saved, back on once it is).
    if (S.head && S.head.isConnected && S.prog === id) {
      var hp = (Store.get().programs || []).find(function (p) { return p.id === id; });
      var ha = hp && athleteOf(hp.athleteId), old = S.head.querySelector('.dp-hact');
      if (hp && ha && old) { try { old.replaceWith(headTools(hp, S.aid, curWeek(hp), ha)); } catch (e) {} }
    }
  });
  // Week | Block: the week day by day, or each lift across the block (V).
  function viewSeg() {
    var seg = E('div', { class: 'dk-seg dp-vseg', role: 'radiogroup', 'aria-label': 'View' });
    [['progress', 'Block', 'The whole block: write it, change it across the weeks'], ['sessions', 'Week', 'One week, day by day']].forEach(function (x) {
      var on = S.view === x[0];
      var b = E('button', { type: 'button', class: 'dk-seg-btn' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on) }, x[1]);
      tip(b, x[2], 'V');
      hold(b);
      b.addEventListener('click', function () { if (on || !commitOpen()) return; closePop(); deskSetPbView(x[0]); loadProgram(); });
      seg.appendChild(b);
    });
    return seg;
  }
  // The head stays in view; the days' chips dock under it (--dp-hh), and the head takes a hairline once the week is under it.
  function watchHead(h) {
    var sc = document.getElementById('programArea');
    if (!sc) return;
    // the part that stays on screen: the toolbar (the head itself lays out as its parts, display: contents)
    var set = function () { if (h.isConnected) sc.style.setProperty('--dp-hh', stickyHead(sc) + 'px'); };
    set();
    requestAnimationFrame(set);
    if (window.ResizeObserver && !h._ro) { h._ro = new ResizeObserver(set); h._ro.observe(h.querySelector('.dp-head-b') || h); }
    if (!sc._dpScroll) {
      sc._dpScroll = true;
      sc.addEventListener('scroll', function () { stuck(sc); }, { passive: true });
    }
  }
  // The head and the days' chips take a solid ground (and one hairline) once the week scrolls under them.
  function stuck(sc) {
    var hb = sc.querySelector('.dp-phead > .dp-head-b');
    if (hb) hb.classList.toggle('is-stuck', hb.getBoundingClientRect().top - sc.getBoundingClientRect().top <= 1 && sc.scrollTop > 4);
    var cols = S.root && S.root.isConnected ? S.root.querySelector('.dp-cols') : null;
    if (cols) cols.classList.toggle('is-stuck', cols.getBoundingClientRect().top - sc.getBoundingClientRect().top <= stickyHead(sc) + 1 && sc.scrollTop > 4);
  }
  // the toolbar's height: what stays on screen over the page
  // (it sticks a little above its own top, its padding over the title's line scrolled away: top is negative)
  function stickyHead(sc) { var t = sc.querySelector('.dp-phead > .dp-head-b'); if (!t) return 0; return Math.max(0, Math.round(t.offsetHeight)); }
  // ⋯: the week (days, publish, print, remove), the block (maxes, set fields, rename, the team, import or photo, export,
  // the next block), Delete apart at the end.
  // 17 Dec: at most ten things in ⋯: the week, then the block's common things; the rest under "More for the block…"
  // (the lifters up and down are the J K arrows, the intake is in the lifter row, Block | Week is the switch)
  function blockMenu(aid, wi) {
    var prog = progOf(aid), W = prog.weeks[wi], n = wn(prog, wi), items = [], more = [];
    var title = function (t) { return { node: E('div', { class: 'dk-menu-title', role: 'presentation' }, t) }; };
    items.push(title('Week ' + n));
    items.push({ label: 'Add a training day', run: function () { dkPbRemember(progOf(aid), 'Add a day'); addDay(wi); } });
    // Critical fix #1: Add rest day stays (addRestDay names it "Rest", the isRestDay heuristic reads it).
    items.push({ label: 'Add a rest day', run: function () { dkPbRemember(progOf(aid), 'Add a rest day'); addRestDay(wi); } });
    if (isDraft(W) && weekSets(W).length) items.push({ label: 'Publish week ' + n, run: function () { publishWeek(aid, wi); } });
    items.push({ label: 'Print week ' + n, hint: mac() ? '⌘P' : 'Ctrl P', run: function () { printWeek(); } });
    if (prog.weeks.length > 1) items.push({ label: 'Remove week ' + n, danger: true, run: function () { removeWeek(aid, wi); } });
    items.push('-', title('The block'));
    items.push({ label: 'Rename the block', run: function () { var bn = S.head && S.head.querySelector('.dp-bname'); if (bn) { bn.focus(); bn.select(); } } });
    items.push({ label: 'Save as a template…', run: function () { openSaveTemplate(progOf(aid)); } });
    if (typeof window.deskBuilderTeam === 'function') {
      var onTeam = typeof dsTeamOf === 'function' && dsTeamOf(aid);
      items.push({ label: onTeam ? 'Open ' + (onTeam.name || 'the team') : 'Make it a team program…', run: function () { window.deskBuilderTeam(aid); } });
    }
    more.push(title('More for the block'));
    if (S.view === 'progress') more.push({ label: bsLiftedOn() ? 'Hide what was lifted' : 'Show what was lifted', run: function () { try { if (bsLiftedOn()) localStorage.setItem('powa-bs-lifted', 'off'); else localStorage.removeItem('powa-bs-lifted'); } catch (e) {} if (S.root) fill(S.root); } });
    more.push({ label: sumOff() ? 'Show the top sets, week by week' : 'Hide the top sets', run: function () { sumSet(sumOff()); if (S.root) fill(S.root); } });
    more.push({ label: 'Maxes for % sets…', run: function () { openMaxesSheet(prog.id, aid); } });
    more.push({ label: 'Set fields…', run: function () { openSetFieldsSheet(prog.id, function () { loadProgram(); }); } });
    var meT = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    if ((Store.get().programTemplates || []).some(function (t) { return t.coachId === meT; })) more.push({ label: 'Start from a template…', run: function () { dkAssignTemplate([aid], S.head && S.head.querySelector('.dp-hact .dp-more')); } });
    more.push({ label: 'Replace with an imported block…', run: function () { openSheetImport(aid); } });
    var acts = (S.actions || []).filter(Boolean).filter(function (x) { return !/^(Notify |Maxes for|Set fields|Add week|Save as template|Rename|Start the next block|Replace with an imported)/.test(x.label); });
    acts.forEach(function (x) { if (!x.danger) more.push({ label: typeof _dkPbActLabel === 'function' ? _dkPbActLabel(x.label) : x.label, run: x.onClick }); });
    if (prog.weeks.length && wi === prog.weeks.length - 1 && typeof openNextBlockSheet === 'function') more.push({ label: 'Start the next block…', run: function () { openNextBlockSheet(prog.id, aid); } });
    var del = acts.filter(function (x) { return x.danger; });
    if (del.length) { more.push('-'); del.forEach(function (x) { more.push({ label: x.label, danger: true, run: x.onClick }); }); }
    more.push('-', { label: 'How to write in the sheet', run: function () { say('One value a cell, as in a sheet: ↑ ↓ ← → move, type to write, Enter saves, Shift picks a range, ' + (mac() ? '⌘' : 'Ctrl ') + 'R fills right, ' + (mac() ? '⌘' : 'Ctrl ') + 'D fills down, Delete clears', 9000); } });
    items.push({ label: 'More for the block…', hint: '›', run: function () { var an = S.head && S.head.querySelector('.dp-hact .dp-more'); if (an) setTimeout(function () { dkPopMenu(an, more, { alignRight: true }); }, 0); } });
    return items;
  }
  function repaintHead() {
    var prog = progOf(S.aid);
    if (!prog || !S.head || !S.head.isConnected) return;
    var a = document.activeElement, k = a && S.head.contains(a) ? (a.getAttribute('data-k') || (a.classList.contains('dk-seg-btn') ? 'seg' : '')) : '';
    paintHeadInto(S.head, prog, S.aid);
    if (k && k !== 'head:bname') { var t = k === 'seg' ? S.head.querySelector('.dp-vseg .on') : S.head.querySelector('[data-k="' + cssEsc(k) + '"]'); if (t) t.focus({ preventScroll: true }); }
  }

  /* ---------- the body: the block strip, the rebuild tools, the days ---------- */
  function body(prog, aid, view) {
    S.aid = aid; S.prog = prog.id; S.view = view === 'progress' ? 'progress' : 'sessions';
    var root = E('div', { class: 'dp dk-bxv' + (S.view === 'progress' ? ' is-block' : '') });
    // The old editor's hooks still find it: ⌘Z, ← → 1–9 V, dkPbLive, dkPbAfterBulk, dkBxStep (desk.js dkBxFill, dkBxPick).
    root._o = { aid: aid, view: S.view, ro: false };
    root._fill = function () { fill(root); repaintHead(); };   // the desk's ← → 1–9 (dkBxPick) move the week: its tile too
    root._wp = { refresh: function () { fill(root); }, focusExercise: focusExercise };
    S.root = root;
    wkWireRoot(root);
    fill(root);
    return root;
  }
  function fill(root) {
    var prog = progOf(root._o.aid);
    var keep = focusKey();
    var sc = document.getElementById('programArea'), top = sc ? sc.scrollTop : 0;
    S.busy = true;
    try {
      root.innerHTML = '';
      if (!prog || !(prog.weeks || []).length) { root.appendChild(noWeeks(root._o.aid)); return; }
      // The week on show, and activeWeekIdx kept in step with it (anything that moves activeWeekIdx later is adopted).
      var wi = setWeek(prog, curWeek(prog));
      S.wi = wi;
      var env = envFor(prog, root._o.aid);
      // "The block" over both views (the spec's): each week's top set and hard sets per lift, a week a column to pick.
      // (15 Dec: on when the coach asks for it, ⋯ › Show the top sets; the weeks themselves are the head's strip, as Teams')
      if (!sumOff()) root.appendChild(blockSumEl(prog, root._o.aid, wi, env));
      // The Block view: the whole block as a sheet, each week a column (its head says what the strip's tile said).
      if (S.view === 'progress') { root.appendChild(bsSheet(prog, root._o.aid, env)); return; }
      var m = model(prog.weeks, wi, env);
      S.vbar = weekBarEl(prog, root._o.aid, wi, env); S.vbarFor = 'sessions';
      root.appendChild(weekEl(prog, root._o.aid, wi, m, env));
    } finally {
      mountBar();
      S.busy = false;
      remember(prog);
    }
    if (sc) sc.scrollTop = Math.min(top, sc.scrollHeight);
    if (keep) restoreFocus(keep);
    refocus();
    if (S.pv) paintPreview();
    if (sc) stuck(sc);
  }
  // D23: a repaint that came from elsewhere (a set the lifter logged, merged live) while the coach was in the Block
  // sheet gives the picked cell its focus back at once, not on the next tick: a key pressed in between went to the page
  // and was lost (an arrow, then the next line typed into the wrong row).
  function refocus() {
    if (S.view !== 'progress' || !S.bsFocused || !S.bsLast || !S.root || !S.root.isConnected) return;
    var a = document.activeElement;
    if (!a || a === document.body || !a.isConnected) restoreFocus(S.bsLast);
  }
  // The state at the last paint: a save outside the editor's own undo is recorded from here (desk.js deskOnPersist).
  function remember(prog) { if (prog && typeof dkPbSnapLast === 'function') dkPbSnapLast(prog); }
  function noWeeks(aid) {
    var box = E('div', { class: 'dp-empty' });
    box.appendChild(E('p', {}, 'This ' + (isTpl(aid) ? 'template' : 'block') + ' has no weeks yet.'));
    box.appendChild(dkBtn('Add the first week', { icon: IC.plus, cls: 'dp-tool', onClick: function () { addWeek(aid, false); } }));
    return box;
  }

  /* ---------- "The block" (9 Dec, the spec's programs.html): over both views, a column a week (pick one to write it)
     and a row a main lift: its top set as written (an RPE-only top set from the max, marked ~) with the step from the
     week before, and its hard sets (RPE 7 and up as written). Then + a week, the weeks still to write up to the meet,
     the meet. Hide folds it to its one line (remembered). ---------- */
  // → { lifts: ['squat', …] (those the block has), weeks: [{ squat: { top, est, hard } | undefined, … }] }
  function blockSum(weeks, env) {
    env = env || {};
    var lifts = [];
    var out = (weeks || []).map(function (W) {
      var per = {};
      MAIN.forEach(function (L) {
        var exs = [];
        ((W && W.days) || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { if (e.lift === L && (e.sets || []).length) exs.push(e); }); });
        if (!exs.length) return;
        if (lifts.indexOf(L) < 0) lifts.push(L);
        var comp = exs.filter(function (e) { return !e.variant || e.variant === 'Competition'; });
        var top = null, est = false, hard = 0;
        (comp.length ? comp : exs).forEach(function (e) {
          exLines(e).lines.forEach(function (ln) {
            var g = ln.g, kg = Number(g.weight) > 0 ? Number(g.weight) : 0, guess = false;
            if (!kg && num(g.pct) != null && env.maxKg && typeof pctLoadKg === 'function') { var mx = Number(env.maxKg(L)) || 0; if (mx) kg = pctLoadKg(num(g.pct), mx) || 0; }
            if (!kg && num(g.rpe) != null && env.estKg) { kg = Number(env.estKg(e, g)) || 0; guess = kg > 0; }
            if (kg && (top == null || kg > top)) { top = kg; est = guess; }
          });
        });
        exs.forEach(function (e) { (e.sets || []).forEach(function (s) { if (!s.extra && topOf(s.rpe, s.rpeHi) >= 7) hard++; }); });
        per[L] = { top: top, est: est, hard: hard };
      });
      return per;
    });
    lifts.sort(function (a, b) { return MAIN.indexOf(a) - MAIN.indexOf(b); });
    return { lifts: lifts, weeks: out };
  }
  function sumOff() { try { return localStorage.getItem('powa-pb-sum2') !== 'on'; } catch (e) { return true; } }
  function sumSet(on) { try { if (on) localStorage.setItem('powa-pb-sum2', 'on'); else localStorage.removeItem('powa-pb-sum2'); } catch (e) {} }
  function blockSumEl(prog, aid, wi, env) {
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null;
    var sm = stripModel(prog.weeks, { today: env.today, starts: env.starts, nowIdx: env.nowIdx, meet: meet, gap: meetGap(prog, aid) });
    var bs = blockSum(prog.weeks, env), off = sumOff(), block = S.view === 'progress';
    var wrap = E('div', { class: 'dp-bsum' + (off ? ' is-off' : '') });
    var hd = E('div', { class: 'dp-bs-head' });
    hd.appendChild(E('h2', { class: 'dp-bs-t' }, 'The block'));
    hd.appendChild(E('span', { class: 'dp-bs-what' }, off ? plural(prog.weeks.length, 'week') + (sm.meet ? ' · ' + sm.meet.name + ' ' + fmtMd(sm.meet.date) : '') : unitTag() + ', top set of the week · hard sets are RPE 7 and up'));
    var hide = E('button', { type: 'button', class: 'dp-bs-hide', 'aria-expanded': String(!off) }, off ? 'Show' : 'Hide');
    hold(hide);
    hide.addEventListener('click', function () {
      sumSet(off);
      if (!off) { wrap.remove(); var vb = S.head && S.head.querySelector('.dp-head-b .dk-seg-btn.on'); if (vb) vb.focus({ preventScroll: true }); if (block) bgFit(); return; }
      var p = progOf(S.aid); if (!p) return;
      var nw = blockSumEl(p, S.aid, S.wi, envFor(p, S.aid)); wrap.replaceWith(nw);
      var hb = nw.querySelector('.dp-bs-hide'); if (hb) hb.focus({ preventScroll: true });
      if (block) bgFit();
    });
    hd.appendChild(hide);
    wrap.appendChild(hd);
    if (off) return wrap;
    var sc = E('div', { class: 'dp-bs-scroll' });
    var t = E('table', { class: 'dp-bs-tab' });
    var hr = E('tr', { role: 'tablist', 'aria-label': 'Weeks of ' + (prog.name || 'the block') });
    hr.appendChild(E('th', { class: 'dp-bs-k', scope: 'col' }, 'Top set, hard sets'));
    sm.tiles.forEach(function (tl) { hr.appendChild(sumWeekHead(tl, wi, prog, block)); });
    // beside the table: + a week, the weeks still to write up to the meet, the meet
    var side = E('div', { class: 'dp-bs-side' });
    var nx = (prog.weeks.length ? wn(prog, prog.weeks.length - 1) : 0) + 1;
    var add = E('button', { type: 'button', class: 'dp-bs-add', 'aria-label': 'Add week ' + nx, html: IC.plus });
    tip(add, 'Add week ' + nx + (draftsOn() ? ' as a draft' : '') + ': its days, nothing written yet');
    hold(add);
    add.addEventListener('click', function () { if (commitOpen()) addWeek(aid, false); });
    side.appendChild(add);
    if (sm.gap || sm.meet) {
      var endEl = E('div', { class: 'dp-bs-end' });
      if (sm.gap) {
        var g = sm.gap, gb = E('button', { type: 'button', class: 'dp-tile-gap dp-bs-gap' });
        gb.appendChild(E('b', {}, g.n === 1 ? 'Week ' + g.from : 'Weeks ' + g.from + '–' + g.to));
        gb.appendChild(E('span', {}, (g.n === 1 ? 'Not written' : g.n + ' not written') + ' · ', E('span', { class: 'dp-bs-go' }, 'Write')));
        gb.setAttribute('aria-label', (g.n === 1 ? 'Week ' + g.from : 'Weeks ' + g.from + ' to ' + g.to) + ', not written. Write ' + (g.n === 1 ? 'it' : 'them'));
        tip(gb, 'The weeks between the block’s end and ' + (meet ? meet.name : 'the meet') + '. Adds them to this block' + (draftsOn() ? ' as drafts' : '') + ' and writes the first from the week before');
        hold(gb);
        gb.addEventListener('click', function () { if (commitOpen()) writeThem(aid, g.n); });
        endEl.appendChild(gb);
      }
      if (sm.meet) {
        var mt = E('div', { class: 'dp-bs-meet', tabindex: '0', role: 'note' });
        mt.appendChild(E('b', {}, E('span', { html: IC.flag, 'aria-hidden': 'true' }), sm.meet.name));
        mt.appendChild(E('span', {}, fmtDay(sm.meet.date)));
        mt.setAttribute('aria-label', sm.meet.name + ', ' + fmtDay(sm.meet.date));
        tip(mt, sm.meet.name + ' · ' + fmtDay(sm.meet.date) + (daysTo(sm.meet.date) > 0 ? ' · in ' + daysTo(sm.meet.date) + ' days' : ''));
        endEl.appendChild(mt);
      }
      side.appendChild(endEl);
    }
    hr.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      if (!e.target.closest || !e.target.closest('.dp-bs-wk')) return;
      e.preventDefault();
      var n = prog.weeks.length;
      S.keyPick = true;
      var cur = block && S.bg && S.bg.sel ? S.bg.sel.c : wi;
      var to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, cur + (e.key === 'ArrowRight' ? 1 : -1)));
      sumPick(prog, to, block, true);
    });
    t.appendChild(E('thead', {}, hr));
    var tb = E('tbody');
    bs.lifts.forEach(function (L) {
      var tr = E('tr', { class: 'lift-' + L });
      tr.appendChild(E('th', { class: 'dp-bs-l', scope: 'row' }, (typeof LIFT_LABELS !== 'undefined' && LIFT_LABELS[L]) || L));
      bs.weeks.forEach(function (per, c) {
        var x = per[L], px = c > 0 ? bs.weeks[c - 1][L] : null;
        var td = E('td', { class: 'dp-bs-c' + (c === wi && !block ? ' is-sel' : '') + (c === env.nowIdx ? ' is-now' : '') });
        if (!x || x.top == null) { td.appendChild(E('span', { class: 'dp-bs-v is-none' }, x && x.hard ? '' : '–')); }
        else {
          td.appendChild(E('b', { class: 'dp-bs-v' + (x.est ? ' is-est' : '') }, (x.est ? '~' : '') + showKg(x.top)));
          var d = px && px.top != null ? Math.round((x.top - px.top) * 100) / 100 : null;
          if (d) td.appendChild(E('span', { class: 'dp-bs-d' + (d > 0 ? ' is-up' : '') }, (d > 0 ? '+' : '−') + showKg(Math.abs(d))));
        }
        if (x && x.hard) td.appendChild(E('span', { class: 'dp-bs-h' }, x.hard + ' hard'));
        td.setAttribute('title', ((typeof LIFT_LABELS !== 'undefined' && LIFT_LABELS[L]) || L) + ', week ' + wn(prog, c) + ': ' + (x && x.top != null ? (x.est ? 'about ' : '') + showKg(x.top) + ' ' + unitTag() + ' top set' : 'no top set written') + (x && x.hard ? ', ' + plural(x.hard, 'hard set') : ''));
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    if (bs.lifts.length) t.appendChild(tb);
    sc.appendChild(t);
    sc.appendChild(side);
    wrap.appendChild(sc);
    // the week on show stays in view in a long block
    requestAnimationFrame(function () {
      var sel = t.querySelector('.dp-bs-wk.is-sel');
      if (sel && sc.scrollWidth > sc.clientWidth) sc.scrollLeft = Math.max(0, sel.offsetLeft - sc.clientWidth / 2 + sel.offsetWidth / 2);
    });
    return wrap;
  }
  // A week's head in "The block": W2, where it stands (This week, Draft, Lifted, To write, Live just after Publish), its
  // Monday and its sessions. Week: it opens that week; Block: it picks that week's column in the sheet.
  function sumWeekHead(tl, wi, prog, block) {
    var on = block ? false : tl.idx === wi;
    var pub = S.pub && S.pub.prog === prog.id && S.pub.wi === tl.idx && Date.now() - S.pub.at < 4000;
    var th = E('th', { class: 'dp-bs-w' + (on ? ' is-sel' : '') + (tl.now ? ' is-now' : '') + (tl.draft ? ' is-draft' : ''), scope: 'col' });
    var b = E('button', { type: 'button', role: 'tab', class: 'dp-bs-wk' + (on ? ' is-sel' : '') + (pub ? ' is-pub' : ''), 'aria-selected': String(on), tabindex: on || (block && tl.idx === (S.bg && S.bg.sel ? S.bg.sel.c : 0)) ? '0' : '-1', 'data-wi': String(tl.idx) });
    var st = pub ? ['live', 'Live'] : tl.draft ? ['draft', 'Draft'] : tl.now ? ['now', 'This week'] : tl.state === 'done' ? ['done', 'Lifted'] : !tl.written ? ['write', 'To write'] : null;
    b.appendChild(E('span', { class: 'dp-bs-n' }, 'W' + tl.n));
    if (st) b.appendChild(E('span', { class: 'dp-bs-st is-' + st[0] }, st[1]));
    var r2 = E('span', { class: 'dp-bs-date' }, tl.start ? fmtMd(tl.start) : plural(tl.planned, 'session'));
    if (tl.sessions.length && (tl.now || tl.state === 'past' || tl.state === 'done')) {
      var dots = E('span', { class: 'bg-ses', 'aria-hidden': 'true' });
      tl.sessions.forEach(function (x) { dots.appendChild(E('i', { class: 'is-' + (x.state === 'todo' ? 'todo' : x.state) })); });
      r2.appendChild(dots);
    }
    b.appendChild(r2);
    var missed = tl.sessions.filter(function (s) { return s.state === 'missed'; }).length;
    var said = 'Week ' + tl.n + (tl.start ? ', ' + fmtRange(tl.start, tl.end) : '') + (tl.now ? ', this week' : '') + (tl.draft ? ', a draft' : '') +
      (!tl.written ? ', nothing written' : ', ' + tl.done + ' of ' + plural(tl.planned, 'session') + ' done' + (missed ? ', ' + missed + ' missed' : '')) +
      (tl.wOut != null ? (tl.wOut === 0 ? ', meet week' : ', ' + plural(tl.wOut, 'week') + ' to the meet') : '');
    b.setAttribute('aria-label', said);
    tip(b, block ? said.replace(/^Week \d+, /, '') + '. Picks its column' : said.replace(/^Week \d+, /, ''));
    hold(b);
    b.addEventListener('click', function (e) { if (on) return; S.keyPick = e.detail === 0; sumPick(prog, tl.idx, block, e.detail === 0); });
    th.appendChild(b);
    return th;
  }
  function sumPick(prog, c, block, focus) {
    if (!block) { pickWeek(c, focus); return; }
    if (!commitOpen()) return;
    // a click: that week's first cell, ready to type; the keys on the strip: the strip keeps the focus
    bsShowWeek(c, !S.keyPick);
    if (focus && S.keyPick) { var b = (S.head && S.head.querySelector('.dp-wk[data-wi="' + c + '"]')) || (S.root && S.root.querySelector('.dp-bs-wk[data-wi="' + c + '"]')); if (b) b.focus({ preventScroll: true }); }
    S.keyPick = false;
  }
  // "The block" drawn again (an edit, a publish), its scroll kept.
  function refreshSum() {
    var hb = S.head && S.head.isConnected && S.head.querySelector('.dp-head-b'), hp = progOf(S.aid);
    if (hb && hp) { try { hb.replaceWith(stripEl(hp, S.aid, S.wi, envFor(hp, S.aid))); } catch (e) {} }
    var st = S.root && S.root.querySelector('.dp-bsum'), p = progOf(S.aid);
    if (!st || !p) return;
    var sc = st.querySelector('.dp-bs-scroll'), x = sc ? sc.scrollLeft : 0;
    var nw = blockSumEl(p, S.aid, S.wi, envFor(p, S.aid));
    st.replaceWith(nw);
    var ns = nw.querySelector('.dp-bs-scroll'); if (ns) ns.scrollLeft = x;
  }

  /* ---------- the rebuild tools: one quiet row under the strip; last week's suggestions as a chip at its end ---------- */
  // The week bar over the sheet (the spec's): ‹ Week 2 ›, its dates, where it stands, the weeks to the meet; then the
  // rebuild tools at the right.
  function weekBarEl(prog, aid, wi, env) {
    var bar = E('div', { class: 'dp-wbar' });
    var W = prog.weeks[wi], n = prog.weeks.length;
    // (15 Dec: the head's strip picks the week, as Teams'; ← → still step it. The bar names it and says where it stands.)
    bar.appendChild(E('h2', { class: 'dp-wn' }, 'Week ' + wn(prog, wi)));
    var st = env.starts && isIso(env.starts[wi]) ? env.starts[wi] : null;
    var facts = E('div', { class: 'dp-wfacts' });
    if (st) facts.appendChild(E('span', { class: 'dp-wdates' }, fmtWd(st) + ' ' + fmtRange(st, isoAdd(st, 6))));
    var state = weekState(W, wi, env.nowIdx);
    var word = isDraft(W) ? (weekSets(W).length ? 'Draft · only you see it' : 'Draft') : state === 'now' ? 'This week' : state === 'done' ? 'Lifted' : state === 'write' ? 'Not written' : state === 'past' ? 'Past' : '';
    if (word) facts.appendChild(E('span', { class: 'dp-wstate is-' + (isDraft(W) ? 'draft' : state) }, word));
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null;
    if (meet && st && isIso(d10(meet.date))) {
      var wo = Math.round((Date.parse(monISO(meet.date)) - Date.parse(st)) / 6048e5);
      if (wo >= 0 && wo <= 52) facts.appendChild(E('span', { class: 'dp-wout' }, wo === 0 ? 'Meet week' : plural(wo, 'week') + ' out'));
    }
    bar.appendChild(facts);
    bar.appendChild(toolsEl(prog, aid, wi));
    return bar;
  }
  function toolsEl(prog, aid, wi) {
    var bar = E('div', { class: 'dp-tools dp-rebuild', role: 'toolbar', 'aria-label': 'Week ' + wn(prog, wi) + ' tools' });
    var W = prog.weeks[wi], logged = weekSets(W).some(isLogged), lastWk = wi >= prog.weeks.length - 1, n0 = wn(prog, wi), n1 = n0 + 1;
    var whyCp = wi === 0 ? 'Week ' + n0 + ' is the first week: nothing before it to copy' : logged ? 'Week ' + n0 + ' has sets logged: ' + (lastWk ? 'add week ' + n1 + ' with + and copy it there' : 'copy it to week ' + n1 + ' instead') : '';
    var whyPg = wi === 0 ? 'Week ' + n0 + ' is the first week: nothing before it to progress from' : logged ? 'Week ' + n0 + ' has sets logged: ' + (lastWk ? 'add week ' + n1 + ' with + and progress into it' : 'progress it into week ' + n1 + ' instead') : '';
    var cp = toolBtn({ label: 'Copy last week', short: 'Copy', icon: IC.copy, tip: 'Week ' + wn(prog, Math.max(0, wi - 1)) + ' into week ' + n0 + (draftsOn() ? ' as a draft' : '') }, function () { copyLastWeek(aid, wi); });
    if (whyCp) offTool(cp, whyCp);
    bar.appendChild(cp);
    var pg = toolBtn({ label: 'Progress the week', short: 'Progress', icon: IC.up, menu: true, tip: 'Week ' + wn(prog, Math.max(0, wi - 1)) + ' a step on, into week ' + n0 + ' (shown first)' }, function (b) {
      var items = [{ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'Week ' + wn(prog, wi - 1) + ' a step on, into week ' + n0) }].concat((typeof dkPbKinds === 'function' ? dkPbKinds() : []).map(function (k) {
        return { label: k[1], hint: k[2], run: function () { setTimeout(function () { var live = (S.head && S.head.querySelector('.dp-rebuild .dp-tool[aria-label="Progress the week"]')) || (S.root && S.root.querySelector('.dp-rebuild .dp-tool[aria-label="Progress the week"]')) || b; openProgressPreview(live, aid, wi, k[0], k[1]); }, 0); } };
      }));
      dkPopMenu(b, items);
    });
    if (whyPg) offTool(pg, whyPg);
    bar.appendChild(pg);
    // Templates (save this block as one, start from one, replace it with an imported block) is the block's: ⋯ › The block.
    var clearable = (W.days || []).some(function (d) { return (d.exercises || []).some(function (e) { return !(e.sets || []).some(isLogged); }); });
    var cl = toolBtn({ label: 'Clear', icon: IC.clear, tip: 'Clears week ' + n0 + ' to write it again (lifted sets stay)' }, function () { clearWeek(aid, wi); });
    if (!clearable) offTool(cl, logged ? 'Everything in week ' + n0 + ' was lifted: it stays' : 'Nothing written in week ' + n0 + ' to clear');
    bar.appendChild(cl);
    bar.appendChild(E('span', { class: 'dp-tools-sep', 'aria-hidden': 'true' }));
    var u = toolBtn({ label: 'Undo', icon: IC.undo, iconOnly: true, cls: 'dp-undo', kbd: undoKey() }, function () { dkPbUndo(); });
    var r = toolBtn({ label: 'Redo', icon: IC.redo, iconOnly: true, cls: 'dp-redo', kbd: mac() ? '⇧⌘Z' : 'Ctrl ⇧Z' }, function () { if (typeof dkPbRedo === 'function') dkPbRedo(); });
    bar.appendChild(u);
    bar.appendChild(r);
    setTimeout(function () { if (typeof dkPbPaintUndo === 'function') dkPbPaintUndo(); }, 0);
    bar.appendChild(E('span', { class: 'dp-tools-gap' }));
    var sug = pendingSuggestions(prog);
    setTimeout(function () { if (bar.isConnected && !bar.querySelector('.bs-help')) { var hp = E('button', { type: 'button', class: 'bs-help', 'aria-label': 'How to write in the sheet' }, '?'); tip(hp, 'One value a cell, as in a sheet: ↑ ↓ ← → move, type to write, Enter saves, Shift picks a range, ' + (mac() ? '⌘' : 'Ctrl ') + 'D fills down, Delete clears'); bar.appendChild(hp); } }, 0);
    if (sug && !(S.sugOff && S.sugOff[prog.id + ':' + sug.wi])) {
      var here = sug.wi === wi;
      var chip = E('button', { type: 'button', class: 'dp-sugchip bs-sug', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
      chip.insertAdjacentHTML('beforeend', IC.spark);
      chip.appendChild(E('span', {}, String(sug.rows.length), E('span', { class: 'bs-sug-w' }, sug.rows.length === 1 ? ' suggestion' : ' suggestions')));   // the Block's form
      chip.setAttribute('aria-label', plural(sug.rows.length, 'suggestion') + (here ? ' from week ' + wn(prog, Math.max(0, sug.last)) : ' for week ' + wn(prog, sug.wi)));
      tip(chip, 'For week ' + wn(prog, sug.wi) + ', from how week ' + wn(prog, Math.max(0, sug.last)) + ' was lifted: take them one by one, or all');
      hold(chip);
      chip.addEventListener('click', function (e) { e.stopPropagation(); if (!commitOpen()) return; openSugPop(chip, aid); });
      bar.appendChild(chip);
    }
    return bar;
  }

  /* ---------- the week's days: the day's status in words (its band says it) ---------- */
  var STATUS_WORD = { done: 'Done', part: 'Part done', live: 'Lifting now', today: 'Today', missed: 'Missed', planned: 'Planned', rest: 'Rest', empty: 'Nothing written' };
  function shortDay(name, i) { var s = String(name || '').replace(/\s+day$/i, '').trim(); return s || 'Day ' + (i + 1); }

  function stickyTop(sc) {
    var c = S.root && S.root.querySelector('.dp-cols');
    return stickyHead(sc) + (c ? c.offsetHeight : 0);
  }
  function jumpTo(di) {
    var sc = document.getElementById('programArea'), card = S.root && S.root.querySelector('.dp-day[data-di="' + di + '"]');
    if (!sc || !card || !commitOpen()) return;
    var y = sc.scrollTop + card.getBoundingClientRect().top - sc.getBoundingClientRect().top - stickyTop(sc) - 12;
    sc.scrollTo({ top: Math.max(0, y), behavior: reduced() ? 'auto' : 'smooth' });
    var nm = card.querySelector('.dp-day-name, .dp-day-title');
    if (nm && nm.focus) nm.focus({ preventScroll: true });
  }

  /* ---------- the week: one card per day ---------- */
  function weekEl(prog, aid, wi, m, env) {
    var lifted = !!(m.week && m.week.lifted), prevCol = !lifted && !!(m.week && m.week.prevLifted) ? 'Week ' + wn(prog, wi - 1) + ' lifted' : '';
    var wrap = E('div', { class: 'dp-week is-sheet' + (lifted || prevCol ? ' has-lifted' : '') + (prevCol ? ' has-prev' : '') + (isDraft(prog.weeks[wi]) ? ' is-draft' : ''), 'data-wi': String(wi) });
    // the sheet's column names, on top while the week scrolls under them
    wrap.appendChild(colsEl({ lift: lifted ? 'Lifted' : prevCol ? 'Last lifted · week ' + wn(prog, wi - 1) : '', unit: env.unit }));
    if (m.week && m.week.empty) {
      var src = writeSource(prog.weeks, wi);
      wrap.appendChild(E('p', { class: 'dp-note-line' }, src >= 0 ? 'Nothing written for week ' + m.week.n + ' yet. Write week ' + m.week.n + ' copies week ' + wn(prog, src) + (draftsOn() ? ' as a draft' : '') + ', or add exercises to the days below.' : 'Nothing written for week ' + m.week.n + ' yet. Add exercises to the days below, or start from a template.'));
    }
    var days = E('div', { class: 'dp-days' });
    m.days.forEach(function (d) { d.weekN = wn(prog, wi); days.appendChild(dayEl(prog, aid, wi, d, env)); });
    wrap.appendChild(days);
    var add = E('div', { class: 'dp-adddays' });
    add.appendChild(dkBtn('Training day', { icon: IC.plus, cls: 'is-quiet dp-tool', onClick: function () { if (!commitOpen()) return; dkPbRemember(progOf(aid), 'Add a day'); addDay(wi); } }));
    // Critical fix #1: the rest-day button (addRestDay → "Rest", read by the isRestDay heuristic).
    add.appendChild(dkBtn('Rest day', { icon: IC.plus, cls: 'is-quiet dp-tool', onClick: function () { if (!commitOpen()) return; dkPbRemember(progOf(aid), 'Add a rest day'); addRestDay(wi); } }));
    wrap.appendChild(add);
    return wrap;
  }
  // The week sheet's column names (the spec's: one cell per field, as a coach's Google Sheet has them). o.lift: the
  // lifted column's name ('' when the week has none to show); o.team: the team's week (its loads are each lifter's).
  function colsEl(o) {
    var r = E('div', { class: 'dp-cols', 'aria-hidden': 'true' });
    [['ex', 'Exercise'], ['lift', o.lift || ''], ['n', 'Sets'], ['r', 'Reps'], ['e', 'RPE or %'], ['l', 'Load' + (o.team ? '' : ' (' + (o.unit || 'kg') + ')')], ['f', 'Notes'], ['act', '']].forEach(function (c) {
      r.appendChild(E('span', { class: 'dp-col c-' + c[0] }, c[1]));
    });
    return r;
  }
  // The day's status as a badge: a mark in its colour and the word in ink (the desk's one badge style).
  function badgeEl(s) {
    var b = E('span', { class: 'dp-badge t-' + s.status });
    if (s.status === 'done') b.insertAdjacentHTML('beforeend', '<span class="dp-badge-ok" aria-hidden="true">' + IC.check + '</span>');
    else if (s.status !== 'rest' && s.status !== 'empty') b.appendChild(E('i', { class: 'dp-badge-dot', 'aria-hidden': 'true' }));
    b.appendChild(document.createTextNode(s.status === 'part' ? s.done + ' of ' + s.total + ' sets' : STATUS_WORD[s.status]));
    return b;
  }
  // "2 lifts · 7 sets · ≈ 45 min": the length as written, amber past the time the lifter said they have.
  function sumEl(s, aid) {
    var w = E('span', { class: 'dp-day-sum' }, plural(s.lifts, 'lift') + ' · ' + plural(s.sets, 'set'));
    if (s.minutes) {
      var has = aid ? intakeMinutes(aid) : 0, over = has && s.minutes > has + 10;
      var mn = E('span', { class: 'dp-day-min' + (over ? ' is-over' : '') }, '≈ ' + s.minutes + ' min');
      tip(mn, 'About ' + s.minutes + ' min as written: 15 to warm up, about 5 a heavy set, 4 a main-lift set, 2½ an accessory set' + (over ? '. Over the ' + has + ' min ' + first((athleteOf(aid) || {}).name) + ' said a session can take' : ''));
      w.appendChild(E('span', { class: 'dp-day-sep' }, ' · '));   // its own span: a narrow editor hides it with the minutes
      w.appendChild(mn);
    }
    return w;
  }
  function dayEl(prog, aid, wi, d, env) {
    var D = prog.weeks[wi].days[d.idx], s = d.sum;
    var card = E('article', { class: 'dp-day t-' + s.status + (d.rest ? ' is-rest' : ''), 'data-di': String(d.idx), 'data-day': d.key, 'aria-label': d.name || 'Day ' + (d.idx + 1) });
    var hd = E('header', { class: 'dp-day-head' });
    var idw = E('div', { class: 'dp-day-id' });
    var nm = E('input', { type: 'text', class: 'dp-day-name', 'aria-label': 'Day name', spellcheck: 'false', maxlength: '60', 'data-k': wi + ':day:' + d.key });
    nm.value = d.name; nm.placeholder = 'Day ' + (d.idx + 1);
    // Compared with the Store's name now, never the one drawn (a rename and back again both save).
    var storeName = function () { var p = progOf(aid), dd = p && p.weeks[wi] && p.weeks[wi].days[d.idx]; return dd && String(dd.id) === String(D.id) ? dd.name || '' : null; };
    var saveName = function () {
      var cur = storeName(), v = nm.value.trim();
      if (cur == null || v === cur) return true;
      var r = run({ t: 'renameDay', wi: wi, di: d.idx, dayId: D.id, name: v, label: 'Rename ' + (cur || 'the day') }, { scope: isRest(Object.assign({}, D, { name: v })) !== isRest(D) ? 'all' : 'head' });
      card.setAttribute('aria-label', v || 'Day ' + (d.idx + 1));
      return !!(r && r.ok);
    };
    nm._commit = saveName;
    nm.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape') { var c0 = storeName(); nm.value = c0 == null ? d.name : c0; } nm.blur(); } });
    nm.addEventListener('change', function () { if (nm.isConnected) saveName(); });
    idw.appendChild(nm);
    if (!(d.rest && /^rest$/i.test(String(d.name || '').trim()))) idw.appendChild(badgeEl(s));   // a day named Rest says it once
    // its date and size as one unit, after the status
    var meta = E('span', { class: 'dp-day-meta' });
    if (s.date) {
      var dt = E('span', { class: 'dp-day-date' }, fmtDay(s.date));
      // Two days on one date (made before REV-C05, or two devices' edits): the lifter's Train opens only the first.
      var dc = s.dateKind === 'pinned' && progOf(aid) ? dateClash(progOf(aid).weeks, D.id, s.date) : null;
      if (dc) { dt.classList.add('is-clash'); dt.textContent = fmtDay(s.date) + ' · ' + (dc.D.name || 'another day') + ' too'; }
      tip(dt, s.dateKind === 'done' ? 'The day it was lifted' : dc ? (dc.D.name || 'Another day') + ' is on this date too. ' + first((athleteOf(aid) || {}).name) + '\'s Train opens only one of them: move one in its ⋯' : 'The day it is on (set by you or ' + first((athleteOf(aid) || {}).name) + '). Change it in this day\'s ⋯');
      meta.appendChild(dt);
    }
    if (!d.rest && s.sets) meta.appendChild(sumEl(s, aid));
    if (meta.firstChild) idw.appendChild(meta);
    hd.appendChild(idw);
    var more = E('button', { type: 'button', class: 'dp-day-more', 'aria-label': (d.name || 'Day') + ' options', 'aria-haspopup': 'menu', 'aria-expanded': 'false', html: IC.more });
    tip(more, 'Duplicate, move, rest day, clear');
    hold(more);
    more.addEventListener('click', function (e) { e.stopPropagation(); if (commitOpen()) dkPopMenu(more, dayMenu(aid, wi, d.idx, env), { alignRight: true }); });
    hd.appendChild(more);
    card.appendChild(hd);
    if (d.rest) {
      var rb = E('div', { class: 'dp-restrow' });
      rb.appendChild(E('p', { class: 'dp-rest' }, 'No training. Recovery is part of the plan.'));
      rb.appendChild(dkBtn('Make it a training day', { cls: 'is-quiet dp-tool', onClick: function () { if (!commitOpen()) return; run({ t: 'renameDay', wi: wi, di: d.idx, dayId: D.id, name: 'Day ' + (d.idx + 1), label: 'Make it a training day' }, { scope: 'all', want: wi + ':day:' + d.key }); } }));
      card.appendChild(rb);
      return card;
    }
    d.exercises.forEach(function (x) { card.appendChild(exEl(prog, aid, wi, d, x, env)); });
    card.appendChild(addExBtn({ aid: aid, wi: wi, di: d.idx, dayId: D.id, dayName: d.name || 'Day ' + (d.idx + 1), dayKey: d.key }));
    return card;
  }
  function dayMenu(aid, wi, di, env) {
    var prog = progOf(aid), W = prog.weeks[wi], D = W.days[di], items = [];
    var lg = (D.exercises || []).some(function (e) { return (e.sets || []).some(isLogged); });
    var rest = isRest(D), base = { wi: wi, di: di, dayId: D.id };
    // The coach puts the day on a date of its week (WIDE-C04): Today's "Still to come" and the lifter's Train read it.
    var st = env && env.starts && isIso(env.starts[wi]) ? env.starts[wi] : null;
    // WALK2-F4: a block with no start date (nothing logged, none set) still takes a date: its weeks are counted from
    // the Monday a new block starts on (app.js nextMondayISO), the same default a template's review offers.
    if (!st && typeof nextMondayISO === 'function') st = isoAdd(nextMondayISO(today()), 7 * wi);
    if (!rest && st && !lg) items.push({ label: isIso(d10(D.scheduledDate)) ? 'Move to another day…' : 'Put on a date…', run: function () { openDayDate(aid, wi, di, st); } });
    items.push({ label: 'Duplicate', run: function () { run(Object.assign({ t: 'dupDay', label: 'Duplicate ' + (D.name || 'the day') }, base), { scope: 'all' }); } });
    if (di > 0) items.push({ label: 'Move up', run: function () { run(Object.assign({ t: 'moveDay', dir: -1, label: 'Move ' + (D.name || 'the day') }, base), { scope: 'all' }); } });
    if (di < W.days.length - 1) items.push({ label: 'Move down', run: function () { run(Object.assign({ t: 'moveDay', dir: 1, label: 'Move ' + (D.name || 'the day') }, base), { scope: 'all' }); } });
    if (!rest && !(D.exercises || []).length) items.push({ label: 'Make it a rest day', run: function () { run(Object.assign({ t: 'renameDay', name: 'Rest', label: 'Make it a rest day' }, base), { scope: 'all' }); } });
    if (rest) items.push({ label: 'Make it a training day', run: function () { run(Object.assign({ t: 'renameDay', name: 'Day ' + (di + 1), label: 'Make it a training day' }, base), { scope: 'all' }); } });
    if (!rest && (D.exercises || []).some(function (e) { return !(e.sets || []).some(isLogged); })) items.push({ label: 'Clear', hint: lg ? 'Lifted stays' : '', run: function () {
      var r = run(Object.assign({ t: 'clearDay', label: 'Clear ' + (D.name || 'the day') }, base), { scope: 'all' });
      if (r && r.ok) say((D.name || 'The day') + ' cleared' + (lg ? ': what was lifted stays' : '') + '. ' + undoKey() + ' brings it back');
    } });
    if (!rest) items.push({ label: 'Add an exercise with the form…', run: function () { dkPbRemember(progOf(aid), 'Add an exercise'); openAddExercise(wi, di); } });
    items.push('-', { label: 'Remove this day', danger: true, run: function () {
      if (lg && !confirm('This day has logged sets. Remove it anyway? Undo brings it back.')) return;
      run(Object.assign({ t: 'removeDay', label: 'Remove ' + (D.name || 'the day') }, base), { scope: 'all' });
      say((D.name || 'Day') + ' removed. ' + undoKey() + ' brings it back');
    } });
    return items;
  }

  // The other day of the program on a date, or null: { wi, di, D } (REV-C05).
  function dateClash(weeks, dayId, iso) {
    var hit = null;
    (weeks || []).forEach(function (W, wi) { ((W && W.days) || []).forEach(function (D, di) { if (!hit && D && String(D.id) !== String(dayId) && d10(D.scheduledDate) === iso) hit = { wi: wi, di: di, D: D }; }); });
    return hit;
  }
  // The seven days of the week it is in, and No date: one click puts it there (Undo takes it back). A date another
  // day already holds says so, and picking it asks: swap the two, or pick another date (REV-C05).
  function openDayDate(aid, wi, di, st) {
    var prog = progOf(aid), D = prog && prog.weeks[wi] && prog.weeks[wi].days[di];
    if (!D) return;
    var cur = isIso(d10(D.scheduledDate)) ? d10(D.scheduledDate) : '', today = typeof todayISO === 'function' ? todayISO() : '';
    var items = [];
    for (var k = 0; k < 7; k++) (function (iso) {
      var cl = dateClash(prog.weeks, D.id, iso);
      items.push({ label: fmtDay(iso) + (iso === today ? ' (today)' : ''), hint: iso === cur ? 'Now' : cl ? (cl.D.name || 'A day') + ' is on it' : '', run: function () {
        if (iso === cur) return;
        var nm = D.name || 'The day', who = first((athleteOf(aid) || {}).name);
        if (cl) {
          var other = cl.D.name || 'The other day';
          var card0 = document.querySelector('.dp-day[data-di="' + di + '"] .dp-day-more') || document.activeElement;
          say(other + ' is already on ' + fmtDay(iso) + '. ' + who + '\'s Train opens one day per date: swap them, or pick another date');
          dkPopMenu(card0, [
            { label: 'Swap: ' + other + ' goes to ' + (cur ? fmtDay(cur) : 'no date'), run: function () {
              var r2 = run({ t: 'dateDay', wi: wi, di: di, dayId: D.id, date: iso, swap: { dayId: cl.D.id, date: cur || null }, label: nm + ' and ' + other + ' swap dates' }, { scope: 'all' });
              if (r2 && r2.ok) say(nm + ' is on ' + fmtDay(iso) + ', ' + other + (cur ? ' on ' + fmtDay(cur) : ' has no date now') + '. ' + undoKey() + ' undoes it');
            } },
            { label: 'Pick another date…', run: function () { openDayDate(aid, wi, di, st); } }
          ], { alignRight: true });
          return;
        }
        var r = run({ t: 'dateDay', wi: wi, di: di, dayId: D.id, date: iso, label: nm + ' to ' + fmtDay(iso) }, { scope: 'all' });
        if (r && r.ok) say(nm + ' is on ' + fmtDay(iso) + '. ' + who + ' sees it on that day. ' + undoKey() + ' undoes it');
        else say(nm + ' was not moved: another day is on ' + fmtDay(iso));
      } });
    })(isoAdd(st, k));
    if (cur) items.push('-', { label: 'No date', run: function () { var r = run({ t: 'dateDay', wi: wi, di: di, dayId: D.id, date: null, label: 'Take ' + (D.name || 'the day') + ' off its date' }, { scope: 'all' }); if (r && r.ok) say((D.name || 'The day') + ' has no date now. ' + undoKey() + ' undoes it'); } });
    var card = document.querySelector('.dp-day[data-di="' + di + '"] .dp-day-more') || document.activeElement;
    dkPopMenu(card, items, { alignRight: true });
  }

  /* ---------- an exercise: its title row, its lines on the day's grid, + Set, the cue ---------- */
  function liftTile(x) {
    var g = x.main ? LIFT_GLYPH[x.lift] : null;
    var t = E('span', { class: 'dp-lt lift-' + (x.main ? x.lift : 'acc'), 'aria-hidden': 'true' });
    if (g) t.textContent = g; else t.innerHTML = IC[x.lift] || IC.other;
    return t;
  }
  // o.team: { T, W } on the Teams screen (its own edit path: wireTeam, teamRun); else the lifter's program.
  // The week sheet (9 Dec, the spec): an exercise is its lines, one row each on the sheet's columns (Exercise · Lifted ·
  // Sets · Reps · RPE or % · Load · Notes); its name in its lift's colour on the first, the role of each line after
  // ("Back-off"); + a set, × a line and ⋯ at the row's end (on hover and focus); its cue on a row of its own under it.
  function exEl(prog, aid, wi, d, x, env, o) {
    o = o || {};
    var team = o.team || null;
    var blk = E('div', { class: 'dp-ex lift-' + (x.main ? x.lift : 'acc') + (x.lock ? ' is-lock' : '') + (x.lines.length ? '' : ' is-new'), 'data-ex': x.key, role: 'group', 'aria-label': x.full || x.title });
    if (!team) blk.setAttribute('data-cell', x.cell);
    var hd = E('div', { class: 'dp-ex-head' });
    if (!team) {
      var grip = E('button', { type: 'button', class: 'dp-grip', tabindex: '-1', 'aria-label': 'Drag ' + (x.title || 'the exercise') + ' to move it', html: IC.grip });
      tip(grip, x.lock ? 'Lifted: it stays on the day it was lifted' : 'Drag to move it, here or to another day. ⋯ › Move to day from the keys');
      grip.addEventListener('pointerdown', function (e) { gripDown(e, aid, wi, d.idx, x.key); });
      hd.appendChild(grip);
    }
    var nm = E('span', { class: 'dp-exn' }, x.name || x.title);
    if (x.full && x.full !== x.title) tip(nm, x.full);
    hd.appendChild(nm);
    if (x.tag) hd.appendChild(E('span', { class: 'dp-vtag' }, x.tag));
    if (x.swap) hd.appendChild(E('span', { class: 'dp-swap' }, x.swap));
    var more = E('button', { type: 'button', class: 'dp-more', tabindex: '-1', 'aria-label': (x.title || 'Exercise') + ' options', 'aria-haspopup': 'menu', 'aria-expanded': 'false', html: IC.more });
    tip(more, 'Variant, a cue, move, duplicate, remove');
    more.addEventListener('mousedown', function (e) { e.preventDefault(); });
    more.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!commitOpen()) return;
      var focused = document.activeElement && blk.contains(document.activeElement) ? document.activeElement.closest('.dp-line') : null;
      dkPopMenu(more, team ? teamExMenu(team.T, team.W, wi, d, x) : exMenu(aid, wi, d.idx, x.key, focused ? focused.getAttribute('data-line') : null, more), { alignRight: true });
    });
    var as = null;
    if (!x.lock) {
      as = E('button', { type: 'button', class: 'dp-addset', tabindex: '-1', html: IC.plus });
      as.setAttribute('aria-label', 'Add a set to ' + (x.title || 'the exercise'));
      tip(as, 'One more set like the last one. Enter in the last notes starts a new line below');
      hold(as);
      as.addEventListener('click', function () {
        if (!commitOpen()) return;
        var op = { t: 'addSet', wi: wi, di: d.idx, ei: x.idx, exId: x.key, label: 'Add a set to ' + x.title };
        if (team) teamRun(team.T, op, null, 'last:' + x.key); else run(op, { scope: 'ex', ex: x.key, focus: 'last' });
      });
    }
    var wire = team ? function (inp, ln) { wireTeam(inp, team.T, team.W, wi, d, x, ln); } : function (inp, ln) { wireLine(inp, aid, wi, d, x, ln); };
    var kp = team ? 't' + wi : String(wi);
    if (!x.lines.length) {
      var rw = E('div', { class: 'dp-line is-write' });
      rw.appendChild(hd);
      var w = E('div', { class: 'dp-c-write' });
      var inp = E('input', { type: 'text', class: 'dp-cell dp-wline', spellcheck: 'false', autocomplete: 'off', placeholder: team ? 'Write the sets, like 3x5 75% @8' : 'Write the sets, like 3x5 @8 or 1x3 180, 3x5 75%', 'aria-label': (x.title || 'Exercise') + ': its sets', 'data-k': kp + ':' + x.key + '::w', 'data-col': 'w', 'data-ex': x.key, 'data-gi': '0' });
      w.appendChild(inp);
      rw.appendChild(w);
      rw.appendChild(E('div', { class: 'dp-c-act' }, more));
      blk.appendChild(rw);
      wire(inp, null);
    } else x.lines.forEach(function (ln, li) {
      blk.appendChild(lineEl(x, ln, li, d, wi, env, wire, kp, !!team, Object.assign({}, o, { head: li === 0 ? hd : null, more: li === 0 ? more : null, addSet: li === x.lines.length - 1 ? as : null })));
    });
    if (!team && (x.note || x.athleteNote)) blk.appendChild(cueEl(aid, wi, d, x));
    return blk;
  }
  function roleWord(role, n) { return role === 'top set' ? 'Top set' : role === 'back-off' ? 'Back-off' : role === 'single' ? 'Single' : 'Work sets'; }   // an unnamed line is "Work sets", never "Sets" (the column beside it is Sets)
  // What the load cell shows at rest, and what it holds while typed in. On the sheet a % is said in the RPE or % column,
  // so the load is the kg it comes to; an RPE-only line shows the estimate from the max as the empty cell's hint.
  function loadView(L, g, env) {
    var u = env.unit || 'kg';
    if (L.kind === 'pct') {
      if (env.team) return { rest: '', edit: '', ph: 'Per lifter' };
      var kgPart = L.text.indexOf(' · ') > 0 ? L.text.split(' · ')[1] : '';
      if (kgPart) return { rest: kgPart, edit: kgPart.replace('–', '-'), tag: '' };
      return { rest: '', edit: '', ph: L.noMax ? 'No max' : '', tag: '', warn: !!L.noMax };
    }
    if (L.kind === 'kg') return { rest: L.text.replace(new RegExp('\\s*' + u + '$'), ''), tag: '', edit: L.edit };
    if (L.kind === 'rpe') return L.est ? { rest: '', tag: '', edit: '', ph: '~' + (env.show || n2)(L.est), est: true } : { rest: '', tag: '', edit: '', ph: '' };
    return { rest: '', tag: '', edit: '', ph: '' };
  }
  // A set field as the notes cell says it at rest: "3-1-0", "2s pause", "light bands", "Belt on".
  function fieldTags(g) {
    var f = typeof setFieldsOf === 'function' ? setFieldsOf(g) : {}, out = [];
    if (f.tempo) out.push(/^[\dX](-[\dX]){2,3}$/i.test(f.tempo) ? 'Tempo ' + f.tempo : f.tempo);
    if (f.pause || f.pauseAt) out.push((f.pause ? n2(f.pause) + 's ' : '') + (f.pauseAt ? f.pauseAt + ' ' : '') + 'pause');
    if (f.acc === 'chains') out.push('Chains' + (f.accKg && typeof formatWeight === 'function' ? ' ' + formatWeight(f.accKg) : ''));
    else if (f.acc === 'bands') out.push((f.accTxt ? f.accTxt + ' ' : '') + 'bands');
    if (f.cx) Object.keys(f.cx).forEach(function (k) { out.push(k + ' ' + f.cx[k]); });
    return out;
  }
  // The RPE or % cell: the line's % (its load) and its effort, "75% @7", "@8", "2 RIR".
  // A % and an RPE on one line more than 1 RPE apart on the app's chart (app.js pctRpeMismatch): the cell says so.
  function mismatchOf(ln, x) {
    var g = (ln && ln.g) || {};
    if (!ln || !ln.load || ln.load.kind !== 'pct' || typeof pctRpeMismatch !== 'function') return null;
    // A variant's % is of the competition max: a harder variant (paused, tempo) asks more of it (app.js multiplierFor).
    var mult = x && isMain(x.lift) && typeof multiplierFor === 'function' ? Number(multiplierFor(x.lift, x.variant || 'Competition')) || 1 : 1;
    return pctRpeMismatch(g.reps, num(g.pct) * mult, g.rpe, g.rpeHi);
  }
  function effortView(ln, env) {
    var pct = ln.load.kind === 'pct' ? rangeText(num(ln.g.pct), ln.g.pctHi, n2) + '%' : '';
    var pEdit = ln.load.kind === 'pct' ? rangeText(num(ln.g.pct), ln.g.pctHi, n2, '-') + '%' : '';
    return { rest: [pct, ln.effort.text].filter(Boolean).join(' '), edit: [pEdit, ln.effort.edit].filter(Boolean).join(' ') };
  }
  function lineEl(x, ln, li, d, wi, env, wire, kp, team, o) {
    o = o || {};
    var row = E('div', { class: 'dp-line' + (ln.lock ? ' is-lock' : '') + (li === x.lines.length - 1 ? ' is-last' : '') + (li === 0 ? ' is-first' : ''), 'data-line': ln.key });
    if (o.head) row.appendChild(o.head);
    else row.appendChild(E('div', { class: 'dp-c-role' }, roleWord(ln.role, x.lines.length)));
    // what they lifted on the line (+ the extras on its last), else last week's on a week to write
    var lc0 = team ? E('div', { class: 'dp-c-lift' }) : ln.lifted || !ln.prev ? liftedC(ln.lifted, { extras: li === x.lines.length - 1 ? x.extras : 0 }) : liftedC(ln.prev, { prev: d.weekN - 1 });
    if (!team && d.wkLifted) lc0.appendChild(setsEl(ln));
    row.appendChild(lc0);
    var base = function (col, label) { return { key: kp + ':' + x.key + ':' + ln.sid + ':' + col, label: x.title + (ln.role ? ', ' + ln.role : '') + ', ' + label + ', ' + (team ? 'the team’s week ' : 'week ') + d.weekN, x: x, ln: ln, lock: ln.lock }; };
    var cn = cellIn('n', ln.sets, base('n', 'sets'));
    row.appendChild(E('div', { class: 'dp-c-n' }, cn));
    var cr = cellIn('r', ln.reps, base('r', 'reps'));
    row.appendChild(E('div', { class: 'dp-c-r' }, cr));
    wire(cn, ln); wire(cr, ln);
    var ev = effortView(ln, env);
    var ec = E('div', { class: 'dp-c-eff' });
    var ce = cellIn('e', ev.rest, Object.assign(base('e', 'RPE or %'), { edit: ev.edit, ph: ln.lock ? '' : 'RPE' }));
    if (topRpe(ln.g) != null) ce.classList.add('has-rc');
    ec.appendChild(ce);
    var mm = mismatchOf(ln, x);
    if (mm) { ec.classList.add('is-mismatch'); ce.setAttribute('aria-description', mm.text); tip(ec, mm.text + '. Change one of them, or keep both'); }
    else if (!ln.lock) tip(ec, 'RPE like 8 or 7-8, reps in reserve like 2 RIR, or a % of the max like 75% (the load fills from the max). ⌥↑ ↓ move it a step');
    row.appendChild(ec);
    wire(ce, ln);
    // A team's accessory has no one weight for everyone: the coach sets each lifter's in "Each lifter's loads"
    // (or the lifter picks by RPE, or it's bodyweight). The cell says which, and takes no number.
    var accT = team && x.accMode && ln.load.kind !== 'pct' ? x.accMode : null;
    var lv = accT ? { rest: '', edit: '', ph: accT === 'pick' ? 'Lifter picks' : accT === 'bw' ? 'BW' : 'Per lifter' } : loadView(ln.load, ln.g, Object.assign({}, env, { team: team }));
    var lc = E('div', { class: 'dp-c-load' + (lv.warn ? ' is-warn' : '') + (lv.est ? ' is-est' : '') + (accT ? ' is-acc' : '') });
    var cl = cellIn('l', lv.rest, Object.assign(base('l', 'load'), { edit: lv.edit, ph: lv.ph, cls: ln.load.kind === 'pct' || accT ? ' is-pct' : lv.est ? ' is-est' : '' }, accT ? { lock: true } : {}));
    lc.appendChild(cl);
    if (accT) tip(lc, accT === 'pick' ? 'Each lifter chooses the weight for this effort. Change it in the exercise’s ⋯' : accT === 'bw' ? 'A bodyweight movement: no weight to set' : 'You set each lifter’s weight in “Each lifter’s loads” below. Or let them pick it: the exercise’s ⋯');
    if (!team) {
      if (ln.load.noMax) tip(lc, 'No ' + String(x.lift) + ' max yet: set one in the maxes above, or type a load');
      else if (ln.load.est) tip(lc, 'About ' + showKg(ln.load.est) + ' ' + env.unit + ' from their max for ' + ln.reps + ' ' + ln.effort.text + '. Type a load to write one');
      else if (ln.load.kind === 'pct') tip(lc, rangeText(num(ln.g.pct), ln.g.pctHi, n2) + '% of their max. Type a load to write one instead');
      else if (!ln.lock) tip(lc, 'Type a load: 160, a range 140-145, or a % like 75%');
    } else if (ln.load.kind === 'pct') tip(lc, 'Each lifter’s ' + rangeText(num(ln.g.pct), ln.g.pctHi, n2) + '% of their own max (under the lift)');
    row.appendChild(lc);
    wire(cl, ln);
    var tags = fieldTags(ln.g);
    var fc = E('div', { class: 'dp-c-f' + (tags.length ? ' has-tags' : ' is-empty') });
    var cf = cellIn('f', ln.fields.edit, Object.assign(base('f', 'notes'), { edit: ln.fields.edit, ph: li === 0 && !ln.lock ? 'Tempo, pause, bands' : '' }));
    fc.appendChild(cf);
    if (tags.length) { var tg = E('span', { class: 'dp-ftags', 'aria-hidden': 'true' }); tags.forEach(function (t) { tg.appendChild(E('span', { class: 'dp-ftag' }, t)); }); fc.appendChild(tg); if (tags.join(' ').length > 18) tip(fc, tags.join(' · ')); }
    row.appendChild(fc);
    wire(cf, ln);
    var act = E('div', { class: 'dp-c-act' });
    if (o.addSet) act.appendChild(o.addSet);
    var canRm = x.lines.length > 1 && (team || !ln.lock);
    var rm = E('button', { type: 'button', class: 'dp-rmline', tabindex: '-1', 'aria-label': 'Remove these sets: ' + roleWord(ln.role) + ', ' + ln.sets + ' × ' + ln.reps, html: IC.x });
    if (canRm) {
      tip(rm, 'Remove these sets');
      rm.addEventListener('mousedown', function (e) { e.preventDefault(); });
      rm.addEventListener('click', function () {
        if (!commitOpen()) return;
        var op = { t: 'removeGroup', wi: wi, di: d.idx, ei: x.idx, exId: x.key, start: ln.start, sid: ln.sid, label: 'Remove a line of ' + x.title };
        if (team) teamRun(o.team.T, op); else run(op, { scope: 'ex', ex: x.key });
      });
      act.appendChild(rm);
    }
    if (o.more) act.appendChild(o.more);
    row.appendChild(act);
    if (!team && ln.lock) tip(row, x.swapped ? x.swap + ' that day: what you wrote stays as it was' : 'Lifted: what they did stays as it was');
    return row;
  }
  function cellIn(col, text, o) {
    var inp = E('input', { type: 'text', class: 'dp-cell dp-' + col + (o.cls || ''), spellcheck: 'false', autocomplete: 'off', inputmode: col === 'n' || col === 'r' ? 'numeric' : 'text',
      'aria-label': o.label, 'data-k': o.key, 'data-col': col, 'data-ex': o.x.key, 'data-gi': String(o.ln ? o.ln.idx : 0) });
    inp.value = text || '';
    if (o.ph) inp.placeholder = o.ph;
    inp._rest = text || '';
    inp._edit = o.edit != null ? o.edit : (text || '');
    if (o.lock) { inp.readOnly = true; inp.setAttribute('aria-readonly', 'true'); }
    // a note longer than its cell: the whole of it on hover (and the open cell widens to show it, desk-programs.css)
    if (col === 'f' && text && String(text).length > 14) tip(inp, String(text));
    selectOnFocus(inp);
    return inp;
  }
  // The lifted line, under what was written: "Lifted" (or "Week 2", last week's on a week to write), the top set
  // as liftedOf says it, then the gap as one word in its colour: "+1.5" amber over, "−1" blue under, a green check on it,
  // nothing when nothing was written to compare with. "Missed" / "Skipped" say themselves.
  function liftedC(L, o) {
    var c = E('div', { class: 'dp-c-lift' + (o.prev ? ' is-prev' : '') + (L ? '' : ' is-none') });
    if (L) {
      var missed = L.top == null, gp = L.gapN, w = missed ? '' : gapWord(gp);
      var t = E('span', { class: 'dp-lifted t-' + (missed ? 'missed' : gapTone(gp)) });
      if (!missed) t.appendChild(E('span', { class: 'dp-lk' }, o.prev ? 'Week ' + o.prev : 'Lifted'));
      t.appendChild(E('span', { class: 'dp-lv' }, L.text));
      // the verdict as a word (15 Dec, third pass: the same words as the Block's Lifted column)
      var vd = verdictOf(L, null);
      if (vd && vd.word && !missed) t.appendChild(E('span', { class: 'dp-verdict t-' + vd.tone, 'aria-hidden': 'true' }, vd.word));
      var off = gp != null && Math.abs(gp) >= 0.5;
      t.appendChild(E('span', { class: 'dk-nil' }, (o.prev ? ', lifted in week ' + o.prev : '') + (off ? ', ' + (gp > 0 ? n2(gp) + ' RPE over' : n2(-gp) + ' RPE under') + ' what ' + (o.prev ? 'was' : 'you') + ' wrote' : gp != null && !missed ? ', on the RPE written' : '')));
      tip(c, o.prev ? 'Week ' + o.prev + ', the same line: ' + L.text + (off ? ' (' + (gp > 0 ? '+' : '−') + n2(Math.abs(gp)) + ' RPE on what was written)' : '') : missed ? L.text : off ? 'Their top set ' + (gp > 0 ? '+' + n2(gp) + ' RPE over' : '−' + n2(-gp) + ' RPE under') + ' what you wrote' : gp != null ? 'Lifted on the RPE you wrote' : 'Lifted');
      c.appendChild(t);
    }
    if (o.extras) c.appendChild(E('span', { class: 'dp-extra' }, (L ? '' : 'Lifted ') + '+' + o.extras + ' extra'));
    return c;
  }
  // A circle a set, right after the effort, as Train draws its sets (setTone; desk.css colours them): in a week that's
  // been lifted in, on every line, so a set still to come is a hollow ring.
  function setsEl(ln) {
    var c = E('div', { class: 'dp-c-sets', 'aria-hidden': 'true' });
    var real = (ln.real || []).filter(function (x) { return x && !x.extra; }), words = [];
    real.forEach(function (st, i) {
      var t = setTone(st, ln.g), o = E('i', { class: 'dp-set t-' + t });
      if (t !== 'todo') o.innerHTML = IC.check;
      c.appendChild(o);
      words.push('Set ' + (i + 1) + ': ' + (st.completed ? (Number(st.weight) > 0 ? showKg(Number(st.weight)) + ' × ' : '') + (Number(st.reps) || 0) + (st.actualRpe != null && st.actualRpe !== '' ? ' @' + n2(st.actualRpe) : '') : st.skipped ? 'skipped' : st.missed ? 'missed' : 'to come'));
    });
    c.setAttribute('data-n', String(real.length));
    if (words.length) tip(c, words.join(' · '));
    return c;
  }
  // The cue: one line under the exercise, typed in place; their note from the day beside it.
  function cueEl(aid, wi, d, x) {
    var row = E('div', { class: 'dp-cue' });
    row.appendChild(E('span', { class: 'dp-cue-k' }, 'Cue'));
    if (x.note || !x.athleteNote) {
      var inp = E('input', { type: 'text', class: 'dp-note', maxlength: '300', spellcheck: 'true', placeholder: 'One line for ' + first((athleteOf(aid) || {}).name) + ', like Drive hard out of the hole', 'aria-label': 'Cue for ' + x.title, 'data-k': wi + ':' + x.key + '::note' });
      inp.value = x.note;
      var orig = x.note;
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); inp.value = orig; inp.blur(); } });
      var saveNote = function () {
        if (S.busy || !inp.isConnected) return true;
        var v = inp.value.trim();
        if (v === orig) return true;
        orig = v;
        run({ t: 'note', wi: wi, di: d.idx, ei: x.idx, exId: x.key, text: v, label: 'Cue on ' + x.title }, { scope: 'ex', ex: x.key });
        return true;
      };
      inp._commit = saveNote;
      inp.addEventListener('blur', saveNote);
      row.appendChild(inp);
    }
    if (x.athleteNote) { var an = E('span', { class: 'dp-an' }, '“' + x.athleteNote + '”'); tip(an, 'Their note from the day'); row.appendChild(an); }
    return row;
  }
  function editNote(aid, wi, di, ei) {
    var prog = progOf(aid), ex = prog.weeks[wi].days[di].exercises[ei];
    var blk = S.root && S.root.querySelector('.dp-ex[data-ex="' + cssEsc(String(ex.id)) + '"]');
    if (!blk) return;
    var n = blk.querySelector('input.dp-note');
    if (!n) {
      var x = model(prog.weeks, wi, envFor(prog, aid)).days[di].exercises[ei];
      var cue = cueEl(aid, wi, { idx: di }, Object.assign({}, x, { note: '', athleteNote: '' }));
      blk.appendChild(cue);
      var ac = blk.querySelector('.dp-addcue'); if (ac) ac.remove();
      n = blk.querySelector('input.dp-note');
      if (n && !reduced() && cue.animate) cue.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    }
    if (n) n.focus();
  }
  function addExBtn(ctx) {
    var b = E('button', { type: 'button', class: 'dp-addex', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-k': (ctx.team ? 't' + ctx.wi : ctx.wi) + ':add:' + ctx.dayKey });
    b.insertAdjacentHTML('beforeend', IC.plus);
    b.appendChild(E('span', {}, 'Add exercise'));
    b.setAttribute('aria-label', 'Add an exercise to ' + ctx.dayName);
    tip(b, 'Search the lifts and accessories, or type one as you’d write it: Paused squat 3x4 @7');
    hold(b);
    b.addEventListener('click', function (e) { e.stopPropagation(); if (!commitOpen()) return; var live = b.isConnected ? b : document.querySelector('.dp-addex[data-k="' + cssEsc(b.getAttribute('data-k')) + '"]') || b; openPicker(live, ctx); });
    return b;
  }
  function exMenu(aid, wi, di, exId, lineKey, anchor) {
    var prog = progOf(aid), D = prog.weeks[wi].days[di];
    var ei = (D.exercises || []).findIndex(function (e) { return String(e.id) === String(exId); });
    if (ei < 0) return [];
    var ex = D.exercises[ei], m = model(prog.weeks, wi, envFor(prog, aid));
    var X = m.days[di].exercises[ei];
    var base = { wi: wi, di: di, ei: ei, exId: ex.id }, items = [];
    if (X.lock && !X.swapped) {
      var nx = typeof CoachProgram !== 'undefined' && CoachProgram.cpNextWeekMatch ? CoachProgram.cpNextWeekMatch(prog.weeks, wi, di, ex) : null;
      if (nx) items.push({ label: 'Change week ' + wn(prog, nx.wi) + ' instead', run: function () { pickWeek(nx.wi, false); focusExercise(nx.wi, nx.di, nx.ei); } });
    }
    if (!X.lock) {
      items.push({ label: 'Add a set', hint: 'Like the last', run: function () { run(Object.assign({ t: 'addSet', label: 'Add a set to ' + X.title }, base), { scope: 'ex', ex: X.key, focus: 'last' }); } });
      items.push({ label: 'Add a line', hint: 'A back-off', run: function () { run(Object.assign({ t: 'addGroup', label: 'Add a line to ' + X.title }, base), { scope: 'ex', ex: X.key, focus: 'last' }); } });
      if (X.lines.length > 1) X.lines.forEach(function (ln) {
        if (ln.lock) return;
        if (lineKey && ln.key !== lineKey) return;
        items.push({ label: 'Remove ' + roleWord(ln.role).toLowerCase() + ' ' + ln.sets + ' × ' + ln.reps, run: function () { run(Object.assign({ t: 'removeGroup', start: ln.start, sid: ln.sid, label: 'Remove a line of ' + X.title }, base), { scope: 'ex', ex: X.key }); } });
      });
    }
    if (!X.lock && wi > 0) items.push({ label: 'Same as week ' + wn(prog, wi - 1), hint: (mac() ? '⌘' : 'Ctrl ') + 'D', run: function () { sameAsBefore(aid, wi, di, ei); } });
    if (MAIN.indexOf(ex.lift) >= 0 && !X.lock && typeof variantsFor === 'function') items.push({ label: 'Change the variant…', run: function () {
      setTimeout(function () {
        var cur = ex.variant || 'Competition';
        dkPopMenu(anchor, variantsFor(ex.lift).map(function (v) {
          return { label: liftVariantTitle(ex.lift, v), check: v === cur, run: function () { if (v !== cur) run(Object.assign({ t: 'variant', variant: v, label: 'Variant of ' + X.title }, base), { scope: 'ex', ex: X.key }); } };
        }), { alignRight: true });
      }, 0);
    } });
    if (!X.lock && X.lines.length) items.push({ label: 'Set fields…', hint: 'Tempo, pause, bands', run: function () {
      var c = S.root && S.root.querySelector('.dp-ex[data-ex="' + cssEsc(X.key) + '"] .dp-cell.dp-f');
      if (c) c.focus();
    } });
    items.push({ label: X.note ? 'Edit the cue' : 'Add a cue', run: function () { editNote(aid, wi, di, ei); } });
    if (typeof dkBxFocus === 'function') items.push({ label: 'Details', hint: ']', run: function () { _dk.pbInsp = true; document.documentElement.classList.remove('ctx-off'); dkBxFocus({ athleteId: aid, wi: wi, di: di, ei: ei, label: X.full || X.title }); } });
    items.push('-');
    if (ei > 0) items.push({ label: 'Move up', run: function () { run(Object.assign({ t: 'moveEx', dir: -1, label: 'Move ' + X.title }, base), { scope: 'all', flash: X.key }); } });
    if (ei < D.exercises.length - 1) items.push({ label: 'Move down', run: function () { run(Object.assign({ t: 'moveEx', dir: 1, label: 'Move ' + X.title }, base), { scope: 'all', flash: X.key }); } });
    var others = prog.weeks[wi].days.map(function (dd, j) { return { dd: dd, j: j }; }).filter(function (o) { return o.j !== di && !isRest(o.dd); });
    if (others.length && !X.lock) items.push({ label: 'Move to day…', run: function () {
      setTimeout(function () {
        dkPopMenu(anchor, [{ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'Move ' + X.title + ' to') }].concat(others.map(function (o) {
          return { label: o.dd.name || 'Day ' + (o.j + 1), run: function () { var r = run(Object.assign({ t: 'moveExTo', toDi: o.j, toDayId: o.dd.id, toEi: (o.dd.exercises || []).length, label: 'Move ' + X.title + ' to ' + (o.dd.name || 'Day ' + (o.j + 1)) }, base), { scope: 'all', flash: X.key }); if (r && r.ok) say(X.title + ' moved to ' + (o.dd.name || 'Day ' + (o.j + 1)) + '. ' + undoKey() + ' brings it back'); } };
        })), { alignRight: true });
      }, 0);
    } });
    items.push({ label: 'Duplicate', run: function () { run(Object.assign({ t: 'dupEx', label: 'Duplicate ' + X.title }, base), { scope: 'all' }); } });
    items.push('-', { label: 'Remove', danger: true, run: function () {
      if ((ex.sets || []).some(isLogged) && !confirm(X.title + ' has logged sets. Remove it anyway? Undo brings it back.')) return;
      run(Object.assign({ t: 'removeEx', label: 'Remove ' + X.title }, base), { scope: 'all' });
      say(X.title + ' removed. ' + undoKey() + ' brings it back');
    } });
    return items;
  }
  /* ---------- cells ---------- */
  function cssEsc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); }
  // A press on a control while the coach is typing in a cell (or the block's or a day's name, or a cue) keeps the focus
  // there: no blur commits and redraws under the pointer, so the click lands; its handler commits first (commitOpen).
  // always: keep the focus wherever it is (‹ ›).
  function editingEl() { var a = document.activeElement; return a && a._commit && ((S.root && S.root.contains(a)) || (S.head && S.head.contains(a))) ? a : null; }
  function hold(el, always) { el.addEventListener('mousedown', function (e) { if (always || editingEl()) e.preventDefault(); }); return el; }
  // A cell takes focus with its value selected, so typing replaces it (one keystroke for a load); the click that focused
  // it doesn't drop the selection, a second click places the caret.
  function selectOnFocus(inp) {
    var fresh = false;
    inp.addEventListener('focus', function () { fresh = true; try { inp.select(); } catch (e) {} });
    inp.addEventListener('mouseup', function (e) { if (fresh) { e.preventDefault(); fresh = false; } });
    inp.addEventListener('blur', function () { fresh = false; });
  }
  // A cell that doesn't read keeps what was typed and says why in place, under it (D23), as well as in the toast.
  function bad(inp, why) {
    inp.classList.add('is-bad'); inp.setAttribute('aria-invalid', 'true'); tip(inp.parentNode, why); say(why);
    var host = inp.parentNode; if (!host) return;
    var w = host.querySelector('.dp-why');
    if (!w) { w = E('span', { class: 'dp-why', role: 'alert', id: 'dpWhy' + Math.random().toString(36).slice(2, 8) }); host.appendChild(w); }
    w.textContent = why;
    inp.setAttribute('aria-describedby', w.id);
  }
  function unbad(inp) { inp.classList.remove('is-bad'); inp.removeAttribute('aria-invalid'); inp.removeAttribute('aria-describedby'); var w = inp.parentNode && inp.parentNode.querySelector('.dp-why'); if (w) w.remove(); }
  // Focus: the key of the cell the coach is in (or about to land in), kept across every repaint.
  function focusKey() { var a = document.activeElement; return a && S.root && (S.root.contains(a) || (S.head && S.head.contains(a))) && a.getAttribute ? a.getAttribute('data-k') : null; }
  function restoreFocus(key, alt) {
    if (!key || !S.root) return false;
    var t = S.root.querySelector('[data-k="' + cssEsc(key) + '"]') || (S.head && S.head.querySelector('[data-k="' + cssEsc(key) + '"]'));
    if (!t && alt) t = S.root.querySelector(alt);
    if (!t) {
      // The same exercise and column, else the day's Add exercise.
      var p = String(key).split(':');
      if (p.length >= 4) t = S.root.querySelector('.dp-cell[data-ex="' + cssEsc(p[1]) + '"][data-col="' + cssEsc(p[3]) + '"]');
      if (!t && p.length >= 2) { var blk = S.root.querySelector('.dp-ex[data-ex="' + cssEsc(p[1]) + '"]'); var day = blk && blk.closest('.dp-day'); t = day && day.querySelector('.dp-addex'); }
    }
    if (!t) return false;
    t.focus({ preventScroll: false });
    if (t.select && t.classList.contains('dp-cell')) t.select();
    return true;
  }
  // The cell the coach is typing in, committed (before a week or a lifter changes under it). false: it doesn't read.
  function commitOpen() {
    var a = editingEl();
    if (!a) return true;
    return a._commit('nav') !== false;
  }
  /* ---------- D23 (owner, 13 Dec 2026: "block, week, excel type system for both"): the Week sheet keys as the Block's.
     Every value its own cell (Sets · Reps · RPE or % · Load · Notes); ↑ ↓ ← → move between cells (← → once the caret is at
     the edge, or the value is all selected), Shift with them picks a range, ⌘C copies it (tab-separated, for Sheets and
     Excel too), a paste of several cells fills from the cell you're in, Delete clears the picked cells, ⌘D fills the
     range down (one cell: the same as the week before), ⌥↑ ↓ step a value. A range change is one undo. ---------- */
  var WCOLS = ['n', 'r', 'e', 'l', 'f'];
  // The sheet's columns: the Week's five, or the Block's four per week (15 Dec, third pass: 'n@0', 'r@0', … 'l@3').
  function wcl() { return S.view === 'progress' && S.bsCols ? S.bsCols : WCOLS; }
  function wkGrid() {
    var rows = [];
    if (!S.root) return rows;
    S.root.querySelectorAll('.dp-line, .bs-row, input.dp-wline').forEach(function (n) {
      var cells = {};
      if (n.matches('input.dp-wline')) { if (n.closest('.dp-line')) return; cells.n = n; }
      else n.querySelectorAll('input.dp-cell').forEach(function (i) { var c = i.getAttribute('data-col'), w = i.getAttribute('data-wk'); cells[(c === 'w' ? 'n' : c) + (w != null ? '@' + w : '')] = i; });
      if (Object.keys(cells).length) rows.push(cells);
    });
    return rows;
  }
  function wkPos(inp, g) {
    g = g || wkGrid();
    for (var r = 0; r < g.length; r++) for (var c = 0; c < wcl().length; c++) if (g[r][wcl()[c]] === inp) return { r: r, c: c };
    return null;
  }
  function wkCell(g, r, c) { var row = g[r]; if (!row) return null; for (var d = 0; d < wcl().length; d++) { var x = row[wcl()[c + d]] || row[wcl()[c - d]]; if (x) return x; } return null; }
  function wkText(inp) { return inp ? (inp._edit != null && inp.value === inp._rest ? inp._edit : inp.value) : ''; }
  function wkKeyOf(inp) { return inp && inp.getAttribute('data-k'); }
  function wkByKey(k) { return k && S.root ? S.root.querySelector('input.dp-cell[data-k="' + cssEsc(k) + '"]') : null; }
  // The picked range, by the cells' keys (a repaint draws new inputs with the same keys).
  function wkRange(g) {
    var w = S.wsel; if (!w) return null;
    var a = wkPos(wkByKey(w.a), g), b = wkPos(wkByKey(w.b), g);
    if (!a || !b) return null;
    return { r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c) };
  }
  function wkPaint() {
    if (!S.root) return;
    S.root.querySelectorAll('.dp-cell.is-in').forEach(function (i) { i.classList.remove('is-in'); });
    var g = wkGrid(), R = wkRange(g);
    if (!R || (R.r0 === R.r1 && R.c0 === R.c1)) return;
    for (var r = R.r0; r <= R.r1; r++) for (var c = R.c0; c <= R.c1; c++) { var x = g[r] && g[r][wcl()[c]]; if (x) x.classList.add('is-in'); }
  }
  function wkCollapse() { if (S.wsel) { S.wsel = null; wkPaint(); } }
  function wkGo(inp, target, extend, commit) {
    if (!target || target === inp) return;
    var tk = wkKeyOf(target);
    if (extend) S.wsel = { a: (S.wsel && S.wsel.a) || wkKeyOf(inp), b: tk }; else S.wsel = null;
    if (!inp.readOnly && commit && commit('nav', tk) === false) return;
    var t = wkByKey(tk) || target;
    if (t && t.isConnected) { t.focus({ preventScroll: false }); if (t.select) t.select(); }
    wkPaint();
  }
  function wkAllSel(inp) { var n = inp.value.length; return inp.selectionStart === 0 && inp.selectionEnd === n; }
  // A key the sheet takes. → true when it did.
  function wkKey(e, inp, commit) {
    var k = e.key, mod = e.metaKey || e.ctrlKey;
    if (inp.closest('.dp.is-team')) return false;
    if ((k === 'ArrowUp' || k === 'ArrowDown') && !mod && !e.altKey) {
      var g = wkGrid(), p = wkPos(inp, g); if (!p) return false;
      e.preventDefault();
      wkGo(inp, wkCell(g, p.r + (k === 'ArrowUp' ? -1 : 1), p.c), e.shiftKey, commit);
      return true;
    }
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && !mod && !e.altKey) {
      var atEdge = wkAllSel(inp) || (inp.selectionStart === inp.selectionEnd && (k === 'ArrowLeft' ? inp.selectionStart === 0 : inp.selectionEnd === inp.value.length));
      if (!atEdge) return false;
      var g2 = wkGrid(), p2 = wkPos(inp, g2); if (!p2) return false;
      var dc = k === 'ArrowLeft' ? -1 : 1, t = null;
      for (var c = p2.c + dc; c >= 0 && c < wcl().length && !t; c += dc) t = g2[p2.r][wcl()[c]] || null;
      if (!t) return false;
      e.preventDefault();
      wkGo(inp, t, e.shiftKey, commit);
      return true;
    }
    if (k === 'Escape' && S.wsel) { wkCollapse(); return false; }
    if (mod && !e.shiftKey && !e.altKey && (k === 'r' || k === 'R') && S.view === 'progress') { e.preventDefault(); if (commit && commit('nav') === false) return true; bsFill('same'); return true; }
    var g3 = null, R = null;
    var multi = function () { g3 = wkGrid(); R = wkRange(g3); return R && !(R.r0 === R.r1 && R.c0 === R.c1); };
    if ((k === 'Backspace' || k === 'Delete') && !mod && multi()) { e.preventDefault(); wkClear(g3, R); return true; }
    if (mod && !e.shiftKey && !e.altKey && (k === 'd' || k === 'D') && multi()) { e.preventDefault(); wkFillDown(g3, R); return true; }
    if (mod && !e.shiftKey && (k === 'a' || k === 'A') && wkAllSel(inp)) {
      var g4 = wkGrid(); if (!g4.length) return false;
      e.preventDefault();
      var first = wkCell(g4, 0, 0), last = wkCell(g4, g4.length - 1, wcl().length - 1);
      S.wsel = { a: wkKeyOf(first), b: wkKeyOf(last) }; wkPaint();
      return true;
    }
    return false;
  }
  // Values written into cells (one undo for all of them): [{ key, text }]. Lifted cells stay; a cell that doesn't read
  // stops the run there and says which (what was written before it stays written, and undoes as one).
  function wkWrite(list, label, what) {
    var prog = progOf(S.aid);
    if (!prog || !list.length) return;
    dkPbRemember(prog, label);
    S.batch = true;
    var n = 0, kept = 0, stop = null;
    try {
      for (var i = 0; i < list.length; i++) {
        var t = wkByKey(list[i].key);
        if (!t) continue;
        if (t.readOnly) { kept++; continue; }
        if (wkText(t) === list[i].text) continue;
        t.focus({ preventScroll: true });
        t.value = list[i].text;
        var ok = t._commit ? t._commit('batch', null) : true;
        if (ok === false) { stop = { t: wkByKey(list[i].key) || t, text: list[i].text }; break; }
        n++;
      }
    } finally { S.batch = false; }
    if (!n) dropUndo(prog.id); else dkPbPaintUndo();
    if (stop) { if (stop.t && stop.t.isConnected) { stop.t.focus(); } say((n ? what + ' ' + plural(n, 'cell') + ', then stopped at ' : 'Nothing ' + what.toLowerCase() + ': ') + (stop.t ? stop.t.getAttribute('aria-label') : 'a cell') + ' ("' + stop.text + '"). ' + (n ? undoKey() + ' undoes it' : '')); return; }
    wkPaint();
    say(n ? what + ' ' + plural(n, 'cell') + (kept ? ', ' + kept + ' lifted kept' : '') + '. ' + undoKey() + ' undoes it' : kept ? 'Lifted cells stay as they were' : 'Nothing changed');
  }
  function wkClear(g, R) {
    var list = [], keep = 0;
    for (var r = R.r0; r <= R.r1; r++) for (var c = R.c0; c <= R.c1; c++) {
      var x = g[r] && g[r][wcl()[c]]; if (!x) continue;
      if (/^[nr](@|$)/.test(wcl()[c])) { keep++; continue; }   // a line keeps its sets × reps: remove the line instead
      list.push({ key: wkKeyOf(x), text: '' });
    }
    if (!list.length) { say('Sets and reps stay: remove the line to take them out'); return; }
    wkWrite(list, 'Clear', 'Cleared');
  }
  function wkFillDown(g, R) {
    var list = [];
    for (var c = R.c0; c <= R.c1; c++) {
      var top = g[R.r0] && g[R.r0][wcl()[c]]; if (!top) continue;
      var v = wkText(top);
      for (var r = R.r0 + 1; r <= R.r1; r++) { var x = g[r] && g[r][wcl()[c]]; if (x) list.push({ key: wkKeyOf(x), text: v }); }
    }
    if (!list.length) { say('Pick the cells to fill: the top one is copied down'); return; }
    wkWrite(list, 'Fill down', 'Filled');
  }
  // Tab-separated text (a copy from here, Sheets or Excel) pasted from this cell: across the row, then down.
  function wkPaste(inp, text) {
    var grid = typeof tsvParse === 'function' ? tsvParse(text) : String(text).split(/\r?\n/).map(function (l) { return l.split('\t'); });
    while (grid.length && grid[grid.length - 1].every(function (v) { return !String(v || '').trim(); })) grid.pop();
    var g = wkGrid(), p = wkPos(inp, g);
    if (!p || !grid.length) return;
    var list = [], left = 0;
    for (var i = 0; i < grid.length; i++) for (var j = 0; j < grid[i].length; j++) {
      var x = g[p.r + i] && g[p.r + i][wcl()[p.c + j]];
      if (!x) { if (String(grid[i][j] || '').trim()) left++; continue; }
      list.push({ key: wkKeyOf(x), text: String(grid[i][j] == null ? '' : grid[i][j]).trim() });
    }
    var last = list.length ? list[list.length - 1].key : null;
    S.wsel = last ? { a: wkKeyOf(inp), b: last } : null;
    if (!list.length) { say(S.view === 'progress' ? 'The paste falls outside the block: add exercises or weeks first' : 'The paste falls outside the week: add lines or exercises first'); return; }
    wkWrite(list, 'Paste', 'Pasted');
    if (left) say('Pasted what fits; ' + plural(left, 'cell') + ' outside the week left out');
  }
  function wkCopyText(g, R) {
    var out = [];
    for (var r = R.r0; r <= R.r1; r++) { var line = []; for (var c = R.c0; c <= R.c1; c++) line.push(wkText(g[r] && g[r][wcl()[c]])); out.push(line.join('\t')); }
    return out.join('\n');
  }
  // 17 Dec: a Week row in focus (or its note being written) shows its whole note, the notes cell growing downward over
  // the row below for as long as the row has the focus
  function noteFull(root) {
    var paint = function (line) {
      root.querySelectorAll('.dp-note-full').forEach(function (n) { if (!line || !line.contains(n)) n.remove(); });
      if (!line) return;
      var f = line.querySelector('input.dp-cell.dp-f'); if (!f) return;
      var cell = f.parentElement, over = f.scrollWidth > f.clientWidth + 1;
      var box = cell.querySelector('.dp-note-full');
      if (!over || !f.value) { if (box) box.remove(); return; }
      if (!box) { box = E('div', { class: 'dp-note-full', 'aria-hidden': 'true' }); cell.appendChild(box); }
      box.textContent = f.value;
    };
    root.addEventListener('focusin', function (e) { paint(e.target.closest && e.target.closest('.dp-line')); });
    root.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('input.dp-f')) paint(e.target.closest('.dp-line')); });
    root.addEventListener('focusout', function () { setTimeout(function () { var a = document.activeElement; paint(a && root.contains(a) && a.closest ? a.closest('.dp-line') : null); }, 0); });
  }
  function wkWireRoot(root) {
    if (!root || root._wkWired) return;
    root._wkWired = true;
    noteFull(root);
    root.addEventListener('copy', function (e) {
      var g = wkGrid(), R = wkRange(g);
      if (!R || (R.r0 === R.r1 && R.c0 === R.c1) || !e.clipboardData || !e.target.closest || !e.target.closest('.dp-cell')) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', wkCopyText(g, R));
      say('Copied ' + plural((R.r1 - R.r0 + 1) * (R.c1 - R.c0 + 1), 'cell') + ': paste them here or into a sheet');
    });
    root.addEventListener('paste', function (e) {
      var t = e.target;
      if (!t || !t.matches || !t.matches('input.dp-cell') || t.closest('.dp.is-team') || !e.clipboardData) return;
      var tx = e.clipboardData.getData('text/plain') || '';
      if (!/[\t\n]/.test(tx.replace(/\s+$/, ''))) return;   // one value: the box takes it as typed
      e.preventDefault();
      wkPaste(t, tx);
    });
    // A cell entered by a click has its value selected, so typing replaces it (P3 review #8: "90" typed into 82.5 made 9082.5);
    // a second click inside a cell already being edited places the caret as usual.
    root.addEventListener('mousedown', function (e) {
      var t = e.target.closest && e.target.closest('input.dp-cell');
      if (t && document.activeElement !== t && !e.shiftKey && !t.readOnly) t._selNext = true;
    }, true);
    root.addEventListener('mouseup', function (e) {
      var t = e.target.closest && e.target.closest('input.dp-cell');
      if (t && t._selNext) { t._selNext = false; e.preventDefault(); try { t.select(); } catch (er) {} }
    });
    root.addEventListener('mousedown', function (e) {
      var t = e.target.closest && e.target.closest('input.dp-cell');
      if (!t || t.closest('.dp.is-team')) return;
      var a = document.activeElement;
      if (e.shiftKey && a && a.matches && a.matches('input.dp-cell') && a !== t) { e.preventDefault(); S.wsel = { a: (S.wsel && S.wsel.a) || wkKeyOf(a), b: wkKeyOf(t) }; wkPaint(); }
      else if (S.wsel) wkCollapse();
    });
  }
  function isLastLine(x, ln) { return !!ln && x.lines.length && x.lines[x.lines.length - 1].key === ln.key; }
  function wireLine(inp, aid, wi, d, x, ln) {
    var col = inp.getAttribute('data-col');
    var focusVal = null, escOnce = false, saidLock = false;
    inp.addEventListener('focus', function () {
      escOnce = false; saidLock = false;
      if (!inp.readOnly && inp._edit != null && inp.value === inp._rest) inp.value = inp._edit;
      focusVal = inp.value;
      if (typeof dkBxFocus === 'function') { try { dkBxFocus({ athleteId: aid, wi: wi, di: d.idx, ei: x.idx, label: x.full || x.title }); } catch (e) {} }
    });
    // Guarded three ways: S.busy (a redraw in progress), isConnected (the cell was redrawn away), and _committing (a
    // nested blur, as WebKit can fire one when focus moves inside a blur handler).
    var commit = function (why, want) {
      if (S.busy || !inp.isConnected || inp.readOnly || inp._committing) return true;
      if (inp.value === focusVal) { inp.classList.remove('is-bad'); inp.removeAttribute('aria-invalid'); return true; }
      inp._committing = true;
      try { return commitNow(why, want); } finally { inp._committing = false; }
    };
    var commitNow = function (why, want) {
      var op, plan = null, ctx2 = null;
      if (col === 'w') {
        var prog = progOf(aid), ex = prog && prog.weeks[wi] && prog.weeks[wi].days[d.idx] && prog.weeks[wi].days[d.idx].exercises[x.idx];
        if (!ex) return true;
        var parsed = inp.value.trim() ? gridParseCell(inp.value.trim(), aid, ex.lift, prog) : [];
        if (parsed == null) { bad(inp, gridCellProblem(inp.value.trim(), aid, ex.lift, prog) || 'Each part needs sets x reps, like 3x5 @8 or 1x3 180, 3x5 75%'); return false; }
        if (inp.value.trim()) gridCheckSay(inp, inp.value.trim(), aid, ex.lift, prog);
        op = { t: 'sets', wi: wi, di: d.idx, ei: x.idx, exId: x.key, sets: parsed, label: x.title + ', week ' + d.weekN };
      } else {
        var prog2 = progOf(aid);
        ctx2 = { unit: unitTag(), toKg: function (v) { return displayToKg(v); }, maxKg: isMain(x.lift) ? programMaxKg(prog2, aid, x.lift) : 0, main: isMain(x.lift), cols: programSetFields(prog2).cols };
        plan = col === 'e' ? planEffort(ln, inp.value, ctx2) : planCell(ln, col, inp.value, ctx2);
        if (plan.error) { bad(inp, plan.error); return false; }
        if (plan.none) { inp.classList.remove('is-bad'); focusVal = inp.value; return true; }
        op = { t: plan.t, wi: wi, di: d.idx, ei: x.idx, exId: x.key, start: ln.start, sid: ln.sid, patch: plan.patch, to: plan.to, label: x.title + ', week ' + d.weekN };
        // A load over what that lift could plausibly be (loadSanity): ask "Did you mean …?" before it saves.
        if (col === 'l' && plan.patch && num(plan.patch.weight) > 0 && typeof loadSanity === 'function') {
          var chk = loadSanity({ kg: num(plan.patch.weight), main: isMain(x.lift), maxKg: ctx2.maxKg, prevKg: num(ln.g && ln.g.weight), typed: inp.value, unit: unitTag() });
          if (chk) {
            var back = focusVal, sop = op;
            inp.value = back; unbad(inp);
            askLoadSanity(chk, unitTag()).then(function (kg) {
              if (kg == null) return;
              var f = kg / num(sop.patch.weight);
              sop.patch = Object.assign({}, sop.patch, { weight: kg }, num(sop.patch.weightHi) > 0 ? { weightHi: Math.round(num(sop.patch.weightHi) * f / 2.5) * 2.5 } : {});
              run(sop, { scope: 'ex', ex: x.key });
            });
            return true;
          }
        }
      }
      unbad(inp);
      focusVal = inp.value;
      var r = run(op, { scope: col === 'w' ? 'all' : 'ex', ex: x.key, want: want });
      if (r && r.ok && plan && plan.moved) say('Load ' + showKg(plan.moved.from) + ' → ' + showKg(plan.moved.to) + ' ' + unitTag() + ' for the new effort. ⌘Z undoes it');
      else if (r && r.ok && plan && plan.dropped) say(plan.dropped + ' gave way to the load you typed. ⌘Z brings it back');
      return !!(r && r.ok);
    };
    inp._commit = commit;
    inp.addEventListener('input', function () { if (inp.classList.contains('is-bad')) unbad(inp); });
    inp.addEventListener('blur', function (e) {
      if (S.busy || !inp.isConnected) return;
      var rt = e.relatedTarget, want = rt && rt.getAttribute ? rt.getAttribute('data-k') : null;
      var ok = commit('blur', want);
      if (ok && !inp.isConnected) return;
      if (inp.isConnected && !inp.classList.contains('is-bad') && inp._rest != null && inp.value === inp._edit) inp.value = inp._rest;
    });
    inp.addEventListener('keydown', function (e) {
      var mod = e.metaKey || e.ctrlKey;
      if (wkKey(e, inp, commit)) return;
      // A lifted (or swapped) line is read-only: a key that would type or paste says why, once a visit, not nothing.
      if (inp.readOnly && (mod ? /^[vx]$/i.test(e.key) : !e.altKey && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete'))) {
        e.preventDefault();
        if (!saidLock) { saidLock = true; say(x.swapped ? x.swap + ' that day: what you wrote stays as it was' : 'Lifted already: change a week that is still to come.'); }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        // Enter on the last cell of an exercise (its last line's notes) adds a set below; anywhere else it saves and moves
        // down the column (Shift: up).
        if (!e.shiftKey && col === 'f' && isLastLine(x, ln) && !x.lock && !inp.readOnly) {
          if (commit('enter', null) === false) return;
          run({ t: 'addGroup', wi: wi, di: d.idx, ei: x.idx, exId: x.key, label: 'Add a set to ' + x.title }, { scope: 'ex', ex: x.key, focus: 'last' });
          return;
        }
        var target = neighbour(inp, e.shiftKey ? -1 : 1);
        if (inp.readOnly) { if (target) { target.focus(); if (target.select) target.select(); } return; }
        var key = target ? target.getAttribute('data-k') : null;
        if (commit('enter', key) === false) return;
        if (inp.isConnected) { if (target && target.isConnected) { target.focus(); if (target.select) target.select(); } }
        else if (key) restoreFocus(key);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (!escOnce && inp.value !== focusVal) { inp.value = focusVal; inp.classList.remove('is-bad'); escOnce = true; inp.select(); return; }
        if (inp.value !== focusVal) inp.value = focusVal;
        inp.blur();
        return;
      }
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !mod && col !== 'f' && col !== 'w' && !inp.readOnly) {   // ⌥↑ ↓: a step (↑ ↓ move between cells)
        var so = { unit: unitTag(), rir: ln && ln.effort.rir, est: ln && ln.load.est, show: showKg };
        var nv = col === 'e' ? stepEffort(inp.value, e.key === 'ArrowUp' ? 1 : -1, so) : stepCell(col, inp.value, e.key === 'ArrowUp' ? 1 : -1, so);
        if (nv != null) { e.preventDefault(); inp.value = nv; inp.select(); }
        return;
      }
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        var blk = inp.closest('.dp-ex'), m = blk && blk.querySelector('.dp-more');
        if (m) m.click();
        return;
      }
      if (mod && (e.key === 'z' || e.key === 'Z') && inp.value === focusVal) { e.preventDefault(); inp.blur(); if (e.shiftKey) { if (typeof dkPbRedo === 'function') dkPbRedo(); } else dkPbUndo(); return; }
      if (e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'y' || e.key === 'Y') && !mac() && inp.value === focusVal) { e.preventDefault(); inp.blur(); if (typeof dkPbRedo === 'function') dkPbRedo(); return; }
      if (mod && !e.shiftKey && (e.key === 'd' || e.key === 'D') && !x.lock) { e.preventDefault(); if (commit('nav') !== false) sameAsBefore(aid, wi, d.idx, x.idx); }
    });
  }
  // The same column one line down (or up); past the day's last line, its Add exercise.
  function neighbour(inp, dir) {
    if (inp.closest('.bs')) { var g0 = wkGrid(), p0 = wkPos(inp, g0); return p0 && g0[p0.r + dir] ? g0[p0.r + dir][wcl()[p0.c]] || null : null; }
    var col = inp.getAttribute('data-col'), day = inp.closest('.dp-day');
    if (!day) return null;
    var all = Array.prototype.slice.call(day.querySelectorAll(col && col !== 'w' ? '.dp-cell[data-col="' + col + '"], .dp-cell.dp-wline, .dp-addex' : '.dp-cell, .dp-addex'));
    var i = all.indexOf(inp);
    return all[i + dir] || null;
  }
  function sameAsBefore(aid, wi, di, ei) {
    var prog = progOf(aid), ex = prog.weeks[wi].days[di].exercises[ei];
    if (wi === 0) { say('Week ' + wn(prog, 0) + ' is the first week'); return; }
    var pd = prog.weeks[wi - 1].days[di], at = pd && typeof _dkPbMatch === 'function' ? _dkPbMatch(pd, ex, ei) : -1;
    if (at < 0) { say('Not in week ' + wn(prog, wi - 1)); return; }
    var prev = pd.exercises[at];
    var text = gridCellText({ sets: prev.sets.filter(function (s) { return !s.extra; }).map(function (s) { return Object.assign({}, s, { weight: planWeight(s), reps: s.plannedReps || s.reps }); }) });
    var sets = gridParseCell(text, aid, ex.lift, prog);
    if (!sets) return;
    run({ t: 'sets', wi: wi, di: di, ei: ei, exId: ex.id, sets: sets, label: 'Same as week ' + wn(prog, wi - 1) }, { scope: 'ex', ex: String(ex.id) });
  }

  /* ---------- one edit path ---------- */
  // apply(op): resolve on the live Store by ids, guard, one undo entry, the change (the app.js block loops), save,
  // repaint what changed, the focus where the coach is going. → { ok, why }
  function run(op, o) {
    o = o || {};
    var aid = S.aid, prog = progOf(aid);
    if (!prog) return { ok: false, why: 'stale' };
    var why = refuse(prog.weeks, op);
    if (why) {
      say(why === 'logged' ? (op.t === 'moveExTo' ? 'Lifted: it stays on the day it was lifted' : 'Lifted: what they did stays as it was') : why === 'swapped' ? 'Swapped that day: what you wrote stays' : why === 'only' ? 'An exercise keeps one line of sets: remove the exercise instead' : why === 'rest' ? 'A rest day takes no exercises: make it a training day first' : 'That changed while you were typing. Here it is now');
      if (why === 'stale') afterEdit({ scope: 'all' });
      return { ok: false, why: why };
    }
    if (!S.batch) dkPbRemember(prog, op.label || 'Edit');   // a range write (wkWrite) took one entry for all its cells
    var ok = false;
    Store.update(function (s) { var p = (s.programs || []).find(function (x) { return x.id === prog.id; }); if (p) ok = mutate(p.weeks, Object.assign({ claim: true }, op)); });
    if (!ok) { if (!S.batch) dropUndo(prog.id); return { ok: false, why: 'same' }; }
    persistProgram(prog.id);
    afterEdit(o);
    return { ok: true };
  }
  function dropUndo(id) { var st = _dk.pbUndo || []; if (st.length && st[st.length - 1].id === id) st.pop(); if (typeof dkPbPaintUndo === 'function') dkPbPaintUndo(); }
  // A block that just arrived: it slides in (a new set, a new exercise, a moved one); none with reduced motion.
  function arrive(el, from) {
    if (!el || reduced() || !el.animate) return;
    el.animate([{ opacity: 0, transform: 'translateY(' + (from || -6) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  }
  // After an edit: the exercise (or the week) drawn again, its day's head and chip, the strip, the head's crimson and
  // undo, the list, the edit marks, the preview.
  function afterEdit(o) {
    o = o || {};
    var prog = progOf(S.aid);
    if (!prog || !S.root) return;
    setTimeout(bsPickState, 0);
    var want = o.want || focusKey();
    var env = envFor(prog, S.aid);
    if (o.scope === 'ex' && o.ex && S.view === 'progress' && bsPatch(prog, env, o.ex, want)) { /* the Block: that exercise's rows only */ }
    else if (o.scope === 'ex' && o.ex && S.view !== 'progress') {
      var old = S.root.querySelector('.dp-ex[data-ex="' + cssEsc(o.ex) + '"]');
      var m = model(prog.weeks, S.wi, env);
      var dd = null, xx = null;
      m.days.forEach(function (d) { d.exercises.forEach(function (x) { if (x.key === o.ex) { dd = d; xx = x; } }); });
      if (old && dd && xx) {
        var before = old.querySelectorAll('.dp-line').length;
        S.busy = true;
        try {
          dd.weekN = wn(prog, S.wi);
          var nb = exEl(prog, S.aid, S.wi, dd, xx, env);
          old.replaceWith(nb);
          refreshDay(prog, dd, m);
        } finally { S.busy = false; }
        if (o.focus === 'last') {
          var rows = nb.querySelectorAll('.dp-line');
          var lr = rows[rows.length - 1];
          if (rows.length > before) arrive(lr);
          else if (lr && !reduced()) { var cnt = lr.querySelector('.dp-cell.dp-n'); if (cnt && cnt.animate) cnt.animate([{ backgroundColor: 'color-mix(in srgb, var(--dh) 30%, transparent)' }, { backgroundColor: 'transparent' }], { duration: 600, easing: 'ease-out' }); }
          var c = lr && lr.querySelector('.dp-cell.dp-n');
          if (c) { c.focus(); c.select(); }
        } else if (want) restoreFocus(want);
      } else fill(S.root);
    } else if (o.scope !== 'head') fill(S.root);
    if (o.enter) arrive(S.root.querySelector('.dp-ex[data-ex="' + cssEsc(o.enter) + '"]'), -8);
    if (o.flash) arrive(S.root.querySelector('.dp-ex[data-ex="' + cssEsc(o.flash) + '"]'), 6);
    remember(prog);
    repaintHead();
    var l = document.getElementById('dkPbList'); if (l && typeof dkPaintPbRows === 'function') dkPaintPbRows(l);
    if (typeof dkPbMarkEdited === 'function') dkPbMarkEdited();
    if (_dk.pbInfo && typeof dkCtxReady === 'function' && dkCtxReady() && typeof dkPaintInspector === 'function') dkPaintInspector();
    if (o.want && o.scope !== 'ex') restoreFocus(o.want);
    if (S.pv) paintPreview();
  }
  // An exercise changed: its day's head (status, size, length), its chip and the strip say so too.
  function refreshDay(prog, dd, m) {
    var card = S.root.querySelector('.dp-day[data-di="' + dd.idx + '"]');
    if (card) {
      var hd = card.querySelector('.dp-day-head');
      var bd = hd && hd.querySelector('.dp-badge'); if (bd) bd.replaceWith(badgeEl(dd.sum));
      var sm = hd && hd.querySelector('.dp-day-sum'); if (sm && dd.sum.sets) sm.replaceWith(sumEl(dd.sum, S.aid));
    }
    refreshSum();
  }
  function pickWeek(wi, focusTab) {
    var prog = progOf(S.aid);
    if (!prog || !commitOpen()) return;
    closePop();
    setWeek(prog, wi);
    if (_dk.pbInfo && _dk.pbInfo.wi !== wi) { _dk.pbInfo = null; if (typeof dkSyncCtx === 'function') dkSyncCtx(); }
    if (S.root) fill(S.root);
    repaintHead();
    if (focusTab) { var t = (S.head && S.head.querySelector('.dp-wk.is-sel')) || (S.root && S.root.querySelector('.dp-bs-wk.is-sel')); if (t) t.focus({ preventScroll: true }); }
    // A short fade on a week picked with the pointer; none from the keys (a move made over and over), none with reduced motion.
    if (!S.keyPick && !reduced() && S.root) { var wk = S.root.querySelector('.dp-week, .dk-pg'); if (wk && wk.animate) wk.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }); }
    S.keyPick = false;
  }
  function focusExercise(wi, di, ei) {
    var prog = progOf(S.aid);
    if (!prog || !S.root) return;
    if (S.wi !== wi) pickWeek(wi, false);
    var ex = prog.weeks[wi] && prog.weeks[wi].days[di] && prog.weeks[wi].days[di].exercises[ei];
    var blk = ex && S.root.querySelector('.dp-ex[data-ex="' + cssEsc(String(ex.id)) + '"]');
    if (!blk) return;
    blk.scrollIntoView({ block: 'center' });
    var c = blk.querySelector('.dp-cell:not([readonly])') || blk.querySelector('.dp-cell');
    if (c) { c.focus({ preventScroll: true }); if (c.select) c.select(); }
  }

  /* ====================================================================================================
     THE BLOCK AS A SHEET (20 Nov 2026). The Block view is where a block is written: one row per exercise, one column per
     week, each cell the line as a coach writes it ("1x3 @8, 3x3 -10%"), read by app.js gridReadCell (a cell it isn't sure
     of doesn't save, and the reason shows under the sheet), what was lifted under it. Keys as a spreadsheet's: the arrows,
     Enter or typing to write, Tab, Esc, Delete, Shift for a range, ⌘C / ⌘V with Sheets and Excel, ⌘R fills right. A range
     moves on a step a week, fills right or deloads. Every write is one undo (dkPbRemember) through mutate, as the Week's.
     ==================================================================================================== */
  function bgSteps() { var lbs = unitTag() === 'lbs'; return [['kg1', '+' + (lbs ? '5 lbs' : '2.5 kg') + ' a week'], ['kg2', '+' + (lbs ? '10 lbs' : '5 kg') + ' a week'], ['pct', '+2.5% a week'], ['rpe', '+0.5 RPE a week']]; }
  function bgLocked(ex) { return !!ex && (!!swapOf(ex) || (ex.sets || []).some(isLogged)); }
  function bgExAt(prog, row, c) { var D = prog.weeks[c] && prog.weeks[c].days[row.di], i = row.at[c]; return D && i >= 0 ? D.exercises[i] || null : null; }
  function bgText(ex) { return ex && typeof gridCellText === 'function' ? gridCellText({ sets: (ex.sets || []).filter(function (s) { return !s.extra; }) }) : ''; }
  function bgMaxOf(prog, lift) { return isMain(lift) && typeof programMaxKg === 'function' ? programMaxKg(prog, S.aid, lift) : 0; }
  function bgMsg(text, bad) {
    var st = S.root && S.root.querySelector('.bg-status');
    if (!st) { if (text) say(text); return; }
    S.bg.msg = text ? { text: text, bad: !!bad } : null;
    st.classList.toggle('is-bad', !!(text && bad));
    st.textContent = text || 'Write like a sheet: 3x5 @8 · 1x3 @8, 3x3 -10% · 4x6 75% · 3x8 2RIR · tempo 3-1-0 · Bar: SSB. Paste from Sheets, ⌘C copies, ⌘R fills right.';
  }

  /* ====================================================================================================
     THE BLOCK AS A SHEET (15 Dec, third pass; the owner: the Week sheet "looks pretty good", the Block "still looks shit and
     very hard to use or understand"). The Week sheet repeated across the weeks, as a coach lays a block out in a
     spreadsheet: a row per set line (the Week's own rows: top set, back-off…), a frozen Exercise column, then a group of
     columns a week (Sets · Reps · RPE or % · Load; Lifted beside a week already trained). One value a cell, the Week's own
     inputs, parsers and keys (cellIn, wireLine, planCell, wkGrid over every week's columns: arrows, Tab, Enter, type to
     edit, Shift to pick a range, ⌘C / paste, ⌘D fill down, ⌘R fill right, ⌫ clear, ⌘Z). A line a week doesn't have is an
     empty cell that writes it (from the same line in the nearest week). A line's notes (tempo, pause, bands, the coach's
     own columns) are a mark in its Load cell: hover says them, a click opens that week on the line.
     ==================================================================================================== */
  var BS_F = ['n', 'r', 'e', 'l'];
  function bsLiftedOn() { try { return localStorage.getItem('powa-bs-lifted') !== 'off'; } catch (e) { return true; } }
  // What was lifted on a line, in the words a coach uses: As written · Harder +0.5 · Easier −1 · Load changed · Part done ·
  // Missed. → { text, word, tone } | null
  function verdictOf(L, g) {
    if (!L) return null;
    if (L.top == null) return { text: '', word: L.text || 'Missed', tone: 'missed' };
    var gp = L.gapN, tn = gapTone(gp), w = Number(L.top.weight) || 0, gw = Number(planWeightOf(g)) || Number(g && g.weight) || 0;
    var part = /\bof\b/.test(L.text || '');
    var word = part ? 'Part done' : tn === 'over' || tn === 'half' ? 'Harder +' + n2(gp) : tn === 'under' ? 'Easier −' + n2(-gp) : w && gw && Math.abs(w - gw) >= 0.05 ? 'Load changed' : 'As written';
    var tone = part ? 'part' : tn === 'over' || tn === 'half' ? 'over' : tn === 'under' ? 'under' : /changed/.test(word) ? 'changed' : 'ok';
    return { text: L.text, word: word, tone: tone };
  }
  function bsX(ms, c, row) {
    if (row.at[c] < 0) return null;
    var D = (ms[c].days || []).find(function (d) { return d.idx === row.di; });
    return D ? D.exercises.find(function (x) { return x.idx === row.at[c]; }) || null : null;
  }
  function bsSheet(prog, aid, env, o) {
    o = o || {}; var ro = !!o.ro;
    var weeks = prog.weeks, br = blockRows(weeks), n = weeks.length;
    var ms = weeks.map(function (W, c) { return model(weeks, c, env); });
    var showL = bsLiftedOn(), trained = weeks.map(function (W) { return weekSets(W).some(isLogged); });
    var withL = function (c) { return showL && trained[c]; };
    if (!ro) { S.bsCols = []; weeks.forEach(function (W, c) { BS_F.forEach(function (f) { S.bsCols.push(f + '@' + c); }); }); }
    var sm = stripModel(weeks, { today: env.today, starts: env.starts, nowIdx: env.nowIdx });
    var wrap = E('div', { class: 'bs' + (showL ? ' has-lifted' : '') + (ro ? ' is-ro' : '') });
    var anyEx = weeks.some(function (W) { return (W.days || []).some(function (D) { return (D.exercises || []).length; }); });
    if (!ro && !anyEx) wrap.appendChild(bsStart(prog, aid));
    if (!ro) { S.vbar = bsBar(prog, aid, showL, trained.some(Boolean)); S.vbarFor = 'progress'; }
    var scroll = E('div', { class: 'bs-scroll' });
    var t = E('table', { class: 'bs-t', role: 'grid', 'aria-label': (prog.name || 'The block') + ': every week, line by line' });
    var cg = E('colgroup');
    cg.appendChild(E('col', { class: 'bs-col-ex' }));
    weeks.forEach(function (W, c) { BS_F.forEach(function (f) { cg.appendChild(E('col', { class: 'bs-col-' + f })); }); if (withL(c)) cg.appendChild(E('col', { class: 'bs-col-lift' })); });
    cg.appendChild(E('col', { class: 'bs-col-add' }));
    t.appendChild(cg);
    var h1 = E('tr', { class: 'bs-h1' }), h2 = E('tr', { class: 'bs-h2' });
    h1.appendChild(E('th', { class: 'bs-corner', rowspan: '2', scope: 'col' }, 'Exercise'));
    var total = 1;
    weeks.forEach(function (W, c) {
      var tl = sm.tiles[c], span = 4 + (withL(c) ? 1 : 0);
      total += span;
      var th = E('th', { class: 'bs-wk' + (tl.now ? ' is-now' : '') + (c === S.wi ? ' is-on' : ''), colspan: String(span), scope: 'colgroup', 'data-c': String(c) });
      var b = E('button', { type: 'button', class: 'bs-wk-n' }, 'Week ' + tl.n);
      tip(b, 'Week ' + tl.n + ', day by day');
      if (!ro) b.addEventListener('click', function () { if (!commitOpen()) return; setWeek(prog, c); deskSetPbView('sessions'); loadProgram(); });
      else b.disabled = true;
      th.appendChild(b);
      var st = tl.draft ? 'Draft' : tl.now ? 'Now' : '';
      if (tl.start) th.appendChild(E('span', { class: 'bs-wk-d' }, fmtMd(tl.start)));
      if (st) th.appendChild(E('span', { class: 'bs-wk-s' + (tl.now ? ' is-now' : '') }, st));
      h1.appendChild(th);
      [['n', 'Sets'], ['r', 'Reps'], ['e', 'RPE or %'], ['l', 'Load']].forEach(function (x) { h2.appendChild(E('th', { class: 'bs-sub c-' + x[0], scope: 'col' }, x[1])); });
      if (withL(c)) { var lh = E('th', { class: 'bs-sub c-lift', scope: 'col' }, 'Lifted'); if (S.going) lh.title = S.going; h2.appendChild(lh); }
    });
    var addTh = E('th', { class: 'bs-addwk', rowspan: '2', scope: 'col' });
    var addB = E('button', { type: 'button', class: 'bs-addwk-btn', 'aria-label': 'Add a week', html: IC.plus });
    tip(addB, 'Add a week, written from the last one');
    addB.addEventListener('click', function () { if (commitOpen()) addWeek(aid, true); });
    if (!ro) addTh.appendChild(addB);
    h1.appendChild(addTh);
    total += 1;
    t.appendChild(E('thead', {}, h1, h2));
    var tb = E('tbody');
    br.days.forEach(function (d) {
      var dr = E('tr', { class: 'bs-day' + (d.rest ? ' is-rest' : '') });
      var dh = E('th', { colspan: String(total), scope: 'rowgroup' });
      var di = E('div', { class: 'bs-day-in' });
      di.appendChild(E('span', { class: 'bs-day-n' }, d.rest ? 'Rest' : d.name));
      if (d.rest) di.appendChild(E('span', { class: 'bs-day-r' }, 'No training. Recovery is part of the plan.'));
      else if (!ro) di.appendChild(bgAddEx(prog, aid, d, env));
      dh.appendChild(di); dr.appendChild(dh); tb.appendChild(dr);
      d.rows.forEach(function (row) {
        var nL = 1;
        weeks.forEach(function (W, c) { var X = bsX(ms, c, row); if (X) nL = Math.max(nL, X.lines.length); });
        for (var li = 0; li < nL; li++) tb.appendChild(bsRow(prog, aid, env, ms, row, li, nL, withL, ro));
      });
    });
    var fr = E('tr', { class: 'bs-day bs-foot' }), fh = E('th', { colspan: String(total), scope: 'row' }), fi = E('div', { class: 'bs-day-in' });
    var addD = E('button', { type: 'button', class: 'bg-addex-btn', 'data-k': 'bgday', html: IC.plus });
    addD.appendChild(E('span', {}, 'Day'));
    tip(addD, 'A training day at the end of every week');
    addD.addEventListener('click', function () {
      if (!commitOpen()) return;
      var nd = br.days.length + 1, ops = weeks.map(function (W, c) { return { t: 'addDay', wi: c, name: 'Day ' + nd }; });
      var res = runMany(ops, 'Add day ' + nd);
      if (res.ok) say('Day ' + nd + ' added to ' + plural(res.n, 'week') + '. ' + undoKey() + ' undoes it');
    });
    fi.appendChild(addD); fh.appendChild(fi); fr.appendChild(fh); if (!ro) tb.appendChild(fr);
    t.appendChild(tb);
    scroll.appendChild(t);
    scroll.addEventListener('scroll', function () { scroll.classList.toggle('is-sx', scroll.scrollLeft > 0); scroll.classList.toggle('is-sy', scroll.scrollTop > 0); bsClip(scroll); clearTimeout(scroll._snapT); scroll._snapT = setTimeout(function () { bsSnap(scroll); }, 110); }, { passive: true });
    bsGroups(t, weeks.map(function (W, c) { return 4 + (withL(c) ? 1 : 0); }));
    scroll.addEventListener('focusin', function (e) { if (e.target && e.target.matches && e.target.matches('input.dp-cell')) bsBringGroup(scroll, e.target); });
    wrap.appendChild(scroll);
    setTimeout(function () { bsSnap(scroll); bsClip(scroll); }, 0);
    if (ro) { if (o.fill) setTimeout(function () { bsFitIn(scroll); }, 0); return wrap; }
    // a whole sheet pasted (its week heads or exercise names): Bring a block in reads it first, as the old grid did
    t.addEventListener('paste', function (e) {
      var tx = e.clipboardData ? e.clipboardData.getData('text/plain') || '' : '';
      if (!tx || !bgSheetLike(tx) || typeof openSheetImport !== 'function') return;
      e.preventDefault(); e.stopPropagation();
      say('That is a whole block: check how it reads, then use it');
      openSheetImport(aid, { text: tx });
    });
    // the label of what's picked, as the coach moves
    t.addEventListener('focusin', function (e) { S.bsFocused = true; var i = e.target; if (i && i.matches && i.matches('input.dp-cell')) bsPick(i); });
    t.addEventListener('focusout', function (e) { if (e.relatedTarget && !t.contains(e.relatedTarget)) S.bsFocused = false; });
    setTimeout(function () { bsFit(); bsShowWeek(S.wi); }, 0);
    return wrap;
  }
  /* 17 Dec: the frozen Exercise column and the heads sit on the card's own glass (no solid panel that reads as a lighter
     box), so nothing may show beneath them: a week group that reaches under the frozen column, or a row that reaches
     under the heads, is hidden while it's there; the sheet rests on week-group starts (scroll snap). */
  function bsGroups(t, counts) {
    var mark = function (tr, skip) {
      var cells = [].slice.call(tr.children).slice(skip), i = 0;
      counts.forEach(function (n, g) { for (var k = 0; k < n && i < cells.length; k++, i++) cells[i].setAttribute('data-g', String(g)); });
    };
    var hr = t.tHead && t.tHead.rows;
    if (hr && hr[1]) mark(hr[1], 0);
    [].slice.call(t.querySelectorAll('tbody tr.bs-row')).forEach(function (tr) { mark(tr, 1); });
  }
  function bsClip(sc) {
    if (!sc || !sc.isConnected) return;
    var t = sc.querySelector('table.bs-t'), corner = t && t.querySelector('th.bs-corner');
    if (!corner) return;
    var fr = corner.getBoundingClientRect().right, hb = t.tHead ? t.tHead.getBoundingClientRect().bottom : 0, rules = [];
    // 18 Dec: a week cut by the sheet's right edge ("Week 3 D", "Re…", a stray "1") is hidden whole, as one passing under
    // the names is, and a quiet "Week 3 ›" there says there is more and goes to it
    var sr = sc.getBoundingClientRect().left + sc.clientWidth, more = [];
    t.querySelectorAll('th.bs-wk[data-c]').forEach(function (th) {
      var r = th.getBoundingClientRect(), g = th.getAttribute('data-c');
      if (r.left < fr - 1 || r.right > sr + 1) rules.push('[data-g="' + g + '"]', 'th.bs-wk[data-c="' + g + '"]');
      if (r.right > sr + 1) more.push(th);
    });
    bsMore(sc, more);
    // The cells' inputs are only see-through: one that is visibility:hidden can't take the focus, so the arrow keys and Tab
    // stopped at the last week in view (18 to 23 Dec). Focus reaches it, and bsBringGroup brings its week in.
    var st = sc._clip || (sc._clip = sc.appendChild(document.createElement('style')));
    var id = sc._cid || (sc._cid = 'bs' + Math.random().toString(36).slice(2, 8));
    sc.setAttribute('data-bs', id);
    var sel = rules.map(function (r) { return '[data-bs="' + id + '"] ' + r; });
    st.textContent = rules.length ? sel.join(',') + '{visibility:hidden}' +
      sel.map(function (r) { return r + ' input.dp-cell'; }).join(',') + '{visibility:visible;opacity:0;pointer-events:none}' : '';
    sc.style.setProperty('--bs-frozen', Math.round(corner.getBoundingClientRect().width) + 'px');
    // rows under the heads
    t.querySelectorAll('tbody tr').forEach(function (tr) { var r = tr.getBoundingClientRect(); tr.style.visibility = sc.scrollTop > 0 && r.top < hb - 1 ? 'hidden' : ''; });
  }
  // the sheet at rest sits on a week-group start (whatever moved it: a wheel, a week tab, a restored place)
  // The cue at the sheet's right edge: the first week not in view (and how many more), a click brings it in.
  function bsMore(sc, more) {
    var host = sc.parentNode, cue = sc._more;
    if (!more.length) { if (cue) cue.hidden = true; return; }
    if (!cue) {
      cue = sc._more = E('button', { type: 'button', class: 'bs-more' });
      cue.addEventListener('click', function () {
        var th = cue._th, t = sc.querySelector('table.bs-t'), corner = t && t.querySelector('th.bs-corner');
        if (!th || !corner) return;
        sc.scrollLeft = Math.max(0, th.offsetLeft - corner.offsetWidth);
      });
      host.appendChild(cue);
    }
    var first = more[0], n = +first.getAttribute('data-c') + 1, last = +more[more.length - 1].getAttribute('data-c') + 1;
    cue._th = first;
    cue.textContent = (n === last ? 'Week ' + n : 'Weeks ' + n + '–' + last) + ' ›';
    cue.setAttribute('aria-label', 'Show ' + cue.textContent.replace(' ›', ''));
    // just after the last whole week (the cut one is hidden), on the weeks' heads' line
    var shown = [].slice.call(sc.querySelectorAll('th.bs-wk[data-c]')).filter(function (th) { return more.indexOf(th) < 0; });
    var lastR = shown.length ? shown[shown.length - 1].getBoundingClientRect().right : sc.getBoundingClientRect().left;
    cue.style.top = (sc.offsetTop + 6) + 'px';
    cue.hidden = false;
    cue.classList.remove('is-tight');
    var at = lastR - host.getBoundingClientRect().left + 16;
    // too little room for the words beside the last week: just the arrow (its name in the label and the tip)
    if (at + cue.offsetWidth > host.clientWidth) { cue.classList.add('is-tight'); cue.title = cue.textContent.replace(' ›', ''); cue.textContent = '›'; at = lastR - host.getBoundingClientRect().left + 8; }
    else cue.title = '';
    cue.style.left = Math.round(Math.min(at, host.clientWidth - cue.offsetWidth)) + 'px';
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', function () { [].forEach.call(document.querySelectorAll('.bs-scroll'), bsClip); });
  function bsSnap(sc) {
    if (!sc || !sc.isConnected || sc.scrollLeft < 1) return;
    var t = sc.querySelector('table.bs-t'), corner = t && t.querySelector('th.bs-corner');
    if (!corner) return;
    var tl = t.getBoundingClientRect().left, fw = corner.getBoundingClientRect().width;
    var starts = [0].concat([].slice.call(t.querySelectorAll('th.bs-wk[data-c]')).map(function (h) { return Math.round(h.getBoundingClientRect().left - tl - fw); }));
    var max = sc.scrollWidth - sc.clientWidth, x = sc.scrollLeft, best = 0;
    starts.push(max);   // the sheet's end is a resting place too: the last week can't come to the left edge
    starts.forEach(function (s0) { if (s0 <= max + 1 && Math.abs(s0 - x) < Math.abs(best - x)) best = s0; });
    if (Math.abs(best - x) > 1) sc.scrollLeft = Math.max(0, Math.min(max, best));
  }
  // a cell picked (keyboard, Tab, a fill): its whole week group in view, the sheet resting on a group start
  function bsBringGroup(sc, inp) {
    var t = sc.querySelector('table.bs-t'), corner = t && t.querySelector('th.bs-corner');
    var td = inp.closest('td'), g = td && td.getAttribute('data-g');
    if (!corner || g == null) return;
    var heads = [].slice.call(t.querySelectorAll('th.bs-wk[data-c]')), th = heads.find(function (h) { return h.getAttribute('data-c') === g; });
    if (!th) return;
    var tl = t.getBoundingClientRect().left, off = function (h) { return h.getBoundingClientRect().left - tl; };
    var fw = corner.getBoundingClientRect().width, view = sc.clientWidth - fw, start = off(th) - fw, end = off(th) + th.getBoundingClientRect().width - fw, x = sc.scrollLeft;
    if (start < x) x = start;
    else if (end > x + view) { x = start; for (var i = 0; i < heads.length; i++) { var s0 = off(heads[i]) - fw; if (s0 <= start && end - s0 <= view) { x = s0; break; } } }
    if (x !== sc.scrollLeft) sc.scrollLeft = Math.max(0, x);
  }
  // A block with nothing in it yet: the real ways to start, where the sheet will be. Gone once it has an exercise.
  function bsStart(prog, aid) {
    var a = athleteOf(aid) || { name: '' }, fn = first(a.name) || 'their';
    var box = E('div', { class: 'bs-start', role: 'group', 'aria-label': 'Ways to start ' + fn + '’s block' });
    box.appendChild(E('h2', { class: 'bs-start-t' }, 'Start ' + fn + '’s block'));
    var row = E('div', { class: 'bs-start-acts' });
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    var tpls = (Store.get().programTemplates || []).filter(function (t) { return t.coachId === me; });
    var tb = dkBtn('From a template…', { cls: 'is-quiet bs-start-b', onClick: function () {
      var items = [];
      if (tpls.length) items.push({ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'Your templates') });
      var ikd = ((Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; }) || { answers: {} }).answers.daysPerWeek;
      var dd = function (n) { return plural(n, 'day') + ' a week' + (ikd && Number(ikd) !== n ? ' (intake: ' + ikd + ')' : ''); };
      tpls.forEach(function (t) { var ws = (t.payload && t.payload.weeks) || []; items.push({ label: t.name || 'Template', hint: plural(ws.length, 'week') + ' · ' + dd(daysAWeek(ws[0])), run: function () { if (typeof applyTemplateToLifters === 'function') applyTemplateToLifters(t, [aid]); } }); });
      items.push({ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'Starter programs') });
      starters().forEach(function (st) { items.push({ label: st.name, hint: plural(st.weeks, 'week') + ' · ' + dd(starterDays(st, aid)), run: function () { var t = makeStarterTemplate(st, { stay: true, aid: aid }); if (t && typeof applyTemplateToLifters === 'function') applyTemplateToLifters(t, [aid]); } }); });
      dkPopMenu(tb, items);
    } });
    tip(tb, 'One of your templates or a starter: you see it fitted to ' + fn + '’s maxes before anything is written');
    row.appendChild(tb);
    var others = (Store.get().athletes || []).filter(function (x) { return x.id !== aid && x.coachId === me && progOf(x.id) && weekSets((progOf(x.id).weeks || [])[0]).length; });
    var cb = dkBtn('Copy another lifter’s block…', { cls: 'is-quiet bs-start-b', onClick: function () {
      if (!others.length) { say('No other lifter has a block to copy yet'); return; }
      dkPopMenu(cb, others.slice(0, 12).map(function (x) { var pp = progOf(x.id); return { label: x.name, hint: (pp.name || 'Block') + ' · ' + plural(pp.weeks.length, 'week'), run: function () { if (window.ReuseBlock) ReuseBlock.open({ aid: x.id, block: pp, to: aid }); } }; }));
    } });
    tip(cb, 'Another lifter’s block, scaled to ' + fn + '’s maxes, starting next Monday');
    row.appendChild(cb);
    var ib = dkBtn('Bring one in…', { cls: 'is-quiet bs-start-b', onClick: function () { if (typeof openSheetImport === 'function') openSheetImport(aid); } });
    tip(ib, 'A photo or screenshot, cells pasted from Google Sheets or Excel, or a .csv file');
    row.appendChild(ib);
    if (typeof openGoalModal === 'function') {
      var gb = dkBtn('Build from a goal…', { cls: 'is-quiet bs-start-b', onClick: function () { openGoalModal(aid); } });
      tip(gb, 'A block worked out from where ' + fn + ' is and where they want to be, checked before anything is written');
      row.appendChild(gb);
    }
    // writing it by hand: the block (from the intake's days and weeks) comes into being with the first exercise box open
    var ty = E('button', { type: 'button', class: 'bs-start-type' }, 'or write a block here');
    ty.addEventListener('click', function () {
      // (S.root can still be the sheet of the lifter opened before, off the page: that one's button must not be pressed)
      var go = function () { var b = S.root && S.root.isConnected && S.root.querySelector('.bs-day:not(.is-rest) .bg-addex-btn'); if (b) b.click(); return !!b; };
      if (prog || go()) { go(); return; }
      if (typeof dkBlankBlock === 'function') { dkBlankBlock(aid); setTimeout(go, 60); }
    });
    row.appendChild(ty);
    box.appendChild(row);
    if (typeof dsTeamOf === 'function' && dsTeamOf(aid)) box.appendChild(E('p', { class: 'bs-start-ik' }, fn + ' is on ' + (dsTeamOf(aid).name || 'a team') + ': the team’s next push writes ' + fn + '’s first block.'));
    var ik = (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; });
    if (ik) box.appendChild(E('p', { class: 'bs-start-ik' }, 'Their intake: ' + intakeWords(ik.answers).join(' · ')));
    return box;
  }
  function intakeWords(ans) {
    ans = ans || {};
    var words = function (v) { if (v == null || v === '' || v === false) return ''; if (Array.isArray(v)) return v.map(words).filter(Boolean).join(', '); if (typeof v === 'object') return Object.keys(v).map(function (k) { var w = words(v[k]); return w && w !== 'true' ? w : (v[k] === true ? k : ''); }).filter(Boolean).join(', '); return String(v); };
    return [ans.daysPerWeek ? ans.daysPerWeek + ' days a week' : '', Array.isArray(ans.days) && ans.days.length ? ans.days.join(', ') : '', Number(ans.sessionMinutes) > 0 ? ans.sessionMinutes + ' min a session' : '',
      ans.meet && ans.meet.name ? ans.meet.name + (ans.meet.date ? ' (' + fmtMd(String(ans.meet.date).slice(0, 10)) + ')' : '') : '', words(ans.experience), words(ans.injuries) ? 'Injuries: ' + words(ans.injuries) : '', words(ans.goal) ? 'Goal: ' + words(ans.goal) : ''].filter(Boolean);
  }
  function bsRow(prog, aid, env, ms, row, li, nL, withL, ro) {
    var tr = E('tr', { class: 'bs-row' + (li === 0 ? ' is-first' : '') + (li === nL - 1 ? ' is-last' : ''), 'data-row': row.key, 'data-li': String(li) });
    var main = isMain(row.lift);
    var th = E('th', { class: 'bs-ex lift-' + (main ? row.lift : 'acc'), scope: 'row' });
    if (li === 0) {
      th.appendChild(E('span', { class: 'bs-ex-n' }, main ? ((typeof LIFT_LABELS !== 'undefined' && LIFT_LABELS[row.lift]) || row.lift) : row.title));
      if (main && row.variant && row.variant !== 'Competition') th.appendChild(E('span', { class: 'bs-ex-v' }, row.variant));
    } else {
      var role = '';
      for (var c0 = 0; c0 < ms.length && !role; c0++) { var X0 = bsX(ms, c0, row); if (X0 && X0.lines[li]) role = roleWord(X0.lines[li].role, X0.lines.length); }
      th.appendChild(E('span', { class: 'bs-ex-r' }, role || 'Line ' + (li + 1)));
    }
    tr.appendChild(th);
    prog.weeks.forEach(function (W, c) {
      var X = bsX(ms, c, row), ln = X && X.lines[li];
      var D = (ms[c].days || []).find(function (d) { return d.idx === row.di; });
      if (D) D.weekN = wn(prog, c);
      if (ln) bsCells(tr, prog, aid, env, X, ln, D, c, ro);
      else if (ro) BS_F.forEach(function (f) { tr.appendChild(E('td', { class: 'bs-c c-' + f + ' is-missing is-ro' })); });
      else {
        bsMissing(tr, prog, aid, env, row, li, c, X);
      }
      if (withL(c)) {
        var v = ln ? verdictOf(ln.lifted, ln.g) : null;
        var past = env.nowIdx >= 0 ? c < env.nowIdx : true;
        if (!v && ln && past && ln.real && ln.real.length && !ln.real.some(isLogged)) v = { text: '', word: 'Not logged', tone: 'missed' };
        var td = E('td', { class: 'bs-lift' + (v ? ' t-' + v.tone : '') });
        if (v) {
          if (v.text) td.appendChild(E('span', { class: 'bs-lift-v' }, v.text));
          td.appendChild(E('span', { class: 'bs-lift-w' }, v.word));
          td.title = (v.text ? 'Lifted ' + v.text + ': ' : '') + v.word.toLowerCase();
        }
        tr.appendChild(td);
      }
    });
    tr.appendChild(E('td', { class: 'bs-pad', 'aria-hidden': 'true' }));
    return tr;
  }
  function bsCells(tr, prog, aid, env, x, ln, d, c, ro) {
    var kp = 'bs' + c;
    var base = function (col, label) { return { key: (ro ? 'ro' : kp) + ':' + x.key + ':' + ln.sid + ':' + ln.idx + ':' + col, label: x.title + (ln.role ? ', ' + ln.role : '') + ', ' + label + ', week ' + d.weekN, x: x, ln: ln, lock: ln.lock || ro }; };
    var put = function (col, inp, extra) {
      inp.setAttribute('data-wk', String(c));
      var td = E('td', { class: 'bs-c c-' + col + (ln.lock ? ' is-lock' : '') + (extra || '') });
      td.appendChild(inp);
      tr.appendChild(td);
      if (!ro) wireLine(inp, aid, c, d, x, ln);
      return td;
    };
    put('n', cellIn('n', ln.sets, base('n', 'sets')));
    put('r', cellIn('r', ln.reps, base('r', 'reps')));
    var ev = effortView(ln, env);
    var ce = cellIn('e', ev.rest, Object.assign(base('e', 'RPE or %'), { edit: ev.edit, ph: '' }));
    var mmB = mismatchOf(ln, x), etd = put('e', ce, mmB ? ' is-mismatch' : '');
    if (mmB) { ce.setAttribute('aria-description', mmB.text); tip(etd, mmB.text + '. Change one of them, or keep both'); }
    var lv = loadView(ln.load, ln.g, env);
    var cl = cellIn('l', lv.rest, Object.assign(base('l', 'load'), { edit: lv.edit, ph: lv.ph, cls: ln.load.kind === 'pct' ? ' is-pct' : lv.est ? ' is-est' : '' }));
    var ltd = put('l', cl, lv.warn ? ' is-warn' : '');
    var tags = fieldTags(ln.g);
    if (tags.length) {
      var nb = E('button', { type: 'button', class: 'bs-note', tabindex: '-1', 'aria-label': 'Notes: ' + tags.join(', ') + '. Open week ' + d.weekN });
      tip(nb, tags.join(' · ') + ' · click to open week ' + d.weekN);
      nb.addEventListener('mousedown', function (e) { e.preventDefault(); });
      if (!ro) nb.addEventListener('click', function () { if (!commitOpen()) return; setWeek(prog, c); deskSetPbView('sessions'); loadProgram(); focusExercise(c, d.idx, x.idx); });
      ltd.appendChild(nb);
      ltd.classList.add('has-note');
    }
  }
  // A line this week doesn't have: four empty cells that write it, from the same line in the nearest week that has it.
  function bsMissing(tr, prog, aid, env, row, li, c, X) {
    BS_F.forEach(function (col) {
      var inp = E('input', { type: 'text', class: 'dp-cell dp-' + col + ' is-missing', spellcheck: 'false', autocomplete: 'off', 'data-col': col, 'data-wk': String(c),
        'data-k': 'bsm:' + row.key + ':' + li + ':' + c + ':' + col, 'aria-label': row.title + ', week ' + wn(prog, c) + ', not written: type to write it' });
      selectOnFocus(inp);
      var focusVal = '';
      inp.addEventListener('focus', function () { focusVal = inp.value; });
      var commit = function () {
        var v = inp.value.trim();
        if (!v || v === focusVal || S.busy || !inp.isConnected) return true;
        focusVal = v;
        return bsWriteMissing(aid, row, li, c, col, v);
      };
      inp._commit = commit;
      inp.addEventListener('blur', function () { commit(); });
      // the cell this one hands on to, found again after the write draws the row anew (its keys change once it exists)
      var cellAt = function (cc) { return S.root && S.root.querySelector('tr.bs-row[data-row="' + cssEsc(row.key) + '"][data-li="' + li + '"] input.dp-cell[data-wk="' + c + '"][data-col="' + cc + '"]'); };
      inp.addEventListener('keydown', function (e) {
        if (wkKey(e, inp, commit)) return;
        if (e.key === 'Tab' && !e.shiftKey && inp.value.trim()) {
          e.preventDefault();
          var nx = BS_F[BS_F.indexOf(col) + 1];
          commit();
          var t = nx ? cellAt(nx) : null;
          if (!t && !nx) { var tr = S.root && S.root.querySelector('tr.bs-row[data-row="' + cssEsc(row.key) + '"][data-li="' + li + '"] input.dp-cell[data-wk="' + (c + 1) + '"][data-col="n"]'); t = tr; }
          if (t) { t.focus(); if (t.select) t.select(); }
          return;
        }
        if (e.key === 'Enter') { e.preventDefault(); var tg = neighbour(inp, e.shiftKey ? -1 : 1), k = tg && tg.getAttribute('data-k'); if (commit() !== false) { var same = cellAt(col); if (same && !k) same.focus(); else if (k) restoreFocus(k); } }
        else if (e.key === 'Escape') { e.preventDefault(); inp.value = ''; inp.blur(); }
      });
      var td = E('td', { class: 'bs-c c-' + col + ' is-missing' });
      td.appendChild(inp);
      tr.appendChild(td);
    });
  }
  function bsCopySets(sets) {
    return sets.filter(function (s) { return s && !s.extra; }).map(function (s) {
      var o = Object.assign({}, typeof rxOf === 'function' ? rxOf(s) : {}, { id: typeof uid === 'function' ? uid('set') : 's' + Math.random(), weight: planWeightOf(s), reps: s.plannedReps || s.reps, rpe: s.rpe });
      delete o.completed; delete o.completedAt; delete o.skipped; delete o.missed; delete o.actualRpe; delete o.plannedReps; delete o.plannedWeight;
      return o;
    });
  }
  function bsWriteMissing(aid, row, li, c, col, value) {
    var prog = progOf(aid);
    if (!prog || !prog.weeks[c]) return true;
    var W = prog.weeks[c], D = W.days[row.di];
    if (!D) { say('Week ' + wn(prog, c) + ' has no ' + (row.title || 'day') + ' day'); return true; }
    if (isRest(D)) { say('That day is a rest day in week ' + wn(prog, c)); return true; }
    // the line to start from: the same line (else the last) of the same exercise in the nearest week
    var src = null;
    for (var dist = 1; dist < prog.weeks.length && !src; dist++) [c - dist, c + dist].forEach(function (cc) {
      if (src || cc < 0 || cc >= prog.weeks.length) return;
      var ex = bgExAt(prog, row, cc); if (!ex) return;
      var L = exLines(ex).lines; if (!L.length) return;
      var ln = L[Math.min(li, L.length - 1)];
      src = (ex.sets || []).slice(ln.start, ln.start + ln.count);
    });
    if (!src || !src.length) src = [{ weight: 0 }];   // nothing to copy: one set and nothing else (no invented sets or reps)
    var add = bsCopySets(src), ex0 = bgExAt(prog, row, c), op;
    // Sets typed into a line that isn't there yet: that many sets of the line copied (one line, nothing invented)
    var nSets = col === 'n' && /^\d{1,2}$/.test(String(value).trim()) ? Math.max(1, Math.min(50, +value)) : 0;
    if (nSets && add.length) { var one = add[add.length - 1]; add = []; for (var q = 0; q < nSets; q++) add.push(Object.assign({}, one, { id: typeof uid === 'function' ? uid('set') : 's' + q + Math.random() })); }
    if (ex0) op = { t: 'sets', wi: c, di: row.di, exId: ex0.id, ei: row.at[c], sets: planOf(ex0).concat(add), label: row.title + ', week ' + wn(prog, c) };
    else {
      var ne = typeof newExercise === 'function' ? newExercise(row.lift, row.variant, row.exerciseName) : { id: uid('ex'), lift: row.lift, variant: row.variant, exerciseName: row.exerciseName, sets: [] };
      ne.sets = add;
      var after = null;
      for (var k = 0; k < (S.bsRowsOrder || []).length; k++) {}
      // after the exercise that comes before this row in the day (blockRows' order), else at the end
      var br = blockRows(prog.weeks), day = br.days.find(function (x) { return x.di === row.di; }), at = day ? day.rows.findIndex(function (r) { return r.key === row.key; }) : -1;
      for (var j = at - 1; j >= 0 && after == null; j--) { var pe = bgExAt(prog, day.rows[j], c); if (pe) after = pe.id; }
      op = { t: 'insertEx', wi: c, di: row.di, after: after, first: after == null && at === 0, ex: ne, label: 'Add ' + row.title + ' to week ' + wn(prog, c) };
    }
    var r = run(op, { scope: 'all' });
    if (!r || !r.ok) return true;
    if (nSets) return true;   // the sets were the value typed
    // then the value typed, into the line just written (one undo for both)
    var p2 = progOf(aid), m = model(p2.weeks, c, envFor(p2, aid));
    var dd = m.days.find(function (x) { return x.idx === row.di; });
    var nb = blockRows(p2.weeks), nrow = null;
    nb.days.forEach(function (x) { x.rows.forEach(function (r0) { if (r0.key === row.key) nrow = r0; }); });
    var X = dd && nrow ? dd.exercises.find(function (x) { return x.idx === nrow.at[c]; }) : null;
    var ln = X ? X.lines[Math.min(li, X.lines.length - 1)] : null;
    if (!ln) return true;
    var ctx = { unit: unitTag(), toKg: function (v) { return displayToKg(v); }, maxKg: isMain(row.lift) ? programMaxKg(p2, aid, row.lift) : 0, main: isMain(row.lift), cols: programSetFields(p2).cols };
    var plan = col === 'e' ? planEffort(ln, value, ctx) : planCell(ln, col, value, ctx);
    if (plan.error) { say(plan.error); return true; }
    if (plan.none) return true;
    S.batch = true;
    try { run({ t: plan.t, wi: c, di: row.di, ei: X.idx, exId: X.key, start: ln.start, sid: ln.sid, patch: plan.patch, to: plan.to, label: row.title + ', week ' + wn(p2, c) }, { scope: 'all' }); }
    finally { S.batch = false; }
    return true;
  }
  // After a cell's write: that exercise's rows drawn again across the weeks, not the whole sheet (a 12-week, 5-day block
  // redraws in a few ms). false: the rows changed shape (a line more or less), the caller redraws the sheet.
  function bsPatch(prog, env, exKey, want) {
    if (!S.root) return false;
    var inp = S.root.querySelector('.bs-t input.dp-cell[data-ex="' + cssEsc(exKey) + '"]');
    var tr0 = inp && inp.closest('tr'); if (!tr0) return false;
    var rowKey = tr0.getAttribute('data-row');
    var olds = [].slice.call(S.root.querySelectorAll('.bs-t tr.bs-row[data-row="' + cssEsc(rowKey) + '"]'));
    var row = null;
    blockRows(prog.weeks).days.forEach(function (d) { d.rows.forEach(function (r) { if (r.key === rowKey) row = r; }); });
    if (!row || !olds.length) return false;
    var ms = prog.weeks.map(function (W, c) { return model(prog.weeks, c, env); });
    var nL = 1;
    prog.weeks.forEach(function (W, c) { var X = bsX(ms, c, row); if (X) nL = Math.max(nL, X.lines.length); });
    if (nL !== olds.length) return false;
    var showL = bsLiftedOn(), trained = prog.weeks.map(function (W) { return weekSets(W).some(isLogged); });
    var hadL = S.root.querySelectorAll('.bs-t .bs-h2 th.c-lift').length;
    if (hadL !== trained.filter(function (t) { return showL && t; }).length) return false;
    var withL = function (c) { return showL && trained[c]; };
    var keep = want || focusKey();
    S.busy = true;
    try { olds.forEach(function (tr, li) { tr.replaceWith(bsRow(prog, S.aid, env, ms, row, li, nL, withL)); }); var t9 = S.root.querySelector('table.bs-t'); if (t9) { bsGroups(t9, prog.weeks.map(function (W, c) { return 4 + (withL(c) ? 1 : 0); })); bsClip(t9.closest('.bs-scroll')); } }
    finally { S.busy = false; }
    if (keep) restoreFocus(keep);
    wkPaint();
    return true;
  }
  // The sheet's tools wait for a picked cell: dimmed, the reason in the tooltip, until one is picked.
  // the weeks' strip: marked when it holds more than its room (it fades at the edge and scrolls)
  if (typeof window !== 'undefined') window.addEventListener('resize', function () { clearTimeout(S._soT); S._soT = setTimeout(function () { stripOver(); }, 80); });
  function stripOver() {
    if (!S.head) return;
    // 17 Dec: a week's label shows whole or not at all: the state words go first, then a week that doesn't fit whole is
    // hidden (the fade only ever lies over empty space)
    var wks = S.head.querySelector('.dp-head-b > .dp-weeks > .dp-wks');
    if (wks) {
      wks.classList.remove('is-tight');
      [].slice.call(wks.children).forEach(function (k) { k.style.visibility = ''; });
      if (wks.scrollWidth > wks.clientWidth + 1) wks.classList.add('is-tight');
      var wr = wks.getBoundingClientRect();
      [].slice.call(wks.children).forEach(function (k) { var r = k.getBoundingClientRect(); if (r.width && (r.left < wr.left - 0.5 || r.right > wr.right + 0.5)) k.style.visibility = 'hidden'; });
    }
    S.head.querySelectorAll('.dp-head-b > .dp-weeks, .dp-head-b > .dp-weeks > .dp-wks').forEach(function (w) {
      w.classList.toggle('is-over', w.scrollWidth > w.clientWidth + 1 && w.scrollLeft + w.clientWidth < w.scrollWidth - 1);
      w.classList.toggle('is-over-l', w.scrollLeft > 1);
    });
  }
  function bsPickState() {
    var bar = S.head && S.head.querySelector('.bs-bar');
    if (!bar) return;
    var on = !!(S.bsLast && wkByKey(S.bsLast));
    bar.classList.toggle('has-pick', on);
    // the one line of status: after the first line of week 1, with the later weeks still empty, how to carry it on
    var pr = progOf(S.aid), ws0 = (pr && pr.weeks) || [], st = bar.querySelector('.bs-pick');
    var firstOnly = ws0.length > 1 && weekSets(ws0[0]).length && ws0.slice(1).every(function (w) { return !weekSets(w).length; });
    setTimeout(stripOver, 0);
    // 17 Dec: no words repeating the buttons: Fill right and Progress light up (once a block) and say it in their tooltips
    S.cued = S.cued || {};
    var cue = !!firstOnly && !S.cued[pr && pr.id];
    // (by name, not by place: Progress left .needs-pick on 18 Dec and Clear lit up in its stead)
    [bar.querySelector('.bs-tool.needs-pick'), bar.querySelector('.bs-tool.has-menu')].forEach(function (b, i) {
      if (!b) return;
      b.classList.toggle('is-cue', cue);
      if (cue && !b._cueOn) { b._cueOn = true; b.addEventListener('click', function () { if (pr) S.cued[pr.id] = true; bar.querySelectorAll('.is-cue').forEach(function (x) { x.classList.remove('is-cue'); }); }); }
      if (cue) tip(b, i === 0 ? 'Fills this line across the weeks' : 'This line across the weeks, a step on each', i === 0 ? (mac() ? '⌘R' : 'Ctrl R') : '');
      else if (i === 1) tip(b, b._tipOn, '');
    });
    if (st) { st.classList.remove('is-hint'); st.textContent = 'Pick a cell to write it'; }
    bar.querySelectorAll('.needs-pick').forEach(function (b) {
      b.setAttribute('aria-disabled', String(!on));
      tip(b, on ? b._tipOn : 'Pick a cell first', on ? b._kbd : '');
    });
  }
  function bsPick(inp) {
    S.bsLast = inp.getAttribute('data-k');
    bsPickState();
    var pk = (S.head && S.head.querySelector('.bs-pick')) || (S.root && S.root.querySelector('.bs-pick'));
    if (!pk) return;
    var tr = inp.closest('tr'), th = tr && tr.querySelector('.bs-ex'), name = '';
    var r = tr; while (r && !name) { var n0 = r.querySelector('.bs-ex-n'); if (n0) name = n0.textContent + (r.querySelector('.bs-ex-v') ? ' ' + r.querySelector('.bs-ex-v').textContent : ''); r = r.previousElementSibling; if (r && r.classList.contains('bs-day')) break; }
    var prog = progOf(S.aid), c = Number(inp.getAttribute('data-wk'));
    pk.textContent = (name || (th ? th.textContent : '')) + ' · week ' + (prog ? wn(prog, c) : c + 1);
  }
  // The bar over the sheet: what's picked; Fill right, Progress (a step a week), Deload, Clear; Lifted on or off.
  function bsBar(prog, aid, showL, anyLifted) {
    var bar = E('div', { class: 'bs-bar', role: 'toolbar', 'aria-label': 'The picked cells' });
    // the toolbar's one line of status: after the first line of week 1, with the later weeks still empty, how to carry it on
    bar.appendChild(E('span', { class: 'bs-pick', 'aria-live': 'polite' }, 'Pick a cell to write it'));
    var btn = function (label, kbd, title, fn) {
      var b = dkBtn(label, { cls: 'is-quiet bs-tool needs-pick', onClick: function () { if (b.getAttribute('aria-disabled') === 'true') { say('Pick a cell first (Shift picks a range): ' + label.toLowerCase() + ' works from it'); return; } fn(b); } });
      b._tipOn = title; b._kbd = kbd;
      tip(b, title, kbd);
      hold(b, true);
      bar.appendChild(b);
      return b;
    };
    btn('Fill right', mac() ? '⌘R' : 'Ctrl R', 'Copies the picked cells into the weeks after', function () { bsFill('same'); });
    var pg = btn('Progress', '', 'A step heavier each week, or a deload', function (b) {
      // The whole week a step on into the next, in one go (P3 review #14), whether or not a cell is picked; the
      // picked cells' own steps under it.
      var pr0 = progOf(S.aid), fw = pr0 ? fwdWeek(pr0) : 0, picked = !!(S.bsLast && wkByKey(S.bsLast));
      var whole = { label: 'Copy week ' + (pr0 ? wn(pr0, fw) : '') + ' forward, progressed', hint: 'Into week ' + (pr0 ? wn(pr0, fw) + 1 : '') + ': load +2.5, % +2.5, RPE +0.5', run: function () { copyWeekForward(S.aid, fw); } };
      var items = [whole];
      if (picked) items = items.concat(['-', { label: 'A step a week, each cell its own way', hint: 'Load +2.5, % +2.5, RPE +0.5', run: function () { bsFill('each'); } }, '-'].concat(bgSteps().map(function (k) { return { label: k[1], run: function () { bsFill(k[0]); } }; })).concat(['-', { label: 'Deload the picked cells', hint: '60% of the sets, 10% lighter, 1.5 RPE easier', run: function () { bsDeload(); } }]));
      else items.push({ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'Pick cells (Shift picks a range) to step only those, or to deload') });
      dkPopMenu(b, items);
    });
    pg.classList.add('has-menu');
    pg.classList.remove('needs-pick');
    pg._tipOn = 'A step heavier each week, or a deload';
    btn('Clear', '⌫', 'Clears the picked cells (lifted sets stay)', function () { var g = wkGrid(), R = wkRange(g) || bsOneRange(g); if (R) wkClear(g, R); });
    // undo and redo, as the Week has them (the same tools, in the same order and form, in both views)
    bar.appendChild(E('span', { class: 'dp-tools-sep', 'aria-hidden': 'true' }));
    bar.appendChild(toolBtn({ label: 'Undo', icon: IC.undo, iconOnly: true, cls: 'dp-undo', kbd: undoKey() }, function () { dkPbUndo(); }));
    bar.appendChild(toolBtn({ label: 'Redo', icon: IC.redo, iconOnly: true, cls: 'dp-redo', kbd: mac() ? '⇧⌘Z' : 'Ctrl ⇧Z' }, function () { if (typeof dkPbRedo === 'function') dkPbRedo(); }));
    setTimeout(function () { if (typeof dkPbPaintUndo === 'function') dkPbPaintUndo(); }, 0);
    var sug = pendingSuggestions(prog);
    if (sug && !(S.sugOff && S.sugOff[prog.id + ':' + sug.wi])) {
      var chip = E('button', { type: 'button', class: 'dp-sugchip bs-sug', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
      chip.insertAdjacentHTML('beforeend', IC.spark);
      chip.appendChild(E('span', {}, String(sug.rows.length), E('span', { class: 'bs-sug-w' }, sug.rows.length === 1 ? ' suggestion' : ' suggestions')));
      chip.setAttribute('aria-label', plural(sug.rows.length, 'suggestion') + ' for week ' + wn(prog, sug.wi));
      tip(chip, 'For week ' + wn(prog, sug.wi) + ', from how week ' + wn(prog, Math.max(0, sug.last)) + ' was lifted: take them one by one, or all');
      chip.addEventListener('click', function (e) { e.stopPropagation(); if (!commitOpen()) return; openSugPop(chip, aid); });
      bar.appendChild(chip);
    }
    var help = E('button', { type: 'button', class: 'bs-help', 'aria-label': 'How to write in the sheet' }, '?');
    tip(help, 'One value a cell, as in a sheet: ↑ ↓ ← → move, type to write, Enter saves, Shift picks a range, ' + (mac() ? '⌘' : 'Ctrl ') + 'R fills right, ' + (mac() ? '⌘' : 'Ctrl ') + 'D fills down, paste from Sheets');
    if (anyLifted) {
      var lt = dkBtn('Lifted', { cls: 'is-quiet bs-tool bs-ltog', onClick: function () { if (!commitOpen()) return; try { if (showL) localStorage.setItem('powa-bs-lifted', 'off'); else localStorage.removeItem('powa-bs-lifted'); } catch (e) {} if (S.root) fill(S.root); } });
      lt.setAttribute('aria-pressed', String(showL));
      lt.setAttribute('aria-label', showL ? 'Hide lifted' : 'Show lifted');
      tip(lt, showL ? 'Hide what was lifted beside the weeks already trained' : 'Show what was lifted beside the weeks already trained');
      bar.appendChild(lt);
    }
    bar.appendChild(help);
    return bar;
  }
  function bsOneRange(g) {
    var a = document.activeElement;
    if (!(a && a.matches && a.matches('input.dp-cell'))) a = S.bsLast ? wkByKey(S.bsLast) : null;   // a tool's menu took the focus
    var p = a ? wkPos(a, g) : null;
    return p ? { r0: p.r, r1: p.r, c0: p.c, c1: p.c } : null;
  }
  // A value a week on: 'same' copies; 'kg1' / 'kg2' a load step, 'pct' +2.5%, 'rpe' +0.5; 'each' the cell's own way
  // (Load: a load step; RPE or %: the % if it has one, else the RPE; Sets and Reps copy).
  function bsStep(col, text, k, kind) {
    var t = String(text || '').trim();
    if (!t || kind === 'same' || !k) return t;
    var lbs = unitTag() === 'lbs', rep = function (x, n) { for (var i = 0; i < n && x != null; i++) x = stepCell(col, x, 1, { unit: lbs ? 'lbs' : 'kg' }); return x == null ? t : x; };
    var bumpPct = function (x) { return x.replace(/(\d+(?:\.\d+)?)(?=\s*%)|(\d+(?:\.\d+)?)(?=\s*-\s*\d+(?:\.\d+)?\s*%)/g, function (m) { return n2(Number(m) + 2.5 * k); }); };
    if (col === 'l') {
      if (/%/.test(t)) return kind === 'pct' || kind === 'each' ? bumpPct(t) : t;
      if (kind === 'kg1' || kind === 'each') return rep(t, k);
      if (kind === 'kg2') return rep(t, 2 * k);
      return t;
    }
    if (col === 'e') {
      if (/%/.test(t) && (kind === 'pct' || kind === 'each')) return bumpPct(t);
      if (kind === 'rpe' || (kind === 'each' && !/%/.test(t))) return t.replace(/@\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/, function (m, a, b) { var f = function (v) { return n2(Math.min(10, Number(v) + 0.5 * k)); }; return '@' + f(a) + (b ? '-' + f(b) : ''); });
      return t;
    }
    return t;
  }
  function bsFill(kind) {
    if (!commitOpen()) return;
    var g = wkGrid(), R = wkRange(g) || bsOneRange(g), cols = wcl();
    if (!R) { say('Pick a cell (or a range) to fill from'); return; }
    var wkOf = function (ci) { return Number(String(cols[ci]).split('@')[1]); }, fOf = function (ci) { return String(cols[ci]).split('@')[0]; };
    var w0 = wkOf(R.c0), w1 = wkOf(R.c1), nW = progOf(S.aid).weeks.length, list = [];
    var to = w1 > w0 ? w1 : nW - 1;
    for (var r = R.r0; r <= R.r1; r++) for (var ci = R.c0; ci <= R.c1; ci++) {
      if (wkOf(ci) !== w0) continue;
      var src = g[r] && g[r][cols[ci]]; if (!src) continue;
      var v = wkText(src), f = fOf(ci);
      for (var w = w0 + 1; w <= to; w++) { var x = g[r][f + '@' + w]; if (x) list.push({ key: wkKeyOf(x), text: bsStep(f, v, w - w0, kind) }); }
    }
    if (!list.length) { say('Nothing after week ' + (w0 + 1) + ' to fill: add a week first'); return; }
    // weeks where the line isn't written yet show only a Sets box: write that first (the line comes into being, copied),
    // then fill again so every column gets its value, stepped
    var fresh = false;
    fresh = list.some(function (x) { return /^bsm:/.test(String(x.key)); });
    if (fresh && !bsFill._again) {
      var sel = S.wsel ? Object.assign({}, S.wsel) : null, last = S.bsLast;
      var firsts = {}, pass1 = [];
      list.forEach(function (x) { var k = String(x.key); if (!/^bsm:/.test(k)) return; var base = k.replace(/:[nrel]$/, ''); if (!firsts[base]) { firsts[base] = 1; pass1.push(/:n$/.test(k) ? x : { key: base + ':n', text: '' }); } });
      pass1 = pass1.filter(function (x) { return wkByKey(x.key); });
      wkWrite(pass1, kind === 'same' ? 'Fill right' : 'Progress', kind === 'same' ? 'Filled' : 'Progressed');
      S.wsel = sel; S.bsLast = last;
      bsFill._again = true;
      try { bsFill(kind); } finally { bsFill._again = false; }
      return;
    }
    wkWrite(list, kind === 'same' ? 'Fill right' : 'Progress', kind === 'same' ? 'Filled' : 'Progressed');
  }
  function bsDeload() {
    if (!commitOpen()) return;
    var g = wkGrid(), R = wkRange(g) || bsOneRange(g), cols = wcl(), list = [];
    if (!R) { say('Pick the cells to deload'); return; }
    var lbs = unitTag() === 'lbs', step = lbs ? 5 : 2.5;
    for (var r = R.r0; r <= R.r1; r++) for (var ci = R.c0; ci <= R.c1; ci++) {
      var x = g[r] && g[r][cols[ci]]; if (!x || x.readOnly) continue;
      var f = String(cols[ci]).split('@')[0], v = wkText(x).trim(), nv = v;
      if (!v) continue;
      if (f === 'n') { var nn = parseInt(v, 10); if (nn > 0) nv = String(Math.max(1, Math.round(nn * 0.6))); }
      else if (f === 'l' && !/%/.test(v)) { var L = parseLoadCell(v); if (L && L.kind === 'kg') { var dl = function (q) { return n2(Math.round(q * 0.9 / step) * step); }; nv = dl(L.lo) + (L.hi != null && L.hi > L.lo ? '-' + dl(L.hi) : ''); } }
      else if (f === 'e') nv = v.replace(/(\d+(?:\.\d+)?)(?=\s*%)/g, function (m) { return n2(Number(m) - 10); }).replace(/@\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/, function (m, a, b) { var q = function (z) { return n2(Math.max(5, Number(z) - 1.5)); }; return '@' + q(a) + (b ? '-' + q(b) : ''); });
      if (nv !== v) list.push({ key: wkKeyOf(x), text: nv });
    }
    if (!list.length) { say('Nothing to deload in the picked cells'); return; }
    wkWrite(list, 'Deload', 'Deloaded');
  }
  // The sheet fills the window under what's above it; its own scroll keeps the heads and the names in view.
  // A read-only sheet (a template, a past block) filling the window under it, scrolling inside itself.
  function bsFitIn(sc) {
    if (!sc || !sc.isConnected) return;
    var area = sc.closest('#programArea') || document.getElementById('programArea');
    var bottom = area && area.contains(sc) ? area.getBoundingClientRect().bottom : window.innerHeight;
    sc.style.maxHeight = Math.max(240, Math.round(bottom - sc.getBoundingClientRect().top - 12)) + 'px';
  }
  function readSheet(prog, aid, o) {
    var env = envFor(prog, aid);
    if (!aid) { env.nowIdx = -1; env.starts = (prog.weeks || []).map(function () { return null; }); }   // a template has no "now" and no dates
    var box = E('div', { class: 'bs-ro' });
    box.appendChild(bsSheet(prog, aid, env, Object.assign({ ro: true }, o || {})));
    return box;
  }
  function bsFit() {
    var sc = S.root && S.root.isConnected ? S.root.querySelector('.bs-scroll') : null, area = document.getElementById('programArea');
    if (!sc || !area) return;
    // the grid down to the window's foot (the area doesn't scroll in the Block: the grid does, both ways)
    var h = Math.round(area.getBoundingClientRect().bottom - sc.getBoundingClientRect().top - 6);
    sc.style.maxHeight = 'none';
    sc.style.height = Math.max(200, h) + 'px';
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', function () { if (S.view === 'progress') bsFit(); });
  // A week's group in view (the strip's tab, opening on the week to write): the week before it too, when it fits.
  function bsShowWeek(c, focus) {
    var sc = S.root && S.root.querySelector('.bs-scroll'), th = sc && sc.querySelector('.bs-wk[data-c="' + c + '"]'), ex = sc && sc.querySelector('.bs-corner');
    if (!sc || !th || !ex) return;
    var prev = sc.querySelector('.bs-wk[data-c="' + (c - 1) + '"]');
    var left = th.offsetLeft - ex.offsetWidth, need = th.offsetWidth + (prev ? prev.offsetWidth : 0);
    if (prev && need <= sc.clientWidth - ex.offsetWidth) left = prev.offsetLeft - ex.offsetWidth;
    sc.scrollLeft = Math.max(0, left);
    if (focus) { var i = sc.querySelector('tbody input.dp-cell[data-wk="' + c + '"]'); if (i) i.focus({ preventScroll: true }); }
  }
  // The sheet fills the window under what's above it (its own scroll keeps the weeks' heads and the names in view): its
  // height from where it starts with the page scrolled to the top, to the window's foot less the status line under it.
  function bgFit() { bsFit(); }

  // "+ Exercise" under a day's name: type "Paused bench 4x4 @7" (the sets are optional); it goes into every week from the
  // one they're in (all of them before the block starts) that has the day, at the end of it.
  function bgAddEx(prog, aid, d, env) {
    var box = E('span', { class: 'bg-addex' });
    var b = E('button', { type: 'button', class: 'bg-addex-btn', 'data-k': 'bgadd|' + d.di });
    b.innerHTML = IC.plus;
    b.appendChild(E('span', {}, 'Exercise'));
    b.addEventListener('click', function () {
      if (!commitOpen()) return;
      var from = env.nowIdx >= 0 ? env.nowIdx : 0;
      openPicker(b, { aid: aid, wi: from, di: d.di, dayName: d.name, onPick: function (me, sets) {
        var name = titleOf(me) || me.exerciseName || 'Exercise';
        var p0 = progOf(aid), ops = [], first = null;
        for (var c = from; c < p0.weeks.length; c++) {
          var D = p0.weeks[c].days[d.di];
          if (D && isRest(D)) continue;
          var ex = newExercise(me.lift, me.variant, me.exerciseName);
          ex.sets = sets.map(function (x) { return Object.assign({}, x, { id: typeof uid === 'function' ? uid('set') : x.id }); });
          var last = D && (D.exercises || []).length ? D.exercises[D.exercises.length - 1] : null;
          ops.push({ t: 'insertEx', wi: c, di: d.di, after: last ? last.id : null, ex: ex });
          if (first == null) first = c;
        }
        var res = runMany(ops, 'Add ' + name);
        if (!res.ok) return;
        say(name + ' added to ' + plural(ops.length, 'week') + (sets.length ? '' : ': type its sets in week ' + wn(p0, first) + ', then Fill right') + '. ' + undoKey() + ' undoes it');
        setTimeout(function () {
          // sets typed with the name: the row is whole, so the picker opens again for the next one
          if (sets.length) { var nb = S.root && S.root.querySelector('.bg-addex-btn[data-k="bgadd|' + d.di + '"]'); if (nb) nb.click(); return; }
          // the name alone: the cursor in the new row's Sets cell, in the week it went into first
          var p2 = progOf(aid), nb2 = blockRows(p2.weeks), day2 = nb2.days.find(function (x) { return x.di === d.di; }), want = null;
          if (day2) day2.rows.forEach(function (rw) { if (rw.at[first] === (p2.weeks[first].days[d.di].exercises || []).length - 1) want = rw; });
          if (want) { var cell = S.root && S.root.querySelector('tr.bs-row[data-row="' + cssEsc(want.key) + '"] input.dp-cell[data-wk="' + first + '"][data-col="n"]'); if (cell) { cell.focus(); S.bsLast = cell.getAttribute('data-k'); } }
        }, 0);
      } });
    });
    box.appendChild(b);
    return box;
  }

  /* ---------- writing: one cell, a range, a paste; all one undo ---------- */
  // Ops on several cells as one change: each resolved by its exercise's id at the time it runs (an insert above moves the
  // places), a lifted or swapped exercise never touched. → { ok, n, kept }
  function runMany(ops, label) {
    var prog = progOf(S.aid);
    if (!prog || !ops.length) return { ok: false, n: 0, kept: 0 };
    dkPbRemember(prog, label || 'Edit');
    var n = 0, kept = 0;
    Store.update(function (s) {
      var p = (s.programs || []).find(function (x) { return x.id === prog.id; });
      if (!p) return;
      ops.forEach(function (op) {
        var W = p.weeks[op.wi];
        if (!W) { kept++; return; }
        if (op.exId != null) {
          var D = W.days[op.di], i = D ? (D.exercises || []).findIndex(function (e) { return String(e.id) === String(op.exId); }) : -1;
          if (i < 0) { kept++; return; }
          op.ei = i;
          if (op.t === 'removeEx' && bgLocked(D.exercises[i])) { kept++; return; }
        }
        if (op.t === 'insertEx') while (W.days.length <= op.di) W.days.push(newDay('Day ' + (W.days.length + 1)));
        if (refuse(p.weeks, op)) { kept++; return; }
        if (mutate(p.weeks, Object.assign({ claim: true }, op))) n++;
      });
    });
    if (!n) { dropUndo(prog.id); return { ok: false, n: 0, kept: kept }; }
    persistProgram(prog.id);
    // D23 (13 Dec 2026): a change that only rewrites cells already there redraws those cells and their weeks' heads,
    // not the whole sheet (a 12-week, 5-day block took ~60 ms a commit; the cell alone is a few).
    afterEdit({ scope: 'all' });
    return { ok: true, n: n, kept: kept };
  }
  // Cells pasted at the picked cell: each read as typed; one that doesn't read and nothing is written (the reason says
  // which); an empty one clears; lifted cells stay. A paste that's wider or longer than the block says what it left.
  // A whole sheet pasted (exercise names down the first column, prescriptions across, or a "Week 1, Week 2" header):
  // a block coming in, not cells. It opens Bring a block in with the paste read, so the coach sees the weeks and
  // days it understood before anything is written (WIDE-C02).
  function bgSheetLike(text) {
    var rows = tsvParse(text).filter(function (r) { return r.some(function (c) { return String(c || '').trim(); }); });
    var rx = function (t) { t = String(t || '').trim(); if (!t || /^[\d.,]+$/.test(t) || typeof parsePrescription !== 'function') return false; var p = parsePrescription(t, 'kg'); return p.sets > 0 && p.reps > 0; };
    if (rows.some(function (r) { return r.filter(function (c) { return /^(?:week|wk|w)\s*\.?\s*#?\s*\d{1,2}\b/i.test(String(c || '').trim()); }).length >= 2; })) return true;
    var named = rows.filter(function (r) { var a = String(r[0] || '').trim(); return a && !rx(a) && r.slice(1).some(rx); }).length;
    var withRx = rows.filter(function (r) { return r.some(rx); }).length;
    return named > 0 && named >= withRx * 0.6;
  }

  /* ---------- weeks: write, copy, progress, clear, add, remove, publish ---------- */
  function doWriteWeek(aid, wi) {
    var prog = progOf(aid);
    if (!prog) return;
    var W = prog.weeks[wi];
    if (!W) { addWeek(aid, true); return; }
    var src = writeSource(prog.weeks, wi);
    if (src < 0) { say('Nothing written before week ' + wn(prog, wi) + ': add exercises to its days, or start from a template'); return; }
    if (weekSets(W).some(isLogged)) { say('Week ' + wn(prog, wi) + ' has logged sets: what they lifted stays'); return; }
    dkPbRemember(prog, 'Write week ' + wn(prog, wi));
    var res = null;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) res = writeWeek(p.weeks, wi); });
    if (!res || !res.ok) { dropUndo(prog.id); return; }
    persistProgram(prog.id);
    setWeek(progOf(aid), wi);
    afterEdit({ scope: 'all' });
    if (S.view === 'progress') setTimeout(function () { bsShowWeek(wi, true); }, 0);
    say('Week ' + wn(prog, wi) + ' written from week ' + wn(prog, res.from) + (res.draft ? ' as a draft: ' + first((athleteOf(aid) || {}).name) + ' sees it when you publish' : '') + '. ' + undoKey() + ' undoes it');
  }
  // "Write": the weeks between the block's end and the meet, appended to this block (drafts while drafts are on; the
  // program id stays, nothing is archived), the first selected and written.
  function writeThem(aid, n) {
    var prog = progOf(aid);
    if (!prog || !(n >= 1)) return;
    if (!commitOpen()) return;
    dkPbRemember(prog, n === 1 ? 'Add a week' : 'Add ' + n + ' weeks');
    var at = -1;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) at = appendWeeks(p.weeks, n); });
    if (at < 0) { dropUndo(prog.id); return; }
    persistProgram(prog.id);
    setWeek(progOf(aid), at);
    var src = writeSource(progOf(aid).weeks, at);
    if (src < 0) { afterEdit({ scope: 'all' }); return; }
    var res = null;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) res = writeWeek(p.weeks, at); });
    persistProgram(prog.id);
    afterEdit({ scope: 'all' });
    say(plural(n, 'week') + ' added to ' + (prog.name || 'the block') + (draftsOn() ? ' as drafts' : '') + '; week ' + wn(progOf(aid), at) + ' written from week ' + wn(prog, res && res.from != null ? res.from : src) + '. ' + undoKey() + ' undoes it');
  }
  function addWeek(aid, write) {
    var prog = progOf(aid);
    if (!prog || !commitOpen()) return;
    dkPbRemember(prog, 'Add a week');
    var at = -1;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) at = appendWeeks(p.weeks, 1); });
    persistProgram(prog.id);
    setWeek(progOf(aid), at);
    if (write && writeSource(progOf(aid).weeks, at) >= 0) {
      Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) writeWeek(p.weeks, at); });
      persistProgram(prog.id);
    }
    afterEdit({ scope: 'all' });
    if (S.view === 'progress') setTimeout(function () { bsShowWeek(at, true); }, 0);   // the week just added, in view, ready to change
    say('Week ' + wn(progOf(aid), at) + ' added' + (write ? ' from week ' + wn(progOf(aid), at - 1) : '') + '. ' + undoKey() + ' undoes it');
  }
  // The week "Copy forward" starts from: the picked cell's week, else the week on now.
  function fwdWeek(prog) {
    var c = S.bsLast && wkByKey(S.bsLast);
    var w = c ? Number(c.getAttribute('data-wk')) : curWeek(prog);
    return w >= 0 && w < prog.weeks.length ? w : 0;
  }
  // Week wi copied into the week after it, every exercise a step on its own way (desk.js dkPbStep 'each': a load
  // +2.5, a % +2.5, an RPE +0.5), a week added when it is the last. Lifted sets in the next week stay.
  function copyWeekForward(aid, wi) {
    var prog = progOf(aid);
    if (!prog || !commitOpen() || typeof dkPbProgress !== 'function') return;
    if (!weekSets(prog.weeks[wi]).length) { say('Week ' + wn(prog, wi) + ' has nothing written to copy forward'); return; }
    if (wi >= prog.weeks.length - 1) {
      dkPbRemember(prog, 'Add a week');
      Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) appendWeeks(p.weeks, 1); });
      persistProgram(prog.id);
    }
    dkPbProgress(aid, wi, null, 'each', { weeks: [wi + 1] });
    afterEdit({ scope: 'all' });
    if (S.view === 'progress') setTimeout(function () { bsShowWeek(wi + 1, true); }, 0);
  }
  function copyLastWeek(aid, wi) {
    var prog = progOf(aid);
    if (!prog || wi < 1) return;
    if (weekSets(prog.weeks[wi]).some(isLogged)) { say('Week ' + wn(prog, wi) + ' has logged sets: what they lifted stays'); return; }
    dkPbRemember(prog, 'Copy week ' + wn(prog, wi - 1));
    var draft = false, had = weekSets(prog.weeks[wi]).length > 0;
    Store.update(function (s) {
      var p = s.programs.find(function (x) { return x.id === prog.id; });
      if (!p) return;
      p.weeks[wi].days = deskCopyWeekDays(p.weeks[wi - 1].days, p.weeks[wi].days);
      draft = draftWeekFrom(p.weeks, wi);
    });
    persistProgram(prog.id);
    afterEdit({ scope: 'all' });
    say('Week ' + wn(prog, wi - 1) + ' copied into week ' + wn(prog, wi) + (draft ? ' as a draft' : '') + (had ? ': what was there is replaced' : '') + '. ' + undoKey() + ' undoes it');
  }
  // What "Progress the week" would write: the week before moved on a step (desk.js dkPbStep, the same step it applies),
  // set against what week wi has now. → [{ title, lift, day, from, to, kept }]
  function progressPlan(prog, aid, wi, kind) {
    if (wi < 1 || !prog.weeks[wi] || typeof dkPbStep !== 'function') return [];
    var src = prog.weeks[wi - 1], dst = prog.weeks[wi], out = [];
    var asText = function (sets) { return gridCellText({ sets: (sets || []).filter(function (s) { return !s.extra; }).map(function (s) { return Object.assign({}, s, { weight: planWeight(s), reps: s.plannedReps || s.reps }); }) }); };
    (src.days || []).forEach(function (d, di) {
      (d.exercises || []).forEach(function (ex, ei) {
        var base = gridParseCell(gridCellText(ex), aid, ex.lift, prog) || [];
        if (!base.length || (typeof _dkPbFits === 'function' && !_dkPbFits(base, kind))) return;
        var next = dkPbStep(base, kind, 1, isMain(ex.lift) ? programMaxKg(prog, aid, ex.lift) : 0);
        var day = (dst.days || [])[di], at = day && typeof _dkPbMatch === 'function' ? _dkPbMatch(day, ex, ei) : -1, tgt = at >= 0 ? day.exercises[at] : null;
        out.push({ title: titleOf(ex), lift: ex.lift, day: d.name || '', from: tgt ? asText(tgt.sets) : '', to: asText(next), kept: !!(tgt && (tgt.sets || []).some(function (s) { return s.completed; })) });
      });
    });
    return out;
  }
  function openProgressPreview(anchor, aid, wi, kind, label) {
    var prog = progOf(aid);
    if (!prog) return;
    var plan = progressPlan(prog, aid, wi, kind);
    var pop = E('div', { class: 'dp-pop dp-progpop', role: 'dialog', 'aria-label': 'Progress week ' + wn(prog, wi) + ': what changes' });
    var hd = E('div', { class: 'dp-pop-head' });
    hd.appendChild(E('b', {}, label));
    hd.appendChild(E('span', {}, 'Week ' + wn(prog, wi - 1) + ' a step on, into week ' + wn(prog, wi)));
    pop.appendChild(hd);
    var list = E('div', { class: 'dp-pop-rows' });
    var moves = plan.filter(function (p) { return !p.kept; });
    if (!plan.length) list.appendChild(E('p', { class: 'dp-pop-note' }, kind === 'pct' ? 'Nothing in week ' + wn(prog, wi - 1) + ' is written as a %: try a load step.' : kind === 'rpe' ? 'Nothing in week ' + wn(prog, wi - 1) + ' has an RPE written.' : 'Nothing in week ' + wn(prog, wi - 1) + ' has a load to step. Try +0.5 RPE or +2.5%.'));
    plan.forEach(function (p) {
      var r = E('div', { class: 'dp-pop-row' + (p.kept ? ' is-kept' : '') });
      r.appendChild(E('i', { class: 'dp-ldot lift-' + (isMain(p.lift) ? p.lift : 'acc'), 'aria-hidden': 'true' }));
      r.appendChild(E('b', {}, p.title));
      var ch = E('span', { class: 'dp-pop-ch' });
      if (p.kept) ch.appendChild(E('span', {}, 'Lifted: it stays'));
      else { if (p.from) ch.appendChild(E('s', {}, p.from)); if (p.from) ch.appendChild(E('span', { class: 'dp-pop-arr', 'aria-hidden': 'true' }, '→')); ch.appendChild(E('span', { class: 'dp-pop-to' }, p.to)); }
      r.appendChild(ch);
      list.appendChild(r);
    });
    pop.appendChild(list);
    var ft = E('div', { class: 'dp-pop-foot' });
    var close;
    ft.appendChild(dkBtn('Cancel', { cls: 'is-quiet', onClick: function () { close(true); } }));
    if (moves.length) {
      var ap = dkBtn('Write ' + plural(moves.length, 'change'), { onClick: function () { close(false); progressWeek(aid, wi, kind); } });
      ap.classList.add('dp-pop-go');
      ft.appendChild(ap);
    }
    pop.appendChild(ft);
    close = popOpen(pop, anchor, { width: 440 });
    var go = pop.querySelector('.dp-pop-go') || pop.querySelector('.dk-btn');
    if (go) go.focus({ preventScroll: true });
  }
  // "Progress the week": the week before moved on a step into this week only (desk.js dkPbProgress, opts.weeks).
  function progressWeek(aid, wi, kind) {
    if (typeof dkPbProgress !== 'function' || wi < 1) return;
    dkPbProgress(aid, wi - 1, null, kind, { weeks: [wi] });
    afterEdit({ scope: 'all' });
  }
  function clearWeek(aid, wi) {
    var prog = progOf(aid);
    if (!prog) return;
    var lg = weekSets(prog.weeks[wi]).some(isLogged);
    var r = run({ t: 'clearWeek', wi: wi, label: 'Clear week ' + wn(prog, wi) }, { scope: 'all' });
    if (r && r.ok) say('Week ' + wn(prog, wi) + ' cleared' + (lg ? ': what was lifted stays' : '') + '. Write it again, or ' + undoKey() + ' brings it back');
  }
  function removeWeek(aid, wi) {
    var prog = progOf(aid), W = prog && prog.weeks[wi];
    if (!W || prog.weeks.length < 2) return;
    var lg = weekSets(W).some(isLogged);
    if (lg && !confirm('Week ' + wn(prog, wi) + ' has logged sets. Remove it anyway? Undo brings it back.')) return;
    dkPbRemember(prog, 'Remove week ' + wn(prog, wi));
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) { p.weeks.splice(wi, 1); keepDraftsTrailing(p.weeks); } });
    persistProgram(prog.id);
    setWeek(progOf(aid), Math.max(0, wi - 1));
    afterEdit({ scope: 'all' });
    say('Week ' + wn(prog, wi) + ' removed. ' + undoKey() + ' brings it back');
  }
  // Publish week wi (and every draft before it): saved, and the heads-up the desk's Notify always sent (dkPublish →
  // notifyAthleteAssigned), naming the first week they can now see ("Week 3 from Sam"). The demo only says so. The
  // week's tile turns Live for a moment. The phone's ⋯ and Today's job call this too. → how many weeks it published
  function publishWeek(aid, wi, o) {   // o.quiet: Programs' batch Send (o.result: dkPublish's promise)
    var prog = progOf(aid);
    if (!prog) return 0;
    var n = 0, firstWk = null;
    if (typeof dkPbRemember === 'function' && isDeskNow()) dkPbRemember(prog, 'Publish week ' + wn(prog, wi));
    Store.update(function (s) {
      var p = (s.programs || []).find(function (x) { return x.id === prog.id; });
      if (!p) return;
      var at = (p.weeks || []).findIndex(function (w, i) { return i <= wi && typeof weekIsDraft === 'function' && weekIsDraft(w); });
      n = publishDraftWeeks(p.weeks, wi);
      if (n && at >= 0) firstWk = wn(p, at);
    });
    if (!n) { if (isDeskNow()) dropUndo(prog.id); say('Week ' + wn(prog, wi) + ' is already published'); return 0; }
    persistProgram(prog.id);
    var a = athleteOf(aid) || { name: '' };
    if (o && o.quiet && typeof dkPublish === 'function') { o.result = dkPublish(aid, { quiet: true, week: firstWk }); return n; }
    if (isDeskNow() && typeof dkPublish === 'function') dkPublish(aid, { quietDemo: true, week: firstWk });
    else if (!window._demoMode && typeof notifyAthleteAssigned === 'function') { try { notifyAthleteAssigned(aid, firstWk ? { week: firstWk } : undefined); } catch (e) {} }
    say(window._demoMode ? 'Week ' + wn(prog, wi) + ' published in the demo. Nothing leaves this page.' : 'Week ' + wn(prog, wi) + ' published. ' + first(a.name) + ' gets a heads-up.');
    if (isDeskNow() && S.root && S.root.isConnected && S.aid === aid) { S.pub = { prog: prog.id, wi: wi, at: Date.now() }; afterEdit({ scope: 'all' }); setTimeout(function () { if (S.pub && Date.now() - S.pub.at >= 3900 && S.root && S.root.isConnected) { S.pub = null; refreshSum(); } }, 4000); }
    return n;
  }
  function isDeskNow() { return typeof isDesk === 'function' && isDesk(); }

  /* ---------- last week's suggestions: Take, Not now, Take all ---------- */
  function takeSuggestions(aid, wi, rows) {
    var prog = progOf(aid), rev = deskWeekReview(prog);
    if (rev.nextIdx !== wi) return;
    var edits = rows.map(function (x) { return deskSuggestionEdit(prog, wi, x); }).filter(Boolean);
    if (!edits.length) { say('Nothing to take: those sets were changed or logged'); return; }
    dkPbRemember(prog, edits.length === 1 ? 'Take a suggestion' : 'Take ' + edits.length + ' suggestions');
    var n = 0;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (p) n = deskApplyNextWeek(p.weeks, wi, edits); });
    persistProgram(prog.id);
    afterEdit({ scope: 'all' });
    say(n ? plural(n, 'suggestion') + ' written into week ' + wn(prog, wi) : 'Nothing changed');
  }
  function sugWords(x) {
    var lg = x.logged, said = typeof dkSugText === 'function' ? dkSugText(x.suggest, x) : '';
    if (/\d$/.test(said)) said += ' ' + unitTag();
    var ev = lg ? 'lifted ' + (lg.weight > 0 ? showKg(lg.weight) + ' × ' : '') + lg.reps + (lg.rpe != null ? ' @' + n2(lg.rpe) : '') : '';
    if (ev && x.delta != null && Math.abs(x.delta) >= 0.25) ev += ', ' + (x.delta > 0 ? '+' : '−') + n2(Math.abs(x.delta)) + (x.delta > 0 ? ' over' : ' under') + ' what you wrote';
    return { said: said, ev: ev };
  }
  function openSugPop(anchor, aid) {
    var prog = progOf(aid), sug = prog && pendingSuggestions(prog);
    if (!sug) { closePop(); return; }
    if (S.pop && S.pop.anchor === anchor) { closePop(); return; }
    var pop = E('div', { class: 'dp-pop dp-sugpop', role: 'dialog', 'aria-label': 'Suggestions for week ' + wn(prog, sug.wi) });
    var hd = E('div', { class: 'dp-pop-head' });
    hd.appendChild(E('b', {}, 'From how week ' + wn(prog, Math.max(0, sug.last)) + ' was lifted'));
    hd.appendChild(E('span', {}, 'Into week ' + wn(prog, sug.wi) + ': take one, or all'));
    pop.appendChild(hd);
    var list = E('div', { class: 'dp-pop-rows' });
    var reopen = function () { setTimeout(function () { var c = S.root && S.root.querySelector('.dp-sugchip'); if (c) openSugPop(c, aid); }, 0); };
    sug.rows.forEach(function (x) {
      var w = sugWords(x);
      var r = E('div', { class: 'dp-pop-row is-sug' });
      r.appendChild(E('i', { class: 'dp-ldot lift-' + (isMain(x.lift) ? x.lift : 'acc'), 'aria-hidden': 'true' }));
      var tx = E('span', { class: 'dp-pop-tx' });
      tx.appendChild(E('b', {}, x.title || ''));
      tx.appendChild(E('span', { class: 'dp-pop-say' }, w.said));
      if (w.ev) tx.appendChild(E('span', { class: 'dp-pop-ev' }, w.ev));
      r.appendChild(tx);
      var later = dkBtn('Not now', { cls: 'is-quiet', onClick: function () {
        var k = prog.id + ':' + sug.wi;
        S.sugSkip[k] = S.sugSkip[k] || {}; S.sugSkip[k][x.key] = 1;
        closePop(false);
        if (S.root) fill(S.root);
        repaintHead();
        reopen();
      } });
      var take = dkBtn('Take', { onClick: function () { closePop(false); if (S.wi !== sug.wi) pickWeek(sug.wi, false); takeSuggestions(aid, sug.wi, [x]); reopen(); } });
      r.appendChild(later);
      r.appendChild(take);
      list.appendChild(r);
    });
    pop.appendChild(list);
    var ft = E('div', { class: 'dp-pop-foot' });
    ft.appendChild(dkBtn('Not now', { cls: 'is-quiet', onClick: function () { S.sugOff[prog.id + ':' + sug.wi] = 1; closePop(true); if (S.root) fill(S.root); repaintHead(); } }));
    ft.appendChild(dkBtn(sug.rows.length === 1 ? 'Take it' : 'Take all ' + sug.rows.length, { onClick: function () { closePop(false); if (S.wi !== sug.wi) pickWeek(sug.wi, false); takeSuggestions(aid, sug.wi, sug.rows); } }));
    pop.appendChild(ft);
    popOpen(pop, anchor, { width: 460, alignRight: true });
    var f = pop.querySelector('.dp-pop-row .dk-btn:not(.is-quiet)');
    if (f) f.focus({ preventScroll: true });
  }

  /* ---------- popovers (the picker, the suggestions, Progress's preview): one at a time, from their trigger ---------- */
  function closePop(back) { if (S.pop && S.pop.close) S.pop.close(back); S.pop = null; }
  // o: { width, alignRight }. → close(back): back = the focus returns to the trigger.
  function popOpen(pop, anchor, o) {
    o = o || {};
    closePop();
    if (typeof closeDkMenus === 'function') closeDkMenus();
    if (o.width) pop.style.width = o.width + 'px';
    document.body.appendChild(pop);
    var place = function () {
      if (!anchor.isConnected) return;
      // 17 Dec: never over what opened it: the side with room; a tall one gets that room and scrolls inside
      pop.style.maxHeight = '';
      var r = anchor.getBoundingClientRect(), mw = pop.offsetWidth, mh = pop.offsetHeight;
      var below = window.innerHeight - r.bottom - 16, above = r.top - 16;
      var up = mh > below && below < 180 && above > below;   // below its button unless there's truly no room there
      var room = up ? above : below;
      if (mh > room) { pop.style.maxHeight = Math.max(140, room) + 'px'; mh = pop.offsetHeight; }
      // inside the card it was opened from, 8 px in
      var card = anchor.closest('#programArea') ? document.getElementById('programArea').getBoundingClientRect() : { left: 0, right: window.innerWidth };
      var left = o.alignRight ? r.right - mw : r.left;
      pop.style.left = Math.max(card.left + 8, Math.min(card.right - mw - 8, left)) + 'px';
      pop.style.top = (up ? r.top - mh - 8 : r.bottom + 8) + 'px';
      pop.style.transformOrigin = (o.alignRight ? 'right ' : 'left ') + (up ? 'bottom' : 'top');
    };
    place();
    anchor.setAttribute('aria-expanded', 'true');
    if (!reduced() && pop.animate) pop.animate([{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    var closed = false;
    var outside = function (e) { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(false); };
    var onKey = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(true); } };
    var onScroll = function () { place(); };
    var close = function (back) {
      if (closed) return;
      closed = true;
      document.removeEventListener('mousedown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScroll);
      var sc = document.getElementById('programArea'); if (sc) sc.removeEventListener('scroll', onScroll);
      anchor.setAttribute('aria-expanded', 'false');
      pop.remove();
      if (back && anchor.isConnected) anchor.focus({ preventScroll: true });
      if (S.pop && S.pop.el === pop) S.pop = null;
    };
    setTimeout(function () { if (!closed) document.addEventListener('mousedown', outside, true); }, 0);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onScroll);
    var sc0 = document.getElementById('programArea'); if (sc0) sc0.addEventListener('scroll', onScroll, { passive: true });
    S.pop = { el: pop, close: close, anchor: anchor };
    return close;
  }

  /* ---------- + Add exercise: a searchable picker ---------- */
  var GROUP_WORD = { recent: 'In this block', squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift', push: 'Push', pull: 'Pull', legs: 'Legs' };
  // ctx: { aid, wi, di, dayId, dayName, dayKey, team: { T, W } | null }
  function openPicker(anchor, ctx) {
    if (S.pop && S.pop.anchor === anchor) { closePop(true); return; }
    var team = ctx.team || null, prog = team ? null : progOf(ctx.aid);
    var weeks = team ? (team.T.weeks || []) : prog ? prog.weeks : [];
    var recent = [];
    for (var i = Math.min(weeks.length - 1, ctx.wi + 1); i >= 0; i--) ((weeks[i] || {}).days || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { recent.push(e); }); });
    var items = pickerItems({ recent: recent });
    var uid0 = 'dpPick' + Date.now().toString(36);
    var pop = E('div', { class: 'dp-pop dp-picker', role: 'dialog', 'aria-label': 'Add an exercise to ' + ctx.dayName });
    var sw = E('label', { class: 'dp-pick-search' });
    sw.insertAdjacentHTML('beforeend', IC.search);
    var inp = E('input', { type: 'text', class: 'dp-pick-in', placeholder: 'Find one, or type it: Paused squat 3x4 @7', 'aria-label': 'Find an exercise, or type it with its sets', autocomplete: 'off', spellcheck: 'false',
      role: 'combobox', 'aria-expanded': 'true', 'aria-controls': uid0, 'aria-autocomplete': 'list' });
    sw.appendChild(inp);
    pop.appendChild(sw);
    var list = E('div', { class: 'dp-pick-list', role: 'listbox', id: uid0, 'aria-label': 'Exercises' });
    pop.appendChild(list);
    pop.appendChild(E('div', { class: 'dp-pick-foot', 'aria-hidden': 'true' }, E('span', {}, '↑ ↓ choose'), E('span', {}, '↵ add'), E('span', {}, 'Esc close')));
    var shown = [], active = 0, close;
    var paint = function () {
      var typed = splitTyped(inp.value), q = typed.name;
      shown = pickerSearch(items, q).slice(0, 80);
      if (q && !shown.some(function (x) { return normQ(x.title) === normQ(q); })) shown.push({ key: 'custom', custom: true, title: q, lift: 'other' });
      if (active >= shown.length) active = Math.max(0, shown.length - 1);
      list.innerHTML = '';
      var lastG = null;
      shown.forEach(function (x, k) {
        if (!q && x.group !== lastG) { lastG = x.group; list.appendChild(E('div', { class: 'dp-pick-grp', role: 'presentation' }, GROUP_WORD[x.group] || '')); }
        var opt = E('div', { class: 'dp-pick-opt' + (k === active ? ' is-on' : ''), role: 'option', id: uid0 + '-' + k, 'aria-selected': String(k === active) });
        // 17 Dec, one picker for the Block and the Week: the name (the three lifts in their colours), what it is on the right
        if (x.custom) opt.appendChild(E('span', { class: 'dp-pick-t' }, 'Add “' + x.title + '”'));
        else opt.appendChild(E('span', { class: 'dp-pick-t' + (isMain(x.lift) ? ' lift-' + x.lift : '') }, x.title));
        if (typed.rx && k === active) opt.appendChild(E('span', { class: 'dp-pick-rx' }, typed.rx));
        opt.appendChild(E('span', { class: 'dp-pick-k' }, x.custom ? 'As you wrote it' : x.group === 'recent' ? 'In this block' : isMain(x.lift) ? (x.variant === 'Competition' ? 'Competition' : 'Variant') : 'Accessory'));
        opt.addEventListener('mousedown', function (e) { e.preventDefault(); });
        opt.addEventListener('click', function () { active = k; choose(); });
        opt.addEventListener('mousemove', function () { if (active !== k) { active = k; mark(); } });
        list.appendChild(opt);
      });
      mark();
    };
    var mark = function () {
      list.querySelectorAll('.dp-pick-opt').forEach(function (o2) { var on = o2.id === uid0 + '-' + active; o2.classList.toggle('is-on', on); o2.setAttribute('aria-selected', String(on)); });
      inp.setAttribute('aria-activedescendant', shown.length ? uid0 + '-' + active : '');
      var on = list.querySelector('.dp-pick-opt.is-on');
      if (on) { var lr = list.getBoundingClientRect(), orr = on.getBoundingClientRect(); if (orr.top < lr.top + 28) list.scrollTop -= lr.top + 28 - orr.top; else if (orr.bottom > lr.bottom) list.scrollTop += orr.bottom - lr.bottom; }
    };
    var choose = function () {
      var x = shown[active];
      if (!x) return;
      var typed = splitTyped(inp.value);
      var me;
      if (x.custom) {
        var said = typed.name.replace(/\bpause\b/i, 'Paused').replace(/\bcg\b/i, 'Close Grip').replace(/\bclose-grip\b/i, 'Close Grip');
        me = typeof matchExercise === 'function' ? matchExercise(said) : { lift: 'other', variant: '', exerciseName: typed.name };
      } else me = { lift: x.lift, variant: x.variant || '', exerciseName: x.exerciseName || '' };
      var sets = [];
      if (typed.rx) {
        sets = team ? dsParseMaster(typed.rx, me.lift) : gridParseCell(typed.rx, ctx.aid, me.lift, prog);
        if (sets == null) { inp.classList.add('is-bad'); say(gridCellProblem(typed.rx, team ? null : ctx.aid, me.lift, team ? null : prog) || 'The sets need sets x reps, like 3x5 @8'); return; }
        if (!team) gridCheckSay(inp, typed.rx, ctx.aid, me.lift, prog);
      }
      if (ctx.onPick) { close(false); ctx.onPick(me, sets); return; }
      var ex = newExercise(me.lift, me.variant, me.exerciseName);
      ex.sets = sets;
      var title = titleOf(ex);
      close(false);
      var kp = team ? 't' + ctx.wi : String(ctx.wi);
      var want = sets.length ? kp + ':' + ex.id + ':' + sets[0].id + ':n' : kp + ':' + ex.id + '::w';
      var op = { t: 'addEx', wi: ctx.wi, di: ctx.di, dayId: ctx.dayId, ex: ex, label: 'Add ' + title };
      if (team) teamRun(team.T, op, want, 'enter:' + ex.id);
      else run(op, { scope: 'all', want: want, enter: ex.id });
    };
    inp.addEventListener('input', function () { active = 0; inp.classList.remove('is-bad'); paint(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; mark(); } return; }
      if (e.key === 'Enter') { e.preventDefault(); choose(); return; }
      if (e.key === 'Tab') close(false);
    });
    paint();
    close = popOpen(pop, anchor, { width: 380 });
    inp.focus({ preventScroll: true });
  }
  /* ---------- drag an exercise: within its day or to another day (pointer events, a ghost, a drop line) ----------
     The ghost follows the pointer from where it was grabbed; a line shows where it lands; near the top or the bottom the
     week scrolls; Esc puts it back. Lifted exercises stay on the day they were lifted. From the keys: ⋯ › Move up, Move
     down, Move to day. */
  function gripDown(e, aid, wi, di, exId) {
    if (e.button !== 0 || S.drag) return;
    var grip = e.currentTarget, blk = grip.closest('.dp-ex');
    if (!blk || !commitOpen()) return;
    e.preventDefault();
    if (blk.classList.contains('is-lock')) { say('Lifted: it stays on the day it was lifted'); return; }
    var r = blk.getBoundingClientRect();
    S.drag = { aid: aid, wi: wi, di: di, exId: exId, blk: blk, grip: grip, id: e.pointerId, x0: e.clientX, y0: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, w: r.width, on: false, ghost: null, line: null, target: null, raf: 0, y: e.clientY };
    try { grip.setPointerCapture(e.pointerId); } catch (x) {}
    grip.addEventListener('pointermove', dragMove);
    grip.addEventListener('pointerup', dragEnd);
    grip.addEventListener('pointercancel', dragCancel);
    document.addEventListener('keydown', dragKey, true);
  }
  function dragStart(d) {
    d.on = true;
    var g = E('div', { class: 'dp-ghost', 'aria-hidden': 'true' });
    g.style.width = Math.min(d.w, 560) + 'px';
    var hd = d.blk.querySelector('.dp-ex-head');
    if (hd) g.appendChild(hd.cloneNode(true));
    var n = d.blk.querySelectorAll('.dp-line').length;
    g.appendChild(E('div', { class: 'dp-ghost-sub' }, n ? plural(n, 'line') + ' of sets' : 'Nothing written yet'));
    document.body.appendChild(g);
    d.ghost = g;
    d.line = E('div', { class: 'dp-dropline', 'aria-hidden': 'true' });
    document.body.appendChild(d.line);
    d.blk.classList.add('is-dragging');
    document.documentElement.classList.add('dp-dragging');
    var tick = function () { if (!S.drag || !S.drag.on) return; autoScroll(S.drag.y); S.drag.raf = requestAnimationFrame(tick); };
    d.raf = requestAnimationFrame(tick);
  }
  function dragMove(e) {
    var d = S.drag;
    if (!d || e.pointerId !== d.id) return;
    d.y = e.clientY;
    if (!d.on) { if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 5) return; dragStart(d); }
    // Held where it was grabbed: the handle sits at the right end, so the ghost hangs to the pointer's left.
    d.ghost.style.transform = 'translate(' + Math.round(e.clientX - Math.min(d.gx, d.ghost.offsetWidth - 24)) + 'px,' + Math.round(e.clientY - Math.min(d.gy, 24)) + 'px)';
    d.target = dropAt(e.clientX, e.clientY, d);
    paintDrop(d);
  }
  // Where a drop lands: the day card under the pointer (a rest day takes nothing), and the place among its exercises.
  // → { di, dayId, ei (counted without the one moving), top, left, width } | null
  function dropAt(x, y, d) {
    if (!S.root) return null;
    var cards = Array.prototype.slice.call(S.root.querySelectorAll('.dp-day:not(.is-rest)'));
    if (!cards.length) return null;
    var card = null, best = Infinity;
    cards.forEach(function (c) { var r = c.getBoundingClientRect(), dist = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (dist < best) { best = dist; card = c; } });
    if (!card || best > 160) return null;
    var di = Number(card.getAttribute('data-di')), prog = progOf(d.aid), D = prog && prog.weeks[d.wi] && prog.weeks[d.wi].days[di];
    if (!D) return null;
    var blks = Array.prototype.slice.call(card.querySelectorAll('.dp-ex')).filter(function (b) { return b !== d.blk; });
    var ei = 0, top, cr = card.getBoundingClientRect();
    blks.forEach(function (b) { var r = b.getBoundingClientRect(); if (y > r.top + r.height / 2) ei++; });
    if (!blks.length) { var ad = card.querySelector('.dp-addex'); top = ad ? ad.getBoundingClientRect().top - 6 : cr.top + 60; }
    else if (ei < blks.length) top = blks[ei].getBoundingClientRect().top;
    else top = blks[blks.length - 1].getBoundingClientRect().bottom;
    return { di: di, dayId: D.id, ei: ei, top: top, left: cr.left + 20, width: cr.width - 40 };
  }
  function paintDrop(d) {
    var t = d.target;
    if (!t) { d.line.style.opacity = '0'; return; }
    d.line.style.opacity = '1';
    d.line.style.transform = 'translate(' + Math.round(t.left) + 'px,' + Math.round(t.top - 1) + 'px)';
    d.line.style.width = Math.round(t.width) + 'px';
  }
  function autoScroll(y) {
    var sc = document.getElementById('programArea');
    if (!sc) return;
    var r = sc.getBoundingClientRect(), topEdge = r.top + stickyTop(sc) + 40, v = 0;
    if (y < topEdge) v = -Math.min(18, (topEdge - y) / 3);
    else if (y > r.bottom - 56) v = Math.min(18, (y - (r.bottom - 56)) / 3);
    if (v) { sc.scrollTop += v; if (S.drag && S.drag.on) { S.drag.target = dropAt(S.drag.x0, y, S.drag); paintDrop(S.drag); } }
  }
  function dragKey(e) { if (e.key === 'Escape' && S.drag) { e.preventDefault(); e.stopImmediatePropagation(); dragCancel(); } }
  function dragCleanup() {
    var d = S.drag;
    if (!d) return null;
    S.drag = null;
    cancelAnimationFrame(d.raf);
    d.grip.removeEventListener('pointermove', dragMove);
    d.grip.removeEventListener('pointerup', dragEnd);
    d.grip.removeEventListener('pointercancel', dragCancel);
    document.removeEventListener('keydown', dragKey, true);
    try { d.grip.releasePointerCapture(d.id); } catch (x) {}
    if (d.ghost) d.ghost.remove();
    if (d.line) d.line.remove();
    if (d.blk) d.blk.classList.remove('is-dragging');
    document.documentElement.classList.remove('dp-dragging');
    return d;
  }
  function dragCancel() { dragCleanup(); }
  function dragEnd(e) {
    var d = S.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    var on = d.on, t = d.target;
    dragCleanup();
    if (!on || !t) return;
    var prog = progOf(d.aid), D = prog && prog.weeks[d.wi] && prog.weeks[d.wi].days[d.di];
    var ei = D ? (D.exercises || []).findIndex(function (x) { return String(x.id) === String(d.exId); }) : -1;
    if (ei < 0) return;
    if (t.di === d.di && t.ei === ei) return;
    var ex = D.exercises[ei], to = prog.weeks[d.wi].days[t.di];
    run({ t: 'moveExTo', wi: d.wi, di: d.di, ei: ei, exId: d.exId, toDi: t.di, toDayId: t.dayId, toEi: t.ei, label: 'Move ' + titleOf(ex) + (t.di !== d.di ? ' to ' + (to.name || 'Day ' + (t.di + 1)) : '') }, { scope: 'all', flash: String(d.exId) });
  }

  /* ---------- Preview: the week as the lifter's Train shows it, read-only, beside the editor ---------- */
  function togglePreview(on) {
    S.pv = on == null ? !S.pv : !!on;
    if (S.pv) S.pvDay = null;
    paintPreview();
    var b = S.head && S.head.querySelector('.dp-pvbtn');
    if (b) b.setAttribute('aria-pressed', String(!!S.pv));
  }
  function paintPreview() {
    var host = document.getElementById('dpPv');
    var prog = progOf(S.aid);
    var on = S.pv && prog && (prog.weeks || []).length && isDeskNow() && typeof _dk !== 'undefined' && _dk.screen === 'programs' && S.root && S.root.isConnected;
    if (!on) {
      if (host) host.remove();
      document.documentElement.classList.remove('dp-pv-on');
      if (S.pv && !(S.root && S.root.isConnected)) S.pv = false;
      return;
    }
    var fresh = !host;
    if (fresh) { host = E('aside', { id: 'dpPv', class: 'dp-pv', 'aria-label': 'Preview: the week as the lifter sees it' }); document.body.appendChild(host); }
    document.documentElement.classList.add('dp-pv-on');
    var a = athleteOf(S.aid) || { name: '' }, wi = S.wi, W = prog.weeks[wi], env = envFor(prog, S.aid);
    var m = model(prog.weeks, wi, env);
    var train = m.days.filter(function (d) { return !d.rest && d.exercises.length; });
    if (S.pvDay == null || !train.some(function (d) { return d.idx === S.pvDay; })) { var nx = train.find(function (d) { return d.sum.status !== 'done'; }) || train[0]; S.pvDay = nx ? nx.idx : null; }
    host.innerHTML = '';
    var hd = E('div', { class: 'dp-pv-head' });
    hd.appendChild(E('div', { class: 'dp-pv-ttl' }, E('b', {}, 'As ' + first(a.name) + ' sees it'), E('span', {}, 'Train, in the app · read only')));
    var x = E('button', { type: 'button', class: 'dp-tool dp-pv-x', 'aria-label': 'Close the preview', html: IC.x });
    tip(x, 'Close', 'Esc');
    x.addEventListener('click', function () { togglePreview(false); var b = S.head && S.head.querySelector('.dp-pvbtn'); if (b) b.focus({ preventScroll: true }); });
    hd.appendChild(x);
    host.appendChild(hd);
    var ph = E('div', { class: 'dp-pv-phone' });
    var sc = E('div', { class: 'dp-pv-screen' });
    var day = m.days.find(function (d) { return d.idx === S.pvDay; });
    sc.appendChild(E('div', { class: 'dp-pv-eye' }, (env.starts[wi] ? fmtRange(env.starts[wi], isoAdd(env.starts[wi], 6)) + ' · ' : '') + 'Week ' + wn(prog, wi)));
    sc.appendChild(E('div', { class: 'dp-pv-day' }, day ? day.name || 'Day ' + (day.idx + 1) : 'No sessions'));
    if (isDraft(W)) sc.appendChild(E('div', { class: 'dp-pv-draft' }, E('b', {}, 'A draft'), E('span', {}, first(a.name) + ' doesn’t see week ' + wn(prog, wi) + ' until you publish it. This is how it will read.')));
    if (train.length > 1) {
      var pills = E('div', { class: 'dp-pv-pills', role: 'tablist', 'aria-label': 'Days' });
      train.forEach(function (d) {
        var onD = d.idx === S.pvDay;
        var p = E('button', { type: 'button', role: 'tab', 'aria-selected': String(onD), class: 'dp-pv-pill' + (onD ? ' is-on' : '') + (d.sum.status === 'done' ? ' is-done' : '') }, shortDay(d.name, d.idx));
        p.addEventListener('click', function () { S.pvDay = d.idx; paintPreview(); });
        pills.appendChild(p);
      });
      sc.appendChild(pills);
    }
    if (day) {
      sc.appendChild(E('div', { class: 'dp-pv-sec' }, 'The session'));
      var D = W.days[day.idx];
      (D.exercises || []).forEach(function (ex, ei) {
        var X = day.exercises[ei], sets = (ex.sets || []).filter(function (s) { return !s.extra; });
        var card = E('div', { class: 'dp-pv-card lift-' + (X.main ? X.lift : 'acc') });
        var ch = E('div', { class: 'dp-pv-chead' });
        var lt = liftTile(X); lt.classList.add('is-lg'); ch.appendChild(lt);
        var nm = E('div', { class: 'dp-pv-cname' }, E('b', {}, X.title));
        if (X.tag) nm.appendChild(E('span', {}, (LIFT_LABELS[X.lift] || 'Main lift') + ' variation'));
        ch.appendChild(nm);
        ch.appendChild(E('span', { class: 'dp-pv-ring' }, E('b', {}, String(sets.filter(function (s) { return s.completed; }).length)), E('span', {}, '/' + sets.length)));
        card.appendChild(ch);
        if (X.note) card.appendChild(E('p', { class: 'dp-pv-cue' }, E('b', {}, 'Coach '), X.note));
        sets.forEach(function (s, k) {
          var r = E('div', { class: 'dp-pv-set' + (s.completed ? ' is-done' : '') });
          r.appendChild(E('span', { class: 'dp-pv-n' }, String(k + 1)));
          var w = Number(planWeight(s)) || 0, est = !w && X.main ? env.estKg(ex, s) : 0, reps = Number(s.plannedReps || s.reps) || 0;
          var ld = E('span', { class: 'dp-pv-load' });
          if (w || est) { ld.appendChild(E('b', {}, (est ? '~' : '') + showKg(w || est))); ld.appendChild(E('small', {}, ' ' + env.unit + ' ')); }
          ld.appendChild(E('i', {}, '× '));
          ld.appendChild(E('b', {}, String(reps)));
          var info = E('span', { class: 'dp-pv-info' }, ld);
          var f = fieldTags(s);
          if (f.length || (!w && !est)) info.appendChild(E('span', { class: 'dp-pv-f' }, (!w && !est ? 'Load by feel' + (f.length ? ' · ' : '') : '') + f.join(' · ')));
          r.appendChild(info);
          var t = topRpe(s);
          if (t != null) { r.appendChild(E('span', { class: 'dp-pv-rpe' }, s.rir ? n2(10 - t) + ' RIR' : String(n2(t)))); }
          r.appendChild(E('span', { class: 'dp-pv-o' + (s.completed ? ' is-done' : ''), html: s.completed ? IC.check : '' }));
          card.appendChild(r);
        });
        sc.appendChild(card);
      });
    } else sc.appendChild(E('p', { class: 'dp-pv-none' }, 'Nothing to lift in week ' + wn(prog, wi) + ' yet.'));
    ph.appendChild(sc);
    host.appendChild(ph);
    if (fresh) {
      host.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); togglePreview(false); var b = S.head && S.head.querySelector('.dp-pvbtn'); if (b) b.focus({ preventScroll: true }); } });
      if (!reduced() && host.animate) host.animate([{ opacity: 0, transform: 'translateX(16px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
    }
  }

  /* ---------- Print the week: ink on white, one day per block, the lifter, the block and the dates ---------- */
  // o.noDialog: build the page only (the flows emulate print media). The browser's own ⌘P on Programs prints it too.
  function printWeek(o) {
    o = o || {};
    var prog = progOf(S.aid);
    if (!prog || !commitOpen()) return null;
    var a = athleteOf(S.aid) || { name: '' }, wi = S.wi, W = prog.weeks[wi], env = envFor(prog, S.aid), m = model(prog.weeks, wi, env);
    var host = document.getElementById('dpPrint');
    if (!host) { host = E('div', { id: 'dpPrint', class: 'dp-print' }); document.body.appendChild(host); }
    host.innerHTML = '';
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, S.aid) : null;
    var st = env.starts[wi];
    host.appendChild(E('h1', {}, a.name || 'Lifter'));
    host.appendChild(E('p', { class: 'dp-pr-sub' }, [prog.name || 'Program', 'Week ' + wn(prog, wi) + ' of ' + prog.weeks.length, st ? fmtRange(st, isoAdd(st, 6)) : '', meet ? meet.name + ' ' + fmtDay(meet.date) : ''].filter(Boolean).join(' · ')));
    var mx = MAIN.map(function (L) { var v = programMaxKg(prog, S.aid, L); return v > 0 ? (LIFT_LABELS[L] || L) + ' ' + showKg(v) : ''; }).filter(Boolean);
    if (mx.length) host.appendChild(E('p', { class: 'dp-pr-sub' }, 'Maxes: ' + mx.join(' · ') + ' ' + env.unit));
    m.days.forEach(function (d) {
      var sec = E('div', { class: 'dp-pr-day' });   // a div: every <section> outside a pane is padded (CLAUDE.md gotcha)
      sec.appendChild(E('h2', {}, (d.name || 'Day ' + (d.idx + 1)) + (d.sum.date ? ' · ' + fmtDay(d.sum.date) : '') + (d.rest ? '' : ' · ' + plural(d.sum.sets, 'set') + (d.sum.minutes ? ' · about ' + d.sum.minutes + ' min' : ''))));
      if (d.rest) { sec.appendChild(E('p', { class: 'dp-pr-line' }, 'No training')); host.appendChild(sec); return; }
      d.exercises.forEach(function (x) {
        var ex = E('div', { class: 'dp-pr-ex' });
        ex.appendChild(E('h3', {}, x.title + (x.maxKg ? '  (max ' + showKg(x.maxKg) + ' ' + env.unit + ')' : '')));
        x.lines.forEach(function (ln) {
          var lv = loadView(ln.load, ln.g, env);
          ex.appendChild(E('p', { class: 'dp-pr-line' }, [roleWord(ln.role), ln.sets + ' × ' + ln.reps, lv.rest ? lv.rest + ' ' + env.unit : lv.est ? lv.ph + ' ' + env.unit : '', effortView(ln, env).rest, fieldTags(ln.g).join(', '), ln.lifted ? 'Lifted ' + ln.lifted.text : ''].filter(Boolean).join('   ')));
        });
        if (!x.lines.length) ex.appendChild(E('p', { class: 'dp-pr-line' }, 'Nothing written'));
        if (x.note) ex.appendChild(E('p', { class: 'dp-pr-cue' }, 'Cue: ' + x.note));
        sec.appendChild(ex);
      });
      host.appendChild(sec);
    });
    host.appendChild(E('p', { class: 'dp-pr-foot' }, 'Printed ' + fmtDay(env.today) + ' from POWALIFTA'));
    document.documentElement.classList.add('dp-printing');
    if (!o.noDialog) { try { window.print(); } catch (e) {} }
    return host;
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('beforeprint', function () {
      if (document.documentElement.classList.contains('dp-printing')) return;
      if (isDeskNow() && typeof _dk !== 'undefined' && _dk.screen === 'programs' && S.root && S.root.isConnected && S.view !== 'progress') printWeek({ noDialog: true });
    });
    window.addEventListener('afterprint', function () { document.documentElement.classList.remove('dp-printing'); });
  }

  /* ---------- ‹ › and J/K: the next lifter, in the list's own order ---------- */
  function order() {
    var rows = listRows();
    return rows.write.concat(rows.rest).map(function (x) { return x.a.id; });
  }
  function step(dir) {
    if (!commitOpen()) return;
    if (onTpl()) {   // J K on a template: the next one of yours
      var meS = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null, mine = (Store.get().programTemplates || []).filter(function (t) { return t.coachId === meS; }).map(function (t) { return t.id; });
      if (mine.length > 1) go2tpl(mine[(mine.indexOf(_dk.pbTpl) + dir + mine.length) % mine.length]);
      return;
    }
    var ids = order(), cur = typeof dkPbAthleteId === 'function' ? dkPbAthleteId() : S.aid;
    if (!ids.length) return;
    var i = ids.indexOf(cur), j = i < 0 ? 0 : (i + dir + ids.length) % ids.length;
    openLifter(ids[j]);
  }
  // What a list row's click does, exactly once (no change event: #progAthlete's inline onchange would draw twice).
  // A day of a lifter's week, from their page (desk-day.js, The week): Programs on that lifter, that week, that day's card
  // in view (wi / di null: the week they're in, its top).
  function openDay(aid, wi, di) {
    if (typeof deskGo === 'function' && (typeof _dk === 'undefined' || _dk.screen !== 'programs')) { S.keepEditor = true; S.over = false; deskGo('programs'); }
    openLifter(aid);
    var go = function () {
      var prog = progOf(aid);
      if (!prog || S.aid !== aid) return;
      if (wi != null && wi >= 0 && wi < (prog.weeks || []).length && S.wi !== wi) pickWeek(wi, false);
      if (di != null && di >= 0) jumpTo(di);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { requestAnimationFrame(go); }); else setTimeout(go, 30);
  }
  // The week a lifter opens on (the owner, 13 Nov: "Programs opens on the next week to write"): a draft to publish, the
  // week last week's suggestions go into, else the first empty week after the one they're in; -1: the week they're in.
  function writeWi(prog) {
    var weeks = (prog && prog.weeks) || [];
    if (!weeks.length) return -1;
    var dr = weeks.findIndex(function (w) { return isDraft(w) && weekSets(w).length; });
    if (dr >= 0) return dr;
    var sug = pendingSuggestions(prog);
    if (sug && sug.wi >= 0 && sug.wi < weeks.length) return sug.wi;
    var now = typeof dkPbNow === 'function' && typeof dkPbStarts === 'function' ? dkPbNow(prog, dkPbStarts(prog)).now : -1;
    if (now < 0) return -1;
    for (var i = now + 1; i < weeks.length; i++) if (!weekSets(weeks[i]).length) return i;
    return -1;
  }
  function openLifter(id) {
    closePop();
    S.over = false;   // a lifter opened: the editor, never the overview
    var sel = document.getElementById('progAthlete');
    if (sel) sel.value = id;
    try { activeWeekIdx = 0; } catch (e) {}
    _dk.pbWk = null; _dk.pbInfo = null; S.sug = null; S.adopted = null; S.pvDay = null;   // they open on the week to write, else the week they're in
    loadProgram();
    pushHash();
    var t = document.querySelector('#dkPbList .dp-lrow[aria-current="true"]');
    if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- the list column: Lifters · Teams · Templates ---------- */
  function listRows() {
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    var rows = (_dk.rows || (typeof dkRowsFresh === 'function' ? dkRowsFresh() : []) || []).filter(function (r) { return r && r.athlete && (!me || r.athlete.coachId === me || !r.athlete.coachId); });
    var tw = {};
    try { if (window.CoachLifters && CoachLifters.toWriteOf) CoachLifters.toWriteOf(rows).forEach(function (w) { tw[w.r.athlete.id] = w.week; }); } catch (e) {}
    var out = { write: [], rest: [] };
    rows.forEach(function (r) {
      var prog = progOf(r.athlete.id), st = r.status || {};
      var endDay = '';
      try { var starts = prog ? dkPbStarts(prog) : []; var ls = starts[starts.length - 1]; if (ls) endDay = new Date(_addDaysISO(ls, 6) + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }); } catch (e) {}
      var nowIdx = null;
      try { if (prog && (prog.weeks || []).length) nowIdx = dkPbNow(prog, dkPbStarts(prog)).now; } catch (e) {}
      var tm = !prog && typeof dsTeamOf === 'function' ? dsTeamOf(r.athlete.id) : null;
      var s = listStatus({ prog: prog, week: st.week, reasons: r.reasons, live: !!r.live, toWrite: tw[r.athlete.id] || null, endDay: endDay, nowIdx: nowIdx, team: tm && (tm.weeks || []).length ? tm : null });
      (s.write ? out.write : out.rest).push({ a: r.athlete, r: r, s: s });
    });
    var by = function (x, y) { return String(x.a.name).localeCompare(String(y.a.name)); };
    // 15 Dec: To write in the overview's order (a draft to publish, then whatever runs out soonest, pain breaking a tie), so
    // the list column, J K and "Next:" go the way the overview reads
    var t0 = today(), key = {};
    out.write.forEach(function (x) {
      var p = progOf(x.a.id), env = p ? envFor(p, x.a.id) : null;
      var dr = p && p.weeks.some(function (w) { return isDraft(w) && weekSets(w).length; }) ? 0 : 1;
      var pain = (x.r.reasons || []).some(function (r) { return r.type === 'pain'; }) ? 0 : 1;
      // a block done comes before one that only runs out soon (nothing left to train), after nothing written at all
      key[x.a.id] = [dr, p ? (/^Block done/.test(x.s.text || '') ? -1 : runsOut(p, env, t0).key) : -1e6, pain];
    });
    out.write.sort(function (x, y) { var a = key[x.a.id], b = key[y.a.id]; return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || by(x, y); });
    out.rest.sort(by);
    return out;
  }
  function paintList(list) {
    var s = Store.get(), me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    list.innerHTML = '';
    list.classList.add('dp-list');
    var sec = list.closest('section'); if (sec) sec.classList.add('dp-on');
    var head = E('div', { class: 'dk-list-head dp-list-head' });
    // the page's title, where every list page has it: the top of its list column
    head.appendChild(E('div', { class: 'dk-title-row' }, E('h1', { class: 'dk-h1' }, 'Programs')));
    // the page's switch and the finder, as on the overview and Teams (15 Dec)
    head.appendChild(switchEl(_dk.pbMode === 'templates' ? 'templates' : 'lifters'));
    head.appendChild(findEl());
    list.appendChild(head);
    list.appendChild(E('div', { class: 'dk-lane dk-pb-rows dp-rows' }));
    // Templates: the desk's own rows (each template, and Bring a template in); Lifters: ours (dkPaintPbRows routes).
    if (typeof dkPaintPbRows === 'function') dkPaintPbRows(list); else paintRows(list);
  }
  function paintRows(list) {
    var box = list.querySelector('.dk-pb-rows');
    if (!box) return;
    box.innerHTML = '';
    var q = String(_dk.pbSearch || '').trim().toLowerCase();
    var cur = typeof dkPbAthleteId === 'function' ? dkPbAthleteId() : '';
    var R = listRows();
    var group = function (title, items) {
      items = items.filter(function (x) { return !q || String(x.a.name || '').toLowerCase().indexOf(q) >= 0; });
      if (!items.length) return;
      box.appendChild(E('div', { class: 'dp-lgrp', role: 'presentation' }, title, E('span', {}, String(items.length))));
      items.forEach(function (x) {
        var on = x.a.id === cur;
        var row = E('button', { type: 'button', class: 'dp-lrow' + (on ? ' is-sel' : '') + (x.s.text ? ' has-stat' : ''), 'aria-current': on ? 'true' : 'false' });
        row.appendChild(dkAv(x.a, 'is-sm'));
        var main = E('span', { class: 'dp-lmain' });
        main.appendChild(E('span', { class: 'dp-lname' }, x.a.name));
        // What's to write says it in ink on the second line; everyone else's block is there in grey.
        if (x.s.text) main.appendChild(E('span', { class: 'dp-lstat' + (x.s.write ? ' is-write' : '') + (/draft$/i.test(x.s.text) ? ' is-draft' : '') }, x.s.text));
        // the narrow list says the team (or block) and the week; the full line is the row's tooltip
        else { var ll0 = E('span', { class: 'dp-lline' }); if (typeof dkFitParts === 'function') dkFitParts(ll0, String(x.s.line).replace(/^([^·]+?) · [^·]+? · (week .*|done)$/, '$1 · $2').split(' · ')); else ll0.textContent = x.s.line; main.appendChild(ll0); }
        row.appendChild(main);
        tip(row, x.s.line);
        row.setAttribute('aria-label', x.a.name + ', ' + x.s.line + (x.s.text ? ', ' + x.s.text : ''));
        hold(row);
        row.addEventListener('click', function () { if (on) return; if (!commitOpen()) return; openLifter(x.a.id); });
        box.appendChild(row);
      });
    };
    group('Needs you', R.write);
    group(R.write.length ? 'Everyone else' : 'Lifters', R.rest);
    // nobody yet: what this list holds once lifters join (desk.js, faded and labelled Example)
    if (!R.write.length && !R.rest.length && !q && typeof dkExPbRows === 'function') box.appendChild(dkExPbRows());
  }

  /* ---------- a lifter with no program ----------
     The page as every page with nothing yet (9 Dec): the toolbar with the one crimson at the top right (Write their first
     block), who they are and what their intake said, one line, the quieter starts, and a faded, labelled example of a
     block being written. */
  // The toolbar's start: ‹ Programs (back to the overview), then the lifters up and down the list (J K), n of N.
  function navEl(aid) {
    var wrap = E('div', { class: 'dp-tbl' });
    var back = E('button', { type: 'button', class: 'dp-back', 'aria-label': 'Back to Programs' }, E('span', { html: IC.prev, 'aria-hidden': 'true' }), 'Programs');
    tip(back, 'Every program: what’s due, your own, the starters');
    hold(back, true);
    back.addEventListener('click', backToOverview);
    wrap.appendChild(back);
    if (isTpl(aid)) { tip(back, 'Your templates and the starters'); back.setAttribute('aria-label', 'Back to Templates'); back.lastChild.textContent = 'Templates'; return wrap; }
    var nav = E('div', { class: 'dp-nav', role: 'group', 'aria-label': 'Lifters' });
    var ids = order(), at = ids.indexOf(aid);
    [['chevU', -1, 'Previous lifter', 'K'], ['chev', 1, 'Next lifter', 'J']].forEach(function (x, k) {
      var b = E('button', { type: 'button', class: 'dp-navb', 'aria-label': x[2], html: IC[x[0]] });
      tip(b, x[2], x[3]);
      hold(b, true);
      b.addEventListener('click', function () { step(x[1]); });
      nav.appendChild(b);
      if (!k && at >= 0 && ids.length > 1) nav.appendChild(E('span', { class: 'dp-pos', 'aria-label': (at + 1) + ' of ' + ids.length + ' lifters' }, (at + 1) + ' of ' + ids.length));
    });
    wrap.appendChild(nav);
    return wrap;
  }
  function empty(area, aid) {
    var a = athleteOf(aid) || { name: '' }, fn = first(a.name);
    S.aid = aid;
    var ik = (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers && i.submittedAt; });
    var said = ik && ik.answers ? [ik.answers.daysPerWeek ? ik.answers.daysPerWeek + ' days a week' : '', Number(ik.answers.sessionMinutes) > 0 ? ik.answers.sessionMinutes + ' min a session' : '', ik.answers.meet && ik.answers.meet.name ? ik.answers.meet.name : ''].filter(Boolean) : [];
    // the Teams head, as a lifter with a block has it: the name and one line, the tools and the one crimson at the right
    var h = E('div', { class: 'dp-head ds-thead dp-phead is-none' });
    var ha = E('div', { class: 'dp-head-a' });
    var who = E('div', { class: 'dp-who' });
    who.appendChild(E('h1', { class: 'dp-name' }, a.name || 'Lifter'));
    var facts = E('div', { class: 'dp-sub dp-facts' });
    facts.appendChild(E('span', { class: 'dp-fact' }, 'No block yet'));
    var ikN = (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; });
    if (ikN) {
      var ikbN = E('button', { type: 'button', class: 'dp-fact dp-intake', 'aria-haspopup': 'dialog' }, 'Intake');
      var ikwN = intakeWords(ikN.answers);
      tip(ikbN, 'Their intake: ' + ikwN.join(' · '));
      ikbN.addEventListener('click', function () { dkPopMenu(ikbN, [{ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, fn + '’s intake') }].concat(ikwN.map(function (w) { return { node: E('div', { class: 'dp-ik-line' }, w) }; }))); });
      facts.appendChild(ikbN);
    }
    who.appendChild(facts);
    ha.appendChild(who);
    var act = E('div', { class: 'dp-tools dp-hact' });
    act.appendChild(navEl(aid));
    // the crimson an empty block has: Send to them, waiting until something is written (start below)
    var why = 'Nothing written yet: start ' + fn + '’s block below, then send it';
    var wb = dkBtn('Send to ' + fn, { primary: true, cls: 'dp-cta', onClick: function () { say(why); } });
    wb.setAttribute('aria-disabled', 'true');
    tip(wb, why);
    act.appendChild(wb);
    ha.appendChild(act);
    h.appendChild(ha);
    area.appendChild(h);
    // 17 Dec: one empty state. No block yet reads as an empty block does: the same ways to start, the same words
    var box = E('div', { class: 'dp-none bs-none' });
    box.appendChild(bsStart(null, aid));
    area.appendChild(box);
    watchHead(h);
  }
  /* ====================================================================================================
     THE OVERVIEW (9 Dec, the spec's programs.html: what Programs opens on). The page head (Programs, what's due, the
     crimson New program), one search, four filters (All · Due · Not assigned · Sent) and Import…; then the cards in named
     groups: Due this week (the list's To write, its due day from the week to write), Due later and Everyone else folded
     to a count, Teams, Your programs (templates) and the Starter programs (the three blocks the lifter app builds:
     the hand-written shelf, program-shelf.js). A card says who, the block and days a week, a due chip,
     the reason worth knowing, its weeks as chips and its one next move (the editor's own crimson); a click opens the
     editor on that lifter's week to write. Programs entered from the rail opens here; a lifter's page goes straight to
     their block (forLifter, coach.html openAthleteProgram).
     ==================================================================================================== */
  S.over = null; S.overTab = 'lifters'; S.overQ = '';
  // A lifter picked through the builder's own select (the old flows set it and fire change): their block, not the overview.
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('change', function (e) { if (e.target && e.target.id === 'progAthlete') S.over = false; }, true);
  // desk.js deskBuilderFrame asks: the overview, or the editor? true: the overview is drawn (the centre is its).
  function overview(sec) {
    if (typeof _dk === 'undefined') return false;
    var mode = _dk.pbMode || 'athletes';
    if (mode !== 'athletes') { S.over = false; sec.classList.remove('is-over'); document.documentElement.classList.remove('pb-full'); return false; }
    // In from the rail, the address or a desk link (deskGo): the overview, unless a lifter was asked for on the way in
    // (openDay); any other draw (an edit, a lifter picked, their page's Program) keeps what's on show.
    // (15 Dec: coming back to Programs keeps its place: enter/leave below. A first visit is the list.)
    if (S.over === null) S.over = true;
    S.keepEditor = false;
    if (!S.over) { sec.classList.remove('is-over'); return false; }
    document.documentElement.classList.remove('pb-full');
    sec.classList.add('is-over');
    var area = document.getElementById('programArea');
    if (area) { area.innerHTML = ''; area.scrollTop = 0; overPaint(area); }
    return true;
  }
  // A lifter's own way in (their page, Today, Lifters, a team): their block in the editor, not the overview.
  function forLifter(aid) {
    S.over = false;
    var sel = document.getElementById('progAthlete');
    if (sel && aid && [].some.call(sel.options || [], function (o) { return o.value === aid; })) sel.value = aid;
  }
  function backToOverview() {
    if (!commitOpen()) return;
    closePop();
    S.overTab = curSec();   // a template goes back to Templates, a lifter to Lifters
    S.over = true;
    _dk.pbMode = 'athletes';
    if (typeof loadProgram === 'function') loadProgram();
    pushHash();
    var a = document.getElementById('programArea'), pl = S.places[curSec()];
    if (a && pl && pl.kind === 'list') a.scrollTop = pl.scroll || 0;
  }
  function openFromOverview(aid) { var a = document.getElementById('programArea'); S.places.lifters = { kind: 'list', scroll: a ? a.scrollTop : 0 }; openLifter(aid); }
  // The day a week to write is due: the day before it starts (its Sunday). → { text, tone, week: this | later } | null
  function dueOf(startIso, todayIso) {
    if (!isIso(startIso)) return null;
    var due = isoAdd(startIso, -1), sun = isoAdd(monISO(todayIso), 6);
    if (due <= todayIso) return { text: 'Due today', tone: 'warn', when: 'this' };
    if (due <= sun) return { text: 'Due ' + fmtWd(due), tone: '', when: 'this' };
    return { text: 'Due ' + fmtMd(due), tone: '', when: 'later' };
  }
  var TAG_TONE = { pain: 'pain', meet: 'gold', message: 'words', note: 'words', weight: 'warn', overshoot: 'warn', drift: 'warn', missed: 'warn' };
  var TAG_TYPES = ['pain', 'meet', 'weight', 'overshoot', 'drift', 'note', 'message', 'formcheck', 'checkin', 'nocheckin', 'missed', 'quiet', 'first'];
  function tagOf(r) {
    var rs = (r && r.reasons) || [];
    for (var i = 0; i < rs.length; i++) if (TAG_TYPES.indexOf(rs[i].type) >= 0 && rs[i].text) {
      var t = String(rs[i].text).split(' · ').slice(0, 2).join(' · ');   // "Pain · Low back", not the whole check-in
      return { text: t, full: rs[i].text, tone: TAG_TONE[rs[i].type] || '' };
    }
    return null;
  }
  function daysAWeek(W) { return ((W && W.days) || []).filter(function (d) { return (d.exercises || []).length && !isRest(d); }).length; }
  /* 15 Dec (the owner: "the main overview of the program page is kind of messy where it says due this week, etc"; Lifters
     and Teams are the look he likes): one list in Lifters' format, the coach's job "whose program do I write or fix next,
     and by when". A row: the face and the name with the reason in its colour under it, the block and the week in words,
     when what's written runs out, and one action that does what it says (it opens the lifter and does it there). Most
     urgent first: a draft not published, then whatever runs out soonest (nothing written at all first), pain breaking a
     tie. Then the invited, then everyone written ahead. Templates and the starters are their own tab; Teams opens Teams. */
  // When what a lifter can see runs out: the end of the last week written and published. → { text, tone, key (days) }
  function runsOut(prog, env, t0) {
    var weeks = (prog && prog.weeks) || [];
    if (!weeks.length) return { text: 'Nothing written', tone: 'warn', key: -1e6 };
    var last = -1;
    weeks.forEach(function (W, i) { if (weekSets(W).length && !isDraft(W)) last = i; });
    if (last < 0) return { text: 'Nothing sent yet', tone: 'warn', key: -1e6 + 1 };
    var st = env && env.starts ? env.starts[last] : null;
    if (!isIso(st)) return { text: plural(last + 1, 'week') + ' written', tone: '', key: 1e6 };
    var end = isoAdd(st, 6), d = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(t0 + 'T12:00:00Z')) / 864e5);
    return { text: d < 0 ? 'Ran out ' + fmtMd(end) : d === 0 ? 'Runs out today' : d < 7 ? 'Runs out ' + fmtWd(end) : 'Runs out ' + fmtMd(end),
      tone: d <= 0 ? 'warn' : d < 7 ? 'soon' : '', key: d, end: end };
  }
  function blockWords(prog, aid, env) {
    if (!prog) return '';
    if (env.nowIdx >= 0) return 'Week ' + wn(prog, env.nowIdx) + ' of ' + prog.weeks.length;
    var st = env.starts[0];
    if (st && env.today < st) return 'Starts ' + fmtMd(st);
    if (prog.weeks.length && prog.weeks.every(function (w) { var x = weekSets(w).filter(function (y) { return !y.extra; }); return x.length && x.every(isLogged); })) return 'Block done';
    return plural(prog.weeks.length, 'week');
  }
  // A block's weeks for the list: each week's state (lifted, this week, written, draft, not written), this week's
  // sessions done of planned, and next week as the coach asks it: written, a draft, or not written.
  function weekGlance(prog, env, t0) {
    var weeks = prog.weeks || [], sm = stripModel(weeks, { today: t0, starts: env.starts, nowIdx: env.nowIdx });
    var tiles = sm.tiles.map(function (tl) {
      var st = tl.now ? 'now' : tl.state === 'done' || tl.state === 'past' ? 'lifted' : tl.draft ? 'draft' : tl.written ? 'written' : 'none';
      var said = 'Week ' + tl.n + ': ' + ({ now: 'this week' + (tl.planned ? ', ' + tl.done + ' of ' + tl.planned + ' done' : ''), lifted: 'lifted', draft: 'a draft, only you see it', written: 'written, they have it', none: 'not written' })[st];
      return { n: tl.n, st: st, said: said };
    });
    var ni = env.nowIdx, now;
    if (ni >= 0) { var T = sm.tiles[ni]; now = T.planned ? T.done + ' of ' + T.planned : ''; }
    else if (env.starts[0] && t0 < env.starts[0]) now = 'Not started';
    else now = weeks.length && weeks.every(function (w) { var x = weekSets(w).filter(function (y) { return !y.extra; }); return x.length && x.every(isLogged); }) ? 'Done' : '';
    var nx = ni >= 0 ? ni + 1 : (env.starts[0] && t0 < env.starts[0] ? 0 : weeks.length), next;
    if (nx >= weeks.length) next = { text: 'Not written', tone: 'warn' };
    else { var W = weeks[nx]; next = weekSets(W).length ? (isDraft(W) ? { text: 'Draft', tone: 'draft' } : { text: 'Written', tone: 'ok' }) : { text: 'Not written', tone: 'warn' }; }
    return { tiles: tiles, now: now, next: next };
  }
  function lifterRow(x, t0) {
    var a = x.a, prog = progOf(a.id), env = prog ? envFor(prog, a.id) : null;
    var ww = prog ? writeWi(prog) : -1, now = env ? env.nowIdx : -1;
    var cw = prog ? (ww >= 0 ? ww : now >= 0 ? now : 0) : 0;
    var c = prog ? crimson(prog, a.id, cw) : { k: 'first', label: 'Write a block' };
    // a block that ends (or ended) with nothing after it: its next job is the next block, not "Open"
    if (c.k === 'none' && x.s.write && /^Block (ends|done)/.test(x.s.text || '')) c = { k: 'block', label: 'Write the next block' };
    var act = c.k === 'block' ? 'Write next block' : c.k === 'none' ? 'Open' : c.k === 'send' ? (c.first ? 'Send block' : 'Send changes') : c.k === 'first' ? 'Write first block' : c.k === 'next' || c.k === 'write' ? c.label.replace(/ from week \d+$/, '') : c.label;   // the list's column holds a short label; the builder's crimson says the rest
    var tag = tagOf(x.r);
    var what = !prog ? 'No block yet' : x.s.write && /^Block (ends|done)/.test(x.s.text) ? 'The next block to write' : x.s.text || '';
    if (!prog) {
      var ik = (Store.get().intakes || []).find(function (i) { return i.athleteId === a.id && i.answers && i.submittedAt; });
      if (ik && ik.answers && ik.answers.daysPerWeek) what = 'From their intake: ' + ik.answers.daysPerWeek + ' days a week';
    }
    // with nothing to flag and nothing to write: how far it's written (the block's own name is the next column)
    var thru = -1;
    if (prog) prog.weeks.forEach(function (W, i) { if (weekSets(W).length && !isDraft(W)) thru = i; });
    if (!tag && !x.s.write && prog && thru >= 0) what = 'Written through week ' + wn(prog, thru);
    var reason = tag ? { text: tag.text, tone: tag.tone, full: tag.full } : { text: what || x.s.line || '', tone: '' };
    var dpw = prog ? daysAWeek(prog.weeks[now >= 0 ? now : cw] || prog.weeks[0]) : 0;
    var out = prog ? runsOut(prog, env, t0) : { text: 'Nothing written', tone: 'warn', key: -1e6 };
    // one wording per state everywhere (15 Dec: Callum read "Runs out Sun" here and "Block done" beside the builder): a
    // block that ends or is done says so in the list column's own words
    if (prog && /^Block (ends|done)/.test(x.s.text || '')) out = { text: x.s.text, tone: /done/.test(x.s.text) ? 'warn' : 'soon', key: out.key, end: out.end };
    // the block at a glance (15 Dec, third pass): its weeks as a strip, this week's sessions, next week's state
    var wkInfo = prog ? weekGlance(prog, env, t0) : { tiles: [], now: '', next: { text: 'Not written', tone: 'warn' } };
    // This week's sessions from the one count every other screen reads (coachAthleteStatus: days trained this week of
    // the days a week written), so Programs and Lifters' table say the same "2 of 3" (desk audit #18).
    var se = x.r && x.r.status && x.r.status.sessions;
    if (prog && env && env.nowIdx >= 0 && se && se.planned) {
      wkInfo.now = (se.done || 0) + ' of ' + se.planned;
      wkInfo.tiles.forEach(function (tl) { if (tl.st === 'now') tl.said = 'Week ' + tl.n + ': this week, ' + (se.done || 0) + ' of ' + se.planned + ' done'; });
    }
    if (!tag) reason = { text: '', tone: '' };
    // what is owed, said once: suggestions to take, changes not sent, a draft to publish (not "Written" beside an action)
    if (prog && c.k === 'take') wkInfo.next = { text: plural(c.rows.length, 'suggestion'), tone: 'warn' };
    else if (prog && c.k === 'send') wkInfo.next = { text: 'Changes unsent', tone: 'warn' };
    else if (prog && c.k === 'publish') wkInfo.next = { text: 'Draft', tone: 'draft' };
    // the Runs out column says the date (its head says what it is); a state where there is no date to say
    if (prog && wkInfo) {
      var o2 = out;
      if (/^Block done/.test(o2.text)) o2 = { text: 'Block done', tone: o2.tone, key: o2.key, end: o2.end };
      else if (o2.end) { var dd = o2.key; o2 = { text: dd < 0 ? 'Ended ' + fmtMd(o2.end) : dd === 0 ? 'Today' : dd < 7 ? fmtWd(o2.end) : fmtMd(o2.end), tone: o2.tone, key: o2.key, end: o2.end }; }
      else if (o2.key <= -1e6 + 1) o2 = { text: '', tone: '', key: o2.key };
      out = o2;
    } else if (!prog) out = { text: '', tone: '', key: out.key };
    // 18 Dec (audit 22): a lifter on a team with no block of their own yet is waiting on the team's push, not on a
    // block written by hand: "On Meet team · Not pushed yet", and Push (the team's preview) is the row's action
    var team = !prog && typeof dsTeamOf === 'function' ? dsTeamOf(a.id) : null;
    if (team && !(team.weeks || []).length) team = null;
    if (team) {
      wkInfo = { tiles: [], now: '', next: { text: 'Not pushed', tone: 'warn' } };
      return { kind: 'lifter', id: a.id, a: a, name: a.name || 'Lifter', reason: reason, glance: wkInfo,
        block: 'On ' + (team.name || 'a team'), blockLine: 'Not pushed yet', out: out, c: { k: 'push' }, act: 'Push', quiet: false, urgent: 1, pain: tag && tag.tone === 'pain' ? 0 : 1,
        open: function () { openFromOverview(a.id); },
        run: function () { if (typeof _ds !== 'undefined') { _ds.team = team.id; _ds.wk = null; } if (typeof deskGo === 'function') deskGo('teams'); if (typeof dsPushPreview === 'function') setTimeout(function () { dsPushPreview(team); }, 0); },
        find: [a.name, team.name, reason.text].join(' ') };
    }
    return { kind: 'lifter', id: a.id, a: a, name: a.name || 'Lifter', reason: reason, glance: wkInfo,
      block: prog ? String(prog.name || 'Block') : 'No block yet', blockLine: prog ? blockWords(prog, a.id, env) + (dpw ? ' · ' + plural(dpw, 'day') + ' a week' : '') : '',
      out: out, c: c, act: act, quiet: c.k === 'none', urgent: c.k === 'publish' ? 0 : 1, pain: tag && tag.tone === 'pain' ? 0 : 1,
      open: function () { openFromOverview(a.id); }, run: function () { rowGo(a.id, c.k); },
      find: [a.name, prog && prog.name, reason.text].join(' ') };
  }
  // A row's one action: the lifter opened in the builder, and the job done there, where it can be seen and undone.
  function rowGo(aid, k) {
    if (k === 'first') { S.over = false; var sel = document.getElementById('progAthlete'); if (sel) sel.value = aid; if (typeof dkBlankBlock === 'function') dkBlankBlock(aid); return; }
    openFromOverview(aid);
    if (k === 'none') return;
    var prog = progOf(aid);
    if (!prog || S.aid !== aid) return;
    var c = k === 'block' ? { k: 'block' } : crimson(prog, aid, curWeek(prog));
    if (c.k !== 'none' && !c.off) runCrimson(c);
  }
  function inviteRow(x) {
    var nm = x.name || 'Your new lifter', prog = x.prog;
    return { kind: 'invite', id: x.aid, a: { id: x.aid, name: nm }, name: nm, reason: { text: 'Invited, not joined yet', tone: '' },
      block: prog ? String(prog.name || 'Program waiting') : 'No program yet', blockLine: prog ? invitedLine(prog) : (x.inv.email || ''),
      out: { text: prog ? 'On joining' : '–', tone: '', key: 0 }, act: prog ? 'Open' : 'Write their program', quiet: !!prog,
      open: function () { if (typeof openInviteProgram === 'function') openInviteProgram(x.inv.code); }, run: function () { if (typeof openInviteProgram === 'function') openInviteProgram(x.inv.code); },
      find: [nm, x.inv.email, x.inv.code].join(' ') };
  }
  // A template's exercises in two lines at most: whole names (a line breaks between them, never inside one), as many as
  // fit, then "+2 more".
  function tplNames(exn) {
    var k = exn.length > 1 && (exn[0] + exn[1]).length <= 40 ? 2 : 1, left = exn.length - k;
    return exn.slice(0, k).map(function (x) { return x.length <= 26 ? x.replace(/ /g, '\u00a0') : x; }).join(', ') + (left > 0 ? ' +' + left + '\u00a0more' : '');
  }
  function tplRow(t, lifters) {
    var weeks = (t.payload && t.payload.weeks) || [], sets = 0, exn = [];
    weeks.forEach(function (W) { (W.days || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { sets += (e.sets || []).length; var x = titleOf(e); if (exn.indexOf(x) < 0) exn.push(x); }); }); });
    var dpw = daysAWeek(weeks[0]);
    var open = function () { _dk.pbMode = 'templates'; _dk.pbTpl = t.id; S.over = false; if (typeof deskGo === 'function') deskGo('programs'); };
    return { kind: 'tpl', id: t.id, name: t.name || 'Template', reason: { text: tplNames(exn), tone: '' },
      block: plural(weeks.length, 'week'), blockLine: dpw ? plural(dpw, 'day') + ' a week' : '', out: { text: plural(sets, 'set') + ' written', tone: '', key: 0 },   // length on two lines: the description gets the width
      act: lifters ? 'Assign to…' : 'Open', quiet: true, open: open,
      run: function () { if (lifters && typeof openApplyTemplate === 'function') openApplyTemplate(t); else open(); },
      find: [t.name, exn.join(' ')].join(' ') };
  }
  // The lifter app's three starter blocks, as a coach's template: every set as written (reps, RPE, %), no kg (each
  // lifter's load comes from their own max when it's theirs).
  // 17 Dec (the owner, 9 Dec: no formula-made programs): the starters are the hand-written shelf (program-shelf.js
  // PowaShelf.SHELF), the programs that pass the checker, with their own names, lengths and words. A starter without a
  // shelf program isn't offered. Loads come from the lifter's maxes the way the shelf builds them everywhere else.
  var STARTER_IDS = ['first8', 'base'];
  var _starters = null;   // read once the shelf has loaded (program-shelf.js comes after this file)
  function starters() {
    if (_starters) return _starters;
    var sh = typeof window !== 'undefined' && window.PowaShelf;
    if (!sh || typeof sh.list !== 'function') return [];
    _starters = sh.list().filter(function (x) { return STARTER_IDS.indexOf(x.id) >= 0; })
      .map(function (x) { return { id: x.id, name: x.name, for: x.for, how: x.how, weeks: x.weeks, days: x.days, levels: x.levels }; });
    return _starters;
  }
  // the days the shelf has a version for, nearest the lifter's (their intake), else its fullest
  function starterDays(s, aid) {
    var want = 0, ik = aid ? (Store.get().intakes || []).find(function (i) { return i.athleteId === aid && i.answers; }) : null;
    if (ik) want = Number(ik.answers.daysPerWeek) || (Array.isArray(ik.answers.days) ? ik.answers.days.length : 0);
    var ds = s.days || [];
    if (!ds.length) return 0;
    if (!want) return ds[ds.length - 1];
    var best = ds[0]; ds.forEach(function (d) { if (d <= want && d > best) best = d; });
    return best;
  }
  function starterMaxes(aid) {
    if (!aid || typeof templateLifterMaxes !== 'function') return null;
    var m = templateLifterMaxes(aid), out = {}, any = false;
    ['squat', 'bench', 'deadlift'].forEach(function (l) { if (Number(m[l]) > 0) { out[l] = Number(m[l]); any = true; } });
    return any ? out : null;
  }
  function starterPlan(s, aid) {
    var sh = window.PowaShelf;
    if (!sh) return null;
    var key = (aid || '') + ':' + starterDays(s, aid);
    s._p = s._p || {};
    if (!s._p[key]) { try { s._p[key] = sh.build(s.id, { days: starterDays(s, aid), e1rms: starterMaxes(aid) || undefined, uid: typeof uid === 'function' ? uid : undefined, athleteId: aid || null }); } catch (e) { s._p[key] = null; } }
    return s._p[key];
  }
  function makeStarterTemplate(s, o) {
    o = o || {};
    var p = starterPlan(s, o.aid), e1 = starterMaxes(o.aid);
    if (!p || !(p.weeks || []).length) { say('Couldn’t build that one. Try again.'); return null; }
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    // for one lifter the shelf's loads stand (written for their maxes: the review leaves them as built); without one,
    // reps and RPE as written and no kilos (each lifter's load comes from their own max when it's theirs)
    var t = { id: typeof uid === 'function' ? uid('tpl') : 'tpl-' + Date.now(), coachId: me, name: s.name, createdAt: Date.now(), shelf: s.id, payload: { weeks: p.weeks.map(function (W, i) {
      return { number: Number(W.number) || i + 1, deload: !!W.deload, test: !!W.test, days: (W.days || []).map(function (d) { return { name: d.name, exercises: (d.exercises || []).map(function (e) {
        return { lift: e.lift, variant: e.variant, exerciseName: e.exerciseName, note: e.note || '', sets: (e.sets || []).map(function (x) { var keep = e1 ? Number(x.weight) || 0 : 0; return Object.assign({ reps: x.reps, rpe: x.rpe }, typeof rxOf === 'function' ? rxOf(x) : {}, { weight: keep, weightHi: null, test: !!x.test }); }) };
      }) }; }) };
    }), setFields: null } };
    if (e1) t.payload.reference1RMs = e1;
    Store.update(function (st) { st.programTemplates = st.programTemplates || []; st.programTemplates.push(t); });
    // REV-C09: said as saved only once the server has it; a failure takes it off again (persistAddTemplate) and says so.
    if (typeof persistAddTemplate === 'function') Promise.resolve(persistAddTemplate(t)).then(function (ok) { if (!ok) { say('That template didn’t save. Try again'); if (typeof loadProgram === 'function') loadProgram(); } });
    if (o.stay) return t;
    say(s.name + ' is yours: a template. Change it, then assign it to a lifter');
    _dk.pbMode = 'templates'; _dk.pbTpl = t.id; S.over = false;
    if (typeof deskGo === 'function') deskGo('programs');
    return t;
  }
  function starterRow(s) {
    var dd = (s.days || []).join(' or ');
    return { kind: 'starter', id: s.id, name: s.name, reason: { text: s.for, tone: '' }, block: plural(s.weeks, 'week'),
      blockLine: dd ? dd + ' days a week' : '', out: { text: s.how, tone: '', key: 0 }, act: 'Make it yours', quiet: true,
      open: function () { makeStarterTemplate(s); }, run: function () { makeStarterTemplate(s); }, find: [s.name, s.for, s.how].join(' ') };
  }
  function overModel() {
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null, s = Store.get(), t0 = today();
    var lifters = (s.athletes || []).filter(function (a) { return a.coachId === me; }).length;
    var R = lifters ? listRows() : { write: [], rest: [] };
    var write = R.write.map(function (x) { return lifterRow(x, t0); });
    // (listRows has them most urgent first: the list column and J K read the same order)
    var rest = R.rest.map(function (x) { return lifterRow(x, t0); });
    rest.sort(function (x, y) { return x.out.key - y.out.key || String(x.name).localeCompare(String(y.name)); });
    var invited = typeof inviteDraftsOn === 'function' && inviteDraftsOn() && typeof invitedLifters === 'function' ? invitedLifters(me).map(inviteRow) : [];
    var mine = (s.programTemplates || []).filter(function (t) { return t.coachId === me; }).map(function (t) { return tplRow(t, lifters); });
    var teams = typeof dsTeams === 'function' ? dsTeams() : [];
    var sun = isoAdd(monISO(t0), 6), dSun = Math.round((Date.parse(sun + 'T12:00:00Z') - Date.parse(t0 + 'T12:00:00Z')) / 864e5);
    return { lifters: lifters, write: write, rest: rest, invited: invited, mine: mine, teams: teams, starters: starters().map(starterRow),
      runOut: write.filter(function (r) { return r.out.key <= dSun && r.out.key > -1e6 + 2; }).length, empty: write.filter(function (r) { return r.out.key <= -1e6 + 1; }).length,
      drafts: write.filter(function (r) { return r.urgent === 0; }).length };
  }
  // One row: a button that opens (the face, the name and the reason · the block and its week · when it runs out) and the
  // one action at the end. The columns are the list's (subgrid), so every row's parts line up.
  function rowEl(r) {
    var row = E('div', { class: 'po-row' + (r.kind !== 'lifter' && r.kind !== 'invite' ? ' is-prog' : ''), role: 'listitem' });
    if (r.kind === 'lifter' || r.kind === 'invite') {
      var tk = E('span', { class: 'po-tick' });
      if (r.kind === 'lifter' && progOf(r.id)) {
        var cb = E('input', { type: 'checkbox', class: 'dk-cb', 'aria-label': 'Tick ' + r.name });
        cb.checked = !!(S.ticks && S.ticks[r.id]);
        row.classList.toggle('is-ticked', cb.checked);
        cb.addEventListener('change', function () { S.ticks = S.ticks || {}; if (cb.checked) S.ticks[r.id] = true; else delete S.ticks[r.id]; row.classList.toggle('is-ticked', cb.checked); if (S.tickPaint) S.tickPaint(); });
        tk.appendChild(cb);
      }
      row.appendChild(tk);
    }
    var b = E('button', { type: 'button', class: 'po-card po-main' });
    var c1 = E('span', { class: 'po-c po-who' });
    c1.appendChild(r.a && typeof dkAv === 'function' ? dkAv(r.a, 'is-sm') : progMark(r.kind));
    var id = E('span', { class: 'po-id' });
    id.appendChild(E('span', { class: 'po-t' }, r.name));
    if (r.reason.text) {
      var rs = E('span', { class: 'po-rs' + (r.reason.tone ? ' is-' + r.reason.tone : '') }, r.reason.text);
      if (r.reason.full && r.reason.full !== r.reason.text) rs.title = r.reason.full;
      id.appendChild(rs);
    }
    c1.appendChild(id);
    b.appendChild(c1);
    if (r.glance || r.kind === 'invite') {
      // the lifter's table (15 Dec, third pass): the block and its weeks as a strip · this week · next week · runs out
      var blk = E('span', { class: 'po-c po-blk' }, E('span', { class: 'po-bn' }, r.block));
      if (r.glance && r.glance.tiles.length) {
        var strip = E('span', { class: 'po-strip', 'aria-hidden': 'true' });
        r.glance.tiles.forEach(function (tl) { var seg = E('i', { class: 'is-' + tl.st }); seg.title = tl.said; strip.appendChild(seg); });
        strip.setAttribute('aria-label', r.glance.tiles.map(function (tl) { return tl.said; }).join('. '));
        strip.removeAttribute('aria-hidden'); strip.setAttribute('role', 'img');
        blk.appendChild(strip);
      } else if (r.blockLine) blk.appendChild(E('span', { class: 'po-bl' }, r.blockLine));
      b.appendChild(blk);
      // an empty cell says so ("–"), as every other empty cell in the app (18 Dec, audit 38)
      b.appendChild(E('span', { class: 'po-c po-tw' + (r.glance && r.glance.now ? '' : ' is-none') }, (r.glance && r.glance.now) || '–'));
      var nx = r.glance ? r.glance.next : { text: r.kind === 'invite' ? (r.block === 'No program yet' ? 'Not written' : 'Written') : '', tone: r.block === 'No program yet' ? 'warn' : 'ok' };
      b.appendChild(E('span', { class: 'po-c po-nx is-' + nx.tone }, nx.text));
    } else b.appendChild(E('span', { class: 'po-c po-blk' }, E('span', { class: 'po-bn' }, r.block), r.blockLine ? E('span', { class: 'po-bl' }, r.blockLine) : null));
    b.appendChild(E('span', { class: 'po-c po-out' + (r.out.tone ? ' is-' + r.out.tone : '') + (r.out.text ? '' : ' is-none'), title: r.out.text }, r.out.text || '–'));
    b.setAttribute('aria-label', r.name + (r.reason.text ? ', ' + r.reason.text : '') + '. ' + r.block + (r.glance ? ', this week ' + r.glance.now + ', next week ' + r.glance.next.text.toLowerCase() : r.blockLine ? ', ' + r.blockLine : '') + '. ' + r.out.text + '. Open');
    hold(b);
    b.addEventListener('click', function () { r.open(); });
    row.appendChild(b);
    var go = E('button', { type: 'button', class: 'dk-btn is-quiet po-act' + (r.quiet ? ' is-open' : '') }, r.act);
    go.setAttribute('aria-label', r.act + (r.kind === 'lifter' || r.kind === 'invite' ? ' for ' + r.name : ': ' + r.name));
    hold(go);
    go.addEventListener('click', function (e) { e.stopPropagation(); r.run(e); });
    row.appendChild(go);
    row._find = String(r.find || '').toLowerCase() + ' ' + String(r.name || '').toLowerCase();
    return row;
  }
  function progMark(kind) { return E('span', { class: 'po-mark' + (kind ? ' is-' + kind : ''), 'aria-hidden': 'true', html: IC.layers }); }
  function overPaint(area) {
    var M = overModel(), tab = S.overTab === 'templates' ? 'templates' : 'lifters', q = '', none = !M.lifters;
    var root = E('div', { class: 'po' });
    // the page head: the title and one line of what this week holds; Import… and the one crimson at the top right
    var hd = E('div', { class: 'dk-ehead po-head' });
    var ht = E('div', { class: 'dk-ehead-t' });
    ht.appendChild(E('h1', { class: 'dk-h1' }, 'Programs'));
    // the week's job in one line (15 Dec, third pass): is next week written for everyone?
    var all = M.write.concat(M.rest), nWr = all.filter(function (x) { return x.glance && x.glance.next.text === 'Written'; }).length;
    var nEnd = all.filter(function (x) { return x.glance && x.glance.next.text === 'Not written' && x.out && x.out.key >= 0 && x.out.key <= 6; }).length;
    var parts = none ? ['No lifters yet'] : ['Next week written for ' + nWr + ' of ' + all.length, nEnd ? (nEnd === 1 ? '1 block ends' : nEnd + ' blocks end') + ' Sunday' : '', M.empty ? M.empty + ' with nothing written' : '', M.drafts ? plural(M.drafts, 'draft') + ' to publish' : ''].filter(Boolean);
    var sumEl = E('p', { class: 'dk-page-sub po-sum' });
    parts.forEach(function (t, i) { if (i) sumEl.appendChild(document.createTextNode(' · ')); sumEl.appendChild(E('span', { class: 'po-sum-p' }, t)); });   // a line breaks at a "·", never inside a part
    ht.appendChild(sumEl);
    hd.appendChild(ht);
    var acts = E('div', { class: 'dk-ehead-acts' });
    var imp = dkBtn('Import…', { cls: 'is-quiet po-imp', title: 'Import a program: Google Sheets or Excel (paste the cells), a photo, a PDF or a file', onClick: function () { if (typeof openSheetImport === 'function') openSheetImport(null); } });
    tip(imp, 'Bring a program in: a photo, a screenshot, a spreadsheet or a Google Sheets link');
    acts.appendChild(imp);
    var nb = dkBtn('New program', { primary: true, cls: 'po-new', onClick: function () { newProgram(nb); } });
    tip(nb, none ? 'A program of your own: bring it in from a photo, a screenshot or a spreadsheet' : 'A lifter’s first block, or a program of your own');
    acts.appendChild(nb);
    hd.appendChild(acts);
    root.appendChild(hd);
    // the page's switch (Lifters · Teams · Templates), then the finder under it: the same two, in the same order, on every
    // Programs pane (the list beside the builder, Teams' list)
    root.appendChild(switchEl(tab));
    var fr = E('div', { class: 'po-findrow' });
    var fw = findEl(); fw.classList.add('is-page'); fr.appendChild(fw);
    // Lifters: one control, plain words: those to write (most urgent first), those running (written ahead), everyone A to Z
    if (tab === 'lifters' && !none) {
      var so = E('div', { class: 'po-sort', role: 'radiogroup', 'aria-label': 'Show' });
      if (['due', 'run', 'az'].indexOf(S.overSort) < 0) S.overSort = 'due';
      [['due', 'Needs you', M.write.length], ['run', 'Running', M.rest.length], ['az', 'Everyone, A to Z', M.write.length + M.rest.length]].forEach(function (x) {
        var on = S.overSort === x[0];
        var b = E('button', { type: 'button', class: 'po-sort-b' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on) }, x[1], E('span', { class: 'po-sort-n' }, String(x[2])));
        b.addEventListener('click', function () { if (on) return; S.overSort = x[0]; repaint(); });
        so.appendChild(b);
      });
      fr.appendChild(so);
    }
    root.appendChild(fr);
    // ticks: the batch's tools are the card's foot while anyone is ticked (docked, the rows scroll above it); nothing moves
    var bar = E('div', { class: 'po-batch', role: 'toolbar', 'aria-label': 'For the selected lifters', hidden: '' });
    S.tickPaint = function () {
      var ids = ticked(), on = tab === 'lifters' && ids.length > 0;
      bar.hidden = !on;
      if (on && bar.isConnected) bar.style.setProperty('--po-foot', getComputedStyle(area).paddingBottom);   // it docks on the card's edge, over the page's foot room
      bar.innerHTML = '';
      root.querySelectorAll('.po-tick-all').forEach(function (b) { if (b._sync) b._sync(); });
      if (!on) return;
      bar.appendChild(E('span', { class: 'po-batch-n', role: 'status' }, ids.length + ' selected'));
      [['Copy this week forward', batchCopy], ['Send', batchSend]].forEach(function (x) {
        var b = dkBtn(x[0], { cls: 'is-quiet po-act', onClick: function () { x[1](function () { S.ticks = {}; repaint(); }); } });
        bar.appendChild(b);
      });
      var clr0 = E('button', { type: 'button', class: 'dk-btn is-quiet po-act is-open' }, 'Clear');
      clr0.setAttribute('aria-label', 'Clear the selection');
      clr0.addEventListener('click', function () { S.ticks = {}; repaint(); });
      bar.appendChild(clr0);
    };
    var shownN = 0;
    var hit = function (r) { return !q || (r.find || '').toLowerCase().indexOf(q) >= 0 || (r.name || '').toLowerCase().indexOf(q) >= 0; };
    var group = function (id, name, list, o) {
      o = o || {};
      var shown = list.filter(hit);
      if (!shown.length && !o.empty) return;
      var sec = E('div', { class: 'po-g', 'data-group': id });
      sec.appendChild(E('h2', { class: 'po-gh' }, E('span', { class: 'po-gt' }, name, shown.length ? E('span', { class: 'po-n' }, String(shown.length)) : null), o.note ? E('span', { class: 'po-gnote' }, o.note) : null));
      if (shown.length) {
        var g = E('div', { class: 'po-list', role: 'list' });
        if (o.wide) g.classList.add('is-wide');
        if (o.cols) { var ch = E('div', { class: 'po-cols' }); if (o.wide) ch.appendChild(tickAll(shown)); o.cols.forEach(function (c) { ch.appendChild(E('span', {}, c)); }); ch.appendChild(E('span', {})); g.appendChild(ch); }
        shown.forEach(function (r) { g.appendChild(rowEl(r)); shownN++; });
        sec.appendChild(g);
      } else if (o.empty) sec.appendChild(E('p', { class: 'po-empty' }, o.empty));
      root.appendChild(sec);
    };
    if (tab === 'lifters') {
      if (none && !q) {
        var teach = E('div', { class: 'po-teach' });
        teach.appendChild(E('h2', {}, 'Your lifters’ programs live here.'));
        teach.appendChild(E('p', {}, 'Each lifter gets a row: their block, when what you wrote runs out, and the next thing to do. Write a program of your own now with New program, or make a starter program yours.'));
        teach.appendChild(dkBtn('Add your first lifter…', { cls: 'is-quiet', onClick: function () { if (typeof openInviteModal === 'function') openInviteModal(); } }));
        root.appendChild(teach);
      }
      var WC = ['Lifter', 'Block', 'This week', 'Next week', 'Runs out'], WO = { cols: WC, wide: true };
      if (!none && S.overSort === 'az') {
        group('all', 'Everyone', M.write.concat(M.rest).sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); }), WO);
        group('invited', 'Invited, not joined yet', M.invited, WO);
      } else if (!none && S.overSort === 'run') {
        group('rest', 'Running', M.rest, Object.assign({ empty: 'Nobody’s block is written past next week yet.' }, WO));
      } else {
        if (!none) group('due', 'Needs you', M.write, Object.assign({ empty: q ? '' : 'Nothing to write: every block is written past next week.' }, WO));
        group('invited', 'Invited, not joined yet', M.invited, WO);
      }
      if (none) group('starters', 'Starter programs', M.starters, { cols: ['Program', 'Length', 'How it runs'], note: 'Real blocks to make your own' });
    } else {
      group('mine', 'Your programs', M.mine, { cols: ['Program', 'Length', 'Written'], empty: q ? '' : 'Programs of your own, assigned to nobody yet. Make one with New program, or make a starter program yours.' });
      group('starters', 'Starter programs', M.starters, { cols: ['Program', 'Length', 'How it runs'], note: 'Real blocks to make your own' });
    }
    if (q && !shownN) {
      var nf = E('p', { class: 'po-empty' }, 'Nothing called “' + S.overQ + '”. ');
      var clr = E('button', { type: 'button', class: 'po-link' }, 'Show everything');
      clr.addEventListener('click', function () { S.overQ = ''; repaint(); });
      nf.appendChild(clr);
      root.appendChild(nf);
    }
    // ↑ ↓ move down the rows, Enter opens one (the row's own button)
    root.addEventListener('keydown', function (e) {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !e.target.matches || !e.target.matches('.po-card, .po-row > .po-act')) return;
      var all = [].slice.call(root.querySelectorAll('.po-card')), cur = e.target.closest('.po-row'), i = all.indexOf(cur && cur.querySelector('.po-card'));
      var t = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (t) { e.preventDefault(); t.focus(); t.scrollIntoView({ block: 'nearest' }); }
    });
    root.appendChild(bar);
    area.appendChild(root);
    S.tickPaint();
    function repaint(keepSearch) {
      var a = document.getElementById('programArea');
      if (!a) return;
      var top = a.scrollTop;
      a.innerHTML = '';
      overPaint(a);
      a.scrollTop = top;
    }
  }
  /* ---------- several lifters at once (22 Dec): tick rows, then Copy this week forward or Send. Both run the single
     action's own code for each lifter, after a dialog that names who gets it and who doesn't, and why. ---------- */
  function ticked() {
    var T = S.ticks || {};
    return (Store.get().athletes || []).filter(function (a) { return T[a.id] && progOf(a.id); }).map(function (a) { return a.id; });
  }
  function tickAll(list) {
    var wrap = E('span', { class: 'po-tick' }), ids = list.filter(function (r) { return r.kind === 'lifter' && progOf(r.id); }).map(function (r) { return r.id; });
    if (!ids.length) return wrap;
    var cb = E('input', { type: 'checkbox', class: 'dk-cb po-tick-all', 'aria-label': 'Tick everyone in this list' });
    cb._sync = function () { var n = ids.filter(function (i) { return S.ticks && S.ticks[i]; }).length; cb.checked = n === ids.length; cb.indeterminate = n > 0 && n < ids.length; };
    cb._sync();
    cb.addEventListener('change', function () {
      S.ticks = S.ticks || {};
      var on = cb.checked;
      ids.forEach(function (i) { if (on) S.ticks[i] = true; else delete S.ticks[i]; });
      var sec = wrap.closest('.po-list');
      if (sec) sec.querySelectorAll('.po-row .dk-cb').forEach(function (x) { x.checked = on; x.closest('.po-row').classList.toggle('is-ticked', on); });
      if (S.tickPaint) S.tickPaint();
    });
    wrap.appendChild(cb);
    return wrap;
  }
  // The week they're in, copied into the one after it, for one lifter: what would happen. → { ok, wi, from, note } or
  // { ok: false, rest: [one, many] } (why not). Never over a week with anything written in it, and never past a meet: the weeks after a
  // meet are a new block, not this one again.
  function forwardPlan(prog, aid) {
    var env = envFor(prog, aid), now = env.nowIdx, weeks = prog.weeks || [];
    if (now < 0) return { ok: false, rest: env.starts[0] && env.today < env.starts[0] ? ['hasn’t started yet', 'haven’t started yet'] : ['has finished the block', 'have finished their block'] };
    if (!weekSets(weeks[now]).length) return { ok: false, rest: ['has nothing written this week', 'have nothing written this week'] };
    var to = now + 1, W = weeks[to];
    if (W && weekSets(W).length) return { ok: false, rest: ['already has next week written', 'already have next week written'] };
    var meet = typeof dkPbMeet === 'function' ? dkPbMeet(prog, aid) : null, nextMon = isoAdd(monISO(env.today), 7);
    if (meet && meet.date < nextMon) return { ok: false, rest: ['has a meet first, so the next block is yours to write', 'have a meet first, so the next block is yours to write'] };
    return { ok: true, wi: to, from: now, note: 'Week ' + wn(prog, now) + ' into week ' + (W ? wn(prog, to) : wn(prog, weeks.length - 1) + 1) };
  }
  // The write itself, on the builder's own steps (appendWeeks, writeWeek: never over a logged set). → true
  function forwardOne(aid) {
    var prog = progOf(aid), pl = prog ? forwardPlan(prog, aid) : { ok: false };
    if (!pl.ok) return false;
    dkPbRemember(prog, 'Copy week ' + wn(prog, pl.from) + ' forward');
    var res = null;
    Store.update(function (s) { var p = s.programs.find(function (x) { return x.id === prog.id; }); if (!p) return; if (pl.wi >= p.weeks.length) appendWeeks(p.weeks, 1); res = writeWeek(p.weeks, pl.wi); });
    if (!res || !res.ok) { if (typeof dkPbUndoOne === 'function') dkPbUndoOne(prog.id); return false; }
    persistProgram(prog.id);
    return true;
  }
  function batchNames(ids) {
    var ns = ids.map(function (i) { return first((athleteOf(i) || {}).name); });
    return ns.length <= 3 ? ns.join(', ').replace(/, ([^,]*)$/, ' and $1') : ns.slice(0, 2).join(', ') + ' and ' + (ns.length - 2) + ' more';
  }
  // The lifters who get it, for the dialog's list, and one line about the rest: "13 others already have next week
  // written, 3 others have a meet first". Someone who could get it but for one thing to do is named, with the thing.
  function batchPeople(ids, plan) {
    var on = [], why = [], named = [];
    ids.forEach(function (i) {
      var a = athleteOf(i) || {}, pl = plan(progOf(i), i);
      if (pl.ok) { on.push({ id: i, name: a.name || 'Lifter', avatarUrl: a.avatarUrl, on: true, note: pl.note }); return; }
      if (pl.todo) { named.push(first(a.name) + ': ' + pl.todo); return; }
      var w = why.find(function (x) { return x.k === pl.rest[1]; });
      if (w) w.n++; else why.push({ k: pl.rest[1], one: pl.rest[0], n: 1 });
    });
    why.sort(function (x, y) { return y.n - x.n; });
    var oth = on.length || named.length ? (function (n) { return n === 1 ? ' other ' : ' others '; }) : function () { return ' '; };
    var line = why.map(function (w, k) { return w.n + (k ? ' ' : oth(w.n)) + (w.n === 1 ? w.one : w.k); }).join(', ');
    return { on: on, rest: named.concat(line ? [line] : []).map(function (t) { return t + '.'; }).join(' ') };
  }
  function batchCopy(done) {
    var P = batchPeople(ticked(), forwardPlan);
    dsPickDialog({ title: 'Copy this week forward', people: P.on, rest: P.rest || ' ', closeOnly: true,
      lead: P.on.length ? 'This week’s sets, reps, RPE and loads go into next week' + (draftsOn() ? ' as a draft: only you see it until you send it.' : '. They see it in the app straight away.') : 'Nobody you selected has an empty next week to copy into.',
      goFor: function (n) { return n ? 'Copy for ' + plural(n, 'lifter') : 'Copy forward'; }, go: 'Copy forward',
      run: function (picked) {
        var ok = picked.filter(forwardOne), progs = ok.map(function (i) { return progOf(i).id; });
        done();
        if (!ok.length) { say('Nothing copied: those weeks changed while the dialog was open'); return; }
        toastAction('This week copied forward for ' + batchNames(ok), 'Undo', function () {
          var back = progs.filter(function (id) { return dkPbUndoOne(id); }).length;
          done();
          say(back === progs.length ? 'Undone: next week is empty again for ' + batchNames(ok) : back + ' of ' + progs.length + ' undone: the others have changed since');
        }, 9000);
      } });
  }
  // What Send would do for one lifter: the row's own action (crimson), with the checks it runs: a first block waits for a
  // whole day written, and a block the server doesn't have is never announced.
  function sendPlan(prog, aid) {
    var c = crimson(prog, aid, Math.max(0, writeWi(prog)), { sug: null });
    if (c.off) return { ok: false, todo: c.first ? 'finish one day of week ' + wn(prog, 0) + ' first' : 'the block isn’t saved, open it and save again' };
    if (c.k === 'publish') return { ok: true, c: c, note: 'Week ' + wn(prog, c.wi) + ', now a draft' };
    if (c.k === 'send') return { ok: true, c: c, note: c.first ? 'Their first block' : plural(c.n, 'change') };
    return { ok: false, rest: ['has nothing new', 'have nothing new'] };
  }
  function batchSend(done) {
    var P = batchPeople(ticked(), sendPlan);
    dsPickDialog({ title: 'Send', people: P.on, rest: P.on.length || /:/.test(P.rest) ? P.rest || ' ' : ' ', closeOnly: true,
      lead: P.on.length ? 'Each one gets their program in the app, with a heads-up. A heads-up can’t be taken back.' : 'Nobody you selected has anything new to send.',
      goFor: function (n) { return n ? 'Send to ' + plural(n, 'lifter') : 'Send'; }, go: 'Send',
      run: async function (picked) {
        var sent = [], not = [];
        for (var k = 0; k < picked.length; k++) {   // one at a time: each waits for its own save before its heads-up
          var aid = picked[k], prog = progOf(aid), pl = prog ? sendPlan(prog, aid) : { ok: false }, r = null;
          if (!pl.ok) { not.push([aid, pl.todo || (pl.rest ? 'nothing new to send' : '')]); continue; }
          try {
            if (pl.c.k === 'publish') { var o = { quiet: true }; publishWeek(aid, pl.c.wi, o); r = o.result ? await o.result : { sent: false, why: 'Already published' }; }
            else r = await dkPublish(aid, { quiet: true });
          } catch (e) { r = { sent: false, why: 'Something went wrong' }; }
          if (r && r.sent === false) not.push([aid, r.why]); else sent.push(aid);
        }
        done();
        // what didn't go stays ticked, so it can be tried again
        if (not.length) { not.forEach(function (x) { S.ticks[x[0]] = true; }); if (typeof loadProgram === 'function' && S.over) loadProgram(); }
        var demo = window._demoMode ? ' in the demo. Nothing leaves this page.' : '.';
        say(!not.length ? 'Sent to ' + batchNames(sent) + demo : (sent.length ? 'Sent to ' + batchNames(sent) + '. ' : '') + 'Not sent to ' + batchNames(not.map(function (x) { return x[0]; })) + (not[0][1] ? ': ' + String(not[0][1]).replace(/^Heads-up not sent[.:]\s*/, '') : ''), not.length ? 9000 : 5000);
      } });
  }
  // New program: a lifter's first block (those with none), or a program of your own brought in; with one choice, that one.
  function newProgram(anchor) {
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null;
    var bare = (Store.get().athletes || []).filter(function (a) { return a.coachId === me && !progOf(a.id); });
    var bringIn = function () { if (typeof openSheetImport === 'function') openSheetImport(null); };
    if (!bare.length) { bringIn(); return; }
    var items = [{ node: E('div', { class: 'dk-menu-title', role: 'presentation' }, 'A first block for') }];
    bare.slice(0, 8).forEach(function (a) { items.push({ label: a.name, run: function () { S.over = false; var sel = document.getElementById('progAthlete'); if (sel) sel.value = a.id; if (typeof dkBlankBlock === 'function') dkBlankBlock(a.id); } }); });
    items.push('-', { label: 'A program of your own…', hint: 'Photo, screenshot or sheet', run: bringIn });
    dkPopMenu(anchor, items, { alignRight: true });
  }
  /* ====================================================================================================
     THE TEAM ADAPTER: the Teams screen's program and every lifter's load (desk-season.js dsRenderTeams)
     ==================================================================================================== */
  // The team's week in the same cards (a day's head, the title rows, the lines on one grid, + Set, + Add exercise), written
  // once: a % of each lifter's max, or RPE. opts.bare: no head of its own (the Teams page draws the name, the weeks and
  // these tools in its own head: teamTools); opts.noLoads: no lifters' loads under each main lift (the page lists them as
  // rows under the week).
  function team(T, members, W, wi, opts) {
    opts = opts || {};
    S.team = T.id; S.teamWi = wi;
    var sec = E('div', { class: 'ds-sec dp-team' + (opts.bare ? ' is-bare' : ''), 'data-team': T.id });
    if (!opts.bare) {
      var hd = E('div', { class: 'dp-team-head' });
      hd.appendChild(E('h2', { class: 'dp-team-t' }, 'Week ' + (W.number || wi + 1) + ', the team’s program'));
      hd.appendChild(E('p', { class: 'dp-sub' }, 'Written once: a % of each lifter’s max, or RPE. Push gives it to everyone on their own loads; what you adjust for one stays theirs.'));
      hd.appendChild(teamTools(T, W, wi));
      sec.appendChild(hd);
    }
    var loads = typeof teamWeekLoads === 'function' ? teamWeekLoads(T.weeks, _tmKey(W, wi), members) : { cols: [], rows: [] };
    var env = { unit: unitTag(), show: showKg, team: true, nowIdx: -1 };
    var m = model(T.weeks, wi, env);
    var days = E('div', { class: 'dp-days' });
    var root = E('div', { class: 'dp is-team', 'data-wi': String(wi) });
    var wk = E('div', { class: 'dp-week is-sheet' });
    wk.appendChild(colsEl({ team: true }));
    m.days.forEach(function (d) {
      d.weekN = W.number || wi + 1;
      var D = W.days[d.idx];
      var card = E('article', { class: 'dp-day' + (d.rest ? ' is-rest' : ''), 'data-di': String(d.idx), 'data-day': d.key, 'aria-label': d.name || 'Day ' + (d.idx + 1) });
      var h = E('header', { class: 'dp-day-head' });
      var idw = E('div', { class: 'dp-day-id' });
      idw.appendChild(E('h3', { class: 'dp-day-title' }, d.name || 'Day ' + (d.idx + 1)));
      if (d.rest && !/^rest$/i.test(String(d.name || '').trim())) idw.appendChild(badgeEl({ status: 'rest' }));
      h.appendChild(idw);
      if (!d.rest && d.sum.sets) h.appendChild(sumEl(d.sum, null));
      card.appendChild(h);
      if (d.rest) { card.appendChild(E('p', { class: 'dp-rest' }, 'No training. Recovery is part of the plan.')); days.appendChild(card); return; }
      d.exercises.forEach(function (x) {
        var blk = exEl(null, null, wi, d, x, env, { team: { T: T, W: W } });
        var dayId = _tmKey(D, d.idx), exId = _tmKey(D.exercises[x.idx], x.idx);
        var ci = loads.cols.findIndex(function (c) { return c.dayId === dayId && c.exId === exId; });
        if (!opts.noLoads && ci >= 0 && loads.rows.length) blk.appendChild(membersEl(T, members, W, wi, loads, ci));
        card.appendChild(blk);
      });
      card.appendChild(addExBtn({ team: { T: T, W: W }, wi: wi, di: d.idx, dayId: D.id, dayName: 'the team’s ' + (d.name || 'day'), dayKey: d.key }));
      days.appendChild(card);
    });
    if (!(W.days || []).length) wk.appendChild(E('p', { class: 'dp-note-line' }, 'Week ' + (W.number || wi + 1) + ' has no sessions yet.'));
    wk.appendChild(days);
    root.appendChild(wk);
    sec.appendChild(root);
    return sec;
  }
  // The team week's own tools: Progress the week (a step on for everyone, or add or remove a week) and undo.
  function teamTools(T, W, wi, o) {
    var tools = E('div', { class: 'dp-tools' });
    var wk = E('button', { type: 'button', class: 'dp-tool', 'aria-haspopup': 'menu', 'aria-label': 'Progress the week' });
    wk.insertAdjacentHTML('beforeend', IC.up);
    wk.appendChild(E('span', { class: 'dp-tool-l' }, o && o.short ? 'Progress' : 'Progress the week'));
    tip(wk, 'Week ' + (W.number || wi + 1) + ' a step on for everyone, or add a week');
    wk.addEventListener('click', function (e) {
      e.stopPropagation();
      var n = (T.weeks || []).length;
      dkPopMenu(wk, [
        { label: '+2.5% on % sets', hint: 'Squat, bench, deadlift', run: function () { teamRemember(T, 'Progress week ' + (W.number || wi + 1)); dsProgressMaster(T, wi, 'pct'); } },
        { label: '+0.5 RPE on RPE sets', hint: 'Up to @10', run: function () { teamRemember(T, 'Progress week ' + (W.number || wi + 1)); dsProgressMaster(T, wi, 'rpe'); } },
        '-',
        { label: 'Add week ' + (n + 1), hint: 'A copy of week ' + (W.number || wi + 1), run: function () { teamRemember(T, 'Add a week'); dsAddMasterWeek(T, wi); } },
        n > 1 ? { label: 'Remove week ' + (W.number || wi + 1), danger: true, run: function () { teamRemember(T, 'Remove a week'); dsRemoveMasterWeek(T, wi); } } : null
      ].filter(Boolean), { alignRight: true });
    });
    tools.appendChild(wk);
    var u = E('button', { type: 'button', class: 'dp-tool dp-undo', 'aria-label': 'Undo', html: IC.undo });
    var top = S.teamUndo.filter(function (x) { return x.id === T.id; }).pop();
    u.disabled = !top;
    tip(u, top ? 'Undo: ' + top.label : 'Nothing to undo', undoKey());
    u.addEventListener('click', teamUndo);
    tools.appendChild(u);
    return tools;
  }
  function teamExMenu(T, W, wi, d, x) {
    var base = { wi: wi, di: d.idx, ei: x.idx, exId: x.key }, items = [];
    items.push({ label: 'Add a set', hint: 'Like the last', run: function () { teamRun(T, Object.assign({ t: 'addSet', label: 'Add a set' }, base), null, 'last:' + x.key); } });
    items.push({ label: 'Add a line', hint: 'A back-off', run: function () { teamRun(T, Object.assign({ t: 'addGroup', label: 'Add a line' }, base), null, 'last:' + x.key); } });
    if (x.lines.length > 1) x.lines.forEach(function (ln) { items.push({ label: 'Remove ' + roleWord(ln.role).toLowerCase() + ' ' + ln.sets + ' × ' + ln.reps, run: function () { teamRun(T, Object.assign({ t: 'removeGroup', start: ln.start, sid: ln.sid, label: 'Remove a line' }, base)); } }); });
    if (x.accMode === 'coach' || x.accMode === 'pick') {
      var on = x.accMode === 'pick';
      items.push('-', { label: on ? 'You set each lifter’s weight' : 'Let lifters pick the weight', hint: on ? 'In Each lifter’s loads' : 'By the RPE you wrote', run: function () { teamRun(T, Object.assign({ t: 'pick', on: !on, label: on ? 'You set ' + x.title + ' weights' : 'Lifters pick ' + x.title + ' weights' }, base)); } });
    }
    items.push('-', { label: 'Remove from week ' + d.weekN, danger: true, run: function () { teamRun(T, Object.assign({ t: 'removeEx', label: 'Remove ' + x.title }, base)); } });
    return items;
  }
  // Under a main lift: every lifter's own load for its top line, a face and a number each (click to adjust one).
  function membersEl(T, members, W, wi, loads, ci) {
    var col = loads.cols[ci];
    var box = E('div', { class: 'dp-mems', role: 'list', 'aria-label': col.label + ': each lifter’s load' });
    loads.rows.forEach(function (row) {
      var c = row.cells[ci], mb = (members || []).find(function (m) { return m.athleteId === row.athleteId; }) || {};
      var b = E('button', { type: 'button', class: 'dp-mem' + (c.ovr ? ' is-own' : '') + (c.over ? ' is-over' : '') + (c.noMax ? ' is-nomax' : ''), role: 'listitem' });
      b.appendChild(dkAv({ name: row.name, avatarUrl: (athleteOf(row.athleteId) || {}).avatarUrl }, 'is-sm'));
      b.appendChild(E('span', { class: 'dp-mem-n' }, first(row.name), c.logged ? E('span', { class: 'dp-mem-lifted' }, ' · lifted') : null));
      var v = E('span', { class: 'dp-mem-v' });
      if (c.noMax) v.textContent = 'No max';
      else {
        var t = typeof teamLoadText === 'function' ? teamLoadText(c.kg, row.unit) : showKg(c.kg) + ' kg';
        v.textContent = (c.approx ? '≈' : '') + t;
      }
      b.appendChild(v);
      var why = c.noMax ? 'No ' + String(col.lift) + ' max yet: their load stays blank until one is set'
        : c.over ? 'The same load for everyone: above ' + first(row.name) + '’s max of ' + showKg(c.max) + '. Click to adjust it for them'
        : c.ovr ? 'Adjusted by you for ' + first(row.name) + '. A push asks before changing it'
        : c.approx ? col.rx + ' from their max of ' + showKg(c.max) + ' (RPE chart)' : col.pct != null ? col.pct + '% of ' + showKg(c.max) : 'As written';
      if (c.ovr) v.insertBefore(E('i', { class: 'dp-mem-own', 'aria-hidden': 'true' }), v.firstChild);
      b.setAttribute('aria-label', row.name + ', ' + col.label + ': ' + v.textContent + '. ' + why);
      tip(b, why + (c.logged ? ' · lifted' : c.noMax ? '' : ' · click to adjust'));
      if (!c.noMax) b.addEventListener('click', function () { editMember(T, mb, W, wi, col, c, b); });
      box.appendChild(b);
    });
    return box;
  }
  function editMember(T, mb, W, wi, col, c, btn) {
    var unitLb = mb.unit === 'lbs' || mb.unit === 'lb';
    var inp = E('input', { type: 'text', inputmode: 'decimal', class: 'dp-mem-in', 'aria-label': first(mb.name) + '’s ' + col.label + ' load in ' + (unitLb ? 'lbs' : 'kg') });
    var cur = Number(c.kg) || 0;
    inp.value = cur > 0 ? String(unitLb ? Math.round(cur / KG_PER_LB * 10) / 10 : n2(cur)) : '';
    var v = btn.querySelector('.dp-mem-v');
    v.replaceWith(inp);
    if (typeof selectOnEntry === 'function') selectOnEntry(inp);
    inp.focus(); inp.select();
    var done = false;
    var finish = function (save) {
      if (done) return;
      done = true;
      var x = parseFloat(String(inp.value).replace(',', '.'));
      if (save && x > 0) {
        var kg = unitLb ? x * KG_PER_LB : x;
        if (Math.abs(kg - cur) >= 0.01 && typeof dsSetMemberLoad === 'function') {
          var guard = typeof dsGuardLoad === 'function' ? dsGuardLoad(mb, col, kg, inp.value, cur) : Promise.resolve(kg);
          guard.then(function (k) { if (k != null) dsSetMemberLoad(T, mb, W, wi, col, c, k); else if (typeof dsRenderTeams === 'function') dsRenderTeams(); });
          return;
        }
      }
      if (typeof dsRenderTeams === 'function') dsRenderTeams();
    };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', function () { finish(true); });
  }
  function wireTeam(inp, T, W, wi, d, x, ln) {
    var col = inp.getAttribute('data-col'), focusVal = null;
    inp.addEventListener('focus', function () { if (inp._edit != null && inp.value === inp._rest) inp.value = inp._edit; focusVal = inp.value; });
    var commit = function (want) {
      if (S.busy || !inp.isConnected) return true;
      if (inp.value === focusVal) return true;
      var op;
      if (col === 'w') {
        var parsed = inp.value.trim() ? dsParseMaster(inp.value.trim(), x.lift) : [];
        if (parsed == null) { bad(inp, 'Each part needs sets x reps, like 3x5 75% @8'); return false; }
        op = { t: 'sets', wi: wi, di: d.idx, ei: x.idx, exId: x.key, sets: parsed, label: x.title };
      } else {
        var tctx = { unit: unitTag(), toKg: function (v) { return displayToKg(v); }, maxKg: 0, main: isMain(x.lift), team: true, cols: [] };
        var plan = col === 'e' ? planEffort(ln, inp.value, tctx) : planCell(ln, col, inp.value, tctx);
        if (plan.error) { bad(inp, plan.error); return false; }
        if (plan.none) { focusVal = inp.value; return true; }
        op = { t: plan.t, wi: wi, di: d.idx, ei: x.idx, exId: x.key, start: ln.start, sid: ln.sid, patch: plan.patch, to: plan.to, label: x.title + ', week ' + d.weekN };
      }
      inp.classList.remove('is-bad');
      focusVal = inp.value;
      teamRun(T, op, want);
      return true;
    };
    inp._commit = function () { return commit(null); };
    inp.addEventListener('blur', function (e) { var rt = e.relatedTarget; commit(rt && rt.getAttribute ? rt.getAttribute('data-k') : null); if (inp.isConnected && inp.value === inp._edit) inp.value = inp._rest; });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!e.shiftKey && col === 'f' && isLastLine(x, ln)) { if (commit(null) !== false) teamRun(T, { t: 'addGroup', wi: wi, di: d.idx, ei: x.idx, exId: x.key, label: 'Add a set' }, null, 'last:' + x.key); return; }
        var t = neighbour(inp, e.shiftKey ? -1 : 1); var k = t ? t.getAttribute('data-k') : null; if (commit(k) !== false && t && t.isConnected) { t.focus(); if (t.select) t.select(); }
      }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); inp.value = focusVal; inp.blur(); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && col !== 'f' && col !== 'w') { var tso = { unit: unitTag(), rir: ln && ln.effort.rir }, nv = col === 'e' ? stepEffort(inp.value, e.key === 'ArrowUp' ? 1 : -1, tso) : stepCell(col, inp.value, e.key === 'ArrowUp' ? 1 : -1, tso); if (nv != null) { e.preventDefault(); inp.value = nv; inp.select(); } }
    });
  }
  function teamRemember(T, label) {
    var t = (Store.get().teams || []).find(function (x) { return x.id === T.id; }) || T;
    S.teamUndo.push({ id: T.id, weeks: JSON.stringify(t.weeks || []), label: label || 'Edit' });
    if (S.teamUndo.length > 60) S.teamUndo.shift();
  }
  // A team edit: saved once with the team's compare-and-swap (desk-season.js dsEditMaster), then the page again, the coach
  // still in the cell they moved to (or the new line: after 'last:<exercise>', a new exercise: after 'enter:<exercise>').
  // Push then says who it reaches.
  function teamRun(T, op, want, after) {
    teamRemember(T, op.label);
    dsEditMaster(T.id, function (weeks) { return mutate(weeks, op, { team: true }) ? true : false; }, function () {
      if (typeof dsRenderTeams === 'function') dsRenderTeams();
      var host = document.getElementById('deskTeams');
      if (!host) return;
      var a = String(after || ''), exk = a.replace(/^(last|enter):/, '');
      if (/^last:/.test(a)) {
        var blk = host.querySelector('.dp-ex[data-ex="' + cssEsc(exk) + '"]'), rows = blk ? blk.querySelectorAll('.dp-line') : [];
        var lr = rows[rows.length - 1]; arrive(lr);
        var c = lr && lr.querySelector('.dp-cell.dp-n'); if (c) { c.focus({ preventScroll: true }); c.select(); }
        return;
      }
      if (/^enter:/.test(a)) arrive(host.querySelector('.dp-ex[data-ex="' + cssEsc(exk) + '"]'), -8);
      var t = want ? host.querySelector('[data-k="' + cssEsc(want) + '"]') : null;
      if (t) { t.focus({ preventScroll: true }); if (t.select) t.select(); }
    }).then(function (ok) { if (!ok) { var st = S.teamUndo; if (st.length && st[st.length - 1].id === T.id) st.pop(); } });
  }
  function teamUndo() {
    var id = S.team, st = S.teamUndo, i = -1;
    for (var j = st.length - 1; j >= 0; j--) if (st[j].id === id) { i = j; break; }
    if (i < 0) { say('Nothing to undo'); return; }
    var u = st.splice(i, 1)[0], old = JSON.parse(u.weeks);
    dsEditMaster(id, function (weeks) { weeks.splice.apply(weeks, [0, weeks.length].concat(old)); return true; }, function () { if (typeof dsRenderTeams === 'function') dsRenderTeams(); say('Undone: ' + u.label); });
  }

  /* ====================================================================================================
     THE PLACE, THE SWITCH, THE FINDER (15 Dec, second pass; the owner: "I click teams and then I click lifters again, it
     doesn't take me back where I was"; "still a little hard to find whatever you are looking for").
     Programs has two sections of its own, Lifters and Templates (Teams is its own screen), each with a list and an editor.
     Each keeps its place (what was open, the scroll) while you're in the other, on Teams, or on another screen; the rail's
     Programs, pressed on Programs, and ‹ Programs go to the list. The address says the place (#programs, #programs?lifter=
     ID, #programs?section=templates, #programs?tpl=ID), so back and forward follow it.
     ==================================================================================================== */
  S.places = {};
  function selEl() { return document.getElementById('progAthlete'); }
  function onPrograms() { return typeof _dk !== 'undefined' && _dk.screen === 'programs'; }
  function curSec() { return typeof _dk !== 'undefined' && (_dk.pbMode === 'templates' || (S.over && S.overTab === 'templates')) ? 'templates' : 'lifters'; }
  function snap() {
    var a = document.getElementById('programArea'), sel = selEl();
    var tpl = typeof _dk !== 'undefined' && _dk.pbMode === 'templates';
    return { kind: tpl || !S.over ? 'editor' : 'list', aid: sel ? sel.value : '', tpl: tpl ? _dk.pbTpl : null, scroll: a ? a.scrollTop : 0 };
  }
  function hasAid(aid) { var sel = selEl(); return !!aid && !!sel && [].some.call(sel.options || [], function (o) { return o.value === aid; }); }
  function applySec(sec) {
    var p = S.places[sec];
    if (sec === 'templates') {
      if (p && p.kind === 'editor' && p.tpl) { _dk.pbMode = 'templates'; _dk.pbTpl = p.tpl; S.over = false; }
      else { _dk.pbMode = 'athletes'; S.over = true; S.overTab = 'templates'; }
      return;
    }
    _dk.pbMode = 'athletes'; S.overTab = 'lifters';
    if (p && p.kind === 'editor' && hasAid(p.aid)) { S.over = false; selEl().value = p.aid; S.keepEditor = true; }
    else S.over = true;
  }
  function restoreScroll(sec) {
    var p = S.places[sec || curSec()];
    if (!p) return;
    var go = function () { var a = document.getElementById('programArea'); if (a) a.scrollTop = p.scroll || 0; };
    go();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  }
  function hashQ() {
    if (typeof _dk === 'undefined') return '';
    if (_dk.pbMode === 'templates') return _dk.pbTpl ? '?tpl=' + encodeURIComponent(_dk.pbTpl) : '?section=templates';
    if (S.over || S.over === null) return S.overTab === 'templates' ? '?section=templates' : '';
    var sel = selEl();
    return sel && sel.value ? '?lifter=' + encodeURIComponent(sel.value) : '';
  }
  function pushHash() { if (onPrograms() && typeof dkSetHash === 'function') dkSetHash('programs', {}); }
  // desk.js deskGo: leaving Programs (its place kept), entering it (an address's place, else the one kept), entered (scroll)
  function leave() { S.places[curSec()] = snap(); S.lastSec = curSec(); if (typeof dkTplDone === 'function') dkTplDone(); }
  function enter(opts, prev) {
    opts = opts || {};
    if (opts.route) {
      var q = opts.route, aid = q.lifter ? decodeURIComponent(q.lifter) : '';
      if (q.tpl) { _dk.pbMode = 'templates'; _dk.pbTpl = decodeURIComponent(q.tpl); S.over = false; }
      else if (q.section === 'templates') { _dk.pbMode = 'athletes'; S.over = true; S.overTab = 'templates'; }
      else if (aid) { _dk.pbMode = 'athletes'; S.overTab = 'lifters'; S.over = false; S.keepEditor = true; var sel = selEl(); if (sel) { if (!hasAid(aid)) sel.appendChild(E('option', { value: aid }, aid)); sel.value = aid; } }
      else { _dk.pbMode = 'athletes'; S.over = true; S.overTab = 'lifters'; }
      S.routed = true;
      return;
    }
    S.routed = false;
  }
  function entered(prev) {
    if (S.routed) { S.routed = false; return; }
    if (prev !== 'programs') restoreScroll();
    if (typeof dkSetHash === 'function') dkSetHash('programs', { replace: true });
  }
  // The rail's Programs on Programs, and ‹ Programs: the section's list.
  function toList() {
    if (!commitOpen()) return;
    closePop();
    var sec = curSec();
    S.places[sec] = { kind: 'list', scroll: 0 };
    _dk.pbMode = 'athletes'; S.over = true; S.overTab = sec;
    if (typeof loadProgram === 'function') loadProgram();
    pushHash();
    var a = document.getElementById('programArea'); if (a) a.scrollTop = 0;
  }
  // The switch: Lifters · Teams · Templates. One look and one place on every Programs pane (the overview's head, the
  // list beside the builder, Teams' list): words, the one you're in underlined, the counts quiet.
  function go(sec) {
    if (sec === 'teams') { if (onPrograms()) leave(); if (typeof deskGo === 'function') deskGo('teams'); return; }
    if (onPrograms()) {
      if (!commitOpen()) return;
      closePop();
      if (curSec() === sec) return;
      S.places[curSec()] = snap();
      applySec(sec);
      if (typeof loadProgram === 'function') loadProgram();
      pushHash();
      restoreScroll(sec);
      return;
    }
    applySec(sec);
    S.lastSec = sec;
    if (typeof deskGo === 'function') deskGo('programs');
  }
  function switchEl(on) {
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null, s = Store.get();
    var nL = (s.athletes || []).filter(function (a) { return a.coachId === me; }).length;
    var nT = typeof dsTeams === 'function' ? dsTeams().length : 0;
    var nP = (s.programTemplates || []).filter(function (t) { return t.coachId === me; }).length;
    var nav = E('nav', { class: 'pg-sw', 'aria-label': 'Programs: lifters, teams or templates' });
    [['lifters', 'Lifters', nL], ['teams', 'Teams', nT], ['templates', 'Templates', nP]].forEach(function (x) {
      var cur = x[0] === on;
      var b = E('button', { type: 'button', class: 'pg-sw-b' + (cur ? ' on' : ''), 'data-sec': x[0], 'aria-current': cur ? 'page' : 'false' }, x[1], x[2] ? E('span', { class: 'pg-sw-n' }, String(x[2])) : null);
      hold(b);
      b.addEventListener('click', function () { if (!cur) go(x[0]); });
      nav.appendChild(b);
    });
    return nav;
  }
  // The finder: one box for "a lifter's program", "a template of mine", "a team's week". Each result says what it is in
  // words. / focuses it (desk.js), ↑ ↓ move, Enter opens, Esc clears.
  function findItems(q) {
    var n = normQ(q);
    if (!n) return [];
    var me = typeof _dkCoachMeId === 'function' ? _dkCoachMeId() : null, s = Store.get(), out = [];
    var score = function (texts) {
      var best = 9;
      texts.forEach(function (t, i) {
        var x = normQ(t || ''); if (!x) return;
        var at = x.indexOf(n); if (at < 0) return;
        var sc = (at === 0 ? 0 : x.charAt(at - 1) === ' ' ? 1 : 2) + i * 3;
        if (sc < best) best = sc;
      });
      return best;
    };
    (s.athletes || []).filter(function (a) { return a.coachId === me; }).forEach(function (a) {
      var prog = progOf(a.id), sc = score([a.name, prog && prog.name]);
      if (sc >= 9) return;
      var line = prog ? String(prog.name || 'Block') + ' · ' + blockWords(prog, a.id, envFor(prog, a.id)) : 'No block yet';
      out.push({ sc: sc, kind: sc >= 3 ? 'Lifter’s block' : 'Lifter', name: a.name || 'Lifter', line: line, run: function () { openDay(a.id, null, null); } });
    });
    if (typeof inviteDraftsOn === 'function' && inviteDraftsOn() && typeof invitedLifters === 'function') invitedLifters(me).forEach(function (x) {
      var sc = score([x.name, x.inv && x.inv.email]);
      if (sc >= 9) return;
      out.push({ sc: sc + 1, kind: 'Invited', name: x.name || 'Your new lifter', line: x.prog ? invitedLine(x.prog) : 'No program yet', run: function () { if (typeof openInviteProgram === 'function') openInviteProgram(x.inv.code); } });
    });
    (s.programTemplates || []).filter(function (t) { return t.coachId === me; }).forEach(function (t) {
      var sc = score([t.name]);
      if (sc >= 9) return;
      var weeks = (t.payload && t.payload.weeks) || [];
      out.push({ sc: sc, kind: 'Template', name: t.name || 'Template', line: plural(weeks.length, 'week'), run: function () { S.places.templates = { kind: 'editor', tpl: t.id, scroll: 0 }; go2tpl(t.id); } });
    });
    (typeof dsTeams === 'function' ? dsTeams() : []).forEach(function (T) {
      var sc = score([T.name]);
      if (sc >= 9) return;
      out.push({ sc: sc, kind: 'Team', name: T.name || 'Team', line: plural((T.members || []).length, 'lifter') + ((T.weeks || []).length ? ' · ' + plural(T.weeks.length, 'week') : ''), run: function () { if (onPrograms()) leave(); if (typeof _ds !== 'undefined') { _ds.team = T.id; _ds.wk = null; } if (typeof deskGo === 'function') deskGo('teams'); } });
    });
    out.sort(function (x, y) { return x.sc - y.sc || String(x.name).localeCompare(String(y.name)); });
    return out.slice(0, 8);
  }
  function go2tpl(id) {
    if (onPrograms()) { if (!commitOpen()) return; closePop(); S.places[curSec()] = snap(); }
    _dk.pbMode = 'templates'; _dk.pbTpl = id; S.over = false;
    if (onPrograms()) { if (typeof loadProgram === 'function') loadProgram(); pushHash(); }
    else if (typeof deskGo === 'function') deskGo('programs');
  }
  var FIND_N = 0;
  function findEl() {
    var id = 'pgFind' + (++FIND_N);
    var wrap = E('div', { class: 'pg-find' });
    var lab = E('label', { class: 'dk-search pg-find-q' });
    lab.insertAdjacentHTML('beforeend', typeof DK_IC !== 'undefined' && DK_IC.search ? DK_IC.search : IC.search);
    var inp = E('input', { type: 'search', placeholder: 'Lifter, team or template', 'aria-label': 'Find a lifter, a block, a template or a team', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false' });
    lab.appendChild(inp);
    if (typeof dkKbd === 'function') lab.appendChild(dkKbd('/')); else lab.appendChild(E('kbd', { class: 'pg-find-k', 'aria-hidden': 'true' }, '/'));
    wrap.appendChild(lab);
    var list = E('div', { class: 'pg-res', role: 'listbox', id: id, 'aria-label': 'Found' });
    list.hidden = true;
    wrap.appendChild(list);
    var items = [], act = 0;
    var close = function () { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
    var paint = function () {
      list.innerHTML = '';
      var q = inp.value.trim();
      if (!q) { close(); return; }
      if (!items.length) list.appendChild(E('div', { class: 'pg-rnone' }, 'Nothing called “' + q + '”'));
      items.forEach(function (it, i) {
        var o = E('div', { class: 'pg-ro' + (i === act ? ' is-act' : ''), role: 'option', id: id + '-' + i, 'aria-selected': String(i === act) });
        o.appendChild(E('span', { class: 'pg-rn' }, it.name));
        o.appendChild(E('span', { class: 'pg-rk' }, it.kind));
        o.appendChild(E('span', { class: 'pg-rl' }, it.line || ''));
        o.addEventListener('mousedown', function (e) { e.preventDefault(); pick(i); });
        o.addEventListener('mousemove', function () { if (act !== i) { act = i; paint(); } });
        list.appendChild(o);
      });
      list.hidden = false;
      inp.setAttribute('aria-expanded', 'true');
      if (items.length) inp.setAttribute('aria-activedescendant', id + '-' + act); else inp.removeAttribute('aria-activedescendant');
    };
    var pick = function (i) { var it = items[i]; if (!it) return; inp.value = ''; close(); inp.blur(); it.run(); };
    inp.addEventListener('input', function () { items = findItems(inp.value); act = 0; paint(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); act = (act + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(act); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (inp.value) { inp.value = ''; items = []; close(); } else inp.blur(); }
    });
    inp.addEventListener('focus', function () { if (inp.value.trim()) paint(); });
    inp.addEventListener('blur', function () { setTimeout(close, 120); });
    return wrap;
  }

  window.DeskProgram = {
    // the desk
    head: head, body: body, empty: empty, paintList: paintList, paintRows: paintRows, order: order, step: step, openLifter: openLifter,
    overview: overview, forLifter: forLifter, backToOverview: backToOverview, refocus: refocus,
    readSheet: readSheet, pushHash: pushHash, fullScreen: fsToggle, fsApply: fsApply, leave: leave, enter: enter, entered: entered, toList: toList, go: go, hashQ: hashQ, switchEl: switchEl, findEl: findEl, findItems: findItems, curSec: curSec,
    focusExercise: focusExercise, repaintHead: repaintHead, publishWeek: publishWeek, writeWeekFor: doWriteWeek, writeThem: writeThem, commitOpen: commitOpen, team: team, teamTools: teamTools, teamUndo: teamUndo,
    pickWeek: pickWeek, state: function () { return S; }, preview: togglePreview, printWeek: printWeek, jumpTo: jumpTo, closePop: closePop, openDay: openDay, envFor: envFor,
    // pure, for tests
    model: model, exLines: exLines, roleOf: roleOf, loadCell: loadCell, effortCell: effortCell, liftedOf: liftedOf, gapCls: gapCls, setGap: setGap, weekState: weekState,
    parseLoadCell: parseLoadCell, parseEffortCell: parseEffortCell, fieldsPatch: fieldsPatch, planCell: planCell, stepCell: stepCell, typedLineSets: typedLineSets,
    refuse: refuse, mutate: mutate, writeSource: writeSource, writeWeek: writeWeek, appendWeeks: appendWeeks, keepDraftsTrailing: keepDraftsTrailing,
    listStatus: listStatus, crimson: crimson, pendingSuggestions: pendingSuggestions, seedAccessories: seedAccessories, isRest: isRest,
    gapTone: gapTone, gapWord: gapWord, setTone: setTone, dayMinutes: dayMinutes, daySummary: daySummary, weekEffort: weekEffort, stripModel: stripModel,
    pickerItems: pickerItems, pickerSearch: pickerSearch, splitTyped: splitTyped, normQ: normQ,
    blockRows: blockRows, deloadSets: deloadSets, tsvParse: tsvParse, sheetLike: bgSheetLike, dateClash: dateClash, planEffort: planEffort, stepEffort: stepEffort, blockSum: blockSum, dueOf: dueOf
  };
})();
