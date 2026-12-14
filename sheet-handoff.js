/* =====================================================================
   sheet-handoff.js — a program read on /bring-your-spreadsheet, kept on this browser until the coach signs up
   (13 Dec 2026).

   The public page (sheet-preview.js) reads a pasted spreadsheet in the browser and, on "Start free and keep this
   program", writes ONE record to localStorage under KEY. Nothing leaves the browser. After sign-up the coach dashboard
   calls SheetHandoff.take(...) once it has booted: the record goes through the normal template save
   (coach.html importSaveTemplate, the same path as Bring your program in), and is removed only once that save says
   it worked. A failed save keeps it for the next visit (importSaveTemplate already says so, with Try again); a save
   that already happened (Try again worked, or a second tab) is recognised by the program's fingerprint and not
   saved twice.

   The record: { v: 1, kind: 'powa-sheet-template', savedAt, expiresAt (7 days), name, unit, stats, fp, payload }
   where payload is the app's own template payload, exactly what importSaveTemplate stores:
     { weeks: [{ number, days: [{ name, exercises: [{ lift, variant, exerciseName, note,
         sets: [{ weight (kg), reps, rpe, ...rxOf(set) }] }] }] }], setFields }
   Everything read back is checked and rebuilt (numbers as numbers, words cut to length, counts capped): the page and
   this file share an origin, but storage is still treated as untrusted.

   Hand-over for coach.html (not edited here, other work owns it), two lines:
     <script src="sheet-handoff.js"></script>                      (after program-photo.js)
     at the end of _coachReady():
       if (window.SheetHandoff) setTimeout(() => SheetHandoff.take({ save: importSaveTemplate,
         templates: () => (Store.get().programTemplates || []), user, demo: !!window._demoMode }), 1200);
   Pure parts are unit-tested in tests.html ("bring your spreadsheet: the hand-off").
   ===================================================================== */
