/* =====================================================================
   retention.js — keep a lifter's record without a seat, and a fair grace when a roster is over its plan
   (the owner approved both on 14 Dec 2026; sql/migration-retention-2026-12-14.sql, STATUS row 113, does the work).

   COACH (coach.html, phone and laptop):
     - Archive a lifter: PowaRetention.archive(id, name), from the lifter's menu beside Remove from roster. The server
       snapshots their record and ends the link the way Remove does; the seat is free at once. Truthful: the roster
       changes only after the server said yes.
     - Archived: a quiet row at the end of Lifters (PowaRetention.mount(host)) opens the list; a record opens read-only
       (program and blocks as written, notes, sessions up to that day, meets, the Clients ledger) with Invite back.
     - Over the plan: the same slot says how many days are left; once per grace a sheet says what happened and the three
       ways out (upgrade: openUpgradeModal, which is the in-app purchase screen inside the iPhone app; pick who stays;
       archive one by one). After the grace the server keeps the earliest-joined; the coach is told once.
   LIFTER (athlete.html): once, a kind line when a coach archived them, and "invited you back" with Join again.
   Before the migration runs nothing here is offered (every read says not-ready and the module stays quiet).
   Demo (?demo=1): no writes (a toast says so), one archived lifter; &over=1 an over-plan coach; athlete &ended=1 the
   lifter's card. Every server call goes through PowaRetention.api (a test swaps it).
   ===================================================================== */
