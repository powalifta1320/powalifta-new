/* =====================================================================
   coach-staff.js — BETA: assistant coaches, and handing a lifter to another coach (19 Dec 2026).
   The database does the work: sql/migration-coach-staff-2026-12-19.sql (STATUS row 114) and
   sql/migration-coach-handover-2026-12-19.sql (row 115). Until each runs, its part of this module stays hidden.

   HEAD COACH (coach.html, phone You › Coaching and laptop Settings › Assistant coaches):
     - Add an assistant: a coach account by email or @handle; Assistant (view everything, edit programs, message,
       reply to form checks) or View only; all lifters or chosen ones. They accept on their side.
     - Change or remove one at any time: access ends at once.
   ASSISTANT (the same coach.html, their own account): "Helping" on Lifters lists each team they help, whose team it
     is, and its lifters. A lifter opens a sheet: their recent sessions, the program's week, form checks (reply, as an
     Assistant), and the head coach's thread (write, as an Assistant: the lifter sees the assistant's name).
     Invitations to accept sit at the top of the same slot.
   HAND-OVER: "Hand to another coach" in a lifter's menu (laptop) and at the foot of their page (phone). The receiving
     coach accepts (a free seat needed), then the lifter is asked and confirms; then the lifter moves. Waiting
     hand-overs show on Lifters (both coaches) and in Settings › Hand-overs; the lifter confirms on their Coach screen.
   LIFTER (athlete.html, Coach): "Your coaches" (head first, then assistants), and a waiting hand-over to confirm.

   Demo (?demo=1): seeded, no network; actions change only this page (a toast says so). athlete.html?demo=1&handover=1
   shows the lifter's confirm card. Every server call goes through PowaStaff.api (a test swaps it).
   ===================================================================== */