var SheetHandoff = (function () {
  'use strict';
  var KEY = 'powa-sheet-handoff';
  var DAYS = 7, DAY_MS = 86400000;
  var MAX_CHARS = 1500000;   // about 1.5 MB of JSON: a 16-week, 7-day block is far under it
  var CAP = { weeks: 52, days: 14, exercises: 40, sets: 20 };
  var LIFTS = ['squat', 'bench', 'deadlift', 'push', 'pull', 'legs', 'other', 'cardio'];
  var SET_KEYS_NUM = ['rpeHi', 'pct', 'pctHi', 'weightHi', 'pause', 'accKg', 'off'];
  var SET_KEYS_TXT = ['tempo', 'pauseAt', 'acc', 'accTxt'];

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  // JSON with its keys sorted, so the same program has one fingerprint whatever order a database gives the keys back in.
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  // FNV-1a over the canonical JSON of the weeks: a short, stable fingerprint.
  function fingerprint(weeks) {
    var s = canon(weeks || []), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8) + '-' + s.length.toString(36);
  }
  function cleanSet(x) {
    if (!x || typeof x !== 'object') return null;
    var reps = num(x.reps);
    var out = { weight: Math.max(0, num(x.weight) || 0), reps: reps != null && reps >= 0 ? Math.min(100, Math.round(reps)) : 0, rpe: num(x.rpe) };
    if (out.rpe != null && (out.rpe < 0 || out.rpe > 10)) out.rpe = null;
    if (x.rir) out.rir = true;
    SET_KEYS_NUM.forEach(function (k) { var v = num(x[k]); if (v != null && x[k] !== '' && x[k] != null) out[k] = v; });
    SET_KEYS_TXT.forEach(function (k) { if (x[k] != null && x[k] !== '') out[k] = str(x[k], 40); });
    if (x.cx && typeof x.cx === 'object' && !Array.isArray(x.cx)) {
      var cx = {}, n = 0;
      Object.keys(x.cx).slice(0, 8).forEach(function (k) { var v = str(x.cx[k], 40); if (v && str(k, 20)) { cx[str(k, 20)] = v; n++; } });
      if (n) out.cx = cx;
    }
    return out;
  }
  // The weeks a template keeps, rebuilt field by field. → [] when nothing usable is there.
  function cleanWeeks(weeks) {
    if (!Array.isArray(weeks)) return [];
    return weeks.slice(0, CAP.weeks).map(function (wk, wi) {
      var days = Array.isArray(wk && wk.days) ? wk.days : [];
      return { number: Math.max(1, Math.round(num(wk && wk.number) || wi + 1)), days: days.slice(0, CAP.days).map(function (d, di) {
        var exs = Array.isArray(d && d.exercises) ? d.exercises : [];
        return { name: str(d && d.name, 60) || 'Day ' + (di + 1), exercises: exs.slice(0, CAP.exercises).map(function (ex) {
          var lift = LIFTS.indexOf(ex && ex.lift) >= 0 ? ex.lift : 'other';
          var sets = (Array.isArray(ex && ex.sets) ? ex.sets : []).slice(0, CAP.sets).map(cleanSet).filter(Boolean);
          var o = { lift: lift, variant: str(ex && ex.variant, 40), exerciseName: str(ex && ex.exerciseName, 80), sets: sets };
          if (ex && ex.note) o.note = str(ex.note, 400);
          return o;
        }).filter(function (ex) { return ex.sets.length; }) };
      }).filter(function (d) { return d.exercises.length; }) };
    }).filter(function (w) { return w.days.length; });
  }
  function cleanSetFields(sf) {
    if (!sf || typeof sf !== 'object') return null;
    var on = Array.isArray(sf.on) ? sf.on.filter(function (k) { return ['tempo', 'pause', 'acc'].indexOf(k) >= 0; }) : [];
    var cols = Array.isArray(sf.cols) ? sf.cols.slice(0, 8).map(function (c) { return str(c, 20).trim(); }).filter(Boolean) : [];
    return on.length || cols.length ? { on: on, cols: cols } : null;
  }
  function countSets(weeks) { var n = 0; weeks.forEach(function (w) { w.days.forEach(function (d) { d.exercises.forEach(function (e) { n += e.sets.length; }); }); }); return n; }

  // A record for storage from a template payload. → { ok, json, record } or { ok: false, reason: 'empty' | 'big' }.
  function pack(payload, name, opts) {
    opts = opts || {};
    var now = opts.now || Date.now();
    var weeks = cleanWeeks(payload && payload.weeks);
    if (!weeks.length) return { ok: false, reason: 'empty' };
    var days = weeks.reduce(function (a, w) { return a + w.days.length; }, 0);
    var record = { v: 1, kind: 'powa-sheet-template', savedAt: now, expiresAt: now + DAYS * DAY_MS, name: str(name, 80).trim() || 'Imported program',
      unit: opts.unit === 'lbs' ? 'lbs' : 'kg', stats: { weeks: weeks.length, days: days, sets: countSets(weeks) }, fp: fingerprint(weeks),
      payload: { weeks: weeks, setFields: cleanSetFields(payload && payload.setFields) } };
    var json = JSON.stringify(record);
    if (json.length > MAX_CHARS) return { ok: false, reason: 'big' };
    return { ok: true, json: json, record: record };
  }
  // A stored record back. → { ok, record } or { ok: false, reason: 'none' | 'bad' | 'expired' }.
  function unpack(json, now) {
    if (json == null || json === '') return { ok: false, reason: 'none' };
    if (typeof json !== 'string' || json.length > MAX_CHARS) return { ok: false, reason: 'bad' };
    var r;
    try { r = JSON.parse(json); } catch (e) { return { ok: false, reason: 'bad' }; }
    if (!r || r.v !== 1 || r.kind !== 'powa-sheet-template') return { ok: false, reason: 'bad' };
    var t = now || Date.now();
    if (!(num(r.expiresAt) > t) || num(r.expiresAt) - (num(r.savedAt) || 0) > DAYS * DAY_MS + 1000) return { ok: false, reason: 'expired' };
    var weeks = cleanWeeks(r.payload && r.payload.weeks);
    if (!weeks.length) return { ok: false, reason: 'bad' };
    return { ok: true, record: { name: str(r.name, 80).trim() || 'Imported program', savedAt: num(r.savedAt), expiresAt: num(r.expiresAt), unit: r.unit === 'lbs' ? 'lbs' : 'kg',
      fp: fingerprint(weeks), stats: { weeks: weeks.length, sets: countSets(weeks) }, payload: { weeks: weeks, setFields: cleanSetFields(r.payload.setFields) } } };
  }

  function ls() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }
  // The page: keep it. → { ok, reason? }
  function keep(payload, name, opts) {
    var p = pack(payload, name, opts);
    if (!p.ok) return p;
    var s = ls();
    if (!s) return { ok: false, reason: 'storage' };
    try { s.setItem(KEY, p.json); } catch (e) { return { ok: false, reason: 'storage' }; }
    return { ok: true, record: p.record };
  }
  function peek(now) { var s = ls(); return unpack(s ? s.getItem(KEY) : null, now); }
  function clear() { var s = ls(); try { if (s) s.removeItem(KEY); } catch (e) { /* refused */ } }

  // The dashboard: save the kept program as a template through the normal path.
  //   opts: { save(weeks, name, setFields, forAthlete) → template | null (coach.html importSaveTemplate),
  //           templates() → the coach's templates, user (the signed-in user), demo, now }
  // → Promise of { status: 'skip' | 'none' | 'bad' | 'expired' | 'already' | 'saved' | 'failed', template? }
  function take(opts) {
    opts = opts || {};
    return Promise.resolve().then(function () {
      if (opts.demo || !opts.user || opts.user.userType !== 'coach' || typeof opts.save !== 'function') return { status: 'skip' };
      var r = peek(opts.now);
      if (!r.ok) { if (r.reason !== 'none') clear(); return { status: r.reason }; }
      var rec = r.record;
      var have = (typeof opts.templates === 'function' ? opts.templates() : []) || [];
      if (have.some(function (t) { return t && t.payload && fingerprint(cleanWeeks(t.payload.weeks)) === rec.fp; })) { clear(); return { status: 'already' }; }
      return Promise.resolve(opts.save(rec.payload.weeks, rec.name, rec.payload.setFields, false)).then(function (t) {
        if (t) { clear(); return { status: 'saved', template: t }; }
        return { status: 'failed' };
      }, function () { return { status: 'failed' }; });
    });
  }

  return { KEY: KEY, DAYS: DAYS, MAX_CHARS: MAX_CHARS, fingerprint: fingerprint, cleanWeeks: cleanWeeks, pack: pack, unpack: unpack, keep: keep, peek: peek, clear: clear, take: take };
})();
if (typeof window !== 'undefined') window.SheetHandoff = SheetHandoff;
