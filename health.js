/* health.js — Apple Health for POWALIFTA (1.3, branch feat/apple-health). iPhone app only.
   Off until the lifter turns it on (You → Apple Health); nothing reads or writes Health before
   that. The web app never sees it, and neither do the demos, except in a Debug build of the app
   (the simulator), where the demo may try it; a Release build never lets the demo near Health.

     weigh-ins in    bodyweight from Health (smart scales, other apps) fills days POWALIFTA has
                     none of; a day with two different weights asks which to keep, and keeps
                     POWALIFTA's if the lifter doesn't say
     weigh-ins out   every weigh-in logged in POWALIFTA goes to Health (sync id powa-bw-<id>);
                     one that came from Health never goes back
     sessions out    a finished session is saved as a strength workout (powa-session-<day>-<date>),
                     with its sets and total lifted; undo takes it back out, finishing again
                     replaces it, so never two
     recovery        last night's sleep and resting heart rate: on Train's "How do you feel
                     today?", on Progress, in check-in questions about sleep, and with the coach
                     only when the lifter shares them (health_daily, migration-health-2026-10-22.sql)
     readiness       resting HR + HRV against the lifter's own 28 days (app.js readinessFrom): a
                     longer rest suggestion between top sets on a low day. Watch data only; an
                     iPhone alone has none and nothing shows (brief 4.2)
     food            calories + protein logged in other apps, as 7-day averages on the cut card;
                     with the coach only under its own switch (nutrition_daily,
                     migration-readiness-cut-2026-10-22.sql). A day with nothing is "not logged"

   The lifter's choices live per account on this device (Health permissions are per device too). */
