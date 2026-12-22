/* coach-lifters.js: the coach's Today and Lifters (2026-10-26, round 2; the laptop's v3, 2 Nov).
   Today (laptop, coach-home.js renderDesk hands over to CoachLifters.renderToday): Do first (the most
   urgent jobs, the first fix in red), Your team (Roster in four lanes, Training, Effort, Strength, Meets,
   Where everyone is, the business line), then Your list (every other job, one list, tabs by kind).
   Lifters (laptop, desk.js deskRenderRoster hands over; ?oldroster=1 keeps the old board, the Calendar
   stays its own mode), 9 Dec as the website's coach desk draws it (coach-preview/desk/lifters.html): a toolbar
   (‹ n of N ›, List | Table | Calendar, the lifter's Contact, Message and the one crimson), the list (a view
   menu, Add a lifter, the search, lanes that fold, rows of face, name, total, reason, change) beside one
   lifter's page (face, name, three facts; Overview · Training · Progress · Meets · Notes), or everyone
   compared (Table), or a new coach's first run with a faded Example. Its styles: desk-lifters.css.
   iPhone (html.native) and phone web: the Lifters tab is the team tiles, Do first and the groups; a lifter
   pushes in (section[data-pane="lifter"]). Wide screens (the iPhone Duo open, iPad, 700 px and up) show
   the list and the lifter side by side.
   Everything comes from the app's own model: desk.js dkRowsFresh() → app.js deskRows / deskReasons /
   deskQueue / coachAthleteStatus; the fixes are Home's (coach-home.js CoachHome.fixFor). */
(function () {
  'use strict';
  var LIFT = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
  var LIFTS = ['squat', 'bench', 'deadlift'];
  var LIFT_CLS = { squat: 'l-sq', bench: 'l-be', deadlift: 'l-dl' };
  var IC = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    msg: '<path d="M20 11.5a7.8 7.8 0 0 1-11.4 6.9L4 20l1.5-4.3A7.8 7.8 0 1 1 20 11.5z"/>',
    pen: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5.5a2.8 2.8 0 0 0 2.8 3.6M16 6h2.5a2.8 2.8 0 0 1-2.8 3.6M12 13v3.5M8.5 20h7M10 16.5h4"/>',
    alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5M12 16.2v.01"/>',
    scale: '<rect x="4" y="5" width="16" height="15" rx="4"/><path d="M8.8 10.2a3.6 3.6 0 0 1 6.4 0"/><path d="m12 10.6 1.4-1.6"/>',
    gauge: '<path d="M4.5 16.5a7.5 7.5 0 1 1 15 0"/><path d="m12 16.5 3.4-4.2"/>',
    pulse: '<path d="M3 12h4l2.2-4.5 4 9 2.3-4.5H21"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 10 5-3v10l-5-3z"/>',
    trend: '<path d="m4 16 5-5 4 3 7-7"/><path d="M15 7h5v5"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 9.5h16M8.5 3v4M15.5 3v4"/><path d="m9 14.6 2 2 4-4"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
    flag: '<path d="M5 21V4M5 4h12l-2.5 4L17 12H5"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    open: '<path d="M7 17 17 7M9 7h8v8"/>',
    blocks: '<path d="M4 20V10M9 20V4M15 20v-7M20 20V8"/>',
    steps: '<path d="M4 19h4.5v-4.5H13V10h4.5V5.5H20"/>',
    play: '<path d="M8 5.8v12.4a.8.8 0 0 0 1.2.7l9.7-6.2a.8.8 0 0 0 0-1.4L9.2 5.1A.8.8 0 0 0 8 5.8z"/>'
  };
  function ic(k, w) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[k] || IC.chev) + '</svg>'; }
  function esc(s) { return typeof escHtml === 'function' ? escHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function first(n) { return String(n || '').trim().split(' ')[0]; }
  function num(v) { return typeof _num === 'function' ? _num(v) : Math.round(Number(v) * 100) / 100; }
  function kgShow(v) { return typeof kgToDisplay === 'function' ? kgToDisplay(v) : Number(v); }
  function unit() { return typeof unitLabel === 'function' ? unitLabel() : 'kg'; }
  function wt(v) { return typeof exactW === 'function' ? exactW(v) : String(num(v)); }
  function isDeskNow() { return typeof isDesk === 'function' && isDesk(); }
  function node(tag, attrs, html) { var n = document.createElement(tag); if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, attrs[k]); }); if (html != null) n.innerHTML = html; return n; }
  function avHtml(a, cls) { var name = (a && a.name) || '?'; var hue = typeof avatarHue === 'function' ? avatarHue(name) : 0; var ini = typeof initials === 'function' ? initials(name) : name.slice(0, 2).toUpperCase(); return '<span class="ui-av av-h' + hue + (cls ? ' ' + cls : '') + '" data-name="' + esc(name) + '" aria-hidden="true">' + (a && a.avatarUrl ? '<img src="' + esc(a.avatarUrl) + '" alt="">' : esc(ini)) + '</span>'; }
  function todayIso() { return typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10); }
  function addDays(iso, n) { if (typeof _isoAddDays === 'function') return _isoAddDays(iso, n); var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function mondayOf(iso) { if (typeof _isoMonday === 'function') return _isoMonday(iso); var d = new Date(iso + 'T12:00:00Z'); var k = (d.getUTCDay() + 6) % 7; return addDays(iso, -k); }
  function daysBetween(a, b) { return Math.round((Date.parse(String(b).slice(0, 10) + 'T12:00:00Z') - Date.parse(String(a).slice(0, 10) + 'T12:00:00Z')) / 86400000); }
  function daysText(d) { if (d <= 0) return 'today'; if (d === 1) return 'tomorrow'; if (d < 21) return 'in ' + d + ' days'; var w = Math.round(d / 7); return 'in ' + w + (w === 1 ? ' week' : ' weeks'); }
  // Dates in the device's own format, like the rest of the app (fmtDateShort): "Sep 7" or "7 Sept".
  function localDate(iso, o) { try { var d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); return isNaN(d) ? '' : d.toLocaleDateString(undefined, o); } catch (e) { return ''; } }
  function dateShort(iso) { return localDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }) || String(iso).slice(0, 10); }
  function dayMonth(iso) { return localDate(iso, { day: 'numeric', month: 'short' }) || String(iso).slice(5, 10); }
  function whenText(iso, t) { var d = daysBetween(String(iso).slice(0, 10), t || todayIso()); if (d <= 0) return 'today'; if (d === 1) return 'yesterday'; if (d < 7) return localDate(iso, { weekday: 'short' }) || dateShort(iso); return dateShort(iso); }
  function clip(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; }
  // A voice note's message body is the app's own label ("Voice note · 0:24", voice.js / db.js), not words they wrote.
  function isVoiceBody(b) { return /^Voice note · \d+:\d{2}$/.test(String(b || '').trim()); }
  // A job's second line: their words in quotes; a voice note as itself, after a small play glyph.
  function detailHtml(t) { return (t.voice ? '<i class="cl-vplay" aria-hidden="true">' + ic('play') + '</i>' : '') + esc(t.detail); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  // Phone text that wraps cleanly (escaped text only, never markup): a " · " holds on to the words either
  // side (no line starts or ends on the dot), a number keeps its unit ("0.3 kg", "1 day ago").
  function keepDots(text) { return String(text).replace(/ · /g, ' · ').replace(/(\d) (?=[A-Za-z])/g, '$1 ').replace(/ ago\b/g, ' ago'); }


  function clsNum(c) { var v = parseFloat(String(c == null ? '' : c).replace(',', '.')); return v > 0 ? v : null; }
  function clsText(c) { var v = clsNum(c); return v ? String(num(v)) : String(c || ''); }
  function namesList(list, max) { max = max || 3; return list.slice(0, max).join(', ') + (list.length > max ? ' +' + (list.length - max) : ''); }

  /* =====================================================================================
     PURE: the week ring, the jobs and their urgency, the team summary, a lifter's data.
     ===================================================================================== */

  // The week ring: one segment per planned session, the ones trained in the last 7 days filled.
  function clRing(trained, planned) {
    var n = Math.max(0, Math.min(7, Math.round(Number(planned) || 0)));
    if (!n) return null;
    var t = Math.max(0, Math.round(Number(trained) || 0));
    return { n: n, k: Math.min(n, t), trained: t, text: t + ' of ' + n + ' sessions in the last 7 days' };
  }

  var KIND = { first: 'answer', message: 'answer', note: 'answer', formcheck: 'answer', pain: 'check', checkin: 'check', nocheckin: 'check', readiness: 'check', overshoot: 'check', drift: 'check',
    quiet: 'check', never: 'check', missed: 'check', stalling: 'check', meet: 'meet', weight: 'meet', offpace: 'meet', blockend: 'write', blockdone: 'write', noprogram: 'write', unpub: 'write' };
  // The order of every list (the owner's call, 29 Oct: pain first, everywhere): a pain comes first, whatever else is
  // going on, a meet today next; after that how soon (clTier) decides and the kind breaks ties, in this order.
  var ORDER = ['pain', 'meetday', 'busy', 'weight', 'meet', 'overshoot', 'first', 'message', 'formcheck', 'drift', 'note', 'checkin', 'nocheckin', 'readiness', 'offpace',
    'unpub', 'blockdone', 'blockend', 'quiet', 'missed', 'never', 'noprogram', 'stalling', 'write'];
  function waitHours(x) { var m = /(\d+)\s*(h|d)\b/.exec((x && x.text) || ''); if (!m) return 0; return Number(m[1]) * (m[2] === 'd' ? 24 : 1); }
  // How soon: 0 today, 1 this week's health and deadlines, 2 the program and replies, 3 planning and
  // engagement, 4 the long view. Pure over the row: unit-tested.
  function clTier(r, x, today) {
    var d = r.meet ? r.meet.days : null, st = r.status || {};
    switch (x.type) {
      case 'meetday': return 0;
      case 'busy': return x.tier != null ? x.tier : 1;   // a busy week (busy-week.js): today or tomorrow is the first day they can train → 0
      case 'pain': {
        var p = st.pain, rep = p && p.report;
        var recent = rep && rep.day ? daysBetween(rep.day, today || todayIso()) <= 1 : true;
        if (d != null && d <= 2) return 0;
        if (recent && ((rep && Number(rep.severity) >= 7) || (p && p.count >= 2))) return 0;
        return 1;
      }
      case 'weight': return d != null && d <= 2 ? 0 : d != null && d <= 14 ? 1 : 3;
      case 'meet': return d != null && d <= 1 ? 0 : 2;
      case 'overshoot': return x.tone === 'alert' ? 1 : 2;
      case 'first': return 1;   // their first session: the moment a new lifter learns whether anyone is watching (8 Dec)
      case 'message': return waitHours(x) >= 24 ? 1 : 2;
      case 'checkin': return x.tone === 'warn' ? 1 : 2;
      case 'formcheck': case 'drift': case 'note': case 'readiness': case 'offpace': return 2;
      // A week written and not published (desk-program.js drafts): more urgent as it nears; started already, today.
      case 'unpub': return x.days == null ? 2 : x.days <= 1 ? 0 : x.days <= 3 ? 1 : 2;
      case 'blockdone': case 'blockend': case 'quiet': case 'missed': case 'never': case 'nocheckin': return 3;   // a check-in nudge is engagement: low urgency
      default: return 4;
    }
  }
  function sev(it) {
    var r = it.r, x = it.reason || {}, st = (r && r.status) || {};
    if (it.type === 'pain') return (r && r.meet && r.meet.days <= 2 ? -100 : 0) - ((st.pain && st.pain.report && Number(st.pain.report.severity)) || 0) - ((st.pain && st.pain.count) || 0);
    if (it.type === 'weight') return -((r && r.bw && r.bw.over) || 0);
    if (it.type === 'message' || it.type === 'note') return -waitHours(x);
    if (it.type === 'quiet') return -(st.ago || 0);
    if (it.type === 'meetday') return -(it.rows ? it.rows.length : 0);
    return 0;
  }
  function jobCmp(a, b) {
    return (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.type === 'pain' ? 0 : 1) - (b.type === 'pain' ? 0 : 1) || a.tier - b.tier || a.order - b.order || sev(a) - sev(b) ||
      String(a.name || '').localeCompare(String(b.name || ''));
  }
  // Every job on the roster, one per lifter per kind (their most urgent reason of that kind), plus one
  // item per meet happening today or tomorrow. opts: { today, done: { athleteId: 1 }, toWrite: [{ r, week }],
  // formChecksApart (the desk: a video waiting is a job of its own, never folded into a message's; only Done covers it) }.
  // → [{ key, kind: meetday|answer|check|meet|write, type, tier, order, r, rows, reason, meet, done }] most urgent first.
  // What the coach's action covers, job by job. done[id] is 'reply' (a message answers and checks in),
  // 'apply' (next week published: it's written, and the RPE that asked for it is settled) or anything
  // else truthy for everything (Done / E). So a reply to Arjun leaves his next week still to write.
  function covers(v, kind) {
    if (!v) return false;
    if (v === 'reply') return kind === 'answer' || kind === 'check';
    if (v === 'apply') return kind === 'write' || kind === 'check';
    return true;
  }
  function clJobs(rows, opts) {
    opts = opts || {};
    var t = opts.today || todayIso(), done = opts.done || {};
    var items = [], md = {};
    (rows || []).forEach(function (r) {
      if (!r.meet || r.meet.days > 1 || r.meet.days < 0) return;
      var m = r.meet.meet || {}, k = String(m.name || 'Meet').trim().toLowerCase() + '|' + String(m.date || '').slice(0, 10);
      (md[k] = md[k] || { key: 'meetday:' + k, kind: 'meetday', type: 'meetday', tier: 0, order: ORDER.indexOf('meetday'), rows: [], meet: m, days: r.meet.days, name: m.name || 'Meet' }).rows.push(r);
    });
    Object.keys(md).forEach(function (k) {
      var g = md[k];
      g.over = g.rows.filter(function (r) { return r.bw && r.bw.over > 0; }).sort(function (a, b) { return b.bw.over - a.bw.over; });
      g.unplanned = g.rows.filter(function (r) { return !meetAttemptsSet(r.meet.meet); });
      g.done = g.rows.every(function (r) { return covers(done[r.athlete.id], 'meetday'); });
      items.push(g);
    });
    (rows || []).forEach(function (r) {
      var best = {};
      (r.reasons || []).forEach(function (x) {
        var kind = KIND[x.type];
        if (!kind) return;
        if ((x.type === 'meet' || x.type === 'weight') && r.meet && r.meet.days <= 1 && r.meet.days >= 0) return;   // the meet-day item has it
        var apart = !!opts.formChecksApart && x.type === 'formcheck', slot = apart ? 'formcheck' : kind;
        var it = { key: r.athlete.id + ':' + slot, kind: kind, type: x.type, tier: clTier(r, x, t), order: ORDER.indexOf(x.type), r: r, reason: x, name: r.athlete.name,
          done: apart ? done[r.athlete.id] === 1 || done[r.athlete.id] === true : covers(done[r.athlete.id], kind) };
        if (!best[slot] || jobCmp(it, best[slot]) < 0) best[slot] = it;
      });
      Object.keys(best).forEach(function (k) { items.push(best[k]); });
    });
    // Busy weeks (busy-week.js): a lifter's days for this week, waiting for the coach's yes. opts.busy: [{ r, info }]
    (opts.busy || []).forEach(function (b) {
      if (!b || !b.r || !b.info) return;
      var id = b.r.athlete.id, x = { type: 'busy', tier: b.info.tier };
      items.push({ key: id + ':busy', kind: 'busy', type: 'busy', tier: clTier(b.r, x, t), order: ORDER.indexOf('busy'), r: b.r, reason: x, info: b.info, name: b.r.athlete.name,
        done: done[id] === 1 || done[id] === true });
    });
    // A week the coach wrote and hasn't published, starting within a week (app.js programUnpublished): Publish. It is the
    // lifter's write job (the others for them go); nothing publishes by itself.
    (rows || []).forEach(function (r) {
      var up = typeof programUnpublished === 'function' && r.status ? programUnpublished(r.status.program, t) : null;
      if (!up || (up.days != null && up.days > 7)) return;
      var id = r.athlete.id, x = { type: 'unpub', days: up.days, idx: up.idx, number: up.number, start: up.start };
      for (var k = items.length - 1; k >= 0; k--) if (items[k].r && items[k].r.athlete.id === id && items[k].kind === 'write') items.splice(k, 1);
      items.push({ key: id + ':unpub', kind: 'write', type: 'unpub', tier: clTier(r, x, t), order: ORDER.indexOf('unpub'), r: r, reason: x, week: up.number, name: r.athlete.name, done: covers(done[id], 'write') });
    });
    (opts.toWrite || []).forEach(function (w) {
      if (!w || !w.r) return;
      var id = w.r.athlete.id;
      if (items.some(function (it) { return it.r && it.r.athlete.id === id && it.kind === 'write'; })) return;
      items.push({ key: id + ':write', kind: 'write', type: 'write', tier: 4, order: ORDER.indexOf('write'), r: w.r, week: w.week, rule: !!w.rule, name: w.r.athlete.name, done: covers(done[id], 'write') });
    });
    return items.sort(jobCmp);
  }
  // The lifter's most urgent open job (their flag), or null.
  function clTopJob(r, jobs) {
    var id = r.athlete.id;
    var mine = (jobs || []).filter(function (it) { return !it.done && (it.r ? it.r.athlete.id === id : (it.rows || []).some(function (x) { return x.athlete.id === id; })); });
    return mine[0] || null;
  }

  // The team at a glance. opts: { today, days(athleteId) → [{ iso, on }] (the last 7 days) }.
  function clTeam(rows, opts) {
    opts = opts || {};
    var t = opts.today || todayIso();
    var daysOf = opts.days || function (id) { return typeof trainingDays === 'function' ? trainingDays(id, 7) : []; };
    rows = rows || [];
    // Training: the last 7 days against each lifter's sessions a week (capped, so an extra session can't hide a miss).
    var dayIso = [], perDay = [], done = 0, planned = 0, behind = [];
    for (var i = 6; i >= 0; i--) { dayIso.push(addDays(t, -i)); perDay.push(0); }
    rows.forEach(function (r) {
      var w = r.status && r.status.week, p = w && w.sessionsPerWeek ? Number(w.sessionsPerWeek) : 0;
      var n = 0;
      (daysOf(r.athlete.id) || []).forEach(function (d) { if (!d || !d.on) return; n++; var j = dayIso.indexOf(d.iso); if (j >= 0) perDay[j]++; });
      if (!p || !(r.status && r.status.program)) return;
      planned += p; done += Math.min(n, p);
      if (n <= p - 2) behind.push({ r: r, n: n, p: p });
    });
    behind.sort(function (a, b) { return (a.n / a.p) - (b.n / b.p) || String(a.r.athlete.name).localeCompare(String(b.r.athlete.name)); });
    // Effort: every logged set with a written and a felt RPE in the last 7 days.
    var since = addDays(t, -6), at = 0, half = 0, over = 0, total = 0, worst = {};
    rows.forEach(function (r) {
      var prog = r.status && r.status.program;
      if (!prog || typeof programLoggedSets !== 'function') return;
      programLoggedSets(prog).forEach(function (x) {
        if (!x.date || x.date < since || x.date > t) return;
        var s = x.set || {};
        if (s.attempt || s.rir || s.actualRpe == null || s.actualRpe === '' || s.rpe == null || s.rpe === '') return;
        var top = s.rpeHi != null && Number(s.rpeHi) > Number(s.rpe) ? Number(s.rpeHi) : Number(s.rpe);
        var d = Number(s.actualRpe) - top;
        if (!isFinite(d)) return;
        total++;
        if (d >= 1) over++; else if (d >= 0.5) half++; else at++;
        if (d >= 0.5) {
          var id = r.athlete.id, title = typeof _exShortTitle === 'function' ? _exShortTitle(x.ex) : '';
          if (!worst[id] || d > worst[id].d) worst[id] = { r: r, d: d, text: '@' + num(s.actualRpe) + ' vs ' + num(top), lift: title };
        }
      });
    });
    var overWho = Object.keys(worst).map(function (k) { return worst[k]; }).sort(function (a, b) { return b.d - a.d; });
    // Strength: total e1RM against 4 weeks ago.
    var deltas = rows.filter(function (r) { return r.total && r.total.delta != null; }).map(function (r) { return { r: r, d: Math.round(kgShow(r.total.delta)) }; });
    var up = deltas.filter(function (x) { return x.d >= 1; }), down = deltas.filter(function (x) { return x.d <= -1; });
    var sorted = deltas.map(function (x) { return x.d; }).sort(function (a, b) { return a - b; });
    var median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : Math.round((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)) : null;
    var prs = rows.filter(function (r) { return (r.wins || []).some(function (w) { return w.type === 'pr'; }); });
    // Meets: the next 8 weeks, one entry per meet.
    var span = opts.meetDays || 56, groups = {};
    rows.forEach(function (r) {
      if (!r.meet || r.meet.days < 0 || r.meet.days > span) return;
      var m = r.meet.meet || {}, k = String(m.name || 'Meet').trim().toLowerCase() + '|' + String(m.date || '').slice(0, 10);
      var g = groups[k] || (groups[k] = { name: m.name || 'Meet', date: String(m.date || '').slice(0, 10), days: r.meet.days, rows: [] });
      g.rows.push(r);
    });
    var meets = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return a.days - b.days; });
    var bwIssues = [];
    meets.forEach(function (g) { g.rows.forEach(function (r) { if (r.bw && r.bw.over > 0) bwIssues.push({ r: r, over: r.bw.over, cls: r.bw.cls, days: g.days, meet: g.name }); }); });
    bwIssues.sort(function (a, b) { return a.days - b.days || b.over - a.over; });
    return {
      training: { done: done, planned: planned, perDay: perDay, days: dayIso, behind: behind },
      effort: { at: at, half: half, over: over, total: total, pct: total ? Math.round(at / total * 100) : null, who: overWho },
      strength: { n: deltas.length, up: up.length, down: down.length, flat: deltas.length - up.length - down.length, deltas: deltas, median: median, prs: prs },
      meets: { list: meets, next: meets[0] || null, lifters: meets.reduce(function (s, g) { return s + g.rows.length; }, 0), bw: bwIssues }
    };
  }

  // Sessions per week for the last n weeks (distinct days logged), oldest first. → [{ mon, done, planned, current }]
  function clWeeks(logs, today, planned, n) {
    n = n || 4;
    var t = today || todayIso(), thisMon = mondayOf(t), out = [];
    var dates = {};
    (logs || []).forEach(function (l) { if (l && l.date) dates[String(l.date).slice(0, 10)] = 1; });
    for (var i = n - 1; i >= 0; i--) {
      var mon = addDays(thisMon, -7 * i), end = addDays(mon, 7), k = 0;
      Object.keys(dates).forEach(function (d) { if (d >= mon && d < end && d <= t) k++; });
      out.push({ mon: mon, done: k, planned: Number(planned) || 0, current: i === 0 });
    }
    return out;
  }
  // Felt minus written for the heaviest set of each lift on each day, the last 3 weeks, oldest first.
  function clEffort(prog, today, n) {
    n = n || 12;
    var t = today || todayIso(), since = addDays(t, -20), best = {};
    if (!prog || typeof programLoggedSets !== 'function') return [];
    programLoggedSets(prog).forEach(function (x) {
      var s = x.set || {};
      if (!x.date || x.date < since || x.date > t || s.attempt || s.rir) return;
      if (s.actualRpe == null || s.actualRpe === '' || s.rpe == null || s.rpe === '') return;
      var top = s.rpeHi != null && Number(s.rpeHi) > Number(s.rpe) ? Number(s.rpeHi) : Number(s.rpe);
      var k = x.date + '|' + ((x.ex && (x.ex.lift || x.ex.exerciseName)) || '');
      var w = Number(s.weight) || 0;
      if (!best[k] || w > best[k].w) best[k] = { date: x.date, w: w, d: Number(s.actualRpe) - top, felt: Number(s.actualRpe), wrote: top, title: typeof _exShortTitle === 'function' ? _exShortTitle(x.ex) : '' };
    });
    return Object.keys(best).map(function (k) { return best[k]; }).filter(function (x) { return isFinite(x.d); })
      .sort(function (a, b) { return a.date.localeCompare(b.date) || a.w - b.w; }).slice(-n);
  }
  // Weigh-ins over the last 6 weeks, oldest first. → [{ date, kg }]
  function clBw(bw, athleteId, today, days) {
    var t = today || todayIso(), since = addDays(t, -(days || 42));
    return (bw || []).filter(function (b) { return b && b.athleteId === athleteId && Number(b.weight) > 0 && String(b.date) >= since && String(b.date) <= t; })
      .map(function (b) { return { date: String(b.date).slice(0, 10), kg: Number(b.weight) }; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  // Lifters whose next week has suggestions to take (a week to write), not already flagged for a block. done: the
  // done map (doneMap): a lifter whose next week was published this week ('apply') keeps the job, ticked off,
  // after its suggestions are written in. → [{ r, week, rule }] (rule: a suggestion comes from the coach's rules)
  function toWriteOf(rows, done) {
    if (typeof deskWeekReview !== 'function') return [];
    var out = [];
    (rows || []).forEach(function (r) {
      if ((r.reasons || []).some(function (x) { return /^(blockend|blockdone|noprogram)$/.test(x.type); })) return;
      var prog = r.status && r.status.program;
      if (!prog) return;
      try {
        var rev = deskWeekReview(prog);
        if (rev.nextIdx < 0) return;
        var acts = rev.rows.filter(function (x) { return typeof deskSuggestActionable === 'function' ? deskSuggestActionable(x) : !!(x.suggest && x.suggest.delta); });
        if (acts.length || (done && done[r.athlete.id] === 'apply')) out.push({ r: r, week: prog.weeks[rev.nextIdx] ? (prog.weeks[rev.nextIdx].number || rev.nextIdx + 1) : '', rule: acts.some(function (x) { return !!x.suggest.rule; }) });
      } catch (e) {}
    });
    return out;
  }

  /* ---------- the line under a name, the flag on a lifter's page, the job texts ---------- */
  function painBits(st) {
    var p = st && st.pain, rep = p && p.report;
    if (!rep) return null;
    var part = typeof painPartLabel === 'function' ? painPartLabel(rep.bodyPart, rep.side) : String(rep.bodyPart || 'Pain');
    var lift = rep.lift && typeof painLiftLabel === 'function' ? painLiftLabel(rep.lift) : (rep.lift ? String(rep.lift) : '');
    return { part: part, lift: lift, sev: rep.severity != null ? num(rep.severity) : null, count: p.count || 1, day: rep.day || null, phase: rep.phase || null };
  }
  function meetLine(r) {
    var when = r.meet && r.meet.days <= 0 ? 'Meet today' : 'Meet ' + daysText(r.meet ? r.meet.days : 0);
    var name = r.meet && r.meet.meet.name ? String(r.meet.meet.name).trim() : '';
    return name && when.length + name.length <= 24 ? when + ' · ' + name : when;
  }
  // What a job says: { icon, tone, title, detail }. tone: pain | bw | meet | warn | msg | quiet | write.
  function jobText(it) {
    var r = it.r, x = it.reason || {}, st = (r && r.status) || {}, prog = st.program;
    switch (it.type) {
      case 'meetday': {
        var who = it.rows.map(function (q) { return first(q.athlete.name); });
        var mine = it.forId ? it.rows.filter(function (q) { return q.athlete.id === it.forId; })[0] : null;
        if (mine) {
          var own = [];
          if (mine.bw && mine.bw.over > 0) own.push(num(kgShow(mine.bw.over)) + ' ' + unit() + ' over ' + clsText(mine.bw.cls));
          else if (mine.bw) own.push('On weight for ' + clsText(mine.bw.cls));
          var mm = mine.meet.meet || {};
          own.push(meetAttemptsSet(mm) ? 'attempts set' : 'attempts not set');
          if (it.rows.length > 1) own.push('with ' + namesList(who.filter(function (n) { return n !== first(mine.athlete.name); }), 2));
          return { icon: 'trophy', tone: 'meet', title: it.name + (it.days <= 0 ? ' is today' : ' is tomorrow'), detail: own.join(' · ') };
        }
        var bits = [namesList(who, 3)];
        if (it.over && it.over.length) bits.push((it.rows.length > 1 ? first(it.over[0].athlete.name) + ' ' : '') + num(kgShow(it.over[0].bw.over)) + ' ' + unit() + ' over ' + clsText(it.over[0].bw.cls));
        if (it.unplanned && it.unplanned.length) bits.push(it.unplanned.length === it.rows.length ? 'attempts not set' : it.unplanned.length + ' without attempts');
        return { icon: 'trophy', tone: 'meet', title: it.name + (it.days <= 0 ? ' is today' : ' is tomorrow'), detail: bits.join(' · ') };
      }
      case 'pain': {
        var pb = painBits(st);
        if (!pb) return { icon: 'alert', tone: 'pain', title: 'Pain on the check-in', detail: r.meet && r.meet.days <= 2 ? meetLine(r) : 'Said yes to pain' };
        return { icon: 'alert', tone: 'pain', title: pb.part + (pb.sev != null ? ' ' + pb.sev + '/10' : '') + (pb.lift ? ' · ' + pb.lift.toLowerCase() : ''),
          detail: (pb.count >= 2 ? (typeof _ordinal === 'function' ? _ordinal(pb.count) : pb.count + 'th') + ' time this week' : 'Reported') + (pb.day ? ' · ' + whenText(pb.day) : '') };
      }
      case 'weight': return { icon: 'scale', tone: 'bw', title: r.bw ? num(kgShow(r.bw.over)) + ' ' + unit() + ' over the ' + clsText(r.bw.cls) + ' class' : (x.text || 'Over the class'),
        detail: r.meet ? (r.meet.meet.name || 'Meet') + ' ' + daysText(r.meet.days) : '' };
      case 'offpace': return { icon: 'scale', tone: 'bw', title: 'Cut off pace', detail: st.cut && st.cut.flag ? st.cut.flag : '' };
      case 'meet': { var m = r.meet ? r.meet.meet : {}; var planned = meetAttemptsSet(m);
        return { icon: 'trophy', tone: 'meet', title: meetLine(r), detail: (m.name || 'Meet') + (m.weightClass ? ' · ' + clsText(m.weightClass) + ' class' : '') + (planned ? ' · attempts set' : ' · attempts not set') }; }
      case 'overshoot': { var o = /^(.*) @([\d.]+) vs @([\d.]+)$/.exec(x.text || ''); return { icon: 'gauge', tone: 'warn', title: o ? o[1] + ' @' + o[2] + ', you wrote ' + o[3] : (x.text || 'Over what you wrote'), detail: 'Over what you wrote' }; }
      case 'drift': return { icon: 'gauge', tone: 'warn', title: r.drift ? 'RPE +' + r.drift.avg + ' over written' : (x.text || 'RPE drifting up'), detail: r.drift ? 'Across ' + plural(r.drift.n, 'set') + ' this week' : '' };
      case 'message': { var h = waitHours(x), vn = isVoiceBody(x.body); return { icon: 'msg', tone: 'msg', title: 'Wrote you' + (h ? ' · ' + (h >= 24 ? plural(Math.floor(h / 24), 'day') : plural(h, 'hour')) + ' ago' : ''), detail: x.body ? (vn ? String(x.body).trim() : '“' + clip(x.body, 70) + '”') : '', voice: vn }; }
      case 'note': { var w = clWords(r); var dd = /(\d+)d$/.exec(x.text || ''); return { icon: 'msg', tone: 'msg', title: 'Left a note' + (dd ? ' · ' + plural(Number(dd[1]), 'day') + ' ago' : ''), detail: w && w.kind === 'note' ? '“' + clip(w.text, 70) + '”' : '' }; }
      case 'formcheck': return { icon: 'video', tone: 'msg', title: 'Form check' + (/·\s*(\w+)/.test(x.text || '') ? ' · ' + /·\s*(\w+)/.exec(x.text)[1] : ''), detail: x.detail || 'Video waiting' };
      case 'checkin': return { icon: 'pulse', tone: 'warn', title: x.text || 'Check-in worth a look', detail: 'From their check-in' };
      case 'nocheckin': return { icon: 'cal', tone: 'quiet', title: x.text || 'No check-in lately', detail: x.detail || '' };
      case 'readiness': return { icon: 'heart', tone: 'warn', title: 'Readiness low', detail: st.readiness && st.readiness.text ? st.readiness.text : (x.detail || '') };
      case 'quiet': return { icon: 'clock', tone: 'quiet', title: st.ago != null ? plural(st.ago, 'day') + ' since a session' : 'Quiet', detail: st.lastDate ? 'Last trained ' + dateShort(st.lastDate) : '' };
      case 'never': return { icon: 'clock', tone: 'quiet', title: 'No sets logged yet', detail: prog ? clip(prog.name, 40) : '' };
      case 'first': return { icon: 'msg', tone: 'msg', title: 'First session' + (x.sets ? ' \u00b7 ' + plural(x.sets, 'set') : ''), detail: x.date ? whenText(x.date) : (x.detail || '') };
      case 'missed': return { icon: 'clock', tone: 'quiet', title: String(x.text || 'Missed a session').replace(/ this week$/, ''), detail: 'This week' };
      case 'noprogram': {
        // Their intake (intake.js) is what the first block is written from: say when it came in.
        var ik = (Store.get().intakes || []).find(function (i) { return i.athleteId === r.athlete.id && i.submittedAt; });
        return { icon: 'pen', tone: 'write', title: 'No block yet', detail: ik ? 'Intake in ' + whenText(String(ik.submittedAt).slice(0, 10)) + ' · write their first block' : 'Write their first block' };
      }
      case 'blockend': return { icon: 'pen', tone: 'write', title: 'Last week of the block', detail: prog ? clip(prog.name, 40) + ' · nothing after it' : '' };
      case 'blockdone': return { icon: 'pen', tone: 'write', title: 'Block finished', detail: 'Every set logged' };
      case 'stalling': return { icon: 'trend', tone: 'quiet', title: 'Flat for 3 weeks', detail: 'No main lift up' };
      case 'unpub': { var ud = x.days, uw = x.start ? localDate(x.start, { weekday: 'long' }) : '';
        return { icon: 'pen', tone: 'write', title: 'Week ' + x.number + ' isn’t published', detail: ud == null ? 'Written, waiting for you' : ud < 0 ? 'Started ' + (uw || plural(-ud, 'day') + ' ago') + ': they can’t see it yet' : ud === 0 ? 'Starts today' : 'Starts ' + (ud <= 6 && uw ? uw : 'in ' + plural(ud, 'day')) }; }
      case 'write': return { icon: 'pen', tone: 'write', title: 'Next week to write' + (it.rule ? ' (your rule)' : ''), detail: (it.week ? 'Week ' + it.week + ' has suggestions' : 'Suggestions ready') + (it.rule ? ' (your rule)' : '') };
      case 'busy': {
        var bi = it.info || {}, nd = Number(bi.days) || 0;
        // short: the phone's rows and a list line; tiny: the laptop's narrow job columns.
        return { icon: 'cal', tone: 'write', title: 'Busy week · ' + (nd ? 'can train ' + plural(nd, 'day') : 'can\u2019t train this week') + ' (' + (bi.left || 0) + ' left)', detail: bi.line || '', note: bi.note || null,
          short: 'Busy week · ' + (nd ? plural(nd, 'day') : 'no days') + ' (' + (bi.left || 0) + ' left)', tiny: 'Busy week · ' + (nd ? plural(nd, 'day') : 'no days') };
      }
    }
    return { icon: 'eye', tone: 'quiet', title: x.text || 'Worth a look', detail: x.detail || '' };
  }
  // The one line under a name in the list: the lifter's most urgent job, short; on plan, where they are.
  function clLine(r, it) {
    var st = r.status || {}, wk = st.week, se = st.sessions || {};
    if (it) {
      if (it.type === 'meetday') return (it.days <= 0 ? 'Meet today' : 'Meet tomorrow') + (String(it.name).length <= 14 ? ' · ' + it.name : '');
      var jt0 = jobText(it);
      return jt0.short || jt0.title;
    }
    if (r.meet && r.meet.days <= 56) return meetLine(r);
    if (wk && wk.total) return 'Week ' + (wk.idx + 1) + ' of ' + wk.total + (se.planned ? ' · ' + (se.done || 0) + ' of ' + se.planned + ' done' : '');
    return st.program ? clip(st.program.name, 30) : 'No block yet';
  }
  // The number at the end of every row: total e1RM against 4 weeks ago, in the unit shown.
  function clNumber(r) {
    var d = r.total ? r.total.delta : null;
    if (d == null) return { text: '—', tone: 'none', title: 'No trend yet' };
    var v = Math.round(kgShow(d));
    return { text: (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v), tone: v > 0 ? 'up' : v < 0 ? 'down' : 'flat', title: (v > 0 ? '+' : '') + v + ' ' + unit() + ' of total e1RM in four weeks' };
  }
  // The one grouping (the lead's call, 2 Nov): the four lanes, Need you · Peaking · On plan · Quiet, a lifter in one only,
  // worst first, on Lifters' All tab and Today's Roster alike (clLanes, below). The lanes are cut from the reasons:
  // what a coach checks on (NEED), the meet (a 'meet' reason inside 14 days, or a meet in 8 weeks), a block to write.
  var NEED = (typeof DESK_CHECK_RE !== 'undefined' && DESK_CHECK_RE) || /^(pain|weight|offpace|overshoot|drift|note|message|formcheck|checkin|nocheckin|readiness|quiet|never|missed|stalling)$/;
  var BLOCK = /^(blockend|blockdone|noprogram)$/;
  function baseKey(r) {
    var types = (r.reasons || []).map(function (x) { return x.type; });
    if (types.some(function (t) { return NEED.test(t); })) return 'need';
    if (types.indexOf('meet') >= 0) return 'meet';
    if (types.some(function (t) { return BLOCK.test(t); })) return 'block';
    if (r.meet && r.meet.days <= 56) return 'meet';
    return 'plan';
  }
  // A lifter's group (their lane): 'need' | 'meet' (Peaking) | 'plan' | 'quiet'.
  function clGroupKey(r) { return clLaneKey(r); }
  // The non-empty lanes, in order. order: { athleteId: rank } from the jobs, most urgent first.
  function clGroups(rows, opts) { return clLanes(rows, opts).filter(function (g) { return g.rows.length; }); }
  // Their newest words: a typed message or a session note. { text, when, kind } or null.
  function clWords(r) {
    var s = typeof Store !== 'undefined' ? Store.get() : {}, aid = r.athlete.id;
    var msgs = (s.messages || []).filter(function (m) { return m.athleteId === aid && m.senderId === aid && m.body && !(m.meta && m.meta.type && m.meta.type !== 'text'); })
      .map(function (m) { return { text: m.body, when: String(m.createdAt || '').slice(0, 10), kind: 'message', at: String(m.createdAt || '') }; });
    var notes = (s.sessionNotes || []).filter(function (n) { return n.athleteId === aid && n.note && String(n.note).trim(); })
      .map(function (n) { return { text: n.note, when: String(n.date || '').slice(0, 10), kind: 'note', at: String(n.date || '') }; });
    var all = msgs.concat(notes).sort(function (a, b) { return b.at.localeCompare(a.at); });
    return all[0] || null;
  }

  /* ---------- the desk, v3 (2 Nov): Lifters' tabs, a view's line, the team's lanes and season, the business line ----------
     Pure over the rows (app.js deskRows, as dkAugment leaves them) and the data passed in: unit-tested in tests.html. */
  // A view is a saved list (app.js DESK_VIEWS) with an address, #roster?view=<key>; Everyone is no view.
  // #roster?view=check (the tab's first name) and ⌘K's Needs me land on Need you (app.js DESK_VIEW_ALIAS).
  function viewKey(k) { return typeof deskViewKey === 'function' ? deskViewKey(k) : (k === 'check' || k === 'needs' ? 'need' : k || null); }
  var QUIETISH = /^(quiet|never|missed)$/;
  function quietView(r) { var st = r.status || {}; return st.ago == null ? !!st.program : st.ago >= 7; }
  function viewMatch(key, r, now) {
    key = viewKey(key);
    if (!key) return true;
    if (key === 'need') return clLaneKey(r) === 'need';   // the Need you lane, exactly
    if (typeof deskViewMatch === 'function') return deskViewMatch(key, r, now);
    if (key === 'meet') return !!r.meet && r.meet.days <= 56;
    if (key === 'pain') return (r.reasons || []).some(function (x) { return x.type === 'pain'; });
    if (key === 'quiet') return quietView(r);
    if (key === 'wins') return (r.wins || []).length > 0;
    return false;
  }
  // A view's own number at the end of a row: Meet soon the countdown, Pain the score out of 10, Quiet the days since the
  // last session; null elsewhere (the 4-week strength change). → { text, unit, tone, title }
  function clViewNumber(r, view) {
    var st = r.status || {};
    if (view === 'meet') {
      var d = r.meet ? r.meet.days : null;
      if (d == null) return { text: '—', unit: '', tone: 'none', title: 'No meet planned' };
      return { text: d <= 0 ? 'Today' : d === 1 ? 'Tomorrow' : String(d), unit: d > 1 ? 'days' : '', tone: 'meet', title: (r.meet.meet.name || 'Meet') + ' ' + daysText(d) };
    }
    if (view === 'pain') {
      var pb = painBits(st);
      return pb && pb.sev != null ? { text: String(pb.sev), unit: '/10', tone: 'pain', title: pb.part + ' ' + pb.sev + '/10' } : { text: '—', unit: '', tone: 'none', title: 'Pain on the check-in, no score' };
    }
    if (view === 'quiet') {
      if (st.ago == null) return { text: 'Never', unit: '', tone: 'quiet', title: 'No sets logged yet' };
      return { text: String(st.ago), unit: st.ago === 1 ? 'day' : 'days', tone: 'quiet', title: plural(st.ago, 'day') + ' since the last session' };
    }
    return null;
  }
  function clMeetNumber(r) { return clViewNumber(r, 'meet'); }
  // Each tab's count, from the same rows the list draws. → { need, meet, pain, quiet, new, wins, all }
  function clTabCounts(rows, now) {
    var out = { all: (rows || []).length };
    ['need', 'meet', 'pain', 'quiet', 'new', 'wins'].forEach(function (k) { out[k] = (rows || []).filter(function (r) { return viewMatch(k, r, now); }).length; });
    return out;
  }
  function timesWord(n) { return n === 2 ? 'twice' : n + ' times'; }
  // The line under a name inside a view: the view's question, answered for this lifter, most important first (a row is
  // one line, so what the row can't hold is the least of it; the whole line is the row's tooltip). null: the usual line.
  // In these three views the row's number is the view's own (clViewNumber: the countdown, the score, the days quiet), so
  // the line keeps its room for the rest:
  //   meet  "1.4 kg over · no openers · State Championships": only what's wrong (over the class; no attempts inside 3
  //         weeks, Home's rule), then the meet; on weight with time to go, just "Autumn Classic".
  //   pain  "Low back · deadlift · twice" (twice this week; the row is one line and stays whole at 400 px)
  //   quiet "Last trained Oct 21"
  function clViewLine(r, view) {
    var st = r.status || {};
    if (view === 'meet' && r.meet) {
      var m = r.meet.meet || {}, bits = [];
      if (r.bw && r.bw.over > 0) bits.push(num(kgShow(r.bw.over)) + ' ' + unit() + ' over');
      if (r.meet.days <= 21 && !(typeof meetAttemptsSet === 'function' && meetAttemptsSet(m))) bits.push('no openers');
      if (m.name) bits.push(clip(String(m.name).trim(), 40));
      return bits.join(' · ') || 'Meet';
    }
    if (view === 'pain') {
      var pb = painBits(st);
      if (pb) return clip(pb.part, 18) + (pb.lift ? ' · ' + pb.lift.toLowerCase() : '') + (pb.count >= 2 ? ' · ' + timesWord(pb.count) : '');
      if ((r.reasons || []).some(function (x) { return x.type === 'pain'; })) return 'Said yes to pain on the check-in';
      return null;
    }
    if (view === 'quiet') {
      if (st.ago == null) return st.program ? 'No sets logged yet' : null;
      return st.lastDate ? 'Last trained ' + dayMonth(st.lastDate) : 'Last trained ' + plural(st.ago, 'day') + ' ago';
    }
    if (view === 'wins' && (r.wins || []).length) return r.wins.map(function (w) { return w.text; }).join(' · ');
    return null;
  }
  // The lanes, the one grouping (Lifters' All tab, Today's Roster), every lifter in exactly one, worst first: Need you
  // (anything the coach decides on, a block to write included), Quiet (nothing but going quiet, 7 days or more), Peaking
  // (a meet in 8 weeks and nothing for the coach: a lifter in Need you with a meet counts there), On plan.
  // A lane opens Lifters: Need you on the Need you tab (the same lifters), Peaking on Meet soon (every meet in 8 weeks),
  // On plan on All at its group, Quiet on Quiet (everyone 7 days quiet, whatever else).
  var LANES = [{ key: 'need', title: 'Needs you', tab: 'need' }, { key: 'meet', title: 'Peaking', tab: 'meet' }, { key: 'plan', title: 'On plan', tab: null }, { key: 'quiet', title: 'Quiet', tab: 'quiet' }];
  // A lifter waiting on the coach's answer (a busy week sent this week, busy-week.js) needs the coach, whatever else
  // their flags say: they asked for something (owner, 18 Dec: "yes", Nina's busy week belongs in Needs you).
  function asksCoach(r) {
    if (!r || !r.athlete || !window.BusyWeek || !BusyWeek.jobInfo || typeof Store === 'undefined') return false;
    var t = todayIso(), id = r.athlete.id;
    return (Store.get().scheduleRequests || []).some(function (req) {
      if (!req || req.athleteId !== id) return false;
      try { return !!BusyWeek.jobInfo(req, t); } catch (e) { return false; }
    });
  }
  function clLaneKey(r) {
    if (asksCoach(r)) return 'need';
    var g = baseKey(r);
    if (g === 'need') {
      var hard = (r.reasons || []).some(function (x) { return NEED.test(x.type) && !QUIETISH.test(x.type); });
      return !hard && quietView(r) ? 'quiet' : 'need';
    }
    if (g === 'block') return 'need';
    return g;   // meet | plan
  }
  // → [{ key, title, tab, rows }] in LANES order; inside a lane the jobs' order (opts.order, pain first), the meet date
  // for meets, the longest quiet first, then the name.
  function clLanes(rows, opts) {
    opts = opts || {};
    var order = opts.order || {}, by = { need: [], meet: [], plan: [], quiet: [] };
    (rows || []).forEach(function (r) { by[clLaneKey(r)].push(r); });
    var name = function (a, b) { return String(a.athlete.name).localeCompare(String(b.athlete.name)); };
    var rank = function (a, b) { var ia = order[a.athlete.id], ib = order[b.athlete.id]; return (ia == null ? 1e6 : ia) - (ib == null ? 1e6 : ib); };
    by.need.sort(function (a, b) { return rank(a, b) || name(a, b); });
    by.meet.sort(function (a, b) { return (a.meet ? a.meet.days : 999) - (b.meet ? b.meet.days : 999) || name(a, b); });
    by.quiet.sort(function (a, b) { var x = a.status.ago == null ? 1e4 : a.status.ago, y = b.status.ago == null ? 1e4 : b.status.ago; return y - x || name(a, b); });
    by.plan.sort(name);
    return LANES.map(function (l) { return { key: l.key, title: l.title, tab: l.tab, rows: by[l.key] }; });
  }
  // A face's ring says one of two statuses, wherever the face is: pain (coral) or gone quiet, 7 days or more (dashed).
  // Everything else has none (a lane, a tab or the line already says it). → 'pain' | 'quiet' | ''
  function clRingOf(r) {
    if ((r.reasons || []).some(function (x) { return x.type === 'pain'; })) return 'pain';
    return quietView(r) ? 'quiet' : '';
  }
  // Where everyone is in their block, on one shared window of weeks (opts.back before this week, opts.weeks in all), from
  // app.js calendarRows (a block's dates) and calendarBarMeet (the meet it counts down to). Soonest meet first, then the
  // rest by name. opts: { today, programs, meets, blocks, back: 4, weeks: 16 }
  // → { from, weeks, now (0..1 across the window), lines: [{ r, id, name, bar: { x0, x1, from, weeks, cur, name } | null,
  //     week: 'Week 2 of 4' | 'Starts in 2 weeks' | 'Block done' | 'Not scheduled' | 'No block', meet: { x, days, name, date, wn } | null }] }
  function clSeason(rows, opts) {
    opts = opts || {};
    var t = opts.today || todayIso(), back = opts.back == null ? 4 : opts.back, W = opts.weeks || 16;
    var from = addDays(mondayOf(t), -7 * back), span = W * 7;
    var xOf = function (iso) { return (daysBetween(from, iso) + 0.5) / span; };
    var cal = typeof calendarRows === 'function' ? calendarRows({ athletes: (rows || []).map(function (r) { return r.athlete; }), programs: opts.programs || [], meets: opts.meets || [],
      blocks: opts.blocks || [], today: t, from: from, weeks: W }) : [];
    var byId = {};
    cal.forEach(function (c) { byId[c.athleteId] = c; });
    var lines = (rows || []).map(function (r) {
      var c = byId[r.athlete.id] || { bars: [], meets: [] };
      // The week is the program's own (app.js programWeekState: the first week with a set to do, as the lifter's page
      // reads it); the bar's place is the calendar's (its dates). A lifter a week behind shows the lit week left of today.
      var st = r.status || {}, prog = st.program || null, wk = st.week || null;
      var progs = c.bars.filter(function (b) { return b.kind === 'program'; });
      var own = prog && prog.id != null ? progs.filter(function (b) { return b.programId === prog.id; })[0] || null : null;
      var bar = own || progs.filter(function (b) { return b.current != null; })[0] || progs.filter(function (b) { return b.from > back; }).sort(function (a, b) { return a.from - b.from; })[0] ||
        progs.slice().sort(function (a, b) { return (b.from + b.weeks) - (a.from + a.weeks); })[0] || null;
      var mine = !!(wk && prog && own && own === bar);
      var cur = bar ? (mine && !wk.finished ? Math.min(wk.idx, bar.weeks - 1) : bar.current) : null;
      var B = bar ? { x0: Math.max(0, bar.from / W), x1: Math.min(1, (bar.from + bar.weeks) / W), from: bar.from, weeks: bar.weeks, cur: cur, name: bar.name, phase: bar.phase || null } : null;
      var starts = bar && bar.from > back && (!mine || wk.idx === 0) ? 'Starts ' + (bar.from - back === 1 ? 'next week' : 'in ' + (bar.from - back) + ' weeks') : null;
      // A program with no dates yet (no set logged, no day pinned, no meet) has no place on the weeks: Not scheduled.
      var week = !bar ? (prog ? 'Not scheduled' : 'No block') : starts ? starts
        : mine ? (wk.finished ? 'Block done' : 'Week ' + (wk.idx + 1) + ' of ' + wk.total)
        : bar.current != null ? 'Week ' + (bar.current + 1) + ' of ' + bar.weeks : 'Block done';
      var M = null, nm = r.meet && r.meet.days >= 0 ? r.meet : null;
      if (nm && nm.meet && nm.meet.date) {
        var d = String(nm.meet.date).slice(0, 10), cm = c.meets.filter(function (x) { return x.date === d; })[0];
        var bm = bar && typeof calendarBarMeet === 'function' ? calendarBarMeet(bar, c.meets, back) : null;
        M = { x: xOf(d), days: nm.days, name: String(nm.meet.name || 'Meet').trim() || 'Meet', date: d, wn: bm && bm.date === d ? bm.label : (cm ? 'W-' + Math.max(0, cm.week - back) : null) };
      }
      return { r: r, id: r.athlete.id, name: r.athlete.name, bar: B, week: week, meet: M };
    });
    lines.sort(function (a, b) {
      var x = a.meet ? a.meet.days : Infinity, y = b.meet ? b.meet.days : Infinity;
      return (x === y ? 0 : x < y ? -1 : 1) || String(a.name).localeCompare(String(b.name));
    });
    return { from: from, weeks: W, back: back, now: xOf(t), lines: lines };
  }
  // The business, one quiet line: what the packages bring in a month, who is overdue, who wants to train with you, the
  // plan's seats taken (lifters and unused invites, the rail's count too). A part with nothing to say is left out (no
  // packages yet: no money). o: { summary (clients.js
  // clientsSummary), money (cents, currency → text), apps (applications waiting), joins (join requests), seats: { used, limit } }
  // → [{ key: 'money' | 'overdue' | 'apps' | 'seats', text }]
  function clBusiness(o) {
    o = o || {};
    var out = [], sm = o.summary, money = o.money || function (c) { return '$' + Math.round(c / 100); };
    if (sm && sm.mrr > 0) out.push({ key: 'money', text: money(Math.round(sm.mrr / 100) * 100, sm.currency) + ' a month' });
    if (sm && sm.overdue && sm.overdue.n > 0) out.push({ key: 'overdue', text: sm.overdue.n + ' overdue' });
    var apps = Number(o.apps) || 0, joins = Number(o.joins) || 0;
    if (apps + joins) out.push({ key: 'apps', text: !joins ? plural(apps, 'application') + ' waiting' : !apps ? plural(joins, 'join request') : (apps + joins) + ' new lifters waiting' });
    if (o.seats && o.seats.limit > 0) out.push({ key: 'seats', text: o.seats.used + ' of ' + o.seats.limit + ' seats' });
    return out;
  }

  // Everything a lifter's summary shows, from the store. → { total, lifts, weeks, planned, effort, bw, words, ring }
  function clLifter(r) {
    var a = r.athlete, s = typeof Store !== 'undefined' ? Store.get() : {}, t = todayIso(), st = r.status || {};
    // app.js rosterLogsFor: this lifter's sets from the per-lifter index (the same rows in the same order), not a
    // filter over every lifter's sets each time a lifter is drawn.
    var logs = typeof rosterLogsFor === 'function' ? rosterLogsFor(a.id) : (s.workoutLogs || []).filter(function (l) { return l.athleteId === a.id; });
    var ok = typeof strengthSeries === 'function';
    var tot = ok ? strengthSeries(logs, 'total', { weeks: 12, today: t }) : [];
    var last = tot[tot.length - 1] || null;
    var past = (s.meets || []).filter(function (m) {
      return m.athleteId === a.id && m.date && String(m.date).slice(0, 10) <= t && !(typeof isPlannedMeet === 'function' && isPlannedMeet(m, t)) &&
        (Number(m.squat) || 0) + (Number(m.bench) || 0) + (Number(m.deadlift) || 0) > 0;
    }).sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
    var lastMeet = past[0] ? { name: past[0].name || 'Meet', total: (Number(past[0].squat) || 0) + (Number(past[0].bench) || 0) + (Number(past[0].deadlift) || 0), date: String(past[0].date).slice(0, 10) } : null;
    var meetDate = r.meet && r.meet.days > 0 && r.meet.days <= 112 && r.meet.meet.date ? String(r.meet.meet.date).slice(0, 10) : null;
    var proj = meetDate && tot.length && typeof strengthProjection === 'function' ? strengthProjection(tot, meetDate) : null;
    var bestBefore = tot.slice(0, -1).reduce(function (m, p) { return Math.max(m, p.value); }, 0);
    var total = last ? {
      value: last.value, pts: tot, delta: r.total && r.total.delta != null ? r.total.delta : null, best: !!(tot.length > 1 && last.value >= bestBefore - 0.01),
      lastMeet: lastMeet, meetDate: meetDate, meetName: r.meet ? (r.meet.meet.name || 'Meet') : null, proj: proj
    } : null;
    var prLifts = [];
    (r.wins || []).forEach(function (w) { if (w.type === 'pr' && w.lifts) prLifts = prLifts.concat(w.lifts); });
    var lifts = LIFTS.map(function (L) {
      var pts = ok ? strengthSeries(logs, L, { weeks: 8, today: t }) : [];
      var bd = pts.length && typeof strengthBlockDelta === 'function' ? strengthBlockDelta(pts) : null;
      var lp = pts[pts.length - 1] || null;
      var e1 = lp ? lp.value : (typeof bestE1RM === 'function' ? bestE1RM(a.id, L) : 0);
      // The working max (app.js workingMax): the number the block's % work from, said with where it comes from.
      var wm = typeof workingMax === 'function' ? workingMax(a.id, L) : null;
      return { lift: L, e1: e1, wm: wm && wm.kg > 0 ? wm : null, pts: pts, delta: bd ? bd.delta : null, top: lp && lp.top ? lp.top : null, pr: prLifts.indexOf(L) >= 0 };
    });
    var w = st.week, planned = w && w.sessionsPerWeek && st.program ? w.sessionsPerWeek : 0;
    var days = typeof trainingDays === 'function' ? trainingDays(a.id, 7) : [];
    return { total: total, lifts: lifts, weeks: clWeeks(logs, t, planned, 4), planned: planned, effort: clEffort(st.program, t, 12), bw: clBw(s.bodyweight, a.id, t, 42),
      words: clWords(r), ring: clRing(days.filter(function (d) { return d.on; }).length, planned) };
  }

  /* =====================================================================================
     CHARTS: drawn at the box's real width (text stays on the scale, dots stay round), redrawn
     when the box resizes. Thin marks, 2 px gaps, surface rings (the dataviz skill's rules).
     ===================================================================================== */
  var VIZ = {}, vizSeq = 0;
  function viz(kind, data, h, cls) {
    var id = 'v' + (++vizSeq);
    VIZ[id] = { kind: kind, data: data, h: h };
    if (vizSeq % 300 === 0 && typeof document !== 'undefined') Object.keys(VIZ).forEach(function (k) { if (!document.querySelector('[data-viz="' + k + '"]')) delete VIZ[k]; });
    return '<div class="cl-viz' + (cls ? ' ' + cls : '') + '" data-viz="' + id + '" style="height:' + h + 'px"></div>';
  }
  function f1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  function barPath(x, y, w, h) {
    if (h <= 0) return '';
    var r = Math.min(4, w / 2, h);
    return 'M' + f1(x) + ' ' + f1(y + h) + 'V' + f1(y + r) + 'Q' + f1(x) + ' ' + f1(y) + ' ' + f1(x + r) + ' ' + f1(y) + 'H' + f1(x + w - r) + 'Q' + f1(x + w) + ' ' + f1(y) + ' ' + f1(x + w) + ' ' + f1(y + r) + 'V' + f1(y + h) + 'Z';
  }
  var DRAW = {
    // A line: { xs, ys, color, area, xEnd, ref: { y, label }, flag: { x }, proj: { x, y, label }, dots, small, pad }
    line: function (d, w, h) {
      var pad = d.pad || { l: 2, r: 2, t: 8, b: 4 };
      var xs = d.xs, ys = d.ys, n = xs.length;
      if (!n) return '';
      var x0 = xs[0], x1 = Math.max(d.xEnd || xs[n - 1], xs[n - 1], d.flag ? d.flag.x : -Infinity, d.proj ? d.proj.x : -Infinity);
      if (x1 === x0) { x0 -= 1; x1 += 1; }
      var all = ys.slice(); if (d.proj) all.push(d.proj.y); if (d.ref) all.push(d.ref.y);
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), span = hi - lo || Math.max(1, hi * 0.02);
      lo -= span * 0.18; hi += span * 0.18;
      var X = function (v) { return pad.l + (v - x0) / (x1 - x0) * (w - pad.l - pad.r); };
      var Y = function (v) { return pad.t + (hi - v) / (hi - lo) * (h - pad.t - pad.b); };
      var pts = xs.map(function (x, i) { return [X(x), Y(ys[i])]; });
      var path = typeof _smoothPath === 'function' ? _smoothPath(pts) : pts.map(function (p, i) { return (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1]); }).join(' ');
      var lp = pts[n - 1];
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true" style="color:' + (d.color || 'currentColor') + '">';
      if (d.ref) {
        var ry = Y(d.ref.y);
        o += '<line class="cl-ref" x1="' + pad.l + '" x2="' + f1(w - pad.r) + '" y1="' + f1(ry) + '" y2="' + f1(ry) + '"/>';
        if (d.ref.label) o += '<text class="cl-svgt cl-reft" x="' + pad.l + '" y="' + f1(ry + (ry < h / 2 ? 13 : -5)) + '" text-anchor="start">' + esc(d.ref.label) + '</text>';
      }
      if (d.flag) { var fx = f1(X(d.flag.x)); o += '<line class="cl-flagln" x1="' + fx + '" x2="' + fx + '" y1="' + pad.t + '" y2="' + f1(h - pad.b) + '"/>'; }
      if (n >= 2 && d.area) o += '<path class="cl-area" d="' + path + ' L' + f1(lp[0]) + ' ' + f1(h - pad.b) + ' L' + f1(pts[0][0]) + ' ' + f1(h - pad.b) + ' Z"/>';
      if (n >= 2) o += '<path class="cl-ln" d="' + path + '"/>';
      if (d.proj) {
        var px = X(d.proj.x), py = Y(d.proj.y);
        o += '<path class="cl-proj" d="M' + f1(lp[0]) + ' ' + f1(lp[1]) + ' L' + f1(px) + ' ' + f1(py) + '"/><circle class="cl-projpt" cx="' + f1(px) + '" cy="' + f1(py) + '" r="4"/>';
        if (d.proj.label) o += '<text class="cl-svgt" x="' + f1(px - 9) + '" y="' + f1(py - 9) + '" text-anchor="end">' + esc(d.proj.label) + '</text>';
      }
      if (d.dots) pts.forEach(function (p, i) { if (i < n - 1 && d.dots[i]) o += '<circle class="cl-prpt" cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="3"/>'; });
      o += '<circle class="cl-endpt" cx="' + f1(lp[0]) + '" cy="' + f1(lp[1]) + '" r="' + (d.small ? 3.5 : 4.5) + '"/>';
      return o + '</svg>';
    },
    // Columns: { vals, track (number or array), labels, hi, short, titles, barW }
    cols: function (d, w, h) {
      var n = d.vals.length, labH = d.labels ? 16 : 0, ch = h - labH - 2, band = w / n, bw = Math.min(d.barW || 22, band * 0.6);
      var tr = function (i) { return Array.isArray(d.track) ? d.track[i] : d.track || 0; };
      var max = Math.max.apply(null, d.vals.concat(d.vals.map(function (v, i) { return tr(i); })).concat([1]));
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">';
      d.vals.forEach(function (v, i) {
        var x = band * i + (band - bw) / 2, th = tr(i) / max * ch, vh = Math.max(v ? 3 : 0, v / max * ch);
        if (th > 0) o += '<path class="cl-track" d="' + barPath(x, ch - th + 2, bw, th) + '"/>';
        if (vh > 0) o += '<path class="cl-bar' + (i === d.hi ? ' is-hi' : '') + (d.short && d.short[i] ? ' is-short' : '') + '" d="' + barPath(x, ch - vh + 2, bw, vh) + '"><title>' + esc((d.titles && d.titles[i]) || String(v)) + '</title></path>';
        if (d.labels) o += '<text class="cl-svgt cl-axt' + (i === d.hi ? ' is-hi' : '') + '" x="' + f1(band * i + band / 2) + '" y="' + (h - 3) + '" text-anchor="middle">' + esc(d.labels[i]) + '</text>';
      });
      return o + '</svg>';
    },
    // One 100% bar: { id, segs: [{ v, cls, title }] }
    bar100: function (d, w, h) {
      var tot = d.segs.reduce(function (s, x) { return s + x.v; }, 0);
      var bh = Math.min(12, h), y = (h - bh) / 2, cid = 'clc' + d.id;
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><defs><clipPath id="' + cid + '"><rect x="0" y="' + y + '" width="' + w + '" height="' + bh + '" rx="' + bh / 2 + '"/></clipPath></defs><g clip-path="url(#' + cid + ')">';
      if (!tot) o += '<rect class="cl-track" x="0" y="' + y + '" width="' + w + '" height="' + bh + '"/>';
      var x = 0, segs = d.segs.filter(function (s) { return s.v > 0; });
      segs.forEach(function (s, i) {
        var sw = s.v / tot * w - (i < segs.length - 1 ? 2 : 0);
        if (sw > 0) o += '<rect class="' + s.cls + '" x="' + f1(x) + '" y="' + y + '" width="' + f1(Math.max(1.5, sw)) + '" height="' + bh + '"><title>' + esc(s.title || '') + '</title></rect>';
        x += Math.max(1.5, sw) + 2;
      });
      return o + '</g></svg>';
    },
    // A dot per lifter on a kg axis: { pts: [{ v, title }], median }
    strip: function (d, w, h) {
      var vs = d.pts.map(function (p) { return p.v; }).concat([0]);
      var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
      if (hi - lo < 10) hi = lo + 10;
      var pl = 8, pr = 8, X = function (v) { return pl + (v - lo) / (hi - lo) * (w - pl - pr); }, mid = h / 2;
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">';
      o += '<line class="cl-axis" x1="' + pl + '" x2="' + f1(w - pr) + '" y1="' + mid + '" y2="' + mid + '"/>';
      o += '<line class="cl-zero" x1="' + f1(X(0)) + '" x2="' + f1(X(0)) + '" y1="' + (mid - 9) + '" y2="' + (mid + 9) + '"/>';
      if (d.median != null) o += '<line class="cl-med" x1="' + f1(X(d.median)) + '" x2="' + f1(X(d.median)) + '" y1="' + (mid - 14) + '" y2="' + (mid + 14) + '"/>';
      var placed = [];
      d.pts.slice().sort(function (a, b) { return a.v - b.v; }).forEach(function (p) {
        var x = X(p.v), lane = 0, guard = 0;
        while (guard++ < 8 && placed.some(function (q) { return q.lane === lane && Math.abs(q.x - x) < 9; })) lane = lane <= 0 ? -lane + 1 : -lane;
        placed.push({ x: x, lane: lane });
        var y = Math.max(5, Math.min(h - 5, mid + lane * 8));
        o += '<circle class="cl-sdot ' + (p.v >= 1 ? 'up' : p.v <= -1 ? 'down' : 'flat') + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="4"><title>' + esc(p.title) + '</title></circle>';
      });
      return o + '</svg>';
    },
    // Meets over the next weeks: { items: [{ days, n, warn, title }], span }
    timeline: function (d, w, h) {
      var span = d.span || 56, pl = 6, pr = 8, X = function (v) { return pl + Math.min(1, Math.max(0, v / span)) * (w - pl - pr); }, mid = h / 2;
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">';
      o += '<line class="cl-axis" x1="' + pl + '" x2="' + f1(w - pr) + '" y1="' + mid + '" y2="' + mid + '"/>';
      for (var k = 1; k < span / 7; k++) o += '<line class="cl-tick" x1="' + f1(X(k * 7)) + '" x2="' + f1(X(k * 7)) + '" y1="' + (mid - 3) + '" y2="' + (mid + 3) + '"/>';
      d.items.forEach(function (it) {
        var r = 4 + Math.min(3, (it.n || 1) - 1);
        o += '<circle class="cl-mdot' + (it.warn ? ' is-warn' : '') + '" cx="' + f1(X(it.days)) + '" cy="' + mid + '" r="' + r + '"><title>' + esc(it.title) + '</title></circle>';
      });
      return o + '</svg>';
    },
    // Felt minus written per top set, around a "what you wrote" line with a ±0.5 band: { pts: [{ d, title }] }
    effort: function (d, w, h) {
      var n = d.pts.length, pl = 6, pr = 6, lim = 1.5, Y = function (v) { return h / 2 - Math.max(-lim, Math.min(lim, v)) / lim * (h / 2 - 6); };
      var o = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">';
      o += '<rect class="cl-band" x="' + pl + '" y="' + f1(Y(0.5)) + '" width="' + f1(w - pl - pr) + '" height="' + f1(Y(-0.5) - Y(0.5)) + '" rx="4"/>';
      o += '<line class="cl-axis" x1="' + pl + '" x2="' + f1(w - pr) + '" y1="' + f1(Y(0)) + '" y2="' + f1(Y(0)) + '"/>';
      d.pts.forEach(function (p, i) {
        var x = n === 1 ? w / 2 : pl + 5 + i / (n - 1) * (w - pl - pr - 10);
        o += '<circle class="cl-edot ' + (p.d >= 1 ? 'over' : p.d >= 0.5 ? 'half' : p.d <= -1 ? 'under' : 'on') + '" cx="' + f1(x) + '" cy="' + f1(Y(p.d)) + '" r="4"><title>' + esc(p.title) + '</title></circle>';
      });
      return o + '</svg>';
    }
  };
  function drawViz(el) {
    var v = VIZ[el.getAttribute('data-viz')];
    if (!v) return;
    var w = Math.round(el.clientWidth);
    if (!w) return;
    el._w = w;
    try { el.innerHTML = DRAW[v.kind](v.data, w, v.h); } catch (e) { console.warn('CoachLifters viz', e); }
    if (v.kind === 'cols') thinAxis(el);
  }
  // A column chart's week labels that would touch (a narrow Training tile: "Nov 16" ran into "Nov 23", 9 Dec scan) are
  // measured as drawn: the first and the last (Now) stay, a middle one shows only with 4 px clear on both sides. Each
  // column keeps its date in its tooltip.
  function thinAxis(el) {
    var t = Array.prototype.slice.call(el.querySelectorAll('text.cl-axt'));
    if (t.length < 3) return;
    var r = t.map(function (x) { return x.getBoundingClientRect(); });
    var prev = r[0], end = r[r.length - 1];
    for (var i = 1; i < t.length - 1; i++) {
      if (r[i].left < prev.right + 4 || r[i].right > end.left - 4) t[i].style.display = 'none';
      else prev = r[i];
    }
  }
  function paint(root) {
    if (!root) return;
    var els = root.querySelectorAll('[data-viz]');
    els.forEach(drawViz);
    if (typeof ResizeObserver !== 'function') return;
    if (root._clRo) root._clRo.disconnect();
    root._clRo = new ResizeObserver(function (entries) {
      entries.forEach(function (e) { var el = e.target, w = Math.round(el.clientWidth); if (w && w !== el._w) drawViz(el); });
    });
    els.forEach(function (el) { root._clRo.observe(el); });
  }
  // The week as pips: one per planned session, the ones trained in the last 7 days filled. It reads as a
  // count without a number, sits quiet when they're on plan, and its gaps turn amber two or more behind.
  function pipsHtml(R) {
    if (!R) return '<span class="cl-pips is-none" role="img" aria-label="No block running" title="No block running"></span>';
    var behind = R.n >= 2 && R.trained <= R.n - 2, o = '';
    for (var i = 0; i < R.n; i++) o += '<i' + (i < R.k ? ' class="on"' : '') + '></i>';
    return '<span class="cl-pips' + (behind ? ' is-behind' : '') + '" role="img" aria-label="' + esc(R.text) + '" title="' + esc(R.text) + '">' + o + '</span>';
  }


  /* =====================================================================================
     ACTIONS: Home's fixes, so a fix does the same thing everywhere.
     ===================================================================================== */
  function home() { return window.CoachHome || null; }
  function openMeetDay() {
    if (isDeskNow() && typeof deskGo === 'function') { deskGo('meets'); return; }
    // The phone: today's board straight away when there is one (one tap from Home's red), else the Meets screen.
    if (window.MeetDay && MeetDay.openTodayBoard) { MeetDay.openTodayBoard(); return; }
    if (window.MeetDay && MeetDay.openMeetsScreen) { MeetDay.openMeetsScreen(); return; }
    if (typeof openMeetsScreen === 'function') openMeetsScreen();
  }
  // The oldest session note of theirs you haven't answered (as app.js's 'note' reason counts them). → 'YYYY-MM-DD' | null
  function waitingNoteDate(aid) {
    var s = window.Store && Store.get ? Store.get() : {};
    var ds = (s.sessionNotes || []).filter(function (n) { return n && n.athleteId === aid && String(n.note || '').trim() && !String(n.coachComment || '').trim(); })
      .map(function (n) { return String(n.date || '').slice(0, 10); }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort();
    return ds[0] || null;
  }
  function fixForJob(it) {
    var h = home();
    if (it.type === 'meetday') return { k: 'open', ic: 'trophy', label: 'Open meet day', run: openMeetDay };
    if (it.type === 'write') { var a = it.r.athlete; return { k: 'open', ic: 'pen', label: 'Write week ' + (it.week || ''), run: function () { if (typeof openAthleteProgram === 'function') openAthleteProgram(a.id); } }; }
    if (it.type === 'unpub') { var au = it.r.athlete, ux = it.reason || {}; return { k: 'apply', ic: 'check', label: 'Publish week ' + (ux.number || ''), run: function () { if (window.DeskProgram && DeskProgram.publishWeek) DeskProgram.publishWeek(au.id, ux.idx); } }; }
    // A busy week: Approve puts the plan in their program (busy-week.js BusyWeek.approve).
    // Their first session (8 Dec): open the lifter on their sessions, where the comment box is. The laptop has no
    // sessions view (the phone's 'notes' only opened the page's top, QA 8 Dec): the session in Notes and history, its box open.
    if (it.type === 'first') {
      var af = it.r.athlete, fdate = (it.reason && it.reason.date) || ((typeof firstSessionToReview === 'function' && firstSessionToReview(af.id)) || {}).date;
      return { k: 'open', ic: 'pen', label: 'Review the session', run: function () {
        if (document.documentElement.classList.contains('desk') && window.DeskDay && DeskDay.reviewSession && fdate) { DeskDay.reviewSession(af.id, fdate); return; }
        if (window.CoachApp && CoachApp.openLifterOn) CoachApp.openLifterOn(af.id, 'notes'); else open(af.id);
      } };
    }
    // A session note waiting on you: answered on the session, where they read it on Train (QA 8 Dec: "Reply to …" sent
    // a message, so the note stayed "Not answered" and Train never showed the answer). The oldest waiting one first.
    if (it.type === 'note') {
      var an = it.r.athlete, nd = waitingNoteDate(an.id);
      if (nd) return { k: 'open', ic: 'msg', label: 'Answer ' + first(an.name), run: function () {
        if (document.documentElement.classList.contains('desk') && window.DeskDay && DeskDay.reviewSession) { DeskDay.reviewSession(an.id, nd); return; }
        if (window.CoachApp && CoachApp.openLifterOn) CoachApp.openLifterOn(an.id, 'notes'); else open(an.id);
      } };
    }
    if (it.type === 'busy') { var rq = it.info && it.info.req; return { k: 'apply', ic: 'check', label: 'Approve', ownUndo: true, run: function () { if (window.BusyWeek && rq) BusyWeek.approve(rq); } }; }   // D25: its own toast and Undo (program and request)
    if (h && h.fixFor) return h.fixFor(it.r, it.reason);
    return { k: 'msg', ic: 'msg', label: 'Message ' + first(it.r.athlete.name), text: '' };
  }
  function fixForLifter(r, top) {
    var a = r.athlete, prog = r.status && r.status.program;
    if (top) return fixForJob(top);
    return { k: 'open', ic: 'pen', label: prog ? 'Open the block' : 'Write a block', run: function () { if (typeof openAthleteProgram === 'function') openAthleteProgram(a.id); } };
  }
  function altFor(r, fix) {
    var a = r.athlete, prog = r.status && r.status.program;
    if (fix.k === 'msg') return { k: 'open', ic: 'pen', label: prog ? 'Open the block' : 'Write a block', run: function () { if (typeof openAthleteProgram === 'function') openAthleteProgram(a.id); } };
    return { k: 'msg', ic: 'msg', label: 'Message ' + first(a.name), text: '' };
  }
  function message(r, text) {
    var h = home();
    if (h && h.message) { h.message(r, text || '', refresh); return; }
    if (typeof openAthleteMessages === 'function') openAthleteMessages(r.athlete.id, r.athlete.name, text || '');
  }
  function run(r, f, btn) {
    if (!f) return;
    if (btn && btn.getAttribute('aria-busy') === 'true') return;
    if (f.k === 'msg') { message(r, f.text); return; }
    if (f.k === 'apply') {
      if (btn) btn.setAttribute('aria-busy', 'true');
      // What it changed, said in the toast with Undo (WIDE-C06): the lifter's block before, compared after.
      var aid = r && r.athlete ? r.athlete.id : null, prog0 = aid ? progNow(aid) : null;
      var before = prog0 ? JSON.parse(JSON.stringify(prog0.weeks || [])) : null;
      var ok = true;
      try { f.run(); } catch (e) { ok = false; console.warn('CoachLifters', e); if (typeof toast === 'function') toast('Couldn’t update that week. Open the block to do it by hand.'); }
      setTimeout(refresh, 60);
      if (ok && before && !f.ownUndo) setTimeout(function () { sayChange(r, prog0.id, before); }, 450);
      return;
    }
    if (f.run) f.run();
  }
  function progNow(aid) { return ((window.Store && Store.get().programs) || []).filter(function (p) { return p.athleteId === aid; })[0] || null; }
  // The changes between two copies of a block's weeks, in the coach's words: "Bench week 3: 155 → 145 kg", "Week 2
  // published", "Week 2: days moved". Pure. → [string]
  function blockChanges(before, after) {
    var out = [], u = typeof getUnit === 'function' && getUnit() === 'lbs' ? 'lbs' : 'kg';
    var show = function (kg) { return typeof kgToDisplay === 'function' ? kgToDisplay(kg) : kg; };
    (after || []).forEach(function (w, wi) {
      var b = (before || [])[wi]; if (!b) { out.push('Week ' + (w.number || wi + 1) + ' added'); return; }
      var wn = w.number || wi + 1, loads = [], moved = false;
      if (b.draft && !w.draft) out.push('Week ' + wn + ' published');
      (w.days || []).forEach(function (d, di) {
        var bd = (b.days || []).filter(function (x) { return String(x.id) === String(d.id); })[0];
        if (!bd) { moved = true; return; }
        if ((b.days || []).indexOf(bd) !== di || bd.name !== d.name || bd.scheduledDate !== d.scheduledDate) moved = true;
        (d.exercises || []).forEach(function (e) {
          var be = (bd.exercises || []).filter(function (x) { return String(x.id) === String(e.id); })[0];
          if (!be) { moved = true; return; }
          var es = e.sets || [], bs = be.sets || [];
          for (var i = 0; i < Math.max(es.length, bs.length); i++) {
            var x = es[i], y = bs[i];
            if (!x || !y) { loads.push((e.exerciseName || LIFTN[e.lift] || 'Exercise') + ' week ' + wn + ': ' + bs.length + ' → ' + es.length + ' sets'); break; }
            if (Math.abs((Number(x.weight) || 0) - (Number(y.weight) || 0)) > 0.001) { loads.push((e.exerciseName || LIFTN[e.lift] || 'Exercise') + ' week ' + wn + ': ' + show(y.weight) + ' → ' + show(x.weight) + ' ' + u); break; }
            if (String(x.reps) !== String(y.reps) || String(x.rpe) !== String(y.rpe)) { loads.push((e.exerciseName || LIFTN[e.lift] || 'Exercise') + ' week ' + wn + ': ' + y.reps + (y.rpe != null ? ' @' + y.rpe : '') + ' → ' + x.reps + (x.rpe != null ? ' @' + x.rpe : '')); break; }
          }
        });
      });
      if ((w.days || []).length !== (b.days || []).length) moved = true;
      out.push.apply(out, loads);
      if (moved) out.push('Week ' + wn + ': days moved');
    });
    return out;
  }
  var LIFTN = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
  function sayChange(r, progId, before) {
    var p = ((window.Store && Store.get().programs) || []).filter(function (x) { return x.id === progId; })[0];
    if (!p || typeof toastAction !== 'function') return;
    var ch = blockChanges(before, p.weeks);
    if (!ch.length) return;
    var who = first(r.athlete.name);
    var msg = who + ': ' + ch.slice(0, 2).join(', ') + (ch.length > 2 ? ' and ' + (ch.length - 2) + ' more' : '');
    toastAction(msg, 'Undo', function () {
      Store.update(function (s) { var q = (s.programs || []).filter(function (x) { return x.id === progId; })[0]; if (q) q.weeks = before; });
      if (typeof persistProgram === 'function') persistProgram(progId);
      if (typeof toast === 'function') toast(who + '’s block is back as it was');
      setTimeout(refresh, 60);
    }, 8000);
  }
  function openAll(id) {
    if (isDeskNow() && typeof openAthletePage === 'function') { openAthletePage(id); return; }
    if (typeof openAthleteSheet === 'function') openAthleteSheet(id);
  }

  /* =====================================================================================
     THE MODEL for a render: rows, the queue, the jobs.
     ===================================================================================== */
  var S = { sel: null, q: '', deskOn: false, keysOn: false, order: [], wideOn: false, picked: {}, pickAnchor: null };
  function rowsNow(reuse) {
    if (reuse && typeof _dk !== 'undefined' && _dk.rows) return { rows: _dk.rows || [], q: _dk.queue };
    if (typeof dkRowsFresh === 'function') { dkRowsFresh(); return { rows: _dk.rows || [], q: _dk.queue }; }
    return { rows: [], q: null };
  }
  // Per lifter: 1 when the coach marked them done this week, else how they acted ('reply' / 'apply').
  function doneMap(q) {
    var m = {};
    if (!q) return m;
    var st = {}; try { if (typeof dkState === 'function') st = dkState() || {}; } catch (e) {}
    var hm = st.handled || {}, rv = st.reviewed || {};
    (q.done || []).forEach(function (r) { m[r.athlete.id] = 1; });
    (q.handled || []).concat(q.cleared || []).forEach(function (r) {
      var id = r.athlete.id;
      if (!m[id]) m[id] = rv[id] ? 1 : ((hm[id] && hm[id].via) || 1);
    });
    return m;
  }
  // Busy weeks waiting this week (busy-week.js), one per lifter on the roster. → [{ r, info }]
  function busyOf(rows) {
    if (!window.BusyWeek || !BusyWeek.jobInfo || typeof Store === 'undefined') return [];
    var t = todayIso(), by = {};
    (rows || []).forEach(function (r) { by[r.athlete.id] = r; });
    var out = [];
    (Store.get().scheduleRequests || []).forEach(function (req) {
      var r = req && by[req.athleteId];
      if (!r) return;
      var info = null;
      try { info = BusyWeek.jobInfo(req, t); } catch (e) { info = null; }
      if (info) out.push({ r: r, info: Object.assign({ req: req }, info) });
    });
    return out;
  }
  function model(opts) {
    var R = rowsNow(opts && opts.reuse), all = R.rows, q = R.q;
    var dm = doneMap(q);
    var jobs = clJobs(all, { today: todayIso(), done: dm, toWrite: toWriteOf(all, dm), busy: busyOf(all), formChecksApart: isDeskNow() });
    var order = {};
    jobs.forEach(function (it, i) {
      if (it.done) return;
      (it.r ? [it.r] : it.rows || []).forEach(function (r) { if (order[r.athlete.id] == null) order[r.athlete.id] = i; });
    });
    var view = isDeskNow() && typeof _dk !== 'undefined' && _dk.view ? viewKey(_dk.view) : null;
    var now = Date.now();
    var inView = view ? all.filter(function (r) { return viewMatch(view, r, now); }) : all;
    var shown = inView;
    if (S.q) { var ql = S.q.toLowerCase(); shown = shown.filter(function (r) { return String(r.athlete.name).toLowerCase().indexOf(ql) >= 0; }); }
    var open = jobs.filter(function (it) { return !it.done; });
    // All keeps its four groups; a tab (the desk's views) is one list in its own order.
    var groups = view ? (shown.length ? [{ key: view, title: null, rows: shown.slice().sort(viewSort(view, order)) }] : []) : clGroups(shown, { order: order });
    return { rows: all, shown: shown, inView: inView, q: q, view: view, jobs: jobs, open: open, done: jobs.length - open.length, order: order,
      groups: groups, need: all.filter(function (r) { return clGroupKey(r) === 'need'; }), live: all.filter(function (r) { return r.live; }),
      counts: clTabCounts(all, now) };
  }
  // A tab's order: the soonest meet (Meet soon), the longest quiet (Quiet), the newest (New this month); everything else
  // the jobs' order (pain first, then how soon), then the name.
  // Pain first in every tab (the owner's rule, everywhere), then the tab's own order.
  function viewSort(view, order) {
    order = order || {};
    var name = function (a, b) { return String(a.athlete.name).localeCompare(String(b.athlete.name)); };
    var rank = function (a, b) { var ia = order[a.athlete.id], ib = order[b.athlete.id]; return (ia == null ? 1e6 : ia) - (ib == null ? 1e6 : ib); };
    var hurt = function (r) { return (r.reasons || []).some(function (x) { return x.type === 'pain'; }) ? 0 : 1; };
    var pain = function (a, b) { return hurt(a) - hurt(b); };
    if (view === 'meet') return function (a, b) { return pain(a, b) || (a.meet ? a.meet.days : 999) - (b.meet ? b.meet.days : 999) || rank(a, b) || name(a, b); };
    if (view === 'quiet') return function (a, b) { var x = a.status.ago == null ? 1e4 : a.status.ago, y = b.status.ago == null ? 1e4 : b.status.ago; return pain(a, b) || y - x || name(a, b); };
    if (view === 'new') return function (a, b) { return pain(a, b) || (Number(b.athlete.createdAt) || 0) - (Number(a.athlete.createdAt) || 0) || name(a, b); };
    return function (a, b) { return pain(a, b) || rank(a, b) || name(a, b); };
  }
  function rowOf(id) { return typeof dkRow === 'function' ? dkRow(id) : null; }

  /* =====================================================================================
     HTML: tiles, jobs, rows, the lifter summary.
     ===================================================================================== */
  function tileHtml(key, icon, label, sub, value, vizHtml, foot, o) {
    return '<div class="cl-tile t-' + key + (o && o.compact ? ' is-compact' : '') + '">' +
      '<div class="cl-th"><span class="cl-tic">' + ic(icon) + '</span><span class="cl-tl">' + esc(label) + '</span>' + (sub ? '<span class="cl-ts">' + esc(sub) + '</span>' : '') + '</div>' +
      '<div class="cl-tv">' + value + '</div>' + (vizHtml || '') + (foot ? '<div class="cl-tf">' + foot + '</div>' : '') + '</div>';
  }
  function nameBtns(list, max, fmt) {
    var out = list.slice(0, max).map(function (x) { return '<button type="button" class="cl-nm" data-open="' + esc(x.r.athlete.id) + '">' + esc(fmt(x)) + '</button>'; });
    return out.join('<span class="cl-sep">, </span>') + (list.length > max ? ' <span class="cl-more-n">+' + (list.length - max) + '</span>' : '');
  }
  // A thin bar for a share on the phone's tiles, read without a legend: the number above says what it
  // is. segs: [{ f: 0..1, cls }] left to right with 2 px gaps; the rest is the track. Neutral ink by
  // default, amber only for the part that is wrong (heavier than written, weaker than 4 weeks ago).
  function meterHtml(segs, label) {
    var o = '', used = 0;
    segs.forEach(function (s) {
      var f = Math.max(0, Math.min(1 - used, Number(s.f) || 0));
      if (f <= 0.0005) return;
      used += f;
      o += '<i' + (s.cls ? ' class="' + s.cls + '"' : '') + ' style="flex-grow:' + f.toFixed(4) + '"></i>';
    });
    if (used < 0.9995) o += '<i class="is-rest" style="flex-grow:' + (1 - used).toFixed(4) + '"></i>';
    return '<span class="cl-meter" role="img" aria-label="' + esc(label || '') + '">' + o + '</span>';
  }
  function teamTilesHtml(T, o) {
    o = o || {};
    var cx = !!o.compact, tiles = [];
    var tr = T.training;
    var dayLabels = tr.days.map(function (iso) { return localDate(iso, { weekday: 'narrow' }); });
    // The phone's tiles (compact) carry a plain number and, where it is a share, one thin bar of the
    // same share: the laptop's per-day columns, strip and timeline need a legend a phone tile has no
    // room for (phone polish, 27 Oct: "each tile must read without a legend").
    tiles.push(tileHtml('training', 'cal', 'Training', cx ? '7 days' : 'Last 7 days',
      tr.planned ? '<b class="cl-big2">' + tr.done + '</b><span class="cl-u">of ' + tr.planned + (cx ? ' done' : ' sessions') + '</span>' : '<b class="cl-big2">–</b><span class="cl-u">no blocks running</span>',
      cx ? (tr.planned ? meterHtml([{ f: tr.done / tr.planned }], tr.done + ' of ' + tr.planned + ' sessions done') : '')
        : viz('cols', { vals: tr.perDay, labels: dayLabels, hi: 6, titles: tr.perDay.map(function (v, i) { return dateShort(tr.days[i]) + ': ' + plural(v, 'session'); }) }, 58, 'cl-vz-train'),
      tr.behind.length ? 'Behind: ' + nameBtns(tr.behind, cx ? 1 : 3, function (x) { return first(x.r.athlete.name) + ' ' + x.n + '/' + x.p; }) : (tr.planned ? 'Everyone on track' : ''), o));
    var ef = T.effort;
    tiles.push(tileHtml('effort', 'gauge', 'Effort', cx ? '7 days' : 'Last 7 days',
      ef.total ? '<b class="cl-big2">' + ef.pct + '%</b><span class="cl-u">' + (cx ? 'on target' : 'at the RPE you wrote') + '</span>' : '<b class="cl-big2">–</b><span class="cl-u">no RPE yet</span>',
      cx ? (ef.total ? meterHtml([{ f: ef.at / ef.total }, { f: (ef.half + ef.over) / ef.total, cls: 'is-warn' }], plural(ef.at, 'set') + ' at the RPE written, ' + plural(ef.half + ef.over, 'set') + ' heavier') : '')
        : viz('bar100', { id: 'e' + (vizSeq + 1), segs: [{ v: ef.at, cls: 'cl-s-at', title: plural(ef.at, 'set') + ' at or under' }, { v: ef.half, cls: 'cl-s-half', title: plural(ef.half, 'set') + ' half a point over' }, { v: ef.over, cls: 'cl-s-over', title: plural(ef.over, 'set') + ' a point or more over' }] }, 22, 'cl-vz-effort') +
          '<div class="cl-key"><span><i class="k-at"></i>At or under</span><span><i class="k-half"></i>+0.5</span><span><i class="k-over"></i>+1 or more</span></div>',
      ef.who.length ? 'Over: ' + nameBtns(ef.who, cx ? 1 : 2, function (x) { return first(x.r.athlete.name) + (cx ? '' : ' ' + x.text); }) : (ef.total ? 'Nobody over' : ''), o));
    var sg = T.strength;
    tiles.push(tileHtml('strength', 'trend', 'Strength', cx ? '4 weeks' : '4 weeks',
      sg.n ? '<b class="cl-big2">' + sg.up + '</b><span class="cl-u">of ' + sg.n + ' stronger</span>' : '<b class="cl-big2">–</b><span class="cl-u">no trends yet</span>',
      sg.n ? (cx ? meterHtml([{ f: sg.up / sg.n }, { f: sg.down / sg.n, cls: 'is-warn' }], sg.up + ' of ' + sg.n + ' stronger than 4 weeks ago' + (sg.down ? ', ' + sg.down + ' weaker' : ''))
        : viz('strip', { pts: sg.deltas.map(function (x) { return { v: x.d, title: x.r.athlete.name + ': ' + (x.d > 0 ? '+' : '') + x.d + ' ' + unit() }; }), median: sg.median }, 42, 'cl-vz-strength') +
          '<div class="cl-key"><span>Typical ' + (sg.median > 0 ? '+' : '') + sg.median + ' ' + esc(unit()) + '</span>' + (sg.down ? '<span>' + sg.down + ' down</span>' : '') + (sg.flat ? '<span>' + sg.flat + ' flat</span>' : '') + '</div>') : '',
      sg.prs.length ? (cx ? 'PRs: ' : 'PRs this week: ') + nameBtns(sg.prs.map(function (r) { return { r: r }; }), cx ? 2 : 3, function (x) { return first(x.r.athlete.name); }) : 'No PRs this week', o));
    var mt = T.meets, nx = mt.next;
    var mv = nx ? '<b class="cl-big2">' + (nx.days <= 0 ? 'Today' : nx.days === 1 ? 'Tomorrow' : nx.days + ' days') + '</b><span class="cl-u">' + esc(clip(nx.name, cx ? 24 : 20)) + '</span>' : '<b class="cl-big2">None</b><span class="cl-u">in 8 weeks</span>';
    var bwi = mt.bw[0];
    tiles.push(tileHtml('meets', 'trophy', 'Meets', cx ? '8 weeks' : 'Next 8 weeks', mv,
      mt.list.length && !cx ? viz('timeline', { span: 56, items: mt.list.map(function (g) { return { days: g.days, n: g.rows.length, warn: g.rows.some(function (r) { return r.bw && r.bw.over > 0; }), title: g.name + ' · ' + dayMonth(g.date) + ' · ' + g.rows.map(function (r) { return first(r.athlete.name); }).join(', ') }; }) }, 34, 'cl-vz-meets') +
        '<div class="cl-key cl-key-tl"><span>Today</span><span>' + plural(mt.lifters, 'lifter') + ' in ' + plural(mt.list.length, 'meet') + '</span><span>8 weeks</span></div>' : '',

      bwi ? '<span class="cl-warn">' + ic('scale') + '<button type="button" class="cl-nm" data-open="' + esc(bwi.r.athlete.id) + '">' + esc(first(bwi.r.athlete.name)) + '</button>&nbsp;' + esc(num(kgShow(bwi.over)) + ' ' + unit() + ' over' + (cx ? '' : ' ' + clsText(bwi.cls) + (bwi.days <= 0 ? ', weigh-in today' : ', ' + daysText(bwi.days)))) + '</span>' : (mt.list.length ? 'Everyone on weight' : ''), o));
    return '<div class="cl-tiles' + (cx ? ' is-compact' : '') + '">' + tiles.join('') + '</div>';
  }
  function jobHtml(it, o) {
    o = o || {};
    var t = jobText(it), fix = fixForJob(it), who = it.r ? [it.r] : (it.rows || []);
    var av = it.type === 'meetday' ? '<span class="cl-stack">' + who.slice(0, 3).map(function (r) { return avHtml(r.athlete); }).join('') + '</span>' : avHtml(it.r.athlete);
    var name = it.type === 'meetday' ? '' : '<b>' + esc(o.short ? first(it.r.athlete.name) : it.r.athlete.name) + '</b> ';
    var openId = it.r ? it.r.athlete.id : (who[0] ? who[0].athlete.id : '');
    var btn = o.icon ? '<button type="button" class="cl-sbtn" data-fix="' + esc(it.key) + '" aria-label="' + esc(fix.label) + '" title="' + esc(fix.label) + '">' + esc(shortLabel(fix)) + '</button>'
      : '<button type="button" class="cl-btn ' + (o.red ? 'red' : 'soft') + '" data-fix="' + esc(it.key) + '">' + esc(fix.label) + '</button>';
    // On the phone a title and its detail take two lines beside the button: a " · " holds on to the
    // words either side, so no line starts or ends on the dot ("Sarah Low back / 6/10 · deadlift").
    // A busy week's title has a short form for the phone and a tiny one for the laptop's narrow columns.
    var rawTitle = (o.icon && t.tiny) || (o.phone && t.short) || t.title;
    var title = o.phone ? keepDots(esc(rawTitle)) : esc(rawTitle);
    var detail = !t.detail ? '' : o.phone ? (t.voice ? '<i class="cl-vplay" aria-hidden="true">' + ic('play') + '</i>' : '') + keepDots(esc(t.detail)) : detailHtml(t);

    return '<div class="cl-job tone-' + t.tone + (o.big ? ' is-big' : '') + (it.done ? ' is-done' : '') + '" data-job="' + esc(it.key) + '">' +
      (o.big ? '<span class="cl-jic">' + ic(t.icon) + '</span>' : '') +
      '<button type="button" class="cl-jmain" data-open="' + esc(openId) + '">' + (o.big && !o.phone ? av : (o.big ? '' : av)) +
        '<span class="cl-jtx"><span class="cl-jt">' + name + '<span>' + title + '</span></span>' + (detail ? '<span class="cl-jd">' + detail + '</span>' : '') + '</span></button>' + btn + '</div>';
  }
  // One word for a fix in a narrow column: what the button does.
  function shortLabel(f) {
    var l = String((f && f.label) || '');
    if (/^Approve/.test(l)) return 'Approve';
    if (f && f.k === 'apply') return f.rule ? 'Apply rule' : 'Apply';   // the coach's own progression rule wrote it
    if (/^Reply/.test(l)) return 'Reply';
    if (/^Answer/.test(l)) return 'Answer';   // a session note, answered on the session (QA 8 Dec)
    if (/^Review the session/.test(l)) return 'Review';
    if (/^Check in/.test(l)) return 'Check in';
    if (/nudge/i.test(l)) return 'Nudge';
    if (/^Message/.test(l)) return 'Message';
    if (/cut plan/i.test(l)) return 'Cut plan';
    if (/attempts/i.test(l)) return 'Attempts';
    if (/meet day/i.test(l)) return 'Meet day';
    if (/^Write/.test(l)) return 'Write';
    if (/video/i.test(l)) return 'Review';
    if (/progress/i.test(l)) return 'Progress';
    if (/next week/i.test(l)) return 'Next week';
    return 'Open';
  }
  var KINDS = [['answer', 'Answer', 'msg'], ['check', 'Check', 'eye'], ['meet', 'Meet prep', 'trophy'], ['write', 'Write', 'pen']];
  function rowHtml(r, o, M) {
    var a = r.athlete, n = clNumber(r), top = M ? clTopJob(r, M.jobs) : null, line = clLine(r, top);
    var days = typeof trainingDays === 'function' ? trainingDays(a.id, 7) : [];
    var w = r.status && r.status.week, R = clRing(days.filter(function (d) { return d.on; }).length, w && w.sessionsPerWeek && r.status.program ? w.sessionsPerWeek : 0);
    // The dot before the line is severity, not category: coral for pain, amber for anything to watch, none for routine.
    var sevOf = function (it) { if (!it) return ''; if (it.type === 'pain') return 'alert'; return /^(meetday|weight|overshoot|drift|checkin|readiness|quiet|never|missed|offpace)$/.test(it.type) ? 'watch' : ''; };
    var tone = sevOf(top);
    return '<button type="button" class="cl-row' + (o.sel === a.id ? ' is-sel' : '') + '" data-id="' + esc(a.id) + '" role="option" aria-selected="' + (o.sel === a.id ? 'true' : 'false') + '" tabindex="' + (o.sel === a.id ? '0' : '-1') + '">' +
      avHtml(a) +
      '<span class="cl-main"><span class="cl-name">' + esc(a.name) + (r.live ? '<i class="cl-live" title="Training right now"></i>' : '') + '</span><span class="cl-line' + (tone ? ' sev-' + tone : '') + '">' + (tone ? '<i class="cl-ldot"></i>' : '') + '<span class="cl-lt">' + (o.phone ? keepDots(esc(line)) : esc(line)) + '</span></span></span>' +

      '<span class="cl-end"><span class="cl-n t-' + n.tone + '" title="' + esc(n.title) + '"><b>' + esc(n.text) + '</b>' + (n.tone !== 'none' ? '<small>' + esc(unit()) + '</small>' : '') + '</span>' + pipsHtml(R) + '</span>' +
      (o.phone ? '<span class="cl-chev">' + ic('chev') + '</span>' : '') + '</button>';
  }
  function groupsHtml(M, o) {
    if (!M.groups.length) return '<p class="cl-none">' + (S.q ? 'No one called “' + esc(S.q) + '”' : 'No lifters in this view') + '</p>';
    return M.groups.map(function (g) {
      return '<div class="cl-grp"><h2 class="cl-gh">' + esc(g.title) + ' <span>' + g.rows.length + '</span></h2><div class="cl-list">' + g.rows.map(function (r) { return rowHtml(r, o, M); }).join('') + '</div></div>';
    }).join('');
  }
  // A lifter's summary: one big box for overall progress, a tile per lift, then training, effort,
  // bodyweight and the meet, then their words. o: { phone, rise }
  function summaryHtml(r, M, o) {
    o = o || {};
    var a = r.athlete, st = r.status || {}, prog = st.program, D = clLifter(r);
    var top = clTopJob(r, M.jobs), fix = fixForLifter(r, top), alt = altFor(r, fix);
    var rz = function (i) { return o.rise ? ' rise" style="--i:' + i : ''; };
    var cls = r.meet && r.meet.meet.weightClass ? clsText(r.meet.meet.weightClass) : (r.bw ? clsText(r.bw.cls) : null);
    // The laptop's header shares its row with the page's tools: the week as the desk writes it ("wk 1/3"), on one line.
    var meta = [prog ? esc(clip(prog.name, 30)) + (st.week && st.week.total ? (o.desk ? ' · wk ' + (st.week.idx + 1) + '/' + st.week.total : ' · week ' + (st.week.idx + 1) + ' of ' + st.week.total) : '') : 'No block yet'];
    // Block DNA (block-dna.js): the blocks + compare, a quiet link beside Everything (a row above it on the phone).
    var blk = window.BlockDNA && BlockDNA.linkInfo ? BlockDNA.linkInfo(a.id) : null;
    var blkRow = blk && o.phone ? '<button type="button" class="cl-everything cl-blocks" data-blocks><span class="cl-ev-t">Blocks</span><span class="cl-ev-sub">' + esc(blk.text) + '</span>' + ic('chev') + '</button>' : '';
    if (cls) meta.push(esc(cls) + ' ' + esc(unit()) + ' class');
    // The laptop's header ends on the next lifter in the list (J moves there too): the coach's loop, one lifter after another.
    var nextBtn = o.desk && o.next ? '<button type="button" class="cl-quiet cl-next" data-next="' + esc(o.next.id) + '" data-tip="The next lifter in your list" data-kbd="J">Next: ' + esc(first(o.next.name)) + ic('chev') + '</button>' : '';
    var html = '<header class="cl-ph' + rz(0) + '">' + (o.phone ? '' : avHtml(a, 'lg')) + '<div class="cl-pid"><h2 class="cl-pname">' + esc(a.name) + (r.live ? '<i class="cl-live" title="Training right now"></i>' : '') + '</h2><p class="cl-pmeta">' + meta.join(' · ') + '</p></div>' +
      (o.phone ? '' : '<div class="cl-ptools"><button type="button" class="cl-quiet" data-prog>' + ic('cal') + 'Program</button><button type="button" class="cl-quiet" data-card="notes">' + ic('pen') + 'Notes</button>' +
        (blk ? '<button type="button" class="cl-quiet" data-blocks title="' + esc(blk.text) + '">' + ic('blocks') + 'Blocks</button>' : '') + '<button type="button" class="cl-quiet" data-go="all">Everything' + ic('chev') + '</button>' + nextBtn + '</div>') + '</header>';
    // The flag: what needs doing and the fix (the page's one red). Nothing wrong, no flag. In the laptop's Pain view a pain
    // flag is the pain card (where, the lift, the score, how often, when), with the same fix.
    if (top) {
      var jt = jobText(top.type === 'meetday' ? Object.assign({}, top, { forId: a.id }) : top);
      var busyBits = top.type === 'busy' ? (jt.note ? '<span class="cl-fnote">“' + esc(clip(jt.note, 140)) + '”</span>' : '') + '<button type="button" class="cl-link cl-fkeep" data-busy-keep>Keep the week as written</button>' : '';
      var acts = '<span class="cl-facts">' + (o.phone ? '' : '<button type="button" class="cl-btn quiet" data-act="alt">' + esc(alt.label) + '</button>') + '<button type="button" class="cl-btn red" data-act="fix">' + esc(fix.label) + '</button></span>';
      if (o.desk && o.view === 'pain' && top.type === 'pain') html += painCardHtml(r, jt, acts, rz(1));
      else html += '<div class="cl-flag tone-' + jt.tone + rz(1) + '"><span class="cl-fic">' + ic(jt.icon) + '</span><span class="cl-ftx"><b>' + esc(jt.title) + '</b>' + (jt.detail ? '<span>' + detailHtml(jt) + '</span>' : '') + busyBits + '</span>' + acts + '</div>';
    }
    // The day's desk (desk-day.js): the week session by session, the meet plan, readiness and pain, notes and history.
    var B = null;
    if (o.desk && window.DeskDay) { try { B = DeskDay.lifterBlocks(r, { D: D, rise: o.rise ? rz : null, meetQuiet: !!(top && /^(meet|meetday)$/.test(top.type)) }); } catch (e) { console.warn('DeskDay', e); B = null; } }
    o.noMeet = !!(B && B.meet);
    // The laptop's Meet view: the meet first (its countdown, the weight against the class, the attempts).
    if (o.desk && o.view === 'meet' && r.meet && r.meet.days <= 112) html += B && B.meet ? B.meet : meetCardHtml(r, rz(1));
    // The Pain view: their readiness and every pain report next, under the pain card.
    var painFirst = !!(B && B.readiness && o.view === 'pain');
    if (painFirst) html += B.readiness;
    // Nothing logged at all: one clear card instead of a page of dashes.
    var anyLog = D.total || D.lifts.some(function (L) { return L.e1 > 0; }) || D.weeks.some(function (x) { return x.done > 0; }) || D.bw.length;
    if (!anyLog) {
      html += '<div class="cl-empty' + rz(2) + '"><span class="cl-tic">' + ic('cal') + '</span><div><b>Nothing logged yet</b><p>Once ' + esc(first(a.name)) + ' logs a session, their total, the three lifts, training and bodyweight show here.</p>' + deskCareerBtn(a, o) + '</div></div>';
      if (B) html += B.week + (o.view === 'meet' ? '' : B.meet) + (painFirst ? '' : B.readiness) + B.history;
      else if (D.words) html += '<div class="cl-words' + rz(3) + '"><span class="cl-wq">“' + esc(clip(D.words.text, 220)) + '”</span><span class="cl-wm">' + esc(whenText(D.words.when)) + ' · <button type="button" class="cl-link" data-reply>Reply</button></span></div>';
      // The business side and their intake (clients-ui.js): a new lifter's About matters most here.
      if (window.ClientsUI) html += ClientsUI.sectionHtml(a.id, { phone: !!o.phone, rise: o.rise ? 4 : null });
      if (o.phone) html += linksHtml(a, 'Profile, check-ins, notes', rz(4), blkRow);
      return { html: html, fix: fix, alt: alt, top: top };
    }
    html += chartsHtml(r, D, o);
    // The laptop: the week, the meet plan, readiness and pain, then one timeline (their words are its newest lines).
    if (B) html += B.week + (o.view === 'meet' ? '' : B.meet) + (painFirst ? '' : B.readiness) + B.history;
    // Their words.
    else if (D.words) html += '<div class="cl-words' + rz(5) + '"><span class="cl-wq">“' + esc(clip(D.words.text, 220)) + '”</span><span class="cl-wm">' + esc(whenText(D.words.when)) + ' · ' + (D.words.kind === 'note' ? 'session note' : 'message') + ' · <button type="button" class="cl-link" data-reply>Reply</button></span></div>';
    // The phone: the week's note, drafted from what's above (weekly-note.js).
    if (o.phone && window.WeeklyNote) html += WeeklyNote.lifterEntryHtml(r, { rise: o.rise ? 5 : null });
    // The business side (package, payments) and their intake (clients-ui.js): everything about this lifter.
    if (window.ClientsUI) html += ClientsUI.sectionHtml(a.id, { phone: !!o.phone, rise: o.rise ? 6 : null });
    if (o.phone) html += linksHtml(a, 'Lifts, check-ins, notes, meets', rz(6), blkRow);
    if (o.phone && top) html += '<div class="cl-alt"><button type="button" class="cl-btn quiet" data-act="alt">' + esc(alt.label) + '</button></div>';
    return { html: html, fix: fix, alt: alt, top: top };
  }

  // The lifter's progress as charts: the total e1RM (12 weeks, the meet and where the block points),
  // a tile per lift, then training, effort, bodyweight and the meet. Shared by the laptop's lifter page
  // and the phone's Progress (coach-app.js). D: clLifter(r). o: { phone, rise }.
  function chartsHtml(r, D, o) {
    o = o || {};
    var a = r.athlete, st = r.status || {}, prog = st.program, html = '';
    var rz = function (i) { return o.rise ? ' rise" style="--i:' + i : ''; };
    // The total: one big box for overall progress.
    var T = D.total;
    if (T) {
      var dTxt = T.delta != null ? Math.round(kgShow(T.delta)) : null;
      var ctx = [];
      if (T.best) ctx.push('Best ever');
      if (T.lastMeet) ctx.push('Last meet ' + Math.round(kgShow(T.lastMeet.total)) + ' ' + unit());
      var xs = T.pts.map(function (p) { return daysBetween(T.pts[0].week, p.week); });
      var flagX = T.meetDate ? daysBetween(T.pts[0].week, T.meetDate) : null;
      var line = { xs: xs, ys: T.pts.map(function (p) { return kgShow(p.value); }), color: 'var(--cl-hero)', area: true, dots: T.pts.map(function (p) { return !!p.pr; }), pad: { l: 4, r: 10, t: 22, b: 6 } };
      if (flagX != null && flagX > xs[xs.length - 1]) {
        line.flag = { x: flagX };
        if (T.proj) line.proj = { x: flagX, y: kgShow(T.proj.value), label: 'about ' + Math.round(kgShow(T.proj.value)) };
      }
      html += '<div class="cl-hero' + rz(2) + '"><div class="cl-hl"><span class="cl-hlab">Total e1RM</span><div class="cl-hnum"><b>' + Math.round(kgShow(T.value)) + '</b><span>' + esc(unit()) + '</span></div>' +
        (dTxt != null ? '<span class="cl-chip ' + (dTxt > 0 ? 'up' : dTxt < 0 ? 'down' : 'flat') + '">' + ic(dTxt >= 0 ? 'trend' : 'down', 2.2) + (dTxt > 0 ? '+' : dTxt < 0 ? '−' : '') + Math.abs(dTxt) + ' ' + esc(unit()) + ' in 4 weeks</span>' : '') +
        (ctx.length ? '<span class="cl-hctx">' + esc(ctx.join(' · ')) + '</span>' : '') +
        // The desk's way into the lifter's Career (career.js), under the total and the last meet. (The phone's is at the foot.)
        deskCareerBtn(a, o) + '</div>' +
        '<div class="cl-hc">' + viz('line', line, o.phone ? 120 : 148, 'cl-vz-hero') +
        '<div class="cl-hcap"><span>' + esc(dayMonth(T.pts[0].week)) + '</span>' + (line.flag ? '<span class="cl-hmeet">' + ic('flag') + esc(clip(T.meetName, 22)) + ' · ' + esc(dayMonth(T.meetDate)) + '</span>' : '<span>This week</span>') + '</div></div></div>';
    } else {
      html += '<div class="cl-hero is-empty' + rz(2) + '"><div class="cl-hl"><span class="cl-hlab">Total e1RM</span><div class="cl-hnum"><b>–</b></div><span class="cl-hctx">Shows once squat, bench and deadlift are all logged.</span>' + deskCareerBtn(a, o) + '</div></div>';
    }
    // The lifts.
    html += '<div class="cl-lifts' + rz(3) + '">' + D.lifts.map(function (L) {
      var d = L.delta != null ? Math.round(kgShow(L.delta)) : null;
      var series = L.pts.length >= 2 ? viz('line', { xs: L.pts.map(function (p, i) { return i; }), ys: L.pts.map(function (p) { return kgShow(p.value); }), color: 'var(--lc)', area: true, small: true, pad: { l: 2, r: 5, t: 6, b: 3 } }, o.phone ? 28 : 40, 'cl-vz-lift') : '<div class="cl-vz-lift" style="height:' + (o.phone ? 28 : 40) + 'px"></div>';
      var topTxt = L.top ? wt(L.top.weight) + ' × ' + (L.top.reps || '?') + (L.top.rpe != null && L.top.rpe !== '' ? ' @' + num(L.top.rpe) : '') : '';
      return '<div class="cl-lift ' + LIFT_CLS[L.lift] + '"><div class="cl-lh"><i class="dot"></i><span>' + LIFT[L.lift] + '</span>' + (L.pr ? '<em class="cl-pr-b">PR</em>' : '') + '</div>' +
        '<div class="cl-lv"><b>' + (L.e1 ? Math.round(kgShow(L.e1)) : '–') + '</b>' + (L.e1 && !o.phone ? '<span>' + esc(unit()) + '</span>' : '') + (d != null ? '<em class="cl-ld ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat') + '">' + (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d) + '</em>' : '') + '</div>' +
        series + '<div class="cl-lf">' + (topTxt ? esc(topTxt) + (L.top && L.top.date && !o.phone ? ' · ' + esc(whenText(L.top.date)) : '') : 'Not logged yet') + '</div></div>';
    }).join('') + '</div>';
    // Training, effort, bodyweight, the meet (only the ones with something to say).
    var small = [];
    var wk = D.weeks, doneN = wk.reduce(function (s, x) { return s + (x.planned ? Math.min(x.done, x.planned) : x.done); }, 0), planN = D.planned ? D.planned * wk.length : 0;
    small.push(tileHtml('training', 'cal', 'Training', '4 weeks',
      planN ? '<b class="cl-big3">' + doneN + '</b><span class="cl-u">of ' + planN + '</span>' : '<b class="cl-big3">' + doneN + '</b><span class="cl-u">sessions</span>',
      viz('cols', { vals: wk.map(function (x) { return x.done; }), track: wk.map(function (x) { return x.planned; }), labels: wk.map(function (x) { return x.current ? 'Now' : dayMonth(x.mon); }), hi: wk.length - 1, short: wk.map(function (x) { return !x.current && x.planned && x.done < x.planned; }), titles: wk.map(function (x) { return 'Week of ' + dayMonth(x.mon) + ': ' + x.done + (x.planned ? ' of ' + x.planned : ''); }), barW: 16 }, o.phone ? 50 : 56),
      D.ring ? D.ring.trained + ' of ' + D.ring.n + ' in the last 7 days' : (prog ? '' : 'No block running'), { compact: true }));
    if (D.effort.length) {
      var lastN = D.effort.slice(-6), avg = lastN.reduce(function (s, x) { return s + x.d; }, 0) / lastN.length, avgR = Math.round(avg * 2) / 2;
      small.push(tileHtml('effort', 'gauge', 'Effort', 'Top sets',
        Math.abs(avgR) < 0.5 ? '<b class="cl-big3">On target</b>' : '<b class="cl-big3">' + (avgR > 0 ? '+' : '') + avgR + '</b><span class="cl-u">RPE</span>',
        viz('effort', { pts: D.effort.map(function (x) { return { d: x.d, title: dateShort(x.date) + ' · ' + (x.title ? x.title + ' ' : '') + '@' + num(x.felt) + ', you wrote ' + num(x.wrote) }; }) }, o.phone ? 50 : 56),
        // Harder is a status: on the phone it wears the triangle beside its ink words (coach-app.css .ca-charts .cl-warn).
        Math.abs(avgR) < 0.5 ? 'Within 0.5 RPE of plan' : (avgR > 0 ? (o.phone ? '<span class="cl-warn">Heavier than you wrote</span>' : 'Heavier than you wrote') : 'Easier than you wrote'), { compact: true }));
    }
    if (D.bw.length) {
      var lastBw = D.bw[D.bw.length - 1], clsKg = r.bw ? r.bw.cls : (r.meet ? clsNum(r.meet.meet.weightClass) : null);
      var bwLine = { xs: D.bw.map(function (b) { return daysBetween(D.bw[0].date, b.date); }), ys: D.bw.map(function (b) { return kgShow(b.kg); }), color: 'var(--cl-bw)', area: false, small: true, pad: { l: 2, r: 4, t: 12, b: 4 } };
      if (clsKg) bwLine.ref = { y: kgShow(clsKg), label: clsText(clsKg) };
      var bwFoot = r.bw && r.meet ? (r.bw.over > 0 ? '<span class="cl-warn">' + num(kgShow(r.bw.over)) + ' ' + esc(unit()) + ' over · ' + esc(daysText(r.meet.days)) + '</span>' : num(kgShow(-r.bw.over)) + ' ' + esc(unit()) + ' under · ' + esc(daysText(r.meet.days)))
        : (D.bw.length > 1 ? (function () { var dd = Math.round((lastBw.kg - D.bw[0].kg) * 10) / 10; return (dd > 0 ? '+' : '') + num(kgShow(dd)) + ' ' + esc(unit()) + ' in ' + plural(Math.max(1, Math.round(daysBetween(D.bw[0].date, lastBw.date) / 7)), 'week'); })() : '');
      small.push(tileHtml('bw', 'scale', 'Bodyweight', '',
        '<b class="cl-big3">' + num(kgShow(lastBw.kg)) + '</b><span class="cl-u">' + esc(unit()) + '</span>',
        viz('line', bwLine, o.phone ? 50 : 56), bwFoot, { compact: true }));
    }
    // The meet: a tile on the phone; on the laptop one slim card under the three tiles (first, in the Meet view).
    var meetAfter = '';
    if (r.meet && r.meet.days <= 112) {
      var m = r.meet.meet, planned = meetAttemptsSet(m);
      if (o.desk) { if (o.view !== 'meet' && !o.noMeet) meetAfter = meetCardHtml(r, rz(5)); }
      else small.push('<div class="cl-tile t-meets is-compact cl-meet"><div class="cl-th"><span class="cl-tic">' + ic('trophy') + '</span><span class="cl-tl">Meet</span><span class="cl-ts">' + esc(dayMonth(m.date)) + '</span></div>' +
        '<div class="cl-tv"><b class="cl-big3">' + (r.meet.days <= 0 ? 'Today' : r.meet.days === 1 ? 'Tomorrow' : r.meet.days + ' days') + '</b></div>' +
        '<div class="cl-mname">' + esc(clip(m.name || 'Meet', 30)) + '</div>' +
        '<button type="button" class="cl-mplan' + (planned ? '' : ' is-warn') + '" data-plan="' + esc(a.id) + '">' + (planned ? ic('check') + 'Attempts set' : ic('alert') + 'Set attempts') + '</button></div>');
    }
    html += '<div class="cl-small n' + small.length + rz(4) + '">' + small.join('') + '</div>' + meetAfter;
    return html;
  }
  // The meet on a lifter's laptop page, one slim card: its name and date, the countdown, the weight against the class
  // (an amber dot when over), and the attempt plan (Set attempts opens the planner, meetday.js MeetDay.planFor).
  function meetCardHtml(r, rise) {
    var m = r.meet.meet || {}, d = r.meet.days, a = r.athlete, planned = typeof meetAttemptsSet === 'function' && meetAttemptsSet(m);
    var bw = r.bw ? '<span class="cl-mc-w' + (r.bw.over > 0 ? ' is-warn' : ' is-ok') + '"><i aria-hidden="true"></i>' + esc(r.bw.over > 0 ? num(kgShow(r.bw.over)) + ' ' + unit() + ' over the ' + clsText(r.bw.cls) : 'On weight for the ' + clsText(r.bw.cls)) + '</span>'
      : (m.weightClass ? '<span class="cl-mc-w"><i aria-hidden="true"></i>' + esc(clsText(m.weightClass) + ' ' + unit() + ' class') + '</span>' : '');
    return '<div class="cl-meetcard' + (rise || '') + '"><span class="cl-tic">' + ic('trophy') + '</span>' +
      '<span class="cl-mc-id"><b>' + esc(clip(m.name || 'Meet', 40)) + '</b><span>' + esc(dateShort(m.date)) + '</span></span>' +
      '<span class="cl-mc-n"><b>' + (d <= 0 ? 'Today' : d === 1 ? 'Tomorrow' : d) + '</b>' + (d > 1 ? '<span>days</span>' : '') + '</span>' + bw +
      (planned ? '<button type="button" class="cl-quiet cl-mc-plan is-set" data-plan="' + esc(a.id) + '" title="Open the attempt plan"><i aria-hidden="true"></i>Attempts set</button>'
        : '<button type="button" class="cl-sbtn cl-mc-plan" data-plan="' + esc(a.id) + '">Set attempts</button>') + '</div>';
  }
  // The Pain view's lead on a lifter's laptop page: where it hurts and the score out of 10 (a ten-step meter), the lift,
  // when in the session, the day, and how often this week; a check-in's yes when there's no report. acts: the flag's own
  // two buttons (the fix is the page's one crimson).
  function painCardHtml(r, jt, acts, rise) {
    var st = r.status || {}, pb = painBits(st), p = st.pain || {}, rep = p.report || null, facts = [], title, sev = null;
    var PH = typeof PAIN_PHASES !== 'undefined' ? PAIN_PHASES : {};
    if (pb) {
      title = pb.part; sev = pb.sev != null ? Number(pb.sev) : null;
      if (pb.lift) facts.push(pb.lift);
      if (rep && rep.phase && PH[rep.phase]) facts.push(PH[rep.phase].toLowerCase());
      if (pb.day) facts.push(whenText(pb.day));
      facts.push(pb.count >= 2 ? timesWord(pb.count) + ' this week' : 'first time this week');
      if (p.open > pb.count) facts.push(p.open + ' reports open');
    } else {
      title = 'Pain on the check-in';
      facts.push('Said yes to pain');
      if (r.meet && r.meet.days <= 14) facts.push(meetLine(r));
    }
    var meter = sev != null ? '<span class="cl-pmeter" role="img" aria-label="' + sev + ' out of 10">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (i) { return '<i' + (i <= sev ? ' class="on"' : '') + '></i>'; }).join('') + '</span>' : '';
    return '<div class="cl-flag cl-paincard tone-pain' + (rise || '') + '"><span class="cl-fic">' + ic('alert') + '</span><span class="cl-ftx">' +
      '<span class="cl-pc-t"><b>' + esc(title) + '</b>' + (sev != null ? '<span class="cl-pc-s"><b>' + sev + '</b>/10</span>' + meter : '') + '</span>' +
      '<span>' + esc(facts.join(' · ')) + '</span></span>' + acts + '</div>';
  }

  // The way into a lifter's Career (career.js): its one line ('4 meets · since 2024'), or null when
  // there's nothing on record yet (no session, no meet).
  function careerOf(a) {
    if (!window.Career || typeof Store === 'undefined') return null;
    try { var C = Career.careerEvents(a.id, Store.get()); return C.hero.sessions || C.hero.meets ? Career.careerLine(C) : null; } catch (e) { return null; }
  }
  // The desk's quiet Career link (in the total's hero, or under "Nothing logged yet"), when there's a career.
  function deskCareerBtn(a, o) {
    return !o.phone && careerOf(a) != null ? '<button type="button" class="cl-quiet cl-hcareer" data-career>' + ic('steps') + 'Career</button>' : '';
  }
  // The phone's links at the foot of a lifter: Career (when there is one) and Everything, one card.
  // The foot of a lifter's page on the phone: one card of rows. lead: rows that go first (Blocks).
  function linksHtml(a, sub, rise, lead) {
    var line = careerOf(a);
    return '<div class="cl-links' + rise + '">' + (lead || '') +
      (line != null ? '<button type="button" class="cl-everything" data-career><span class="cl-ev-t">Career</span><span class="cl-ev-sub">' + esc(line) + '</span>' + ic('chev') + '</button>' : '') +
      '<button type="button" class="cl-everything" data-go="all"><span class="cl-ev-t">Everything</span><span class="cl-ev-sub">' + esc(sub) + '</span>' + ic('chev') + '</button></div>';
  }

  // ALLOW NOTIFICATIONS (notify.js): the calm ask for alerts ("Get a ping for PRs, messages and missed
  // sessions.") fills the spot left for it after the lifters who need the coach, so the one red fix
  // stays on top, and before This week. No card (alerts on or blocked, "Not now", no lifters yet):
  // the spot goes. Safe on every re-render: notify.js keeps the answer and plays the entrance once.
  var PN_SPOT = '<div class="pn-host" hidden></div>';
  function placeNotify(root, lifters) {
    try { if (window.PowaNotify && PowaNotify.placeCoach) { PowaNotify.placeCoach(root, lifters); return; } } catch (e) {}
    var spot = root && root.querySelector('.pn-host');
    if (spot && spot.parentNode) spot.parentNode.removeChild(spot);
  }

  /* =====================================================================================
     TODAY (laptop), v3 (2 Nov): "who needs me now, and is the team on track?" Do first (the page's one crimson),
     then Your list (every other job, one list, tabs by kind; moved up 9 Dec, WIDE-C03), then the day's desk and Your
     team (the roster in lanes, this week, effort, strength, meets, where everyone is in their block, the business
     line). Every card opens the people behind it.
     ===================================================================================== */
  function inKind(it, k) { return !k || it.kind === k || (k === 'meet' && it.kind === 'meetday') || (k === 'answer' && it.kind === 'busy'); }
  // What the overview draws, from the rows the rest of Today draws (and the same maths as the phone's Home).
  function teamModel(M) {
    var t = todayIso(), s = typeof Store !== 'undefined' ? Store.get() : {}, rows = M.rows, CA = window.CoachApp || null;
    var T = clTeam(rows, { today: t });
    // Effort's picture: the sets clTeam counts (the last 7 days) in the phone's five bins (coach-app.js caEffortBins).
    var since = addDays(t, -6), sets = [];
    rows.forEach(function (r) {
      var prog = r.status && r.status.program;
      if (!prog || typeof programLoggedSets !== 'function') return;
      programLoggedSets(prog).forEach(function (x) { if (x.date && x.date >= since && x.date <= t) sets.push({ id: r.athlete.id, name: r.athlete.name, set: x.set, date: x.date }); });
    });
    var bins = CA && CA.caEffortBins ? CA.caEffortBins(sets) : null;
    // Strength by lift: each lifter's best e1RM now against 4 weeks ago, summed per lift (app.js getE1RMMomentum, as Home).
    var lifts = null;
    if (CA && CA.caTeamStrength && typeof getE1RMMomentum === 'function') {
      try { lifts = CA.caTeamStrength(rows.map(function (r) { return { id: r.athlete.id, name: r.athlete.name, m: getE1RMMomentum(r.athlete.id, 28) }; })).lifts; } catch (e) { lifts = null; }
    }
    var C = window.Clients, sm = null;
    if (C && C.clientsSummary) { try { sm = C.clientsSummary(s.clientBilling || [], s.clientPayments || [], t, (s.athletes || []).filter(function (a) { return a && a.id; }).map(function (a) { return a.id; })); } catch (e) { sm = null; } }
    var leads = window.ClientsUI && ClientsUI.leads ? ClientsUI.leads() : [];
    return { T: T, lanes: clLanes(rows, { order: M.order }), bins: bins, lifts: lifts,
      season: clSeason(rows, { today: t, programs: s.programs || [], meets: s.meets || [], blocks: s.programBlocks || [] }),
      biz: clBusiness({ summary: sm, money: C && C.formatMoney ? function (c, cur) { return C.formatMoney(c, cur); } : null, apps: leads.length, joins: (window._joinReqs || []).length,
        seats: window.CoachHome && CoachHome.seats ? CoachHome.seats() : null }) };
  }
  // A card: its name and window, the big number (a button: it opens the people behind it, as a click anywhere on the card
  // does), one picture, one line. o: { cls, title, win, go (attributes), num, unit, aside, pic, foot (HTML), aria }
  function cardHead(title, win) { return '<div class="cl-card-h"><h3>' + esc(title) + '</h3>' + (win ? '<span>' + esc(win) + '</span>' : '') + '</div>'; }
  function cardHtml(o) {
    return '<div class="cl-card ' + o.cls + '" ' + (o.go || '') + '>' + cardHead(o.title, o.win) +
      '<button type="button" class="cl-card-main" ' + (o.go || '') + ' aria-label="' + esc(o.aria) + '"><span class="cl-card-n" aria-hidden="true"><b>' + o.num + '</b>' + (o.unit ? '<span>' + esc(o.unit) + '</span>' : '') + '</span>' + (o.aside || '') + '</button>' +
      (o.pic ? '<div class="cl-card-pic">' + o.pic + '</div>' : '') + '<div class="cl-card-f">' + (o.foot || '') + '</div></div>';
  }
  function emptyCard(cls, title, win, head, sub) { return '<div class="cl-card ' + cls + ' is-empty">' + cardHead(title, win) + '<p class="cl-card-none"><b>' + esc(head) + '</b>' + esc(sub) + '</p></div>'; }
  // The last 7 days, a column a day (today last, in ink), as tall as the day's sessions against the busiest.
  function weekPicHtml(tr) {
    var max = Math.max(1, Math.max.apply(null, tr.perDay));
    return '<div class="cl-days">' + tr.perDay.map(function (v, i) {
      var iso = tr.days[i];
      return '<span class="cl-day' + (i === tr.perDay.length - 1 ? ' is-today' : '') + '" title="' + esc(dateShort(iso) + ': ' + plural(v, 'session')) + '"><span class="cl-day-p"><i class="' + (v ? '' : 'is-zero') + '" style="--h:' + (v / max).toFixed(3) + '"></i></span>' +
        '<span class="cl-day-l">' + esc(localDate(iso, { weekday: 'narrow' })) + '</span></span>';
    }).join('') + '</div>';
  }
  function weekCardHtml(T) {
    var tr = T.training;
    if (!tr.planned) return emptyCard('cl-c-week', 'Training', 'Last 7 days', 'No blocks running', 'Sessions land here as they’re logged.');
    var foot = tr.behind.length ? 'Behind: ' + nameBtns(tr.behind, 3, function (x) { return first(x.r.athlete.name) + ' ' + x.n + '/' + x.p; }) : 'Everyone on track';
    return cardHtml({ cls: 'cl-c-week', title: 'Training', win: 'Last 7 days', go: 'data-golist="check"', num: String(tr.done), unit: 'of ' + tr.planned + ' sessions', pic: weekPicHtml(tr), foot: foot,
      aria: tr.done + ' of ' + tr.planned + ' sessions in the last 7 days. ' + (tr.behind.length ? tr.behind.length + ' behind' : 'Everyone on track') + '. Show who to check on' });
  }
  // Where the sets landed against what was written: easier, a little under, as written, half a point over, a point or
  // more over. The number is the first three together, so the picture and the number agree. The app's effort colours:
  // under in a cool neutral, as written green (on target), half a point over amber, a point or more coral; each label
  // sits under its own bars.
  function binsPicHtml(B) {
    var max = Math.max(1, Math.max.apply(null, B)), cls = ['is-easier', 'is-under', 'is-at', 'is-half', 'is-over'];
    return '<div class="cl-bins"><span class="cl-bins-c">' + B.map(function (n, i) { return '<span class="cl-bin"><i class="' + cls[i] + (n ? '' : ' is-zero') + '" style="--h:' + (n / max).toFixed(3) + '"></i></span>'; }).join('') + '</span>' +
      '<span class="cl-bins-x"><span class="b-under">Easier</span><span class="b-at">As written</span><span class="b-half">+0.5</span><span class="b-over">+1</span></span></div>';
  }
  function effortCardHtml(T, bins) {
    var ef = T.effort;
    if (!ef.total) return emptyCard('cl-c-effort', 'Effort', 'Last 7 days', 'No RPE logged yet', 'Each set lands here against the RPE you wrote.');
    var B = bins && bins.length === 5 ? bins : [0, ef.at, 0, ef.half, ef.over];
    var foot = ef.who.length ? 'Over: ' + nameBtns(ef.who, 2, function (x) { return first(x.r.athlete.name) + ' ' + x.text; }) : 'Nobody over what you wrote';
    return cardHtml({ cls: 'cl-c-effort', title: 'Effort', win: 'Last 7 days', go: 'data-golist="check"', num: ef.pct + '%', unit: 'at or under what you wrote', pic: binsPicHtml(B), foot: foot,
      aria: ef.pct + '% of ' + plural(ef.total, 'set') + ' at or under the RPE you wrote in the last 7 days' + (ef.who.length ? '. Over: ' + ef.who.map(function (x) { return first(x.r.athlete.name); }).join(', ') : '') + '. Show who to check on' });
  }
  // Each lift's team change over 4 weeks, in the lift's colour.
  function liftsPicHtml(lifts) {
    var CA = window.CoachApp || {};
    var vals = LIFTS.map(function (L) { return lifts[L] && lifts[L].n && lifts[L].pct != null ? lifts[L].pct : null; });
    var max = Math.max.apply(null, [0.5].concat(vals.map(function (v) { return v == null ? 0 : Math.abs(v); })));
    return '<div class="cl-lbars">' + LIFTS.map(function (L, i) {
      var v = vals[i], txt = v == null ? '–' : (CA.caPct ? CA.caPct(v) : (v > 0 ? '+' : '') + (Math.round(v * 10) / 10) + '%');
      return '<span class="cl-lbar lb-' + LIFT_CLS[L].slice(2) + '"><span class="cl-lbar-n">' + LIFT[L] + '</span><span class="cl-lbar-t"><i class="' + (v != null && v < 0 ? 'is-down' : '') + '" style="--w:' + (v == null ? 0 : Math.abs(v) / max).toFixed(3) + '"></i></span><span class="cl-lbar-v' + (v != null && v > 0 ? ' is-up' : v != null && v < 0 ? ' is-down' : '') + '">' + esc(txt) + '</span></span>';
    }).join('') + '</div>';
  }
  function strengthCardHtml(T, lifts) {
    var sg = T.strength;
    if (!sg.n) return emptyCard('cl-c-strength', 'Strength', '4 weeks', 'No trends yet', 'Each lifter’s e1RM against 4 weeks ago, once they log.');
    var foot = sg.prs.length ? 'PRs this week: ' + nameBtns(sg.prs.map(function (r) { return { r: r }; }), 3, function (x) { return first(x.r.athlete.name); }) : 'No PRs this week';
    return cardHtml({ cls: 'cl-c-strength', title: 'Strength', win: '4 weeks', go: 'data-golist=""', num: String(sg.up), unit: 'of ' + sg.n + ' stronger', pic: lifts ? liftsPicHtml(lifts) : '', foot: foot,
      aria: sg.up + ' of ' + sg.n + ' lifters stronger than 4 weeks ago' + (sg.prs.length ? ', ' + plural(sg.prs.length, 'PR') + ' this week' : '') + '. Show everyone' });
  }
  function meetsCardHtml(T, skip) {
    var mt = T.meets;
    if (!mt.list.length) return emptyCard('cl-c-meets', 'Meets', 'Next 8 weeks', 'No meets in 8 weeks', 'Plan one from a lifter’s page and it counts down here.');
    var marks = [];
    mt.list.forEach(function (g) { g.rows.forEach(function (r) { marks.push({ x: Math.min(56, Math.max(0, g.days)) / 56, r: r, title: r.athlete.name + ': ' + g.name + ', ' + daysText(g.days) }); }); });
    var key = function (g) { return String(g.name || '').trim().toLowerCase() + '|' + String(g.date || '').slice(0, 10); };
    var nx = mt.list.filter(function (g) { return !(skip || {})[key(g)]; })[0] || mt.next, who = nx.rows.map(function (r) { return first(r.athlete.name); });
    var foot = esc((nx.days <= 0 ? 'Today: ' : nx.days === 1 ? 'Tomorrow: ' : 'Next: ') + nx.name + (nx.days > 1 ? ' in ' + nx.days + ' days' : '') + ' · ' + namesList(who, 3));
    return cardHtml({ cls: 'cl-c-meets', title: 'Meets', win: 'Next 8 weeks', go: 'data-golist="meet"', num: String(mt.lifters), unit: (mt.lifters === 1 ? 'lifter' : 'lifters') + ' in ' + plural(mt.list.length, 'meet'),
      pic: trackHtml({ tone: 'meet', marks: marks, ticks: [1, 2, 3, 4, 5, 6, 7].map(function (w) { return w / 8; }), labels: [[0, 'Today'], [0.5, '4 weeks'], [1, '8 weeks']] }), foot: foot,
      aria: mt.lifters + ' lifters in ' + plural(mt.list.length, 'meet') + ' in the next 8 weeks. ' + nx.name + ' ' + daysText(nx.days) + '. Show them on Lifters' });
  }
  // Where everyone is: the next 8 by their next meet, one line each on the same weeks (today's line through all of them):
  // the face, the name and the week of the block, the block's weeks (this one lit), the meet's flag, the days to go.
  function seasonCardHtml(S, n, mt) {
    var lines = S.lines.slice(0, 8);
    if (!lines.length) return '';
    var span = S.weeks * 7, months = [];
    for (var d = 1; d < span; d++) { var iso = addDays(S.from, d); if (iso.slice(8, 10) === '01') { var mx = (d + 0.5) / span; if (Math.abs(mx - S.now) > 0.07) months.push('<span style="--x:' + mx.toFixed(4) + '">' + esc(localDate(iso, { month: 'short' })) + '</span>'); } }
    var axis = '<div class="cl-sn-head" aria-hidden="true"><span></span><span class="cl-sn-ax">' + months.join('') + '<span class="is-now" style="--x:' + S.now.toFixed(4) + '">Today</span></span><span class="cl-sn-dh">Meet</span></div>';
    var body = lines.map(function (L) {
      var a = L.r.athlete, segs = '';
      if (L.bar) for (var k = 0; k < L.bar.weeks; k++) {
        var w = L.bar.from + k;
        if (w < 0 || w >= S.weeks) continue;
        var cls = L.bar.cur == null ? (L.bar.from > S.back ? 'is-next' : 'is-past') : k < L.bar.cur ? 'is-past' : k === L.bar.cur ? 'is-now' : 'is-next';
        segs += '<i class="cl-sn-w ' + cls + (L.bar.phase ? ' ph-' + esc(L.bar.phase) : '') + '" style="--x0:' + (w / S.weeks).toFixed(4) + ';--x1:' + ((w + 1) / S.weeks).toFixed(4) + '"></i>';
      }
      var flag = L.meet ? '<i class="cl-sn-flag' + (L.meet.x > 1 ? ' is-out' : '') + '" style="--x:' + Math.min(1, L.meet.x).toFixed(4) + '">' + ic('flag', 2.2) + '</i>' : '';
      var days = L.meet ? (L.meet.days <= 0 ? 'Today' : L.meet.days === 1 ? 'Tomorrow' : L.meet.days + ' days') : '–';
      var title = a.name + ': ' + L.week + (L.meet ? '. ' + L.meet.name + ' ' + daysText(L.meet.days) + (L.meet.wn ? ' (' + L.meet.wn + ')' : '') : '. No meet planned');
      return '<button type="button" class="cl-sn-l" data-pick="' + esc(a.id) + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' +
        '<span class="cl-sn-who"><span class="cl-face">' + avHtml(a) + '</span><span class="cl-sn-n"><b>' + esc(a.name) + '</b><span>' + esc(L.week) + '</span></span></span>' +
        '<span class="cl-sn-t"><i class="cl-sn-rail"></i>' + segs + flag + '<i class="cl-sn-now" style="--x:' + S.now.toFixed(4) + '"></i></span>' +
        '<span class="cl-sn-d' + (L.meet ? '' : ' is-none') + '">' + esc(days) + '</span></button>';
    }).join('');
    // With the Check-ins card in Your team (desk-day.js), the meets live here and in This week: the count heads the card.
    var win = mt && mt.list && mt.list.length ? plural(mt.lifters, 'lifter') + ' in ' + plural(mt.list.length, 'meet') + ' in 8 weeks · soonest first' : 'Soonest meet first';
    return '<div class="cl-card cl-c-season">' + cardHead('Where everyone is', win) + axis + '<div class="cl-sn">' + body + '</div>' +
      '<div class="cl-card-f"><button type="button" class="cl-quiet cl-sn-all" data-season-all>All ' + n + ' on the season calendar' + ic('chev') + '</button></div></div>';
  }
  // The business, one quiet line under the cards; each part opens its place (Clients, the overdue, New lifters, Plan & seats).
  function bizHtml(parts) {
    if (!parts.length) return '';
    return '<div class="cl-biz" role="group" aria-label="Your business">' + parts.map(function (p) {
      return '<button type="button" class="cl-biz-p k-' + p.key + '" data-biz="' + p.key + '">' + (p.key === 'overdue' ? '<i aria-hidden="true"></i>' : '') + esc(p.text) + '</button>';
    }).join('<span class="cl-biz-sep" aria-hidden="true">·</span>') + '</div>';
  }
  function bizGo(k) {
    if (k === 'apps') { if (typeof openNewLifters === 'function') openNewLifters(); return; }
    if (k === 'seats') { if (typeof deskGo === 'function') deskGo('settings', { sec: 'plan' }); return; }
    if (typeof deskGo !== 'function') return;
    deskGo('clients');
    var f = document.querySelector('#clientsArea [data-cs="filter"][data-f="' + (k === 'overdue' ? 'overdue' : 'all') + '"]');
    if (f && !f.classList.contains('on')) f.click();
  }
  // The season calendar (desk-season.js), from Where everyone is: this visit only, the coach's own choice of mode stays.
  function openSeason() {
    if (typeof _dk !== 'undefined') { _dk.rmode = 'calendar'; _dk.rmodeTemp = true; }
    if (typeof deskGo === 'function') deskGo('roster', { view: null, keepMode: true });
  }
  /* =====================================================================================
     OVERVIEW (laptop, 14 Dec 2026; was Today). The owner's calls for this screen: the page is called Overview, with
     Today a block inside it; "Needs you" is the centrepiece (the list of lifters who need the coach comes first and is
     the biggest thing on the screen); the five summary panels (Health, Training, Strength, Effort, Meets) are quieter,
     one strip under it; each row carries only an action that really works today; the one crimson is the fix on the
     top row (pain first); one frosted window, nothing else glass.
       the head      Overview, today's facts, the week's progress (goal gradient)
       Needs you     every open job, most urgent first (jobCmp: pain, a meet today, then how soon), tabs by kind; the
                     lifter, the kind as a word in its colour, the evidence, one real action
       the side      Today (lifting now, done, still to come, missed yesterday), what's waiting to be answered, and for a
                     roster of one to three, Getting started until it is done
       Your team     the five numbers on one strip on hairlines (a roster of three or fewer: one line per lifter)
       below         This week (the next 7 days), Wins this week, Where everyone is, the business line
     Every click goes through wire() and DeskDay.onClick, as the old Today's did: the same data-* attributes.
     ===================================================================================== */
  var OV_SHOW = 8;
  var OV_KIND = { pain: 'Pain', busy: 'Busy week', weight: 'Bodyweight', offpace: 'Bodyweight', meet: 'Meet', overshoot: 'Over what you wrote', drift: 'Over what you wrote',
    message: 'Message', note: 'Session note', formcheck: 'Form check', first: 'First session', checkin: 'Check-in', nocheckin: 'Check-in', readiness: 'Check-in',
    quiet: 'Training', missed: 'Training', never: 'Training', write: 'Program', unpub: 'Program', blockend: 'Program', blockdone: 'Program', noprogram: 'Program', stalling: 'Strength' };
  // The kind word already says it: the title drops the same words at its start.
  var OV_TRIM = { busy: /^Busy week · /, formcheck: /^Form check · /, first: /^First session · / };
  function ovCap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  // Lift names wear their lift's colour wherever a line says them (escaped text in, HTML out).
  function liftWords(h) {
    return String(h).replace(/\b(Squats?|Bench|Deadlifts?|squats?|bench|deadlifts?)\b/g, function (w) {
      var k = /^s/i.test(w) ? 'squat' : /^b/i.test(w) ? 'bench' : 'deadlift';
      return '<span class="ov-lift" data-lift="' + k + '">' + w + '</span>';
    });
  }
  // The action in full when it is short ("Review the session", "Open meet day", "Message Priya"); a long one (a rule's
  // whole change) by its verb, the change itself on the row's second line.
  function ovFixLabel(fix) { var l = String((fix && fix.label) || ''); return l.length <= 20 ? l : shortLabel(fix); }
  // One job, one row: who (the face, the name, the kind in its colour), what (the evidence), the one action.
  function ovRowHtml(it, o) {
    o = o || {};
    var t = jobText(it), fix = fixForJob(it), who = it.r ? [it.r] : (it.rows || []);
    var openId = it.r ? it.r.athlete.id : (who[0] ? who[0].athlete.id : '');
    var meet = it.type === 'meetday';
    var face = meet ? '<span class="ov-mark" aria-hidden="true">' + ic('trophy') + '</span>' : avHtml(it.r.athlete);
    var name = meet ? String(it.name || 'Meet') : it.r.athlete.name;
    var kind = meet ? (it.days <= 0 ? 'Meet today' : 'Meet tomorrow') : (OV_KIND[it.type] || 'Worth a look');
    var title = (it.type === 'busy' && t.short) || t.title, detail = t.detail || '';
    if (OV_TRIM[it.type]) title = ovCap(title.replace(OV_TRIM[it.type], ''));
    if (meet) { var bits = String(detail).split(' · '); title = bits.shift() || ''; detail = bits.join(' · '); }
    // A one-click change says what it will write before the click (WIDE-C06): "Bench 145 × 3 @8 next week (your rule)".
    if (fix && fix.k === 'apply' && fix.short && fix.label) detail = fix.label;
    if (detail === kind) detail = '';   // the kind already says it ("Over what you wrote")
    var full = name + ': ' + kind + '. ' + title + (detail ? '. ' + detail : '');
    var play = t.voice ? '<i class="cl-vplay" aria-hidden="true">' + ic('play') + '</i>' : '';
    return '<div class="ov-row tone-' + t.tone + ' k-' + esc(it.kind || 'check') + (it.done ? ' is-done' : '') + (o.red ? ' is-first' : '') + '" role="listitem" data-job="' + esc(it.key) + '">' +
      '<button type="button" class="ov-main" data-open="' + esc(openId) + '" title="' + esc(full) + '" aria-label="' + esc(full + '. Open ' + (meet ? first(who[0] ? who[0].athlete.name : '') : first(name))) + '">' +
        '<span class="ov-who">' + face + '<span class="ov-id"><b class="ov-nm">' + esc(name) + '</b><span class="ov-k">' + esc(kind) + '</span></span></span>' +
        '<span class="ov-what"><b>' + liftWords(esc(title)) + '</b>' + (detail ? '<span>' + play + liftWords(esc(detail)) + '</span>' : '') + '</span></button>' +
      (it.done ? '<span class="ov-done">' + ic('check', 2.4) + 'Done</span>'
        : '<button type="button" class="dk-btn ov-fix' + (o.red ? ' is-primary' : '') + '" data-fix="' + esc(it.key) + '" aria-label="' + esc(fix.label + (meet ? '' : ', ' + name)) + '">' + esc(ovFixLabel(fix)) + '</button>') + '</div>';
  }
  function peopleOf(list) { var p = {}; list.forEach(function (it) { (it.r ? [it.r] : it.rows || []).forEach(function (r) { p[r.athlete.id] = 1; }); }); return Object.keys(p).length; }
  // The lifters on a list of jobs, counted by their lane: { need, meet, plan, quiet }.
  function lanesOf(list) {
    var seen = {}, n = { need: 0, meet: 0, plan: 0, quiet: 0 };
    list.forEach(function (it) { (it.r ? [it.r] : it.rows || []).forEach(function (r) { if (seen[r.athlete.id]) return; seen[r.athlete.id] = 1; n[clLaneKey(r)]++; }); });
    return n;
  }
  // Needs you: every open job (the old Do first and Your list are one list now), most urgent first, tabs by kind.
  function yourListHtml(M) {
    var tab = S.yl || null, open = M.open, list = open.filter(function (it) { return inKind(it, tab); });
    var doneList = M.jobs.filter(function (it) { return it.done && inKind(it, tab); });
    var shown = S.ylAll ? list : list.slice(0, OV_SHOW), more = list.length - shown.length, top = open[0] || null;
    var tabs = '<div class="cl-tabs ov-tabs" role="tablist" aria-label="Needs you, by kind">' + [[null, 'All']].concat(KINDS.map(function (k) { return [k[0], k[1]]; })).map(function (x) {
      return tabBtn(x[0], x[1], open.filter(function (it) { return inKind(it, x[0]); }).length, tab === x[0]);
    }).join('') + '</div>';
    var rows = shown.concat(more > 0 ? [] : doneList).map(function (it) { return ovRowHtml(it, { red: it === top }); }).join('');
    // The count is the Needs you lane's (clLaneKey, the same lifters Lifters and the calendar call Needs you); the list
    // also holds the jobs of lifters in another lane (gone quiet, at a meet), so the line names those lanes, and the
    // numbers add up to what Lifters shows (desk audit #17: "15 lifters" here, "Need you 12" there).
    var lanes = lanesOf(open), sub = '';
    if (open.length) {
      var others = [['quiet', 'gone quiet'], ['meet', 'peaking'], ['plan', 'on plan']].filter(function (x) { return lanes[x[0]]; }).map(function (x) { return lanes[x[0]] + ' ' + x[1]; });
      sub = lanes.need ? plural(lanes.need, 'lifter') + (others.length ? ' + ' + others.join(', ') : '') : others.join(', ');
      // ", most urgent first" is the part that steps aside on a narrower laptop (desk-overview.css), never the counts.
      if (lanes.need) sub = esc(sub) + '<span class="ov-sh-tail">, most urgent first</span>';
      else sub = esc(sub);
    } else if (M.done) sub = esc(M.done + ' done this week');
    return '<div class="cl-sh ov-sh"><h2 id="ovNeedH">Needs you</h2>' + (sub ? '<span>' + sub + '</span>' : '') + (open.length || doneList.length ? tabs : '') + '</div>' +
      (rows ? '<div class="ov-list" role="list" aria-labelledby="ovNeedH">' + rows + '</div>'
        : '<p class="ov-calm"><b>' + (tab ? 'Nothing of this kind.' : 'Nobody needs you right now.') + '</b> ' + (tab ? 'The rest are under All.' : 'Everyone is on plan. The week is below.') + '</p>') +
      (more > 0 ? '<button type="button" class="dk-btn ov-more" data-ylmore>Show all ' + list.length + '</button>' : '');
  }
  function paintYourList(host, o) {
    var box = host.querySelector('.cl-yl');
    if (!box || !host._clM) return;
    box.innerHTML = yourListHtml(host._clM);
    if (o && o.focus) { var nt = box.querySelector('.cl-tab[data-tab="' + (S.yl || '') + '"]'); if (nt) nt.focus({ preventScroll: true }); }
  }
  // Names as buttons that open the lifter (desk-day.js data-dd-open), four at most and "+n".
  function ovNames(list, max) {
    max = max || 4;
    var shown = list.slice(0, list.length > max + 1 ? max : list.length);
    return shown.map(function (x) { var a = (x.r || x).athlete; return '<button type="button" class="ov-nb" data-dd-open="' + esc(a.id) + '">' + esc(first(a.name)) + '</button>'; }).join('<span class="ov-sep">, </span>') +
      (list.length > shown.length ? '<span class="ov-plus"> +' + (list.length - shown.length) + '</span>' : '');
  }
  // The side: Today (who trains today), what's waiting to be answered, Getting started for a small roster.
  var OV_TT = [['live', 'Lifting now'], ['done', 'Done today'], ['todo', 'Still to come'], ['missed', 'Missed yesterday']];
  function ovSideHtml(M, D) {
    var h = '';
    if (D && D.tt) {
      var T = D.tt;
      h += '<div class="ov-sec ov-day" role="region" aria-labelledby="ovDayH"><div class="ov-sh2"><h2 id="ovDayH">Today</h2><span>' + esc(localDate(T.today, { weekday: 'long', day: 'numeric', month: 'long' })) + '</span></div><div class="ov-card">' +
        OV_TT.map(function (L) {
          var list = T[L[0]] || [];
          var tip = L[0] === 'todo' ? ' title="A session put on today (by you in Programs, or by them), else the day they have trained on 3 of the last 4 weeks"' : '';
          var act = L[0] === 'missed' && list.length ? '<button type="button" class="dk-btn ov-sbtn" data-dd="msg-missed" aria-label="' + esc(list.length === 1 ? 'Message ' + first(list[0].r.athlete.name) : 'Message the ' + list.length + ' who missed') + '">Message</button>' : '';
          return '<div class="ov-tl k-' + L[0] + (list.length ? '' : ' is-none') + '"><b class="ov-tl-n">' + list.length + '</b><span class="ov-tl-t"><span class="ov-tl-k"' + tip + '>' + esc(L[1]) + '</span>' +
            '<span class="ov-tl-w">' + (list.length ? ovNames(list) : 'Nobody') + '</span></span>' + act + '</div>';
        }).join('') +
        (T.meet.length ? '<p class="ov-tl-meet">' + esc(plural(T.meet.length, 'lifter') + ' competing today: ') + ovNames(T.meet, 4) + '</p>' : '') + '</div></div>';
    }
    var ans = M.open.filter(function (it) { return inKind(it, 'answer'); });
    if (ans.length) {
      var by = {}; ans.forEach(function (it) { by[it.type] = (by[it.type] || 0) + 1; });
      var parts = [['message', 'message'], ['note', 'session note'], ['formcheck', 'form check'], ['first', 'first session'], ['busy', 'busy week']].filter(function (x) { return by[x[0]]; })
        .map(function (x) { return plural(by[x[0]], x[1]); });
      h += '<div class="ov-sec ov-ans" role="region" aria-labelledby="ovAnsH"><div class="ov-sh2"><h2 id="ovAnsH">To answer</h2><span>' + ans.length + ' waiting</span></div><div class="ov-card">' +
        '<p class="ov-ans-t">' + parts.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join(', ') + '. Each one is in Needs you.</p>' +
        '<div class="ov-acts"><button type="button" class="dk-btn ov-sbtn" data-tab="answer">Show only these</button><button type="button" class="dk-btn ov-sbtn" data-ov="messages">Open Messages</button></div></div></div>';
    }
    if (M.rows.length <= 3) h += ovStepsHtml({ compact: true });
    return h;
  }
  // Getting started (desk.js dkFirstRunSteps): the five steps, the next one lit; for a new coach the first is open in
  // place with the invite link. compact: the side's version for a roster of one to three (gone when every step is done).
  function ovStepsHtml(o) {
    o = o || {};
    var steps = typeof dkFirstRunSteps === 'function' ? dkFirstRunSteps() : [];
    if (!steps.length) return '';
    var done = steps.filter(function (x) { return x.done; }).length, next = steps.findIndex(function (x) { return !x.done; });
    if (o.compact && done === steps.length) return '';
    var list = steps.map(function (x, i) {
      var cls = 'ov-step' + (x.done ? ' is-done' : i === next ? ' is-next' : '');
      var mark = '<span class="ov-step-n" aria-hidden="true">' + (x.done ? ic('check', 2.6) : (i + 1)) + '</span>';
      var words = '<span class="ov-step-w"><b>' + esc(x.title) + '</b>' + (i === next || (x.done && !o.compact) ? '<span>' + esc(x.sub || '') + '</span>' : '') + '</span>';
      var row = x.run ? '<button type="button" class="ov-step-b" data-ov="step" data-i="' + i + '"' + (x.done ? ' aria-label="' + esc(x.title + ', done') + '"' : '') + '>' + mark + words + '</button>' : '<div class="ov-step-b">' + mark + words + '</div>';
      var inv = !o.compact && i === 0 ? ovInviteHtml() : '';
      return '<li class="' + cls + '">' + row + inv + '</li>';
    }).join('');
    return '<div class="ov-sec ov-gs' + (o.compact ? ' is-compact' : '') + '" role="region" aria-labelledby="ovGsH"><div class="ov-sh2"><h2 id="ovGsH">Getting started</h2><span>' + done + ' of ' + steps.length + ' done</span>' +
      (o.compact ? '' : '<button type="button" class="lf-ib ov-gs-more" data-ov="gs-more" aria-haspopup="menu" aria-expanded="false" aria-label="More ways to start">' + lfIc('more', 2.4) + '</button>') + '</div>' +
      '<ol class="ov-card ov-steps">' + list + '</ol></div>';
  }
  // The coach's own invite link, in the page: an unused one already out, or made the moment they copy it or show the QR
  // (an invite holds a seat, so none is made just by opening the page).
  function ovOpenInvite() {
    var me = typeof _dkUser === 'function' ? _dkUser() : null, s = typeof Store !== 'undefined' ? Store.get() : {};
    var inv = (s.invites || []).filter(function (i) { return i && !i.email && (!me || i.coachId === me.id) && (typeof inviteHoldsSeat !== 'function' || inviteHoldsSeat(i)); })
      .sort(function (a, b) { return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0); })[0];
    return inv ? { code: inv.code, url: typeof _inviteUrl === 'function' ? _inviteUrl(inv.code) : 'https://www.powalifta.com/j/' + inv.code } : null;
  }
  function ovInviteHtml() {
    var cur = ovOpenInvite();
    var url = cur ? cur.url.replace(/^https:\/\/(www\.)?/, '') : 'powalifta.com/j/······';
    return '<div class="ov-inv"><div class="ov-inv-row"><span class="ov-inv-url' + (cur ? '' : ' is-blank') + '" aria-label="' + esc(cur ? 'Your invite link: ' + cur.url : 'Your invite link is made when you copy it') + '">' + esc(url) + '</span>' +
      '<button type="button" class="dk-btn ov-sbtn" data-ov="copy">Copy link</button><button type="button" class="dk-btn ov-sbtn" data-ov="qr" aria-expanded="' + (S.ovQr ? 'true' : 'false') + '">' + (S.ovQr ? 'Hide QR code' : 'Show QR code') + '</button>' +
      '<button type="button" class="dk-btn ov-sbtn" data-ov="invite">Email it…</button></div>' +
      (S.ovQr && cur && typeof qrSvg === 'function' ? '<div class="ov-inv-qr">' + qrSvg(cur.url, { dark: '#0b0b0c', light: '#ffffff', quiet: 2 }) + '<p>Point their phone camera at this. Code ' + esc(cur.code) + '.</p></div>' : '') +
      '<p class="ov-inv-note">Each link is for one lifter and holds a seat until they join.</p></div>';
  }
  function ovInvite(host, how) {
    var cur = ovOpenInvite(), me = typeof _dkUser === 'function' ? _dkUser() : null;
    if (how === 'qr' && S.ovQr) { S.ovQr = false; renderFirstRun(host); return; }
    if (!cur) {
      if (typeof canAddAthlete === 'function' && me && !canAddAthlete(me.id)) { if (typeof openUpgradeModal === 'function') openUpgradeModal('cap'); return; }
      if (typeof _newInvite !== 'function') { if (typeof openInviteModal === 'function') openInviteModal(); return; }
      var n = _newInvite('');
      cur = { code: n.code, url: n.url };
    }
    if (how === 'copy') {
      var text = (typeof _inviteMessage === 'function' ? _inviteMessage() + ' ' : '') + cur.url;
      var p = typeof _copyText === 'function' ? _copyText(text) : (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject());
      p.then(function () { if (typeof toast === 'function') toast('Invite link copied. Paste it in a message'); }).catch(function () { if (typeof toast === 'function') toast(cur.url); });
    }
    if (how === 'qr') S.ovQr = true;
    renderFirstRun(host);
  }
  // The Example (one component for every empty page): the real page's own markup, faded and inert, under the word.
  function dkExampleHtml(inner, o) {
    o = o || {};
    return '<div class="dk-ex' + (o.cls ? ' ' + o.cls : '') + '" role="group" aria-label="' + esc('Example' + (o.caption ? ': ' + o.caption : '')) + '">' +
      '<p class="dk-ex-k"><b>Example</b>' + (o.caption ? '<span>' + esc(o.caption) + '</span>' : '') + (o.link ? o.link : '') + '</p>' +
      '<div class="dk-ex-body" inert aria-hidden="true">' + inner + '</div></div>';
  }
  if (typeof window !== 'undefined' && !window.dkExample) window.dkExample = dkExampleHtml;
  // What Overview becomes, for a coach with nobody yet: the demo's people, never a number from their account.
  function ovExampleHtml() {
    var ex = function (nm, tone, kind, title, detail, act) {
      return '<div class="ov-row tone-' + tone + '"><span class="ov-main"><span class="ov-who">' + avHtml({ name: nm }) + '<span class="ov-id"><b class="ov-nm">' + esc(nm) + '</b><span class="ov-k">' + esc(kind) + '</span></span></span>' +
        '<span class="ov-what"><b>' + liftWords(esc(title)) + '</b><span>' + liftWords(esc(detail)) + '</span></span></span><span class="dk-btn ov-fix">' + esc(act) + '</span></div>';
    };
    var inner = '<div class="cl-sh ov-sh"><h2>Needs you</h2><span>3 lifters, most urgent first</span></div>' +
      '<div class="ov-list">' + ex('Priya Shah', 'pain', 'Pain', 'Pain on the check-in', 'Meet today · Autumn Open', 'Message Priya') +
      ex('Marcus Doyle', 'warn', 'Over what you wrote', 'Bench @9.5, you wrote 8', 'Bench 145 × 3 @8 next week (your rule)', 'Apply rule') +
      ex('Kofi Mensah', 'msg', 'Message', 'Wrote you · 1 day ago', '“Can we move Friday to Saturday this week? Work trip.”', 'Reply') + '</div>' +
      '<div class="ov-exstrip"><span><b>45</b> of 55 sessions</span><span><b>17</b> of 20 stronger</span><span><b>95%</b> at or under what you wrote</span></div>';
    return dkExampleHtml(inner, { cls: 'ov-ex', caption: 'Overview with twenty lifters', link: '<a class="dk-ex-a" href="coach.html?demo=1">Open the example desk</a>' });
  }
  // A coach with nobody yet (coach-home.js renderDesk): the head with the one crimson, Getting started with the invite
  // link in place, and the Example beside it.
  function renderFirstRun(host) {
    var date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    var plan = typeof dkPlanLine === 'function' ? dkPlanLine([]) : '';
    var invited = !!ovOpenInvite() || (typeof dkFirstRunSteps === 'function' && (dkFirstRunSteps()[0] || {}).done);
    host.classList.add('is-setup');
    host.innerHTML = '<div class="ch-home cl-root cl-today ov ov-fresh">' +
      '<header class="cl-thead ov-head"><div><h1 class="cl-h1x">Overview</h1><p class="cl-sub"><b>' + esc(date) + '</b>' + (plan ? ' · ' + esc(plan) : '') + '</p></div>' +
        '<button type="button" class="dk-btn is-primary ov-cta" data-ov="invite">' + (invited ? 'Add a lifter…' : 'Add your first lifter…') + '</button></header>' +
      '<div class="ov-top"><div class="ov-col">' + ovStepsHtml() + '</div><aside class="ov-col ov-aside" aria-label="Example">' + ovExampleHtml() + '</aside></div></div>';
    host._clToday = false; host._clM = null;
    if (!host._clWired) { host._clWired = true; wire(host, { today: true }); }
    return true;
  }
  function ovStep(host, i) {
    var steps = typeof dkFirstRunSteps === 'function' ? dkFirstRunSteps() : [];
    var x = steps[Number(i)];
    if (x && x.run) x.run();
  }
  function ovGsMore(btn) {
    if (typeof dkPopMenu !== 'function') return;
    if (btn.getAttribute('aria-expanded') === 'true') { if (typeof closeDkMenus === 'function') closeDkMenus(); return; }
    var raw = typeof coachSetupSteps === 'function' ? coachSetupSteps() : [];
    var team = typeof dkCoachStyle === 'function' && dkCoachStyle() === 'team';
    dkPopMenu(btn, [
      typeof dkSetCoachStyle === 'function' ? { label: team ? 'I coach each lifter on their own program' : 'I coach a team on one plan', run: function () { dkSetCoachStyle(team ? 'solo' : 'team'); } } : null,
      raw[0] && !raw[0].done ? { label: 'Paste a block you already wrote', run: raw[0].onClick } : null,
      raw[2] ? { label: raw[2].done ? 'Your photo and a line' : 'Add your photo and a line', run: raw[2].onClick } : null,
      '-',
      { label: 'Open the example desk', run: function () { location.href = 'coach.html?demo=1'; } }
    ].filter(Boolean), { alignRight: true });
  }
  // A roster of one to three: one line per lifter (a five-number strip about one person reads as broken).
  function ovFewHtml(M) {
    return '<div class="ov-card ov-few" role="list">' + M.rows.map(function (r) {
      var a = r.athlete, st = r.status || {}, se = st.sessions || {}, top = clTopJob(r, M.jobs), n = clNumber(r);
      var wk = st.program ? (se.planned ? (se.done || 0) + ' of ' + plural(se.planned, 'session') + ' this week' : clip(st.program.name, 30)) : 'No block yet';
      var meet = r.meet && r.meet.days >= 0 ? clip(r.meet.meet.name || 'Meet', 24) + ' ' + daysText(r.meet.days) : 'No meet planned';
      return '<button type="button" class="ov-fr" role="listitem" data-dd-open="' + esc(a.id) + '">' + avHtml(a) + '<span class="ov-fr-n"><b>' + esc(a.name) + '</b><span>' + liftWords(esc(clLine(r, top))) + '</span></span>' +
        '<span class="ov-fr-c">' + esc(wk) + '</span><span class="ov-fr-c">' + esc(n.tone === 'none' ? 'No trend yet' : n.text + ' ' + unit() + ' in 4 weeks') + '</span><span class="ov-fr-c">' + esc(meet) + '</span></button>';
    }).join('') + '</div>';
  }
  // Effort, with its counts beside the share so the number and the picture agree: at or under what was written, half a
  // point over, a point or more over (clTeam's own three bins).
  function ovEffortHtml(T) {
    var ef = T.effort;
    if (!ef.total) return emptyCard('cl-c-effort', 'Effort', 'Last 7 days', 'No RPE logged yet', 'Each set lands here against the RPE you wrote.');
    var seg = function (n, cls) { return n ? '<i class="' + cls + '" style="flex-grow:' + n + '"></i>' : ''; };
    var foot = ef.who.length ? 'Over: ' + nameBtns(ef.who, 2, function (x) { return first(x.r.athlete.name) + ' ' + x.text; }) : 'Nobody over what you wrote';
    var pic = '<span class="ov-ebar" aria-hidden="true">' + seg(ef.at, 'is-at') + seg(ef.half, 'is-half') + seg(ef.over, 'is-over') + '</span>' +
      '<span class="ov-ekey"><span><b>' + ef.at + '</b> of ' + ef.total + ' sets as written or easier</span><span class="k-half"><b>' + ef.half + '</b> half a point over</span><span class="k-over"><b>' + ef.over + '</b> a point or more</span></span>';
    return cardHtml({ cls: 'cl-c-effort', title: 'Effort', win: 'Last 7 days', go: 'data-golist="check"', num: ef.pct + '%', unit: 'at or under what you wrote', pic: pic, foot: foot,
      aria: ef.at + ' of ' + plural(ef.total, 'set') + ' at or under the RPE you wrote in the last 7 days, ' + ef.half + ' half a point over, ' + ef.over + ' a point or more over. Show who to check on' });
  }
  function ovTeamHtml(M, X) {
    var n = M.rows.length;
    var ends = (window.CoachReportUI && n ? CoachReportUI.entryHtml() : '') + (window.WeeklyNote ? WeeklyNote.todayEntryHtml(M.rows) : '');
    var head = '<div class="cl-sh ov-sh"><h2>Your team</h2><span>' + esc(plural(n, 'lifter')) + '</span>' + (ends ? '<span class="cl-sh-end">' + ends + '</span>' : '') + '</div>';
    if (n <= 3) return head + ovFewHtml(M);
    var skip = {};
    var health = X.D ? DeskDay.checkinsCardHtml(X.D.ci) : '';
    return head + '<div class="ov-card ov-strip">' + health + weekCardHtml(X.T) + strengthCardHtml(X.T, X.lifts) + ovEffortHtml(X.T) + ovMeetsHtml(X.T) + '</div>';
  }
  // Meets, the next 8 weeks: the count, then the next three meets as lines (the name in gold, when, who); a track of
  // faces is too tight in a fifth of the page.
  function ovMeetsHtml(T) {
    var mt = T.meets;
    if (!mt.list.length) return emptyCard('cl-c-meets', 'Meets', 'Next 8 weeks', 'No meets in 8 weeks', 'Plan one from a lifter’s page and it counts down here.');
    var lines = mt.list.slice(0, 3).map(function (g) {
      var when = g.days <= 0 ? 'Today' : g.days === 1 ? 'Tomorrow' : g.days + ' days';
      return '<span class="ov-mt"><b>' + esc(clip(g.name, 22)) + '</b><span>' + esc(when + ' · ' + namesList(g.rows.map(function (r) { return first(r.athlete.name); }), 2)) + '</span></span>';
    }).join('');
    var over = mt.bw[0];
    var foot = over ? '<span class="ov-warn">' + esc(first(over.r.athlete.name) + ' ' + num(kgShow(over.over)) + ' ' + unit() + ' over the ' + clsText(over.cls)) + '</span>' : (mt.list.length > 3 ? '+' + (mt.list.length - 3) + ' more on Meets' : 'Everyone on weight');
    return cardHtml({ cls: 'cl-c-meets', title: 'Meets', win: 'Next 8 weeks', go: 'data-golist="meet"', num: String(mt.lifters), unit: (mt.lifters === 1 ? 'lifter' : 'lifters') + ' in ' + plural(mt.list.length, 'meet'),
      pic: '<span class="ov-mts">' + lines + '</span>', foot: foot, aria: mt.lifters + ' lifters in ' + plural(mt.list.length, 'meet') + ' in the next 8 weeks. Show them on Lifters' });
  }
  /* ---------- the band (15 Dec 2026, the owner: "those infographics on the top which will give a better overview before
     going to needs you"): Health, Training, Strength, Effort, Meets as one panel across the top, hairlines between. Each
     tile on the same five lines (its name and window, the number, one quiet line, the picture, the names), so the five
     line up; the number and its picture are one unit and their parts add up to the whole (desk-day.js band*). ---------- */
  // The names to open, on one line: two (three when short) and "+n more".
  function bandNames(list, max) {
    max = max || 2;
    var shown = list.slice(0, list.length === max + 1 ? max + 1 : max);
    var nb = function (x) { var a = (x.r || x).athlete; return '<button type="button" class="ov-nb" data-dd-open="' + esc(a.id) + '" title="' + esc(a.name) + '">' + esc(first(a.name)) + '</button>'; };
    var names = shown.map(nb).join('<span class="ov-sep">, </span>');
    if (list.length <= shown.length) return names;
    // With a "+n more" the count never gives way (a narrow tile read "Jonah, Tomas +4 m…"): a narrow tile shows one name
    // and a bigger count instead (desk-overview.css, a container query on the tile's foot).
    var long = '<span class="ov-nms">' + names + '</span><span class="ov-plus"> +' + (list.length - shown.length) + ' more</span>';
    if (shown.length < 2) return long;
    return '<span class="ov-nmv is-long">' + long + '</span><span class="ov-nmv is-short"><span class="ov-nms">' + nb(shown[0]) + '</span><span class="ov-plus"> +' + (list.length - 1) + ' more</span></span>';
  }
  // A tile. o: { k, title, win, go (attributes), num, unit, sub, pic, foot (HTML), act (HTML), aria, none: [head, sub] }
  function bandTile(o) {
    var head = '<span class="ov-bt-h"><b>' + esc(o.title) + '</b><span>' + esc(o.win) + '</span></span>';
    if (o.none) return '<div class="ov-bt k-' + o.k + ' is-none" role="group" aria-label="' + esc(o.title + ': ' + o.none[0]) + '"><div class="ov-bt-go">' + head + '</div>' +
      '<p class="ov-bt-none"><b>' + esc(o.none[0]) + '</b><span>' + esc(o.none[1]) + '</span></p>' + (o.act ? '<div class="ov-bt-f">' + o.act + '</div>' : '') + '</div>';
    var tag = o.go ? 'button type="button"' : 'div', end = o.go ? 'button' : 'div';
    return '<div class="ov-bt k-' + o.k + '" role="group" aria-label="' + esc(o.title) + '">' +
      '<' + tag + ' class="ov-bt-go" ' + (o.go || '') + ' aria-label="' + esc(o.aria) + '">' + head +
        '<span class="ov-bt-n" aria-hidden="true"><b>' + esc(o.num) + '</b><span>' + esc(o.unit) + '</span></span>' +
        '<span class="ov-bt-s" aria-hidden="true">' + esc(o.sub) + '</span></' + end + '>' +
      '<div class="ov-bt-pic" aria-hidden="true">' + o.pic + '</div>' +
      '<div class="ov-bt-f"><span class="ov-bt-w">' + o.foot + '</span>' + (o.act || '') + '</div></div>';
  }
  // A bar of parts that add up to the whole: each part as wide as its count, its count and word under it.
  function bandBar(parts) {
    var total = parts.reduce(function (s, p) { return s + p.n; }, 0);
    var bar = parts.filter(function (p) { return p.n > 0; }).map(function (p) { return '<i class="ov-seg s-' + p.k + '" style="flex-grow:' + p.n + '" title="' + esc(p.n + ' ' + p.word) + '"></i>'; }).join('');
    return '<span class="ov-segs" data-total="' + total + '">' + bar + '</span><span class="ov-segk">' + parts.map(function (p) {
      return '<span class="s-' + p.k + (p.n ? '' : ' is-zero') + '"><b>' + p.n + '</b> ' + esc(p.word) + '</span>';
    }).join('') + '</span>';
  }
  function bandHealthHtml(H) {
    var pain = H.pain.length;
    var foot = pain ? '<span class="ov-bt-lab k-pain">' + bandNames(H.pain) + '</span>' : H.low.length ? '<span class="ov-bt-lab k-low">Low:</span> ' + bandNames(H.low) : 'Nobody in pain or low';
    var act = !H.asked ? '<button type="button" class="ov-bt-a" data-dd="ci-setup">Set up check-ins</button>'
      : H.none.length ? '<button type="button" class="ov-bt-a" data-dd="hl-remind" aria-label="' + esc('Remind the ' + H.none.length + ' without a check-in') + '">Remind ' + H.none.length + '</button>' : '';
    return bandTile({ k: 'health', title: 'Health', win: 'Today', go: 'data-golist="pain"', num: String(pain), unit: 'in pain', sub: 'Of ' + plural(H.n, 'lifter') + ', since yesterday',
      pic: bandBar([{ k: 'pain', n: pain, word: 'pain' }, { k: 'low', n: H.low.length, word: 'low' }, { k: 'fine', n: H.fine.length, word: 'fine' }, { k: 'none', n: H.none.length, word: 'no check-in' }]),
      foot: foot, act: act,
      aria: 'Health today, ' + H.n + ' lifters: ' + pain + ' in pain' + (pain ? ' (' + H.pain.map(function (r) { return first(r.athlete.name); }).join(', ') + ')' : '') + ', ' + H.low.length + ' low, ' + H.fine.length + ' fine, ' + H.none.length + ' without a check-in since yesterday. Show who is in pain on Lifters' });
  }
  var BAND_DAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  function bandWeekHtml(W) {
    if (!W.lifters) return bandTile({ k: 'week', title: 'Training', win: 'Mon to Sun', none: ['No blocks running', 'Each lifter’s sessions land here once a block is on.'] });
    var max = Math.max(1, Math.max.apply(null, W.days.map(function (d) { return Math.max(d.planned, d.done); })));
    var cols = W.days.map(function (d) {
      var hp = Math.max(d.planned, d.done) / max, hd = d.done / max, miss = d.past || d.today ? Math.max(0, d.planned - d.done) : 0;
      var tip = localDate(d.iso, { weekday: 'long' }) + ': ' + (d.future ? d.planned + ' planned' : d.done + ' of ' + d.planned + ' done' + (d.past && miss ? ', ' + miss + ' not done' : ''));
      return '<span class="ov-wd' + (d.past ? ' is-past' : d.today ? ' is-today' : ' is-future') + (d.past && miss ? ' has-miss' : '') + '" title="' + esc(tip) + '">' +
        '<span class="ov-wd-p"><i class="ov-wd-plan" style="--h:' + hp.toFixed(3) + '"></i>' + (d.done ? '<i class="ov-wd-done" style="--h:' + hd.toFixed(3) + '"></i>' : '') + '</span>' +
        '<span class="ov-wd-l">' + BAND_DAY[d.dow] + '</span></span>';
    }).join('');
    var due = W.due, num = String(W.done), unit = due ? 'of ' + due + ' due so far' : (W.done ? 'done, none due yet' : 'none due yet');
    var foot = W.behind.length ? '<span class="ov-bt-lab k-low">Behind:</span> ' + bandNames(W.behind) : due ? 'Nobody behind' : 'The week starts today';
    return bandTile({ k: 'week', title: 'Training', win: 'Mon to Sun', go: 'data-golist="check"', num: num, unit: unit, sub: W.planned + ' planned this week',
      pic: '<span class="ov-wds">' + cols + '</span>', foot: foot,
      aria: 'Training this week: ' + W.done + ' of ' + W.due + ' sessions due so far are done, ' + W.planned + ' planned Monday to Sunday. ' + (W.behind.length ? W.behind.length + ' behind: ' + W.behind.map(function (x) { return first(x.r.athlete.name); }).join(', ') : 'Nobody behind') + '. Show who needs you' });
  }
  function bandPctText(p) { if (p == null || !isFinite(p)) return '–'; var a = Math.abs(p), r = a >= 10 ? String(Math.round(a)) : (Math.round(a * 10) / 10).toFixed(1); return Number(r) === 0 ? '0%' : (p > 0 ? '+' : '−') + r + '%'; }
  function bandStrengthHtml(G) {
    if (!G.n) return bandTile({ k: 'strength', title: 'Strength', win: '4 weeks', none: ['No trends yet', 'Each lifter’s e1RM against the 4 weeks before, after 8 weeks of logs.'] });
    // One dot a lifter at their change; dots that would touch stack upward (three rows at most).
    var rowsAt = [[], [], []];
    var dots = G.dots.map(function (d) {
      var row = 0;
      for (var k = 0; k < 3; k++) { if (!rowsAt[k].some(function (x) { return Math.abs(x - d.x) < 0.045; })) { row = k; break; } row = k; }
      rowsAt[row].push(d.x);
      var cls = d.pct >= 0.5 ? 'is-up' : d.pct <= -0.5 ? 'is-down' : 'is-flat';
      return '<i class="ov-dot ' + cls + '" style="--x:' + d.x.toFixed(4) + ';--r:' + row + '" title="' + esc(d.r.athlete.name + ' ' + bandPctText(d.pct)) + '"></i>';
    }).join('');
    var strip = '<span class="ov-strip-t"><i class="ov-strip-ax"></i><i class="ov-strip-z" style="--x:' + G.zero.toFixed(4) + '"></i>' + dots + '</span>' +
      '<span class="ov-strip-x"><span>' + bandPctText(G.lo) + '</span>' + (G.zero > 0.18 && G.zero < 0.82 ? '<span class="z" style="--x:' + G.zero.toFixed(4) + '">0</span>' : '') + '<span>' + bandPctText(G.hi) + '</span></span>';
    var lifts = '<span class="ov-lifts"><span class="ov-lifts-k">By lift</span>' + LIFTS.map(function (L) { return '<span data-lift="' + L + '" title="' + esc(LIFT[L] + ' ' + bandPctText(G.lifts[L])) + '">' + esc(bandPctText(G.lifts[L])) + '</span>'; }).join('') + '</span>';
    var foot = G.quiet.length ? '<span class="ov-bt-lab">Flat or down:</span> ' + bandNames(G.quiet) : 'Everyone up';
    return bandTile({ k: 'strength', title: 'Strength', win: '4 weeks', go: 'data-golist=""', num: String(G.up), unit: 'of ' + G.n + ' up', sub: G.avg != null ? bandPctText(G.avg) + ' e1RM on average' : plural(G.n, 'lifter') + ' compared',
      pic: strip + lifts, foot: foot,
      aria: 'Strength over 4 weeks: ' + G.up + ' of ' + G.n + ' lifters up, ' + G.flat + ' flat, ' + G.down + ' down' + (G.avg != null ? ', ' + bandPctText(G.avg) + ' on average' : '') + '. Squat ' + bandPctText(G.lifts.squat) + ', bench ' + bandPctText(G.lifts.bench) + ', deadlift ' + bandPctText(G.lifts.deadlift) + '. Show everyone' });
  }
  function bandEffortHtml(E) {
    if (!E) return bandTile({ k: 'effort', title: 'Effort', win: '7 days', none: ['No RPE logged yet', 'Each set lands here against the RPE you wrote.'] });
    var foot = E.hot.length ? '<span class="ov-bt-lab k-low">Harder:</span> ' + bandNames(E.hot.map(function (h) { return { athlete: { id: h.id, name: h.name } }; })) : 'Nobody harder than written';
    return bandTile({ k: 'effort', title: 'Effort', win: '7 days', go: 'data-golist="check"', num: E.pct + '%', unit: 'as written', sub: E.on + ' of ' + plural(E.total, 'set') + ' with an RPE',
      pic: bandBar([{ k: 'easy', n: E.easier, word: 'easier' }, { k: 'fine', n: E.on, word: 'as written' }, { k: 'low', n: E.harder, word: 'harder' }]), foot: foot,
      aria: 'Effort over 7 days: ' + E.on + ' of ' + E.total + ' sets with an RPE felt as written (' + E.pct + '%), ' + E.easier + ' easier, ' + E.harder + ' harder' + (E.hot.length ? '. Harder than written: ' + E.hot.map(function (h) { return first(h.name); }).join(', ') : '') + '. Show who needs you' });
  }
  function bandMeetsHtml(G) {
    if (!G) return bandTile({ k: 'meets', title: 'Meets', win: '8 weeks', none: ['No meets in 8 weeks', 'Plan one from a lifter’s page and it counts down here.'] });
    var nx = G.next, d = nx.days;
    var num = d <= 0 ? 'Today' : d === 1 ? 'Tomorrow' : String(d), unit = d <= 1 ? nx.name : (d === 1 ? 'day, ' : 'days, ') + nx.name;
    var marks = G.meets.map(function (m, i) {
      var tip = m.name + ', ' + (m.days <= 0 ? 'today' : m.days === 1 ? 'tomorrow' : 'in ' + m.days + ' days') + ': ' + m.rows.map(function (r) { return first(r.athlete.name); }).join(', ');
      return '<i class="ov-mk' + (i === 0 ? ' is-next' : '') + (m.n > 1 ? ' is-many' : '') + '" style="--x:' + m.x.toFixed(4) + ';--r:' + m.lane + '" title="' + esc(tip) + '">' + (m.n > 1 ? m.n : '') + '</i>';
    }).join('');
    var ticks = G.ticks.map(function (x) { return '<i class="ov-mt-k" style="--x:' + x.toFixed(4) + '"></i>'; }).join('');
    var end = addDays(todayIso(), G.span);
    var pic = '<span class="ov-mtl"><i class="ov-mtl-ax"></i>' + ticks + marks + '</span><span class="ov-mtl-x"><span>Today</span><span>' + esc(dayMonth(end)) + '</span></span>';
    return bandTile({ k: 'meets', title: 'Meets', win: '8 weeks', go: 'data-ov="meets"', num: num, unit: unit, sub: plural(G.count, 'meet') + ', ' + plural(G.lifters, 'lifter'),
      pic: pic, foot: '<span class="ov-bt-lab k-meet">' + esc(d <= 0 ? 'Today:' : 'Next:') + '</span> ' + bandNames(nx.rows),
      aria: 'Meets in the next 8 weeks: ' + plural(G.count, 'meet') + ', ' + plural(G.lifters, 'lifter') + '. Next: ' + nx.name + ' ' + daysText(d) + ', ' + nx.rows.map(function (r) { return first(r.athlete.name); }).join(', ') + '. Open Meets' });
  }
  /* ---------- the band's library (15 Dec 2026, second pass; the owner: "since there are so many good options, maybe let
     them choose a couple they wanna see and hide the others"). Sixteen tiles in four groups, five on by default; the
     coach picks 1 to 10 and their order in Customise. Every tile keeps the band's five lines. Its numbers come from
     desk-day.js band* (pure, unit-tested) over the rows the rest of Overview reads; a roster that can't produce a tile's
     data gets words, never a 0% or a picture of nothing. ---------- */
  var BAND_GROUPS = ['Health', 'Training', 'Strength', 'Work and meets'];
  var BAND_DEFAULT = ['health', 'week', 'stalled', 'prs', 'ending'];
  var BAND_MAX = 10;
  function bandQs(re) {
    var s = typeof Store !== 'undefined' ? Store.get() : {}, me = typeof _dkUser === 'function' ? (_dkUser() || {}).id : null;
    return (s.checkinQuestions || []).filter(function (q) { return q && q.active !== false && (!me || !q.coachId || q.coachId === me) && re.test(String(q.prompt || '')); });
  }
  function bandAnswers(qs) {
    if (!qs.length) return null;
    var ids = {}; qs.forEach(function (q) { ids[q.id] = 1; });
    return ((typeof Store !== 'undefined' ? Store.get() : {}).checkinAnswers || []).filter(function (a) { return a && ids[a.questionId]; });
  }
  // What every tile reads, worked out once a paint and only when a tile asks for it.
  function bandCtx(M, X) {
    var DD = window.DeskDay, CA = window.CoachApp || null, t = todayIso(), memo = {};
    var once = function (k, f) { if (!(k in memo)) { try { memo[k] = f(); } catch (e) { console.warn('band ' + k, e); memo[k] = null; } } return memo[k]; };
    var datesOf = function (id) { return typeof logDateSet === 'function' ? logDateSet(id) : new Set(); };
    var logsOf = function (id) { return typeof rosterLogsFor === 'function' ? rosterLogsFor(id) : []; };
    var pinned = function (prog, iso) { return DD.pinsOn(prog, iso).length > 0; };
    var s = typeof Store !== 'undefined' ? Store.get() : {};
    var C = {
      M: M, X: X, t: t,
      health: function () { return X.D ? X.D.hl : null; },
      week: function () { return X.D ? X.D.wk : null; },
      updown: function () { return once('updown', function () {
        var ts = CA && CA.caTeamStrength && typeof getE1RMMomentum === 'function' ? CA.caTeamStrength(M.rows.map(function (r) { return { id: r.athlete.id, name: r.athlete.name, m: getE1RMMomentum(r.athlete.id, 28) }; })) : null;
        return DD.bandStrength(ts, M.rows); }); },
      effort: function () { return once('effort', function () {
        var since = addDays(t, -6), sets = [];
        M.rows.forEach(function (r) { var prog = r.status && r.status.program; if (!prog || typeof programLoggedSets !== 'function') return;
          programLoggedSets(prog).forEach(function (x) { if (x.date && x.date >= since && x.date <= t) sets.push({ id: r.athlete.id, name: r.athlete.name, set: x.set, date: x.date }); }); });
        return DD.bandEffort(CA && CA.caEffortSplit ? CA.caEffortSplit(sets) : null); }); },
      meets: function () { return once('meets', function () { return DD.bandMeets(X.T.meets.list, 56); }); },
      readiness: function () { return once('readiness', function () {
        var qs = bandQs(/feel|ready|readiness|energy|mood/i).filter(function (q) { return q.kind === 'scale'; });
        return qs.length ? { asked: true, r: DD.bandReadiness(M.rows, { today: t, answers: bandAnswers(qs) }) } : { asked: false, r: null }; }); },
      quiet: function () { return once('quiet', function () { return DD.bandQuiet(M.rows); }); },
      sleep: function () { return once('sleep', function () {
        var sq = bandQs(/sleep/i), tq = bandQs(/stress/i).filter(function (q) { return q.kind === 'scale'; });
        var hours = sq.some(function (q) { return q.kind === 'number'; });
        return DD.bandSleepStress(M.rows, { today: t, sleep: bandAnswers(sq.filter(function (q) { return hours ? q.kind === 'number' : q.kind === 'scale'; })), stress: bandAnswers(tq), sleepUnit: hours ? 'h' : '10' }); }); },
      attendance: function () { return once('attendance', function () { return DD.bandAttendance(M.rows, { today: t, datesOf: datesOf, startOf: function (r) {
        // Since they were coached here: their first logged day, or their block's start if earlier; with neither, the day they joined.
        var ps = typeof programStartsOn === 'function' ? programStartsOn(r.status.program, t) : null, firstLog = null;
        datesOf(r.athlete.id).forEach(function (d) { if (!firstLog || d < firstLog) firstLog = d; });
        var st = [ps, firstLog].filter(Boolean).sort()[0];
        if (st) return st;
        var c = Number(r.athlete.createdAt);
        return c > 0 ? new Date(c).toISOString().slice(0, 10) : t;
      } }); }); },
      sets: function () { return once('sets', function () { return DD.bandSets(M.rows, { today: t, logsOf: logsOf }); }); },
      missed: function () { return once('missed', function () { return DD.bandMissedRow(M.rows, { today: t, datesOf: datesOf, pinned: pinned }); }); },
      prs: function () { return once('prs', function () { return DD.bandPRs(M.rows, { today: t, logsOf: logsOf, isPR: typeof isPRForLog === 'function' ? isPRForLog : null }); }); },
      stalled: function () { return once('stalled', function () {
        return DD.bandStalled(M.rows, { seriesOf: function (id) { return CA && CA.caTotalSeries ? CA.caTotalSeries(logsOf(id), t, 12) : []; } }); }); },
      waiting: function () { return once('waiting', function () { return DD.bandWaiting(M.open, { hours: function (it) { return waitHours(it.reason); } }); }); },
      ending: function () { return once('ending', function () { return DD.bandEnding(M.rows, { today: t, endsOn: typeof programEndsOn === 'function' ? programEndsOn : null }); }); },
      meetready: function () { return once('meetready', function () {
        var goals = {}; (s.goals || []).forEach(function (g) { if (g && g.athleteId) goals[g.athleteId] = g; });
        return DD.bandMeetReady(M.rows, { totalOf: function (r) { return totalOf(r); },
          goalOf: function (r) { var g = goals[r.athlete.id]; if (!g) return null; if (Number(g.total) > 0) return Number(g.total); return Number(g.squat) > 0 && Number(g.bench) > 0 && Number(g.deadlift) > 0 ? Number(g.squat) + Number(g.bench) + Number(g.deadlift) : null; } }); }); }
    };
    return C;
  }
  // Short ranked bars: a row a lifter (their first name, the bar, the value in words), the longest bar the scale's top.
  // items: [{ r, f: 0..1, text, tone }], up to `max` rows.
  function bandRank(items, max) {
    return '<span class="ov-rank" style="--rows:' + Math.min(max || 4, Math.max(1, items.length)) + '">' + items.slice(0, max || 4).map(function (x) {
      return '<span class="ov-rk" title="' + esc(x.r.athlete.name + ': ' + x.text) + '"><span class="ov-rk-n">' + esc(first(x.r.athlete.name)) + '</span>' +
        '<span class="ov-rk-t"><i class="' + (x.tone ? 't-' + x.tone : '') + (x.hollow ? ' is-hollow' : '') + '" style="--w:' + Math.max(0, Math.min(1, x.f)).toFixed(3) + '"></i></span><span class="ov-rk-v">' + esc(x.text) + '</span></span>';
    }).join('') + '</span>';
  }
  function bandAllClear(words) { return '<span class="ov-clear">' + esc(words) + '</span>'; }
  function daysWord(d) { return d <= 0 ? 'today' : d === 1 ? '1 day' : d + ' days'; }
  var BAND_TILES = [
    { id: 'health', group: 'Health', title: 'Roster health', what: 'Who is in pain, low or fine today, from check-ins and pain reports',
      draw: function (C) { var H = C.health(); return H ? bandHealthHtml(H) : ''; } },
    { id: 'readiness', group: 'Health', title: 'Readiness trend', what: 'How the roster says it feels, a point a day for 14 days',
      need: function (C) { return C.readiness().asked ? '' : 'Needs a daily check-in question like “How do you feel today?”'; },
      draw: function (C) {
        var R = C.readiness(), x = R.r;
        if (!R.asked) return bandTile({ k: 'readiness', title: 'Readiness', win: '14 days', none: ['No feel question yet', 'Ask “How do you feel today?” (1 to 10) in check-ins and it trends here.'], act: '<button type="button" class="ov-bt-a" data-dd="ci-setup">Set up check-ins</button>' });
        if (!x) return bandTile({ k: 'readiness', title: 'Readiness', win: '14 days', none: ['No answers in 14 days', 'The line starts with the first answer.'] });
        var W = 140, Hh = 44, pts = x.points.map(function (p, i) { return p.avg == null ? null : [i / 13 * W, Hh - (p.avg / 10) * Hh]; });
        var path = '', on = false; pts.forEach(function (p) { if (!p) { on = false; return; } path += (on ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' '; on = true; });
        var dots = pts.map(function (p) { return p ? '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="1.8"/>' : ''; }).join('');
        var pic = '<svg class="ov-line" viewBox="-3 -3 ' + (W + 6) + ' ' + (Hh + 6) + '" preserveAspectRatio="none" aria-hidden="true"><line class="ov-line-g" x1="0" x2="' + W + '" y1="' + (Hh / 2) + '" y2="' + (Hh / 2) + '"/><path d="' + path + '"/>' + dots + '</svg>' +
          '<span class="ov-mtl-x"><span>' + esc(dayMonth(x.points[0].iso)) + '</span><span>5 is the middle line</span><span>Today</span></span>';
        var L = x.latest, B = x.before, diff = B ? r1n(L.avg - B.avg) : null;
        return bandTile({ k: 'readiness', title: 'Readiness', win: '14 days', go: 'data-golist="need"', num: String(L.avg), unit: 'of 10, ' + (L.iso === C.t ? 'today' : whenText(L.iso, C.t)),
          sub: diff == null ? plural(L.n, 'answer') : (diff === 0 ? 'Same as a week ago' : (diff > 0 ? 'Up ' : 'Down ') + Math.abs(diff) + ' on a week ago'), pic: pic,
          foot: x.low.length ? '<span class="ov-bt-lab k-low">4 or less:</span> ' + bandNames(x.low) : 'Nobody at 4 or less',
          aria: 'Readiness: the roster averages ' + L.avg + ' of 10 (' + plural(L.n, 'answer') + ')' + (diff != null ? ', ' + diff + ' on a week ago' : '') + '. Show who needs you' });
      } },
    { id: 'quiet', group: 'Health', title: 'Going quiet', what: 'Who hasn’t logged a set in 7 days or more',
      draw: function (C) {
        var Q = C.quiet(), max = Math.max(14, Math.max.apply(null, Q.list.map(function (x) { return x.days || 0; }).concat([0])));
        return bandTile({ k: 'quiet', title: 'Going quiet', win: '7 days +', go: 'data-golist="quiet"', num: String(Q.list.length), unit: Q.list.length === 1 ? 'lifter quiet' : 'lifters quiet', sub: 'Of ' + plural(Q.n, 'lifter') + ', no set in 7 days',
          pic: Q.list.length ? bandRank(Q.list.map(function (x) { return { r: x.r, f: x.days == null ? 1 : x.days / max, hollow: x.days == null, tone: 'warn', text: x.days == null ? 'never' : x.days + ' days' }; }), 4) : bandAllClear('Everyone has logged this week'),
          foot: Q.list.length ? '<span class="ov-bt-lab k-low">Quiet:</span> ' + bandNames(Q.list) : 'Nobody quiet',
          aria: plural(Q.list.length, 'lifter') + ' with no set in 7 days or more' + (Q.list.length ? ': ' + Q.list.map(function (x) { return first(x.r.athlete.name) + ' ' + (x.days == null ? 'never' : x.days + ' days'); }).join(', ') : '') + '. Show them on Lifters' });
      } },
    { id: 'sleep', group: 'Health', title: 'Sleep and stress', what: 'The roster’s sleep and stress from this week’s check-ins',
      need: function (C) { var S = C.sleep(); return S.asked.sleep || S.asked.stress ? '' : 'Needs a sleep or stress question in check-ins'; },
      draw: function (C) {
        var S = C.sleep();
        if (!S.asked.sleep && !S.asked.stress) return bandTile({ k: 'sleep', title: 'Sleep and stress', win: '7 days', none: ['No sleep or stress question', 'Ask them in check-ins and the week’s average shows here.'], act: '<button type="button" class="ov-bt-a" data-dd="ci-setup">Set up check-ins</button>' });
        if (!S.sleep && !S.stress) return bandTile({ k: 'sleep', title: 'Sleep and stress', win: '7 days', none: ['No answers this week', 'The averages start with the first answer.'] });
        var row = function (label, v, top, text, warn, none) {
          return '<span class="ov-ss"><span class="ov-ss-k">' + label + '</span>' + (none ? '<span class="ov-ss-none">' + esc(none) + '</span>' :
            '<span class="ov-rk-t"><i class="' + (warn ? 't-warn' : 't-ink') + '" style="--w:' + Math.max(0, Math.min(1, v / top)).toFixed(3) + '"></i></span><span class="ov-rk-v">' + esc(text) + '</span>') + '</span>';
        };
        var sl = S.sleep, st = S.stress, hrs = sl && sl.unit === 'h';
        var pic = '<span class="ov-sss">' + row('Sleep', sl ? sl.avg : 0, hrs ? 10 : 10, sl ? sl.avg + (hrs ? ' h' : '/10') : '', sl && (hrs ? sl.avg < 7 : sl.avg <= 5), S.asked.sleep ? (sl ? '' : 'No answers') : 'Not asked') +
          row('Stress', st ? st.avg : 0, 10, st ? st.avg + '/10' : '', st && st.avg >= 6, S.asked.stress ? (st ? '' : 'No answers') : 'Not asked') + '</span>';
        var f = S.flagged.length;
        return bandTile({ k: 'sleep', title: 'Sleep and stress', win: '7 days', go: 'data-golist="need"', num: String(f), unit: f === 1 ? 'lifter flagged' : 'lifters flagged',
          sub: hrs ? 'Under 6 h sleep or stress 7+' : 'Sleep 3/10 or less, or stress 7+', pic: pic,
          foot: f ? '<span class="ov-bt-lab k-low">Flagged:</span> ' + bandNames(S.flagged) : 'Nobody flagged',
          aria: 'Sleep and stress this week: ' + (sl ? 'sleep averages ' + sl.avg + (hrs ? ' hours' : ' of 10') + ' (' + plural(sl.n, 'lifter') + ')' : 'no sleep answers') + ', ' + (st ? 'stress ' + st.avg + ' of 10' : 'stress not asked') + '. ' + plural(f, 'lifter') + ' flagged. Show who needs you' });
      } },
    { id: 'week', group: 'Training', title: 'Done vs due by day', what: 'Sessions done of those due so far this week, a column a day',
      draw: function (C) { var W = C.week(); return W ? bandWeekHtml(W) : ''; } },
    { id: 'attendance', group: 'Training', title: 'Lowest attendance', what: 'The five who trained least of what was planned, the last 4 weeks',
      draw: function (C) {
        var A = C.attendance();
        if (!A.planned) return bandTile({ k: 'attendance', title: 'Attendance', win: '4 weeks', none: ['No blocks running', 'Each lifter’s sessions against their plan land here.'] });
        var low = A.list.slice(0, 5);
        return bandTile({ k: 'attendance', title: 'Attendance', win: '4 weeks', go: 'data-golist="need"', num: A.pct + '%', unit: 'trained', sub: A.done + ' of ' + A.planned + ' planned sessions',
          pic: bandRank(low.map(function (x) { return { r: x.r, f: x.pct / 100, tone: x.pct < 75 ? 'warn' : 'ok', text: x.pct + '%' }; }), 5),
          foot: '<span class="ov-bt-lab">Lowest:</span> ' + bandNames(low.filter(function (x) { return x.pct < 100; }).length ? low.filter(function (x) { return x.pct < 100; }) : low),
          aria: 'Attendance over the 4 weeks before this one: ' + A.done + ' of ' + A.planned + ' planned sessions trained (' + A.pct + '%). Lowest: ' + low.map(function (x) { return first(x.r.athlete.name) + ' ' + x.pct + '%'; }).join(', ') + '. Show who needs you' });
      } },
    { id: 'sets', group: 'Training', title: 'Sets this week vs last', what: 'Hard sets (RPE 7 or more) per lift, against last week by the same day',
      draw: function (C) {
        var S = C.sets();
        if (!S.total && !S.totalBefore) return bandTile({ k: 'sets', title: 'Hard sets', win: 'This week', none: ['No hard sets logged', 'Sets at RPE 7 or more land here, against last week.'] });
        var max = Math.max(1, Math.max.apply(null, LIFTS.map(function (L) { return Math.max(S.now[L], S.before[L]); })));
        var day = localDate(addDays(mondayOf(C.t), S.day), { weekday: 'long' });
        var pic = '<span class="ov-sets">' + LIFTS.map(function (L) {
          return '<span class="ov-st"><span class="ov-st-k" data-lift="' + L + '">' + LIFT[L] + '</span><span class="ov-st-b">' + (S.now[L] ? '<i class="is-now" data-lift="' + L + '" style="--w:' + (S.now[L] / max).toFixed(3) + '"></i>' : '<i class="is-zero"></i>') + (S.before[L] ? '<i class="is-was" style="--w:' + (S.before[L] / max).toFixed(3) + '"></i>' : '<i class="is-zero"></i>') + '</span><span class="ov-rk-v">' + S.now[L] + ' · ' + S.before[L] + '</span></span>';
        }).join('') + '</span>';
        var diff = S.total - S.totalBefore;
        return bandTile({ k: 'sets', title: 'Hard sets', win: 'This week', num: String(S.total), unit: 'at RPE 7+ so far', sub: 'Last week by ' + day + ': ' + S.totalBefore, pic: pic,
          foot: '<span class="ov-bt-lab">Grey:</span> last week',
          aria: S.total + ' hard sets this week so far against ' + S.totalBefore + ' last week by ' + day + '. ' + LIFTS.map(function (L) { return LIFT[L] + ' ' + S.now[L] + ' against ' + S.before[L]; }).join(', ') + (diff ? '' : '') });
      } },
    { id: 'missed', group: 'Training', title: 'Missed in a row', what: 'Who skipped two or more planned sessions in a row',
      draw: function (C) {
        var R = C.missed().list, max = Math.max(4, Math.max.apply(null, R.map(function (x) { return x.n; }).concat([0])));
        return bandTile({ k: 'missed', title: 'Missed in a row', win: '4 weeks', go: 'data-golist="need"', num: String(R.length), unit: R.length === 1 ? 'lifter' : 'lifters', sub: '2 or more planned in a row',
          pic: R.length ? bandRank(R.map(function (x) { return { r: x.r, f: x.n / max, tone: 'warn', text: x.n + ' in a row' }; }), 4) : bandAllClear('Nobody has missed two in a row'),
          foot: R.length ? '<span class="ov-bt-lab k-low">Missed:</span> ' + bandNames(R) : 'Nobody',
          aria: plural(R.length, 'lifter') + ' missed two or more planned sessions in a row' + (R.length ? ': ' + R.map(function (x) { return first(x.r.athlete.name) + ' ' + x.n; }).join(', ') : '') + '. Planned days are the ones pinned to a date or the weekday they usually train. Show who needs you' });
      } },
    { id: 'prs', group: 'Strength', title: 'PRs this month', what: 'How many PRs this month, by lift, and the latest',
      draw: function (C) {
        var P = C.prs(), month = localDate(P.month, { month: 'long' });
        if (!P.n) return bandTile({ k: 'prs', title: 'PRs', win: month, none: ['No PRs yet this month', 'Each PR on squat, bench or deadlift counts here.'] });
        var L = P.latest;
        return bandTile({ k: 'prs', title: 'PRs', win: month, go: 'data-golist="wins"', num: String(P.n), unit: P.n === 1 ? 'PR' : 'PRs', sub: 'By ' + plural(P.lifters, 'lifter') + ', one a lift a day',
          pic: bandBar(LIFTS.map(function (k) { return { k: k, n: P.by[k], word: k }; })),
          // a long first name gives way, never the lift (desk audit #11): "Latest: Aleksan…, squat 177.5 × 5"
          foot: '<span class="ov-keep-f"><span class="ov-bt-lab">Latest:</span><button type="button" class="ov-nb' + (first(L.r.athlete.name).length <= 4 ? ' is-short' : '') + '" data-dd-open="' + esc(L.r.athlete.id) + '" title="' + esc(L.r.athlete.name) + '">' + esc(first(L.r.athlete.name)) + '</button><span class="ov-keep">, <span data-lift="' + L.lift + '">' + esc(LIFT[L.lift].toLowerCase()) + '</span> ' + esc(wt(L.weight) + (L.reps ? ' × ' + L.reps : '')) + '</span></span>',
          aria: P.n + ' PRs this month by ' + plural(P.lifters, 'lifter') + ': squat ' + P.by.squat + ', bench ' + P.by.bench + ', deadlift ' + P.by.deadlift + '. Latest: ' + L.r.athlete.name + ', ' + LIFT[L.lift] + ' ' + wt(L.weight) + ' ' + unit() + '. Show the wins on Lifters' });
      } },
    { id: 'stalled', group: 'Strength', title: 'Stalled', what: 'Whose total e1RM hasn’t risen in 4 weeks or more',
      draw: function (C) {
        var S = C.stalled();
        if (!S.n) return bandTile({ k: 'stalled', title: 'Stalled', win: '4 weeks +', none: ['Not enough weeks yet', 'Each lifter needs 5 weeks of logs on all three lifts.'] });
        var max = Math.max(8, Math.max.apply(null, S.list.map(function (x) { return x.weeks; }).concat([0])));
        return bandTile({ k: 'stalled', title: 'Stalled', win: '4 weeks +', go: 'data-golist="need"', num: String(S.list.length), unit: 'of ' + S.n + ' stalled', sub: 'Total flat 4 weeks or more',
          pic: S.list.length ? bandRank(S.list.map(function (x) { return { r: x.r, f: x.weeks / max, tone: 'warn', text: x.weeks + ' weeks' }; }), 4) : bandAllClear('Every total rose in the last 4 weeks'),
          foot: S.list.length ? '<span class="ov-bt-lab k-low">Stalled:</span> ' + bandNames(S.list) : 'Nobody stalled',
          aria: S.list.length + ' of ' + S.n + ' lifters with no rise in total e1RM for 4 weeks or more' + (S.list.length ? ': ' + S.list.map(function (x) { return first(x.r.athlete.name) + ' ' + x.weeks + ' weeks'; }).join(', ') : '') + '. Show who needs you' });
      } },
    { id: 'updown', group: 'Strength', title: 'Who is up or down', what: 'Each lifter’s 4-week e1RM change as a dot, and each lift',
      draw: function (C) { return bandStrengthHtml(C.updown()); } },
    { id: 'effort', group: 'Strength', title: 'Effort vs written', what: 'Sets easier, as written or harder than the RPE you wrote, 7 days',
      draw: function (C) { return bandEffortHtml(C.effort()); } },
    { id: 'waiting', group: 'Work and meets', title: 'Waiting on you', what: 'Messages, session notes and form checks you owe an answer, and the oldest',
      draw: function (C) {
        var Wt = C.waiting();
        var words = { message: 'message', note: 'note', formcheck: 'form check' };
        var age = Wt.oldest ? (Wt.oldest.hours >= 48 ? Math.round(Wt.oldest.hours / 24) + ' days' : Wt.oldest.hours >= 24 ? '1 day' : Wt.oldest.hours ? Wt.oldest.hours + ' h' : 'today') : '';
        return bandTile({ k: 'waiting', title: 'Waiting on you', win: 'Now', go: 'data-tab="answer"', num: String(Wt.total), unit: Wt.total === 1 ? 'answer owed' : 'answers owed', sub: Wt.total ? 'Oldest: ' + first(Wt.oldest.r.athlete.name) + ', ' + age : 'Nothing waiting',
          pic: Wt.total ? bandBar(Wt.parts.map(function (p) { return { k: 'w-' + p.k, n: p.n, word: words[p.k] + (p.n === 1 ? '' : 's') }; })) : bandAllClear('All answered'),
          foot: Wt.total ? '<span class="ov-bt-lab">Owed:</span> ' + bandNames(Wt.who) : 'Nobody waiting',
          aria: Wt.total + ' answers owed: ' + Wt.parts.map(function (p) { return p.n + ' ' + words[p.k]; }).join(', ') + (Wt.oldest ? '. Oldest ' + age + ', ' + Wt.oldest.r.athlete.name : '') + '. Show them in Needs you' });
      } },
    { id: 'ending', group: 'Work and meets', title: 'Programs running out', what: 'Blocks that end in the next 7 days, soonest first',
      draw: function (C) {
        var E = C.ending().list;
        return bandTile({ k: 'ending', title: 'Running out', win: '7 days', go: 'data-golist="need"', num: String(E.length), unit: E.length === 1 ? 'block ends' : 'blocks end', sub: 'Next block to write',
          pic: E.length ? bandRank(E.map(function (x) { return { r: x.r, f: (7 - x.days) / 7, tone: x.days <= 2 ? 'warn' : 'ink', text: x.days <= 0 ? 'today' : 'in ' + daysWord(x.days) }; }), 4) : bandAllClear('No block ends this week'),
          foot: E.length ? '<span class="ov-bt-lab">Write for:</span> ' + bandNames(E) : 'Nothing to write yet',
          aria: plural(E.length, 'block') + ' ending in the next 7 days' + (E.length ? ': ' + E.map(function (x) { return first(x.r.athlete.name) + ' ' + (x.days <= 0 ? 'today' : 'in ' + daysWord(x.days)); }).join(', ') : '') + '. Show who needs you' });
      } },
    { id: 'meets', group: 'Work and meets', title: 'Meets timeline', what: 'Every meet in the next 8 weeks on one line, the next one named',
      draw: function (C) { return bandMeetsHtml(C.meets()); } },
    { id: 'meetready', group: 'Work and meets', title: 'Meet readiness', what: 'Each lifter with a meet coming: their estimated total against their goal total',
      draw: function (C) {
        var R = C.meetready();
        if (!R.n) return bandTile({ k: 'meetready', title: 'Meet readiness', win: '12 weeks', none: [R.noGoal.length ? plural(R.noGoal.length, 'lifter') + ' with a meet, no goal total' : 'No meets in 12 weeks', R.noGoal.length ? 'Set a goal total on their page to see how close they are.' : 'Plan a meet and set a goal total on a lifter’s page.'] });
        return bandTile({ k: 'meetready', title: 'Meet readiness', win: '12 weeks', go: 'data-golist="meet"', num: String(R.atGoal), unit: 'of ' + R.n + ' at their goal', sub: R.noGoal.length ? R.noGoal.length + ' more with a meet, no goal' : 'Estimated total against goal',
          pic: bandRank(R.list.map(function (x) { return { r: x.r, f: Math.min(1, x.now / x.goal), tone: x.now >= x.goal ? 'ok' : 'ink', text: Math.round(kgShow(x.now)) + ' / ' + Math.round(kgShow(x.goal)) }; }), 4),
          foot: '<span class="ov-bt-lab">Furthest:</span> ' + bandNames(R.list),
          aria: R.atGoal + ' of ' + R.n + ' lifters with a meet in 12 weeks are at their goal total: ' + R.list.map(function (x) { return first(x.r.athlete.name) + ' ' + Math.round(kgShow(x.now)) + ' of ' + Math.round(kgShow(x.goal)) + ' ' + unit(); }).join(', ') + '. Show them on Lifters' });
      } }
  ];
  function r1n(v) { return Math.round(Number(v) * 10) / 10; }
  function bandTileById(id) { for (var i = 0; i < BAND_TILES.length; i++) if (BAND_TILES[i].id === id) return BAND_TILES[i]; return null; }
  // The coach's choice: on this browser, per coach (the demo has its own). Unknown ids drop; 1 to 10 kept.
  function bandKey() { var me = typeof _dkUser === 'function' ? _dkUser() : null; return 'powa-ov-tiles:' + (window._demoMode ? 'demo' : (me && me.id) || 'x'); }
  function bandCleanList(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (id) { if (typeof id === 'string' && bandTileById(id) && !seen[id] && out.length < BAND_MAX) { seen[id] = 1; out.push(id); } });
    return out.length ? out : BAND_DEFAULT.slice();
  }
  function bandChosen() { var v = null; try { v = JSON.parse(localStorage.getItem(bandKey()) || 'null'); } catch (e) { v = null; } return bandCleanList(v); }
  function bandSave(list) { try { if (!list) localStorage.removeItem(bandKey()); else localStorage.setItem(bandKey(), JSON.stringify(bandCleanList(list))); } catch (e) {} }
  function ovBandHtml(C) {
    if (!C) return '';
    var ids = bandChosen(), n = ids.length;
    var tiles = ids.map(function (id) { var T = bandTileById(id); return T ? T.draw(C).replace('<div class="ov-bt ', '<div data-tile="' + id + '" class="ov-bt ') : ''; }).join('');
    return '<div class="ov-band ov-card n-' + n + '" style="--cols:' + Math.min(5, n) + '" role="region" aria-label="Your team at a glance">' + tiles + '</div>';
  }
  // Customise: every tile by group, a line on what it answers, a switch; the ones on, in their order, first (up and down,
  // or drag). 1 to 10. Each change shows on the band behind at once and is kept on this browser.
  function bandOpenChooser(host, opener) {
    var old = document.querySelector('.ov-veil');
    if (old) old.remove();
    var C = host && host._ovC;
    var veil = node('div', { class: 'ov-veil' });
    var box = node('div', { class: 'ov-chooser', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ovChH' });
    veil.appendChild(box);
    var paint = function (focusSel) {
      var on = bandChosen(), isOn = {}; on.forEach(function (id) { isOn[id] = 1; });
      var line = function (T, i) {
        var need = T.need && C ? T.need(C) : '';
        var chosen = !!isOn[T.id], full = !chosen && on.length >= BAND_MAX, last = chosen && on.length <= 1;
        return '<li class="ov-ch' + (chosen ? ' is-on' : '') + '" data-id="' + T.id + '"' + (chosen ? ' draggable="true"' : '') + '>' +
          (chosen ? '<span class="ov-ch-grip" aria-hidden="true">' + ic('blocks', 2) + '</span>' : '') +
          '<label class="ov-ch-l"><input type="checkbox" class="ov-ch-sw" data-ch="toggle" data-id="' + T.id + '"' + (chosen ? ' checked' : '') + (full || last ? ' disabled' : '') + ' aria-describedby="ovChW-' + T.id + '">' +
          '<span class="ov-ch-w"><b>' + esc(T.title) + '</b><span id="ovChW-' + T.id + '">' + esc(T.what) + (need ? '. <em>' + esc(need) + '</em>' : '') + '</span></span></label>' +
          (chosen ? '<span class="ov-ch-mv"><button type="button" class="ov-ch-b" data-ch="up" data-id="' + T.id + '" aria-label="' + esc('Move ' + T.title + ' left') + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button type="button" class="ov-ch-b" data-ch="down" data-id="' + T.id + '" aria-label="' + esc('Move ' + T.title + ' right') + '"' + (i === on.length - 1 ? ' disabled' : '') + '>↓</button></span>' : '') + '</li>';
      };
      var mine = '<ol class="ov-ch-list is-on" aria-label="On the band, in order">' + on.map(function (id, i) { return line(bandTileById(id), i); }).join('') + '</ol>';
      var rest = BAND_GROUPS.map(function (g) {
        var ts = BAND_TILES.filter(function (T) { return T.group === g && !isOn[T.id]; });
        return ts.length ? '<h3 class="ov-ch-g">' + esc(g) + '</h3>' + (on.length >= BAND_MAX && g === BAND_GROUPS.filter(function (g2) { return BAND_TILES.some(function (T) { return T.group === g2 && !isOn[T.id]; }); })[0] ? '<p class="ov-ch-full">Ten are on. Switch one off to add another.</p>' : '') + '<ul class="ov-ch-list">' + ts.map(function (T) { return line(T, -1); }).join('') + '</ul>' : '';
      }).join('');
      box.innerHTML = '<div class="ov-ch-head"><h2 id="ovChH">Customise the band</h2><p>Pick 1 to 10. Five fit a row, more wrap to a second. Kept on this browser.</p></div>' +
        '<div class="ov-ch-body"><h3 class="ov-ch-g">On the band · ' + on.length + ' of ' + BAND_MAX + '</h3>' + mine + rest + '</div>' +
        '<div class="ov-ch-foot"><button type="button" class="dk-btn ov-sbtn" data-ch="reset">Reset to default</button><button type="button" class="dk-btn ov-sbtn" data-ch="done">Done</button></div>';
      var f = focusSel ? box.querySelector(focusSel) : null;
      if (f && !f.disabled) f.focus(); else if (focusSel) { var any = box.querySelector('[data-ch="done"]'); if (any) any.focus(); }
    };
    var apply = function (list, focusSel) { bandSave(list); if (host && host._clToday) renderToday(host, { reuse: true }); paint(focusSel); };
    var close = function () { veil.remove(); document.removeEventListener('keydown', onKey, true); var o = opener && document.contains(opener) ? opener : document.querySelector('[data-ov="customise"]'); if (o) o.focus(); };
    var onKey = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') {
        var f = [].slice.call(box.querySelectorAll('button:not([disabled]), input:not([disabled])'));
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    box.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || t.getAttribute('data-ch') !== 'toggle') return;
      var id = t.getAttribute('data-id'), on = bandChosen();
      if (t.checked) { if (on.length < BAND_MAX && on.indexOf(id) < 0) on.push(id); }
      else if (on.length > 1) on = on.filter(function (x) { return x !== id; });
      apply(on, '.ov-ch-sw[data-id="' + id + '"]');
    });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ch]');
      if (!b || b.tagName === 'INPUT') return;
      var k = b.getAttribute('data-ch'), id = b.getAttribute('data-id'), on = bandChosen(), i = on.indexOf(id);
      if (k === 'done') { close(); return; }
      if (k === 'reset') { apply(null, '[data-ch="reset"]'); return; }
      if ((k === 'up' && i > 0) || (k === 'down' && i >= 0 && i < on.length - 1)) {
        var j = k === 'up' ? i - 1 : i + 1; on.splice(j, 0, on.splice(i, 1)[0]);
        apply(on, '.ov-ch-b[data-ch="' + k + '"][data-id="' + id + '"]');
      }
    });
    veil.addEventListener('mousedown', function (e) { if (e.target === veil) close(); });
    // Drag a tile that is on to a new place among the ones on.
    var dragId = null;
    box.addEventListener('dragstart', function (e) { var li = e.target.closest && e.target.closest('.ov-ch.is-on'); if (!li) return; dragId = li.getAttribute('data-id'); li.classList.add('is-drag'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
    box.addEventListener('dragover', function (e) { if (dragId && e.target.closest && e.target.closest('.ov-ch.is-on')) e.preventDefault(); });
    box.addEventListener('drop', function (e) {
      var li = e.target.closest && e.target.closest('.ov-ch.is-on');
      if (!dragId || !li) return;
      e.preventDefault();
      var on = bandChosen(), from = on.indexOf(dragId), to = on.indexOf(li.getAttribute('data-id'));
      if (from >= 0 && to >= 0 && from !== to) { on.splice(to, 0, on.splice(from, 1)[0]); apply(on); }
      dragId = null;
    });
    box.addEventListener('dragend', function () { dragId = null; var d = box.querySelector('.is-drag'); if (d) d.classList.remove('is-drag'); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil);
    paint('.ov-ch-sw');
  }
  // The business line: what the packages bring in, who's overdue, who wants in, the seats (lifters and unused invites,
  // said apart so "21 of 25 seats" and "20 lifters" never read as two different rosters).
  function ovBiz(X, n) {
    var inv = 0;
    try { var me = typeof _dkUser === 'function' ? _dkUser() : null; if (me && typeof getPendingInviteCount === 'function') inv = getPendingInviteCount(me.id); } catch (e) { inv = 0; }
    return (X.biz || []).map(function (p) { return p.key === 'seats' && inv > 0 ? { key: p.key, text: p.text + ' (' + plural(n, 'lifter') + ', ' + plural(inv, 'invite') + ')' } : p; });
  }
  function renderToday(host, opts) {
    var M = model({ reuse: !!(opts && opts.reuse) });
    var firstPaint = !host._clToday;
    host._clToday = true;
    host.classList.remove('is-setup');
    var X = teamModel(M);
    X.doFirst = [];
    // The day's desk (desk-day.js): Training today, This week, Wins, Check-ins, the form checks waiting. The laptop only.
    var D = null;
    if (window.DeskDay && isDeskNow()) { try { D = DeskDay.todayData(M.rows); } catch (e) { console.warn('DeskDay', e); D = null; } }
    X.D = D;
    var total = M.jobs.length, pct = total ? Math.round(M.done / total * 100) : 0;
    var rz = function (i) { return firstPaint ? ' rise" style="--i:' + i : ''; };
    var date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    // Past three lifters the band sits on top (the five numbers, said once); one to three keep a line per lifter below.
    var B = M.rows.length > 3 && D && window.DeskDay && DeskDay.bandStrength ? bandCtx(M, X) : null;
    host._ovC = B;
    var ends = B ? (window.CoachReportUI ? CoachReportUI.entryHtml() : '') + (window.WeeklyNote ? WeeklyNote.todayEntryHtml(M.rows) : '') +
      '<button type="button" class="cl-quiet ov-cust" data-ov="customise" aria-haspopup="dialog">Customise</button>' : '';
    var html = '<div class="ch-home cl-root cl-today ov' + (B ? ' has-band' : '') + '">' +
      '<header class="cl-thead ov-head' + rz(0) + '"><div><h1 class="cl-h1x">Overview</h1><p class="cl-sub">' + esc(date) + ' · ' + plural(M.rows.length, 'lifter') + (M.live.length ? ' · <b class="t-live">' + M.live.length + ' lifting now</b>' : '') + (D ? DeskDay.formChecksBit(D.fc) : '') + (window.ClientsUI ? ClientsUI.todayBit() : '') + '</p></div>' +
        (total || ends ? '<div class="ov-head-end">' + (total ? '<div class="cl-prog ov-prog"><span><b>' + (total - M.done) + '</b> to do this week' + (M.done ? ' · <b>' + M.done + '</b> done' : '') + '</span>' + (M.done ? '<span class="cl-pbar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' : '') + '</div>' : '') +
          (ends ? '<div class="ov-ends">' + ends + '</div>' : '') + '</div>' : '') + '</header>';
    if (B) html += '<div class="ov-bandw' + rz(1) + '">' + ovBandHtml(B) + '</div>';
    html += '<div class="ov-top"><div class="ov-col ov-need cl-yl' + rz(1) + '" id="clYourList" aria-labelledby="ovNeedH">' + yourListHtml(M) + '</div>' +
      '<aside class="ov-col ov-aside' + rz(2) + '" aria-label="Today">' + ovSideHtml(M, D) + '</aside></div>';
    html += PN_SPOT;
    if (!B) html += '<div class="cl-pweek cl-team ov-team' + rz(3) + '">' + ovTeamHtml(M, X) + '</div>';
    if (D) html += '<div class="dd-day ov-below' + rz(4) + '">' + DeskDay.agendaHtml(D.ag) + DeskDay.winsHtml(D.wins, { sent: DeskDay.sent() }) + '</div>';
    if (M.rows.length > 3) html += '<div class="ov-season' + rz(4) + '">' + seasonCardHtml(X.season, M.rows.length, X.T.meets) + '</div>';
    html += bizHtml(ovBiz(X, M.rows.length));
    html += '</div>';
    host.innerHTML = html;
    placeNotify(host, M.rows.length);
    host._clM = M; host._clRest = M.open; host._ddT = D; host._ddWins = D ? D.wins : null;
    if (!host._clWired) { host._clWired = true; wire(host, { today: true }); }
    paint(host);
    host.querySelectorAll('.rise').forEach(function (n) { n.addEventListener('animationend', function () { n.classList.remove('rise'); }, { once: true }); });
    return true;
  }

  /* =====================================================================================
     LIFTERS (laptop, 9 Dec: the website's coach desk is the spec, coach-preview/desk/lifters.html). One window:
       the toolbar   ‹ n of N ›, List | Table | Calendar; on the right the open lifter's Contact, Message and the screen's
                     one crimson (their fix). Scrolled down the page, the lifter's name sits in it.
       the list      never hides: the view's name and count as a menu (Everyone, Need you, Meet ≤ 8 wk, Pain, Quiet 7d+,
                     New this month, Wins), Add a lifter, the search; the lanes (Need you, Peaking, On plan, Quiet) fold
                     to a line; a row is the face, the name, the total e1RM, the reason in its kind's colour and the
                     4-week change (inside a view, the view's own number). Program and Message on the row under the
                     pointer and the open one. New lifters' row, a view's picture and several picked keep their places.
       the page      the face and the name, three facts (the block, the bodyweight against the class, the meet), then
                     Overview · Training · Progress · Meets · Notes. Flat sections on hairlines, no card in a card.
       the table     everyone compared, one row each (Table), a click opens them in the list.
     A coach with nobody yet gets the first-run: the steps, the one crimson (add a lifter) and a faded Example of the list
     and a page beside it, labelled as one. Everything comes from the rows the desk already reads (desk.js dkRowsFresh).
     ===================================================================================== */
  // Today's list tabs (a count in each, roving focus: the chosen tab takes Tab, the arrows move along the row).
  function tabBtn(key, label, count, on, extra) {
    return '<button type="button" class="cl-tab' + (on ? ' on' : '') + (extra ? ' is-extra' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" data-tab="' + esc(key || '') + '"' +
      (extra ? ' aria-label="' + esc(label + ', ' + count + '. Clear it') + '"' : '') + '><span>' + esc(label) + '</span><em>' + count + '</em>' + (extra ? ic('x', 2.2) : '') + '</button>';
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  var LF_MODE_KEY = 'powa-lifters-mode', LF_FOLD_KEY = 'powa-lifters-fold';
  var LF_TABS = [['overview', 'Overview'], ['training', 'Training'], ['progress', 'Progress'], ['meets', 'Meets'], ['notes', 'Notes']];
  var LF_IC = {
    left: '<path d="m15 6-6 6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    add: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 19.5a6.5 6.5 0 0 1 11.6-4"/><path d="M18.5 13.5v6M15.5 16.5h6"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.8 16a2.9 2.9 0 0 1 5.4 0M14 10h4M14 13.5h3"/>',
    prog: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 9.5h16M9.5 9.5V20"/>',
    msg: IC.msg,
    more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>'
  };
  function lfIc(k, w) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (LF_IC[k] || IC[k] || '') + '</svg>'; }
  function lfMode() { if (!S.mode) S.mode = lsGet(LF_MODE_KEY) === 'table' ? 'table' : 'list'; return S.mode; }
  function lfFold() { if (!S.fold) { try { S.fold = JSON.parse(lsGet(LF_FOLD_KEY) || '{}') || {}; } catch (e) { S.fold = {}; } } return S.fold; }
  function views() {
    var list = typeof DESK_VIEWS !== 'undefined' ? DESK_VIEWS : [{ key: 'need', label: 'Needs you' }, { key: 'meet', label: 'Meet soon' }, { key: 'pain', label: 'Pain' }, { key: 'quiet', label: 'Quiet' }, { key: 'new', label: 'New this month' }, { key: 'wins', label: 'Wins' }];
    return [{ key: null, label: 'Everyone' }].concat(list);
  }
  function viewLabel(key) { var v = views().filter(function (x) { return (x.key || null) === (key || null); })[0]; return v ? v.label : 'Everyone'; }
  // The colour of a row's reason (and the Also line's words): its kind, one colour a row at most.
  var LF_KIND = { pain: 'pain', bw: 'bw', meet: 'meet', warn: 'warn', msg: 'msg' };
  function lfKind(it) { return it ? LF_KIND[jobText(it).tone] || '' : ''; }
  function kg0(v) { return Math.round(kgShow(v)); }
  function signed(v, u) { var x = Math.round(kgShow(v) * 10) / 10; return (x > 0 ? '+' : x < 0 ? '−' : '') + num(Math.abs(x)) + (u ? ' ' + u : ''); }
  function totalOf(r) { var v = r.total && r.total.values && r.total.values.length ? r.total.values[r.total.values.length - 1] : null; return Number(v) > 0 ? v : null; }
  // The rows the list shows, in its order: a folded lane keeps its line and drops its rows (J and K skip them).
  function orderOf(M) {
    var ids = [], F = lfFold();
    M.groups.forEach(function (g) { if (g.title && F[g.key]) return; g.rows.forEach(function (r) { ids.push(r.athlete.id); }); });
    return ids;
  }
  function inGroup(M, id) { for (var i = 0; i < M.groups.length; i++) if (M.groups[i].rows.some(function (r) { return r.athlete.id === id; })) return M.groups[i]; return null; }
  // The open lifter always shows: their lane unfolds.
  function unfoldFor(M, id) { var g = id ? inGroup(M, id) : null; if (g && g.title && lfFold()[g.key]) { delete S.fold[g.key]; lsSet(LF_FOLD_KEY, JSON.stringify(S.fold)); } }

  /* ---------- the toolbar ---------- */
  function lfTbHtml(M, r, P) {
    var rows = M.rows.length, mode = lfMode(), left = '', right = '';
    if (rows) {
      var i = r ? (S.order || []).indexOf(r.athlete.id) : -1, n = (S.order || []).length;
      if (mode === 'list') left += '<span class="lf-pos"><button type="button" class="lf-ib" data-lf="prev" aria-label="Previous lifter" data-tip="Previous lifter" data-kbd="K"' + (n < 2 ? ' disabled' : '') + '>' + lfIc('left', 2.2) + '</button>' +
        '<span class="lf-pos-n" aria-live="polite">' + (i >= 0 ? (i + 1) + ' of ' + n : n + (n === 1 ? ' lifter' : ' lifters')) + '</span>' +
        '<button type="button" class="lf-ib" data-lf="next" aria-label="Next lifter" data-tip="Next lifter" data-kbd="J"' + (n < 2 ? ' disabled' : '') + '>' + lfIc('right', 2.2) + '</button></span>';
      var cal = typeof dkSetRMode === 'function' && typeof dsPaintCalendar === 'function';
      left += '<span class="dk-seg lf-mode" role="radiogroup" aria-label="Show">' + [['list', 'List'], ['table', 'Table']].concat(cal ? [['cal', 'Calendar']] : []).map(function (x) {
        var on = x[0] === mode;
        return '<button type="button" class="dk-seg-btn' + (on ? ' on' : '') + '" role="radio" aria-checked="' + on + '" tabindex="' + (on ? '0' : '-1') + '" data-lf="' + x[0] + '"' + (x[0] === 'cal' ? ' data-tip="The season: every block and meet"' : x[0] === 'table' ? ' data-tip="Everyone compared" data-kbd="V"' : ' data-kbd="V"') + '>' + x[1] + '</button>';
      }).join('') + '</span>';
    }
    if (!rows) right = '<button type="button" class="dk-btn is-primary lf-b" data-lf="add">Add your first lifter…</button>';
    else if (mode === 'table') {
      var need = M.rows.filter(function (x) { return clLaneKey(x) === 'need'; }).length;
      if (need) right = '<button type="button" class="dk-btn is-primary lf-b" data-lf="goneed">Go through the ' + need + ' who need you</button>';
    } else if (r && P) {
      var a = r.athlete, nm = first(a.name);
      if (a.email || a.instagram) right += '<button type="button" class="dk-btn lf-b lf-ct" data-lf="contact" aria-haspopup="menu" aria-expanded="false" aria-label="Contact ' + esc(nm) + '" data-tip="Their email and Instagram">' + lfIc('card') + '<span>Contact ' + esc(nm) + '</span>' + lfIc('down', 2.2) + '</button>';
      if (P.fix && P.fix.k !== 'msg') right += '<button type="button" class="dk-btn lf-b" data-lf="msg" data-kbd="R">Message</button>';
      right += '<button type="button" class="dk-btn is-primary lf-b" data-lf="fix">' + esc(P.fix.label) + '</button>';
      // The page's ⋯ (WALK-05): what the old lifter bar's More held, Remove from roster last (support-kb points here).
      right += '<button type="button" class="lf-ib lf-more" data-lf="more" aria-haspopup="menu" aria-expanded="false" aria-label="' + esc('More for ' + a.name) + '" data-tip="More">' + lfIc('more', 2.4) + '</button>';
    }
    return '<div class="lf-tb" role="toolbar" aria-label="Lifters">' + '<div class="lf-tb-l">' + left + '</div>' +
      '<p class="lf-tb-name" aria-hidden="true">' + (r && mode === 'list' ? esc(r.athlete.name) : '') + '</p>' + '<div class="lf-tb-r">' + right + '</div></div>';
  }
  function paintTb(wrap) {
    var tb = wrap && wrap.querySelector('.lf-tb'); if (!tb) return;
    var pg = wrap.querySelector('#clPage'), r = pg && pg._r && lfMode() === 'list' ? pg._r : null;
    var had = document.activeElement && tb.contains(document.activeElement) ? document.activeElement.getAttribute('data-lf') : null;
    tb.outerHTML = lfTbHtml(wrap._clM || model({ reuse: true }), r, pg ? pg._P : null);
    if (had) { var b = wrap.querySelector('.lf-tb [data-lf="' + had + '"]'); if (b && !b.disabled) b.focus({ preventScroll: true }); }
  }

  /* ---------- the list ---------- */
  function lfHeadHtml(M) {
    var v = M.view, n = v ? (M.counts[v] != null ? M.counts[v] : M.inView.length) : M.rows.length, label = viewLabel(v);
    return '<div class="lf-lhw"><div class="lf-lh' + (label.length > 12 ? ' is-long' : '') + '"><h2 class="lf-lh-t"><button type="button" class="lf-v" data-lf="views" aria-haspopup="menu" aria-expanded="false" aria-label="' + esc(label + ', ' + n + '. Show another list') + '">' +
      '<span class="vt">' + esc(label) + '</span><span class="n">' + n + '</span>' + lfIc('down', 2.2) + '</button></h2>' +
      '<button type="button" class="lf-ib lf-add" data-lf="add" aria-label="Add a lifter" data-tip="Add a lifter">' + lfIc('add') + '</button></div>' +
      '<label class="dk-search lf-find">' + ic('search') + '<input class="cl-q" type="search" placeholder="Search lifters" aria-label="Search lifters" autocomplete="off" spellcheck="false" value="' + esc(S.q) + '"' + (M.rows.length ? '' : ' disabled') + '><kbd aria-hidden="true">/</kbd></label></div>';
  }
  // A row: the face, the name and the total on line one; the reason (its kind's colour) and the 4-week change under them.
  // In Meet, Pain and Quiet the number is the view's own (the countdown, the score, the days quiet).
  function lfRowHtml(r, M) {
    var a = r.athlete, top = clTopJob(r, M.jobs), vn = M.view ? clViewNumber(r, M.view) : null;
    var line = (M.view && clViewLine(r, M.view)) || clLine(r, top), kind = top ? lfKind(top) : '';
    // Inside a view the line is the view's answer, and so is its colour: the meet gold (over the class blue), pain, quiet plain.
    if (M.view === 'pain' && (r.reasons || []).some(function (x) { return x.type === 'pain'; })) kind = 'pain';
    else if (M.view === 'meet' && r.meet) kind = r.bw && r.bw.over > 0 ? 'bw' : 'meet';
    else if (M.view === 'quiet') kind = '';
    var sel = S.sel === a.id, picked = !!S.picked[a.id], picking = pickCount() > 0;
    var tv = '', nv = '';
    if (vn) tv = vn.tone === 'none' ? '' : '<span class="lf-tv" title="' + esc(vn.title) + '"><b>' + esc(vn.text) + '</b>' + (vn.unit ? '<i>' + esc(vn.unit) + '</i>' : '') + '</span>';
    else {
      var t = totalOf(r), d = r.total ? r.total.delta : null;
      if (t) tv = '<span class="lf-tv" title="Total e1RM"><b>' + kg0(t) + '</b><i>' + esc(unit()) + '</i></span>';
      if (t && d != null) { var dv = Math.round(kgShow(d)); nv = '<span class="lf-nv' + (dv < 0 ? ' down' : '') + '" title="' + esc((dv > 0 ? '+' : '') + dv + ' ' + unit() + ' of total e1RM in four weeks') + '">' + (dv > 0 ? '+' : dv < 0 ? '−' : '') + Math.abs(dv) + ' ' + esc(unit()) + '</span>'; }
    }
    return '<div class="cl-row lf-r' + (sel ? ' is-sel' : '') + (picked ? ' is-picked' : '') + '" data-id="' + esc(a.id) + '" role="option" aria-selected="' + sel + '"' + (picking ? ' aria-checked="' + picked + '"' : '') + ' tabindex="' + (sel ? '0' : '-1') + '" title="' + esc(a.name + ': ' + (vn ? vn.title + ' · ' : '') + line) + '">' +
      '<span class="cl-pick" aria-hidden="true">' + ic('check', 3) + '</span>' +
      '<span class="cl-face">' + avHtml(a) + '</span>' +
      '<span class="lf-nm">' + esc(a.name) + (r.live ? '<i class="cl-live" title="Training right now"></i>' : '') + '</span>' + tv +
      '<span class="lf-rs' + (kind ? ' k-' + kind : '') + '">' + esc(line) + '</span>' + nv +
      '<span class="lf-ra"><button type="button" class="lf-ib" data-lf="rprog" tabindex="-1" aria-label="' + esc('Open ' + first(a.name) + '’s program') + '" data-tip="Their program" data-kbd="P">' + lfIc('prog') + '</button>' +
      '<button type="button" class="lf-ib" data-lf="rmsg" tabindex="-1" aria-label="' + esc('Message ' + first(a.name)) + '" data-tip="Message" data-kbd="R">' + lfIc('msg') + '</button></span></div>';
  }
  function lfGroupsHtml(M) {
    if (!M.rows.length) return '<p class="lf-none">No lifters yet. Everyone you coach will be listed here, the ones who need you first.</p>' + exampleListHtml();
    if (!M.groups.length) {
      if (S.q) {
        var all = M.rows.filter(function (r) { return String(r.athlete.name).toLowerCase().indexOf(S.q.toLowerCase()) >= 0; }).length;
        return '<div class="lf-none"><p>Nobody called “' + esc(S.q) + '”' + (M.view ? ' in ' + esc(viewLabel(M.view)) : '') + '.</p>' + (M.view && all ? '<button type="button" class="dk-btn dk-btn-sm" data-tab="">Search everyone (' + all + ')</button>' : '<button type="button" class="dk-btn dk-btn-sm" data-lf="clearq">Clear the search</button>') + '</div>';
      }
      return '<div class="lf-none"><p>' + (M.view === 'pain' ? 'Nobody in pain.' : M.view === 'quiet' ? 'Nobody quiet for a week.' : M.view === 'meet' ? 'No meets in the next 8 weeks.' : M.view === 'need' ? 'Nobody needs you right now.' : 'Nobody here right now.') + '</p><button type="button" class="dk-btn dk-btn-sm" data-tab="">Show everyone</button></div>';
    }
    var F = lfFold();
    return M.groups.map(function (g) {
      var shut = !!(g.title && F[g.key]);
      var head = g.title ? '<button type="button" class="lf-gh" data-lf="fold" data-g="' + esc(g.key) + '" aria-expanded="' + !shut + '">' + esc(g.title) + ' <span class="n">' + g.rows.length + '</span>' + lfIc('down', 2.2) + '</button>' : '';
      return '<div class="cl-grp lf-g' + (shut ? ' is-shut' : '') + '" data-grp="' + esc(g.key) + '" role="group" aria-label="' + esc((g.title || viewLabel(M.view)) + ', ' + g.rows.length) + '">' + head +
        (shut ? '' : '<div class="cl-list">' + g.rows.map(function (r) { return lfRowHtml(r, M); }).join('') + '</div>') + '</div>';
    }).join('');
  }

  /* ---------- a view's picture, small, at the top of its list ---------- */
  /* Meet soon: the next 8 weeks, each face at its meet. Quiet: days since the last session. Pain: where it hurts and the
     score. Faces that would touch step up a tier; past two tiers they fold into "+n". */
  function trackHtml(o) {
    var W = 280, face = 26, marks = o.marks.slice().sort(function (a, b) { return a.x - b.x; });
    var placed = [], tiers = [-1e9, -1e9];
    marks.forEach(function (m) {
      var px = m.x * W, t = px - tiers[0] >= face + 2 ? 0 : px - tiers[1] >= face + 2 ? 1 : -1;
      if (t < 0) { var last = placed[placed.length - 1]; if (last) { last.more = (last.more || 0) + 1; last.title += ', ' + m.title; } return; }
      tiers[t] = px; placed.push({ m: m, t: t, title: m.title, more: 0 });
    });
    var ticks = (o.ticks || []).map(function (x) { return '<i class="cl-tk" style="--x:' + x.toFixed(4) + '"></i>'; }).join('');
    var zone = o.zone ? '<i class="cl-tz" style="--x0:' + o.zone[0].toFixed(4) + ';--x1:' + o.zone[1].toFixed(4) + '"></i>' : '';
    var faces = placed.map(function (p) {
      return '<button type="button" class="cl-tm t' + p.t + (o.tone ? ' is-' + o.tone : '') + '" style="--x:' + p.m.x.toFixed(4) + '" data-pick="' + esc(p.m.r.athlete.id) + '" title="' + esc(p.title) + '" aria-label="' + esc(p.title) + '">' +
        avHtml(p.m.r.athlete) + (p.more ? '<em>+' + p.more + '</em>' : '') + '</button>';
    }).join('');
    return '<div class="cl-trk' + (o.tone ? ' is-' + o.tone : '') + '"><div class="cl-trk-rail">' + zone + ticks + '</div>' + faces + '</div>' +
      '<div class="cl-trk-x">' + o.labels.map(function (l) { return '<span style="--x:' + l[0].toFixed(4) + '">' + esc(l[1]) + '</span>'; }).join('') + '</div>';
  }
  function viewPicHtml(M) {
    var v = M.view, rows = M.inView || [];
    if (!rows.length || (v !== 'meet' && v !== 'pain' && v !== 'quiet')) return '';
    var head, body, aria;
    if (v === 'meet') {
      var meets = {}; rows.forEach(function (r) { if (r.meet) meets[String(r.meet.meet.name || '').toLowerCase() + String(r.meet.meet.date || '')] = 1; });
      var nm = Object.keys(meets).length, first0 = rows.slice().sort(function (a, b) { return a.meet.days - b.meet.days; })[0];
      head = '<b>' + rows.length + '</b><span>with a meet in 8 weeks · ' + plural(nm, 'meet') + '</span>';
      body = trackHtml({ tone: 'meet', marks: rows.map(function (r) { return { x: Math.min(56, Math.max(0, r.meet.days)) / 56, r: r, title: r.athlete.name + ': ' + (r.meet.meet.name || 'Meet') + ', ' + daysText(r.meet.days) }; }),
        ticks: [1, 2, 3, 4, 5, 6, 7].map(function (w) { return w / 8; }), labels: [[0, 'Today'], [0.5, '4 weeks'], [1, '8 weeks']] });
      aria = rows.length + ' lifters with a meet in the next 8 weeks. Next: ' + (first0.meet.meet.name || 'Meet') + ' ' + daysText(first0.meet.days);
    } else if (v === 'pain') {
      var parts = rows.map(function (r) { var pb = painBits(r.status || {}); return { r: r, t: pb ? pb.part + (pb.sev != null ? ' ' + pb.sev + '/10' : '') : 'On the check-in' }; });
      head = '<b>' + rows.length + '</b><span>in pain</span>';
      body = '<div class="cl-pchips">' + parts.map(function (x) {
        return '<button type="button" class="cl-pchip" data-pick="' + esc(x.r.athlete.id) + '" title="' + esc(x.r.athlete.name + ': ' + x.t) + '"><span class="cl-face">' + avHtml(x.r.athlete) + '</span><span>' + esc(x.t) + '</span></button>';
      }).join('') + '</div>';
      aria = rows.length + ' in pain: ' + parts.map(function (x) { return first(x.r.athlete.name) + ', ' + x.t; }).join('; ');
    } else {
      var X = function (r) { var a = r.status.ago; return a == null ? 1 : Math.min(21, a) / 21 * 0.88; };
      head = '<b>' + rows.length + '</b><span>quiet a week or more</span>';
      body = trackHtml({ tone: 'quiet', marks: rows.map(function (r) { return { x: X(r), r: r, title: r.athlete.name + ': ' + (r.status.ago == null ? 'no sets logged yet' : 'last trained ' + plural(r.status.ago, 'day') + ' ago') }; }),
        zone: [7 / 21 * 0.88, 0.88], ticks: [7 / 21 * 0.88, 14 / 21 * 0.88, 0.88], labels: [[0, 'Today'], [7 / 21 * 0.88, '7 days'], [14 / 21 * 0.88, '14 days'], [1, 'Never']] });
      aria = rows.length + ' quiet for a week or more';
    }
    return '<div class="cl-vpic is-' + v + '" role="group" aria-label="' + esc(aria) + '"><p class="cl-vp-h">' + head + '</p>' + body + '</div>';
  }
  // New lifters on the laptop: one slim row at the top of the list ("2 new lifters waiting · Jonas, Mia ›"). One
  // application opens its sheet straight away (clients-ui.js openLead); more, or a join request, open them as a list
  // (coach.html newLiftersSheet). coach.html fillNewLifters draws it into .nl-slot, now and whenever the requests come in.
  function newLiftersRowHtml(reqs, apps) {
    reqs = reqs || []; apps = apps || [];
    var n = reqs.length + apps.length;
    if (!n) return '';
    var names = apps.map(function (a) { return a.name || 'Someone'; }).concat(reqs.map(function (q) { return q.athleteName || 'A lifter'; }));
    var faces = names.slice(0, 3).map(function (nm) { return avHtml({ name: nm }); }).join('');
    var what = !reqs.length ? plural(apps.length, 'new lifter') + ' waiting' : !apps.length ? plural(reqs.length, 'join request') : n + ' new lifters waiting';
    return '<button type="button" class="cl-newl" data-newl aria-label="' + esc(what + ': ' + names.join(', ') + '. Read them') + '">' +
      '<span class="cl-stack">' + faces + '</span><span class="cl-newl-t"><b>' + esc(what) + '</b><span> · ' + esc(namesList(names.map(first), 3)) + '</span></span>' + ic('chev', 2.2) + '</button>';
  }

  /* ---------- the lifter's page ---------- */
  // Their three facts, each a way to its tab: the block and the week, the bodyweight against the class, the meet.
  function factsHtml(r) {
    var st = r.status || {}, prog = st.program, w = st.week, out = [];
    out.push('<button type="button" class="lf-fact" data-ptab="training">' + (prog ? esc(clip(prog.name, 32)) + (w && w.total ? ', week ' + (w.idx + 1) + ' of ' + w.total : '') : 'No block yet') + '</button>');
    var bwKg = r.bw ? r.bw.bw : null, cls = r.bw ? r.bw.cls : (r.meet ? clsNum(r.meet.meet.weightClass) : null);
    if (bwKg == null) { var D0 = clBw((Store.get() || {}).bodyweight, r.athlete.id, todayIso(), 42); if (D0.length) bwKg = D0[D0.length - 1].kg; }
    if (bwKg != null) {
      var t = num(kgShow(bwKg)) + ' ' + unit();
      if (r.bw && r.bw.over > 0) t += ', ' + num(kgShow(r.bw.over)) + ' over the ' + clsText(cls) + ' ' + unit() + ' class';
      else if (cls) t += ' in the ' + clsText(cls) + ' ' + unit() + ' class';
      out.push('<button type="button" class="lf-fact' + (r.bw && r.bw.over > 0 ? ' is-warn' : '') + '" data-ptab="progress">' + esc(t) + '</button>');
    }
    if (r.meet && r.meet.days >= 0) {
      var d = r.meet.days, m = r.meet.meet || {};
      var when = d <= 0 ? 'today' : d === 1 ? 'tomorrow' : d < 21 ? 'in ' + d + ' days' : Math.round(d / 7) + ' weeks out';
      out.push('<button type="button" class="lf-fact" data-ptab="meets">' + esc(clip(m.name || 'Meet', 30) + ', ' + when) + '</button>');
    }
    return '<div class="lf-facts">' + out.join('') + '</div>';
  }
  var ALSO_WORD = { meet: 'Meet', meetday: 'Meet', weight: 'Bodyweight', offpace: 'Bodyweight', pain: 'Pain', message: 'Their words', note: 'Their words', formcheck: 'Video', first: 'First session',
    write: 'Block', unpub: 'Block', blockend: 'Block', blockdone: 'Block', noprogram: 'Block', busy: 'Week', checkin: 'Check-in', nocheckin: 'Check-in', readiness: 'Check-in',
    overshoot: 'Effort', drift: 'Effort', quiet: 'Training', never: 'Training', missed: 'Training', stalling: 'Strength' };
  // Needs you, flat: what it is, the two moves (the fix's crimson is the toolbar's), what it means, then the lifter's other
  // open jobs on one line (each runs its own fix).
  function needsHtml(r, M, top, fix, alt) {
    var aid = r.athlete.id;
    var jt = jobText(top.type === 'meetday' ? Object.assign({}, top, { forId: aid }) : top);
    var title = jt.title, meter = '';
    if (top.type === 'pain') {
      var pb = painBits(r.status || {});
      if (pb && pb.sev != null) meter = '<span class="cl-pmeter" role="img" aria-label="' + pb.sev + ' out of 10">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (i) { return '<i' + (i <= pb.sev ? ' class="on"' : '') + '></i>'; }).join('') + '</span>';
    }
    var busy = top.type === 'busy' ? (jt.note ? '<p class="lf-nd-q">“' + esc(clip(jt.note, 160)) + '”</p>' : '') + '<button type="button" class="lf-link" data-busy-keep>Keep the week as written</button>' : '';
    var others = M.jobs.filter(function (it) {
      return !it.done && it.key !== top.key && (it.r ? it.r.athlete.id === aid : (it.rows || []).some(function (x) { return x.athlete.id === aid; }));
    }).slice(0, 4);
    var also = others.length ? '<div class="lf-also"><span class="lf-also-k">Also</span>' + others.map(function (it) {
      var t = jobText(it.type === 'meetday' ? Object.assign({}, it, { forId: aid }) : it);
      return '<button type="button" class="lf-also-b" data-fix="' + esc(it.key) + '" title="' + esc(fixForJob(it).label) + '"><b>' + esc(ALSO_WORD[it.type] || 'Also') + ':</b> ' + esc(t.short || t.title) + '</button>';
    }).join('') + '</div>' : '';
    return '<div class="lf-sec lf-nd k-' + (lfKind(top) || 'plain') + '" aria-labelledby="lfNdT"><p class="lf-nd-k">Needs you</p>' +
      '<div class="lf-nd-g"><h2 class="lf-nd-t" id="lfNdT">' + esc(title) + '</h2>' + meter + '</div>' +
      '<div class="lf-nd-a"><button type="button" class="dk-btn lf-b" data-act="fix">' + esc(fix.label) + '</button><button type="button" class="dk-btn is-quiet lf-b" data-act="alt">' + esc(alt.label) + '</button></div>' +
      (jt.detail ? '<p class="lf-nd-m">' + detailHtml(jt) + '</p>' : '') + busy + also + '</div>';
  }
  // The meet's attempts on one line, inside three weeks of it and once any are set.
  function attLineHtml(r, D) {
    if (!r.meet || r.meet.days > 21 || r.meet.days < 0 || !window.DeskDay || !DeskDay.meetModel) return '';
    var MP = null; try { MP = DeskDay.meetModel(r, D); } catch (e) { MP = null; }
    if (!MP || !MP.set) return '';
    var d = r.meet.days;
    return '<div class="lf-sec lf-att" aria-label="Attempts"><p class="lf-att-t"><b>Attempts</b>' + esc(d <= 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days') + '</p><p class="lf-att-v">' + MP.lifts.map(function (L) {
      return '<span class="lf-lc ' + LIFT_CLS[L.lift] + '"><em>' + LIFT[L.lift] + '</em> <b>' + (L.att ? L.att.map(function (k) { return k != null ? esc(wt(k)) : '–'; }).join(' / ') : 'not set') + '</b></span>';
    }).join('') + '</p><button type="button" class="lf-link" data-ptab="meets">The meet plan</button></div>';
  }
  // Total and lifts: one section, the total's line beside it, the three lifts under a hairline.
  function strengthHtml(r, D, o) {
    var a = r.athlete, T = D.total, html = '';
    if (T) {
      var dTxt = T.delta != null ? signed(T.delta, unit()) + ' in 4 weeks' : '';
      var xs = T.pts.map(function (p) { return daysBetween(T.pts[0].week, p.week); });
      var line = { xs: xs, ys: T.pts.map(function (p) { return kgShow(p.value); }), color: 'var(--lf-hero)', area: true, dots: T.pts.map(function (p) { return !!p.pr; }), pad: { l: 4, r: 10, t: 14, b: 6 } };
      var flagX = T.meetDate ? daysBetween(T.pts[0].week, T.meetDate) : null;
      if (flagX != null && flagX > xs[xs.length - 1]) { line.flag = { x: flagX }; if (T.proj) line.proj = { x: flagX, y: kgShow(T.proj.value), label: 'about ' + Math.round(kgShow(T.proj.value)) }; }
      var ctx = []; if (T.best) ctx.push('Best ever'); if (T.lastMeet) ctx.push('Last meet ' + kg0(T.lastMeet.total) + ' ' + unit());
      html += '<div class="lf-hero"><div class="lf-hero-l"><p class="lf-k">e1RM total</p><p class="lf-hv">' + kg0(T.value) + '<span class="u">' + esc(unit()) + '</span></p>' +
        (dTxt ? '<p class="lf-hc' + (T.delta > 0.5 ? ' is-up' : T.delta < -0.5 ? ' is-down' : '') + '">' + esc(dTxt) + '</p>' : '') + (ctx.length ? '<p class="lf-hx">' + esc(ctx.join(' · ')) + '</p>' : '') + deskCareerBtn(a, { desk: true }) + '</div>' +
        '<div class="lf-hero-c"><p class="lf-cap">e1RM, the last 12 weeks' + (line.flag ? ' · ' + esc(clip(T.meetName, 22)) + ' ' + esc(dayMonth(T.meetDate)) : '') + '</p>' + viz('line', line, 104, 'lf-vz-hero') + '</div></div>';
    } else {
      html += '<div class="lf-hero is-empty"><div class="lf-hero-l"><p class="lf-k">e1RM total</p><p class="lf-hv">–</p><p class="lf-hx">Shows once squat, bench and deadlift are all logged.</p>' + deskCareerBtn(a, { desk: true }) + '</div></div>';
    }
    html += '<div class="lf-lifts">' + D.lifts.map(function (L) {
      var d = L.delta;
      var series = L.pts.length >= 2 ? viz('line', { xs: L.pts.map(function (p, i) { return i; }), ys: L.pts.map(function (p) { return kgShow(p.value); }), color: 'var(--lc)', area: true, small: true, pad: { l: 2, r: 5, t: 6, b: 3 } }, 34, 'lf-vz-lift') : '';
      var topTxt = L.top ? wt(L.top.weight) + ' × ' + (L.top.reps || '?') + (L.top.rpe != null && L.top.rpe !== '' ? ' @' + num(L.top.rpe) : '') + (L.top.date ? ', ' + whenText(L.top.date) : '') : '';
      // The headline is the working max with its source ("block max", "e1RM", "meet best"); when it isn't the
      // e1RM, the e1RM and its trend read under it, named, so the two numbers are never mistaken for each other.
      var M = L.wm, isE = !M || M.source === 'e1rm', head = M ? M.kg : L.e1;
      var trend = d != null ? esc(signed(d, unit())) + ' in 4 weeks' : 'No trend yet';
      return '<div class="lf-lift ' + LIFT_CLS[L.lift] + '"><p class="k">' + LIFT[L.lift] + (M ? ' <span class="lf-src" title="' + esc(M.label) + '">' + esc(M.short) + '</span>' : '') + '</p><p class="v">' + (head ? kg0(head) + '<span class="u">' + esc(unit()) + '</span>' : '–') + '</p>' +
        '<p class="c' + (d != null && d > 0.5 ? ' is-up' : d != null && d < -0.5 ? ' is-down' : '') + '">' + (!isE && L.e1 ? 'e1RM ' + kg0(L.e1) + ', ' : '') + trend + '</p>' +
        '<p class="s">' + (topTxt ? (L.pr ? '<b>PR</b> ' : 'Top set ') + esc(topTxt) : 'Not logged yet') + '</p>' + series + '</div>';
    }).join('') + '</div>';
    return '<div class="lf-sec lf-str" aria-label="Strength">' + html + '</div>';
  }
  // This week, effort, bodyweight: one row of three, each opens its tab.
  function tilesHtml(r, D) {
    var st = r.status || {}, se = st.sessions || {}, prog = st.program, out = [];
    if (prog && se.planned) {
      var left = Math.max(0, se.planned - (se.done || 0));
      out.push(['training', 'This week', '<b>' + (se.done || 0) + '</b><small>of ' + plural(se.planned, 'session') + '</small>', left ? plural(left, 'session') + ' to come' : 'Every session done', '']);
    } else out.push(['training', 'This week', '<b>–</b>', prog ? 'Nothing planned this week' : 'No block running', '']);
    if (D.effort.length) {
      var lastN = D.effort.slice(-6), avgR = Math.round(lastN.reduce(function (s, x) { return s + x.d; }, 0) / lastN.length * 2) / 2;
      out.push(['progress', 'Effort', Math.abs(avgR) < 0.5 ? '<b>On target</b>' : '<b>' + (avgR > 0 ? '+' : '−') + num(Math.abs(avgR)) + '</b><small>RPE</small>',
        Math.abs(avgR) < 0.5 ? 'Within 0.5 of what you wrote' : avgR > 0 ? 'Heavier than you wrote' : 'Easier than you wrote', avgR >= 0.5 ? 'is-warn' : '']);
    } else out.push(['progress', 'Effort', '<b>–</b>', 'No RPE logged yet', '']);
    if (D.bw.length) {
      var lastBw = D.bw[D.bw.length - 1], foot = '', warn = '';
      if (r.bw && r.meet) { if (r.bw.over > 0) { foot = num(kgShow(r.bw.over)) + ' ' + unit() + ' over, ' + daysText(r.meet.days); warn = 'is-warn'; } else foot = num(kgShow(-r.bw.over)) + ' ' + unit() + ' under, ' + daysText(r.meet.days); }
      else if (D.bw.length > 1) { var dd = Math.round((lastBw.kg - D.bw[0].kg) * 10) / 10; foot = signed(dd, unit()) + ' in ' + plural(Math.max(1, Math.round(daysBetween(D.bw[0].date, lastBw.date) / 7)), 'week'); }
      else foot = 'Weighed in ' + whenText(lastBw.date);
      out.push(['progress', 'Bodyweight', '<b>' + num(kgShow(lastBw.kg)) + '</b><small>' + esc(unit()) + '</small>', foot, warn]);
    } else out.push(['progress', 'Bodyweight', '<b>–</b>', 'No weigh-ins yet', '']);
    return '<div class="lf-sec lf-tiles" aria-label="This week">' + out.map(function (x) {
      return '<button type="button" class="lf-tile" data-ptab="' + x[0] + '"><span class="k">' + x[1] + '</span><span class="v">' + x[2] + '</span><span class="w' + (x[4] ? ' ' + x[4] : '') + '">' + esc(x[3]) + '</span></button>';
    }).join('') + '</div>';
  }
  function secHead(title, sub, end) { return '<div class="lf-sh"><h2>' + esc(title) + '</h2>' + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + (end ? '<span class="grow"></span>' + end : '') + '</div>'; }
  // Getting stronger: the three lifts' lines, then their numbers in a table.
  function progressHtml(r, D, B) {
    var a = r.athlete, html = '';
    var lifts = D.lifts.filter(function (L) { return L.pts.length || L.e1; });
    if (lifts.length) {
      html += '<div class="lf-sec">' + secHead('Getting stronger?', 'Estimated max (e1RM) in ' + unit() + ', the last 8 weeks') +
        '<div class="lf-prog3">' + D.lifts.map(function (L) {
          return '<div class="' + LIFT_CLS[L.lift] + '"><p class="lf-lc"><em>' + LIFT[L.lift] + '</em></p>' + (L.pts.length >= 2 ? viz('line', { xs: L.pts.map(function (p, i) { return i; }), ys: L.pts.map(function (p) { return kgShow(p.value); }), color: 'var(--lc)', area: true, pad: { l: 2, r: 6, t: 10, b: 4 } }, 88, 'lf-vz-p') : '<p class="lf-dim">Not enough sets yet</p>') + '</div>';
        }).join('') + '</div>' +
        '<table class="lf-tbl"><thead><tr><th scope="col">Lift</th><th scope="col" class="n">Estimated max</th><th scope="col" class="n">In 4 weeks</th><th scope="col">The set behind it</th></tr></thead><tbody>' +
        D.lifts.map(function (L) {
          var topTxt = L.top ? wt(L.top.weight) + ' × ' + (L.top.reps || '?') + (L.top.rpe != null && L.top.rpe !== '' ? ' @' + num(L.top.rpe) : '') + (L.top.date ? ', ' + dateShort(L.top.date) : '') : '–';
          return '<tr class="' + LIFT_CLS[L.lift] + '"><th scope="row" class="lf-lc"><em>' + LIFT[L.lift] + '</em>' + (L.pr ? ' <span class="lf-pr">PR</span>' : '') + '</th><td class="n lf-lv">' + (L.e1 ? kg0(L.e1) : '–') + '</td><td class="n">' + (L.delta != null ? esc(signed(L.delta)) : '–') + '</td><td>' + esc(topTxt) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    // Training, effort and bodyweight as small pictures, flat, three across.
    var wk = D.weeks, small = [];
    small.push('<div class="lf-mini"><p class="k">Sessions</p><p class="w">' + esc(D.ring ? D.ring.text : 'The last 4 weeks') + '</p>' +
      viz('cols', { vals: wk.map(function (x) { return x.done; }), track: wk.map(function (x) { return x.planned; }), labels: wk.map(function (x) { return x.current ? 'Now' : dayMonth(x.mon); }), hi: wk.length - 1, short: wk.map(function (x) { return !x.current && x.planned && x.done < x.planned; }), titles: wk.map(function (x) { return 'Week of ' + dayMonth(x.mon) + ': ' + x.done + (x.planned ? ' of ' + x.planned : ''); }), barW: 16 }, 64) + '</div>');
    small.push('<div class="lf-mini"><p class="k">Effort</p><p class="w">' + (D.effort.length ? 'Top sets: felt against what you wrote' : 'No RPE logged yet') + '</p>' +
      (D.effort.length ? viz('effort', { pts: D.effort.map(function (x) { return { d: x.d, title: dateShort(x.date) + ' · ' + (x.title ? x.title + ' ' : '') + '@' + num(x.felt) + ', you wrote ' + num(x.wrote) }; }) }, 64) : '') + '</div>');
    if (D.bw.length) {
      var clsKg = r.bw ? r.bw.cls : (r.meet ? clsNum(r.meet.meet.weightClass) : null);
      var bwLine = { xs: D.bw.map(function (b) { return daysBetween(D.bw[0].date, b.date); }), ys: D.bw.map(function (b) { return kgShow(b.kg); }), color: 'var(--cl-bw)', area: false, small: true, pad: { l: 2, r: 4, t: 12, b: 4 } };
      if (clsKg) bwLine.ref = { y: kgShow(clsKg), label: clsText(clsKg) };
      small.push('<div class="lf-mini"><p class="k">Bodyweight</p><p class="w">The last 6 weeks' + (clsKg ? ', the ' + esc(clsText(clsKg)) + ' class dashed' : '') + '</p>' + viz('line', bwLine, 64) + '</div>');
    } else small.push('<div class="lf-mini"><p class="k">Bodyweight</p><p class="w">No weigh-ins in 6 weeks</p></div>');
    html += '<div class="lf-sec">' + secHead('Training', 'Sessions, effort and bodyweight') + '<div class="lf-minis">' + small.join('') + '</div></div>';
    if (B && B.readiness) html += B.readiness;
    var blk = window.BlockDNA && BlockDNA.linkInfo ? BlockDNA.linkInfo(a.id) : null, car = careerOf(a);
    if (blk || car != null) html += '<div class="lf-sec lf-links">' + (car != null ? '<button type="button" class="lf-row-b" data-career><b>Career</b><span>' + esc(car) + '</span>' + ic('chev') + '</button>' : '') +
      (blk ? '<button type="button" class="lf-row-b" data-blocks><b>Blocks</b><span>' + esc(blk.text) + '</span>' + ic('chev') + '</button>' : '') + '</div>';
    return html;
  }
  function trainingHtml(r, B) {
    var a = r.athlete, st = r.status || {}, prog = st.program, html = '';
    if (B && B.week) html += B.week;
    else html += '<div class="lf-sec">' + secHead(prog ? 'This week' : 'No block yet') + '<p class="lf-line2">' + (prog ? 'Nothing written for this week.' : 'Write their first block in Programs, from a template or from scratch.') + '</p></div>';
    var blk = window.BlockDNA && BlockDNA.linkInfo ? BlockDNA.linkInfo(a.id) : null;
    html += '<div class="lf-sec lf-links">' + '<button type="button" class="lf-row-b" data-prog><b>' + (prog ? 'The block' : 'Write a block') + '</b><span>' + esc(prog ? clip(prog.name, 40) + (st.week && st.week.total ? ' · ' + plural(st.week.total, 'week') : '') : 'Opens Programs') + '</span>' + ic('chev') + '</button>' +
      (blk ? '<button type="button" class="lf-row-b" data-blocks><b>Blocks</b><span>' + esc(blk.text) + '</span>' + ic('chev') + '</button>' : '') +
      '<button type="button" class="lf-row-b" data-go="all"><b>Everything</b><span>Every set, check-in and note on one page</span>' + ic('chev') + '</button></div>';
    return html;
  }
  function meetsHtml(r, D, B) {
    var a = r.athlete, html = '', t = todayIso();
    if (B && B.meet) html += B.meet;
    else if (r.meet && r.meet.days >= 0) html += '<div class="lf-sec">' + meetCardHtml(r, '') + '</div>';
    else html += '<div class="lf-sec">' + secHead('No meet planned') + '<p class="lf-line2">Plan one and it counts down here: the attempts, the class against their bodyweight, the total their maxes point to.</p>' +
      (typeof dsPlanMeet === 'function' ? '<div class="lf-acts"><button type="button" class="dk-btn lf-b" data-lf="planmeet">Plan a meet</button></div>' : '') + '</div>';
    var past = (Store.get().meets || []).filter(function (m) {
      return m.athleteId === a.id && m.date && String(m.date).slice(0, 10) <= t && (Number(m.squat) || 0) + (Number(m.bench) || 0) + (Number(m.deadlift) || 0) > 0;
    }).sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
    if (past.length) {
      var car = careerOf(a);
      html += '<div class="lf-sec">' + secHead('Past meets', unit(), car != null ? '<button type="button" class="lf-link" data-career>Career</button>' : '') +
        '<table class="lf-tbl"><thead><tr><th scope="col">Date</th><th scope="col">Meet</th><th scope="col" class="n l-sq">Squat</th><th scope="col" class="n l-be">Bench</th><th scope="col" class="n l-dl">Deadlift</th><th scope="col" class="n">Total</th><th scope="col">Class</th></tr></thead><tbody>' +
        past.slice(0, 12).map(function (m) {
          var tot = (Number(m.squat) || 0) + (Number(m.bench) || 0) + (Number(m.deadlift) || 0);
          var cell = function (v, c) { return '<td class="n ' + c + ' lf-lv">' + (Number(v) > 0 ? esc(wt(v)) : '–') + '</td>'; };
          return '<tr><td>' + esc(dateShort(m.date)) + '</td><td>' + esc(clip(m.name || 'Meet', 36)) + '</td>' + cell(m.squat, 'l-sq') + cell(m.bench, 'l-be') + cell(m.deadlift, 'l-dl') + '<td class="n"><b>' + esc(wt(tot)) + '</b></td><td>' + esc(m.weightClass ? clsText(m.weightClass) : '–') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return html;
  }
  function notesHtml(r) {
    var a = r.athlete, rowsC = [];
    if (a.email) rowsC.push('<div class="lf-kv"><span class="k">Email</span><a class="v" href="mailto:' + esc(a.email) + '">' + esc(a.email) + '</a><button type="button" class="dk-btn dk-btn-sm is-quiet lf-b" data-lf="copy" data-v="' + esc(a.email) + '">Copy</button></div>');
    if (a.instagram) { var ig = String(a.instagram).replace(/^@/, ''); rowsC.push('<div class="lf-kv"><span class="k">Instagram</span><a class="v" href="https://instagram.com/' + esc(encodeURIComponent(ig)) + '" target="_blank" rel="noopener">@' + esc(ig) + '</a><button type="button" class="dk-btn dk-btn-sm is-quiet lf-b" data-lf="copy" data-v="@' + esc(ig) + '">Copy</button></div>'); }
    var html = '<div class="lf-sec">' + secHead('Contact details') + (rowsC.length ? rowsC.join('') : '<p class="lf-line2">No email or Instagram on their profile yet.</p>') + '</div>';
    html += '<div class="lf-sec lf-notes-slot"></div>';
    if (window.ClientsUI) html += '<div class="lf-client">' + ClientsUI.sectionHtml(a.id, { phone: false, rise: null }) + '</div>';
    return html;
  }
  // The page. → { html, fix, alt, top, mount(host) }
  function pageHtml(r, M, o) {
    o = o || {};
    var a = r.athlete, D = clLifter(r);
    var top = clTopJob(r, M.jobs), fix = fixForLifter(r, top), alt = altFor(r, fix);
    var tab = S.tab || 'overview';
    var head = '<header class="lf-head"><div class="lf-head-t">' + avHtml(a, 'lg') + '<h1 class="lf-name" id="clName" tabindex="-1">' + esc(a.name) + (r.live ? '<i class="cl-live" title="Training right now"></i>' : '') + '</h1>' +
      '<button type="button" class="dk-btn is-quiet lf-b lf-every" data-go="all" data-tip="Every set, check-in and note on one page" data-kbd="↵">Everything</button></div>' + factsHtml(r) +
      '<div class="lf-tabs" role="tablist" aria-label="' + esc(a.name) + '">' + LF_TABS.map(function (t) {
        var on = t[0] === tab;
        return '<button type="button" role="tab" class="lf-tab" id="lfTab-' + t[0] + '" aria-selected="' + on + '" aria-controls="lfPanel" tabindex="' + (on ? '0' : '-1') + '" data-ptab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div></header>';
    var B = null;
    if (window.DeskDay) { try { B = DeskDay.lifterBlocks(r, { D: D, rise: null, meetQuiet: !!(top && /^(meet|meetday)$/.test(top.type)) }); } catch (e) { console.warn('DeskDay', e); B = null; } }
    var body = '';
    if (tab === 'overview') {
      if (top) body += needsHtml(r, M, top, fix, alt);
      if (B && o.view === 'pain' && B.readiness) body += B.readiness;
      if (B && o.view === 'meet' && B.meet) body += B.meet;
      if (!(B && o.view === 'meet' && B.meet)) body += attLineHtml(r, D);
      var anyLog = D.total || D.lifts.some(function (L) { return L.e1 > 0; }) || D.weeks.some(function (x) { return x.done > 0; }) || D.bw.length;
      if (anyLog) body += strengthHtml(r, D, o) + tilesHtml(r, D);
      else body += '<div class="lf-sec lf-nolog"><h2>Nothing logged yet</h2><p class="lf-line2">Once ' + esc(first(a.name)) + ' logs a session, their total, the three lifts, this week and their bodyweight show here.</p></div>';
      if (B && B.history) body += B.history;
      else if (D.words) body += '<div class="lf-sec">' + secHead('Their words') + '<p class="lf-nd-q">“' + esc(clip(D.words.text, 220)) + '”</p><p class="lf-line2">' + esc(whenText(D.words.when)) + ' · <button type="button" class="lf-link" data-reply>Reply</button></p></div>';
    } else if (tab === 'training') body += trainingHtml(r, B);
    else if (tab === 'progress') body += progressHtml(r, D, o.view === 'pain' ? null : B);
    else if (tab === 'meets') body += meetsHtml(r, D, B);
    else body += notesHtml(r);
    return { html: head + '<div class="lf-pnl" id="lfPanel" role="tabpanel" aria-labelledby="lfTab-' + tab + '">' + body + '</div>', fix: fix, alt: alt, top: top,
      mount: function (host) {
        var slot = host.querySelector('.lf-notes-slot');
        if (slot && typeof dkNotesBox === 'function') { try { var nb = dkNotesBox(a.id); nb.classList.add('is-page'); slot.appendChild(nb); } catch (e) { console.warn('notes', e); } }
      } };
  }

  /* ---------- a coach with nobody yet: the steps, and a faded example of what lands here ---------- */
  // The list as it will look, faded and labelled: no names, no numbers, only the kinds of line a coach will read.
  function exampleListHtml() {
    var ex = [['Pain on the check-in', 'pain'], ['Meet in 3 weeks', 'meet'], ['Wrote you', 'msg'], ['Bench felt harder than written', 'warn'], ['Week 2 of 4', ''], ['Week 3 of 4', '']];
    return '<div class="lf-ex lf-ex-side" aria-hidden="true" inert><p class="lf-ex-tag">Example</p><div class="lf-ex-in"><p class="lf-ex-k">Needs you</p>' + ex.map(function (x, i) {
      return (i === 4 ? '<p class="lf-ex-k">On plan</p>' : '') + '<div class="lf-r lf-x-r"><span class="cl-face"><span class="ui-av av-h' + (i + 2) + '"></span></span><span class="lf-nm"><i class="lf-x-bar" style="width:' + (104 - (i % 3) * 14) + 'px"></i></span>' +
        '<span class="lf-rs' + (x[1] ? ' k-' + x[1] : '') + '">' + esc(x[0]) + '</span></div>';
    }).join('') + '</div></div>';
  }
  function firstRunHtml() {
    return '<div class="lf-first">' +
      '<h2 class="lf-name lf-first-h" id="clName" tabindex="-1">Your lifters</h2>' +
      '<p class="lf-first-p">Each lifter gets a page here: what needs you, their training, how they are getting stronger and their meets. Three steps to the first one:</p>' +
      '<ol class="lf-steps"><li><b>Add a lifter.</b> Send them a link with the red button, top right. They land here the moment they sign up.</li>' +
      '<li><b>They log their sets</b> on their phone. Every set, note and check-in shows on their page.</li>' +
      '<li><b>Write their first block</b> in Programs, from a template or from scratch, and send week 1.</li></ol>' +
      '<div class="lf-acts"><button type="button" class="dk-btn is-quiet lf-b" data-lf="import">Bring a program in</button></div>' +
      // The example: faded, labelled, out of the tab order and the screen reader's way. No names, no numbers.
      '<div class="lf-ex" aria-hidden="true" inert><p class="lf-ex-tag">Example: a lifter’s page</p><div class="lf-ex-in">' +
        '<div class="lf-ex-page"><div class="lf-head-t"><span class="ui-av lg av-h2"></span><i class="lf-x-bar is-h"></i></div>' +
          '<div class="lf-ex-tabs"><span class="on">Overview</span><span>Training</span><span>Progress</span><span>Meets</span><span>Notes</span></div>' +
          '<p class="lf-nd-k">Needs you</p><p class="lf-ex-t">Pain on the check-in</p><div class="lf-nd-a"><span class="dk-btn lf-b">Safe openers</span><span class="dk-btn is-quiet lf-b">Other options</span></div>' +
          '<div class="lf-ex-lifts"><span class="l-sq"><em>Squat</em><i class="lf-x-bar"></i></span><span class="l-be"><em>Bench</em><i class="lf-x-bar"></i></span><span class="l-dl"><em>Deadlift</em><i class="lf-x-bar"></i></span></div>' +
          '<div class="lf-ex-lifts is-plain"><span><em>This week</em><i class="lf-x-bar"></i></span><span><em>Effort</em><i class="lf-x-bar"></i></span><span><em>Bodyweight</em><i class="lf-x-bar"></i></span></div></div>' +
      '</div></div></div>';
  }

  /* ---------- the table: everyone compared ---------- */
  var TBL_COLS = [
    { k: 'name', t: 'Lifter', v: function (x) { return String(x.r.athlete.name).toLowerCase(); } },
    { k: 'status', t: 'Status' },
    { k: 'week', t: 'Week', n: true, v: function (x) { return x.wk ? x.wk.idx + 1 : -1; } },
    { k: 'done', t: 'This week', n: true, v: function (x) { return x.se && x.se.planned ? (x.se.done || 0) / x.se.planned : -1; } },
    { k: 'squat', t: 'Squat', n: true, cls: 'l-sq', v: function (x) { return x.e.squat || 0; } },
    { k: 'bench', t: 'Bench', n: true, cls: 'l-be', v: function (x) { return x.e.bench || 0; } },
    { k: 'deadlift', t: 'Deadlift', n: true, cls: 'l-dl', v: function (x) { return x.e.deadlift || 0; } },
    { k: 'total', t: 'Total', n: true, v: function (x) { return x.tot || 0; } },
    { k: 'delta', t: '4 weeks', n: true, v: function (x) { return x.d == null ? -1e9 : x.d; } },
    { k: 'meet', t: 'Next meet', v: function (x) { return x.r.meet ? x.r.meet.days : 1e6; } }
  ];
  function tableHtml(M) {
    var ids = [], t = todayIso(), rows = [];
    M.groups.forEach(function (g) { g.rows.forEach(function (r) { if (ids.indexOf(r.athlete.id) < 0) { ids.push(r.athlete.id); rows.push(r); } }); });
    var data = rows.map(function (r, i) {
      var logs = typeof rosterLogsFor === 'function' ? rosterLogsFor(r.athlete.id) : [];
      var e = {};
      LIFTS.forEach(function (L) { var pts = typeof strengthSeries === 'function' ? strengthSeries(logs, L, { weeks: 8, today: t }) : []; var lp = pts[pts.length - 1]; e[L] = lp ? lp.value : (typeof bestE1RM === 'function' ? bestE1RM(r.athlete.id, L) : 0); });
      var top = clTopJob(r, M.jobs);
      return { i: i, r: r, e: e, tot: totalOf(r), d: r.total ? r.total.delta : null, wk: r.status && r.status.week && r.status.week.total ? r.status.week : null, se: r.status ? r.status.sessions : null, top: top, line: clLine(r, top), kind: top ? lfKind(top) : '' };
    });
    var s = S.tsort, col = s ? TBL_COLS.filter(function (c) { return c.k === s.key; })[0] : null;
    if (col && col.v) data.sort(function (a, b) { var x = col.v(a), y = col.v(b); return (x < y ? -1 : x > y ? 1 : 0) * s.dir || a.i - b.i; });
    var th = TBL_COLS.map(function (c) {
      var on = col && col.k === c.k;
      return '<th scope="col" class="' + (c.n ? 'n ' : '') + (c.cls || '') + '"' + (on ? ' aria-sort="' + (s.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + (c.v ? '<button type="button" data-lf="tsort" data-k="' + c.k + '">' + c.t + (on ? (s.dir > 0 ? ' ↑' : ' ↓') : '') + '</button>' : c.t) + '</th>';
    }).join('');
    var tr = data.map(function (x) {
      var r = x.r, a = r.athlete, m = r.meet;
      var cell = function (v, c) { return '<td class="n ' + c + ' lf-lv">' + (v > 0 ? kg0(v) : '–') + '</td>'; };
      return '<tr data-tid="' + esc(a.id) + '" tabindex="-1"><th scope="row"><span class="lf-tn">' + avHtml(a) + '<b>' + esc(a.name) + '</b></span></th>' +
        '<td class="lf-ts' + (x.kind ? ' k-' + x.kind : '') + '">' + esc(x.top ? x.line : '') + '</td>' +
        '<td class="n">' + (x.wk ? (x.wk.idx + 1) + ' of ' + x.wk.total : '–') + '</td>' +
        '<td class="n">' + (x.se && x.se.planned ? (x.se.done || 0) + ' of ' + x.se.planned : '–') + '</td>' +
        cell(x.e.squat, 'l-sq') + cell(x.e.bench, 'l-be') + cell(x.e.deadlift, 'l-dl') +
        '<td class="n"><b>' + (x.tot ? kg0(x.tot) : '–') + '</b></td>' +
        '<td class="n' + (x.d != null && x.d < -0.5 ? ' is-down' : '') + '">' + (x.d != null && x.tot ? (function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v); })(Math.round(kgShow(x.d))) : '–') + '</td>' +
        '<td class="lf-tm"' + (m && m.days >= 0 ? ' title="' + esc((m.meet.name || 'Meet') + ', ' + daysText(m.days)) + '"><span>' + esc(clip(m.meet.name || 'Meet', 26)) + '</span> <span class="lf-dim">' + esc(daysText(m.days)) + '</span>' : '>') + '</td></tr>';
    }).join('');
    return '<div class="lf-tv-h"><h2 class="lf-tv-t" tabindex="-1">' + esc(viewLabel(M.view)) + '</h2><span>' + plural(data.length, 'lifter') + ', estimated max (e1RM) in ' + esc(unit()) + '</span></div>' +
      (data.length ? '<div class="lf-tw"><table class="lf-tbl lf-all"><thead><tr>' + th + '</tr></thead><tbody>' + tr + '</tbody></table></div>' : '<p class="lf-line2">Nobody here.</p>');
  }
  function paintTable(wrap) {
    var host = wrap.querySelector('#clTable'); if (!host) return;
    host.innerHTML = tableHtml(wrap._clM);
  }

  /* ---------- drawing it ---------- */
  // The list side only, after a word on the lifter's page (an answer saved on a session, QA 8 Dec): its rows, its head's
  // count and the rail's numbers redraw from fresh rows; the page, and where the coach is on it, stay.
  function repaintSide() {
    var wrap = document.querySelector('#rosterArea .cl-desk'); if (!wrap) return;
    if (typeof dkRowsFresh === 'function') dkRowsFresh();
    var M = model(); wrap._clM = M;
    S.order = orderOf(M);
    var head = wrap.querySelector('.lf-lhw'), groups = wrap.querySelector('.cl-groups'), vs = wrap.querySelector('.cl-vslot');
    if (head && !(document.activeElement && head.contains(document.activeElement))) head.outerHTML = lfHeadHtml(M);
    if (vs) vs.innerHTML = viewPicHtml(M);
    if (groups) groups.innerHTML = lfGroupsHtml(M);
    paint(wrap.querySelector('.cl-side'));
    paintPicks(wrap, { quiet: true });
    paintTb(wrap);
    if (lfMode() === 'table') paintTable(wrap);
    if (typeof dkPaintRail === 'function') dkPaintRail();
  }
  function renderDesk(area) {
    var M = model();
    var old = area.querySelector('.cl-desk'); if (old) old.remove();
    area.classList.add('cl-on');
    // Picks hold across views and redraws while their lifters are on the roster.
    Object.keys(S.picked).forEach(function (id) { if (!M.rows.some(function (r) { return r.athlete.id === id; })) delete S.picked[id]; });
    S.deskOn = true;
    if (typeof _dk !== 'undefined' && _dk.rsel && rowOf(_dk.rsel)) S.sel = _dk.rsel;
    unfoldFor(M, S.sel);
    var ids = orderOf(M);
    if (!S.sel || !inGroup(M, S.sel)) S.sel = ids[0] || null;
    S.order = ids;
    var table = lfMode() === 'table' && M.rows.length;
    var wrap = node('div', { class: 'cl-desk cl-root lf' + (table ? ' is-table' : '') + (M.rows.length ? '' : ' is-first') });
    // The page's title where every desk page has it (desk-shell.css "THE FRAME"): the window's top left, over the list;
    // the toolbar's controls and the one crimson sit on its line, over the page.
    wrap.innerHTML = '<div class="lf-title"><h1 class="dk-h1">Lifters</h1></div><div class="lf-tb"></div>' +
      '<div class="cl-side lf-side">' + lfHeadHtml(M) +
        '<div class="cl-scroll lf-scroll">' +
          // New lifters (coach.html fillNewLifters: applications and join requests): one row, on top.
          '<div class="nl-slot"></div>' +
          '<div class="cl-vslot">' + viewPicHtml(M) + '</div>' +
          '<div class="cl-groups" role="listbox" aria-label="Lifters">' + lfGroupsHtml(M) + '</div></div>' +
        '<div class="cl-bulk" role="region" aria-label="Picked lifters" hidden></div><p class="dk-nil" aria-live="polite" id="clPickSay"></p></div>' +
      '<div class="cl-page lf-page" id="clPage" tabindex="-1"></div>' +
      '<div class="lf-table" id="clTable"></div>';
    area.appendChild(wrap);
    if (typeof fillNewLifters === 'function') { try { fillNewLifters(wrap.querySelector('.nl-slot')); } catch (e) {} }
    wrap._clM = M;
    wire(wrap, { desk: true });
    var pg = wrap.querySelector('#clPage');
    pg.addEventListener('scroll', function () { wrap.classList.toggle('is-scrolled', pg.scrollTop > 132); }, { passive: true });
    // The list's top edge fades only once rows have scrolled under the search (desk audit #12).
    var ls = wrap.querySelector('.lf-scroll');
    ls.addEventListener('scroll', function () { ls.classList.toggle('is-up', ls.scrollTop > 2); }, { passive: true });
    paint(wrap.querySelector('.cl-side'));
    if (window.PowaRetention) PowaRetention.mount(wrap.querySelector('.cl-scroll'));   // Archived + over-plan (retention.js)
    if (window.PowaStaff) PowaStaff.mount(wrap.querySelector('.cl-scroll'));   // BETA: Helping + hand-overs (coach-staff.js)
    paintPage(wrap, true);
    if (table) paintTable(wrap);
    paintPicks(wrap, { quiet: true });
    // A lane on Today that opens All at its group (On plan): the list starts there.
    if (S.toGroup) { var tg = wrap.querySelector('.cl-grp[data-grp="' + S.toGroup + '"]'), sc0 = wrap.querySelector('.cl-scroll'); S.toGroup = null; if (tg && sc0) sc0.scrollTop = tg.offsetTop - sc0.offsetTop - 4; }
    var selRow = wrap.querySelector('.cl-row.is-sel'); if (selRow) selRow.scrollIntoView({ block: 'nearest' });
    if (!S.keysOn) { S.keysOn = true; document.addEventListener('keydown', onKey, true); }
  }
  // A view chosen on Lifters (the head's menu, the rail's views): the address says it (#roster?view=pain), the list and
  // its picture redraw, and the lifter stays on the page while they are in the new list (else the list's first).
  function setView(key, o) {
    key = viewKey(key) || null;
    var wrap = document.querySelector('#rosterArea .cl-desk');
    if (typeof _dk === 'undefined' || !wrap) { if (typeof deskGo === 'function') deskGo('roster', { view: key }); return; }
    _dk.view = key;
    if (typeof dkSetHash === 'function') dkSetHash('roster', {});
    var M = model();
    wrap._clM = M;
    unfoldFor(M, S.sel);
    var ids = orderOf(M);
    S.order = ids;
    if (!(S.sel && inGroup(M, S.sel))) S.sel = ids[0] || S.sel;
    var head = wrap.querySelector('.lf-lhw'); if (head) head.outerHTML = lfHeadHtml(M);
    if (o && o.focus) { var vb = wrap.querySelector('.lf-v'); if (vb) vb.focus({ preventScroll: true }); }
    var vs = wrap.querySelector('.cl-vslot'); if (vs) vs.innerHTML = viewPicHtml(M);
    var g = wrap.querySelector('.cl-groups'); if (g) g.innerHTML = lfGroupsHtml(M);
    var sc = wrap.querySelector('.cl-scroll'); if (sc) sc.scrollTop = 0;
    paint(wrap.querySelector('.cl-side'));
    paintPicks(wrap, { quiet: true });
    paintPage(wrap, false);
    if (lfMode() === 'table') paintTable(wrap);
    if (typeof dkPaintRail === 'function') { try { dkPaintRail(); } catch (e) {} }
  }
  function nextOf(id) {
    var ids = S.order || [], i = ids.indexOf(id);
    if (i < 0 || ids.length < 2) return null;
    var r = rowOf(ids[(i + 1) % ids.length]);
    return r ? { id: r.athlete.id, name: r.athlete.name } : null;
  }
  function paintPage(wrap, firstPaint) {
    var host = wrap.querySelector('#clPage'); if (!host) return;
    var M = wrap._clM, r = S.sel ? rowOf(S.sel) : null;
    if (!M.rows.length) { host.innerHTML = '<div class="cl-pg lf-pg">' + firstRunHtml() + '</div>'; host._P = null; host._r = null; paintTb(wrap); return; }
    if (!r) { host.innerHTML = '<div class="cl-pg lf-pg"><p class="lf-line2 lf-pick">Pick a lifter from the list.</p></div>'; host._P = null; host._r = null; paintTb(wrap); return; }
    var P = pageHtml(r, M, { view: M.view });
    host.innerHTML = '<div class="cl-pg lf-pg' + (firstPaint ? '' : ' is-swap') + '">' + P.html + '</div>';
    host._P = P; host._r = r;
    if (P.mount) P.mount(host);
    host.scrollTop = 0;
    wrap.classList.remove('is-scrolled');
    paint(host);
    paintTb(wrap);
    if (typeof _dk !== 'undefined') { _dk.rsel = r.athlete.id; try { if (typeof dkSyncCtx === 'function') dkSyncCtx(); if (typeof dkPaintCard === 'function') dkPaintCard(); } catch (e) {} }
  }
  // A tab on the lifter's page: the panel redraws under the same header, which stays in view.
  function setTab(key, o) {
    o = o || {};
    if (!LF_TABS.some(function (t) { return t[0] === key; })) key = 'overview';
    S.tab = key;
    var wrap = document.querySelector('#rosterArea .cl-desk'); if (!wrap) return;
    var host = wrap.querySelector('#clPage'), r = host && host._r;
    if (!r) return;
    var keep = host.scrollTop, P = pageHtml(r, wrap._clM, { view: wrap._clM.view });
    host.querySelector('.lf-pg').innerHTML = P.html;
    host._P = P;
    if (P.mount) P.mount(host);
    var tabs = host.querySelector('.lf-tabs');
    host.scrollTop = tabs ? Math.min(keep, Math.max(0, tabs.offsetTop - 8)) : 0;
    paint(host);
    paintTb(wrap);
    if (o.focus) { var t = host.querySelector('#lfTab-' + key); if (t) t.focus({ preventScroll: true }); }
  }
  function select(id, opts) {
    opts = opts || {};
    var wrap = document.querySelector('#rosterArea .cl-desk, #rosterArea .cl-phone.is-wide'); if (!wrap) return;
    S.sel = id;
    if (wrap.classList.contains('cl-desk') && wrap._clM && inGroup(wrap._clM, id) && lfFold()[(inGroup(wrap._clM, id) || {}).key]) {
      unfoldFor(wrap._clM, id); S.order = orderOf(wrap._clM);
      var g = wrap.querySelector('.cl-groups'); if (g) { g.innerHTML = lfGroupsHtml(wrap._clM); paintPicks(wrap, { quiet: true }); }
    }
    wrap.querySelectorAll('.cl-row').forEach(function (b) {
      var on = b.dataset.id === id;
      b.classList.toggle('is-sel', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      if (on) { b.scrollIntoView({ block: 'nearest' }); if (opts.key) b.focus({ preventScroll: true }); }
    });
    if (wrap.classList.contains('cl-desk')) paintPage(wrap, false); else paintWidePage(wrap);
  }
  function move(step) {
    var ids = S.order || []; if (!ids.length) return;
    var i = ids.indexOf(S.sel), n = i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + step));
    select(ids[n], { key: true });
  }
  function setMode(m) {
    var wrap = document.querySelector('#rosterArea .cl-desk');
    if (m === 'cal') { if (typeof dkSetRMode === 'function') dkSetRMode('calendar'); return; }
    S.mode = m === 'table' ? 'table' : 'list';
    lsSet(LF_MODE_KEY, S.mode === 'table' ? 'table' : null);
    if (!wrap) return;
    wrap.classList.toggle('is-table', S.mode === 'table');
    if (S.mode === 'table') paintTable(wrap);
    paintTb(wrap);
    var b = wrap.querySelector('.lf-seg [data-lf="' + S.mode + '"]'); if (b) b.focus({ preventScroll: true });
  }
  // The head's view menu: every view with its count (the same list as the rail's "Lifters who").
  function viewsMenu(anchor) {
    var wrap = document.querySelector('#rosterArea .cl-desk'), M = wrap && wrap._clM; if (!M || typeof dkPopMenu !== 'function') return;
    var cur = M.view || null;
    dkPopMenu(anchor, views().map(function (v) {
      var n = v.key ? M.counts[v.key] : M.rows.length;
      return { label: v.label, hint: String(n == null ? '' : n), check: (v.key || null) === cur, run: function () { setView(v.key, { focus: true }); } };
    }));
  }
  function contactMenu(anchor, r) {
    if (!r || typeof dkPopMenu !== 'function') return;
    var a = r.athlete, items = [], ig = a.instagram ? String(a.instagram).replace(/^@/, '') : '';
    if (a.email) items.push({ label: 'Email ' + a.email, run: function () { location.href = 'mailto:' + a.email; } }, { label: 'Copy the email', run: function () { copyText(a.email); } });
    if (ig) items.push({ label: 'Instagram @' + ig, run: function () { window.open('https://instagram.com/' + encodeURIComponent(ig), '_blank', 'noopener'); } });
    items.push('-', { label: 'Message in POWALIFTA', run: function () { message(r, ''); } });
    dkPopMenu(anchor, items, { alignRight: true });
  }
  function moreMenu(anchor, r) {
    if (!r || typeof dkPopMenu !== 'function') return;
    var a = r.athlete, s = Store.get(), prog = (s.programs || []).some(function (p) { return p.athleteId === a.id; }), items = [];
    if (typeof openAthleteProgram === 'function') items.push({ label: prog ? 'Open their program' : 'Write a program', hint: 'P', run: function () { openAthleteProgram(a.id); } });
    if (prog && typeof exportProgramCsv === 'function') items.push({ label: 'Export their program', run: function () { exportProgramCsv(a.id, a.name); } });
    if (window.SwitchKit && SwitchKit.openHistoryImport) items.push({ label: 'Import their history', run: function () { SwitchKit.openHistoryImport(a.id); } });
    var rm = typeof openRemoveLifterSheet === 'function' ? openRemoveLifterSheet : typeof removeAthleteFromRoster === 'function' ? removeAthleteFromRoster : null;
    if (window.PowaRetention && PowaRetention.ready()) items.push('-', { label: 'Archive (keep their record)', run: function () { PowaRetention.archive(a.id, a.name); } });
    if (window.PowaStaff && PowaStaff.handoversReady()) items.push({ label: 'Hand to another coach (beta)', run: function () { PowaStaff.startHandover(a.id, a.name); } });   // coach-staff.js
    if (rm) items.push('-', { label: 'Remove from roster', danger: true, run: function () { rm(a.id, a.name); } });
    dkPopMenu(anchor, items, { alignRight: true });
  }
  function copyText(v) {
    var done = function () { if (typeof toast === 'function') toast('Copied'); };
    try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(v).then(done, function () {}); return; } } catch (e) {}
  }
  // The toolbar's and the page's own buttons (data-lf). → true when handled.
  function lfClick(e, wrap) {
    var b = e.target.closest('[data-lf]'); if (!b || !wrap.contains(b) || b.disabled) return false;
    var k = b.getAttribute('data-lf'), pg = wrap.querySelector('#clPage'), r = pg && pg._r, row = b.closest('.cl-row[data-id]');
    e.preventDefault();
    if (row && (k === 'rprog' || k === 'rmsg')) {
      e.stopPropagation();
      var rr = rowOf(row.dataset.id); if (!rr) return true;
      if (k === 'rprog') { if (typeof openAthleteProgram === 'function') openAthleteProgram(rr.athlete.id); }
      else { if (S.sel !== rr.athlete.id) select(rr.athlete.id); message(rr, ''); }
      return true;
    }
    if (k === 'prev') move(-1);
    else if (k === 'next') move(1);
    else if (k === 'list' || k === 'table' || k === 'cal') setMode(k);
    else if (k === 'views') viewsMenu(b);
    else if (k === 'add') { if (typeof openInviteModal === 'function') openInviteModal(); }
    else if (k === 'import') { if (typeof openSheetImport === 'function') openSheetImport(null); }
    else if (k === 'contact') contactMenu(b, r);
    else if (k === 'more') moreMenu(b, r);
    else if (k === 'msg') { if (r) message(r, ''); }
    else if (k === 'fix') { if (r && pg._P) run(r, pg._P.fix, b); }
    else if (k === 'goneed') { S.mode = 'list'; lsSet(LF_MODE_KEY, null); wrap.classList.remove('is-table'); setView('need'); var f = wrap.querySelector('.cl-row'); if (f) select(f.dataset.id, { key: true }); }
    else if (k === 'fold') {
      var gk = b.getAttribute('data-g'), F = lfFold();
      if (F[gk]) delete F[gk]; else F[gk] = 1;
      lsSet(LF_FOLD_KEY, Object.keys(F).length ? JSON.stringify(F) : null);
      var M = wrap._clM; S.order = orderOf(M);
      var g = wrap.querySelector('.cl-groups'); if (g) g.innerHTML = lfGroupsHtml(M);
      paint(g); paintPicks(wrap, { quiet: true }); paintTb(wrap);
      var nb = wrap.querySelector('.lf-gh[data-g="' + gk + '"]'); if (nb) nb.focus({ preventScroll: true });
    }
    else if (k === 'clearq') { S.q = ''; var q = wrap.querySelector('.cl-q'); if (q) { q.value = ''; q.focus(); } repaintList(wrap, { desk: true }); }
    else if (k === 'planmeet') { if (r && typeof dsPlanMeet === 'function') dsPlanMeet(r.athlete.id); }
    else if (k === 'copy') copyText(b.getAttribute('data-v') || '');
    else if (k === 'tsort') {
      var key = b.getAttribute('data-k'), s = S.tsort;
      S.tsort = s && s.key === key ? (s.dir > 0 ? { key: key, dir: -1 } : null) : { key: key, dir: key === 'name' || key === 'meet' || key === 'status' ? 1 : -1 };
      paintTable(wrap);
      var nb2 = wrap.querySelector('[data-lf="tsort"][data-k="' + key + '"]'); if (nb2) nb2.focus({ preventScroll: true });
    }
    else return false;
    return true;
  }

  /* ---------- several lifters picked (Lifters, the laptop): message them at once ---------- */
  function pickCount() { return Object.keys(S.picked).filter(function (k) { return S.picked[k]; }).length; }
  function pickedIds() { return (S.order || []).filter(function (id) { return S.picked[id]; }).concat(Object.keys(S.picked).filter(function (id) { return S.picked[id] && (S.order || []).indexOf(id) < 0; })); }
  // id: the row; o.range picks every row between the last one picked (or the open lifter) and this one.
  function pickToggle(id, o) {
    o = o || {};
    if (!id) return;
    S.pickKey = !!o.key;
    var anchor = S.pickAnchor || S.sel;
    if (o.range && anchor && anchor !== id && window.DeskDay && DeskDay.pickRange) DeskDay.pickRange(S.order, anchor, id).forEach(function (x) { S.picked[x] = true; });
    else if (S.picked[id]) delete S.picked[id];
    else S.picked[id] = true;
    S.pickAnchor = id;
    var wrap = document.querySelector('#rosterArea .cl-desk');
    if (wrap) paintPicks(wrap);
  }
  function pickClear(o) {
    S.picked = {}; S.pickAnchor = null;
    var wrap = document.querySelector('#rosterArea .cl-desk');
    if (wrap) paintPicks(wrap, o);
  }
  function paintPicks(wrap, o) {
    o = o || {};
    var n = pickCount(), ids = pickedIds();
    wrap.classList.toggle('has-picks', n > 0);
    wrap.querySelectorAll('.cl-row[data-id]').forEach(function (b) {
      var on = !!S.picked[b.dataset.id];
      b.classList.toggle('is-picked', on);
      if (n) b.setAttribute('aria-checked', String(on)); else b.removeAttribute('aria-checked');
    });
    var bar = wrap.querySelector('.cl-bulk');
    if (bar) {
      if (!n) { bar.hidden = true; bar.innerHTML = ''; }
      else {
        var names = ids.map(function (id) { var r = rowOf(id); return r ? first(r.athlete.name) : null; }).filter(Boolean);
        bar.innerHTML = '<span class="cl-bulk-t"><b>' + n + ' picked</b><span>' + esc(namesList(names, 3)) + '</span></span>' +
          '<button type="button" class="dk-btn lf-b cl-bulk-msg" data-bulk="msg">Message ' + (n === 1 ? esc(names[0] || '1') : n) + '</button>' +
          '<button type="button" class="dk-btn is-quiet lf-b cl-bulk-x" data-bulk="clear" data-tip="Clear the picks" data-kbd="Esc">Clear</button>';
        if (bar.hidden) bar.classList.toggle('is-key', !!S.pickKey);
        bar.hidden = false;
      }
    }
    var say = wrap.querySelector('#clPickSay');
    if (say && !o.quiet) say.textContent = n ? n + ' picked' : 'Picks cleared';
  }
  function bulkMessage() {
    var ids = pickedIds().filter(function (id) { return !!rowOf(id); });
    if (!ids.length || typeof dkCompose !== 'function') return;
    var one = ids.length === 1 ? rowOf(ids[0]) : null;
    dkCompose(ids, { title: one ? 'Message ' + first(one.athlete.name) : 'Message ' + ids.length + ' lifters', onSent: function () { pickClear({ quiet: true }); } });
  }
  function typing(t) { return typeof _dkTyping === 'function' ? _dkTyping(t) : !!(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }
  function onKey(e) {
    if (!S.deskOn || !isDeskNow() || typeof _dk === 'undefined' || _dk.screen !== 'roster') return;
    var wrap = document.querySelector('#rosterArea .cl-desk');
    if (!wrap || document.querySelector('[data-pane="athlete"]:not(.hidden)')) return;
    if (document.querySelector('.dk-menu, .dk-modal, .dk-veil, .ui-sheet')) return;
    var k = e.key, low = String(k).toLowerCase(), t = e.target;
    if (typing(t)) {
      if (!(t.classList && t.classList.contains('cl-q'))) return;
      if (k === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (t.value) { t.value = ''; S.q = ''; repaintList(wrap, { desk: true }); } else t.blur(); }
      else if (k === 'Enter' || k === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); t.blur(); if (S.order && S.order.length) select(S.order[0], { key: true }); }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // The page's tabs: the arrows move along them (the ARIA tabs pattern).
    if (t.classList && t.classList.contains('lf-tab') && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home' || k === 'End')) {
      var keys = LF_TABS.map(function (x) { return x[0]; }), i = keys.indexOf(S.tab || 'overview');
      var n = k === 'Home' ? 0 : k === 'End' ? keys.length - 1 : (i + (k === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
      e.preventDefault(); e.stopImmediatePropagation(); setTab(keys[n], { focus: true }); return;
    }
    if (low === 'v' && !e.shiftKey && wrap._clM && wrap._clM.rows.length) { e.preventDefault(); e.stopImmediatePropagation(); setMode(lfMode() === 'table' ? 'list' : 'table'); return; }
    if (lfMode() === 'table' && wrap._clM && wrap._clM.rows.length) {
      var trs = [].slice.call(wrap.querySelectorAll('#clTable tbody tr')), at = trs.indexOf(t.closest ? t.closest('tr') : null);
      if (low === 'j' || k === 'ArrowDown' || low === 'k' || k === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); var to = trs[Math.max(0, Math.min(trs.length - 1, at < 0 ? 0 : at + (low === 'j' || k === 'ArrowDown' ? 1 : -1)))]; if (to) to.focus(); return; }
      if (k === 'Enter' && at >= 0) { e.preventDefault(); e.stopImmediatePropagation(); openFromTable(wrap, trs[at].getAttribute('data-tid')); return; }
      if (k === '/' || low === 'x' || low === 'p' || low === 'r' || low === 'm' || low === 'n') { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (low === 'x' && S.sel) { pickToggle(S.sel, { range: e.shiftKey, key: true }); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (k === 'Escape' && pickCount()) { pickClear(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (low === 'j' || k === 'ArrowDown') move(1);
    else if (low === 'k' || k === 'ArrowUp') move(-1);
    else if (k === '/') { var q = wrap.querySelector('.cl-q'); if (!q || q.disabled) return; q.focus(); q.select(); }
    else if (k === 'Enter' && S.sel && (!/^(BUTTON|A|INPUT)$/.test(t.tagName))) openAll(S.sel);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }
  function openFromTable(wrap, id) {
    if (!id) return;
    S.mode = 'list'; lsSet(LF_MODE_KEY, null); wrap.classList.remove('is-table');
    select(id, { key: true });
  }

  /* =====================================================================================
     PHONE: the Lifters tab; a lifter pushes in. Wide (the Duo open, iPad): side by side.
     ===================================================================================== */
  function isWide() { return !isDeskNow() && (window.innerWidth || 0) >= 700; }
  function renderPhone(area) {
    var M = model();
    if (!M.rows.length) return false;
    var wide = isWide();
    var wrap = node('div', { class: 'cl-phone cl-root' + (wide ? ' is-wide' : '') });
    var urgent = M.open.filter(function (it) { return it.tier <= 1; }).slice(0, 3);
    // The coach's work leads (owner, 27 Oct): Do first, then everyone in their groups. Money owed and
    // the team's week (the four tiles, under the same "This week" title as the laptop's Today) follow.
    // Do first has one red: the most urgent job's fix, full width under its words. The others keep their
    // fix one tap away as a small graphite button at the row's end ("Message", "Reply"), so the card reads
    // as a list with one action, not three stacked pills (phone polish, 27 Oct).
    var list = '<div class="cl-pcol">' +
      (urgent.length ? '<h2 class="cl-gh cl-gh-do">Do first <span>' + urgent.length + '</span></h2><div class="cl-do is-phone">' + urgent.map(function (it, i) { return jobHtml(it, { big: true, red: i === 0 && !wide, icon: i > 0 || wide, short: true, phone: true }); }).join('') + '</div>' : '') +

      (M.rows.length > 8 ? '<label class="cl-search cl-search-ph">' + ic('search') + '<input class="cl-q" type="search" placeholder="Find a lifter" aria-label="Find a lifter" autocomplete="off" spellcheck="false" value="' + esc(S.q) + '"></label>' : '') +
      '<div class="cl-groups">' + groupsHtml(M, { phone: !wide, sel: wide ? S.sel : null }) + '</div>' +
      (window.ClientsUI ? ClientsUI.dueLineHtml() : '') + PN_SPOT +
      '<div class="cl-pweek"><div class="cl-gh-row"><h2 class="cl-gh">This week</h2>' + (window.CoachReportUI ? CoachReportUI.entryHtml() : '') + '</div>' +
        teamTilesHtml(clTeam(M.rows, { today: todayIso() }), { compact: true }) + '</div></div>';
    wrap.innerHTML = wide ? list + '<div class="cl-wpage" id="clWidePage"></div>' : list;
    placeNotify(wrap, M.rows.length);
    wrap._clM = M;
    wire(wrap, { desk: false, wide: wide });
    area.appendChild(wrap);
    paint(wrap);
    if (window.PowaRetention) { var rtH = wrap.querySelector('.cl-pcol'); if (rtH) PowaRetention.mount(rtH); }   // Archived + over-plan (retention.js)
    if (window.PowaStaff) { var sfH = wrap.querySelector('.cl-pcol'); if (sfH) PowaStaff.mount(sfH); }   // BETA: Helping + hand-overs (coach-staff.js)
    // The tab's entrance (coach-ui.css, body.screen-enter): the cards and rows rise in reading order,
    // 40 ms apart, capped so the last ones don't wait.
    wrap.querySelectorAll('.cl-do > .cl-job, .cl-list > .cl-row, .cs-dueline, .cl-pweek .cl-tile').forEach(function (n, i) { n.style.setProperty('--i', String(Math.min(i, 9))); });
    if (wide) {

      var ids = []; M.groups.forEach(function (g) { g.rows.forEach(function (r) { ids.push(r.athlete.id); }); });
      if (!S.sel || ids.indexOf(S.sel) < 0) S.sel = ids[0] || null;
      S.order = ids;
      paintWidePage(wrap);
    }
    if (!S.wideOn) {
      S.wideOn = true;
      var was = wide, tm = null;
      window.addEventListener('resize', function () {
        clearTimeout(tm);
        tm = setTimeout(function () {
          var now = isWide();
          if (now === was || isDeskNow()) { was = now; return; }
          was = now;
          var ra = document.querySelector('[data-pane="athletes"]:not(.hidden)');
          if (ra && typeof renderRoster === 'function') { try { renderRoster(); } catch (e) {} }
        }, 160);
      });
    }
    try { if (!wide && /#lifter=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    return true;
  }
  function paintWidePage(wrap) {
    var host = wrap.querySelector('#clWidePage'); if (!host) return;
    var r = S.sel ? rowOf(S.sel) : null;
    if (!r) { host.innerHTML = ''; return; }
    wrap.querySelectorAll('.cl-row').forEach(function (b) { var on = b.dataset.id === S.sel; b.classList.toggle('is-sel', on); b.setAttribute('aria-selected', String(on)); });
    var P = summaryHtml(r, wrap._clM, { phone: true, wide: true });
    host.innerHTML = '<div class="cl-pg cl-pg-phone is-wide">' + P.html + '</div>';
    host._P = P; host._r = r;
    paint(host);
  }
  function open(id) {
    if (!rowOf(id)) { if (typeof dkRowsFresh === 'function') dkRowsFresh(); if (!rowOf(id)) return; }
    S.sel = id;
    if (isDeskNow()) {
      if (document.querySelector('#rosterArea .cl-desk') && typeof _dk !== 'undefined' && _dk.screen === 'roster') select(id, { force: true });
      else if (typeof deskGo === 'function') { if (typeof _dk !== 'undefined') _dk.rsel = id; deskGo('roster'); }
      return;
    }
    if (isWide() && document.querySelector('#rosterArea .cl-phone.is-wide')) { select(id); return; }
    var tab = document.getElementById('tab-lifter');
    if (!tab) { openAll(id); return; }
    try { if (!/#lifter=/.test(location.hash)) history.pushState({ lifter: id }, '', '#lifter=' + id); else history.replaceState({ lifter: id }, '', '#lifter=' + id); } catch (e) {}
    tab.click();
  }
  function renderPane() {
    var host = document.getElementById('lifterPage'); if (!host) return;
    if (typeof dkRowsFresh === 'function') dkRowsFresh();
    var r = S.sel ? rowOf(S.sel) : null;
    if (!r) { host.innerHTML = ''; var tab = document.getElementById('tab-athletes'); if (tab) tab.click(); return; }
    // The iPhone app's lifter card (coach-app.js, 28 Oct) draws the pushed page when it is loaded.
    if (window.CoachApp && CoachApp.renderLifter) { CoachApp.renderLifter(host, r.athlete.id); return; }
    var M = model();
    // No staggered rise inside: the page pushes in from the right as one piece (coach-ui.css, the
    // phone's push), and a refresh after a fix repaints in place instead of replaying an entrance.
    var P = summaryHtml(r, M, { phone: true, rise: false });
    host.innerHTML = '<div class="cl-pg cl-root cl-pg-phone">' + P.html + '</div>';

    host._P = P; host._r = r; host._clM = M;
    if (!host._wired) { host._wired = true; wire(host, { desk: false, page: true }); }
    paint(host);
  }

  /* =====================================================================================
     WIRING
     ===================================================================================== */
  function jobByKey(el, key) {
    var n = el;
    while (n && !n._clM) n = n.parentElement;
    var list = n && n._clM ? n._clM.jobs : [];
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }
  function pageOf(host, t) { return t.closest('#clPage, #clWidePage, #lifterPage') || host; }
  // One block of the open lifter's page drawn again in place (desk-day.js: a timeline chip, a note saved, Show more):
  // the page keeps its scroll; opts.focusTab puts focus back on the chip chosen.
  var DD_SEL = { history: '.dd-tlc', week: '.dd-wk', meet: '.dd-mp', readiness: '.dd-rdc' };
  function ddRepaint(pg, which, opts) {
    var r = pg && pg._r;
    if (!r || !window.DeskDay) return;
    var B = DeskDay.lifterBlocks(r, {}), old = pg.querySelector(DD_SEL[which]);
    if (!old || !B[which]) return;
    old.insertAdjacentHTML('afterend', B[which]);
    old.parentNode.removeChild(old);
    if (opts && opts.focusTab !== undefined) { var nt = pg.querySelector('.dd-tlc .cl-tab[data-dd-tl="' + (opts.focusTab || '') + '"]'); if (nt) nt.focus({ preventScroll: true }); }
  }
  function ddCtx(host, t, o) {
    if (o.today) return { today: true };
    var pg = pageOf(host, t);
    return { page: true, r: pg._r || null, repaint: function (which, opts) { ddRepaint(pg, which, opts); } };
  }
  function wire(host, o) {
    host.addEventListener('click', function (e) {
      var t = e.target, b;
      // The day's desk (desk-day.js): its blocks on Today and on a lifter's page handle their own clicks.
      if ((o.today || o.desk) && window.DeskDay && DeskDay.onClick(e, host, ddCtx(host, t, o))) return;
      // Lifters' own buttons (the toolbar, the list's head and lanes, a row's two moves, the page's tabs, the table).
      if (o.desk && lfClick(e, host)) return;
      if (o.desk && (b = t.closest('[data-ptab]'))) { e.preventDefault(); setTab(b.getAttribute('data-ptab'), { focus: b.classList.contains('lf-tab') }); return; }
      if (o.desk && (b = t.closest('#clTable tr[data-tid]')) && !t.closest('a, button')) { e.preventDefault(); openFromTable(host, b.getAttribute('data-tid')); return; }
      // Several lifters picked: the box over a face (Shift for a range), ⌘ or Ctrl-click a row, Shift-click a row; the bar.
      if (o.desk && (b = t.closest('[data-bulk]'))) { e.preventDefault(); if (b.getAttribute('data-bulk') === 'msg') bulkMessage(); else pickClear(); return; }
      if (o.desk && (b = t.closest('.cl-row[data-id]')) && (t.closest('.cl-pick') || e.shiftKey || e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        pickToggle(b.dataset.id, { range: e.shiftKey });
        return;
      }
      // Lifters' tabs (a saved view each), Today's list tabs, and the cards that open Lifters on a tab.
      if ((b = t.closest('[data-tab]'))) {
        e.preventDefault();
        var tk = b.getAttribute('data-tab') || null, fo = { focus: b.classList.contains('cl-tab') && document.activeElement === b };
        if (o.today) { S.yl = tk; S.ylAll = false; paintYourList(host, fo); }
        else if (b.classList.contains('is-extra')) setView(null, fo);
        else setView(tk, fo);
        return;
      }
      if ((b = t.closest('[data-newl]'))) { e.preventDefault(); if (typeof openNewLifters === 'function') openNewLifters(); return; }
      if ((b = t.closest('[data-pick]'))) { e.preventDefault(); var pk0 = b.getAttribute('data-pick'); if (o.desk) select(pk0); else open(pk0); return; }
      if ((b = t.closest('[data-next]'))) { e.preventDefault(); select(b.getAttribute('data-next'), { key: false }); return; }
      // Overview's own buttons: the invite link in place, Getting started, Open Messages.
      if (o.today && (b = t.closest('[data-ov]'))) {
        e.preventDefault();
        var ok = b.getAttribute('data-ov');
        if (ok === 'messages') { if (typeof deskGo === 'function') deskGo('messages'); }
        else if (ok === 'meets') { if (typeof deskGo === 'function') deskGo('meets'); }
        else if (ok === 'customise') bandOpenChooser(host, b);
        else if (ok === 'invite') { if (typeof openInviteModal === 'function') openInviteModal(); }
        else if (ok === 'copy' || ok === 'qr') ovInvite(host, ok);
        else if (ok === 'step') ovStep(host, b.getAttribute('data-i'));
        else if (ok === 'gs-more') ovGsMore(b);
        return;
      }
      if ((b = t.closest('[data-biz]'))) { e.preventDefault(); bizGo(b.getAttribute('data-biz')); return; }
      if ((b = t.closest('[data-season-all]'))) { e.preventDefault(); openSeason(); return; }
      if ((b = t.closest('[data-ylmore]'))) { e.preventDefault(); S.ylAll = true; paintYourList(host); return; }
      if ((b = t.closest('[data-fix]'))) {
        e.preventDefault();
        var it = jobByKey(b, b.getAttribute('data-fix'));
        if (!it) return;
        run(it.r || (it.rows && it.rows[0]), fixForJob(it), b);
        return;
      }
      if ((b = t.closest('[data-wn-queue]'))) { e.preventDefault(); if (window.WeeklyNote) WeeklyNote.openQueue(); return; }
      if ((b = t.closest('[data-mr-open]'))) { e.preventDefault(); if (window.CoachReportUI) CoachReportUI.open(); return; }
      if ((b = t.closest('[data-wn-one]'))) { e.preventDefault(); if (window.WeeklyNote) WeeklyNote.openSheet(b.getAttribute('data-wn-one'), { onSent: refresh }); return; }
      if ((b = t.closest('.cl-row[data-id]'))) {
        e.preventDefault();
        if (o.desk || o.wide) select(b.dataset.id); else open(b.dataset.id);
        return;
      }
      if ((b = t.closest('[data-open]'))) { e.preventDefault(); var oid = b.getAttribute('data-open'); if (oid) open(oid); return; }
      if ((b = t.closest('[data-act]'))) {
        e.preventDefault();
        var pg = pageOf(host, b), P = pg._P, r = pg._r;
        if (!P || !r) return;
        run(r, b.dataset.act === 'fix' ? P.fix : P.alt, b);
        return;
      }
      if ((b = t.closest('[data-plan]'))) { e.preventDefault(); var pid = b.getAttribute('data-plan'); if (window.MeetDay && MeetDay.planFor) MeetDay.planFor(pid); return; }
      if ((b = t.closest('[data-busy-keep]'))) {
        e.preventDefault();
        var pg0 = pageOf(host, b), P0 = pg0._P, tj = P0 && P0.top;
        if (tj && tj.type === 'busy' && tj.info && window.BusyWeek) BusyWeek.decline(tj.info.req);
        return;
      }
      if ((b = t.closest('[data-reply]'))) { e.preventDefault(); var pr = pageOf(host, b)._r; if (pr) message(pr, ''); return; }
      if ((b = t.closest('[data-prog]'))) { e.preventDefault(); var pp = pageOf(host, b)._r; if (pp && typeof openAthleteProgram === 'function') openAthleteProgram(pp.athlete.id); return; }
      if ((b = t.closest('[data-blocks]'))) { e.preventDefault(); var pk = pageOf(host, b)._r; if (pk && window.BlockDNA) BlockDNA.open(pk.athlete.id, { from: b }); return; }
      if ((b = t.closest('[data-go="all"]'))) { e.preventDefault(); var pa = pageOf(host, b)._r; if (pa) openAll(pa.athlete.id); return; }
      if ((b = t.closest('[data-career]'))) { e.preventDefault(); var pc = pageOf(host, b)._r; if (pc && window.Career) Career.openForCoach(pc.athlete.id, pc.athlete); return; }
      if ((b = t.closest('[data-card]'))) { e.preventDefault(); if (typeof dkOpenCard === 'function') dkOpenCard(b.dataset.card); return; }
      if ((b = t.closest('[data-cal]'))) { e.preventDefault(); if (typeof dkSetRMode === 'function') dkSetRMode('calendar'); return; }
      // Last, so a name or a face inside a card keeps its own click: Today's cards and lanes open Lifters on the tab
      // that holds their people (data-golist: a view key, empty for All).
      if ((b = t.closest('[data-golist]'))) { e.preventDefault(); var gv = b.getAttribute('data-golist') || null; S.toGroup = b.getAttribute('data-gogroup') || null; if (typeof deskGo === 'function') deskGo('roster', { view: gv }); return; }
    });
    if (o.desk && window.DeskDay) {
      host.addEventListener('submit', function (e) { DeskDay.onSubmit(e, host, ddCtx(host, e.target, o)); });
      host.addEventListener('input', DeskDay.onInput);
      host.addEventListener('keydown', DeskDay.onKeydown);
    }
    host.addEventListener('keydown', function (e) {
      var t = e.target;
      if (!(t && t.classList && t.classList.contains('cl-tab')) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')) return;
      // The timeline's chips (desk-day.js) move among themselves.
      if (t.hasAttribute('data-dd-tl')) {
        var chips = [].slice.call(t.parentNode.querySelectorAll('.cl-tab')), ci = chips.indexOf(t);
        var cn = e.key === 'Home' ? 0 : e.key === 'End' ? chips.length - 1 : (ci + (e.key === 'ArrowRight' ? 1 : -1) + chips.length) % chips.length;
        e.preventDefault(); e.stopPropagation();
        if (chips[cn] && chips[cn] !== t) chips[cn].click();
        var fk = chips[cn] ? chips[cn].getAttribute('data-dd-tl') : '';
        var nt = host.querySelector('.dd-tlc .cl-tab[data-dd-tl="' + fk + '"]'); if (nt) nt.focus({ preventScroll: true });
        return;
      }
      var row = [].slice.call(t.parentNode.querySelectorAll('.cl-tab')), i = row.indexOf(t);
      var n = e.key === 'Home' ? 0 : e.key === 'End' ? row.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + row.length) % row.length;
      e.preventDefault(); e.stopPropagation();
      var to = row[n]; if (!to || to === t) return;
      var tk = to.getAttribute('data-tab') || null;
      if (o.today) { S.yl = tk; S.ylAll = false; paintYourList(host, { focus: true }); }
      else setView(to.classList.contains('is-extra') ? tk : tk, { focus: true });
    });
    // The desk's search is drawn again with its head (a view chosen, a count changed): it listens from the host.
    if (o.desk) {
      var tq = null;
      host.addEventListener('input', function (e) {
        var qi = e.target;
        if (!qi || !qi.classList || !qi.classList.contains('cl-q')) return;
        S.q = qi.value; clearTimeout(tq); tq = setTimeout(function () { repaintList(host, o); }, 60);
      });
    }
    var q = o.desk ? null : host.querySelector('.cl-q');
    if (q) {
      var tm = null;
      q.addEventListener('input', function () { S.q = q.value; clearTimeout(tm); tm = setTimeout(function () { repaintList(host, o); }, 60); });
      if (!o.desk) q.addEventListener('keydown', function (e) { if (e.key === 'Escape') { q.value = ''; S.q = ''; repaintList(host, o); q.blur(); } });
    }
  }
  function repaintList(host, o) {
    var M = model(), g = host.querySelector('.cl-groups');
    if (!g) return;
    host._clM = M;
    var ids = []; M.groups.forEach(function (gr) { gr.rows.forEach(function (r) { ids.push(r.athlete.id); }); });
    if (o.desk) S.order = orderOf(M); else if (o.wide) S.order = ids;
    g.innerHTML = o.desk ? lfGroupsHtml(M) : groupsHtml(M, o.wide ? { sel: S.sel } : { phone: true });
    paint(g);
    if (o.desk) { paintPicks(host, { quiet: true }); paintTb(host); if (lfMode() === 'table') paintTable(host); }
  }
  function refresh() {
    if (isDeskNow()) {
      var h = home();
      if (typeof _dk !== 'undefined' && _dk.screen === 'today' && h && h.refresh) { h.refresh(); return; }
      var area = document.getElementById('rosterArea');
      if (area && area.querySelector('.cl-desk') && typeof _dk !== 'undefined' && _dk.screen === 'roster') renderDesk(area);
      return;
    }
    var lp = document.querySelector('[data-pane="lifter"]:not(.hidden)');
    if (lp) { renderPane(); return; }
    // The phone's Home (coach-app.js) and Programs redraw after a fix, like the roster.
    if (window.CoachApp && CoachApp.refresh && CoachApp.refresh()) return;
    if (typeof renderRoster === 'function') renderRoster();
  }
  function offDesk() { S.deskOn = false; }
  // The desk rail's Today count: the jobs still open, the same number as Today's header.
  function openCount() {
    try { var R = rowsNow(true), dm = doneMap(R.q); return clJobs(R.rows, { today: todayIso(), done: dm, toWrite: toWriteOf(R.rows, dm), busy: busyOf(R.rows), formChecksApart: isDeskNow() }).filter(function (it) { return !it.done; }).length; } catch (e) { return null; }
  }

  window.CoachLifters = { blockChanges: blockChanges, model: model, renderToday: renderToday, renderDesk: renderDesk, repaintSide: repaintSide, renderPhone: renderPhone, renderPane: renderPane, open: open, select: select, refresh: refresh, offDesk: offDesk, openCount: openCount,
    teamTilesHtml: teamTilesHtml, paint: paint, renderFirstRun: renderFirstRun, liftWords: liftWords,
    // for the iPhone app's screens (coach-app.js): a job's fix and running it, a message, a lifter's data and charts
    fixForJob: fixForJob, shortLabel: shortLabel, runFix: run, message: message, clLifter: clLifter, chartsHtml: chartsHtml, rowOf: rowOf, selected: function () { return S.sel; },
    clRing: clRing, clTier: clTier, clJobs: clJobs, clTopJob: clTopJob, clTeam: clTeam, clWeeks: clWeeks, clEffort: clEffort, clBw: clBw,
    clGroups: clGroups, clGroupKey: clGroupKey, clLine: clLine, clNumber: clNumber, clWords: clWords, jobText: jobText, toWriteOf: toWriteOf,
    // the desk, v3 (2 Nov): Lifters' tabs and views, New lifters' row, the team's lanes and season, the business line
    setView: setView, newLiftersRowHtml: newLiftersRowHtml,
    // the desk, 9 Dec (the website's lifters.html): the lifter page's tab ('overview' | 'training' | 'progress' | 'meets' |
    // 'notes'), set before a lifter is opened (desk-day.js reviewSession: the session is on Overview), or shown now
    pageTab: function (k, now) { S.tab = LF_TABS.some(function (t) { return t[0] === k; }) ? k : 'overview'; if (now) setTab(S.tab); }, setTab: setTab, clTabCounts: clTabCounts, clViewLine: clViewLine, clViewNumber: clViewNumber, clMeetNumber: clMeetNumber, clLanes: clLanes, clLaneKey: clLaneKey, clRingOf: clRingOf,
    clSeason: clSeason, clBusiness: clBusiness,
    // the list's order as drawn (lanes, worst first; a folded lane left out): every "7 of 20" walks it
    listOrder: function () { return S.order && S.order.length ? S.order.slice() : null; },
    // List or Table, set before Lifters draws (the calendar's own switch names the same three: List · Table · Calendar)
    useMode: function (m) { S.mode = m === 'table' ? 'table' : 'list'; lsSet(LF_MODE_KEY, S.mode === 'table' ? 'table' : null); } };
})();