var PowaStaff = (function () {
  'use strict';
  var S = { ov: null, ho: null, coaches: null, staffReady: null, hoReady: null, loading: null, lifter: false, at: 0 };
  function demo() { return !!window._demoMode; }
  function q(name) { try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; } }
  function esc(s) { return typeof escHtml === 'function' ? escHtml(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function first(name) { return String(name || '').trim().split(/\s+/)[0] || 'them'; }
  function say(m) { if (typeof toast === 'function') toast(m); }
  function plural(n, w, many) { return n + ' ' + (n === 1 ? w : (many || w + 's')); }
  function me() { try { return typeof getCurrentUser === 'function' ? getCurrentUser() : (typeof user !== 'undefined' ? user : null); } catch (e) { return null; } }
  function mk(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(label, cls, onClick) { var b = mk('button', cls, label); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; }
  function notReadyErr(e) { return /does not exist|could not find|schema cache|PGRST20[0-9]|42883|42P01/i.test(String((e && (e.message || e.details)) || '') + ' ' + (e && e.code)); }
  function errText(e) {
    var m = String((e && e.message) || e || '');
    if (/ATHLETE_LIMIT_REACHED|INVITE_LIMIT_REACHED/.test(m) && !/: /.test(m.replace(/^[A-Z_]+: /, ''))) return 'No free seat on the plan.';
    if (/aal2_required/.test(m)) return 'Enter your authenticator code first, then try again.';
    if (/failed to fetch|network/i.test(m)) return 'You look offline. Try again when you’re connected.';
    return m.replace(/^[A-Z_]+: /, '') || 'Something went wrong. Try again.';
  }
  var ROLE = { assistant: 'Assistant', viewer: 'View only' };
  var ROLE_SAY = { assistant: 'Sees everything, edits programs, messages, replies to form checks', viewer: 'Sees everything, changes nothing' };
  function beta() { var b = mk('span', 'cst-beta', 'Beta'); return b; }
  function day(iso) {
    if (!iso) return '';
    try { return new Date(String(iso).length <= 10 ? iso + 'T12:00:00' : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (e) { return String(iso).slice(0, 10); }
  }

  // ---------------------------------------------------------------- the server (one place; tests replace it)
  function rpc(name, args) { return window.sb.rpc(name, args || {}).then(function (r) { if (r.error) throw r.error; return r.data; }); }
  var api = {
    overview: function () { return rpc('staff_overview'); },
    invite: function (who, role, all, ids) { return rpc('staff_invite', { p_who: who, p_role: role, p_all: all, p_athletes: ids || [] }); },
    update: function (id, role, all, ids) { return rpc('staff_update', { p_row: id, p_role: role, p_all: all, p_athletes: ids || [] }); },
    accept: function (id) { return rpc('staff_accept', { p_row: id }); },
    remove: function (id) { return rpc('staff_remove', { p_row: id }); },
    coaches: function () { return rpc('my_coaches'); },
    replyFormCheck: function (id, text) { return rpc('staff_reply_form_check', { p_id: id, p_reply: text }); },
    handovers: function () { return rpc('handover_list'); },
    handoverStart: function (aid, to, note) { return rpc('handover_start', { p_athlete: aid, p_to: to, p_note: note || null }); },
    handoverAccept: function (id) { return rpc('handover_accept', { p_id: id }); },
    handoverConfirm: function (id) { return rpc('handover_confirm', { p_id: id }); },
    handoverCancel: function (id) { return rpc('handover_cancel', { p_id: id }); },
    lifter: function (aid, head) {
      var sb = window.sb;
      return Promise.all([
        sb.from('workout_logs').select('id, date, lift, exercise_name, weight, reps, rpe, e1rm').eq('athlete_id', aid).order('date', { ascending: false }).limit(80),
        sb.from('programs').select('id, name, weeks, coach_id, rev, updated_at').eq('athlete_id', aid).maybeSingle(),
        sb.from('form_checks').select('id, lift, note, coach_reply, coach_reply_at, storage_path, created_at').eq('athlete_id', aid).eq('coach_id', head).order('created_at', { ascending: false }).limit(8)
      ]).then(function (r) {
        r.forEach(function (x) { if (x.error) throw x.error; });
        return { logs: r[0].data || [], program: r[1].data || null, formChecks: r[2].data || [] };
      });
    }
  };

  // ---------------------------------------------------------------- demo data (invented names, no network)
  var DEMO_HEAD = 'demo-coach-maya';
  function demoRoster() { try { var u = me(); return (Store.get().athletes || []).filter(function (a) { return !u || a.coachId === u.id; }); } catch (e) { return []; } }
  function demoOverview() {
    return {
      as_head: [
        { id: 'demo-st-1', role: 'assistant', all: true, status: 'active', name: 'Anshul Date', staff_id: 'demo-coach-anshul', invited_as: 'anshul.date', athletes: [], created_at: '2026-11-30T10:00:00Z', accepted_at: '2026-11-30T12:00:00Z' },
        { id: 'demo-st-4', role: 'viewer', all: false, status: 'invited', name: null, staff_id: null, invited_as: '@jo.vance', athletes: demoRoster().slice(0, 2).map(function (a) { return a.id; }), created_at: '2026-12-17T09:00:00Z' }
      ],
      as_staff: [
        { id: 'demo-st-2', role: 'assistant', all: false, status: 'active', head_id: DEMO_HEAD, head_name: 'Maya Okafor', team: 'Okafor Strength',
          lifters: [{ id: 'demo-sl-1', name: 'Leo Brandt' }, { id: 'demo-sl-2', name: 'Ines Duarte' }] },
        { id: 'demo-st-3', role: 'viewer', all: true, status: 'invited', head_id: 'demo-coach-tomas', head_name: 'Tomas Reyes', team: null, lifters: [] }
      ]
    };
  }
  function demoHandovers() {
    var u = me() || {}, r = demoRoster(), a = r[r.length - 1] || { id: 'demo-a3', name: 'A lifter' };
    return [
      { id: 'demo-ho-2', status: 'pending', me: 'to', athlete_id: 'demo-sl-9', athlete_name: 'Rhea Kapoor', from_id: DEMO_HEAD, from_name: 'Maya Okafor', to_id: u.id, to_name: u.name,
        coach_ok: false, lifter_ok: true, note: 'Rhea moves to your city in January. Her meet is in March.', created_at: new Date(Date.now() - 864e5).toISOString() },
      { id: 'demo-ho-1', status: 'pending', me: 'from', athlete_id: a.id, athlete_name: a.name, from_id: u.id, from_name: u.name, to_id: 'demo-coach-kai', to_name: 'Kai Moreno', to_as: '@kai.moreno',
        coach_ok: true, lifter_ok: false, note: null, created_at: new Date(Date.now() - 3 * 864e5).toISOString() }
    ];
  }
  function demoLifterHandover() {
    var u = me() || {};
    return q('handover') === '1' ? [{ id: 'demo-ho-l', status: 'pending', me: 'lifter', athlete_id: u.id, athlete_name: u.name, from_id: u.coachId, from_name: demoCoachName(),
      to_id: 'demo-coach-kai', to_name: 'Kai Moreno', coach_ok: true, lifter_ok: false, note: 'Kai coaches out of your new gym. I’ve walked him through your block.', created_at: new Date(Date.now() - 864e5).toISOString() }] : [];
  }
  function demoCoachName() {
    try { var u = me(); var c = (Store.get().coaches || []).filter(function (x) { return u && x.id === u.coachId; })[0]; if (c && c.name) return c.name; } catch (e) {}
    return 'Your coach';
  }
  function demoCoaches() {
    var u = me() || {};
    return [{ id: u.coachId || 'demo-coach', name: demoCoachName(), role: 'head' }, { id: 'demo-coach-anshul', name: 'Anshul Date', role: 'assistant' }];
  }
  var DEMO_LIFTERS = {
    'demo-sl-1': { sessions: [['squat', 172.5, 3, 8], ['bench', 112.5, 5, 7.5], ['deadlift', 215, 2, 8.5]], prog: 'Meet prep · block 2', week: 5, of: 9,
      fc: { id: 'demo-fc-1', lift: 'squat', note: 'Depth on the last rep? Felt high.', created_at: new Date(Date.now() - 2 * 864e5).toISOString(), coach_reply: null } },
    'demo-sl-2': { sessions: [['bench', 70, 4, 8], ['squat', 120, 5, 7], ['deadlift', 150, 3, 7.5]], prog: 'Strength base', week: 2, of: 6, fc: null }
  };
  function demoLifter(aid) {
    var d = DEMO_LIFTERS[aid] || DEMO_LIFTERS['demo-sl-2'], logs = [];
    d.sessions.forEach(function (s, i) {
      var date = new Date(Date.now() - (i * 2 + 1) * 864e5).toISOString().slice(0, 10);
      for (var k = 0; k < 3; k++) logs.push({ id: aid + '-l' + i + k, date: date, lift: s[0], weight: s[1] - k * 5, reps: s[2], rpe: s[3] - k * 0.5 });
    });
    var day1 = { name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 170, reps: 3, rpe: 8 }, { weight: 160, reps: 4, rpe: 7.5 }] }, { lift: 'bench', sets: [{ weight: 110, reps: 4, rpe: 8 }] }] };
    var day2 = { name: 'Day 2', exercises: [{ lift: 'deadlift', sets: [{ weight: 210, reps: 2, rpe: 8 }] }, { lift: 'other', exerciseName: 'Paused bench', sets: [{ weight: 95, reps: 5, rpe: 7 }] }] };
    var weeks = []; for (var w = 1; w <= d.of; w++) weeks.push(JSON.parse(JSON.stringify({ number: w, days: [day1, day2] })));
    return { logs: logs, program: { id: 'demo-prog-' + aid, name: d.prog, weeks: weeks, coach_id: DEMO_HEAD, _week: d.week }, formChecks: d.fc ? [Object.assign({}, d.fc)] : [] };
  }
  function seedDemoThread(aid, name) {
    try {
      var s = Store.get(), u = me() || {};
      if (!s.messages) s.messages = [];
      if (s.messages.some(function (m) { return m.athleteId === aid && m.coachId === DEMO_HEAD; })) return;
      var t = function (h) { return new Date(Date.now() - h * 3600e3).toISOString(); };
      s.messages.push(
        { id: 'demo-sm-' + aid + '-1', coachId: DEMO_HEAD, athleteId: aid, senderId: DEMO_HEAD, body: 'Top single at 8 today, ' + first(name) + '. Back-offs at 7.5.', createdAt: t(30), readAt: t(29) },
        { id: 'demo-sm-' + aid + '-2', coachId: DEMO_HEAD, athleteId: aid, senderId: aid, body: 'Done. The single moved fast, back-offs felt heavy though.', createdAt: t(26), readAt: t(25) },
        { id: 'demo-sm-' + aid + '-3', coachId: DEMO_HEAD, athleteId: aid, senderId: u.id || 'demo-coach', body: 'Helping Maya with your block from here on. Heavy back-offs after a fast single usually means the rest was short. Take 4 minutes next time.', createdAt: t(4), readAt: null }
      );
    } catch (e) {}
  }

  // ---------------------------------------------------------------- loading
  // Coach: the overview and the hand-overs. Lifter: who coaches them and their hand-overs. Each part on its own:
  // a database with only the first file has assistants and no hand-overs.
  function load(force) {
    if (S.loading && !force) return S.loading;
    if (!force && S.at && Date.now() - S.at < 30e3) return Promise.resolve(S);
    var lifter = isLifterPage();
    S.lifter = lifter;
    if (demo()) {
      if (!S.at) {
        if (lifter) { S.coaches = demoCoaches(); S.ho = demoLifterHandover(); }
        else { S.ov = demoOverview(); S.ho = demoHandovers(); }
      }
      S.staffReady = true; S.hoReady = true; S.at = Date.now();
      return (S.loading = Promise.resolve(S));
    }
    if (!window.sb || !me()) return Promise.resolve(S);
    var part = function (p, ok, bad) { return p.then(ok, function (e) { bad(e); }); };
    S.loading = Promise.all([
      part(lifter ? api.coaches() : api.overview(), function (d) {
        S.staffReady = true;
        if (lifter) S.coaches = Array.isArray(d) ? d : []; else S.ov = d && typeof d === 'object' ? { as_head: d.as_head || [], as_staff: d.as_staff || [] } : { as_head: [], as_staff: [] };
      }, function (e) { if (notReadyErr(e)) S.staffReady = false; else console.warn('PowaStaff overview', e); }),
      part(api.handovers(), function (d) { S.hoReady = true; S.ho = Array.isArray(d) ? d : []; },
        function (e) { if (notReadyErr(e)) S.hoReady = false; else console.warn('PowaStaff handovers', e); })
    ]).then(function () { S.at = Date.now(); S.loading = null; return S; });
    return S.loading;
  }
  function isLifterPage() { return /athlete\.html/.test(location.pathname) || (document.body && document.body.dataset && document.body.dataset.role === 'athlete'); }
  function refresh() { return load(true).then(function () { repaint(); return S; }); }
  // Ready = the migration answered (or the demo). Asking also starts the first read, so a later paint can show it.
  function staffReady() { if (demo()) { if (!S.at) load(); return true; } if (!S.at && !S.loading) load(); return S.staffReady === true; }
  function hoReady() { if (demo()) { if (!S.at) load(); return true; } if (!S.at && !S.loading) load(); return S.hoReady === true; }

  // Who wrote a message (the thread's name line, app.js renderMessageThread).
  function nameOf(id, isHead) {
    if (!id) return '';
    if (!S.at && !S.loading) load();
    var hit = null;
    (S.coaches || []).forEach(function (c) { if (c.id === id) hit = c.name; });
    if (S.ov) {
      (S.ov.as_head || []).forEach(function (r) { if (r.staff_id === id && r.name) hit = r.name; });
      (S.ov.as_staff || []).forEach(function (r) { if (r.head_id === id) hit = r.head_name; });
    }
    return hit || (isHead ? 'Head coach' : 'Assistant coach');
  }

  // ---------------------------------------------------------------- HEAD: assistant coaches
  function headRows() { return (S.ov && S.ov.as_head) || []; }
  function staffLine(r) {
    var scope = r.all ? 'All lifters' : plural((r.athletes || []).length, 'lifter');
    return (r.status === 'invited' ? 'Invited · ' : '') + ROLE[r.role] + ' · ' + scope;
  }
  function teamValue() {
    var rows = headRows(), on = rows.filter(function (r) { return r.status === 'active'; }).length, wait = rows.length - on;
    return rows.length ? (on ? plural(on, 'assistant') : '') + (on && wait ? ' · ' : '') + (wait ? wait + ' invited' : '') : 'None yet';
  }
  function rosterList() {
    var u = me();
    try { return (Store.get().athletes || []).filter(function (a) { return u && a.coachId === u.id; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); } catch (e) { return []; }
  }
  // The team list itself, shared by the phone's sheet and the laptop's Settings panel.
  function teamList(host, after) {
    host.innerHTML = '';
    var rows = headRows();
    if (!rows.length) {
      host.appendChild(mk('p', 'cst-empty', 'Nobody helps with your lifters yet. An assistant is another POWALIFTA coach: they use their own account and never take a seat on your plan.'));
      return;
    }
    var list = mk('div', 'cst-list');
    rows.forEach(function (r) {
      var b = btn('', 'cst-row', function () { openEdit(r, after); });
      b.setAttribute('data-staff', r.id);
      var av = mk('span', 'cst-av');
      var nm = r.name || r.invited_as || 'Invited coach';
      av.textContent = typeof initials === 'function' ? initials(nm.replace(/^@/, '')) : nm.charAt(0).toUpperCase();
      if (typeof avatarHue === 'function') av.classList.add('av-h' + avatarHue(nm));
      var main = mk('span', 'cst-row-main');
      main.appendChild(mk('span', 'cst-row-t', nm));
      main.appendChild(mk('span', 'cst-row-s', staffLine(r)));
      b.appendChild(av); b.appendChild(main);
      b.appendChild(mk('span', 'cst-chev'));
      b.setAttribute('aria-label', nm + ': ' + staffLine(r) + '. Change or remove');
      list.appendChild(b);
    });
    host.appendChild(list);
  }
  function openTeam() {
    load().then(function () {
      if (!staffReady()) { say('Assistant coaches switch on with the next update.'); return; }
      uiSheet('Assistant coaches', function (sheet, close) {
        sheet.classList.add('cst-sheet');
        var h = sheet.querySelector('.ui-sheet-h'); if (h) h.appendChild(beta());
        sheet.appendChild(mk('p', 'ui-sheet-sub', 'Another coach helps with your lifters on their own account. They never see your Clients ledger or private notes, can’t change your plan, invite or remove lifters, and don’t take a seat.'));
        var host = mk('div', 'cst-team');
        sheet.appendChild(host);
        var redraw = function () { teamList(host, redraw); };
        redraw();
        var go = btn('Add an assistant', 'btn btn-primary cst-go', function () { openAdd(redraw); });
        sheet.appendChild(mk('div', 'cst-acts')).appendChild(go);
      }, { cls: 'cst-sheet' });
    });
  }
  // The lifters picker: All, or a checklist of the head's roster.
  function scopePicker(sheet, all, chosen) {
    var box = mk('div', 'cst-scope');
    var seg = mk('div', 'ui-seg cst-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Which lifters');
    var a = btn('All lifters', ''), c = btn('Chosen lifters', '');
    a.setAttribute('role', 'radio'); c.setAttribute('role', 'radio');
    seg.appendChild(a); seg.appendChild(c);
    box.appendChild(seg);
    var list = mk('div', 'cst-picks');
    var roster = rosterList();
    if (!roster.length) list.appendChild(mk('p', 'cst-empty', 'No lifters on your roster yet.'));
    roster.forEach(function (l) {
      var lab = mk('label', 'cst-pick');
      var i = document.createElement('input'); i.type = 'checkbox'; i.value = l.id; i.checked = chosen.indexOf(l.id) >= 0;
      lab.appendChild(i); lab.appendChild(mk('span', 'cst-box')); lab.appendChild(mk('span', 'cst-pick-n', l.name));
      list.appendChild(lab);
    });
    box.appendChild(list);
    var state = { all: !!all };
    var paint = function () {
      a.classList.toggle('on', state.all); c.classList.toggle('on', !state.all);
      a.setAttribute('aria-checked', state.all ? 'true' : 'false'); c.setAttribute('aria-checked', state.all ? 'false' : 'true');
      list.hidden = state.all;
    };
    a.addEventListener('click', function () { state.all = true; paint(); });
    c.addEventListener('click', function () { state.all = false; paint(); });
    paint();
    sheet.appendChild(box);
    return { all: function () { return state.all; }, ids: function () { return [].map.call(list.querySelectorAll('input:checked'), function (x) { return x.value; }); } };
  }
  function rolePicker(sheet, role) {
    var wrap = mk('div', 'cst-roles'); wrap.setAttribute('role', 'radiogroup'); wrap.setAttribute('aria-label', 'Role');
    var cur = role || 'assistant';
    ['assistant', 'viewer'].forEach(function (k) {
      var b = btn('', 'cst-role');
      b.setAttribute('role', 'radio'); b.setAttribute('data-role', k);
      b.appendChild(mk('span', 'cst-role-t', ROLE[k])); b.appendChild(mk('span', 'cst-role-s', ROLE_SAY[k]));
      b.addEventListener('click', function () { cur = k; paint(); });
      wrap.appendChild(b);
    });
    var paint = function () { [].forEach.call(wrap.children, function (b) { var on = b.getAttribute('data-role') === cur; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }); };
    paint();
    sheet.appendChild(wrap);
    return function () { return cur; };
  }
  function field(sheet, label, ph, value) {
    var lab = mk('div', 'cst-field');   // a div: the sheets' own label styles box a <label> and its field together
    var id = 'cst-f-' + Math.random().toString(36).slice(2, 8);
    var l = mk('label', 'cst-field-l', label); l.htmlFor = id;
    lab.appendChild(l);
    var i = document.createElement('input'); i.id = id; i.type = 'text'; i.placeholder = ph || ''; i.value = value || ''; i.autocomplete = 'off'; i.spellcheck = false;
    i.setAttribute('autocapitalize', 'none');
    lab.appendChild(i);
    sheet.appendChild(lab);
    return i;
  }
  function busy(b, on, label) { if (on) { b.setAttribute('aria-busy', 'true'); b.dataset.label = b.textContent; b.textContent = label || 'Working…'; } else { b.removeAttribute('aria-busy'); if (b.dataset.label) b.textContent = b.dataset.label; } }
  function openAdd(after) {
    uiSheet('Add an assistant', function (sheet, close) {
      sheet.classList.add('cst-sheet');
      sheet.appendChild(mk('p', 'ui-sheet-sub', 'Their email, or the handle on their coach page. They accept on their side before they see anything.'));
      var who = field(sheet, 'Coach', 'name@example.com or @handle');
      sheet.appendChild(mk('div', 'cst-h', 'What they can do'));
      var role = rolePicker(sheet, 'assistant');
      sheet.appendChild(mk('div', 'cst-h', 'Which lifters'));
      var scope = scopePicker(sheet, true, []);
      var msg = mk('p', 'cst-msg'); msg.setAttribute('aria-live', 'polite');
      sheet.appendChild(msg);
      var go = btn('Send the invite', 'btn btn-primary cst-go', function () {
        if (go.getAttribute('aria-busy') === 'true') return;
        var v = String(who.value || '').trim();
        if (!v) { msg.textContent = 'Type their email or handle.'; who.focus(); return; }
        if (!scope.all() && !scope.ids().length) { msg.textContent = 'Pick at least one lifter, or all of them.'; return; }
        if (demo()) {
          S.ov.as_head.push({ id: 'demo-st-' + Date.now(), role: role(), all: scope.all(), status: 'invited', name: null, invited_as: v, athletes: scope.all() ? [] : scope.ids(), created_at: new Date().toISOString() });
          close(); say('Demo: nothing is sent. Invite shown as waiting.'); if (after) after(); repaint(); return;
        }
        busy(go, true, 'Sending…'); msg.textContent = '';
        api.invite(v, role(), scope.all(), scope.ids()).then(function (id) {
          busy(go, false);
          if (!id) { msg.textContent = 'No other coach account with that email or handle. Check it, or ask them for the handle on their coach page.'; return; }
          close(); say('Invite sent. They’ll see it under Lifters › Helping.');
          refresh().then(function () { if (after) after(); });
        }).catch(function (e) { busy(go, false); msg.textContent = errText(e); });
      });
      sheet.appendChild(mk('div', 'cst-acts')).appendChild(go);
      setTimeout(function () { try { who.focus({ preventScroll: true }); } catch (e) {} }, 420);
    }, { cls: 'cst-sheet' });
  }
  function openEdit(r, after) {
    var nm = r.name || r.invited_as || 'Invited coach';
    uiSheet(nm, function (sheet, close) {
      sheet.classList.add('cst-sheet');
      sheet.appendChild(mk('p', 'ui-sheet-sub', r.status === 'invited' ? 'Invited ' + day(r.created_at) + '. They haven’t accepted yet, so they see nothing.' : 'Helping since ' + day(r.accepted_at || r.created_at) + '.'));
      sheet.appendChild(mk('div', 'cst-h', 'What they can do'));
      var role = rolePicker(sheet, r.role);
      sheet.appendChild(mk('div', 'cst-h', 'Which lifters'));
      var scope = scopePicker(sheet, r.all, r.athletes || []);
      var msg = mk('p', 'cst-msg'); msg.setAttribute('aria-live', 'polite'); sheet.appendChild(msg);
      var save = btn('Save', 'btn btn-primary cst-go', function () {
        if (save.getAttribute('aria-busy') === 'true') return;
        if (!scope.all() && !scope.ids().length) { msg.textContent = 'Pick at least one lifter, or all of them.'; return; }
        if (demo()) { r.role = role(); r.all = scope.all(); r.athletes = scope.all() ? [] : scope.ids(); close(); say('Demo: saved on this page only.'); if (after) after(); return; }
        busy(save, true, 'Saving…');
        api.update(r.id, role(), scope.all(), scope.ids()).then(function () { close(); say('Saved. It applies straight away.'); refresh().then(function () { if (after) after(); }); })
          .catch(function (e) { busy(save, false); msg.textContent = errText(e); });
      });
      var rm = btn(r.status === 'invited' ? 'Withdraw the invite' : 'Remove ' + first(nm), 'btn btn-ghost cst-remove', function () {
        var go = function () {
          if (demo()) { S.ov.as_head = S.ov.as_head.filter(function (x) { return x.id !== r.id; }); close(); say('Demo: removed on this page only.'); if (after) after(); repaint(); return; }
          api.remove(r.id).then(function () { close(); say(first(nm) + ' no longer sees your lifters.'); refresh().then(function () { if (after) after(); }); })
            .catch(function (e) { msg.textContent = errText(e); });
        };
        if (r.status === 'invited' || typeof uiAskDanger !== 'function') { go(); return; }
        uiAskDanger('Remove ' + nm + '?', 'Their access ends now: they stop seeing your lifters at once. Messages they wrote stay in the threads.', 'Remove ' + first(nm)).then(function (yes) { if (yes) go(); });
      });
      var acts = mk('div', 'cst-acts'); acts.appendChild(save); acts.appendChild(rm); sheet.appendChild(acts);
    }, { cls: 'cst-sheet' });
  }

  // ---------------------------------------------------------------- ASSISTANT: the teams they help
  function staffRows() { return (S.ov && S.ov.as_staff) || []; }
  function teamName(t) { return t.team || (first(t.head_name) + '’s team'); }
  function acceptInvite(t) {
    if (demo()) { t.status = 'active'; t.lifters = [{ id: 'demo-sl-3', name: 'Nils Berg' }]; say('Demo: accepted on this page only.'); repaint(); return; }
    api.accept(t.id).then(function () { say('You’re helping ' + first(t.head_name) + ' now.'); refresh(); }).catch(function (e) { say(errText(e)); });
  }
  function declineInvite(t, leave) {
    var go = function () {
      if (demo()) { S.ov.as_staff = S.ov.as_staff.filter(function (x) { return x.id !== t.id; }); say('Demo: done on this page only.'); repaint(); return; }
      api.remove(t.id).then(function () { say(leave ? 'You’ve left ' + teamName(t) + '.' : 'Declined.'); refresh(); }).catch(function (e) { say(errText(e)); });
    };
    if (!leave || typeof uiAskDanger !== 'function') { go(); return; }
    uiAskDanger('Leave ' + teamName(t) + '?', 'You stop seeing ' + first(t.head_name) + '’s lifters at once. ' + first(t.head_name) + ' can invite you again.', 'Leave').then(function (y) { if (y) go(); });
  }
  // ---------------------------------------------------------------- the slot on Lifters (phone and laptop)
  // Invitations to help, the teams you help (with their lifters) and waiting hand-overs. Nothing while there is none.
  function mount(host) {
    if (!host || !host.appendChild || isLifterPage()) return;
    var slot = host.querySelector(':scope > .cst-slot');
    if (!slot) { slot = mk('div', 'cst-slot'); host.appendChild(slot); }
    load().then(function () { paintSlot(slot); });
  }
  function repaint() { document.querySelectorAll('.cst-slot').forEach(paintSlot); document.querySelectorAll('.cst-lifter-slot').forEach(function (n) { paintLifterSlot(n); }); }
  function sec(title, sub) {
    var h = mk('div', 'cst-sec-h');
    h.appendChild(mk('span', 'cst-sec-t', title));
    h.appendChild(beta());
    if (sub) h.appendChild(mk('span', 'cst-sec-s', sub));
    return h;
  }
  function paintSlot(slot) {
    if (!slot || !slot.isConnected) return;
    slot.innerHTML = '';
    var waiting = hoReady() ? (S.ho || []).filter(function (h) { return h.status === 'pending' && h.me !== 'lifter'; }) : [];
    var teams = staffReady() ? staffRows() : [];
    if (!waiting.length && !teams.length) return;
    if (waiting.length) {
      slot.appendChild(sec('Hand-overs'));
      var hl = mk('div', 'cst-list');
      waiting.forEach(function (h) { hl.appendChild(handoverRow(h)); });
      slot.appendChild(hl);
    }
    if (teams.length) {
      slot.appendChild(sec('Helping', 'Lifters on other coaches’ teams'));
      teams.forEach(function (t) {
        var box = mk('div', 'cst-team-box');
        var head = mk('div', 'cst-team-head');
        head.appendChild(mk('span', 'cst-team-n', teamName(t)));
        head.appendChild(mk('span', 'cst-team-s', (t.team ? t.head_name + ' · ' : '') + ROLE[t.role] + (t.status === 'active' ? ' · ' + plural((t.lifters || []).length, 'lifter') : '')));
        box.appendChild(head);
        if (t.status === 'invited') {
          box.appendChild(mk('p', 'cst-invite-p', first(t.head_name) + ' asked you to help, ' + (ROLE[t.role] || '').toLowerCase() + ', with ' + (t.all ? 'all their lifters' : 'some of their lifters') + '. You use your own account; nothing on your plan changes.'));
          var acts = mk('div', 'cst-acts cst-row-acts');
          acts.appendChild(btn('Accept', 'btn ui-btn-soft cst-accept', function () { acceptInvite(t); }));
          acts.appendChild(btn('Decline', 'btn btn-ghost', function () { declineInvite(t, false); }));
          box.appendChild(acts);
        } else {
          var list = mk('div', 'cst-list');
          (t.lifters || []).forEach(function (l) {
            var b = btn('', 'cst-row', function () { openLifter(t, l); });
            b.setAttribute('data-helped', l.id);
            var av = mk('span', 'cst-av');
            av.textContent = typeof initials === 'function' ? initials(l.name) : String(l.name || '?').charAt(0);
            if (typeof avatarHue === 'function') av.classList.add('av-h' + avatarHue(l.name || '?'));
            var main = mk('span', 'cst-row-main');
            main.appendChild(mk('span', 'cst-row-t', l.name));
            main.appendChild(mk('span', 'cst-row-s', teamName(t)));
            b.appendChild(av); b.appendChild(main); b.appendChild(mk('span', 'cst-chev'));
            list.appendChild(b);
          });
          if (!(t.lifters || []).length) list.appendChild(mk('p', 'cst-empty', 'No lifters chosen for you yet.'));
          box.appendChild(list);
          var leave = btn('Leave this team', 'cst-link', function () { declineInvite(t, true); });
          box.appendChild(leave);
        }
        slot.appendChild(box);
      });
    }
  }

  // ---------------------------------------------------------------- ASSISTANT: one lifter
  var LIFT = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
  function kg(v) { var n = Number(v) || 0; try { if (typeof kgToDisplay === 'function') n = kgToDisplay(n); } catch (e) {} return (Math.round(n * 2) / 2) + ' ' + (typeof unitLabel === 'function' ? unitLabel() : 'kg'); }
  function sessionsOf(logs) {
    var by = {};
    (logs || []).forEach(function (l) { (by[l.date] = by[l.date] || []).push(l); });
    return Object.keys(by).sort().reverse().slice(0, 4).map(function (d) {
      var top = {};
      by[d].forEach(function (l) { var k = l.lift === 'other' || !LIFT[l.lift] ? (l.exercise_name || 'Accessory') : LIFT[l.lift]; if (!top[k] || Number(l.weight) > Number(top[k].weight)) top[k] = l; });
      return { date: d, sets: by[d].length, tops: Object.keys(top).slice(0, 3).map(function (k) { var l = top[k]; return k + ' ' + kg(l.weight) + ' × ' + l.reps + (l.rpe ? ' @ ' + l.rpe : ''); }) };
    });
  }
  function weekOf(prog) {
    if (!prog || !Array.isArray(prog.weeks) || !prog.weeks.length) return null;
    var w = prog._week || 1;
    if (!prog._week) {   // the first week with a set not yet done
      for (var i = 0; i < prog.weeks.length; i++) {
        var open = (prog.weeks[i].days || []).some(function (d) { return (d.exercises || []).some(function (e) { return (e.sets || []).some(function (s) { return !s.completed; }); }); });
        if (open) { w = i + 1; break; }
      }
    }
    return { n: w, of: prog.weeks.length, days: (prog.weeks[w - 1] || {}).days || [] };
  }
  function exLine(e) {
    var name = LIFT[e.lift] || e.exerciseName || e.name || 'Exercise';
    var sets = (e.sets || []).map(function (s) { return (s.weight ? kg(s.weight) + ' × ' : '') + esc(String(s.reps || '')) + (s.rpe ? ' @ ' + esc(String(s.rpe)) : ''); });
    return { name: name, sets: sets.join(' · ') };
  }
  // A week of the program: read, step between weeks, and (an assistant) change load, reps and RPE of the sets not yet
  // lifted. Saved as one write with the program's rev (programs_rev_guard): a change made meanwhile by the head
  // coach is never overwritten. The program stays the head's (programs_staff_update keeps coach_id).
  function programWeek(box, prog, canWrite, t) {
    var st = { w: null, edit: false };
    var paint = function () {
      box.innerHTML = '';
      var wk = weekOf(prog);
      if (st.w == null && wk) st.w = wk.n;
      var head = mk('div', 'cst-h cst-prog-h');
      head.appendChild(mk('span', '', prog ? (prog.name || 'Program') + (wk ? ' · week ' + st.w + ' of ' + wk.of : '') : 'Program'));
      box.appendChild(head);
      if (!wk) { box.appendChild(mk('p', 'cst-empty', 'No program written yet.')); return; }
      var days = (prog.weeks[st.w - 1] || {}).days || [];
      if (!st.edit && wk.of > 1) {
        var nav = mk('div', 'cst-wnav');
        var prev = btn('Week ' + (st.w - 1), 'cst-link', function () { st.w--; paint(); }); prev.hidden = st.w <= 1;
        var next = btn('Week ' + (st.w + 1), 'cst-link', function () { st.w++; paint(); }); next.hidden = st.w >= wk.of;
        nav.appendChild(prev); nav.appendChild(next); box.appendChild(nav);
      }
      var pl = mk('div', 'cst-plist');
      days.forEach(function (dd) {
        var dv = mk('div', 'cst-pday');
        dv.appendChild(mk('div', 'cst-pday-n', dd.name || 'Day'));
        (dd.exercises || []).forEach(function (e) {
          var r = mk('div', 'cst-pex');
          r.appendChild(mk('span', 'cst-pex-n', LIFT[e.lift] || e.exerciseName || e.name || 'Exercise'));
          if (!st.edit) { var s = mk('span', 'cst-pex-s'); s.innerHTML = exLine(e).sets; r.appendChild(s); }
          else {
            var sets = mk('div', 'cst-esets');
            (e.sets || []).forEach(function (set, i) {
              var row = mk('div', 'cst-eset' + (set.completed ? ' is-done' : ''));
              row.appendChild(mk('span', 'cst-eset-n', String(i + 1)));
              if (set.completed) { row.appendChild(mk('span', 'cst-eset-done', exLine({ sets: [set] }).sets.replace(/<[^>]+>/g, '') + ' · lifted')); sets.appendChild(row); return; }
              [['weight', typeof unitLabel === 'function' ? unitLabel() : 'kg', set.weight ? (typeof kgToDisplay === 'function' ? kgToDisplay(set.weight) : set.weight) : ''], ['reps', 'reps', set.reps], ['rpe', 'RPE', set.rpe]].forEach(function (f) {
                var lab = mk('span', 'cst-ef');
                var inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.value = f[2] == null ? '' : String(f[2]);
                inp.setAttribute('aria-label', 'Set ' + (i + 1) + ' ' + f[1]);
                inp.addEventListener('change', function () {
                  var v = String(inp.value || '').trim().replace(',', '.'), n = Number(v);
                  if (v === '') { delete set[f[0]]; return; }
                  if (!isFinite(n) || n < 0) { inp.value = f[2] == null ? '' : String(f[2]); return; }
                  if (f[0] === 'weight') set.weight = typeof displayToKg === 'function' ? displayToKg(n) : n;
                  else if (f[0] === 'reps') set.reps = Math.min(100, Math.round(n));
                  else set.rpe = Math.min(10, Math.max(1, Math.round(n * 2) / 2));
                  st.dirty = true;
                });
                lab.appendChild(inp); lab.appendChild(mk('span', 'cst-ef-u', f[1]));
                row.appendChild(lab);
              });
              sets.appendChild(row);
            });
            r.appendChild(sets);
          }
          dv.appendChild(r);
        });
        pl.appendChild(dv);
      });
      box.appendChild(pl);
      if (!canWrite) return;
      var acts = mk('div', 'cst-acts');
      if (!st.edit) {
        acts.appendChild(btn('Edit week ' + st.w, 'btn ui-btn-soft cst-edit', function () { st.before = JSON.stringify(prog.weeks); st.edit = true; st.dirty = false; paint(); }));
      } else {
        var save = btn('Save week ' + st.w, 'btn btn-primary cst-go', function () {
          if (save.getAttribute('aria-busy') === 'true') return;
          if (!st.dirty) { st.edit = false; paint(); return; }
          if (demo()) { st.edit = false; paint(); say('Demo: saved on this page only. ' + first(t.head_name) + ' would see it at once.'); return; }
          busy(save, true, 'Saving…');
          window.sb.from('programs').update({ weeks: prog.weeks, rev: prog.rev, updated_at: new Date().toISOString() }).eq('id', prog.id).select('rev').maybeSingle().then(function (r) {
            if (r.error) throw r.error;
            if (!r.data) throw new Error('Not saved: you may no longer help with this lifter.');
            prog.rev = r.data.rev; st.edit = false; paint(); say('Saved. ' + first(t.head_name) + ' and the lifter see it now.');
          }).catch(function (e) {
            busy(save, false);
            say(/powa_rev_conflict|PT409/.test(String((e && (e.message || e.code)) || '')) ? 'Someone changed this program meanwhile. Close it and open it again, then make your change.' : errText(e));
          });
        });
        acts.appendChild(save);
        acts.appendChild(btn('Cancel', 'btn btn-ghost', function () { prog.weeks = JSON.parse(st.before); st.edit = false; paint(); }));
        box.appendChild(mk('p', 'cst-note', 'Sets already lifted stay as they were. ' + first(t.head_name) + ' sees every change.'));
      }
      box.appendChild(acts);
    };
    paint();
  }
  function openLifter(t, l) {
    var u = me() || {}, canWrite = t.role === 'assistant';
    uiSheet(l.name, function (sheet, close) {
      sheet.classList.add('cst-sheet', 'cst-lifter');
      var sub = mk('p', 'ui-sheet-sub');
      sub.textContent = teamName(t) + ' · You’re ' + (canWrite ? 'an assistant' : 'view only') + '. ' + first(t.head_name) + ' is their coach.';
      sheet.appendChild(sub);
      var body = mk('div', 'cst-lbody'); body.textContent = 'Loading…';
      sheet.appendChild(body);
      var got = demo() ? Promise.resolve(demoLifter(l.id)) : api.lifter(l.id, t.head_id);
      got.then(function (d) {
        body.innerHTML = '';
        // the program's week (an assistant edits its sets not yet lifted)
        var progBox = mk('div', 'cst-prog');
        body.appendChild(progBox);
        programWeek(progBox, d.program, canWrite, t);
        // recent sessions
        var ss = sessionsOf(d.logs);
        body.appendChild(mk('div', 'cst-h', 'Recent sessions'));
        if (!ss.length) body.appendChild(mk('p', 'cst-empty', 'Nothing logged yet.'));
        else {
          var sl = mk('div', 'cst-list');
          ss.forEach(function (s) {
            var r = mk('div', 'cst-row is-static');
            var main = mk('span', 'cst-row-main');
            main.appendChild(mk('span', 'cst-row-t', day(s.date) + ' · ' + plural(s.sets, 'set')));
            main.appendChild(mk('span', 'cst-row-s', s.tops.join(' · ')));
            r.appendChild(main); sl.appendChild(r);
          });
          body.appendChild(sl);
        }
        // form checks
        if ((d.formChecks || []).length) {
          body.appendChild(mk('div', 'cst-h', 'Form checks'));
          d.formChecks.forEach(function (fc) { body.appendChild(formCheckBox(fc, canWrite)); });
        }
        // the thread
        body.appendChild(mk('div', 'cst-h', 'Messages with ' + first(l.name)));
        var th = mk('div', 'cst-thread');
        body.appendChild(th);
        if (demo()) seedDemoThread(l.id, l.name);
        if (typeof renderMessageThread === 'function') {
          renderMessageThread(th, { coachId: t.head_id, athleteId: l.id, viewerId: u.id, otherName: l.name, live: canWrite, markRead: false, weaveNotes: false, noVoice: true,
            closedText: canWrite ? null : 'View only: you can read this thread, not write in it.',
            emptyText: 'No messages yet. ' + (canWrite ? 'What you write here shows as from you, in ' + first(t.head_name) + '’s thread.' : '') });
        }
      }).catch(function (e) { body.textContent = ''; body.appendChild(mk('p', 'cst-msg', 'Couldn’t load: ' + errText(e))); });
    }, { cls: 'cst-sheet cst-lifter' });
  }
  function formCheckBox(fc, canWrite) {
    var box = mk('div', 'cst-fc');
    box.appendChild(mk('div', 'cst-fc-t', (LIFT[fc.lift] || 'Lift') + ' · ' + day(fc.created_at)));
    if (fc.note) box.appendChild(mk('p', 'cst-fc-note', '“' + fc.note + '”'));
    if (fc.storage_path && !demo() && window.DB && DB.formCheckSignedUrl) {
      var watch = btn('Watch the clip', 'cst-link', function () {
        DB.formCheckSignedUrl(fc.storage_path).then(function (url) { if (url) window.open(url, '_blank', 'noopener'); else say('Couldn’t open the clip.'); }).catch(function () { say('Couldn’t open the clip.'); });
      });
      box.appendChild(watch);
    }
    if (fc.coach_reply) { box.appendChild(mk('p', 'cst-fc-reply', fc.coach_reply)); return box; }
    if (!canWrite) { box.appendChild(mk('p', 'cst-empty', 'Waiting for a reply.')); return box; }
    var ta = document.createElement('textarea'); ta.className = 'cst-ta'; ta.rows = 2; ta.placeholder = 'Your reply'; ta.setAttribute('aria-label', 'Reply to this form check');
    box.appendChild(ta);
    var send = btn('Reply', 'btn ui-btn-soft cst-reply', function () {
      var v = String(ta.value || '').trim(); if (!v) { ta.focus(); return; }
      if (demo()) { fc.coach_reply = v; box.replaceWith(formCheckBox(fc, canWrite)); say('Demo: nothing is sent.'); return; }
      busy(send, true, 'Sending…');
      api.replyFormCheck(fc.id, v).then(function () { fc.coach_reply = v; box.replaceWith(formCheckBox(fc, canWrite)); say('Reply sent.'); })
        .catch(function (e) { busy(send, false); say(errText(e)); });
    });
    box.appendChild(send);
    return box;
  }

  // ---------------------------------------------------------------- HAND-OVER
  function hoStatus(h) {
    if (h.status === 'done') return 'Done ' + day(h.closed_at);
    if (h.status === 'cancelled') return 'Cancelled' + (h.cancelled_by === 'from' ? ' by ' + first(h.from_name) : h.cancelled_by === 'to' ? ' by ' + first(h.to_name) : h.cancelled_by === 'lifter' ? ' by ' + first(h.athlete_name) : '');
    // In order: the new coach accepts, then the lifter is asked (until then the lifter sees nothing of it).
    var toName = h.to_name ? first(h.to_name) : (h.to_as || 'the new coach');
    if (!h.coach_ok) return 'Waiting for ' + (h.me === 'to' ? 'you' : toName) + ' to accept' + (h.me === 'to' ? '' : ', then ' + first(h.athlete_name) + ' confirms');
    return 'Waiting for ' + (h.me === 'lifter' ? 'you' : first(h.athlete_name)) + ' to confirm';
  }
  function hoTitle(h) {
    if (h.me === 'from') return first(h.athlete_name) + ' → ' + (h.to_name || h.to_as);
    if (h.me === 'to') return h.athlete_name + ' from ' + first(h.from_name);
    return 'Move to ' + h.to_name;
  }
  function handoverRow(h) {
    var b = btn('', 'cst-row cst-ho', function () { openHandover(h); });
    b.setAttribute('data-ho', h.id);
    var main = mk('span', 'cst-row-main');
    main.appendChild(mk('span', 'cst-row-t', hoTitle(h)));
    main.appendChild(mk('span', 'cst-row-s', hoStatus(h)));
    b.appendChild(main);
    if (h.status === 'pending' && h.me === 'to' && !h.coach_ok) b.appendChild(mk('span', 'cst-dot'));
    b.appendChild(mk('span', 'cst-chev'));
    return b;
  }
  function stepList(h) {
    var ol = mk('ol', 'cst-steps');
    var F = h.me === 'from' ? 'You' : first(h.from_name), T = h.me === 'to' ? 'You' : (h.to_name ? first(h.to_name) : (h.to_as || 'The new coach')), A = h.me === 'lifter' ? 'You' : first(h.athlete_name);
    [[true, F + ' sent the hand-over', day(h.created_at)],
     [h.coach_ok, T + (T === 'You' ? ' accept' : ' accepts') + ' (needs a free seat)', ''],
     [h.lifter_ok, A + (A === 'You' ? ' confirm' : ' confirms'), ''],
     [h.status === 'done', A + (A === 'You' ? ' move to ' : ' moves to ') + (T === 'You' ? 'you' : T), h.status === 'done' ? day(h.closed_at) : '']].forEach(function (s) {
      var li = mk('li', 'cst-step' + (s[0] ? ' is-done' : ''));
      li.appendChild(mk('span', 'cst-step-m'));
      li.appendChild(mk('span', 'cst-step-t', s[1]));
      if (s[2]) li.appendChild(mk('span', 'cst-step-d', s[2]));
      ol.appendChild(li);
    });
    return ol;
  }
  function whatMoves(h) {
    return h.me === 'lifter'
      ? 'Your training history comes with you: every set, weigh-in, goal, past block and the program you’re on. ' + first(h.from_name) + '’s private notes and payment records stay with ' + first(h.from_name) + '. Your old messages stay readable.'
      : 'Their history goes with them: every logged set, weigh-in, goal, past block and the program they’re on. ' + (h.me === 'from' ? 'Your private notes, your Clients ledger and your thread stay with you; the new coach never sees them.' : 'The old coach’s private notes, payment records and messages stay with them.');
  }
  function act(fn, okWords, after) {
    return fn().then(function (r) { say(typeof okWords === 'function' ? okWords(r) : okWords); return refresh().then(function () { if (after) after(r); }); })
      .catch(function (e) { say(errText(e)); });
  }
  function openHandover(h) {
    uiSheet(h.me === 'lifter' ? 'Move to ' + h.to_name + '?' : 'Hand-over', function (sheet, close) {
      sheet.classList.add('cst-sheet');
      var hd = sheet.querySelector('.ui-sheet-h'); if (hd) hd.appendChild(beta());
      var lead = h.me === 'from' ? 'You’re handing ' + h.athlete_name + ' to ' + (h.to_name || h.to_as) + '.' + (h.to_name ? '' : ' Their name shows here once they accept.')
        : h.me === 'to' ? first(h.from_name) + ' wants to hand ' + h.athlete_name + ' to you.'
        : first(h.from_name) + ' wants to hand you to ' + h.to_name + ' as your new coach.';
      sheet.appendChild(mk('p', 'ui-sheet-sub', lead));
      if (h.note) sheet.appendChild(mk('p', 'cst-quote', '“' + h.note + '”'));
      sheet.appendChild(stepList(h));
      sheet.appendChild(mk('p', 'cst-fine', whatMoves(h)));
      if (h.status !== 'pending') return;
      var acts = mk('div', 'cst-acts');
      var done = function () { close(); };
      var dem = function (patch, words) { Object.assign(h, patch); if (h.coach_ok && h.lifter_ok) { h.status = 'done'; h.closed_at = new Date().toISOString(); } close(); say('Demo: ' + words); repaint(); };
      if (h.me === 'to' && !h.coach_ok) acts.appendChild(btn('Accept ' + first(h.athlete_name), 'btn btn-primary cst-go', function () {
        if (demo()) return dem({ coach_ok: true }, 'accepted on this page only.');
        act(function () { return api.handoverAccept(h.id); }, function (r) { return r === 'done' ? first(h.athlete_name) + ' is on your roster now.' : 'Accepted. ' + first(h.athlete_name) + ' confirms next.'; }, function (r) { done(); if (r === 'done') { try { if (typeof reloadCoachData === 'function') reloadCoachData(); else location.reload(); } catch (e) {} } });
      }));
      if (h.me === 'lifter' && !h.lifter_ok) acts.appendChild(btn('Yes, move me to ' + first(h.to_name), 'btn btn-primary cst-go', function () {
        if (demo()) return dem({ lifter_ok: true }, 'confirmed on this page only.');
        act(function () { return api.handoverConfirm(h.id); }, function (r) { return r === 'done' ? first(h.to_name) + ' is your coach now.' : 'Confirmed. ' + first(h.to_name) + ' accepts next.'; }, function (r) { done(); if (r === 'done') location.reload(); });
      }));
      var cancelLabel = h.me === 'from' ? 'Cancel the hand-over' : h.me === 'to' ? 'Decline' : 'No, stay with ' + first(h.from_name);
      acts.appendChild(btn(cancelLabel, 'btn btn-ghost cst-cancel', function () {
        if (demo()) { h.status = 'cancelled'; h.cancelled_by = h.me; h.closed_at = new Date().toISOString(); close(); say('Demo: cancelled on this page only.'); repaint(); return; }
        act(function () { return api.handoverCancel(h.id); }, 'Cancelled. Nothing moved.', done);
      }));
      sheet.appendChild(acts);
    }, { cls: 'cst-sheet' });
  }
  // From a lifter's menu: send them to another coach.
  function startHandover(aid, name) {
    load().then(function () {
      if (!hoReady()) { say('Handing a lifter to another coach switches on with the next update.'); return; }
      var waiting = (S.ho || []).filter(function (h) { return h.status === 'pending' && h.athlete_id === aid; })[0];
      if (waiting) { openHandover(waiting); return; }
      uiSheet('Hand ' + first(name) + ' to another coach', function (sheet, close) {
        sheet.classList.add('cst-sheet');
        var hd = sheet.querySelector('.ui-sheet-h'); if (hd) hd.appendChild(beta());
        sheet.appendChild(mk('p', 'ui-sheet-sub', 'The other coach accepts (they need a free seat), then ' + first(name) + ' is asked and confirms. Then ' + first(name) + ' moves, with their whole training history and the program they’re on. Your private notes, Clients ledger and messages stay with you. Either side can cancel until then.'));
        var who = field(sheet, 'New coach', 'name@example.com or @handle');
        var note = field(sheet, 'A note for both (optional)', 'Why, and anything the new coach should know');
        note.maxLength = 280;
        var msg = mk('p', 'cst-msg'); msg.setAttribute('aria-live', 'polite'); sheet.appendChild(msg);
        var go = btn('Send the hand-over', 'btn btn-primary cst-go', function () {
          if (go.getAttribute('aria-busy') === 'true') return;
          var v = String(who.value || '').trim();
          if (!v) { msg.textContent = 'Type the new coach’s email or handle.'; who.focus(); return; }
          var u = me() || {};
          if (demo()) {
            (S.ho = S.ho || []).unshift({ id: 'demo-ho-' + Date.now(), status: 'pending', me: 'from', athlete_id: aid, athlete_name: name, from_id: u.id, from_name: u.name, to_name: null, to_as: v, coach_ok: false, lifter_ok: false, note: note.value || null, created_at: new Date().toISOString() });
            close(); say('Demo: nothing is sent. Shown as waiting on Lifters.'); repaint(); return;
          }
          busy(go, true, 'Sending…'); msg.textContent = '';
          api.handoverStart(aid, v, note.value).then(function (id) {
            busy(go, false);
            if (!id) { msg.textContent = 'No other coach account with that email or handle.'; return; }
            close(); say('Sent. The new coach accepts, then ' + first(name) + ' confirms; you’ll see it on Lifters.'); refresh();
          }).catch(function (e) { busy(go, false); msg.textContent = errText(e); });
        });
        sheet.appendChild(mk('div', 'cst-acts')).appendChild(go);
      }, { cls: 'cst-sheet' });
    });
  }
  function openHandovers() {
    load().then(function () {
      uiSheet('Hand-overs', function (sheet) {
        sheet.classList.add('cst-sheet');
        var hd = sheet.querySelector('.ui-sheet-h'); if (hd) hd.appendChild(beta());
        handoverList(sheet);
      }, { cls: 'cst-sheet' });
    });
  }
  function handoverList(host) {
    var all = (S.ho || []).filter(function (h) { return h.me !== 'lifter'; });
    if (!all.length) { host.appendChild(mk('p', 'cst-empty', 'No hand-overs. To move a lifter to another coach, open their menu and choose Hand to another coach.')); return; }
    var list = mk('div', 'cst-list');
    all.forEach(function (h) { list.appendChild(handoverRow(h)); });
    host.appendChild(list);
  }

  // ---------------------------------------------------------------- phone You rows and the laptop's Settings
  var ICON = {
    staff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 5.5 4.8"/></svg>',
    handover: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/></svg>'
  };
  var _youAsked = false;
  function youKick() {
    if (_youAsked || S.at) return;
    _youAsked = true;
    load().then(function () {
      var p = document.querySelector('[data-pane="you"]');
      if (p && !p.classList.contains('hidden') && typeof renderCoachYou === 'function' && !document.documentElement.classList.contains('desk')) renderCoachYou();
    });
  }
  function youRows() {
    youKick();
    var out = [];
    if (staffReady()) out.push({ id: 'youStaff', label: 'Assistant coaches', value: String(headRows().length || ''), icon: ICON.staff, tint: 'iris', onClick: function () { openTeam(); } });
    if (hoReady()) {
      var w = (S.ho || []).filter(function (h) { return h.status === 'pending' && h.me !== 'lifter'; }).length;
      out.push({ id: 'youHandovers', label: 'Hand-overs', value: w ? w + ' waiting' : '', icon: ICON.handover, tint: 'gray', onClick: function () { openHandovers(); } });
    }
    return out;
  }
  function deskSections() {
    var out = [];
    if (staffReady()) out.push(['staff', 'Assistant coaches']);
    if (hoReady()) out.push(['handovers', 'Hand-overs']);
    return out;
  }
  function deskLine(key) {
    if (key === 'staff') return teamValue();
    if (key === 'handovers') { var w = (S.ho || []).filter(function (h) { return h.status === 'pending' && h.me !== 'lifter'; }).length; return w ? w + ' waiting' : 'None waiting'; }
    return '';
  }
  // The laptop panels: the facts and rows; the section's one crimson goes up to the head (desk.js dkSetLiftAction
  // lifts the first ink .dk-actions button).
  function deskStaff(panel, redraw) {
    panel.appendChild(mk('p', 'dk-set-lead cst-lead', 'Another coach helps with your lifters on their own account. Assistant: sees everything, edits programs, messages, replies to form checks. View only: sees, changes nothing. Neither sees your Clients ledger or private notes, changes your plan, invites or removes lifters. They don’t take a seat.'));
    var host = mk('div', 'cst-team cst-desk');
    panel.appendChild(host);
    var again = function () { teamList(host, again); if (redraw) try { redraw(); } catch (e) {} };
    teamList(host, again);
    var acts = mk('div', 'dk-actions');
    var b = (typeof dkBtn === 'function') ? dkBtn('Add an assistant', { cls: 'is-ink', onClick: function () { openAdd(again); } }) : btn('Add an assistant', 'dk-btn is-ink', function () { openAdd(again); });
    acts.appendChild(b);
    panel.appendChild(acts);
    panel.appendChild(mk('p', 'cst-fine', 'Beta. Messages an assistant writes show their name to the lifter. Remove someone and their access ends at once.'));
  }
  function deskHandovers(panel) {
    panel.appendChild(mk('p', 'dk-set-lead cst-lead', 'Move a lifter to another coach: from their menu on Lifters, choose Hand to another coach. The new coach accepts (with a free seat), the lifter confirms, then they move with their history and program. Your notes and ledger stay yours.'));
    var host = mk('div', 'cst-desk');
    handoverList(host);
    panel.appendChild(host);
  }

  // ---------------------------------------------------------------- LIFTER (athlete.html, Coach)
  function paintLifterSlot(slot) {
    if (!slot || !slot.isConnected) return;
    slot.innerHTML = '';
    var waiting = hoReady() ? (S.ho || []).filter(function (h) { return h.status === 'pending' && h.me === 'lifter'; }) : [];
    waiting.forEach(function (h) {
      var card = mk('div', 'cst-lcard');
      var t = mk('div', 'cst-lcard-t'); t.appendChild(mk('span', '', 'Move to ' + h.to_name + '?')); t.appendChild(beta());
      card.appendChild(t);
      card.appendChild(mk('p', 'cst-lcard-s', first(h.from_name) + ' wants to hand you to ' + h.to_name + '. Your history and program come with you. ' + hoStatus(h) + '.'));
      var acts = mk('div', 'cst-acts cst-row-acts');
      if (!h.lifter_ok) acts.appendChild(btn('See and confirm', 'btn btn-primary cst-go', function () { openHandover(h); }));
      else acts.appendChild(btn('See the hand-over', 'btn ui-btn-soft', function () { openHandover(h); }));
      card.appendChild(acts);
      slot.appendChild(card);
    });
    var cs = staffReady() ? (S.coaches || []) : [];
    if (cs.length > 1) {   // just the head coach: the Coach screen already says who that is
      var lab = mk('div', 'cst-lsec');
      lab.appendChild(mk('span', 'cst-sec-t', 'Your coaches'));
      slot.appendChild(lab);
      var list = mk('div', 'cst-list cst-coaches');
      cs.forEach(function (c) {
        var r = mk('div', 'cst-row is-static');
        var av = mk('span', 'cst-av');
        if (c.avatar_url) { var im = document.createElement('img'); im.src = c.avatar_url; im.alt = ''; av.appendChild(im); }
        else { av.textContent = typeof initials === 'function' ? initials(c.name || '?') : String(c.name || '?').charAt(0); if (typeof avatarHue === 'function') av.classList.add('av-h' + avatarHue(c.name || '?')); }
        var main = mk('span', 'cst-row-main');
        main.appendChild(mk('span', 'cst-row-t', c.name || 'Coach'));
        main.appendChild(mk('span', 'cst-row-s', c.role === 'head' ? 'Head coach' : c.role === 'viewer' ? 'Assistant coach · sees your training' : 'Assistant coach · can message you and edit your program'));
        r.appendChild(av); r.appendChild(main);
        list.appendChild(r);
      });
      slot.appendChild(list);
    }
  }
  function mountLifter(area) {
    if (!area) return;
    var slot = area.querySelector('.cst-lifter-slot');
    if (!slot) {
      slot = mk('div', 'cst-lifter-slot');
      var anchor = area.querySelector('.ac-week') || area.querySelector('.coach-bio') || area.querySelector('.coach-head');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(slot, anchor.nextSibling); else area.insertBefore(slot, area.firstChild);
    }
    paintLifterSlot(slot);
    load().then(function () { paintLifterSlot(slot); });
  }
  // The lifter's demo: one message from the assistant in the thread, so the name line shows.
  function seedLifterDemo() {
    try {
      var s = Store.get(), u = me();
      if (!u || !u.coachId || !s.messages || s.messages.some(function (m) { return m.id === 'demo-amsg-staff'; })) return;
      s.messages.push({ id: 'demo-amsg-staff', coachId: u.coachId, athleteId: u.id, senderId: 'demo-coach-anshul',
        body: 'Anshul here, helping your coach this block. Watched your last squat clip: depth is fine, keep the pause honest.',
        createdAt: new Date(Date.now() - 20 * 3600e3).toISOString(), readAt: new Date(Date.now() - 19 * 3600e3).toISOString() });
    } catch (e) {}
  }
  function lifterBoot() {
    if (typeof renderCoach !== 'function' || typeof user === 'undefined' || !user) return false;
    var oc = window.renderCoach;
    window.renderCoach = function () {
      if (demo()) seedLifterDemo();
      var r = oc.apply(this, arguments);
      try {
        var area = document.getElementById('coachArea');
        if (area && user.coachId && area.querySelector('.coach-head')) mountLifter(area);
      } catch (e) { console.error('coach-staff', e); }
      return r;
    };
    return true;
  }
  // The coach page reads its part once after boot, so the head's threads can name an assistant's messages.
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && !isLifterPage()) setTimeout(function () { try { load(); } catch (e) {} }, 2500);
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && isLifterPage()) {
    // after athlete-coach.js wraps renderCoach (it adds the week this slot sits under)
    var tries = 0, t = setInterval(function () { if ((window.renderCoach && lifterBoot()) || ++tries > 60) clearInterval(t); }, 120);
  }

  return {
    api: api, load: load, refresh: refresh, ready: staffReady, handoversReady: hoReady, nameOf: nameOf,
    openTeam: openTeam, openAdd: openAdd, mount: mount, openLifter: openLifter,
    startHandover: startHandover, openHandover: openHandover, openHandovers: openHandovers,
    youRows: youRows, deskSections: deskSections, deskLine: deskLine, deskStaff: deskStaff, deskHandovers: deskHandovers, ICON: ICON,
    mountLifter: mountLifter, _state: S, _sessionsOf: sessionsOf, _weekOf: weekOf, _hoStatus: hoStatus
  };
})();
if (typeof window !== 'undefined') window.PowaStaff = PowaStaff;
