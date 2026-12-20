/* athlete-coach.js: COACH (with a coach) and GUIDE (training alone), and Club's new home under You.
   - Coach: above the thread, the week with your coach as plain rows: the check-in, form checks waiting on a reply,
     the coach's last word. Messages and Form checks stay as they were (renderCoach).
   - Guide: a solo lifter's fourth place. Their block, the shelf for the next one, when to test a max (the honest
     answer: at the end of a peak, linked to the shelf), RPE in plain words, then Find a coach (renderCoach's own).
   - Club leaves the bar (Today · Program · Progress · Coach · You); You gets its row.
   Wraps renderCoach and renderAthleteYou; writes nothing. */
(function () {
  'use strict';
  function esc(s) { return escHtml(String(s == null ? '' : s)); }
  function row(o) {
    var r = uiRow(o);
    r.classList.add('ac-row');
    return r;
  }
  function coachWeek(area) {
    var head = area.querySelector('.coach-head');
    var list = [];
    var wk = mondayOf(todayISO());
    var sent = (Store.get().checkins || []).some(function (c) { return c.athleteId === user.id && c.weekStart === wk; });
    list.push(row({ title: 'Weekly check-in', sub: sent ? 'Sent for this week' : '30 seconds: sleep, stress, how training felt', end: sent ? 'Sent' : 'Due', chevron: !sent, onClick: sent ? null : function () { openCheckinModal(wk); } }));
    var n = (Store.get().sessionNotes || []).filter(function (x) { return x.athleteId === user.id && x.coachComment; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
    if (n) list.push(row({ title: 'Last word from your coach', sub: String(n.coachComment).slice(0, 90) + (String(n.coachComment).length > 90 ? '…' : ''), end: sessionDayWord(n.date).replace(/’s session$/, '').replace(/^today$/, 'Today'), chevron: false }));
    var l = uiList(list); l.classList.add('ac-list');
    var lab = uiLabel('This week');
    lab.classList.add('ac-lab');
    var box = el('div', { class: 'ac-week' }, lab, l);
    if (head && head.nextSibling) {
      var bio = area.querySelector('.coach-bio');
      var after = bio || head;
      after.parentNode.insertBefore(box, after.nextSibling);
    } else area.insertBefore(box, area.firstChild);
  }
  function guide(area) {
    var h = document.querySelector('#pane-coach > .dash-header h2'); if (h) h.textContent = 'Guide';
    var prog = null; try { prog = getProgram(); } catch (e) {}
    var cur = null; try { cur = getCurrentDay(); } catch (e) {}
    var box = el('div', { class: 'ac-guide' });
    var rows = [];
    if (prog && (prog.weeks || []).length) {
      rows.push(row({ title: prog.name || 'Your program', sub: 'Week ' + (cur && cur.week ? cur.week.number : 1) + ' of ' + prog.weeks.length + ' · written beside lifted', chevron: true, onClick: function () { var t = document.getElementById('tab-program'); if (t) t.click(); } }));
    }
    rows.push(row({ title: 'Pick your next block', sub: 'The shelf: four written programs, loads from your maxes', chevron: true, onClick: function () { try { openSoloBlockSheet(); } catch (e) {} } }));
    box.appendChild(uiLabel('Your training'));
    box.appendChild(uiList(rows));
    box.appendChild(uiLabel('Straight answers'));
    var qa = el('div', { class: 'ac-qa' });
    [['When do I test my max?', 'At the end of a peak, not in the middle of a block. An estimate past your goal means the strength is there; to put it on the bar, run Peak for a meet or test from the shelf: six weeks, lighter at the end, finishing on the test day.'],
     ['What RPE should my top set be?', 'Most strength blocks keep top sets at RPE 7 to 9: one to three reps left. Rate honestly; the next set and your estimated max both come from it.'],
     ['Why log after the session?', 'Your phone stays in the bag. Today shows the whole session with your loads and plates; afterwards you rate the top sets and change only what was different.']].forEach(function (x) {
      var item = el('div', { class: 'ac-q' });
      var b = el('button', { type: 'button', class: 'ac-qb', 'aria-expanded': 'false' }, x[0]);
      var a = el('p', { hidden: '' }, x[1]);
      b.addEventListener('click', function () { var open = a.hasAttribute('hidden'); if (open) a.removeAttribute('hidden'); else a.setAttribute('hidden', ''); b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
      item.appendChild(b); item.appendChild(a); qa.appendChild(item);
    });
    box.appendChild(qa);
    var glo = el('button', { type: 'button', class: 'at-live ac-glo' }, 'RPE and every term, in plain words');
    glo.addEventListener('click', function () { try { openGlossary(); } catch (e) {} });
    box.appendChild(glo);
    box.appendChild(uiLabel('Find a coach'));
    area.insertBefore(box, area.firstChild);
  }
  function youClub() {
    var area = document.getElementById('youArea');
    if (!area || area.querySelector('.ac-club')) return;
    var list = area.querySelector('.ui-list');
    if (!list) return;
    var name = ''; try { name = window.PowaClubs && PowaClubs.cachedName ? PowaClubs.cachedName() : ''; } catch (e) {}
    // Drawn as one of You's own rows (the icon tile, title and line, chevron), so it lines up with Lifter card below it.
    var r = el('button', { type: 'button', class: 'you-row ac-club' });
    r.innerHTML = '<span class="yr-ic t-gold">' + (ICONS.club || '') + '</span><span class="yr-label yr-two"><span class="yr-t">Club</span><span class="yr-sub"></span></span><span class="yr-value"></span>' + (typeof _YOU_CHEV === 'string' ? _YOU_CHEV : '');
    r.querySelector('.yr-sub').textContent = name ? name + ' · the board and the feed' : 'Train with others: the board, the feed';
    r.addEventListener('click', function () { var t = document.getElementById('tab-club'); if (t) t.click(); });
    list.insertBefore(r, list.firstChild);
  }
  function boot() {
    if (typeof renderCoach !== 'function' || typeof renderAthleteYou !== 'function' || typeof user === 'undefined' || !user) return false;
    var oc = renderCoach;
    window.renderCoach = function () {
      var r = oc.apply(this, arguments);
      try {
        var area = document.getElementById('coachArea');
        if (area) { if (user.coachId) { if (area.querySelector('.coach-head')) { coachWeek(area); if (window.PayLinks) PayLinks.lifterCard(area); } } else guide(area); }
      } catch (e) { console.error('athlete-coach', e); }
      return r;
    };
    var oy = renderAthleteYou;
    window.renderAthleteYou = function () { var r = oy.apply(this, arguments); try { youClub(); } catch (e) {} return r; };
    return true;
  }
  if (!boot()) { var n = 0, t = setInterval(function () { if (boot() || ++n > 50) clearInterval(t); }, 100); }
})();
