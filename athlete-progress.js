/* athlete-progress.js: PROGRESS, what a powerlifter checks: the numbers a meet scores (the total as lifted and as
   estimated, in IPF GL points, the federation's score), bodyweight against the class, and the PR wall (every new
   estimated max and meet total, with the set it came from). Added under the Overview's total; the Lifts ledger
   (one max per lift, its source set, its move) stays as it was. The tools become plain rows (athlete-today.css).
   Same numbers as the rest of the screen: progCurrentAt (the six-week form), bestSinglesTotal, _logE1, ipfGlPoints. */
(function () {
  'use strict';
  function num(v) { var n = Number(v); return isFinite(n) ? String(Math.round(n * 10) / 10) : ''; }
  function disp(kg) { var v = kgToDisplay(kg); return v == null ? '' : num(v); }
  function esc(s) { return escHtml(String(s == null ? '' : s)); }
  function shortDate(iso) { return new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }

  // Every new best estimate per lift (not the first one: a first estimate is not a PR) and every new best meet total.
  function prWall(limit) {
    var logs = (Store.get().workoutLogs || []).filter(function (l) { return l.athleteId === user.id && MAIN_LIFTS.indexOf(l.lift) >= 0 && Number(l.rpe) > 0; })
      .slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var best = {}, out = [];
    logs.forEach(function (l) {
      var e = _logE1(l);
      if (!(e > 0)) return;
      var prev = best[l.lift] || 0;
      if (prev > 0 && e > prev + 0.25) out.push({ date: l.date, lift: l.lift, what: (l.variant && l.variant !== 'Competition' ? l.variant + ' · ' : '') + disp(l.weight) + ' × ' + l.reps + ' @' + num(l.rpe), val: e, up: e - prev, kind: 'e1' });
      if (e > prev) best[l.lift] = e;
    });
    var bt = 0;
    (Store.get().meets || []).filter(function (m) { return m.athleteId === user.id && Number(m.squat) > 0 && Number(m.bench) > 0 && Number(m.deadlift) > 0; })
      .sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })
      .forEach(function (m) { var t = Number(m.squat) + Number(m.bench) + Number(m.deadlift); if (bt > 0 && t > bt) out.push({ date: m.date, lift: 'total', what: m.name || 'Meet', val: t, up: t - bt, kind: 'meet' }); if (t > bt) bt = t; });
    out.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    return out.slice(0, limit || 8);
  }

  function block(logs) {
    var wrap = el('div', { class: 'ap' });
    var sex = getSexPref(), bw = latestBodyweight(user.id), u = unitLabel();
    var singles = null; try { singles = bestSinglesTotal(user.id); } catch (e) {}
    var est = 0; try { est = progCurrentAt(logs, todayISO()).total; } catch (e) {}
    // One max per lift, with where it comes from (app.js workingMax: the block's, else the e1RM of the last 8 weeks, else
    // the meet best): the number the program loads from, the same one the coach sees.
    if (typeof workingMax === 'function') {
      var me = user.id;
      var wm = ['squat', 'bench', 'deadlift'].map(function (l) { return { l: l, w: workingMax(me, l) }; }).filter(function (x) { return x.w && x.w.kg > 0; });
      if (wm.length) {
        wrap.appendChild(uiLabel('Working maxes'));
        var mt = el('table', { class: 'at-tbl ap-tbl' });
        mt.innerHTML = '<tbody>' + wm.map(function (x) {
          return '<tr><th scope="row" class="lift-' + x.l + '"><span class="at-lift">' + esc(LIFT_LABELS[x.l]) + '</span><small>' + esc(x.w.label || '') + (x.w.date ? ' · ' + esc(shortDate(x.w.date)) : '') + (x.w.meet ? ' · ' + esc(x.w.meet) : '') + '</small></th><td class="r"><b>' + disp(x.w.kg) + '</b><small>' + esc(u) + '</small></td></tr>';
        }).join('') + '</tbody>';
        wrap.appendChild(mt);
      }
    }
    // Score and class
    wrap.appendChild(uiLabel('Score and class'));
    var t = el('table', { class: 'at-tbl ap-tbl' });
    var rows = '';
    if (bw) {
      var glL = singles && singles.kg > 0 ? ipfGlPoints(singles.kg, bw, sex) : 0;
      var glE = est > 0 ? ipfGlPoints(est, bw, sex) : 0;
      if (glL || glE) rows += '<tr><th scope="row">IPF GL points<small>at ' + disp(bw) + ' ' + u + ' bodyweight</small></th><td class="r">' + (glL ? '<b>' + glL.toFixed(1) + '</b><small>lifted ' + disp(singles.kg) + '</small>' : '') + '</td><td class="r">' + (glE ? '<b>' + glE.toFixed(1) + '</b><small>est. ' + Math.round(kgToDisplay(est)) + '</small>' : '') + '</td></tr>';
      var tc = targetClassOf(user.id);
      var cls = liftersClass(bw, sex, tc);
      var line = ''; try { line = weightClassLine(bw, sex); } catch (e) {}
      rows += '<tr class="ap-bw" tabindex="0" role="button"><th scope="row">Bodyweight<small>' + esc(line) + '</small></th><td class="r"><b>' + disp(bw) + '</b><small>' + u + '</small></td><td class="r"><b>' + esc(cls || '–') + '</b><small>' + (tc ? 'making weight' : 'class') + '</small></td></tr>';
    } else {
      rows += '<tr class="ap-bw" tabindex="0" role="button"><th scope="row">Bodyweight<small>Log a weigh-in for your class and GL points</small></th><td></td><td class="r"><span class="at-dim">–</span></td></tr>';
    }
    t.innerHTML = '<tbody>' + rows + '</tbody>';
    var bwRow = t.querySelector('.ap-bw');
    var goBw = function () { var b = document.getElementById('tab-bodyweight'); if (b) b.click(); };
    bwRow.addEventListener('click', goBw);
    bwRow.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goBw(); } });
    wrap.appendChild(t);
    // The PR wall
    var prs = prWall(6);
    if (prs.length) {
      wrap.appendChild(uiLabel('PR wall'));
      var p = el('table', { class: 'at-tbl ap-tbl ap-prs' });
      var h = '<thead><tr><th scope="col">Date</th><th scope="col">Lift</th><th scope="col" class="r">e1RM</th></tr></thead><tbody>';
      prs.forEach(function (x) {
        h += '<tr><td class="ap-d">' + esc(shortDate(x.date)) + '</td><th scope="row" class="' + (x.lift !== 'total' ? 'lift-' + x.lift : '') + '"><span class="at-lift">' + esc(x.lift === 'total' ? 'Meet total' : LIFT_LABELS[x.lift]) + '</span><small>' + esc(x.what) + '</small></th>' +
          '<td class="r"><b>' + (x.kind === 'meet' ? disp(x.val) : Math.round(kgToDisplay(x.val))) + '</b><small class="ap-up">+' + (x.kind === 'meet' ? disp(x.up) : Math.max(1, Math.round(kgToDisplay(x.up)))) + '</small></td></tr>';
      });
      p.innerHTML = h.replace('<th scope="col" class="r">e1RM</th>', '<th scope="col" class="r">Max · ' + esc(u) + '</th>') + '</tbody>';
      wrap.appendChild(p);
      wrap.appendChild(el('p', { class: 'ab-key' }, 'Each new best estimate from a set you rated, and each meet total past your last best.'));
    }
    return wrap;
  }

  function boot() {
    if (typeof renderProgOverview !== 'function' || typeof user === 'undefined' || !user) return false;
    var orig = renderProgOverview;
    window.renderProgOverview = function (area, logs) {
      var r = orig.apply(this, arguments);
      try {
        var head = area.querySelector('.pg-head');
        var b = block(logs);
        if (head && head.parentNode) head.parentNode.insertBefore(b, head.nextSibling); else area.insertBefore(b, area.firstChild);
      } catch (e) { console.error('athlete-progress', e); }
      return r;
    };
    return true;
  }
  window.AthleteProgress = { prWall: prWall };
  if (!boot()) { var n = 0, t = setInterval(function () { if (boot() || ++n > 50) clearInterval(t); }, 100); }
})();
