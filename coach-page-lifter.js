// coach-page-lifter.js: the lifter's own choices for their coach's public page (14 Dec 2026), loaded by athlete.html.
// Nothing about a lifter is on a coach's page unless the lifter puts it there, here: their meets (off until they turn
// it on), the name shown (first name and initial unless they change it), a few words of their own. Any of it can be
// taken back at any time, also after leaving the coach. The coach only picks which to show
// (sql/migration-coach-page-2026-12-14.sql, coach_page_lifters).
//   CoachPageLifter.youRow()   You › Community › Your coach's page (a coached lifter)
//   CoachPageLifter.open()     the sheet
(function () {
  'use strict';
  var C = window.CoachPageCore;
  var S = { rows: null, ready: null, coachPage: undefined, demoRows: [] };

  function me() { try { if (typeof user !== 'undefined' && user) return user; } catch (e) {} return window._user || null; }
  function demo() { return !!window._demoMode; }
  function coachName() {
    var u = me(); if (!u || !u.coachId) return '';
    var c = ((Store.get() && Store.get().coaches) || []).find(function (x) { return x.id === u.coachId; });
    return c && c.name ? c.name : 'your coach';
  }
  function first(n) { return String(n || '').trim().split(/\s+/)[0] || 'your coach'; }
  function mine() { var u = me(); return (S.rows || []).find(function (r) { return u && r.coach_id === u.coachId; }) || null; }
  function notReady(e) { return /does not exist|could not find|schema cache|PGRST20[0-9]|42P01|42883/i.test(String((e && (e.message || e.details)) || '') + ' ' + (e && e.code)); }

  function load() {
    var u = me();
    if (!u) return Promise.resolve();
    // The demo's coach is Sam Ellis: his page, and only for a lifter he coaches.
    if (demo()) { S.ready = true; S.rows = S.demoRows; S.coachPage = coachName() === 'Sam Ellis' ? { page: { handle: 'sam.ellis', published: true } } : null; return Promise.resolve(); }
    return Promise.all([
      sb.from('coach_page_lifters').select('*').eq('athlete_id', u.id),
      u.coachId ? sb.rpc('coach_page_public', { p_handle: null, p_coach: u.coachId }) : Promise.resolve({ data: null })
    ]).then(function (rs) {
      if (rs[0].error) { S.ready = notReady(rs[0].error) ? false : null; return; }
      S.ready = true; S.rows = rs[0].data || [];
      S.coachPage = rs[1] && !rs[1].error ? rs[1].data : null;
    }).catch(function () { S.ready = null; });
  }
  function upsert(patch) {
    var u = me(), cur = mine();
    var row = Object.assign({ athlete_id: u.id, coach_id: u.coachId, display_name: cur ? cur.display_name : C.defaultShownName(u.name) }, patch);
    if (demo()) {
      var r = cur || {}; Object.assign(r, row); if (!cur) S.demoRows.push(r); S.rows = S.demoRows;
      return Promise.resolve({ ok: true });
    }
    var q = cur ? sb.from('coach_page_lifters').update(patch).eq('athlete_id', u.id).eq('coach_id', u.coachId).select('*').maybeSingle()
      : sb.from('coach_page_lifters').insert(row).select('*').maybeSingle();
    return q.then(function (res) {
      if (res.error) return { ok: false, error: res.error };
      S.rows = (S.rows || []).filter(function (x) { return x.coach_id !== u.coachId; }).concat([res.data]);
      return { ok: true };
    }).catch(function (e) { return { ok: false, error: e }; });
  }
  function remove(coachId) {
    var u = me();
    if (demo()) { S.demoRows = S.demoRows.filter(function (x) { return x.coach_id !== coachId; }); S.rows = S.demoRows; return Promise.resolve(true); }
    return sb.from('coach_page_lifters').delete().eq('athlete_id', u.id).eq('coach_id', coachId).then(function (r) {
      if (r.error) return false;
      S.rows = (S.rows || []).filter(function (x) { return x.coach_id !== coachId; });
      return true;
    }).catch(function () { return false; });
  }
  function errText(e) {
    var m = String((e && (e.message || e.hint)) || e || '');
    if (/content_blocked/.test(m)) return typeof FILTER_MSG === 'string' ? FILTER_MSG : 'That has a word we don\'t allow on POWALIFTA.';
    if (notReady(e)) return 'This switches on with the next update.';
    if (/row-level security|policy/i.test(m)) return 'Only while you train with this coach.';
    return 'That didn’t save. Check your connection and try again.';
  }

  function open() {
    var u = me();
    if (!u || typeof uiSheet !== 'function') return;
    var cn = coachName(), f = first(cn);
    uiSheet(u.coachId ? f + '’s page' : 'Coach pages', function (sheet, close) {
      sheet.classList.add('cpl');
      var body = el('div', {}, el('p', { class: 'ui-sheet-sub' }, 'Loading…'));
      sheet.appendChild(body);
      load().then(function () { paint(body, close); });
    });
  }
  function paint(body, close) {
    var u = me(), cn = coachName(), f = first(cn);
    body.innerHTML = '';
    if (S.ready !== true) { body.appendChild(el('p', { class: 'ui-sheet-sub' }, S.ready === false ? 'Coach pages switch on with the next update.' : 'Couldn’t load this. Check your connection and try again.')); return; }
    var cur = mine();
    var page = S.coachPage && S.coachPage.page;
    if (u.coachId) {
      body.appendChild(el('p', { class: 'ui-sheet-sub' }, page && page.published && page.handle
        ? f + '’s public page is ' + C.pageShort(page.handle) + '. Nothing about you is on it unless you choose it here, and you can take it back any time.'
        : f + ' hasn’t published a public page yet. What you choose here shows once they do. Nothing about you is on it unless you choose it.'));
      var rows = [];
      var sw = el('div', { class: 'ui-row' }, el('span', { class: 'ui-row-main' }, el('span', { class: 'ui-row-title' }, 'Show my meets'),
        el('span', { class: 'ui-row-sub' }, 'Meets you finish while ' + f + ' coaches you: the lifts and the total, under your name below. Never your bodyweight.')));
      var swi = uiSwitch(!!(cur && cur.show_results), function (on) {
        upsert({ show_results: on }).then(function (r) { if (!r.ok) { swi.input.checked = !on; toast(errText(r.error)); } else toast(on ? 'Your meets can show on ' + f + '’s page' : 'Your meets are off ' + f + '’s page'); });
      }, 'Show my meets on ' + f + '’s page');
      sw.appendChild(swi);
      rows.push(sw);
      body.appendChild(uiList(rows));

      body.appendChild(uiLabel('Your name there'));
      var nm = el('input', { type: 'text', id: 'cplName', maxlength: '40', value: cur ? cur.display_name : C.defaultShownName(u.name), 'aria-label': 'Your name on the page' });
      body.appendChild(nm);
      body.appendChild(el('p', { class: 'ui-sheet-sub', style: 'margin-top:6px' }, 'First name and initial unless you change it.'));

      body.appendChild(uiLabel('A few words about training with ' + f));
      var ta = el('textarea', { id: 'cplWords', rows: '4', maxlength: '400', placeholder: 'What changed for you. ' + f + ' chooses whether to show it, and can’t change it.' });
      ta.value = cur && cur.testimonial ? cur.testimonial : '';
      body.appendChild(ta);
      var state = el('p', { class: 'ui-sheet-sub', style: 'margin-top:6px', role: 'status' },
        cur && cur.testimonial ? (cur.coach_shows_testimonial ? 'On ' + f + '’s page.' : 'Waiting for ' + f + ' to show it.') : 'Up to 400 characters.');
      body.appendChild(state);
      var save = el('button', { type: 'button', class: 'btn btn-primary btn-lg btn-block', id: 'cplSave' }, 'Save');
      save.addEventListener('click', function () {
        var name = nm.value.trim().replace(/\s+/g, ' ');
        if (!name) { toast('Your name, please.'); nm.focus(); return; }
        if (typeof filterNameText === 'function' && !filterNameText(name).ok) { toast(typeof FILTER_MSG === 'string' ? FILTER_MSG : 'Change that word.'); return; }
        var words = ta.value.trim();
        if (words && typeof filterUserText === 'function') { var fr = filterUserText(words); if (!fr.ok) { toast(FILTER_MSG); return; } words = fr.text; }
        save.disabled = true;
        upsert({ display_name: name, testimonial: words || null }).then(function (r) {
          save.disabled = false;
          if (!r.ok) { toast(errText(r.error)); return; }
          toast('Saved');
          paint(body, close);   // the new state, and Remove me once there is something to remove
        });
      });
      body.appendChild(save);
    }
    // Every page you're on, the current coach's and past ones': take it all back.
    (S.rows || []).forEach(function (r) {
      var isCur = u.coachId && r.coach_id === u.coachId;
      var b = el('button', { type: 'button', class: 'ui-text-btn danger', style: 'display:block;margin:14px auto 0' }, isCur ? 'Remove me from ' + f + '’s page' : 'Remove me from a past coach’s page (' + r.display_name + ')');
      b.addEventListener('click', function () {
        remove(r.coach_id).then(function (ok) { toast(ok ? 'Removed. Nothing of yours is on that page now.' : 'Couldn’t remove that. Try again.'); if (ok) paint(body, close); });
      });
      body.appendChild(b);
    });
    if (!u.coachId && !(S.rows || []).length) body.appendChild(el('p', { class: 'ui-sheet-sub' }, 'You’re not on any coach’s page.'));
  }
  function youRow() {
    var u = me();
    if (!u || (!u.coachId && !(S.rows || []).length)) return null;
    var cur = mine();
    return { label: u.coachId ? 'Your coach’s page' : 'Coach pages', value: cur && (cur.show_results || cur.testimonial) ? 'On' : 'Off', id: 'youCoachPageL',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>', tint: 'teal', onClick: function () { open(); } };
  }
  if (!demo()) setTimeout(function () { if (me()) load().then(function () { var v = document.querySelector('#youCoachPageL .yr-value'); var c = mine(); if (v) v.textContent = c && (c.show_results || c.testimonial) ? 'On' : 'Off'; }); }, 1500);
  window.CoachPageLifter = { open: open, youRow: youRow, _state: S };
})();
