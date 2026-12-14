/* =====================================================================
   sheet-preview.js — /bring-your-spreadsheet's screen (13 Dec 2026).

   A coach pastes (anywhere on the page), opens a .csv / .tsv / .xlsx, or tries the sample. The read is
   sheet-preview-core.js over app.js parseProgramSheet; nothing here reads a prescription. Everything stays in this
   browser: no fetch, no upload, no storage until "Start free and keep this program", which writes one record through
   sheet-handoff.js and opens coach sign-up. Every word that came from the sheet is set as text (el() children,
   textContent) or through escHtml.

   Loaded by bring-your-spreadsheet.html after app.js, switch-kit.js, sheet-handoff.js and sheet-preview-core.js.
   import-core.js (and, for a workbook, its worker with the vendored SheetJS) load only when a file is opened.
   ===================================================================== */
var SheetPreview = (function () {
  'use strict';
  var C = function () { return window.SheetPreviewCore; };
  var S = { source: null, read: null, week: 0, name: 'Imported program', nameTouched: false, from: null, dayCols: 0, tabs: null, tab: 0, unused: undefined, readMs: 0 };
  var $ = function (id) { return document.getElementById(id); };
  var KIND = { doubt: 'Read, check it', check: 'Read, check it', skipped: 'Left out', notes: 'Left out', empty: 'Left out' };

  function unit() { return typeof getUnit === 'function' ? getUnit() : 'kg'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function liftTitle(ex) {
    if (MAIN_LIFTS.indexOf(ex.lift) >= 0) return (ex.variant && ex.variant !== 'Competition' ? ex.variant + ' ' : '') + LIFT_LABELS[ex.lift];
    return ex.exerciseName || LIFT_LABELS[ex.lift] || 'Exercise';
  }
  // athlete.html exTitleOf: how Train names it.
  function trainTitle(ex) { return MAIN_LIFTS.indexOf(ex.lift) >= 0 ? (ex.variant || 'Competition') + ' ' + LIFT_LABELS[ex.lift] : (ex.exerciseName || 'Exercise'); }
  // Runs of identical sets, as the builder writes them: "1 × 3 · RPE 8, 3 × 5 · 75%".
  function runsText(ex) {
    var runs = [];
    ex.sets.forEach(function (s) {
      var load = setLoadText(s), eff = setEffortText(s), sf = typeof setFieldsShort === 'function' ? setFieldsShort(s) : '';
      var key = [s.reps, load, eff, sf].join('|'), last = runs[runs.length - 1];
      if (last && last.key === key) last.n++;
      else runs.push({ key: key, n: 1, reps: s.reps, load: load, eff: eff, sf: sf });
    });
    return runs.map(function (r) { return r.n + ' × ' + (Number(r.reps) > 0 ? r.reps : '–') + (r.load ? ' · ' + r.load : '') + (r.eff ? ' · ' + r.eff : '') + (r.sf ? ' · ' + r.sf : ''); }).join(', ');
  }
  function say(msg) { var l = $('spLive'); if (l) { l.textContent = ''; setTimeout(function () { l.textContent = msg; }, 30); } }
  function showErr(msg) { var e = $('spErr'); e.textContent = msg || ''; e.hidden = !msg; }

  // ---------------------------------------------------------------- in
  function loadText(text, hint, from) {
    var r = C().fromText(text, hint);
    if (!r.ok) {
      if (r.error === 'empty') { S.source = null; S.read = null; $('spOut').hidden = true; showErr(''); return; }
      showErr(C().ERRORS[r.error]); return;
    }
    showErr('');
    S.from = from || null; S.tabs = null;
    setSource(r.source);
  }
  function setSource(src) {
    var lifted = C().liftDayColumn(src);
    S.source = lifted.source; S.dayCols = lifted.days; S.week = 0;
    reread();
  }
  var unusedTimer = null;
  function reread() {
    var t0 = performance.now();
    S.read = C().read(S.source, { unit: unit(), name: S.name });
    S.readMs = performance.now() - t0;
    S.unused = undefined;
    render();
    // The columns that changed nothing: read again without each one, after the page has drawn.
    clearTimeout(unusedTimer);
    var src = S.source;
    unusedTimer = setTimeout(function () { if (src !== S.source) return; S.unused = C().unusedColumns(src, { unit: unit(), name: S.name }); paintNotes(); }, 60);
  }

  // ---------------------------------------------------------------- out
  function render() {
    var r = S.read, out = $('spOut');
    if (!r) { out.hidden = true; return; }
    out.hidden = false;
    $('spSummary').textContent = C().summary(r, S.source);
    $('spHow').textContent = r.stats.sets ? C().layoutText(r.layout, r.stats.weeks) : '';
    paintNotes();
    paintIssues();
    if (S.week >= r.parsed.weeks.length) S.week = 0;
    paintWeeks();
    paintDays();
    paintPhone();
    $('spKeepBtn').disabled = !r.stats.sets;
    $('spKeep').hidden = !r.stats.sets;
    var n = r.issues.length;
    $('spKeepSay').textContent = (n ? 'Cells you leave come in as the list above says. ' : '') + 'It waits in this browser for 7 days. Sign up as a coach and it is in your templates, ready to give a lifter.';
  }
  function paintNotes() {
    var ul = $('spNotes'), r = S.read;
    if (!ul || !r) return;
    ul.innerHTML = '';
    var add = function (node) { ul.appendChild(el('li', {}, node)); };
    if (S.from) add(S.from);
    if (S.tabs && S.tabs.length > 1) {
      var sel = el('select', { id: 'spTab', 'aria-label': 'Tab to read' });
      S.tabs.forEach(function (t, i) { var o = el('option', { value: String(i) }, t.name); if (i === S.tab) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', function () { S.tab = Number(sel.value); S.from = 'Read the tab ' + S.tabs[S.tab].name + '.'; setSource(S.tabs[S.tab].source); });
      add(el('span', { class: 'sp-tabpick' }, el('label', { for: 'spTab' }, 'Tab'), sel));
    }
    if (S.dayCols) add('Your Day column was read as days: ' + plural(S.dayCols, 'day label') + ' became the days of each week.');
    if (r.ownColumns.length) add('Kept as your own columns on every set: ' + r.ownColumns.join(', ') + '.');
    if (S.unused && S.unused.length) add('Not brought in, because the program reads the same without them: ' + S.unused.map(function (u) { return 'column ' + u.letter + (u.head ? ' (' + u.head + ')' : ''); }).join(', ') + '.');
    if (r.stats.sets) add('Loads without a unit are read in ' + unitLabel() + '.');
  }
  function issueWhere(it) {
    var bits = [];
    if (it.week) bits.push('Week ' + it.week);
    if (it.day) bits.push(it.day);
    return bits.join(' · ');
  }
  function cameIn(it) {
    if (it.kind !== 'doubt' && it.kind !== 'check') return '';
    var w = S.read.parsed.weeks.find(function (x) { return x.number === it.week; });
    var d = w && w.days.find(function (x) { return x.name === it.day; });
    var ex = d && d.exercises[it.ex];
    return ex ? liftTitle(ex) + ' ' + runsText(ex) : '';
  }
  function paintIssues() {
    var box = $('spIssues'), list = $('spIssList'), r = S.read;
    list.innerHTML = '';
    box.hidden = !r.issues.length;
    r.issues.forEach(function (it, idx) {
      var li = el('li', { class: 'sp-iss is-' + it.kind, 'data-issue': String(idx) });
      li.appendChild(el('div', { class: 'sp-iss-h' }, el('span', { class: 'sp-iss-k' }, KIND[it.kind] || 'Check it'), issueWhere(it) ? el('span', { class: 'sp-iss-w' }, issueWhere(it)) : null));
      li.appendChild(el('p', { class: 'sp-iss-why' }, it.why));
      var came = cameIn(it);
      if (came) li.appendChild(el('p', { class: 'sp-iss-came' }, el('span', {}, 'Came in as '), came + (it.kind === 'doubt' ? ', with your words in its note.' : '.')));
      li.appendChild(fields(it, idx));
      list.appendChild(li);
    });
  }
  function fields(it, idx) {
    var wrap = el('div', { class: 'sp-iss-f' });
    var src = S.source;
    if (it.row < 0) { wrap.appendChild(el('p', { class: 'sp-iss-lost' }, 'Your text: ' + it.text + '. Fix it in your sheet and paste again.')); return wrap; }
    var cells = [];
    if (src.kind === 'lines') cells.push({ col: -1, value: src.lines[it.row] });
    else if (it.col >= 0) cells.push({ col: it.col, value: src.rows[it.row][it.col] || '' });
    else src.rows[it.row].forEach(function (v, ci) { if (v && cells.length < 12) cells.push({ col: ci, value: v }); });
    cells.forEach(function (c, k) {
      var inp = el('input', { type: 'text', class: 'sp-fix', value: c.value, autocomplete: 'off', spellcheck: 'false', 'data-row': String(it.row), 'data-col': String(c.col),
        'aria-label': 'Fix ' + (issueWhere(it) ? issueWhere(it) + ': ' : '') + it.text + (cells.length > 1 ? ', cell ' + (k + 1) : '') });
      var commit = function () {
        if (inp.value === c.value) return;
        S.source = C().setCell(S.source, it.row, c.col, inp.value);
        var before = S.read.issues.length;
        reread();
        var after = S.read.issues.length;
        say((after < before ? 'Read. ' : 'Read again. ') + (after ? plural(after, S.source.kind === 'lines' ? 'line' : 'cell') + (after === 1 ? ' needs' : ' need') + ' a look.' : 'Every cell read.'));
        var next = document.querySelector('#spIssList .sp-fix');
        try { (next || $('spSummary')).focus({ preventScroll: false }); } catch (e) {}
      };
      inp.addEventListener('change', commit);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      wrap.appendChild(inp);
    });
    return wrap;
  }
  function paintWeeks() {
    var box = $('spWeeks'), weeks = S.read.parsed.weeks;
    box.innerHTML = '';
    if (weeks.length < 2) return;
    weeks.forEach(function (w, i) {
      var b = el('button', { type: 'button', class: 'sp-wk', 'aria-pressed': i === S.week ? 'true' : 'false' }, 'Week ' + w.number);
      b.addEventListener('click', function () { S.week = i; paintWeeks(); paintDays(); });
      box.appendChild(b);
    });
  }
  function paintDays() {
    var box = $('spDays'), w = S.read.parsed.weeks[S.week];
    box.innerHTML = '';
    if (!w) return;
    w.days.forEach(function (d) {
      var card = el('div', { class: 'sp-day' });
      card.appendChild(el('h4', {}, d.name));
      card.appendChild(el('p', { class: 'sp-day-s' }, 'Week ' + w.number + ' · ' + plural(d.exercises.length, 'exercise') + ' · ' + plural(d.exercises.reduce(function (a, e) { return a + e.sets.length; }, 0), 'set')));
      var ul = el('ul', { class: 'sp-exs' });
      d.exercises.forEach(function (ex) {
        var main = MAIN_LIFTS.indexOf(ex.lift) >= 0;
        var li = el('li', { class: 'sp-ex' + (/As written: /.test(ex.note || '') ? ' is-look' : '') });
        li.appendChild(el('span', { class: 'sp-dot lift-' + (main ? ex.lift : 'acc'), 'aria-hidden': 'true' }));
        var body = el('div', { class: 'sp-ex-b' }, el('b', {}, liftTitle(ex)), el('span', { class: 'sp-ex-r' }, runsText(ex)));
        if (ex.note) body.appendChild(el('span', { class: 'sp-ex-n' }, 'Note: ' + ex.note));
        li.appendChild(body);
        ul.appendChild(li);
      });
      card.appendChild(ul);
      box.appendChild(card);
    });
  }

  // ---------------------------------------------------------------- the phone (sheet-preview-phone.html)
  // Day 1 drawn the way athlete.html buildExerciseCard draws a session nobody has started: the lift's dot, "0 of n",
  // the coach's cue, what every set shares, then each set with its load (or the box the lifter fills), reps, the
  // target RPE chip and the tick. Every word escaped.
  function phoneHtml(day, wk) {
    var h = escHtml, nsets = day.exercises.reduce(function (a, e) { return a + e.sets.length; }, 0);
    var head = '<div class="spp-k">Week ' + h(String(wk.number)) + '</div><h1 class="spp-t">' + h(day.name) + '</h1><div class="spp-s">' + h(plural(day.exercises.length, 'exercise') + ' · ' + plural(nsets, 'set')) + '</div>';
    var body = day.exercises.map(function (ex, ei) {
      var main = MAIN_LIFTS.indexOf(ex.lift) >= 0;
      var meta = main ? (multiplierFor(ex.lift, ex.variant) !== 1 ? LIFT_LABELS[ex.lift] + ' variation' : '') : (ACCESSORY_LIFTS.indexOf(ex.lift) >= 0 ? LIFT_LABELS[ex.lift] : '');
      var split = setFieldsSplit(ex.sets);
      var s = '<div class="tx-card ' + (main ? 'lift-' + ex.lift : 'lift-acc') + '"><div class="tx-head"><div class="tx-title"><h3>' + (main ? '<span class="tx-dot" aria-hidden="true"></span>' : '') + h(trainTitle(ex)) + '</h3>' +
        (meta ? '<div class="tx-meta">' + h(meta) + '</div>' : '') + '</div><span class="tx-count">0 of ' + ex.sets.length + '</span></div>';
      if (ex.note) s += '<div class="ech-coach tx-cue"><span>Coach</span>' + h(ex.note) + '</div>';
      if (split.common.length) s += '<div class="tx-sf">' + setFieldsHtml(split.common) + '</div>';
      s += '<div class="tx-sets">' + ex.sets.map(function (set, si) {
        var w = Number(set.weight) || 0;
        var load = w > 0 ? '<div class="tx-set-load is-tap"><b>' + h(String(kgToDisplay(w))) + '</b><small>' + h(unitLabel()) + '</small><i>×</i><b>' + h(String(set.reps)) + '</b></div>'
          : '<div class="tx-set-load is-field"><input class="tx-w-input" type="text" placeholder="–" tabindex="-1" aria-label="Load, the lifter writes it" readonly style="width:2.4ch"><small>' + h(unitLabel()) + '</small><i>×</i><b>' + h(String(set.reps)) + '</b></div>';
        var sub = '';
        if (Number(set.weightHi) > w && w > 0) sub = 'Up to ' + formatWeight(set.weightHi);
        else if (set.pct != null && set.pct !== '') sub = _num(set.pct) + (Number(set.pctHi) > Number(set.pct) ? '–' + _num(set.pctHi) : '') + '% of their max';
        var asW = set.rpe != null && (set.rpeHi != null || set.rir) ? setEffortText(set).replace(/^RPE /, '') : null;
        var tgt = set.rpe != null && set.rpe !== '' ? '@' + String(asW || _num(set.rpe)).replace(/^@\s*/, '') : null;
        var chip = '<span class="tx-felt is-empty' + (tgt ? ' is-target' : '') + (asW ? ' is-range' : '') + '" style="--rc:var(--text-3);display:inline-grid;place-items:center">' + h(tgt || 'RPE') + '</span>';
        var own = setFieldsHtml(split.per[si] || []);
        return '<div class="tx-set' + (ei === 0 && si === 0 ? ' is-next' : '') + '"><span class="tx-n">' + (si + 1) + '</span><div class="tx-set-main">' + load +
          (sub ? '<div class="tx-set-sub">' + h(sub) + '</div>' : '') + (own ? '<div class="tx-set-sub tx-set-sf">' + own + '</div>' : '') + '</div>' + chip +
          '<span class="tx-check" aria-hidden="true">' + ICONS.check + '</span></div>';
      }).join('') + '</div></div>';
      return s;
    }).join('');
    return { head: head, body: body };
  }
  function paintPhone() {
    var f = $('spPhone'), doc = null;
    try { doc = f.contentDocument; } catch (e) { doc = null; }
    var wk = S.read && S.read.parsed.weeks[0], day = wk && wk.days[0];
    if (!doc || !doc.getElementById('todayArea')) { f.addEventListener('load', paintPhone, { once: true }); return; }
    doc.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || 'dark');
    var area = doc.getElementById('todayArea'), head = doc.getElementById('sppHead');
    if (!day) { area.innerHTML = ''; head.innerHTML = ''; return; }
    var p = phoneHtml(day, wk);
    head.innerHTML = p.head;
    area.innerHTML = p.body;
    var hasPct = day.exercises.some(function (e) { return e.sets.some(function (s) { return s.pct != null && !(Number(s.weight) > 0); }); });
    $('spPhoneCap').textContent = 'Day 1 on your lifter\'s phone, drawn with the app\'s own Train screen.' + (hasPct ? ' A % set shows its load once the lifter has a max.' : '');
  }

  // ---------------------------------------------------------------- files
  var loads = {};
  function loadScript(src) {
    if (loads[src]) return loads[src];
    loads[src] = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.async = true; s.onload = function () { res(); }; s.onerror = function () { delete loads[src]; rej(new Error('load')); }; document.head.appendChild(s); });
    return loads[src];
  }
  function baseName(n) { return String(n || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 80); }
  function openFile(f) {
    if (!f) return;
    showErr('');
    if (f.size > C().LIMITS.fileBytes) { showErr(C().ERRORS.file); return; }
    var isBook = /\.xlsx$/i.test(f.name);
    if (!isBook && !/\.(csv|tsv|txt)$/i.test(f.name)) { showErr('That file type isn\'t read here. Open a .csv, .tsv or .xlsx file, or paste the cells.'); return; }
    if (!S.nameTouched) { S.name = baseName(f.name) || 'Imported program'; $('spName').value = S.name; }
    $('spPaste').value = '';
    say('Reading ' + f.name);
    f.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      return loadScript('import-core.js').then(function () {
        if (isBook) {
          return ImportCore.readWorkbookAsync(bytes, { name: f.name }).then(function (tables) {
            var tabs = C().fromTables(tables);
            if (!tabs.length) { showErr('Nothing to read in that workbook.'); return; }
            var best = 0, most = -1;
            tabs.slice(0, 12).forEach(function (t, i) { var n = C().read(t.source, { unit: unit() }).stats.sets; if (n > most) { most = n; best = i; } });
            S.tabs = tabs; S.tab = best;
            S.from = 'Read the tab ' + tabs[best].name + ' of ' + f.name + (tabs[best].cut ? ', its first 3,000 rows.' : '.');
            setSource(tabs[best].source);
          });
        }
        var text = ImportCore.decodeBytes(bytes).text;
        var r = C().fromText(text, /\.tsv$/i.test(f.name) ? 'tsv' : /\.csv$/i.test(f.name) ? 'csv' : null);
        if (!r.ok) { showErr(C().ERRORS[r.error]); return; }
        S.tabs = null; S.from = 'Read ' + f.name + '.';
        setSource(r.source);
      });
    }).catch(function (e) { showErr((e && e.user && e.message) ? e.message : 'That file didn\'t open. Save it as a CSV file, or paste the cells.'); });
  }

  // ---------------------------------------------------------------- keep it
  function keep() {
    var r = S.read;
    if (!r || !r.stats.sets) return;
    var res = SheetHandoff.keep(C().templatePayload(r.parsed), S.name, { unit: unit() });
    if (!res.ok) {
      showKeep(res.reason === 'big' ? 'This program is too big to keep in the browser. Keep one block at a time.' : 'This browser would not keep it (a private window can refuse). Sign up, then paste it in Templates.');
      return;
    }
    var u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    var to = u && u.userType === 'coach' ? '/coach.html' : '/index.html#signup-coach';
    showKeep('Kept in this browser. ' + (to === '/coach.html' ? 'Opening your templates.' : 'Opening coach sign-up.'));
    SheetPreview._go(to);
  }
  function showKeep(msg) { $('spKeepSay').textContent = msg; say(msg); }

  // ---------------------------------------------------------------- start
  function start() {
    var ta = $('spPaste'), timer = null;
    var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
    var key = document.querySelector('[data-key]'); if (key && isMac) key.textContent = '⌘';
    if (document.documentElement.classList.contains('native')) $('spKeepBtn').textContent = 'Sign up and keep this program';
    var unitBtns = document.querySelectorAll('.sp-unit-b');
    var paintUnit = function () { unitBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-unit') === unit() ? 'true' : 'false'); }); };
    paintUnit();
    unitBtns.forEach(function (b) { b.addEventListener('click', function () { setUnit(b.getAttribute('data-unit')); paintUnit(); if (S.source) reread(); }); });
    ta.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { loadText(ta.value, null, null); }, 220); });
    // Paste anywhere on the page: into the paste box, read at once. A field of the page's own keeps its paste.
    document.addEventListener('paste', function (e) {
      var t = e.target;
      if (t && t !== ta && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      var text = e.clipboardData && e.clipboardData.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      ta.value = text;
      clearTimeout(timer);
      loadText(text, null, null);
      if (S.read) { try { $('spSummary').focus({ preventScroll: true }); } catch (x) {} $('spOut').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }
    });
    $('spFileBtn').addEventListener('click', function () { $('spFile').click(); });
    $('spFile').addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; openFile(f); });
    var drop = $('spPaste');
    drop.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); drop.classList.add('is-drop'); } });
    drop.addEventListener('dragleave', function () { drop.classList.remove('is-drop'); });
    drop.addEventListener('drop', function (e) { drop.classList.remove('is-drop'); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) { e.preventDefault(); openFile(f); } });
    $('spSample').addEventListener('click', function () {
      var t = C().sampleText();
      ta.value = t;
      if (!S.nameTouched) { S.name = 'Sample block'; $('spName').value = S.name; }
      loadText(t, null, 'An invented 4-week block, laid out the way coaches write one.');
      try { $('spSummary').focus({ preventScroll: true }); } catch (x) {}
      $('spOut').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    $('spName').addEventListener('input', function () { S.name = this.value.trim() || 'Imported program'; S.nameTouched = true; });
    $('spKeepBtn').addEventListener('click', keep);
    // The phone follows the page's light or dark.
    if (window.MutationObserver) new MutationObserver(function () { if (S.read) paintPhone(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  return { start: start, state: S, _go: function (to) { location.href = to; }, _openFile: openFile };
})();
if (typeof window !== 'undefined') window.SheetPreview = SheetPreview;
