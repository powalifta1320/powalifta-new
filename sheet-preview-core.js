/* =====================================================================
   sheet-preview-core.js — /bring-your-spreadsheet's reading side (13 Dec 2026). Pure, no DOM.

   One reader: app.js parseProgramSheet reads every program (the same reader as Bring your program in on the
   coach's dashboard). This file only:
     - turns what the coach brings into a source table (SwitchKit.splitRows splits the cells: tabs from a paste,
       commas or semicolons from a .csv, quoted cells with line breaks), checks the size limits, and writes it
       back out as the tab-separated text parseProgramSheet reads;
     - turns a Day column beside the exercises (a label on the first row of each day, blanks under it, the way a
       merged cell pastes) into day lines the reader already knows ("Day 1:"), and says it did;
     - lists every cell the reader was unsure of, skipped or left out (parseProgramSheet's unsure + warnings), each
       with where it sits in the source so the page can put the original text in an editable box;
     - finds the columns that changed nothing in the read (by reading again without each one) so the page can say
       "not brought in" instead of dropping them silently;
     - builds the app's own template payload from a read (the shape coach.html importSaveTemplate stores).
   Unit-tested in tests.html ("bring your spreadsheet (sheet-preview-core.js)").
   ===================================================================== */
var SheetPreviewCore = (function () {
  'use strict';
  var G = typeof window !== 'undefined' ? window : globalThis;
  var LIMITS = { chars: 500000, rows: 3000, cols: 60, fileBytes: 4 * 1024 * 1024 };
  var MAX_ABLATE = { cols: 30, cells: 24000 };

  function cleanCell(c) {
    return String(c == null ? '' : c).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\s*\r?\n\s*/g, ', ').replace(/\t/g, ' ').trim();
  }
  function trimRow(r) { var a = r.slice(); while (a.length && a[a.length - 1] === '') a.pop(); return a; }

  // Text → { ok, source } or { ok: false, error: 'empty' | 'big' | 'rows' | 'cols' }.
  //   hint: 'csv' (a .csv file: commas or semicolons), 'tsv', or nothing (a paste: tabs when there are any, else lines).
  // source: { kind: 'table', rows: [[cell]] } or { kind: 'lines', lines: [line] }.
  function fromText(text, hint) {
    var s = String(text == null ? '' : text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (!s.trim()) return { ok: false, error: 'empty' };
    if (s.length > LIMITS.chars) return { ok: false, error: 'big' };
    var SK = typeof SwitchKit !== "undefined" ? SwitchKit : G.SwitchKit;
    var delim = hint === 'tsv' ? '\t' : hint === 'csv' ? (SK ? SK.detectDelim(s) : null) || (s.indexOf('\t') >= 0 ? '\t' : null) : (s.indexOf('\t') >= 0 ? '\t' : null);
    if (delim && SK) {
      var rows = SK.splitRows(s, delim).map(function (r) { return trimRow(r.cells.map(cleanCell)); }).filter(function (r) { return r.length; });
      if (rows.length > LIMITS.rows) return { ok: false, error: 'rows' };
      if (rows.some(function (r) { return r.length > LIMITS.cols; })) return { ok: false, error: 'cols' };
      return { ok: true, source: { kind: 'table', rows: rows } };
    }
    var lines = s.split('\n').map(function (l) { return cleanCell(l); }).filter(Boolean);
    if (lines.length > LIMITS.rows) return { ok: false, error: 'rows' };
    return { ok: true, source: { kind: 'lines', lines: lines } };
  }
  // A workbook's tabs (import-core.js tables: { name, rows: [{ cells }] }) → sources, each with its tab's name.
  function fromTables(tables) {
    return (tables || []).map(function (t) {
      var rows = (t.rows || []).map(function (r) { return trimRow((r.cells || []).map(cleanCell)); }).filter(function (r) { return r.length; });
      return { name: String(t.name || 'Sheet'), source: { kind: 'table', rows: rows.slice(0, LIMITS.rows).map(function (r) { return r.slice(0, LIMITS.cols); }) }, cut: rows.length > LIMITS.rows };
    }).filter(function (x) { return x.source.rows.length; });
  }
  function lineTexts(source) { return source.kind === 'table' ? source.rows.map(function (r) { return r.join('\t'); }) : source.lines.slice(); }
  function serialize(source) { return lineTexts(source).join('\n'); }
  function cellCount(source) { return source.kind === 'table' ? source.rows.reduce(function (a, r) { return a + r.length; }, 0) : source.lines.length; }

  // A Day column beside the exercises: a header row with "Day" (or Session) left of the exercise names and week
  // headings, a label on a day's first row and blanks under it. The reader reads weeks across from the exercise
  // column and would put every exercise in one day, so each label becomes a day line above its row ("Day 2:", the
  // colon makes it a day whatever the label says). → { source, days: n } (n 0 = nothing changed).
  var WEEK_HEAD = /^(?:week|wk|w)\s*\.?\s*#?\s*\d{1,2}\b/i;
  function liftDayColumn(source) {
    if (source.kind !== 'table') return { source: source, days: 0 };
    var rows = source.rows;
    for (var hi = 0; hi < Math.min(rows.length, 6); hi++) {
      var r = rows[hi], dc = -1, weeks = 0, exc = -1;
      r.forEach(function (c, ci) {
        if (/^(day|days|session|sessions|day #)$/i.test(c) && dc < 0) dc = ci;
        else if (WEEK_HEAD.test(c)) weeks++;
        else if (/^(exercise|exercises|lift|lifts|movement|movements)$/i.test(c) && exc < 0) exc = ci;
      });
      if (dc < 0 || weeks < 2 || exc < 0 || dc > exc) continue;
      var out = rows.slice(0, hi + 1), n = 0;
      // The day line sits in the exercise column, where the reader looks for names and day headings.
      var dayRow = function (lab) { var x = []; for (var k = 0; k < exc; k++) x.push(''); x.push(lab.replace(/[:\s]+$/, '') + ':'); return x; };
      rows.slice(hi + 1).forEach(function (row) {
        var lab = row[dc] || '';
        if (lab && row.some(function (c, ci) { return ci !== dc && c; })) {
          out.push(dayRow(lab)); n++;
          var copy = row.slice(); copy[dc] = ''; out.push(copy);
        } else if (lab) { out.push(dayRow(lab)); n++; }
        else out.push(row);
      });
      return n ? { source: { kind: 'table', rows: out }, days: n } : { source: source, days: 0 };
    }
    return { source: source, days: 0 };
  }

  // ---------------------------------------------------------------- the read
  function read(source, opts) {
    opts = opts || {};
    var parsed = parseProgramSheet(serialize(source), { unit: opts.unit === 'lbs' ? 'lbs' : 'kg', name: opts.name || 'Imported program' });
    var issues = buildIssues(parsed, source);
    return { parsed: parsed, issues: issues, stats: parsed.stats, layout: parsed.layout, ownColumns: (parsed.setFields && parsed.setFields.cols) || [] };
  }

  function norm(s) { return String(s == null ? '' : s).replace(/\t+/g, ' · ').replace(/\s+/g, ' ').trim(); }
  function tokens(s) { return norm(s).toLowerCase().split(/[\s·]+/).filter(Boolean); }
  function numbers(s) { return (String(s).match(/\d+(?:[.,]\d+)?/g) || []).map(function (x) { return x.replace(',', '.'); }); }
  // How well a reader's line ("Row 3x10-12", built from a Sets and a Reps cell) matches a row of the source, 0 to 1.
  function score(issueToks, rowText, rowNums) {
    if (!issueToks.length) return 0;
    var hit = 0;
    issueToks.forEach(function (t) {
      if (rowText.indexOf(t) >= 0) { hit++; return; }
      var ns = numbers(t);
      if (ns.length && ns.every(function (n) { return rowNums.indexOf(n) >= 0; })) hit++;
    });
    return hit / issueToks.length;
  }

  // parseProgramSheet's unsure + warnings → one list, each with where it is: { kind, week, day, text, why, row, col }.
  //   kind 'doubt'   read, with the coach's words kept in the exercise note and no number it was unsure of
  //        'check'   read as written but odd ("20x20"), worth a look
  //        'skipped' not read: the line is left out
  //        'notes'   a notes row, left out
  //        'empty'   an exercise with nothing written in any week, left out
  //   row: the source row (table) or line (lines); col: the cell in that row (-1 = the whole row).
  function buildIssues(parsed, source) {
    var lines = lineTexts(source);
    var rowText = lines.map(function (l) { return tokens(l).join(' '); });
    var rowNums = lines.map(numbers);
    var issues = [], skippedTxt = {};
    (parsed.unsure || []).forEach(function (u) {
      var kind = u.check ? 'check' : u.exercise < 0 ? 'skipped' : 'doubt';
      if (kind === 'skipped') skippedTxt[u.text] = (skippedTxt[u.text] || 0) + 1;
      issues.push({ kind: kind, week: u.week, day: u.day, ex: u.exercise, text: u.text, why: u.why, from: 'unsure' });
    });
    (parsed.warnings || []).forEach(function (w) {
      if (skippedTxt[w]) { skippedTxt[w]--; return; }
      var m;
      if ((m = /^Notes row left out: ([\s\S]*)$/.exec(w))) issues.push({ kind: 'notes', text: m[1], why: 'A notes row isn\'t an exercise, so it was left out. A note for one exercise can go in its own cell after a colon, like "3x5 @8 · Cue: brace".', from: 'warn' });
      else if ((m = /^([\s\S]*): nothing written in any week, left out$/.exec(w))) issues.push({ kind: 'empty', text: m[1], why: 'Nothing is written for it in any week, so it was left out.', from: 'warn' });
      else issues.push({ kind: 'skipped', text: norm(w), why: 'Not read. Each exercise needs sets and reps, like Squat 3x5 @8.', from: 'warn' });
    });
    // Where each one sits: the reader goes through the source top to bottom, so each list is matched in order.
    var cur = { unsure: 0, warn: 0 }, used = {};
    issues.forEach(function (it) {
      var start = cur[it.from], best = -1, bestS = 0;
      var toks = tokens(it.text);
      if (it.from === 'unsure' && it.text.length >= 160) toks.pop();   // the reader cuts its line at 160
      if (it.kind === 'empty') toks = tokens(it.text);
      for (var k = 0; k < lines.length; k++) {
        var i = (start + k) % lines.length;
        var s = it.from === 'warn' && it.kind !== 'empty'
          ? (tokens(lines[i]).join(' ') === toks.join(' ') ? 1 : 0)
          : score(toks, rowText[i], rowNums[i]);
        if (it.kind === 'empty' && source.kind === 'table' && !(source.rows[i].filter(Boolean).length === 1 && norm(source.rows[i].filter(Boolean)[0]).toLowerCase() === toks.join(' '))) s = 0;
        if (s > bestS + 1e-9) { bestS = s; best = i; if (s >= 1) break; }
      }
      if (best < 0 || bestS < 0.6) { it.row = -1; it.col = -1; return; }
      it.row = best; cur[it.from] = best;
      it.col = -1;
      if (source.kind === 'table' && it.from === 'unsure') it.col = pickCell(source.rows[best], it.text, toks, used, best);
    });
    // A cell with words and no numbers ("<b>x</b>", "heavy") comes back from the reader as one set with no reps and
    // no doubt. It is never accepted silently here: each one is listed (hand-over: app.js parseProgramSheet).
    var head = weekHeader(source);
    (parsed.weeks || []).forEach(function (w) {
      w.days.forEach(function (d) {
        d.exercises.forEach(function (ex) {
          if (!ex.sets.some(function (s) { return !(Number(s.reps) > 0) && !(Number(s.weight) > 0) && s.pct == null && s.rpe == null; })) return;
          var name = ex.exerciseName || (ex.variant && ex.variant !== 'Competition' ? ex.variant + ' ' : '') + ex.lift;
          var shown = !ex.exerciseName && typeof wrapLiftName === 'function' ? wrapLiftName(ex.lift, ex.variant) : name;   // name keeps the short words, to find its row
          var it = { kind: 'doubt', week: w.number, day: d.name, text: shown, why: 'No sets or reps here, so it came in as one set with nothing to do. Write it as sets x reps, like 3x8.', from: 'empty-set', row: -1, col: -1 };
          var nm = tokens(name).join(' ');
          lines.forEach(function (l, i) {
            if (it.row >= 0 || source.kind !== 'table') return;
            if (source.rows[i].some(function (c) { var t = tokens(c).join(' '); return t && (t === nm || nm.indexOf(t) >= 0 && t.length > 2); })) {
              var c = head ? head.cols[w.number] : -1;
              if (c != null && c >= 0 && source.rows[i][c]) { it.row = i; it.col = c; }
            }
          });
          if (source.kind === 'lines') lines.forEach(function (l, i) { if (it.row < 0 && tokens(l).join(' ').indexOf(nm) >= 0 && !numbers(l).length) it.row = i; });
          issues.push(it);
        });
      });
    });
    return issues;
  }
  // The row of week headings and the column of each week number: { row, cols: { n: col } } or null.
  function weekHeader(source) {
    if (source.kind !== 'table') return null;
    for (var i = 0; i < Math.min(source.rows.length, 6); i++) {
      var cols = {}, n = 0;
      source.rows[i].forEach(function (c, ci) { var m = String(c).match(/^(?:week|wk|w)\s*\.?\s*#?\s*(\d{1,2})\b/i); if (m && cols[+m[1]] == null) { cols[+m[1]] = ci; n++; } });
      if (n >= 2) return { row: i, cols: cols };
    }
    return null;
  }
  // The cell of a row a reader's line came from. The exercise's name cell is never the answer when a cell with the
  // prescription is there ("Leg press 3x8-10": the 3x8-10 cell); a table row made of parts (Sets 3, Reps 10-12) gives
  // the cell holding most of the line's numbers. -1 = the whole row.
  function pickCell(row, text, toks, used, ri) {
    var full = norm(text).toLowerCase(), top = -1, topS = 0;
    var nameCells = row.map(function (c) { var t = norm(c).toLowerCase(); return !!t && full !== t && full.indexOf(t + ' ') === 0; });
    var nameToks = 0;
    row.forEach(function (c, ci) { if (nameCells[ci]) nameToks = Math.max(nameToks, tokens(c).length); });
    var rest = toks.slice(nameToks);
    if (row.filter(Boolean).length === 1) return row.indexOf(row.filter(Boolean)[0]);
    row.forEach(function (c, ci) {
      if (!c || nameCells[ci] || used[ri + ':' + ci + ':' + text]) return;
      var ct = tokens(c).join(' ');
      if (ct === toks.join(' ')) return;
      var s = score(rest.length ? rest : toks, ct, numbers(c));
      var ns = numbers(rest.join(' '));
      if (ns.length) s += numbers(c).filter(function (n) { return ns.indexOf(n) >= 0; }).length / ns.length / 10;
      if (s > topS + 1e-9) { topS = s; top = ci; }
    });
    if (top >= 0 && topS > 0) { used[ri + ':' + top + ':' + text] = 1; return top; }
    return -1;
  }

  // A cell (or a line) changed by the coach → a new source.
  function setCell(source, row, col, value) {
    var v = cleanCell(value);
    if (source.kind === 'lines') { var l = source.lines.slice(); l[row] = v; return { kind: 'lines', lines: l.filter(function (x, i) { return x || i !== row; }) }; }
    var rows = source.rows.map(function (r) { return r.slice(); });
    if (!rows[row]) return source;
    while (rows[row].length <= col) rows[row].push('');
    rows[row][col] = v;
    rows[row] = trimRow(rows[row]);
    return { kind: 'table', rows: rows.filter(function (r) { return r.length; }) };
  }

  // The read without ids (uid() gives new ones each read), for comparing two reads.
  function signature(parsed) {
    return JSON.stringify({ w: parsed.weeks.map(function (w) { return { n: w.number, d: w.days.map(function (d) { return { n: d.name, e: d.exercises.map(function (e) { return [e.lift, e.variant, e.exerciseName, e.note || '', e.sets.map(function (s) { var o = Object.assign({}, s); delete o.id; return o; })]; }) }; }) }; }),
      u: parsed.unsure, wa: parsed.warnings, sf: parsed.setFields || null });
  }
  function colLetter(c) { var s = ''; c++; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
  // The columns that change nothing in the read: each is blanked and the sheet read again. → [{ col, letter, head }]
  // or null when the sheet is too big to check this way (then the page says nothing it can't stand behind).
  function unusedColumns(source, opts) {
    if (source.kind !== 'table') return [];
    var width = source.rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    if (width > MAX_ABLATE.cols || cellCount(source) > MAX_ABLATE.cells) return null;
    var base = signature(read(source, opts).parsed), out = [];
    for (var c = 0; c < width; c++) {
      var filled = source.rows.filter(function (r) { return r[c]; });
      if (filled.length < 2) continue;   // a heading alone (the Day column once its labels became day lines)
      // Unused = the read is the same with the column blank AND with every value in it changed: a Week column
      // whose rows are all week 1 reads the same blank (week 1 is the default), but not with its numbers changed.
      var blank = source.rows.map(function (r) { var x = r.slice(); if (c < x.length) x[c] = ''; return trimRow(x); }).filter(function (r) { return r.length; });
      var moved = source.rows.map(function (r) { var x = r.slice(); if (x[c]) x[c] = x[c] + '7'; return x; });
      if (signature(read({ kind: 'table', rows: blank }, opts).parsed) === base && signature(read({ kind: 'table', rows: moved }, opts).parsed) === base) {
        var head = '';
        for (var i = 0; i < Math.min(source.rows.length, 6) && !head; i++) if (source.rows[i][c] && !/\d+\s*x\s*\d+/i.test(source.rows[i][c])) head = source.rows[i][c];
        out.push({ col: c, letter: colLetter(c), head: String(head).slice(0, 24), count: filled.length });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- words
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function summary(r, source) {
    var st = r.stats, n = r.issues.length, unit = source && source.kind === 'lines' ? ['line', 'lines'] : ['cell', 'cells'];
    var head = 'Read ' + plural(st.weeks, 'week') + ', ' + plural(st.days, 'day') + ', ' + plural(st.sets, 'set') + '.';
    var tail = n ? ' ' + plural(n, unit[0], unit[1]) + (n === 1 ? ' needs' : ' need') + ' a look.' : ' Every ' + unit[0] + ' read.';
    return st.sets ? head + tail : 'Nothing read yet. Each exercise needs sets and reps, like Squat 3x5 @8, or Sets and Reps columns.';
  }
  function layoutText(layout, weeks) {
    if (layout === 'weeks-across') return 'Read as exercises down, one column per week.';
    if (layout === 'weeks-across-guessed') return 'No week headings, so each column after the exercise is read as a week (' + plural(weeks, 'week') + '). If the columns mean something else, add a row of headings: Exercise, Week 1, Week 2.';
    if (layout === 'columns') return 'Read as a table: one row per exercise, a column for each of sets, reps, load and RPE.';
    return 'Read as written lines: Week 1, Day 1, Squat 3x5 @8.';
  }
  var ERRORS = {
    empty: 'Nothing to read yet.',
    big: 'That is more than ' + Math.round(LIMITS.chars / 1000) + ' KB of text. Paste one block at a time.',
    rows: 'That is more than ' + LIMITS.rows.toLocaleString('en') + ' rows. Paste one block at a time.',
    cols: 'That is more than ' + LIMITS.cols + ' columns. Paste the block\'s columns only.',
    file: 'That file is over 4 MB. Save the block\'s own tab as a CSV file and open that.'
  };

  // The app's template payload from a read: what coach.html importSaveTemplate stores (weights in kg).
  function templatePayload(parsed) {
    var rx = rxOf;
    return { weeks: parsed.weeks.map(function (wk) { return { number: wk.number, days: wk.days.map(function (d) { return { name: d.name,
      exercises: d.exercises.map(function (ex) { return { lift: ex.lift, variant: ex.variant, exerciseName: ex.exerciseName, note: ex.note,
        sets: ex.sets.map(function (x) { return Object.assign({ weight: x.weight, reps: x.reps, rpe: x.rpe }, rx(x)); }) }; }) }; }) }; }),
      setFields: parsed.setFields || null };
  }

  // ---------------------------------------------------------------- the sample: an invented 4-week block
  // Four days a week, exercises down and weeks across, as a coach writes it in a spreadsheet. Two cells carry a rep
  // range (one rep count per set for now), so the sample shows what a cell that needs a look is like.
  var SAMPLE = [
    ['Exercise', 'Week 1', 'Week 2', 'Week 3', 'Week 4'],
    ['Day 1 · Squat and bench'],
    ['Squat', '1x3 @8, 3x5 75%', '1x2 @8, 3x4 78%', '1x1 @8.5, 3x3 82%', '3x3 70% @6'],
    ['Bench', '4x6 72.5%', '4x5 75%', '4x4 80%', '3x5 67.5%'],
    ['Barbell row', '4x8 2RIR', '4x8 2RIR', '4x8 1RIR', '3x8 3RIR'],
    ['Day 2 · Deadlift'],
    ['Deadlift', '1x3 @8, 2x3 75%', '1x2 @8, 2x3 78%', '1x1 @8.5, 2x2 82%', '2x3 70% @6'],
    ['Paused bench', '4x5 @7 paused 2s', '4x4 @7.5 paused 2s', '4x3 @8 paused 2s', '3x4 @6 paused 2s'],
    ['DB row', '3x8-12', '3x8-12', '3x10', '2x10'],
    ['Day 3 · Bench'],
    ['Bench', '5x4 77.5%', '5x3 80%', '4x3 85%', '3x3 70%'],
    ['Close grip bench', '3x8 @7', '3x8 @7.5', '3x6 @8', '2x8 @6'],
    ['Lat pulldown', '3x12', '3x12', '3x10', '2x12'],
    ['Day 4 · Squat'],
    ['Tempo squat', '3x5 @6 tempo 3-1-0', '3x5 @6.5 tempo 3-1-0', '3x4 @7 tempo 3-1-0', '2x5 @5 tempo 3-1-0'],
    ['RDL', '3x8 @7', '3x8 @7', '3x6 @7.5', '2x8 @6'],
    ['Leg curl', '3x12', '3x12', '3x10', '2x12']
  ];
  function sampleText() { return SAMPLE.map(function (r) { return r.join('\t'); }).join('\n'); }

  return { LIMITS: LIMITS, ERRORS: ERRORS, fromText: fromText, fromTables: fromTables, serialize: serialize, liftDayColumn: liftDayColumn,
    read: read, buildIssues: buildIssues, setCell: setCell, signature: signature, unusedColumns: unusedColumns, colLetter: colLetter,
    summary: summary, layoutText: layoutText, templatePayload: templatePayload, sampleText: sampleText, norm: norm };
})();
if (typeof window !== 'undefined') window.SheetPreviewCore = SheetPreviewCore;
