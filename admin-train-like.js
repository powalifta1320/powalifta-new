// admin-train-like.js — the admin's side of "Train like" (TLX-07): the Lifters tab (add, edit, photo, the agreement
// record, the usual share), New listing / Edit listing (a program POWALIFTA sells under a lifter: from one of the
// admin's templates, a payload pasted as JSON, or text read by parseProgramSheet; title, words, tier, focus, weeks,
// price, the lifter's share, then the checkout fields the Approve form already has), and the lifters' lines in
// Payouts ("owed to <lifter>", mark paid). Loaded by admin.html after the shared library and train-like.js.
// Every write goes through the database layer (DB.adminSaveFeaturedLifter, uploadLifterPhoto, adminCreateListing,
// adminUpdateListing); the database refuses a listing on sale without the lifter's agreement, their page and a share.
(function () {
  'use strict';
  const A = { lifters: [], notReady: false, loaded: false, templates: null };
  const esc = (s) => escHtml(s == null ? '' : String(s));
  const money = (c) => '$' + ((Number(c) || 0) / 100).toFixed(2);
  const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  A.slugify = slugify;

  A.load = async function (force) {
    if (A.loaded && !force) return A.lifters;
    const r = await DB.adminListFeaturedLifters();
    A.lifters = r.rows || [];
    A.notReady = !!r.notReady;
    A.error = r.error && !r.notReady ? String(r.error.message || r.error) : '';
    A.loaded = true;
    return A.lifters;
  };
  A.lifterById = (id) => A.lifters.find(l => l.id === id) || null;

  // ------------------------------------------------------------------ a small modal of its own
  function modal(title, build) {
    document.getElementById('tlAdmModal')?.remove();
    const back = el('div', { class: 'modal-backdrop open', id: 'tlAdmModal' });
    const m = el('div', { class: 'modal modal-lg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const x = el('button', { class: 'modal-close', type: 'button', 'aria-label': 'Close' }); x.innerHTML = '&times;';
    const close = () => back.remove();
    x.addEventListener('click', close);
    m.appendChild(x);
    m.appendChild(el('h3', {}, title));
    back.appendChild(m);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.appendChild(back);
    build(m, close);
    return close;
  }
  function field(label, input, hint) {
    const g = el('div', { class: 'form-group' });
    const id = input.id || ('tl-f-' + Math.random().toString(36).slice(2));
    input.id = id;
    g.appendChild(el('label', { for: id }, label));
    g.appendChild(input);
    if (hint) g.appendChild(el('div', { class: 'faded text-xs', style: 'margin-top:4px' }, hint));
    return g;
  }
  function row(...kids) { const r = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px' }); kids.forEach(k => r.appendChild(k)); return r; }
  function check(label, on) {
    const w = el('label', { style: 'display:flex;gap:8px;align-items:center;margin:0 0 12px' });
    const c = el('input', { type: 'checkbox', style: 'width:auto' }); c.checked = !!on;
    w.appendChild(c); w.appendChild(document.createTextNode(label));
    return { wrap: w, box: c };
  }
  const input = (v, attrs) => { const i = el('input', Object.assign({ type: 'text' }, attrs || {})); i.value = v == null ? '' : v; return i; };
  const area = (v, rows) => { const t = el('textarea', { rows: String(rows || 4) }); t.value = v || ''; return t; };

  // ------------------------------------------------------------------ Lifters tab
  A.renderLifters = async function () {
    const host = document.getElementById('liftersArea');
    if (!host) return;
    host.innerHTML = '<p class="dim">Loading…</p>';
    await A.load(true);
    host.innerHTML = '';
    if (A.notReady) {
      host.appendChild(el('div', { class: 'empty' }, el('h3', {}, 'Not switched on yet'), el('p', {}, 'Run sql/migration-train-like-2026-12-10.sql in the Supabase SQL Editor, then create nothing else: the photo bucket comes with it.')));
      return;
    }
    if (A.error) host.appendChild(el('p', { class: 'dim text-sm' }, 'Couldn\'t load the lifters: ' + A.error));
    const top = el('div', { class: 'flex-between mb-16', style: 'gap:12px;flex-wrap:wrap' });
    top.appendChild(el('p', { class: 'dim text-sm', style: 'margin:0;max-width:44em' }, 'People whose programs POWALIFTA sells under their name and photo. A lifter goes on the website, and their programs on sale, only with their signed agreement recorded here.'));
    const add = el('button', { class: 'btn btn-primary', type: 'button', id: 'tlAddLifter' }, 'Add a lifter');
    add.addEventListener('click', () => A.openLifter(null));
    top.appendChild(add);
    host.appendChild(top);
    if (!A.lifters.length) { host.appendChild(el('div', { class: 'empty' }, el('h3', {}, 'No lifters yet'), el('p', {}, 'Add the first one, with their agreement on file, then make a listing for them.'))); return; }
    const counts = {};
    (cache.marketplace || []).forEach(p => { if (p.seller === 'platform' && p.featuredLifterId) counts[p.featuredLifterId] = (counts[p.featuredLifterId] || 0) + 1; });
    A.lifters.forEach(l => {
      const card = el('div', { class: 'tl-adm-row', style: 'display:flex;gap:16px;align-items:center;background:var(--bg-1);border:1px solid var(--line);border-radius:var(--r-lg);padding:16px;margin-bottom:12px' });
      card.insertAdjacentHTML('beforeend', TrainLike.portraitHtml(l, 'tl-row-pic'));
      const t = el('div', { style: 'flex:1;min-width:0' });
      t.appendChild(el('div', { class: 'fw-700' }, l.name));
      t.appendChild(el('div', { class: 'faded text-xs' }, [l.headline, '/' + l.slug, (counts[l.id] || 0) + ' listing' + (counts[l.id] === 1 ? '' : 's')].filter(Boolean).join(' · ')));
      t.appendChild(el('div', { class: 'text-xs', style: 'margin-top:4px;color:' + (l.agreementOnFile ? 'var(--text-2)' : 'var(--brand-red, #dc2637)') },
        (l.agreementOnFile ? 'Agreement on file' + (l.agreementDate ? ' (' + l.agreementDate + ')' : '') : 'No agreement on file') +
        ' · ' + (l.isPublished ? 'On the website' : 'Not on the website') + (l.sharePct != null ? ' · usual share ' + l.sharePct + '%' : '')));
      card.appendChild(t);
      const ed = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, 'Edit');
      ed.addEventListener('click', () => A.openLifter(l));
      card.appendChild(ed);
      host.appendChild(card);
    });
  };

  A.openLifter = function (l) {
    l = l || {};
    const b = l.bests || {};
    modal(l.id ? 'Edit ' + l.name : 'Add a lifter', (m, close) => {
      const name = input(l.name, { maxlength: '80', autocomplete: 'off' });
      const slug = input(l.slug, { maxlength: '60', autocomplete: 'off' });
      let slugTouched = !!l.slug;
      slug.addEventListener('input', () => { slugTouched = true; });
      name.addEventListener('input', () => { if (!slugTouched) slug.value = slugify(name.value); });
      const headline = input(l.headline, { maxlength: '120', placeholder: 'e.g. Federation, weight class' });
      const bio = area(l.bio, 5); bio.maxLength = 2000;
      const bs = input(b.squat, { type: 'number', step: '0.5', min: '0' }), bb = input(b.bench, { type: 'number', step: '0.5', min: '0' });
      const bd = input(b.deadlift, { type: 'number', step: '0.5', min: '0' }), bt = input(b.total, { type: 'number', step: '0.5', min: '0' });
      const unit = el('select', {}); ['kg', 'lb'].forEach(u => unit.appendChild(el('option', { value: u }, u))); unit.value = b.unit === 'lb' ? 'lb' : 'kg';
      const social = input(l.socialUrl, { placeholder: 'https://…' });
      const photo = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
      const share = input(l.sharePct, { type: 'number', min: '0', max: '100', step: '0.5' });
      const agree = check('Their signed agreement is on file', l.agreementOnFile);
      const agreeDate = input(l.agreementDate, { type: 'date' });
      const agreeNote = area(l.agreementNote, 2); agreeNote.placeholder = 'Where the signed copy is, what it covers, how long';
      const pub = check('Show on the website (needs the agreement)', l.isPublished);
      m.appendChild(row(field('Name', name), field('Web address (slug)', slug, 'powalifta.com/marketplace.html?lifter=' + (l.slug || 'their-name'))));
      m.appendChild(field('One line under the name', headline));
      m.appendChild(field('About them', bio));
      m.appendChild(row(field('Best squat', bs), field('Best bench', bb), field('Best deadlift', bd), field('Best total', bt), field('Unit', unit)));
      m.appendChild(row(field('Social link', social), field('Photo (JPEG, PNG or WebP, 2 MB at most)', photo, l.photoPath ? 'A photo is on file. Choose one to replace it.' : 'Use only a photo they gave you or agreed to.')));
      const box = el('div', { style: 'padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-md);margin:4px 0 12px' });
      box.appendChild(el('div', { class: 'fw-700 mb-8' }, 'Agreement (admin only, never public)'));
      box.appendChild(agree.wrap);
      box.appendChild(row(field('Signed on', agreeDate), field('Usual share for them, %', share, 'Pre-fills a new listing. You type the share on each listing.')));
      box.appendChild(field('Note', agreeNote));
      m.appendChild(box);
      m.appendChild(pub.wrap);
      agree.box.addEventListener('change', () => { if (!agree.box.checked) pub.box.checked = false; });
      pub.box.addEventListener('change', () => { if (pub.box.checked && !agree.box.checked) { pub.box.checked = false; toast('Record their agreement first.'); } });
      const save = el('button', { class: 'btn btn-primary btn-block', type: 'button', id: 'tlSaveLifter' }, 'Save');
      m.appendChild(el('div', { class: 'flex gap-8 mt-16' }, save));
      save.addEventListener('click', async () => {
        const nm = name.value.trim(), sl = slugify(slug.value || nm);
        if (!nm) return toast('Their name, please.');
        if (!sl) return toast('A web address: letters, numbers and dashes.');
        const sp = share.value.trim() === '' ? null : Number(share.value);
        if (sp != null && !(sp >= 0 && sp <= 100)) return toast('The share is a number from 0 to 100.');
        const soc = social.value.trim();
        if (soc && !/^https:\/\/\S+$/i.test(soc)) return toast('The social link must start with https://');
        const f = photo.files && photo.files[0];
        if (f && f.size > 2 * 1024 * 1024) return toast('Image too large (max 2 MB)');
        const rec = { id: l.id || null, name: nm, slug: sl, headline: headline.value.trim(), bio: bio.value.trim(),
          bests: { squat: bs.value, bench: bb.value, deadlift: bd.value, total: bt.value, unit: unit.value }, socialUrl: soc || null,
          photoPath: l.photoPath || null, sharePct: sp, agreementOnFile: agree.box.checked, agreementDate: agreeDate.value || null,
          agreementNote: agreeNote.value.trim(), isPublished: pub.box.checked && agree.box.checked };
        save.disabled = true; save.textContent = 'Saving…';
        try {
          // A new lifter is saved unpublished first, so a failed photo upload never leaves a public page without it.
          const wantPub = rec.isPublished;
          if (!rec.id && f) rec.isPublished = false;
          rec.id = await DB.adminSaveFeaturedLifter(rec);
          if (f) {
            rec.photoPath = await DB.uploadLifterPhoto(f, rec.id);
            rec.isPublished = wantPub;
            await DB.adminSaveFeaturedLifter(rec);
          }
          close();
          toast('Saved');
          A.renderLifters();
        } catch (e) {
          console.error('save lifter', e);
          toast('Couldn\'t save: ' + (e.message || 'unknown error'));
          save.disabled = false; save.textContent = 'Save';
        }
      });
    });
  };

  // ------------------------------------------------------------------ listings
  // The program a listing sells, from one of three sources; → { weeks, setFields? } or throws with plain words.
  function readProgram(kind, val, tpls) {
    if (kind === 'template') {
      const t = (tpls || []).find(x => x.id === val);
      if (!t || !t.payload || !Array.isArray(t.payload.weeks) || !t.payload.weeks.length) throw new Error('That template has no weeks in it.');
      return JSON.parse(JSON.stringify({ weeks: t.payload.weeks, setFields: t.payload.setFields }));
    }
    if (kind === 'json') {
      let j;
      try { j = JSON.parse(val); } catch (e) { throw new Error('That isn\'t valid JSON.'); }
      if (Array.isArray(j)) j = { weeks: j };
      if (!j || !Array.isArray(j.weeks) || !j.weeks.length) throw new Error('The JSON needs a "weeks" list.');
      if (!j.weeks.every(w => w && Array.isArray(w.days))) throw new Error('Every week needs a "days" list.');
      return { weeks: j.weeks, setFields: j.setFields };
    }
    const r = parseProgramSheet(val, { unit: 'kg' });
    if (!r.weeks || !r.weeks.length) throw new Error('No weeks could be read from that text.');
    return { weeks: r.weeks, setFields: r.setFields, warnings: (r.warnings || []).length + (r.unsure || []).length };
  }
  A.readProgram = readProgram;

  A.openListing = async function (p) {
    await A.load();
    if (A.notReady) { toast('Run sql/migration-train-like-2026-12-10.sql first.'); return; }
    if (A.templates == null) { try { A.templates = await DB.listTemplates(); } catch (e) { A.templates = []; } }
    p = p || null;
    const platform = !p || p.seller === 'platform';
    modal(p ? 'Edit listing' : 'New listing', (m, close) => {
      m.appendChild(el('p', { class: 'dim text-sm mb-12' }, p ? 'Change any part. Leave the program as it is unless you pick a new source.' : 'A program POWALIFTA sells under a featured lifter. It goes on sale only with their agreement on file, their page on the website and a share set.'));
      let lifterSel = null, share = null;
      if (platform) {
        lifterSel = el('select', {});
        lifterSel.appendChild(el('option', { value: '' }, 'Choose a lifter'));
        A.lifters.forEach(l => lifterSel.appendChild(el('option', { value: l.id }, l.name + (l.agreementOnFile ? '' : ' (no agreement yet)'))));
        lifterSel.value = p ? (p.featuredLifterId || '') : '';
        share = input(p && p.lifterSharePct != null ? p.lifterSharePct : '', { type: 'number', min: '0', max: '100', step: '0.5' });
        lifterSel.addEventListener('change', () => { const l = A.lifterById(lifterSel.value); if (l && share.value === '' && l.sharePct != null) share.value = l.sharePct; paySay(); });
        m.appendChild(row(field('Lifter', lifterSel), field('Their share, % of each sale', share, 'You pay them this by hand. No default: type it per listing.')));
      }
      // the program
      const srcSel = el('select', {});
      (p ? [['keep', 'Keep the current program']] : []).concat([['template', 'One of my templates'], ['json', 'A program pasted as JSON'], ['text', 'Text pasted (week, day, 3x5 @8 …)']]).forEach(([v, t]) => srcSel.appendChild(el('option', { value: v }, t)));
      const tplSel = el('select', {});
      (A.templates || []).forEach(t => tplSel.appendChild(el('option', { value: t.id }, t.name)));
      if (!(A.templates || []).length) tplSel.appendChild(el('option', { value: '' }, 'No templates in this account'));
      const pasted = area('', 8); pasted.placeholder = 'Paste here';
      const srcBox = el('div', {});
      const paintSrc = () => {
        srcBox.innerHTML = '';
        if (srcSel.value === 'template') srcBox.appendChild(field('Template', tplSel));
        if (srcSel.value === 'json' || srcSel.value === 'text') srcBox.appendChild(field(srcSel.value === 'json' ? 'Program JSON ({ "weeks": [ … ] })' : 'Program text', pasted, srcSel.value === 'text' ? 'Read the same way as Import in the program builder. Lines it can\'t read are kept as notes.' : null));
      };
      srcSel.addEventListener('change', paintSrc);
      m.appendChild(field('Program from', srcSel));
      m.appendChild(srcBox); paintSrc();
      const title = input(p ? p.title : '', { maxlength: '120' });
      const desc = area(p ? p.description : '', 5);
      const tier = el('select', {}); [['short', 'Short cycle'], ['block', 'Full block'], ['premium', 'Premium']].forEach(([v, t]) => tier.appendChild(el('option', { value: v }, t))); tier.value = p ? p.tier : 'block';
      const cat = el('select', {}); cat.appendChild(el('option', { value: '' }, 'No focus')); (window.MARKET_CATEGORIES || []).forEach(c => cat.appendChild(el('option', { value: c.key }, c.label))); cat.value = p && p.category ? p.category : '';
      const weeks = input(p ? p.weekCount : '', { type: 'number', min: '1', max: '52', step: '1' });
      const price = input(p ? (p.priceCents / 100).toFixed(2) : '', { type: 'number', min: '1', step: '0.01' });
      m.appendChild(field('Title', title));
      m.appendChild(field('Description', desc));
      m.appendChild(row(field('Tier', tier), field('Focus', cat), field('Weeks', weeks, 'From the program when empty'), field('Price, USD', price)));
      const pay = el('div', { class: 'dim text-sm mb-12', style: 'padding:10px 12px;background:var(--bg-2);border-radius:var(--r-md)' });
      m.appendChild(pay);
      function paySay() {
        const cents = Math.round(Number(price.value) * 100) || 0;
        const sp = TrainLike.saleSplit(cents, platform ? { seller: 'platform', lifterSharePct: share && share.value !== '' ? Number(share.value) : null } : { seller: 'coach' });
        const l = lifterSel ? A.lifterById(lifterSel.value) : null;
        const ap = sp ? A.appleSplit(cents, platform ? { seller: 'platform', lifterSharePct: share && share.value !== '' ? Number(share.value) : null } : { seller: 'coach' }, 3000) : null;
        pay.textContent = !cents ? 'Set a price to see the split.' : !sp ? 'Type the lifter\'s share to see the split.'
          : (platform ? 'Each sale at ' + money(cents) + ': ' + money(sp.lifterPayoutCents) + ' to ' + (l ? l.name : 'the lifter') + ', ' + money(sp.platformFeeCents) + ' to POWALIFTA (before Lemon Squeezy\'s fee).'
            : 'Each sale at ' + money(cents) + ': ' + money(sp.coachPayoutCents) + ' to the coach (80%), ' + money(sp.platformFeeCents) + ' to POWALIFTA.')
            + (ap ? ' In the iPhone app Apple keeps its cut first: at 30%, ' + money(ap.storeFeeCents) + ' to Apple and ' + money(platform ? ap.lifterPayoutCents : ap.coachPayoutCents) + ' to ' + (platform ? (l ? l.name : 'the lifter') : 'the coach') + ' (15% on the Small Business Program).' : '');
      }
      price.addEventListener('input', paySay); if (share) share.addEventListener('input', paySay); paySay();
      // the checkout (as the Approve form)
      const ck = el('div', { style: 'padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-md);margin:4px 0 12px' });
      ck.appendChild(el('div', { class: 'fw-700 mb-8' }, 'Checkout (Lemon Squeezy)'));
      const pid = input(p ? p.lsProductId : ''), vid = input(p ? p.lsVariantId : ''), url = input(p ? p.lsCheckoutUrl : '', { placeholder: 'https://powalifta.lemonsqueezy.com/checkout/buy/…' });
      const live = check('Checkout is live (not test mode)', p ? p.lsTestMode === false : false);
      const ckPrice = input(p && p.lsPriceCents != null ? p.lsPriceCents : '', { type: 'number', min: '1', step: '1' });
      ck.appendChild(row(field('Product ID', pid), field('Variant ID', vid)));
      ck.appendChild(field('Checkout URL', url));
      ck.appendChild(live.wrap);
      ck.appendChild(field('Checkout price (USD cents, as Lemon Squeezy shows it)', ckPrice));
      m.appendChild(ck);
      // The iPhone app (Apple in-app purchase, migration-apple-programs-2026-12-13.sql): the listing sells there only
      // with an App Store product id; the app shows Apple's own price for it, never this one.
      const ap = el('div', { style: 'padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-md);margin:4px 0 12px' });
      ap.appendChild(el('div', { class: 'fw-700 mb-8' }, 'iPhone app (Apple in-app purchase)'));
      const appleReady = (cache.marketplace || {}).appleProducts !== false;
      const apple = input(p ? p.appleProductId : '', { id: 'tlAppleProduct', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', maxlength: '100',
        placeholder: 'com.powalifta.app.program.' + (slugify(p ? p.title : '') || 'your-program') });
      if (!appleReady) apple.disabled = true;
      ap.appendChild(field('Apple product id', apple, appleReady
        ? 'Pattern: com.powalifta.app.program.<slug>. Make it in App Store Connect first (a non-consumable, Family Sharing off, priced near this listing). Empty = not sold in the app.'
        : 'Run sql/migration-apple-programs-2026-12-13.sql first.'));
      m.appendChild(ap);
      const status = el('select', {}); [['pending_review', 'Not on sale yet (draft)'], ['published', 'On sale'], ['unpublished', 'Hidden']].forEach(([v, t]) => status.appendChild(el('option', { value: v }, t)));
      status.value = p ? (p.status === 'rejected' ? 'unpublished' : p.status) : 'pending_review';
      m.appendChild(field('Status', status));
      const save = el('button', { class: 'btn btn-primary btn-block', type: 'button', id: 'tlSaveListing' }, p ? 'Save' : 'Create listing');
      m.appendChild(el('div', { class: 'flex gap-8 mt-16' }, save));
      save.addEventListener('click', async () => {
        try {
          const rec = {};
          if (platform) {
            if (!lifterSel.value) return toast('Choose the lifter.');
            const sp = share.value === '' ? null : Number(share.value);
            if (sp == null || !(sp >= 0 && sp <= 100)) return toast('Type the lifter\'s share, 0 to 100.');
            rec.featuredLifterId = lifterSel.value; rec.lifterSharePct = sp;
          }
          if (srcSel.value !== 'keep') {
            const src = srcSel.value === 'template' ? tplSel.value : pasted.value;
            if (!src || !String(src).trim()) return toast('Choose or paste the program.');
            const prog = readProgram(srcSel.value, src, A.templates);
            rec.programPayload = { weeks: prog.weeks };
            if (prog.setFields) rec.programPayload.setFields = prog.setFields;
            if (prog.warnings) toast(prog.warnings + ' line(s) were kept as notes: check the preview after saving.');
          }
          rec.title = title.value.trim(); rec.description = desc.value.trim(); rec.tier = tier.value; rec.category = cat.value || null;
          if (!rec.title) return toast('A title, please.');
          const cents = Math.round(Number(price.value) * 100);
          if (!(cents > 0)) return toast('A price above $0.');
          rec.priceCents = cents;
          const wk = weeks.value === '' ? (rec.programPayload ? rec.programPayload.weeks.length : (p ? p.weekCount : 0)) : Math.round(Number(weeks.value));
          rec.weekCount = wk;
          const u = url.value.trim();
          if (u && !/^https:\/\//.test(u)) return toast('The checkout URL must start with https://');
          rec.lsProductId = pid.value.trim(); rec.lsVariantId = vid.value.trim(); rec.lsCheckoutUrl = u;
          const cp = ckPrice.value.trim() === '' ? null : Math.round(Number(ckPrice.value));
          if (cp != null && !(cp > 0)) return toast('Checkout price is a whole number of cents, like 4900.');
          rec.check = { testMode: !live.box.checked, priceCents: cp };
          const apId = apple.value.trim();
          if (apId && !A.APPLE_PRODUCT_RE.test(apId)) return toast('The Apple product id must look like com.powalifta.app.program.your-program (lower case).');
          if ((apId || null) !== ((p && p.appleProductId) || null)) rec.appleProductId = apId || null;   // sent only when changed
          rec.status = status.value;
          if (!p && !rec.programPayload) return toast('Choose or paste the program.');
          save.disabled = true; save.textContent = 'Saving…';
          if (p) await DB.adminUpdateListing(p.id, rec);
          else await DB.adminCreateListing(rec);
          cache.marketplace = await DB.listAllMarketplaceProgramsAdmin();
          close();
          const st = marketCheckoutState(Object.assign({ priceCents: cents }, { lsCheckoutUrl: u }), rec.check, 'www.powalifta.com');
          toast(rec.status !== 'published' ? 'Saved. Not on sale yet.' : st.ok ? 'Saved and on sale.' : 'Saved, but Buy won\'t show on powalifta.com until the checkout is live at this price.');
          renderAdminMarketplace();
        } catch (e) {
          console.error('save listing', e);
          toast('Couldn\'t save: ' + (e.message || 'unknown error'));
          save.disabled = false; save.textContent = p ? 'Save' : 'Create listing';
        }
      });
    });
  };

  // The marketplace tab's head: New listing, and what is missing before Train like works.
  A.marketHead = function (area) {
    const bar = el('div', { class: 'flex-between mb-16', style: 'gap:12px;flex-wrap:wrap' });
    const mp = cache.marketplace || [];
    bar.appendChild(el('p', { class: 'dim text-sm', style: 'margin:0;max-width:44em' }, mp.trainLike === false
      ? 'Train like (programs sold under a featured lifter) needs sql/migration-train-like-2026-12-10.sql. Coach listings work as before.'
      : 'Coach listings wait for review below. Train like listings are yours: New listing, then Edit to change one.'));
    const nb = el('button', { class: 'btn btn-primary', type: 'button', id: 'tlNewListing' }, 'New listing');
    if (mp.trainLike === false) nb.disabled = true;
    nb.addEventListener('click', () => A.openListing(null));
    bar.appendChild(nb);
    area.appendChild(bar);
  };
  // Under a listing's title: who it is sold under.
  A.byLine = function (p) {
    if (p.seller !== 'platform') return null;
    const l = A.lifterById(p.featuredLifterId);
    return 'Train like · ' + (l ? l.name : 'a lifter') + ' · their share ' + (p.lifterSharePct != null ? p.lifterSharePct + '%' : 'not set');
  };

  // The iPhone app (migration-apple-programs-2026-12-13.sql). The product id shape the database accepts, and the split
  // of an App Store sale: Apple's cut first (bps; the server's APPLE_COMMISSION_PCT decides the real one and stores it
  // on the sale), then the web's split of the rest. The same rule as supabase/functions/_shared/apple-programs.ts
  // appleSaleSplit (test/apple-programs-ui.test.mjs checks they agree).
  A.APPLE_PRODUCT_RE = /^com\.powalifta\.app\.program\.[a-z0-9]+([._-][a-z0-9]+)*$/;
  A.appleSplit = function (totalCents, program, feeBps) {
    const total = Math.max(0, Math.round(Number(totalCents) || 0));
    const bps = Number.isFinite(Number(feeBps)) && Number(feeBps) >= 0 && Number(feeBps) <= 10000 ? Math.round(Number(feeBps)) : 3000;
    const storeFee = Math.round(total * bps / 10000), net = total - storeFee;
    if (program && program.seller === 'platform') {
      const pct = program.lifterSharePct != null ? program.lifterSharePct : program.lifter_share_pct;
      if (pct === null || pct === undefined || pct === '' || !Number.isFinite(Number(pct)) || Number(pct) < 0 || Number(pct) > 100) return null;
      const lifter = Math.round(net * Number(pct) / 100);
      return { storeFeeBps: bps, storeFeeCents: storeFee, platformFeeCents: net - lifter, coachPayoutCents: 0, lifterPayoutCents: lifter };
    }
    const fee = Math.round(net * 2000 / 10000);
    return { storeFeeBps: bps, storeFeeCents: storeFee, platformFeeCents: fee, coachPayoutCents: net - fee, lifterPayoutCents: 0 };
  };
  // Payouts: where a sale came from, in words ("App Store, Apple kept $15.00 (30%)").
  A.providerLabel = function (s) {
    if (s.provider === 'apple') return 'App Store' + (s.testMode ? ' (test)' : '') + (s.storeFeeCents ? ', Apple kept ' + money(s.storeFeeCents) + ' (' + (s.storeFeeBps / 100) + '%)' : '');
    if (s.provider === 'manual') return 'Delivered by hand' + (s.lsOrderId ? ' · order ' + s.lsOrderId : '');
    return 'Lemon Squeezy · order ' + (s.lsOrderId || '–');
  };

  // Payouts: who a sale is owed to. A platform sale: its lifter (lifterPayoutCents); a coach sale: the coach.
  A.payeeKey = (s) => s.seller === 'platform' ? 'lifter:' + (s.featuredLifterId || '?') : s.coachId;
  A.owed = (s) => (Number(s.coachPayoutCents) || 0) + (Number(s.lifterPayoutCents) || 0);
  A.payeeName = function (key) {
    if (String(key).indexOf('lifter:') !== 0) return null;
    const l = A.lifterById(key.slice(7));
    return { name: 'Owed to ' + (l ? l.name : 'a featured lifter'), sub: 'Train like · pay them by hand, then mark paid' };
  };

  window.AdminTL = A;
})();
