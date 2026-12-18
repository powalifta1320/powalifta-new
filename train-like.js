// train-like.js — "Train like": programs POWALIFTA sells under a featured lifter's name and photo (TLX-03..07).
// Shared by the shop (marketplace.html, its lifter page ?lifter=slug), the lifter app (athlete.html: the shop pane,
// My programs, the "You own it" sheet) and admin.html. Plain script, no build step; reads window.DB when it is there.
//
// The data lives in featured_lifters and marketplace_programs (seller = 'platform', featured_lifter_id), see
// sql/migration-train-like-2026-12-10.sql. Before that file runs every read gives nothing and the shop is as before:
// with no published lifter the Train like row is simply not drawn (never an empty section).
//
// ?demo=1 shows ONE made-up lifter (Mara Quill, an invented name: not a real person) with a CSS/SVG silhouette, no
// photo, and one listing, so the feature can be seen without the database. No real lifter's name or likeness is
// anywhere in this file.
(function () {
  'use strict';
  const TL = {};
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  TL.esc = esc;

  TL.isDemo = function () {
    try { return !!window._demoMode || /[?&]demo=1(&|$)/.test(location.search); } catch (e) { return false; }
  };

  // ---------------------------------------------------------------- the demo (made up, in memory)
  TL.DEMO_LIFTER = Object.freeze({
    id: 'demo-tl-1', slug: 'mara-quill', name: 'Mara Quill', demo: true,
    headline: 'Demo lifter, made up for this preview · 76 kg class',
    bio: 'Mara is not a real person. She shows how a lifter\'s page looks: who they are, what they have lifted, and the programs written the way they train. Real lifters appear here only with their signed agreement.',
    bests: { squat: 212.5, bench: 122.5, deadlift: 240, total: 575, unit: 'kg' },
    socialUrl: null, photoPath: null, isPublished: true
  });
  // Four weeks, three days, the three lifts and one accessory each day: reps and RPE written, weights blank (the
  // author's choice, as a bought program arrives).
  function demoWeeks() {
    const plan = [
      [['squat', 'Squat', 4, 5, 7], ['bench', 'Bench press', 4, 6, 7], ['other', 'Barbell row', 3, 10, 7]],
      [['deadlift', 'Deadlift', 4, 4, 7], ['bench', 'Paused bench', 3, 5, 7], ['other', 'Split squat', 3, 8, 7]],
      [['squat', 'Squat', 3, 3, 8], ['bench', 'Bench press', 5, 3, 8], ['deadlift', 'Romanian deadlift', 3, 8, 7]]
    ];
    const weeks = [];
    for (let w = 0; w < 4; w++) {
      const bump = w === 3 ? -1.5 : w * 0.5;   // the last week is a lighter one
      weeks.push({ id: 'demo-tl-w' + w, number: w + 1, days: plan.map((day, d) => ({
        id: 'demo-tl-w' + w + 'd' + d, name: ['Day 1', 'Day 2', 'Day 3'][d],
        exercises: day.map((x, e) => ({ id: 'demo-tl-w' + w + 'd' + d + 'e' + e, lift: x[0], name: x[1],
          sets: Array.from({ length: x[2] }, (_, s) => ({ id: 'demo-tl-w' + w + 'd' + d + 'e' + e + 's' + s, reps: x[3], rpe: Math.min(9.5, x[4] + bump), weight: 0, completed: false })) }))
      })) });
    }
    return weeks;
  }
  TL.demoListings = function () {
    const weeks = demoWeeks();   // the length shown is the program's own, never typed twice
    return [{
      id: 'demo-tl-mkt-1', coachId: 'demo-admin', seller: 'platform', featuredLifterId: TL.DEMO_LIFTER.id,
      title: 'Train like Mara: ' + weeks.length + '-week strength block',
      description: 'Three days a week. Squat, bench and deadlift with one accessory each day, written in reps and RPE the way Mara trains. Week 4 is lighter so you finish fresh.\n\nThis listing is a demo: nothing is sold here.',
      tier: 'short', category: 'strength', priceCents: 4900, weekCount: weeks.length, status: 'published', soldCount: 0,
      lsCheckoutUrl: null, demo: true, programPayload: { weeks }
    }];
  };

  // ---------------------------------------------------------------- lifters
  let _lifters = null, _loading = null;
  // The published lifters (the demo's one under ?demo=1). Cached for the page; never throws.
  TL.loadLifters = function () {
    if (_lifters) return Promise.resolve(_lifters);
    if (TL.isDemo()) { _lifters = [TL.DEMO_LIFTER]; return Promise.resolve(_lifters); }
    if (_loading) return _loading;
    _loading = (async () => {
      try { _lifters = (window.DB && DB.listFeaturedLifters) ? await DB.listFeaturedLifters() : []; }
      catch (e) { _lifters = []; }
      return _lifters;
    })();
    return _loading;
  };
  TL.lifters = function () { return _lifters || []; };
  TL.byId = function (id) { return (_lifters || []).find(l => l.id === id) || null; };
  TL.bySlug = function (slug) { return (_lifters || []).find(l => l.slug === slug) || null; };
  // The lifter a listing is sold under, or null (a coach's listing, or a lifter not public any more).
  TL.lifterOf = function (listing) {
    return listing && listing.seller === 'platform' && listing.featuredLifterId ? TL.byId(listing.featuredLifterId) : null;
  };
  // Programs per lifter, among the listings given (published ones).
  TL.countsFor = function (listings) {
    const n = {};
    (listings || []).forEach(p => { if (p.seller === 'platform' && p.featuredLifterId && p.status === 'published') n[p.featuredLifterId] = (n[p.featuredLifterId] || 0) + 1; });
    return n;
  };
  // Lifters to show in a Train like row: published, with at least one program on sale, in that order.
  TL.rowLifters = function (lifters, listings) {
    const n = TL.countsFor(listings);
    return (lifters || []).filter(l => l.isPublished !== false && n[l.id] > 0);
  };

  TL.photoUrl = function (l) {
    if (!l) return null;
    if (l.photoUrl) return l.photoUrl;
    if (l.photoPath && window.DB && DB.lifterPhotoUrl) return DB.lifterPhotoUrl(l.photoPath);
    return null;
  };
  // The picture: the lifter's photo (cropped to the frame, the face kept: focal point near the top, train-like.css),
  // or, with no photo yet, a drawing: a lifter under the bar, front on, on the platform. Never initials, never a
  // stock picture. The 25 kg plate is the logo's red (the plate's own colour, not an action). Small pictures (the
  // "by" line, the app's rows) crop to the head and the loaded bar, which still reads at 28 px.
  const FIG = '<rect class="tl-fig-floor" x="0" y="448" width="400" height="52"/>' +
    '<g class="tl-fig-body">' +
      '<circle cx="200" cy="146" r="27"/>' +
      '<rect x="150" y="186" width="100" height="44" rx="22"/>' +
      '<rect x="167" y="200" width="66" height="104" rx="26"/>' +
      '<rect x="162" y="288" width="76" height="42" rx="18"/>' +
      '<path d="M181 318 160 434M219 318 240 434" stroke-width="30" stroke-linecap="round" fill="none"/>' +
      '<rect x="134" y="430" width="44" height="14" rx="7"/><rect x="222" y="430" width="44" height="14" rx="7"/>' +
      '<path d="M160 204 128 188M240 204 272 188" stroke-width="20" stroke-linecap="round" fill="none"/>' +
    '</g>' +
    '<rect class="tl-fig-bar" x="34" y="182" width="332" height="9" rx="4.5"/>' +
    '<rect class="tl-fig-red" x="58" y="122" width="24" height="128" rx="6"/><rect class="tl-fig-red" x="318" y="122" width="24" height="128" rx="6"/>' +
    '<rect class="tl-fig-ink" x="84" y="140" width="12" height="92" rx="4"/><rect class="tl-fig-ink" x="304" y="140" width="12" height="92" rx="4"/>' +
    '<rect class="tl-fig-bar" x="98" y="174" width="8" height="25" rx="2"/><rect class="tl-fig-bar" x="294" y="174" width="8" height="25" rx="2"/>';
  const SIL = '<svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' + FIG + '</svg>';
  const SIL_SMALL = '<svg viewBox="40 96 320 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">' + FIG + '</svg>';
  TL.portraitHtml = function (l, cls) {
    const url = TL.photoUrl(l);
    const name = l ? l.name : '';
    if (url) return '<span class="tl-pic ' + (cls || '') + '"><img src="' + esc(url) + '" alt="' + esc(name) + '" loading="lazy" decoding="async"></span>';
    const small = /tl-(by|row)-pic/.test(cls || '');
    return '<span class="tl-pic tl-sil ' + (cls || '') + '" role="img" aria-label="' + esc(name ? name + ', no photo yet' : 'No photo') + '">' + (small ? SIL_SMALL : SIL) + '</span>';
  };

  const fmtW = (v) => (v == null ? '' : (Math.round(Number(v) * 10) / 10).toString());
  // "Squat 212.5 · Bench 122.5 · Deadlift 240 kg" and the total, or '' when none are set.
  TL.bests = function (l) {
    const b = (l && l.bests) || {};
    const out = [];
    [['squat', 'Squat'], ['bench', 'Bench'], ['deadlift', 'Deadlift'], ['total', 'Total']].forEach(([k, label]) => { if (b[k]) out.push({ key: k, label, value: fmtW(b[k]) }); });
    return { items: out, unit: b.unit === 'lb' ? 'lb' : 'kg' };
  };

  // ---------------------------------------------------------------- money (the webhook's rule, for the admin)
  // A coach's listing: coach 80, POWALIFTA 20. A platform listing: the lifter's share is the listing's own
  // lifterSharePct (typed by the admin, no default), the rest POWALIFTA; no coach is paid. null = no valid share.
  // Same rule as supabase/functions/ls-marketplace-webhook saleSplit (test/train-like.test.mjs checks both agree).
  TL.saleSplit = function (totalCents, listing) {
    const total = Math.max(0, Math.round(Number(totalCents) || 0));
    if (listing && listing.seller === 'platform') {
      const p = listing.lifterSharePct;
      if (p === null || p === undefined || p === '' || !isFinite(Number(p)) || Number(p) < 0 || Number(p) > 100) return null;
      const lifter = Math.round(total * Number(p) / 100);
      return { seller: 'platform', platformFeeCents: total - lifter, coachPayoutCents: 0, lifterPayoutCents: lifter };
    }
    const fee = Math.round(total * 0.2);
    return { seller: 'coach', platformFeeCents: fee, coachPayoutCents: total - fee, lifterPayoutCents: 0 };
  };

  // ---------------------------------------------------------------- words a coached lifter sees
  // The owner, 9 Dec: a lifter with a coach may buy, with a warning; they should focus on their coach's program.
  TL.coachedNote = function (coachName) {
    const c = coachName ? String(coachName).trim() : '';
    return (c ? 'You train with ' + c + '. ' : 'You train with a coach. ') + 'This won\'t replace your coach\'s program. It stays in My programs.';
  };
  TL.coachedStart = function (coachName) {
    const c = coachName ? String(coachName).trim() : 'your coach';
    return 'Ask ' + c + ' about running it, or start it if you stop working with them.';
  };

  // A bought program as the lifter starts it: weights blank, ids everywhere, nothing written (the demo's and the
  // fallback when the payload is already in hand). DB.ownedProgram does the same from the database.
  TL.programFrom = function (listing) {
    const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'tl-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    const weeks = ((listing && listing.programPayload && listing.programPayload.weeks) || []).map((wk, i) => Object.assign({}, wk, {
      id: uid(), number: wk.number || i + 1,
      days: (wk.days || []).map(d => Object.assign({}, d, { id: uid(),
        exercises: (d.exercises || []).map(ex => Object.assign({}, ex, { id: uid(),
          sets: (ex.sets || []).map(s => Object.assign({}, s, { id: uid(), weight: 0, completed: false, completedAt: null })) })) })) }));
    return { name: (listing && listing.title) || 'Your program', weeks };
  };

  // ---------------------------------------------------------------- the website (body.site; pages.css look)
  TL.lifterHref = function (l) {
    return 'marketplace.html?lifter=' + encodeURIComponent(l.slug) + (TL.isDemo() ? '&demo=1' : '');
  };
  TL.programHref = function (p) {
    return 'marketplace.html?id=' + encodeURIComponent(p.id) + (TL.isDemo() ? '&demo=1' : '');
  };
  const TIER = { short: 'Short cycle', block: 'Full block', premium: 'Premium' };
  const money = (cents) => (typeof window.fmtPrice === 'function') ? window.fmtPrice(cents) : '$' + (Number(cents || 0) / 100).toFixed(Number(cents || 0) % 100 === 0 ? 0 : 2);
  const firstName = (l) => String((l && l.name) || '').trim().split(/\s+/)[0] || 'them';
  // A lifter's programs on sale, among the listings given, cheapest first.
  TL.programsOf = function (l, listings) {
    return (listings || []).filter(p => l && p.seller === 'platform' && p.featuredLifterId === l.id && p.status === 'published')
      .sort((a, b) => (a.priceCents || 0) - (b.priceCents || 0));
  };
  // The bests in the lift colours (the four on a feature, the three lifts on a card).
  TL.bestsHtml = function (l, o) {
    o = o || {};
    const b = TL.bests(l);
    const items = o.lifts ? b.items.filter(it => it.key !== 'total') : b.items;
    if (!items.length) return '';
    return '<ul class="tl-bests' + (o.cls ? ' ' + o.cls : '') + '" aria-label="Best lifts, ' + b.unit + '">' + items.map(it =>
      '<li class="tl-b-' + it.key + '"><b>' + esc(it.value) + '<small>' + b.unit + '</small></b><span>' + esc(it.label) + '</span></li>').join('') + '</ul>';
  };
  // What a lifter sells, with the page's one crimson action. One program: its name, length and price, and "See the
  // program". Several: one line each (a link to it), and the action opens the lifter's page (o.all) or none (o.all
  // false: the lifter's page shows them as cards).
  TL.offerHtml = function (l, progs, o) {
    o = o || {};
    if (!progs.length) return '';
    if (progs.length === 1) {
      const p = progs[0];
      return '<div class="tl-offer">' +
        '<div class="tl-offer-t"><span class="tl-offer-k">' + esc([TIER[p.tier] || 'Program', p.weekCount ? p.weekCount + ' weeks' : ''].filter(Boolean).join(' · ')) + '</span>' +
          '<a class="tl-offer-name" href="' + esc(TL.programHref(p)) + '">' + esc(p.title) + '</a></div>' +
        '<span class="tl-offer-price">' + esc(money(p.priceCents)) + '</span>' +
        '<a class="btn btn-primary tl-offer-go" href="' + esc(TL.programHref(p)) + '">See the program</a></div>';
    }
    return '<div class="tl-offer is-list"><ul class="tl-offer-rows">' + progs.slice(0, 3).map(p =>
      '<li><a class="tl-offer-row" href="' + esc(TL.programHref(p)) + '"><span class="tl-offer-name">' + esc(p.title) + '</span>' +
        '<span class="tl-offer-k">' + esc([TIER[p.tier] || 'Program', p.weekCount ? p.weekCount + ' weeks' : ''].filter(Boolean).join(' · ')) + '</span>' +
        '<span class="tl-offer-price">' + esc(money(p.priceCents)) + '</span></a></li>').join('') + '</ul>' +
      (o.all !== false ? '<a class="btn btn-primary tl-offer-go" href="' + esc(TL.lifterHref(l)) + '">See ' + esc(firstName(l)) + '\'s ' + progs.length + ' programs</a>' : '') + '</div>';
  };
  // The Train like row. One lifter: a wide feature (photo, name, bests, what they sell, the one action). Two: two
  // features side by side, smaller. Three or more: a grid of portraits (three, then four across), each a link to the
  // lifter's page with their three lifts and "N programs from $X". null when no lifter has a program on sale.
  // The returned element carries the ids of the programs it shows in full (dataset.covers): a shop whose only
  // programs are those does not list them a second time under All programs.
  TL.siteRow = function (lifters, listings) {
    const show = TL.rowLifters(lifters, listings);
    if (!show.length) return null;
    const sec = document.createElement('div');   // a div: the app's section:not([data-pane]) rule pads every section
    const kind = show.length === 1 ? 'one' : show.length === 2 ? 'two' : show.length === 3 ? 'three' : 'many';
    sec.className = 'tl-row tl-is-' + kind;
    sec.id = 'train-like';
    sec.setAttribute('aria-labelledby', 'tlRowH');
    let html = '<div class="tl-row-head"><h2 class="tl-row-h" id="tlRowH">Train like</h2>' +
      '<p class="tl-row-sub">Programs written by lifters, the way they train. Sold by POWALIFTA with each lifter\'s agreement.</p></div>';
    const covers = [];
    if (show.length <= 2) {
      html += '<div class="tl-feats">' + show.map(l => {
        const progs = TL.programsOf(l, listings);
        if (progs.length <= 3) progs.forEach(p => covers.push(p.id));   // shown in full here (three lines at most)
        return '<article class="tl-feat">' +
          '<a class="tl-feat-pic" href="' + esc(TL.lifterHref(l)) + '" tabindex="-1" aria-hidden="true">' + TL.portraitHtml(l, 'tl-feat-img') + '</a>' +
          '<div class="tl-feat-body">' +
            '<h3 class="tl-feat-name"><a href="' + esc(TL.lifterHref(l)) + '">' + esc(l.name) + '</a></h3>' +
            (l.headline ? '<p class="tl-feat-line">' + esc(l.headline) + '</p>' : '') +
            TL.bestsHtml(l, { cls: 'tl-feat-bests' + (show.length === 2 ? ' is-lifts' : ''), lifts: show.length === 2 }) +
            TL.offerHtml(l, progs, { all: true }) +
          '</div></article>';
      }).join('') + '</div>';
      // Two features: one crimson action on the page, the first lifter's; the second's is the quiet button.
      if (show.length === 2) html = html.replace(/(<article class="tl-feat">[\s\S]*?<\/article>[\s\S]*?)btn btn-primary tl-offer-go/, '$1btn tl-offer-go');
    } else {
      const n = TL.countsFor(listings);
      html += '<div class="tl-grid">' + show.map(l => {
        const progs = TL.programsOf(l, listings);
        const from = progs.length ? money(progs[0].priceCents) : '';
        return '<a class="tl-card" href="' + esc(TL.lifterHref(l)) + '">' + TL.portraitHtml(l, 'tl-card-pic') +
          '<span class="tl-card-body"><span class="tl-card-name">' + esc(l.name) + '</span>' +
          (l.headline ? '<span class="tl-card-line">' + esc(l.headline) + '</span>' : '') +
          TL.bestsHtml(l, { cls: 'tl-card-bests', lifts: true }).replace(/<(\/?)ul/g, '<$1span').replace(/<(\/?)li/g, '<$1span') +
          '<span class="tl-card-n">' + n[l.id] + (n[l.id] === 1 ? ' program' : ' programs') + (from ? ' · ' + (progs.length > 1 ? 'from ' : '') + esc(from) : '') + '</span></span>' +
        '</a>';
      }).join('') + '</div>';
    }
    sec.innerHTML = html;
    sec.setAttribute('data-covers', covers.join(','));
    return sec;
  };
  // "by" on a listing card / detail: the lifter with a small photo for a platform listing, else null (the caller
  // keeps the coach line as before).
  TL.byHtml = function (listing, small) {
    const l = TL.lifterOf(listing);
    if (!l) return null;
    return '<span class="tl-by' + (small ? ' tl-by-s' : '') + '">' + TL.portraitHtml(l, 'tl-by-pic') +
      '<span class="tl-by-t"><span class="tl-by-name">' + esc(l.name) + '</span>' + (!small && l.headline ? '<span class="tl-by-line">' + esc(l.headline) + '</span>' : '') + '</span></span>';
  };

  window.TrainLike = TL;
})();
