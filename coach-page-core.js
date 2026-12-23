// coach-page-core.js: the rules of a coach's public page (14 Dec 2026), pure, no DOM. Shared by the page
// (coach-page.js on coach-profile.html), the coach's editor (coach-page-editor.js), the lifter's choices
// (coach-page-lifter.js), the Vercel card function (api/coach-card.js) and the tests (test/coach-page.test.mjs).
// The database enforces the same rules (sql/migration-coach-page-2026-12-14.sql): this is for words and the demo.
//
//   handleNorm(s)               lower case, a leading @ and spaces dropped
//   handleShape(h)              'ok' | 'invalid' | 'reserved' | 'blocked' (blocked: the app's name filter when given)
//   handleMessage(state, h)     the words for a state ('taken', 'yours' and the above)
//   handleFromLocation(path, search)   '/@nina', '/%40nina', '/c/nina', '?h=nina' → 'nina' ('' when none)
//   pageUrl(h) / pageShort(h)   https://www.powalifta.com/@nina · powalifta.com/@nina
//   countsLine(counts)          '18 lifters coached here', only from MIN_COUNT up ('' below)
//   visibleResults(rows)        the demo's results through the database's rule (consent, coach's pick, done, window)
//   defaultShownName(full)      'Sarah K.' from 'Sarah Kim'
//   safeHttps(url)              an https link with a real host, or ''
//   cleanServices(list)         at most 4, each { name, text, price } trimmed and capped
//   demoPage(opts)              an invented coach and invented lifters for ?demo=1
(function (root) {
  'use strict';

  var MIN_COUNT = 5;
  var MAX_SERVICES = 4;
  var HANDLE_RE = /^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$/;
  // The same list as coach_page_reserved() in the migration (the test checks they match).
  var RESERVED = [
    '404', 'about', 'admin', 'athlete', 'bring-your-spreadsheet', 'coach-profile', 'coach', 'data', 'exercises', 'faq', 'for-coaches', 'guide-dots',
    'guide-e1rm', 'guide-peaking', 'guide-rpe', 'guides', 'index', 'join', 'leaderboard', 'marketplace', 'open', 'privacy',
    'reset-password', 'sheet-preview-phone', 'switch', 'terms', 'tests', 'tools-attempts', 'tools-dots', 'tools-plates', 'tools-rpe',
    'tools', 'unsubscribe', 'vs-google-sheets', 'api', 'coach-preview', 'demo-media', 'docs', 'email', 'fonts', 'native', 'plates',
    'site-img', 'sql', 'supabase', 'test', 'vendor', 'j', 'c', 'u', 'p', 'app', 'apps', 'www', 'web', 'mail', 'help', 'support', 'contact',
    'login', 'log_in', 'signin', 'sign_in', 'signup', 'sign_up', 'logout', 'register', 'reset', 'settings', 'account', 'accounts',
    'profile', 'profiles', 'me', 'you', 'home', 'dashboard', 'coaches', 'athletes', 'lifter', 'lifters', 'team', 'teams', 'club', 'clubs',
    'shop', 'store', 'pricing', 'plans', 'plan', 'billing', 'pay', 'payments', 'checkout', 'blog', 'news', 'press', 'careers', 'jobs',
    'legal', 'security', 'status', 'sitemap', 'robots', 'manifest', 'favicon', 'static', 'assets', 'public', 'null', 'undefined',
    'root', 'system', 'staff', 'official', 'moderator', 'mod', 'owner', 'powalifta', 'powa', 'powa.lifta', 'powalifta.com',
    'powaliftaapp', 'powalifta_app', 'powalifta.app', 'builtforthebarbell', 'demo', 'sam', 'search', 'explore', 'discover',
    'apple', 'google', 'instagram', 'tiktok', 'new', 'edit', 'delete', 'api_v1', 'v1', 'www.powalifta.com'
  ];
  var SITE = 'https://www.powalifta.com';

  function handleNorm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/^@+/, '').replace(/\s+/g, ''); }
  // nameFilter: the app's filterNameText (whole words, real names pass); dots and underscores split words, as in SQL.
  function handleShape(raw, nameFilter) {
    var h = handleNorm(raw);
    if (!HANDLE_RE.test(h) || h.indexOf('..') >= 0) return 'invalid';
    if (RESERVED.indexOf(h) >= 0) return 'reserved';
    if (typeof nameFilter === 'function') { var r = nameFilter(h.replace(/[._]/g, ' ')); if (r && r.ok === false) return 'blocked'; }
    return 'ok';
  }
  function handleMessage(state, raw) {
    var h = handleNorm(raw);
    if (state === 'ok') return 'powalifta.com/@' + h + ' is free.';
    if (state === 'yours') return 'That one is yours.';
    if (state === 'taken') return 'Someone already has that one. Try another.';
    if (state === 'reserved') return 'That word is kept for POWALIFTA. Try another.';
    if (state === 'blocked') return 'That has a word we don\'t allow on POWALIFTA. Try another.';
    if (state === 'busy') return 'Too many checks for now. Try again in a while.';
    if (!h) return '3 to 30 letters, numbers, dots or underscores.';
    if (h.length < 3) return 'At least 3 characters.';
    if (h.length > 30) return 'At most 30 characters.';
    if (/[^a-z0-9._]/.test(h)) return 'Only letters, numbers, dots and underscores.';
    if (h.indexOf('..') >= 0) return 'Not two dots in a row.';
    return 'Start and end with a letter, a number or an underscore.';
  }
  function handleFromLocation(pathname, search) {
    var p = String(pathname || '');
    try { p = decodeURIComponent(p); } catch (e) {}
    var m = /^\/(?:@|c\/)([A-Za-z0-9._]{1,40})\/?$/.exec(p);
    var h = m ? m[1] : '';
    if (!h) {
      var q = /[?&](?:h|handle)=([^&#]*)/.exec(String(search || ''));
      if (q) { try { h = decodeURIComponent(q[1]); } catch (e) { h = q[1]; } }
    }
    h = handleNorm(h);
    return HANDLE_RE.test(h) && h.indexOf('..') < 0 ? h : '';
  }
  function pageUrl(h) { return SITE + '/@' + handleNorm(h); }
  function pageShort(h) { return 'powalifta.com/@' + handleNorm(h); }
  function countsLine(counts) {
    var n = counts && Number(counts.lifters);
    return n >= MIN_COUNT ? n + ' lifters coached here' : '';
  }
  // The demo's rows through the same rule as coach_page_public(): the lifter said yes, the coach didn't hide them,
  // the meet is finished and dated inside the coached time (from, up to the day they left), newest first, 12 at most.
  function visibleResults(rows, today) {
    var t = today || new Date().toISOString().slice(0, 10);
    return (rows || []).filter(function (r) {
      return r && r.consent === true && !r.coachHides && r.status === 'done' && r.date <= t && r.date >= (r.from || '0000') &&
        (!r.until || r.date < r.until) && (r.squat > 0 || r.bench > 0 || r.deadlift > 0);
    }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, 12);
  }
  function defaultShownName(full) {
    var parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'A lifter';
    return parts.length > 1 ? parts[0] + ' ' + parts[parts.length - 1].charAt(0).toUpperCase() + '.' : parts[0];
  }
  function safeHttps(url) {
    var s = String(url || '').trim();
    if (!/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"]*)?$/.test(s) || s.length > 300) return '';
    return s;
  }
  function cleanServices(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (s) {
      if (!s || typeof s !== 'object') return;
      var name = String(s.name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
      if (!name) return;
      out.push({ name: name, text: String(s.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200), price: String(s.price || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40) });
    });
    return out.slice(0, MAX_SERVICES);
  }
  function total(r) { return r.squat > 0 && r.bench > 0 && r.deadlift > 0 ? Math.round((r.squat + r.bench + r.deadlift) * 100) / 100 : null; }

  // An invented coach and invented lifters (the app's demo coach, Sam Ellis, and his demo team). No photo: the page's
  // own fallback shows. opts: { empty, closed, brand, hostile, today }
  function demoPage(opts) {
    opts = opts || {};
    var today = opts.today || new Date().toISOString().slice(0, 10);
    var ago = function (d) { return new Date(Date.parse(today + 'T12:00:00Z') - d * 86400000).toISOString().slice(0, 10); };
    var hostile = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
    var page = {
      coach: { id: 'demo-coach', name: opts.hostile ? 'Sam ' + hostile : 'Sam Ellis', avatar_url: null, country_code: 'GB', instagram: 'sam.ellis.strength', tiktok: null,
        bio: opts.hostile ? 'Bio ' + hostile : 'Classic powerlifting coach in Leeds. Strength blocks, meet prep and first meets, every block written for the lifter in front of me. I read every session you log and answer within a day.',
        since: '2025-03-04T09:00:00Z',
        brand_name: opts.brand ? 'Ellis Barbell' : null, brand_color: opts.brand ? '#1f6feb' : null, brand_logo_url: null },
      page: { handle: 'sam.ellis', moved: false, published: true,
        headline: opts.hostile ? hostile : 'Online coaching for Classic lifters, first meet to national level',
        link_url: opts.hostile ? 'javascript:alert(1)' : null,
        applications_open: !opts.closed,
        services: opts.empty ? [] : cleanServices(opts.hostile ? [{ name: hostile, text: hostile, price: hostile }] : [
          { name: 'Online coaching', text: 'A program written every week from what you log, with a check-in and video review.', price: 'from £120 a month' },
          { name: 'Meet prep', text: 'The last 12 weeks before a meet: peaking, attempts and a plan for the day.', price: '£300 for the block' },
          { name: 'Meet day handling', text: 'I run your warm-ups and call your attempts on the platform.', price: '£90 a meet' },
          { name: 'Technique review', text: 'Send three videos, get a written breakdown and drills back within two days.', price: '' }
        ]) },
      results: [], testimonials: [], counts: opts.empty ? null : { lifters: 18 }
    };
    if (!opts.empty) {
      var rows = [
        // The coach demo's own team and meets (app.js _buildCoachDemoData, the coach preview): the same lifters,
        // classes and numbers wherever Sam's team shows. They lift in British Powerlifting (IPF), Classic.
        { name: 'Arjun M.', meet: 'Lakeside Classic', date: ago(152), federation: 'British Powerlifting', wc: '74', squat: 200, bench: 132.5, deadlift: 240, prior: 540, consent: true, status: 'done', from: ago(420) },
        { name: 'Tom B.', meet: 'Ironworks Open', date: ago(210), federation: 'British Powerlifting', wc: '105', squat: 225, bench: 160, deadlift: 280, prior: null, consent: true, status: 'done', from: ago(730) },
        { name: 'Sarah K.', meet: 'Novice Cup', date: ago(250), federation: 'British Powerlifting', wc: '63', squat: 112.5, bench: 62.5, deadlift: 140, prior: null, consent: true, status: 'done', from: ago(340) },
        // Never shown: no consent, hidden by the coach, planned, before the coaching started.
        { name: 'Kofi M.', meet: 'Hidden', date: ago(20), squat: 200, bench: 120, deadlift: 240, consent: false, status: 'done', from: ago(300) },
        { name: 'Nina P.', meet: 'Hidden', date: ago(40), squat: 120, bench: 60, deadlift: 150, consent: true, coachHides: true, status: 'done', from: ago(300) },
        { name: 'Arjun M.', meet: 'Planned', date: ago(-53), squat: 220, consent: true, status: 'planned', from: ago(420) },
        { name: 'Arjun M.', meet: 'Before Sam', date: ago(700), squat: 170, bench: 112.5, deadlift: 210, consent: true, status: 'done', from: ago(420) }
      ];
      page.results = visibleResults(rows, today).map(function (r) {
        var t = total(r);
        return { name: r.name, meet: r.meet, meet_date: r.date, federation: r.federation || '', weight_class: r.wc || '',
          squat_kg: r.squat || null, bench_kg: r.bench || null, deadlift_kg: r.deadlift || null, total: t, best_total: !!(t && r.prior && t > r.prior) };
      });
      page.testimonials = [
        { name: 'Sarah K.', text: opts.hostile ? hostile : 'I came to Sam with no idea how to peak. Twelve weeks later I went eight for nine at my first meet. Every week made sense and he answered every question the same day.', at: ago(40), current: true },
        { name: 'Tom B.', text: 'Two years with Sam and 85 kg on my total. He changes the plan when life gets busy instead of pretending it didn’t.', at: ago(75), current: true },
        { name: 'Elena R.', text: 'Clear programs and honest feedback on my videos, every week.', at: ago(160), current: true }
      ];
    }
    return page;
  }

  var api = { MIN_COUNT: MIN_COUNT, MAX_SERVICES: MAX_SERVICES, RESERVED: RESERVED, HANDLE_RE: HANDLE_RE, SITE: SITE,
    handleNorm: handleNorm, handleShape: handleShape, handleMessage: handleMessage, handleFromLocation: handleFromLocation,
    pageUrl: pageUrl, pageShort: pageShort, countsLine: countsLine, visibleResults: visibleResults, defaultShownName: defaultShownName,
    safeHttps: safeHttps, cleanServices: cleanServices, total: total, demoPage: demoPage };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CoachPageCore = api;
})(typeof window !== 'undefined' ? window : null);
