/* athlete-block.js: PROGRAM, the whole block week by week as the coach desk's Teams table: what was written beside
   what was lifted, the gaps marked (a missed rep, a set not done, a set that ran a point over). A lifter checks their
   block the way their coach does. Coached: read-only. Training alone: the same table, and "Edit the program" opens
   the builder as before (renderProgramTab's own branch).
   Hooked by athlete-today.js's script tag order: it wraps renderProgramTab. Reads only the Store. */
(function () {
  'use strict';
  var weekSel = null, editing = false;
  function num(v) { var n = Number(v); return isFinite(n) ? String(Math.round(n * 100) / 100) : String(v == null ? '' : v); }
  function disp(kg) { var v = kgToDisplay(kg); return v == null ? '' : num(v); }
  function esc(s) { return escHtml(String(s == null ? '' : s)); }
  function eff(s) { return window.AthleteToday ? AthleteToday.effortOf(s) : ''; }
  function writtenReps(s) { return s.plannedReps != null && s.plannedReps !== '' ? s.plannedReps : s.reps; }
  function writtenKg(s) { var w = Number(planWeight(s)) || 0; return w > 0 ? loadKg(w) : 0; }
  function group(rows) {
    var out = [];
    rows.forEach(function (r) { var k = r.join('|'); var l = out[out.length - 1]; if (l && l.k === k) l.n++; else out.push({ k: k, n: 1, r: r }); });
    return out;
  }
  function line(g) { return '<span class="ab-l"><b>' + g.n + '×' + esc(g.r[0]) + '</b>' + (g.r[1] ? ' ' + esc(g.r[1]) : '') + (g.r[2] ? '<i>' + esc(g.r[2]) + '</i>' : '') + '</span>'; }
  // One exercise: written lines, lifted lines, and how it went: ok · gap · hard · miss · todo.
  function exState(ex, past) {
    var sets = ex.sets || [];
    var w = group(sets.map(function (s) { var k = writtenKg(s); return [writtenReps(s), eff(s), k > 0 ? disp(k) : '']; }));
    var doneSets = sets.filter(function (s) { return s.completed; });
    var l = group(doneSets.map(function (s) { return [s.reps, Number(s.actualRpe) > 0 ? '@' + num(s.actualRpe) : '', Number(s.weight) > 0 ? disp(s.weight) : '']; }));
    var skipped = sets.filter(function (s) { return s.skipped && !s.completed; }).length;
    var state = 'todo', why = '';
    if (doneSets.length) {
      var short = doneSets.some(function (s) { return Number(s.reps) < Number(writtenReps(s)); });
      var hard = doneSets.some(function (s) { return Number(s.rpe) > 0 && Number(s.actualRpe) >= Number(s.rpeHi || s.rpe) + 1; });
      if (short || skipped) { state = 'gap'; why = short ? 'reps short' : skipped + ' not done'; }
      else if (hard) { state = 'hard'; why = 'ran over RPE'; }
      else if (doneSets.length === sets.length) state = 'ok';
      else state = 'part';
    } else if (skipped === sets.length && sets.length) { state = 'miss'; why = 'not done'; }
    else if (past) { state = 'miss'; why = 'not logged'; }
    return { w: w, l: l, state: state, why: why };
  }
  function dayStatus(day) {
    var sets = (day.exercises || []).reduce(function (a, e) { return a.concat(e.sets || []); }, []);
    var done = sets.filter(function (s) { return s.completed; });
    var dates = done.map(function (s) { return String(s.completedAt || '').slice(0, 10); }).filter(Boolean).sort();
    return { total: sets.length, done: done.length, open: sets.filter(setOpen).length, last: dates[dates.length - 1] || null };
  }

  function render() {
    var area = document.getElementById('fullProgram');
    if (!area) return;
    try { if (window.LifterProgram && LifterProgram._state && LifterProgram._state.frame) LifterProgram.unmount(); } catch (e) {}
    area.hidden = false;
    var prog = getProgram();
    area.innerHTML = '';
    var sub = document.getElementById('programSubtitle');
    if (!prog || !(prog.weeks || []).length) {
      area.appendChild(uiEmpty({ icon: ICONS.program, title: 'No program yet', text: user.coachId ? 'Your coach is building it. It shows up here when it is ready.' : 'Pick one from the shelf on Today, or write your own.' }));
      return;
    }
    var weeks = prog.weeks, cur = getCurrentDay();
    var nowWk = cur && cur.week ? cur.week.number : weeks[0].number;
    if (weekSel == null || !weeks.some(function (w) { return w.number === weekSel; })) weekSel = nowWk;
    if (sub) sub.textContent = (prog.name || 'Program') + ' · week ' + nowWk + ' of ' + weeks.length;
    var wrap = el('div', { class: 'ab' });
    // The block in one line: sets logged against sets written so far (weeks up to now), and how many went as written.
    var upTo = weeks.filter(function (w) { return w.number <= nowWk; });
    var all = [], asW = 0, logged = 0;
    upTo.forEach(function (w) { (w.days || []).forEach(function (d) { (d.exercises || []).forEach(function (e) { (e.sets || []).forEach(function (s) {
      var dsx = dayStatus(d);
      if (!dsx.done && w.number === nowWk) return;   // this week's days still to come don't count yet
      all.push(s); if (s.completed) { logged++; if (!(Number(s.reps) < Number(writtenReps(s))) && !(Number(s.rpe) > 0 && Number(s.actualRpe) >= Number(s.rpeHi || s.rpe) + 1)) asW++; }
    }); }); }); });
    var head = el('div', { class: 'ab-head' });
    head.innerHTML = '<div class="ab-stat"><b>' + logged + '</b><span>of ' + all.length + ' sets logged</span></div>' +
      '<div class="ab-stat"><b>' + (logged ? Math.round(asW / logged * 100) + '%' : '–') + '</b><span>as written</span></div>' +
      '<div class="ab-stat"><b>' + nowWk + '<small>/' + weeks.length + '</small></b><span>week</span></div>';
    wrap.appendChild(head);
    if (!user.coachId) {
      var ed = el('button', { type: 'button', class: 'at-icbtn ab-edit' }, 'Edit the program');
      ed.addEventListener('click', function () { editing = true; renderProgramTab(); });
      wrap.appendChild(ed);
    }
    var chips = el('div', { class: 'ab-weeks', role: 'tablist', 'aria-label': 'Weeks' });
    weeks.forEach(function (w) {
      var b = el('button', { type: 'button', role: 'tab', class: 'ab-wk' + (w.number === weekSel ? ' on' : ''), 'aria-selected': w.number === weekSel ? 'true' : 'false' });
      var sets = (w.days || []).reduce(function (a, d) { return a.concat((d.exercises || []).reduce(function (x, e) { return x.concat(e.sets || []); }, [])); }, []);
      var dn = sets.filter(function (s) { return !setOpen(s); }).length;
      b.innerHTML = '<span>Week ' + w.number + (w.number === nowWk ? ' <em>Now</em>' : '') + '</span><i style="--p:' + (sets.length ? Math.round(dn / sets.length * 100) : 0) + '%"></i>';
      b.addEventListener('click', function () { weekSel = w.number; render(); });
      chips.appendChild(b);
    });
    wrap.appendChild(chips);
    var wk = weeks.find(function (w) { return w.number === weekSel; });
    var t = el('table', { class: 'at-tbl ab-tbl' });
    t.innerHTML = '<thead><tr><th scope="col">Exercise</th><th scope="col">Written</th><th scope="col">Lifted</th></tr></thead>';
    var date = todayISO();
    (wk.days || []).forEach(function (d) {
      var tb = el('tbody', { class: 'ab-day' });
      var ds = dayStatus(d);
      var past = wk.number < nowWk;
      var stTxt = !ds.total ? 'Rest' : ds.done === ds.total ? 'Done' + (ds.last ? ' · ' + new Date(ds.last + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '')
        : ds.done ? ds.done + ' of ' + ds.total + ' sets' : (!ds.open && ds.total) ? 'Skipped' : (cur && cur.day === d) ? 'Today' : past ? 'Not logged' : (d.exercises || []).length + ' lifts · ' + ds.total + ' sets';
      var hr = el('tr', { class: 'ab-dh' });
      var th = el('th', { scope: 'rowgroup', colspan: '3' });
      var open = el('button', { type: 'button', class: 'ab-dname' });
      open.innerHTML = '<b>' + esc(d.name || 'Day') + '</b><span class="ab-dst' + (ds.done === ds.total && ds.total ? ' is-done' : past && !ds.done && ds.total ? ' is-miss' : '') + '">' + esc(stTxt) + '</span>';
      open.addEventListener('click', function () {
        var sel = document.getElementById('daySelect'); if (sel) sel.value = _dayKey(wk, d);
        var tt = document.getElementById('tab-today'); if (tt) tt.click();
        try { renderToday(); } catch (e) {}
      });
      th.appendChild(open); hr.appendChild(th); tb.appendChild(hr);
      (d.exercises || []).forEach(function (ex) {
        var s = exState(ex, past || (ds.total && !ds.open && !ds.done));
        var tr = el('tr', { class: 'ab-ex st-' + s.state });
        var lc = MAIN_LIFTS.indexOf(ex.lift) >= 0 ? ' lift-' + ex.lift : '';
        tr.innerHTML = '<th scope="row" class="ab-n' + lc + '"><span class="at-lift">' + esc(exTitleOf(ex)) + '</span>' + (s.why ? '<span class="ab-why">' + esc(s.why) + '</span>' : '') + '</th>' +
          '<td class="ab-w">' + s.w.map(line).join('') + '</td>' +
          '<td class="ab-lf">' + (s.l.length ? s.l.map(line).join('') : '<span class="at-dim">' + (s.state === 'miss' ? '–' : '') + '</span>') + '</td>';
        tb.appendChild(tr);
      });
      if (!(d.exercises || []).length) { var r = el('tr'); r.innerHTML = '<td colspan="3" class="at-dim">Rest day</td>'; tb.appendChild(r); }
      t.appendChild(tb);
    });
    wrap.appendChild(t);
    wrap.appendChild(el('p', { class: 'ab-key' }, 'Lifted in amber: a rep short, a set not done, or a point over the written RPE. Tap a day to open it on Today.'));
    area.appendChild(wrap);
  }

  function boot() {
    if (typeof renderProgramTab !== 'function' || typeof user === 'undefined' || !user) return false;
    var orig = renderProgramTab;
    window.renderProgramTab = function () {
      var area = document.getElementById('fullProgram');
      // Training alone on a laptop: Program stays the coach desk's editor (lifter-program.js), which has its own week
      // and block views; with no program yet, the builder's own start. The table is the phone's view of the block.
      if (!user.coachId) {
        var p0 = null; try { p0 = getProgram(); } catch (e) {}
        var laptop = false; try { laptop = !!(window.LifterProgram && LifterProgram.fits && LifterProgram.fits() && !document.documentElement.classList.contains('native')); } catch (e) {}
        if (laptop || !p0 || !(p0.weeks || []).length) return orig.apply(this, arguments);
      }
      if (!user.coachId && editing) {
        var r = orig.apply(this, arguments);
        if (area && !area.querySelector('.ab-back')) {
          var b = el('button', { type: 'button', class: 'at-back ab-back' }, 'Back to the block table');
          b.addEventListener('click', function () { editing = false; try { if (window.LifterProgram && LifterProgram.unmount) LifterProgram.unmount(); } catch (e) {} renderProgramTab(); });
          area.insertBefore(b, area.firstChild);
        }
        return r;
      }
      render();
    };
    return true;
  }
  window.AthleteBlock = { render: render };
  if (!boot()) { var n = 0, t = setInterval(function () { if (boot() || ++n > 50) clearInterval(t); }, 100); }
})();