var PowaRetention = (function () {
  'use strict';
  var S = { roster: null, archives: null, notReady: false, loading: null, shownGrace: false };
  var GRACE_DAYS = 14;
  function demo() { return !!window._demoMode; }
  function q(name) { try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; } }
  function esc(s) { return typeof escHtml === 'function' ? escHtml(s == null ? '' : String(s)) : String(s == null ? '' : s); }
  function first(name) { return String(name || '').trim().split(/\s+/)[0] || 'them'; }
  function day(iso) { if (!iso) return ''; var d = String(iso).slice(0, 10); return typeof fmtDate === 'function' ? fmtDate(d) : d; }
  function say(m) { if (typeof toast === 'function') toast(m); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function notReadyErr(e) { return /does not exist|could not find|schema cache|PGRST20[0-9]|42883|42P01/i.test(String((e && (e.message || e.details)) || '') + ' ' + (e && e.code)); }
  function errText(e) {
    var m = String((e && e.message) || e || '');
    if (/INVITE_LIMIT_REACHED|ATHLETE_LIMIT_REACHED/.test(m)) return 'Your plan is full. Archive someone or upgrade to make room.';
    if (/aal2_required/.test(m)) return 'Enter your authenticator code first, then try again.';
    return m.replace(/^[A-Z_]+: /, '') || 'Something went wrong. Try again.';
  }
  function planLabel(p) { return (typeof TIER_LABELS !== 'undefined' && TIER_LABELS[p]) || ({ free: 'Free', basic: 'Basic', pro: 'Pro', premium: 'Premium' })[p] || 'Free'; }

  // ---------------------------------------------------------------- the server (one place; tests replace it)
  function rpc(name, args) {
    return window.sb.rpc(name, args || {}).then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  var COLS = 'id, athlete_id, athlete_name, reason, program_kept, archived_at, cutoff_date, reinvite_code, reinvite_at, restored_at, scrubbed_at';
  var api = {
    state: function () { return rpc('coach_roster_state').then(function (d) { return Array.isArray(d) ? d[0] : d; }); },
    list: function () { return window.sb.from('coach_archives').select(COLS).is('restored_at', null).order('archived_at', { ascending: false }).then(function (r) { if (r.error) throw r.error; return r.data || []; }); },
    read: function (id) { return window.sb.from('coach_archives').select(COLS + ', snapshot').eq('id', id).maybeSingle().then(function (r) { if (r.error) throw r.error; return r.data; }); },
    archive: function (aid) { return rpc('coach_archive_lifter', { p_athlete: aid }).then(function (d) { return Array.isArray(d) ? d[0] : d; }); },
    invite: function (id) { return rpc('coach_archive_invite', { p_archive: id }); },
    keep: function (ids) { return rpc('coach_roster_keep', { p_keep: ids }).then(function (d) { return Array.isArray(d) ? d[0] : d; }); },
    seen: function () { return rpc('coach_roster_seen'); },
    news: function () { return rpc('my_coach_news'); },
    newsSeen: function () { return rpc('my_coach_news_seen'); },
    join: function (code) { return rpc('claim_invite', { invite_code: code }); }
  };

  // ---------------------------------------------------------------- demo data (no network)
  function demoArchive() {
    var d = new Date(Date.now() - 12 * 864e5).toISOString();
    var weeks = [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 150, reps: 3, rpe: 8 }, { weight: 150, reps: 3, rpe: 8 }] }, { lift: 'bench', sets: [{ weight: 95, reps: 5, rpe: 7 }] }] }] }];
    return {
      id: 'demo-arch-1', athlete_id: 'demo-gone-1', athlete_name: 'Jordan Reyes', reason: 'coach', program_kept: true, archived_at: d, cutoff_date: d.slice(0, 10),
      reinvite_code: null, restored_at: null, scrubbed_at: null,
      snapshot: { v: 1, cutoff: d.slice(0, 10), program: { name: 'Peaking block', weeks: weeks },
        blocks: [{ name: 'Strength block', started_on: '2026-08-04', ended_on: '2026-09-28', weeks: weeks }, { name: 'Base block', started_on: '2026-06-02', ended_on: '2026-07-27', weeks: weeks }],
        coach_notes: [{ body: 'Hips shoot up on heavy pulls: cue chest up off the floor.', created_at: '2026-11-20T10:00:00Z' }],
        session_notes: [{ date: '2026-11-28', note: 'Felt strong', coach_comment: 'Good, hold RPE 8 next week' }],
        sessions: [{ date: '2026-12-01', lift: 'squat', weight: 150, reps: 3, rpe: 8, e1rm: 168 }, { date: '2026-12-01', lift: 'bench', weight: 95, reps: 5, rpe: 7, e1rm: 111 },
          { date: '2026-11-28', lift: 'deadlift', weight: 190, reps: 3, rpe: 8, e1rm: 212 }],
        meets: [{ name: 'Autumn Open', meet_date: '2026-10-18', squat_kg: 165, bench_kg: 105, deadlift_kg: 210 }],
        billing: { package: 'Online coaching', amount_cents: 15000, currency: 'USD', cadence: 'monthly' },
        payments: [{ amount_cents: 15000, currency: 'USD', paid_on: '2026-11-01', period: 'November' }, { amount_cents: 15000, currency: 'USD', paid_on: '2026-10-01', period: 'October' }] }
    };
  }
  function rosterCount() { try { var u = typeof getCurrentUser === 'function' ? getCurrentUser() : null; return (Store.get().athletes || []).filter(function (a) { return !u || !a.coachId || a.coachId === u.id; }).length; } catch (e) { return 0; } }
  function demoState() {
    var n = rosterCount(), over = q('over') === '1';
    var since = new Date(Date.now() - 5 * 864e5).toISOString();
    return { plan: over ? 'free' : 'premium', roster_limit: over ? 3 : null, active: n, over: over && n > 3, grace_started_at: over ? since : null,
      grace_ends_at: over ? new Date(Date.parse(since) + GRACE_DAYS * 864e5).toISOString() : null, days_left: over ? GRACE_DAYS - 5 : null,
      auto_at: null, auto_count: null, seen_at: null, archived: 1 };
  }

  // ---------------------------------------------------------------- loading
  function load(force) {
    if (S.loading && !force) return S.loading;
    if (demo()) { S.roster = demoState(); S.archives = S.archives || (typeof isFreshDemo === 'function' && isFreshDemo() ? [] : [demoArchive()]);   // a brand-new coach has archived nobody
      S.loading = Promise.resolve(); return S.loading; }
    if (!window.sb) { S.notReady = true; return Promise.resolve(); }
    S.loading = Promise.all([api.state(), api.list()]).then(function (r) { S.roster = r[0] || null; S.archives = r[1] || []; S.notReady = false; })
      .catch(function (e) { if (notReadyErr(e)) S.notReady = true; else console.warn('retention load', e); });
    return S.loading;
  }

  // ---------------------------------------------------------------- the slot at the end of Lifters
  // host: the list's container. One .rt-slot, redrawn in place (a re-render of the list makes a new host).
  function mount(host) {
    if (!host || !host.appendChild) return;
    var slot = host.querySelector(':scope > .rt-slot');
    if (!slot) { slot = document.createElement('div'); slot.className = 'rt-slot'; host.appendChild(slot); }
    load().then(function () { paintSlot(slot); });
  }
  function paintSlot(slot) {
    if (!slot || !slot.isConnected) return;
    slot.innerHTML = '';
    if (S.notReady) return;
    var st = S.roster, n = (S.archives || []).length;
    if (st && st.over) {
      var b = el('button', { type: 'button', class: 'rt-over', 'data-rt': 'over' });
      b.appendChild(el('span', { class: 'rt-over-t' }, plural(st.active, 'lifter') + ' on a plan for ' + st.roster_limit));
      b.appendChild(el('span', { class: 'rt-over-s' }, (st.days_left > 0 ? plural(st.days_left, 'day') + ' to choose' : 'Choose today') + ' · See your options'));
      b.addEventListener('click', openGrace);
      slot.appendChild(b);
    }
    if (n) {
      var a = el('button', { type: 'button', class: 'rt-arch', 'data-rt': 'archived' });
      a.appendChild(el('span', {}, 'Archived'));
      a.appendChild(el('b', {}, String(n)));
      a.addEventListener('click', openList);
      slot.appendChild(a);
    }
  }
  function repaint() { document.querySelectorAll('.rt-slot').forEach(paintSlot); }

  // After a write: the roster as the server now has it (removed from this device's copy, the list redrawn).
  function dropFromRoster(ids) {
    try {
      Store.update(function (s) {
        s.athletes = (s.athletes || []).filter(function (a) { return ids.indexOf(a.id) < 0; });
        s.programs = (s.programs || []).filter(function (p) { return ids.indexOf(p.athleteId) < 0; });
      });
    } catch (e) {}
    try { if (typeof renderRoster === 'function') renderRoster(); } catch (e) {}
    try { if (window.ClientsUI && ClientsUI.refresh) ClientsUI.refresh(); } catch (e) {}
    var lp = document.querySelector('section[data-pane="lifter"]');
    if (lp && !lp.classList.contains('hidden')) { var t = document.getElementById('tab-athletes'); if (t) t.click(); }
  }

  // ---------------------------------------------------------------- Archive (from a lifter's menu)
  function archiveWords(f, over) {
    return 'Their seat is free at once. You keep a read-only record: the programs you wrote, your notes, their sessions and meets up to today, and their payments. ' +
      'Coaching ends for ' + f + ' as it would if you removed them: you won’t see anything they log from now on. ' +
      (over ? f + ' keeps the program you wrote, as their own copy.' : 'What happens to your program follows your “When a lifter leaves” setting.') +
      ' You can invite them back later.';
  }
  function archive(aid, name, opts) {
    if (!aid) return;
    var f = first(name);
    load().then(function () {
      if (S.notReady) { say('Archive isn’t switched on yet. Remove from roster still works.'); return; }
      var over = !!(S.roster && S.roster.over);
      uiSheet('Archive ' + (name || 'this lifter') + '?', function (sheet, close) {
        sheet.classList.add('rt-sheet');
        sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, archiveWords(f, over)));
        var go = el('button', { type: 'button', class: 'btn btn-primary rt-go', 'data-rt': 'archive-go' }, 'Archive ' + f);
        var no = el('button', { type: 'button', class: 'btn btn-ghost rt-no' }, 'Cancel');
        go.addEventListener('click', function () {
          if (go.getAttribute('aria-busy') === 'true') return;
          if (demo()) { close(); say('Preview only in demo mode'); return; }
          go.setAttribute('aria-busy', 'true'); go.textContent = 'Archiving…';
          api.archive(aid).then(function () {
            close();
            dropFromRoster([aid]);
            say(f + ' is archived. Their record is under Archived on Lifters.');
            load(true).then(repaint);
            if (opts && opts.onDone) { try { opts.onDone(); } catch (e) {} }
          }).catch(function (e) {
            go.removeAttribute('aria-busy'); go.textContent = 'Archive ' + f;
            say('Not archived: ' + errText(e));
          });
        });
        no.addEventListener('click', close);
        sheet.appendChild(el('div', { class: 'rt-acts' }, go, no));
      }, { cls: 'rt-sheet' });
    });
  }

  // ---------------------------------------------------------------- the archive list and a record
  var REASON = { coach: 'Archived by you', grace_pick: 'Archived to fit your plan (your pick)', grace_auto: 'Archived to fit your plan' };
  function openList() {
    load().then(function () {
      uiSheet('Archived lifters', function (sheet) {
        sheet.classList.add('rt-sheet');
        var list = S.archives || [];
        if (!list.length) { sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'No one is archived. Archive a lifter from their page to free their seat and keep their record.')); return; }
        sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'Read-only records. They don’t use a seat.'));
        var box = el('div', { class: 'rt-list' });
        list.forEach(function (r) {
          var b = el('button', { type: 'button', class: 'rt-row', 'data-arch': r.id });
          b.appendChild(el('span', { class: 'rt-row-n' }, r.athlete_name || 'A former lifter'));
          b.appendChild(el('span', { class: 'rt-row-s' }, (r.scrubbed_at ? 'Deleted their account' : (REASON[r.reason] || 'Archived')) + ' · ' + day(r.archived_at) + (r.reinvite_code ? ' · Invited back' : '')));
          b.addEventListener('click', function () { openRecord(r.id); });
          box.appendChild(b);
        });
        sheet.appendChild(box);
      }, { cls: 'rt-sheet' });
    });
  }
  function money(c, cur) { var v = (Math.round(Number(c) || 0) / 100).toFixed(2); return !cur || cur === 'USD' ? '$' + v : v + ' ' + cur; }
  function kg(v) { return v == null || v === '' ? '–' : (typeof formatWeight === 'function' ? formatWeight(Number(v)) : v + ' kg'); }
  function sec(title, rows) {
    var s = el('div', { class: 'rt-sec' });
    s.appendChild(el('h4', { class: 'rt-sec-h' }, title));
    rows.forEach(function (r) { s.appendChild(typeof r === 'string' ? el('p', { class: 'rt-line' }, r) : r); });
    return s;
  }
  function recordBody(r) {
    var s = r.snapshot || {}, out = [];
    var sess = Array.isArray(s.sessions) ? s.sessions : [];
    var days = {}; sess.forEach(function (x) { if (x && x.date) days[x.date] = (days[x.date] || 0) + 1; });
    var dlist = Object.keys(days).sort().reverse();
    if (s.program || (s.blocks && s.blocks.length)) {
      var pr = [];
      if (s.program) pr.push((s.program.name || 'Program') + ' · ' + plural((s.program.weeks || []).length, 'week') + ' (the program when you archived them)');
      (s.blocks || []).forEach(function (b) { pr.push((b.name || 'Block') + (b.started_on || b.ended_on ? ' · ' + [day(b.started_on), day(b.ended_on)].filter(Boolean).join(' to ') : '')); });
      out.push(sec('Programs you wrote', pr));
    }
    if (!s.scrubbed) {
      out.push(sec('Sessions', dlist.length ? [plural(dlist.length, 'session') + ', ' + plural(sess.length, 'set') + ', last on ' + day(dlist[0])].concat(dlist.slice(0, 5).map(function (d) {
        var top = sess.filter(function (x) { return x.date === d; }).sort(function (a, b) { return (Number(b.e1rm) || 0) - (Number(a.e1rm) || 0); })[0];
        return day(d) + ' · ' + plural(days[d], 'set') + (top ? ' · top ' + (top.lift || top.exercise_name || 'set') + ' ' + kg(top.weight) + ' × ' + (top.reps || '?') + (top.rpe ? ' @' + top.rpe : '') : '');
      })) : ['No sessions logged.']));
      if (s.meets && s.meets.length) out.push(sec('Meets', s.meets.map(function (m) { return (m.name || 'Meet') + ' · ' + day(m.meet_date) + ' · ' + kg(m.squat_kg) + ' / ' + kg(m.bench_kg) + ' / ' + kg(m.deadlift_kg); })));
      var notes = (s.coach_notes || []).slice(0, 5).map(function (n) { return el('p', { class: 'rt-line rt-quote' }, n.body || ''); });
      (s.session_notes || []).slice(0, 3).forEach(function (n) { notes.push(day(n.date) + ' · ' + (n.note || '') + (n.coach_comment ? ' — you: ' + n.coach_comment : '')); });
      if (notes.length) out.push(sec('Notes', notes));
    }
    var pay = Array.isArray(s.payments) ? s.payments : [];
    if (s.billing || pay.length) {
      var total = pay.reduce(function (a, p) { return a + (Number(p.amount_cents) || 0); }, 0);
      var cur = (pay[0] && pay[0].currency) || (s.billing && s.billing.currency) || 'USD';
      out.push(sec('Clients', [s.billing ? (s.billing.package || 'Package') + ' · ' + money(s.billing.amount_cents, s.billing.currency) + ' ' + (s.billing.cadence || '') : '',
        pay.length ? plural(pay.length, 'payment') + ' · ' + money(total, cur) + ' in all · last ' + day(pay[0].paid_on) : 'No payments recorded.'].filter(Boolean)));
    }
    return out;
  }
  function openRecord(id) {
    var get = demo() ? Promise.resolve((S.archives || []).find(function (a) { return a.id === id; })) : api.read(id);
    get.then(function (r) {
      if (!r) { say('This record isn’t there any more.'); return; }
      uiSheet(r.athlete_name || 'A former lifter', function (sheet, close) {
        sheet.classList.add('rt-sheet', 'rt-record');
        sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, r.scrubbed_at
          ? 'They deleted their account, so only what you wrote is kept: the programs and the payments, with no name.'
          : 'Read-only, as it stood on ' + day(r.cutoff_date || r.archived_at) + '. Nothing they log after that comes here.'));
        recordBody(r).forEach(function (n) { sheet.appendChild(n); });
        if (r.scrubbed_at || !r.athlete_id) return;
        var res = el('div', { class: 'rt-invite', 'aria-live': 'polite' });
        var go = el('button', { type: 'button', class: 'btn btn-primary rt-go', 'data-rt': 'invite-back' }, r.reinvite_code ? 'Show the invite' : 'Invite ' + first(r.athlete_name) + ' back');
        go.addEventListener('click', function () {
          if (go.getAttribute('aria-busy') === 'true') return;
          if (demo()) { say('Preview only in demo mode'); return; }
          go.setAttribute('aria-busy', 'true');
          api.invite(r.id).then(function (code) {
            go.removeAttribute('aria-busy');
            r.reinvite_code = code;
            var link = 'https://www.powalifta.com/j/' + code;
            res.innerHTML = '';
            res.appendChild(el('p', { class: 'rt-line' }, first(r.athlete_name) + ' will see your invite in their app. You can also send this link. It holds a seat until they accept.'));
            var row = el('div', { class: 'rt-code' }, el('code', {}, link));
            var cp = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Copy link');
            cp.addEventListener('click', function () { try { navigator.clipboard.writeText(link).then(function () { say('Copied'); }); } catch (e) { say(link); } });
            row.appendChild(cp);
            res.appendChild(row);
            go.remove();
            load(true).then(repaint);
          }).catch(function (e) { go.removeAttribute('aria-busy'); say('Not invited: ' + errText(e)); });
        });
        sheet.appendChild(el('div', { class: 'rt-acts' }, go));
        sheet.appendChild(res);
      }, { cls: 'rt-sheet' });
    }).catch(function (e) { say('Couldn’t open the record: ' + errText(e)); });
  }

  // ---------------------------------------------------------------- over the plan
  function graceWords(st) {
    var ends = st.grace_ends_at ? day(st.grace_ends_at) : '';
    return {
      lead: 'You have ' + plural(st.active, 'lifter') + ' and the ' + planLabel(st.plan) + ' plan has room for ' + st.roster_limit + '. ' +
        'Everything keeps working for ' + (st.days_left > 0 ? plural(st.days_left, 'more day') : 'today') + (ends ? ' (until ' + ends + ')' : '') + '. Nobody loses their training.',
      hold: 'Until you’re within your plan, you can’t add new lifters.',
      after: 'If you don’t choose by then, the ' + st.roster_limit + ' lifters who joined you first stay, and the others are archived. They keep their training and you keep their records. Nothing is deleted.'
    };
  }
  function openGrace() {
    var st = S.roster;
    if (!st || !st.over) return;
    var w = graceWords(st);
    uiSheet('Your roster is bigger than your plan', function (sheet, close) {
      sheet.classList.add('rt-sheet');
      sheet.appendChild(el('p', { class: 'ui-sheet-sub', 'data-rt': 'grace-lead' }, w.lead));
      sheet.appendChild(el('p', { class: 'rt-line' }, w.hold));
      var up = el('button', { type: 'button', class: 'btn btn-primary rt-go', 'data-rt': 'upgrade' }, 'Upgrade your plan');
      up.addEventListener('click', function () { close(); if (typeof openUpgradeModal === 'function') openUpgradeModal('roster'); });
      var pick = el('button', { type: 'button', class: 'btn btn-ghost', 'data-rt': 'pick' }, 'Pick who stays');
      pick.addEventListener('click', function () { close(); openPick(); });
      var one = el('button', { type: 'button', class: 'btn btn-ghost', 'data-rt': 'one-by-one' }, 'Archive lifters one by one');
      one.addEventListener('click', function () { close(); var t = document.getElementById('tab-athletes'); if (t) t.click(); say('Open a lifter, then Archive from their menu.'); });
      sheet.appendChild(el('div', { class: 'rt-acts rt-col' }, up, pick, one));
      sheet.appendChild(el('p', { class: 'rt-fine' }, w.after));
    }, { cls: 'rt-sheet' });
    markSeen();
  }
  function markSeen() {
    if (demo()) return;
    api.seen().then(function () { if (S.roster) S.roster.seen_at = new Date().toISOString(); }).catch(function () {});
  }
  function openPick() {
    var st = S.roster; if (!st) return;
    var lim = st.roster_limit;
    var people = [];
    try { var u = getCurrentUser(); people = (Store.get().athletes || []).filter(function (a) { return !a.coachId || !u || a.coachId === u.id; }).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); } catch (e) {}
    var picked = {};
    uiSheet('Pick who stays', function (sheet, close) {
      sheet.classList.add('rt-sheet');
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'Your plan has room for ' + lim + '. Everyone you don’t pick is archived: they keep their training and the program you wrote, and you keep their record.'));
      var count = el('p', { class: 'rt-count', 'aria-live': 'polite' });
      var box = el('div', { class: 'rt-list' });
      var go = el('button', { type: 'button', class: 'btn btn-primary rt-go', 'data-rt': 'keep-go' });
      function paint() {
        var k = Object.keys(picked).length;
        count.textContent = k + ' of ' + lim + ' picked';
        count.classList.toggle('is-over', k > lim);
        go.disabled = k > lim;
        go.textContent = k > lim ? 'Pick ' + (k - lim) + ' fewer' : 'Keep ' + k + ', archive ' + (people.length - k);
      }
      people.forEach(function (a) {
        var lab = el('label', { class: 'rt-pick' });
        var cb = el('input', { type: 'checkbox', value: a.id, 'aria-label': a.name });
        cb.addEventListener('change', function () { if (cb.checked) picked[a.id] = 1; else delete picked[a.id]; paint(); });
        lab.appendChild(cb); lab.appendChild(el('i', { class: 'rt-box', 'aria-hidden': 'true' })); lab.appendChild(el('span', {}, a.name || 'Lifter'));
        box.appendChild(lab);
      });
      go.addEventListener('click', function () {
        var ids = Object.keys(picked);
        if (ids.length > lim || go.getAttribute('aria-busy') === 'true') return;
        if (demo()) { close(); say('Preview only in demo mode'); return; }
        go.setAttribute('aria-busy', 'true'); go.textContent = 'Saving…';
        api.keep(ids).then(function (res) {
          close();
          dropFromRoster(people.map(function (a) { return a.id; }).filter(function (x) { return ids.indexOf(x) < 0; }));
          say('Done: ' + plural((res && res.archived) || 0, 'lifter') + ' archived. You’re within your plan.');
          load(true).then(repaint);
        }).catch(function (e) { go.removeAttribute('aria-busy'); paint(); say('Not saved: ' + errText(e)); });
      });
      sheet.appendChild(count); sheet.appendChild(box); paint();
      sheet.appendChild(el('div', { class: 'rt-acts' }, go));
    }, { cls: 'rt-sheet' });
  }
  function openAutoNotice() {
    var st = S.roster; if (!st) return;
    uiSheet('We kept the lifters who joined you first', function (sheet, close) {
      sheet.classList.add('rt-sheet');
      sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, 'Your 14 days ended, so the first ' + (st.roster_limit || '') + ' lifters to join you are still on your roster. ' +
        plural(st.auto_count || 0, 'other') + ' ' + ((st.auto_count || 0) === 1 ? 'was' : 'were') + ' archived on ' + day(st.auto_at) + ': they keep their training and your program, and their records are under Archived. Invite anyone back when you have room.'));
      var a = el('button', { type: 'button', class: 'btn btn-primary rt-go' }, 'See archived');
      a.addEventListener('click', function () { close(); openList(); });
      var ok = el('button', { type: 'button', class: 'btn btn-ghost' }, 'OK');
      ok.addEventListener('click', close);
      sheet.appendChild(el('div', { class: 'rt-acts' }, a, ok));
    }, { cls: 'rt-sheet' });
    markSeen();
  }
  // Pure: what the coach should be told once. → 'grace' | 'auto' | null.
  function noticeFor(st) {
    if (!st) return null;
    var seen = st.seen_at ? Date.parse(st.seen_at) : 0;
    if (st.over && st.grace_started_at && seen < Date.parse(st.grace_started_at)) return 'grace';
    if (st.auto_at && (st.auto_count || 0) > 0 && seen < Date.parse(st.auto_at)) return 'auto';
    return null;
  }
  function coachBoot() {
    return load(true).then(function () {
      repaint();
      if (S.notReady || S.shownGrace) return;
      var n = noticeFor(S.roster);
      if (!n) return;
      if (document.querySelector('.ui-sheet-veil, .modal-backdrop.open')) return;   // never over another sheet: next visit
      S.shownGrace = true;
      if (n === 'grace') openGrace(); else openAutoNotice();
    });
  }

  // ---------------------------------------------------------------- the lifter's side
  // Pure: the kind words. r: a my_coach_news row.
  function newsWords(r) {
    var c = r.coach_name || 'Your coach', f = first(c);
    if (r.invite_code) return { title: c + ' invited you back', sub: 'Join again to pick up where you left off. Your history comes with you, and ' + f + ' will see your training again from today.', join: 'Join ' + f + ' again' };
    var kept = r.program_kept === true ? ' The program ' + f + ' wrote stays with you as your own copy.' : '';
    if (r.reason === 'coach') return { title: c + ' has ended coaching for now', sub: 'Everything you logged is still yours: your sessions, history and PRs.' + kept + ' ' + f + ' can invite you back any time.' };
    return { title: 'Coaching with ' + c + ' has ended for now', sub: f + '’s roster changed, so your coaching link has ended. Everything you logged is still yours: your sessions, history and PRs.' + kept + ' ' + f + ' can invite you back any time.' };
  }
  function lifterBoot() {
    var get;
    if (demo()) get = Promise.resolve(q('ended') === '1' ? [{ archive_id: 'd1', coach_name: 'Sam Carter', ended_at: new Date().toISOString(), reason: q('invited') === '1' ? 'coach' : 'grace_auto', program_kept: true, invite_code: q('invited') === '1' ? 'K7M2QX' : null, seen: false }] : []);
    else if (!window.sb) return Promise.resolve();
    else get = api.news().catch(function () { return []; });
    return get.then(function (rows) {
      var r = (rows || []).filter(function (x) { return x && x.seen === false; })[0];
      if (!r || document.querySelector('.ui-sheet-veil')) return;
      var w = newsWords(r);
      uiSheet(w.title, function (sheet, close) {
        sheet.classList.add('rt-sheet', 'rt-news');
        sheet.appendChild(el('p', { class: 'ui-sheet-sub' }, w.sub));
        var acts = el('div', { class: 'rt-acts' });
        if (w.join) {
          var j = el('button', { type: 'button', class: 'btn btn-primary rt-go', 'data-rt': 'join-again' }, w.join);
          j.addEventListener('click', function () {
            if (demo()) { close(); say('Preview only in demo mode'); return; }
            j.setAttribute('aria-busy', 'true');
            api.join(r.invite_code).then(function (coach) {
              if (!coach) { j.removeAttribute('aria-busy'); say('That invite isn’t open any more. Ask ' + first(r.coach_name) + ' for a new one.'); return; }
              close(); say('You’re back with ' + first(r.coach_name) + '.'); setTimeout(function () { location.reload(); }, 900);
            }).catch(function (e) { j.removeAttribute('aria-busy'); say('Couldn’t join: ' + errText(e)); });
          });
          acts.appendChild(j);
        }
        var ok = el('button', { type: 'button', class: 'btn ' + (w.join ? 'btn-ghost' : 'btn-primary') }, w.join ? 'Not now' : 'OK');
        ok.addEventListener('click', close);
        acts.appendChild(ok);
        sheet.appendChild(acts);
      }, { cls: 'rt-sheet' });
      if (!demo()) api.newsSeen().catch(function () {});
    });
  }

  // Offered only once the server can do it (row 113 in) — before that, Archive simply isn't in the menus.
  function ready() { return demo() || (!S.notReady && !!S.roster); }
  return { api: api, state: S, ready: ready, load: load, mount: mount, repaint: repaint, archive: archive, openList: openList, openRecord: openRecord,
    openGrace: openGrace, openPick: openPick, coachBoot: coachBoot, lifterBoot: lifterBoot, noticeFor: noticeFor, newsWords: newsWords,
    graceWords: graceWords, archiveWords: archiveWords, recordBody: recordBody };
})();
window.PowaRetention = PowaRetention;