(function () {
  'use strict';
  const P = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PowaHealth) || null;
  const uidNow = () => ((typeof getCurrentUser === 'function' && getCurrentUser()) || {}).id || '';
  const K = (name) => 'powa-health-' + name + '-' + uidNow();
  const get = (name, d) => { try { const v = localStorage.getItem(K(name)); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const put = (name, v) => { try { localStorage.setItem(K(name), JSON.stringify(v)); } catch (e) {} };
  const r1 = (n) => Math.round(Number(n) * 10) / 10;
  const isoDay = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const daysAgo = (n) => isoDay(Date.now() - n * 86400000);

  let _avail = null, _debug = false;
  async function available() {
    if (_avail != null) return _avail;
    const p = P();
    if (!p) return (_avail = false);
    try {
      const r = await p.isAvailable();
      _debug = !!r.debug;
      _avail = !!r.available && (!window._demoMode || _debug);
    } catch (e) { _avail = false; }
    return _avail;
  }
  // Cheap, synchronous: could this device offer Apple Health at all (for showing the setting)?
  function couldOffer() { return !!P() && document.documentElement.classList.contains('native'); }
  function isOn() { return get('on', false) === true; }

  // ---------------------------------------------------------------- switching on and off
  async function enable() {
    if (!(await available())) return { ok: false, reason: window._demoMode ? 'demo' : 'unavailable' };
    let r;
    try { r = await P().requestAccess(); } catch (e) { return { ok: false, reason: 'error' }; }
    noteAccess(r);
    put('on', true);
    put('since', null);
    // HealthKit can drop its connection for a moment as the permission sheet closes.
    await new Promise(r => setTimeout(r, 500));
    const pulled = await pullWeights();
    await recovery(true);
    await nutrition(true);
    return { ok: true, canWriteWeight: !!r.canWriteWeight, canWriteWorkouts: !!r.canWriteWorkouts, imported: pulled.imported, conflicts: pulled.conflicts };
  }
  // Health off also stops both kinds of sharing. If the server can't be told right now (offline,
  // a hiccup) the switch-off is remembered and retried on the next open / reconnect until the
  // profile really says off: the coach must never keep reading what the screen says is private.
  async function disable() {
    put('on', false);
    const out = { ok: true, pending: [] };
    if (getShare()) { const r = await setShare(false); if (!(r && r.ok)) { markOffPending('health'); out.ok = false; out.pending.push('health'); } }
    if (getShareFood()) { const r = await setShareFood(false); if (!(r && r.ok)) { markOffPending('food'); out.ok = false; out.pending.push('food'); } }
    return out;
  }

  // What iOS let POWALIFTA do. It says whether saving is allowed; reading it never says (a refused
  // read just looks empty), so "can't save" is the only sign the lifter said Don't Allow.
  function noteAccess(r) {
    if (!r || typeof r.canWriteWeight !== 'boolean') return;
    put('access', { weight: !!r.canWriteWeight, workouts: !!r.canWriteWorkouts, at: Date.now() });
  }
  function access() { return get('access', null); }
  function refused() { const a = access(); return !!(a && !a.weight && !a.workouts); }

  // ---------------------------------------------------------------- weigh-ins in
  // The last Health reading of each day, against POWALIFTA's weigh-ins. New days come in;
  // different weights on a day POWALIFTA has are returned as conflicts (once per day).
  function planWeights(samples, mine, decided, imported) {
    const byDay = {};
    (samples || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(s => { if (s && s.day && Number(s.kg) > 0) byDay[s.day] = s; });
    const toImport = [], conflicts = [], updates = [];
    Object.keys(byDay).sort().forEach(day => {
      const s = byDay[day], kg = r1(s.kg);
      const have = (mine || []).find(b => b.date === day);
      if (!have) toImport.push({ day, kg, source: s.source || 'Apple Health' });
      else if (Math.abs(Number(have.weight) - kg) < 0.05) return;
      else if ((imported || {})[have.id]) updates.push({ id: have.id, kg });   // came from Health: follow its latest
      else if (!(decided || {})[day]) conflicts.push({ day, health: kg, source: s.source || 'Apple Health', ours: r1(have.weight), id: have.id });
    });
    return { toImport, conflicts, updates };
  }
  async function pullWeights() {
    const none = { imported: 0, conflicts: [] };
    if (!isOn() || !(await available())) return none;
    const since = get('since', null) || daysAgo(60);
    let res;
    try { res = await P().readWeights({ since }); } catch (e) { return none; }
    const uid = uidNow();
    const mine = (Store.get().bodyweight || []).filter(b => b.athleteId === uid);
    const decided = get('decided', {}), imported = get('imported', {});
    const plan = planWeights(res.samples, mine, decided, imported);
    for (const w of plan.toImport) {
      // An id that says "from Apple Health" on every device (app.js healthBwUid): the AI never sees it.
      const b = { id: typeof healthBwUid === 'function' ? healthBwUid() : uid_('bw'), athleteId: uid, date: w.day, weight: w.kg };
      imported[b.id] = w.kg;   // came from Health at this weight: not sent back unless it's edited
      put('imported', imported);
      Store.update(s => { s.bodyweight = (s.bodyweight || []).concat([b]); });
      try { await persistBw(b); } catch (e) {}
    }
    for (const u of plan.updates) {
      imported[u.id] = u.kg;
      put('imported', imported);
      let b = null;
      Store.update(s => { const x = (s.bodyweight || []).find(y => y.id === u.id); if (x) { x.weight = u.kg; b = Object.assign({}, x); } });
      if (b) { try { await persistBw(b); } catch (e) {} }
    }
    put('since', daysAgo(2));   // re-read the last two days next time (late scale syncs)
    if (plan.toImport.length) { try { syncHomeWidget(); } catch (e) {} }
    return { imported: plan.toImport.length, conflicts: plan.conflicts };
  }
  const uid_ = (p) => (typeof uid === 'function' ? uid(p) : p + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  // The lifter's answer: 'ours' keeps POWALIFTA's number, 'health' takes Health's.
  async function resolveConflict(c, pick) {
    const decided = get('decided', {});
    decided[c.day] = pick === 'health' ? 'health' : 'ours';
    put('decided', decided);
    if (pick !== 'health') return;
    const imported = get('imported', {});
    imported[c.id] = c.health;
    put('imported', imported);
    let b = null;
    Store.update(s => { const x = (s.bodyweight || []).find(y => y.id === c.id); if (x) { x.weight = c.health; b = Object.assign({}, x); } });
    if (b) { try { await persistBw(b); } catch (e) {} }
  }

  // ---------------------------------------------------------------- weigh-ins out
  async function weightSaved(b) {
    if (!b || !isOn() || !(Number(b.weight) > 0)) return;
    // Never a weigh-in from the future into Health (HealthPlugin.writeWeight refuses one too).
    if (typeof weighInDateCheck === 'function' && weighInDateCheck(b.date, typeof todayISO === 'function' ? todayISO() : isoDay(Date.now())) !== 'ok') return;
    // One that came from Health goes back only once the lifter changes it here (then it's theirs).
    const imported = get('imported', {}), imp = imported[b.id];
    if (imp === true || (imp != null && Math.abs(Number(imp) - Number(b.weight)) < 0.05)) return;
    if (imp != null) { delete imported[b.id]; put('imported', imported); }
    if (!(await available())) return;
    try { await P().writeWeight({ kg: Number(b.weight), id: String(b.id), date: b.date }); } catch (e) {}
  }

  // Did this weigh-in come from Apple Health (and still hold Health's number)? The id marks every
  // import since 1.3's release fix; this device's record also covers older imports and a clash the
  // lifter settled in Health's favour. The AI assistant's snapshot leaves these out.
  function fromHealth(b) {
    if (!b) return false;
    if (typeof isHealthBwId === 'function' && isHealthBwId(b.id)) return true;
    const imp = get('imported', {})[b.id];
    return imp === true || (imp != null && Math.abs(Number(imp) - Number(b.weight)) < 0.05);
  }

  // ---------------------------------------------------------------- sessions out
  const dayKey = (cur, date) => String(cur.day.id) + '-' + date;
  // The clock time of each logged set, kept here (sets carry only the day).
  function setLogged(cur, date) {
    if (!cur || !isOn()) return;
    const t = get('times', {}), k = dayKey(cur, date), now = new Date().toISOString();
    t[k] = t[k] ? { first: t[k].first, last: now } : { first: now, last: now };
    const keys = Object.keys(t);
    if (keys.length > 40) keys.sort((a, b) => String(t[a].last).localeCompare(String(t[b].last))).slice(0, keys.length - 40).forEach(x => delete t[x]);
    put('times', t);
  }
  // What a finished day adds up to; null while sets are still to do.
  function sessionWorkout(day, times, nowIso) {
    const sets = (day.exercises || []).flatMap(e => (e.sets || []).map(s => ({ s, e })));
    if (!sets.length || sets.some(x => !x.s.completed && !x.s.skipped)) return null;
    const done = sets.filter(x => x.s.completed && x.e.lift !== 'cardio');
    if (!done.length) return null;
    const totalKg = done.reduce((a, x) => a + (Number(x.s.weight) || 0) * (Number(x.s.reps) || 0), 0);
    const end = times && times.last ? Date.parse(times.last) + 2 * 60000 : Date.parse(nowIso);
    let start = times && times.first ? Date.parse(times.first) - 10 * 60000 : NaN;
    const minMin = Math.max(20, Math.min(120, done.length * 3));
    if (!(start > 0) || end - start < minMin * 60000) start = end - minMin * 60000;   // other devices, or a quick tap-through
    const by = {};
    done.forEach(x => {
      const name = typeof exTitleOf === 'function' ? exTitleOf(x.e) : (x.e.exerciseName || x.e.lift);
      (by[name] = by[name] || []).push((Number(x.s.weight) > 0 ? r1(x.s.weight) + ' kg × ' : '') + x.s.reps);
    });
    const summary = Object.keys(by).map(n => n + ': ' + by[n].join(', ')).join(' · ');
    return { title: day.name || 'Training', sets: done.length, totalKg: Math.round(totalKg * 10) / 10, summary,
      start: new Date(start).toISOString(), end: new Date(end).toISOString(), sig: done.length + ':' + Math.round(totalKg) };
  }
  // Did this phone see the session happen? Only then does it go to Health, at the times it happened (19 Nov). A day
  // logged on another device, ticked off later for a past date, or whose clock times were pruned has no live times
  // here: without this it went in stamped "now", on the wrong day. Such a day is left alone (never written, never
  // deleted: one saved earlier stays as it was).
  function seenLive(times, date) {
    if (!times || !times.last || !(Date.parse(times.last) > 0)) return false;
    return !date || isoDay(Date.parse(times.last)) === date;
  }
  let _sessBusy = false;
  async function sessionChanged(cur, date) {
    if (!cur || !isOn() || _sessBusy) return;
    if (!seenLive(get('times', {})[dayKey(cur, date)], date)) return;
    if (!(await available())) return;
    _sessBusy = true;
    try {
      const k = dayKey(cur, date), saved = get('sessions', {});
      const w = sessionWorkout(cur.day, get('times', {})[k], new Date().toISOString());
      if (w && saved[k] !== w.sig) {
        await P().saveWorkout({ id: k, start: w.start, end: w.end, title: w.title, sets: w.sets, totalKg: w.totalKg, summary: w.summary });
        saved[k] = w.sig; put('sessions', saved);
      } else if (!w && saved[k]) {
        await P().deleteWorkout({ id: k });
        delete saved[k]; put('sessions', saved);
      }
    } catch (e) { /* Health refused (permission off): try again next time */ }
    finally { _sessBusy = false; }
  }

  // ---------------------------------------------------------------- recovery
  function rhrBaseline(samples) {
    // the usual: the median of the days before the latest one (two weeks)
    const days = {};
    (samples || []).forEach(s => { if (s && s.day && Number(s.bpm) > 0 && !(s.day in days)) days[s.day] = Number(s.bpm); });
    const keys = Object.keys(days).sort().reverse();
    const prior = keys.slice(1, 15).map(k => days[k]).sort((a, b) => a - b);
    if (prior.length < 3) return null;
    const mid = Math.floor(prior.length / 2);
    return prior.length % 2 ? prior[mid] : Math.round((prior[mid - 1] + prior[mid]) / 2);
  }
  function cachedRecovery() {
    if (!isOn()) return null;
    const r = get('recovery', null);
    return r && r.day === (typeof todayISO === 'function' ? todayISO() : isoDay(Date.now())) ? r : null;
  }
  async function recovery(force) {
    if (!isOn() || !(await available())) return null;
    const today = typeof todayISO === 'function' ? todayISO() : isoDay(Date.now());
    const c = get('recovery', null);
    const hasData = (x) => !!x && (x.sleepMin != null || x.rhr != null || (x.nights || []).some(n => n.minutes > 0) || (x.rhrDays || []).length > 0);
    // An empty answer is never kept for long: it's read again next time.
    if (!force && c && c.day === today && Date.now() - c.at < 30 * 60000 && hasData(c)) return c;
    const p = P();
    // A read that fails (HealthKit busy, the connection dropping) is tried once more.
    const once = (fn) => fn().catch(() => new Promise(r => setTimeout(r, 700)).then(fn));
    // 35 days of heart data: readiness compares the last days with the lifter's own 28 before them.
    // An app build from before HRV existed rejects readHRV: no HRV, everything else as before.
    const [sl, hr, hv] = await Promise.all([
      once(() => p.readSleep({ nights: 14 })).catch(() => ({ nights: [] })),
      once(() => p.readRestingHeartRate({ days: 35 })).catch(() => ({ samples: [] })),
      (typeof p.readHRV === 'function' ? once(() => p.readHRV({ days: 35 })) : Promise.resolve({ samples: [] })).catch(() => ({ samples: [] }))
    ]);
    const nights = (sl.nights || []).map(n => ({ night: n.night, minutes: Number(n.minutes) || 0 }));
    const hrs = hr.samples || [];
    const latest = hrs[0] || null;
    const rec = {
      day: today, at: Date.now(),
      sleepMin: nights[0] && nights[0].minutes > 0 ? nights[0].minutes : null,
      nights,
      rhr: latest && latest.day >= daysAgo(1) ? Number(latest.bpm) : null,
      rhrBase: rhrBaseline(hrs),
      rhrDays: (() => { const d = {}; hrs.forEach(s => { if (!(s.day in d)) d[s.day] = Number(s.bpm); }); return Object.keys(d).sort().map(k => ({ day: k, bpm: d[k] })); })(),
      hrvDays: hrvDaily(hv.samples)
    };
    rec.readiness = typeof readinessFrom === 'function' ? readinessFrom(heartRows(rec), today) : null;
    put('recovery', rec);
    if (getShare()) { try { await shareRecovery(rec); } catch (e) {} }
    return rec;
  }
  // HRV comes as a few samples a day (a Watch takes them while you sleep): one number a day, the
  // day's average, oldest first.
  function hrvDaily(samples) {
    const by = {};
    (samples || []).forEach(s => { if (s && s.day && Number(s.ms) > 0) (by[s.day] = by[s.day] || []).push(Number(s.ms)); });
    return Object.keys(by).sort().map(d => ({ day: d, ms: Math.round(by[d].reduce((a, v) => a + v, 0) / by[d].length * 10) / 10 }));
  }
  // The heart days readiness reads: [{ day, rhr, hrv }].
  function heartRows(rec) {
    const by = {};
    (rec.rhrDays || []).forEach(x => { (by[x.day] = by[x.day] || { day: x.day }).rhr = x.bpm; });
    (rec.hrvDays || []).forEach(x => { (by[x.day] = by[x.day] || { day: x.day }).hrv = x.ms; });
    return Object.keys(by).sort().map(k => by[k]);
  }
  function cachedReadiness() { const r = cachedRecovery(); return r && r.readiness ? r.readiness : null; }

  // ---------------------------------------------------------------- food (the cut card)
  async function nutrition(force) {
    if (!isOn() || !(await available())) return null;
    const p = P();
    if (typeof p.readNutrition !== 'function') return null;   // an app build from before this
    const today = typeof todayISO === 'function' ? todayISO() : isoDay(Date.now());
    const c = get('food', null);
    if (!force && c && c.day === today && Date.now() - c.at < 30 * 60000) return c;
    let res;
    try { res = await p.readNutrition({ days: 14 }); } catch (e) { return c && c.day === today ? c : null; }
    const days = (res.days || []).filter(d => d && d.day && (Number(d.kcal) > 0 || Number(d.proteinG) > 0))
      .map(d => ({ day: d.day, kcal: Number(d.kcal) > 0 ? Math.round(Number(d.kcal)) : null, proteinG: Number(d.proteinG) > 0 ? Number(d.proteinG) : null }));
    const food = { day: today, at: Date.now(), days };
    put('food', food);
    if (getShareFood() && days.length && !window._demoMode && window.DB && DB.saveNutritionDaily) { try { await DB.saveNutritionDaily(days.slice(0, 14)); } catch (e) {} }
    return food;
  }
  function cachedNutrition() {
    if (!isOn()) return null;
    const f = get('food', null);
    return f && f.day === (typeof todayISO === 'function' ? todayISO() : isoDay(Date.now())) ? f : null;
  }
  function getShareFood() {
    const u = (typeof getCurrentUser === 'function' && getCurrentUser()) || {};
    if (!window._demoMode && typeof u.shareNutrition === 'boolean') return u.shareNutrition;
    return get('share-food', false) === true;
  }
  async function setShareFood(on) {
    const r = await writeShare('food', on);
    if (r && r.ok && on && !window._demoMode) { const f = get('food', null); if (f && f.days && f.days.length) { try { await DB.saveNutritionDaily(f.days); } catch (e) {} } }
    return r;
  }

  // A suggestion for "How do you feel today?" from last night and the heart rate.
  function suggestReadiness(rec) {
    if (!rec || (rec.sleepMin == null && rec.rhr == null)) return null;
    const short = rec.sleepMin != null && rec.sleepMin < 6 * 60;
    const high = rec.rhr != null && rec.rhrBase != null && rec.rhr >= rec.rhrBase + 7;
    if (short || high) return 'rough';
    const great = rec.sleepMin != null && rec.sleepMin >= 8 * 60 && (rec.rhr == null || rec.rhrBase == null || rec.rhr <= rec.rhrBase);
    return great ? 'fresh' : 'normal';
  }
  function sleepText(min) {
    if (!(Number(min) > 0)) return '';
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
  }
  // One line: "Slept 7 h 20 · resting HR 54".
  function recoveryLine(rec) {
    if (!rec) return '';
    const bits = [];
    if (rec.sleepMin != null) bits.push('Slept ' + sleepText(rec.sleepMin));
    if (rec.rhr != null) bits.push('resting HR ' + Math.round(rec.rhr) + (rec.rhrBase != null && Math.abs(rec.rhr - rec.rhrBase) >= 3 ? ' (' + (rec.rhr > rec.rhrBase ? '+' : '−') + Math.abs(Math.round(rec.rhr - rec.rhrBase)) + ')' : ''));
    const s = bits.join(' · ');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  // ---------------------------------------------------------------- sharing with the coach
  // The profile says (profiles.share_health_with_coach); the demo keeps it on this device.
  function getShare() {
    const u = (typeof getCurrentUser === 'function' && getCurrentUser()) || {};
    if (!window._demoMode && typeof u.shareHealth === 'boolean') return u.shareHealth;
    return get('share', false) === true;
  }
  async function setShare(on) {
    const r = await writeShare('health', on);
    if (r && r.ok && on && !window._demoMode) { const rec = get('recovery', null); if (rec) { try { await shareRecovery(rec); } catch (e) {} } }
    return r;
  }
  // One write for both switches. The phone only believes the new value once the server has it:
  // a failed "off" leaves the switch on (true: the coach can still read it) instead of failing open.
  const SHARE = { health: { key: 'share', uKey: 'shareHealth', fn: 'setShareHealth' }, food: { key: 'share-food', uKey: 'shareNutrition', fn: 'setShareNutrition' } };
  async function writeShare(kind, on) {
    const s = SHARE[kind]; on = !!on;
    const u = (typeof getCurrentUser === 'function' && getCurrentUser()) || null;
    const commit = () => { put(s.key, on); if (u) u[s.uKey] = on; if (!on) clearOffPending(kind); };
    if (window._demoMode || !(window.DB && DB[s.fn])) { commit(); return { ok: true }; }
    let r;
    try { r = await DB[s.fn](on); } catch (e) { r = { ok: false, error: e }; }
    r = r || { ok: false };
    // Before the column exists nothing can be shared, so "off" is already true; "on" isn't.
    if (r.ok || (r.notReady && !on)) { commit(); return Object.assign({}, r, { ok: true }); }
    return r;
  }
  const offPending = () => { const v = get('share-off-pending', []); return Array.isArray(v) ? v : []; };
  function markOffPending(kind) { const v = offPending(); if (v.indexOf(kind) < 0) put('share-off-pending', v.concat([kind])); }
  function clearOffPending(kind) { const v = offPending(); if (v.indexOf(kind) >= 0) put('share-off-pending', v.filter(k => k !== kind)); }
  // Retry a switch-off the server hasn't confirmed yet. Returns the kinds still pending.
  let _retrying = false;
  async function retryPendingOff() {
    if (_retrying || window._demoMode || !uidNow()) return offPending();
    _retrying = true;
    try { for (const kind of offPending()) await writeShare(kind, false); }
    finally { _retrying = false; }
    return offPending();
  }
  window.addEventListener('online', () => { retryPendingOff().catch(() => {}); });
  async function shareRecovery(rec) {
    if (window._demoMode || !(window.DB && DB.saveHealthDaily)) return;
    // Enough days for the coach's readiness dot to have the lifter's own baseline (35).
    const rows = [];
    const row = (day) => { let r = rows.find(x => x.day === day); if (!r) { r = { day, sleepMin: null }; rows.push(r); } return r; };
    (rec.nights || []).slice(0, 14).forEach(n => { row(n.night).sleepMin = n.minutes > 0 ? n.minutes : null; });
    (rec.rhrDays || []).slice(-35).forEach(d => { row(d.day).rhr = d.bpm; });
    (rec.hrvDays || []).slice(-35).forEach(d => { row(d.day).hrv = d.ms; });
    if (rows.length) await DB.saveHealthDaily(rows.filter(r => r.sleepMin != null || r.rhr != null || r.hrv != null));
  }

  // ---------------------------------------------------------------- once per open
  // On launch and when the app comes back: pull weigh-ins, refresh recovery, ask about clashes.
  let _refreshing = false, _askedThisLaunch = false;
  async function refresh(onConflicts) {
    if (offPending().length) { try { await retryPendingOff(); } catch (e) {} }
    if (_refreshing || !isOn()) return;
    _refreshing = true;
    try {
      // Once per launch, ask iOS again: it shows nothing when access is settled, and shows the
      // sheet when it isn't (a reinstall, a restored phone), which a read would otherwise just fail on.
      if (!_askedThisLaunch && (await available())) {
        _askedThisLaunch = true;
        try { noteAccess(await P().requestAccess()); } catch (e) {}
        await new Promise(r => setTimeout(r, 400));
      }
      const pulled = await pullWeights();
      await recovery(false);
      await nutrition(false);
      if (pulled.conflicts.length && typeof onConflicts === 'function') onConflicts(pulled.conflicts);
      return pulled;
    } finally { _refreshing = false; }
  }

  window.PowaHealthJS = {
    available, couldOffer, isOn, enable, disable, refresh, pullWeights, resolveConflict, weightSaved, fromHealth, access, refused,
    setLogged, sessionChanged, recovery, cachedRecovery, suggestReadiness, recoveryLine, sleepText,
    getShare, setShare, cachedReadiness, nutrition, cachedNutrition, getShareFood, setShareFood, retryPendingOff, offPending,
    // pure, for tests
    _planWeights: planWeights, _sessionWorkout: sessionWorkout, _seenLive: seenLive, _rhrBaseline: rhrBaseline, _hrvDaily: hrvDaily, _heartRows: heartRows
  };
})();
