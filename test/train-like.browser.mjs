// Train like in a real browser, on the demos (TLX-03..07). One made-up lifter (Mara Quill, not a real person) and one
// listing, nothing from a database and nothing sold:
//   the shop: the Train like row (photo-first card), the lifter page, the listing's lifter, the demo's one action;
//   without the demo and with no published lifter the row is simply not there;
//   the lifter app, coached: the note before buying ("won't replace your coach's program"), owning it leaves the
//     current program as it was, the "You own it" sheet offers My programs (no Start), My programs explains;
//   the lifter app, on their own: own it, Start → the preview → started, the old program kept (a past block when it
//     was trained) and Undo puts it back;
//   the iPhone app's layout (html.native, 393 wide): You → My programs lists what is owned with no price, no buy
//     button and no link to the shop.
// Saves screenshots (1440 and 393, dark and light) to SHOTS when it is set.
// Needs a server on the repo root and playwright-core with a Chromium:
//   node ~/powalifta-merge-wt/staging/staging/serve.mjs --root <repo> --port 4700 &   (or any static server)
//   BASE=http://localhost:4700 CHROME_PATH=… node test/train-like.browser.mjs
import fs from 'node:fs';
import path from 'node:path';
import { needChromium } from './need.mjs';
const chromium = await needChromium('train-like');
const BASE = (process.env.BASE || 'http://127.0.0.1:4700').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const errs = [];

async function page(o) {
  o = o || {};
  const ctx = await b.newContext({ viewport: { width: o.w || 1440, height: o.h || 900 }, serviceWorkers: 'block', colorScheme: o.theme || 'dark' });
  // cdnjs and Google Fonts refused too: the page's load event waited on the real network, and the suite timed out when it was slow.
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|fonts\.g(oogleapis|static)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([native, theme]) => {
    if (native) {
      // The real app is Capacitor's: a phone-width ?demo=1 without it is the website since 7ace7ea / ec029a6 (18 Dec), shop and all.
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: {} };
      const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native', 'native-ios'); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); }
    }
    try {
      localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', theme);
      ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
      ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
      localStorage.setItem('powa-daily-quiet', '1');   // the morning check opens by itself on a phone (test/uiscan.mjs does the same)
    } catch (e) { /* none */ }
  }, [!!o.native, o.theme || 'dark']);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push((o.label || '') + ' ' + e.message.slice(0, 200)));
  return { p, ctx };
}
const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(450); await p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const settle = (p, ms) => p.waitForTimeout(ms || 900);

// ---------------------------------------------------------------- the shop (marketplace.html)
for (const theme of ['dark', 'light']) {
  const { p, ctx } = await page({ theme, label: 'shop' });
  await p.goto(BASE + '/marketplace.html?demo=1', { waitUntil: 'load' });
  await p.waitForSelector('#train-like .tl-feat', { timeout: 15000 });
  await settle(p, 600);
  if (theme === 'dark') {
    // One lifter: a wide feature (crumbs design pass, 9 Dec), not a lone card; the one program is in it, not twice.
    const r = await p.evaluate(() => {
      const f = document.querySelector('#train-like .tl-feat'), fr = f.getBoundingClientRect(), h1 = document.querySelector('.s-page-head h1').getBoundingClientRect();
      const go = f.querySelector('.tl-offer-go');
      return { feats: document.querySelectorAll('#train-like .tl-feat').length, href: f.querySelector('.tl-feat-name a').getAttribute('href'), name: f.querySelector('.tl-feat-name').textContent,
        sil: !!f.querySelector('.tl-sil svg'), img: !!f.querySelector('img'), leftEdge: Math.round(fr.left) === Math.round(h1.left), wide: fr.width > 1000,
        go: go && go.getAttribute('href'), crimson: go && go.classList.contains('btn-primary'), price: (f.querySelector('.tl-offer-price') || {}).textContent,
        twice: document.querySelectorAll('#mkGrid .mk-card').length, allH: !!document.querySelector('#tlAllH:not([hidden])') };
    });
    ok('shop: one lifter, a wide feature on the page edge', r.feats === 1 && r.wide && r.leftEdge, JSON.stringify(r));
    ok('shop: the name links to the lifter page', /lifter=mara-quill/.test(r.href) && /demo=1/.test(r.href), r.href);
    ok('shop: a drawing, no photo', r.sil && !r.img);
    ok('shop: the program, its price and the crimson action to it', /id=demo-tl-mkt-1/.test(r.go || '') && r.crimson && /49/.test(r.price || ''), JSON.stringify(r));
    ok('shop: the one program is not listed a second time', r.twice === 0 && !r.allH, JSON.stringify(r));
  }
  await shot(p, 'shop-1440-' + theme);
  await p.goto(BASE + '/marketplace.html?demo=1&lifter=mara-quill', { waitUntil: 'load' });
  await p.waitForSelector('.tl-hero h1', { timeout: 15000 });
  const lp = await p.evaluate(() => ({ h1: document.querySelector('.tl-hero h1').textContent, bests: document.querySelectorAll('.tl-bests li').length,
    progs: document.querySelectorAll('.tl-hero .tl-offer').length, primaries: document.querySelectorAll('main .btn-primary').length, title: document.title }));
  ok('lifter page (' + theme + '): name, four bests, their program with the one crimson action', lp.h1 === 'Mara Quill' && lp.bests === 4 && lp.progs === 1 && lp.primaries === 1, JSON.stringify(lp));
  await shot(p, 'lifter-page-1440-' + theme);
  await p.goto(BASE + '/marketplace.html?demo=1&id=demo-tl-mkt-1', { waitUntil: 'load' });
  await p.waitForSelector('.mk-detail-title', { timeout: 15000 });
  const dt = await p.evaluate(() => ({ by: !!document.querySelector('.mk-detail-meta .tl-by-link'), go: document.querySelector('#mkDemoOpen') && document.querySelector('#mkDemoOpen').getAttribute('href'),
    primaries: document.querySelectorAll('main .btn-primary').length }));
  ok('detail (' + theme + '): the lifter with a link, one crimson action to the app demo', dt.by && /athlete\.html\?demo=1/.test(dt.go || '') && dt.primaries === 1, JSON.stringify(dt));
  await shot(p, 'detail-1440-' + theme);
  await p.goto(BASE + '/marketplace.html?demo=1&lifter=nobody-here', { waitUntil: 'load' });
  await p.waitForSelector('.mk-detail-title', { timeout: 15000 });
  ok('lifter page (' + theme + '): an unknown lifter is not found', /not found/i.test(await p.textContent('.mk-detail-title')));
  await ctx.close();
}
{ // phone width
  const { p, ctx } = await page({ w: 393, h: 852, label: 'shop-393' });
  await p.goto(BASE + '/marketplace.html?demo=1', { waitUntil: 'load' });
  await p.waitForSelector('#train-like .tl-feat', { timeout: 15000 });
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, card: document.querySelector('#train-like .tl-feat').getBoundingClientRect().width, head: document.querySelector('.s-page-head').getBoundingClientRect().width }));
  ok('shop at 393: no sideways scroll, the feature as wide as the page column', r.sw <= 393 && Math.abs(r.card - r.head) < 1, JSON.stringify(r));
  await shot(p, 'shop-393-dark');
  await p.goto(BASE + '/marketplace.html?demo=1&lifter=mara-quill', { waitUntil: 'load' });
  await p.waitForSelector('.tl-hero h1');
  ok('lifter page at 393: no sideways scroll', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 393);
  const cols = await p.evaluate(() => [...document.querySelectorAll('.tl-bests li')].map(li => Math.round(li.getBoundingClientRect().left)));
  ok('lifter page at 393: the bests sit in two columns that line up', cols.length === 4 && cols[0] === cols[2] && cols[1] === cols[3] && cols[1] > cols[0], JSON.stringify(cols));
  await shot(p, 'lifter-page-393-dark');
  await ctx.close();
}
{ // no demo, no published lifter (Supabase refused here): the row is simply absent
  const { p, ctx } = await page({ label: 'shop-live' });
  await p.goto(BASE + '/marketplace.html', { waitUntil: 'load' });
  await p.waitForSelector('#mkGrid .mk-empty, #mkGrid .mk-card, #mkGrid .mk-loading', { timeout: 15000 });
  await settle(p, 2500);
  ok('shop without lifters: no Train like row, no empty section', (await p.locator('#train-like, .tl-row').count()) === 0);
  await ctx.close();
}

{ // the homepage's programs band: a published lifter's name (the read answered here) shows the band with Train like
  const { p, ctx } = await page({ label: 'home' });
  await p.route(/featured_lifters/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ name: 'Mara Quill' }, { name: '<b>Juno</b>' }]) }));
  await p.route(/marketplace_programs/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await p.goto(BASE + '/index.html?home=1', { waitUntil: 'load' });
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await p.waitForFunction(() => { const t = document.getElementById('tlTeaser'); return t && !t.hidden; }, null, { timeout: 15000 }).catch(() => {});
  const h = await p.evaluate(() => { const t = document.getElementById('tlTeaser'), band = document.getElementById('marketplace-teaser'); return { txt: t && t.textContent, html: t && t.innerHTML, shown: !!band && getComputedStyle(band).display !== 'none' }; });
  ok('homepage: the band names the Train like lifters (as text) and shows', h.shown && h.txt === ' Train like Mara Quill and <b>Juno</b>.' && !/<b>/.test(h.html), JSON.stringify(h));
  await ctx.close();
}

// ---------------------------------------------------------------- the lifter app, coached (athlete.html?demo=1)
async function openShop(p, q) {
  await p.goto(BASE + '/athlete.html?' + q + '&tab=marketplace', { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('#marketplaceArea [data-mp="demo-tl-mkt-1"]'), null, { timeout: 20000 });
  await settle(p, 600);
}
const progSnap = (p) => p.evaluate(() => JSON.stringify((Store.get().programs || []).filter(x => x.athleteId === user.id)));
{
  const { p, ctx } = await page({ label: 'coached' });
  await openShop(p, 'demo=1');
  ok('app shop (coached): the Train like row is first', await p.evaluate(() => !!document.querySelector('#mpTrainLike') && document.querySelector('#marketplaceArea').firstElementChild.id === 'mpTrainLike'));
  const before = await progSnap(p);
  await p.evaluate(() => openMarketplaceDetail('demo-tl-mkt-1'));
  await p.waitForSelector('#mpDetailModal.open #mpBuyBtn');
  const note = await p.textContent('#mpDetailModal .tl-coached');
  ok('coached: warned before paying', /You train with .+\. This won't replace your coach's program\. It stays in My programs\./.test(note), note);
  await shot(p, 'app-detail-coached-1440-dark');
  await p.click('#mpBuyBtn');
  await p.waitForSelector('.tl-own-sheet #tlOwnGo');
  const own = await p.evaluate(() => ({ k: document.querySelector('.tl-own-k').textContent, go: document.querySelector('#tlOwnGo').textContent,
    start: [...document.querySelectorAll('.tl-own-sheet button')].some(b => /Start/.test(b.textContent)), note: (document.querySelector('.tl-own-sheet .tl-coached') || {}).textContent || '',
    pic: !!document.querySelector('.tl-own-sheet .tl-own-pic'), primaries: document.querySelectorAll('.tl-own-sheet .btn-primary').length }));
  ok('coached: "You own it", lifter picture, one action: See it in My programs, no Start', own.k === 'You own it' && own.pic && own.go === 'See it in My programs' && !own.start && own.primaries === 1, JSON.stringify(own));
  ok('coached: told to ask the coach', /Ask .+ about running it, or start it if you stop working with them\./.test(own.note), own.note);
  ok('coached: owning it changed nothing in the current program', (await progSnap(p)) === before);
  await shot(p, 'app-owned-coached-1440-dark');
  await p.click('#tlOwnGo');
  await p.waitForSelector('#libraryArea [data-owned="demo-tl-mkt-1"]', { timeout: 10000 });
  const lib = await p.evaluate(() => ({ note: !!document.querySelector('#libraryArea .tl-coached'), txt: document.querySelector('#libraryArea').textContent }));
  ok('coached: My programs lists it with the note, no price', lib.note && /Train like Mara/.test(lib.txt) && !/\$/.test(lib.txt), lib.txt.slice(0, 160));
  await ctx.close();
}

// ---------------------------------------------------------------- the lifter app, on their own (&solo=1)
{
  const { p, ctx } = await page({ label: 'solo' });
  await openShop(p, 'demo=1&solo=1');
  const before = await p.evaluate(() => { const x = (Store.get().programs || []).find(q => q.athleteId === user.id); return { name: x && x.name, id: x && x.id, blocks: (Store.get().programBlocks || []).length, json: JSON.stringify(x) }; });
  await p.evaluate(() => openMarketplaceDetail('demo-tl-mkt-1'));
  await p.waitForSelector('#mpDetailModal.open #mpBuyBtn');
  ok('solo: no coach note', (await p.locator('#mpDetailModal .tl-coached').count()) === 0);
  await p.click('#mpBuyBtn');
  await p.waitForSelector('.tl-own-sheet #tlOwnGo');
  ok('solo: one action, Start this program', (await p.textContent('#tlOwnGo')) === 'Start this program');
  ok('solo: owning it changed nothing', (await p.evaluate(() => JSON.stringify((Store.get().programs || []).find(q => q.athleteId === user.id)))) === before.json);
  await shot(p, 'app-owned-solo-1440-dark');
  await p.click('#tlOwnGo');
  await p.waitForSelector('.pv-sheet .pv-go', { timeout: 10000 });
  const pv = await p.evaluate(() => ({ title: document.querySelector('.pv-sheet .ui-sheet-h').textContent, note: [...document.querySelectorAll('.pv-sheet .pm-note')].map(n => n.textContent).join(' ') }));
  ok('solo: the preview says what happens to the current program', /Train like Mara/.test(pv.title) && /kept as a past block/.test(pv.note) && /undo/.test(pv.note), JSON.stringify(pv));
  await shot(p, 'app-preview-solo-1440-dark');
  await p.click('.pv-sheet .pv-go');
  await p.waitForSelector('.toast-act .ta-btn', { timeout: 10000 });
  await settle(p, 400);
  const after = await p.evaluate(() => { const x = (Store.get().programs || []).find(q => q.athleteId === user.id); return { name: x && x.name, weeks: x && x.weeks.length, blocks: (Store.get().programBlocks || []).length, w0: x && x.weeks[0].days[0].exercises[0].sets[0].weight }; });
  ok('solo: started (weights blank)', after.name === 'Train like Mara: 4-week strength block' && after.weeks === 4 && after.w0 === 0, JSON.stringify(after));
  ok('solo: the old program is kept as a past block (it had training in it)', after.blocks >= before.blocks + 1, before.blocks + ' -> ' + after.blocks);
  await p.click('.toast-act .ta-btn');
  await settle(p, 500);
  const undone = await p.evaluate(() => { const x = (Store.get().programs || []).find(q => q.athleteId === user.id); return { name: x && x.name, blocks: (Store.get().programBlocks || []).length }; });
  ok('solo: Undo puts the old program back, and takes the past block away', undone.name === before.name && undone.blocks === before.blocks, JSON.stringify(undone));
  ok('solo: still owned after Undo', await p.evaluate(() => (Store.get().myPurchases || []).some(s => s.marketplaceProgramId === 'demo-tl-mkt-1')));
  await ctx.close();
}

// ---------------------------------------------------------------- the iPhone app's layout: You → My programs
for (const theme of ['dark', 'light']) {
  const { p, ctx } = await page({ w: 393, h: 852, native: true, theme, label: 'app-' + theme });
  await p.goto(BASE + '/athlete.html?demo=1&solo=1', { waitUntil: 'load' });
  await p.waitForFunction(() => window.user && window.Store && Store.get().programs, null, { timeout: 20000 }).catch(() => {});
  await p.waitForSelector('#tab-you', { state: 'attached', timeout: 20000 });
  await settle(p, 800);
  const noRowBefore = await p.evaluate(() => { document.getElementById('tab-you').click(); return true; }).then(() => settle(p, 600)).then(() => p.evaluate(() => ![...document.querySelectorAll('#youArea .ui-row, #youArea button')].some(r => /My programs/.test(r.textContent))));
  ok('app (' + theme + '): no My programs row before owning anything', noRowBefore);
  // a program owned (bought on the web): the demo's sale, in memory
  await p.evaluate(() => { Store.update(s => { s.myPurchases = [{ id: 'demo-sale-1', marketplaceProgramId: 'demo-tl-mkt-1', payoutStatus: 'pending', amountCents: 4900, createdAt: new Date().toISOString() }]; }); renderAthleteYou(); });
  await settle(p, 400);
  const row = p.locator('#youArea').getByText('My programs', { exact: true });
  ok('app (' + theme + '): You has a My programs row once something is owned', (await row.count()) >= 1);
  ok('app (' + theme + '): You has no Browse programs row', (await p.locator('#youArea').getByText('Browse programs').count()) === 0);
  await row.first().click();
  await p.waitForSelector('#libraryArea [data-owned="demo-tl-mkt-1"]', { timeout: 10000 });
  await settle(p, 400);
  const r = await p.evaluate(() => {
    const pane = document.getElementById('pane-library');
    const txt = pane.innerText;
    const links = [...pane.querySelectorAll('a')].map(a => a.getAttribute('href') || '');
    const vis = (n) => !!n && n.getBoundingClientRect().width > 0;
    return { txt, price: /\$|US\$|USD|€|£/.test(txt), buy: /\bbuy\b|purchase|marketplace|checkout|browse/i.test(txt), shopLink: links.some(h => /marketplace|lemonsqueezy/.test(h)),
      market: vis(document.getElementById('tab-marketplace')) || vis(document.getElementById('pane-marketplace')), sw: document.documentElement.scrollWidth };
  });
  ok('app (' + theme + '): My programs shows the owned program', /Train like Mara/.test(r.txt), r.txt.slice(0, 120));
  ok('app (' + theme + '): no price, no buy words, no link to buy, the shop hidden', !r.price && !r.buy && !r.shopLink && !r.market, JSON.stringify({ price: r.price, buy: r.buy, link: r.shopLink, market: r.market }));
  ok('app (' + theme + '): no sideways scroll', r.sw <= 393, r.sw);
  // the row's picture sits inside the row, centred on it (misalignment is the owner's first complaint)
  const al = await p.evaluate(() => {
    const row = document.querySelector('#libraryArea [data-owned]'), pic = row.querySelector('.tl-row-pic'), title = row.querySelector('.ui-row-title');
    const a = row.getBoundingClientRect(), b = pic.getBoundingClientRect();
    return { dy: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)), inside: b.left >= a.left && b.right <= a.right, gap: Math.round(title.getBoundingClientRect().left - b.right) };
  });
  ok('app (' + theme + '): the row picture is centred in its row', al.dy <= 1 && al.inside, JSON.stringify(al));
  await shot(p, 'app-my-programs-393-' + theme);
  await p.click('#libraryArea [data-owned="demo-tl-mkt-1"]');
  await p.waitForSelector('.tl-own-sheet #tlOwnGo');
  const sh = await p.evaluate(() => { const t = document.querySelector('.tl-own-sheet').innerText; return { t, price: /\$/.test(t), buy: /\bbuy\b|purchase|marketplace/i.test(t) }; });
  ok('app (' + theme + '): the program sheet has no price and no buy words', !sh.price && !sh.buy, sh.t.slice(0, 160));
  await shot(p, 'app-owned-sheet-393-' + theme);
  await ctx.close();
}

// ---------------------------------------------------------------- the admin's forms (admin-train-like.js), stubbed DB
// admin.html needs a signed-in admin; here its two Train like scripts run on a bare page with the database calls
// replaced by recorders, so the forms, their checks and what they send are tested without any database.
{
  const { p, ctx } = await page({ label: 'admin' });
  await p.goto(BASE + '/404.html', { waitUntil: 'load' });
  await p.setContent('<!doctype html><html data-theme="dark"><head><base href="' + BASE + '/"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="train-like.css"></head>' +
    '<body class="powa-app" style="padding:24px"><div id="liftersArea"></div><div id="marketplaceArea"></div>' +
    '<script src="supabase.js"></script><script src="db.js"></script><script src="app.js"></script><script src="train-like.js"></script><script src="admin-train-like.js"></script></body></html>', { waitUntil: 'load' });
  await p.waitForFunction(() => window.AdminTL && window.DB);
  await p.evaluate(() => {
    window.CALLS = [];
    window.cache = { marketplace: [], profiles: [] };
    window.renderAdminMarketplace = () => {};
    window.toast = (m) => window.CALLS.push(['toast', String(m)]);
    const lifters = [{ id: 'L1', slug: 'mara-quill', name: 'Mara Quill', headline: 'Demo lifter, made up', bests: { unit: 'kg' }, agreementOnFile: true, agreementDate: '2026-12-01', sharePct: 25, isPublished: true }];
    DB.adminListFeaturedLifters = async () => ({ rows: lifters });
    DB.adminSaveFeaturedLifter = async (l) => { window.CALLS.push(['saveLifter', JSON.parse(JSON.stringify(l))]); return l.id || 'L-new'; };
    DB.uploadLifterPhoto = async () => 'L-new/photo.jpg';
    DB.listTemplates = async () => [{ id: 't1', name: 'Peaking block', payload: { weeks: [{ number: 1, days: [{ name: 'Day 1', exercises: [] }] }, { number: 2, days: [] }] } }];
    DB.adminCreateListing = async (m) => { window.CALLS.push(['create', JSON.parse(JSON.stringify(m))]); return 'mp-new'; };
    DB.adminUpdateListing = async (id, m) => { window.CALLS.push(['update', id, JSON.parse(JSON.stringify(m))]); };
    DB.listAllMarketplaceProgramsAdmin = async () => [];
  });
  await p.evaluate(() => AdminTL.renderLifters());
  await p.waitForSelector('#liftersArea .tl-adm-row');
  await shot(p, 'admin-lifters-1440-dark');
  // add a lifter: publishing without the agreement is refused in the form
  await p.click('#tlAddLifter');
  await p.waitForSelector('#tlAdmModal #tlSaveLifter');
  const f = await p.evaluate(() => {
    const m = document.getElementById('tlAdmModal');
    const ins = m.querySelectorAll('input[type=text]');
    ins[0].value = 'Juno Barbell'; ins[0].dispatchEvent(new Event('input'));
    const boxes = m.querySelectorAll('input[type=checkbox]');
    boxes[1].checked = true; boxes[1].dispatchEvent(new Event('change'));   // "Show on the website" without the agreement
    return { slug: ins[1].value, pubAfter: boxes[1].checked, said: window.CALLS.filter(c => c[0] === 'toast').map(c => c[1]) };
  });
  ok('admin: the slug follows the name', f.slug === 'juno-barbell', f.slug);
  ok('admin: a lifter cannot go on the website without the agreement', f.pubAfter === false && f.said.some(s => /agreement/.test(s)), JSON.stringify(f));
  await shot(p, 'admin-lifter-form-1440-dark');
  await p.evaluate(() => { const m = document.getElementById('tlAdmModal'); const b = m.querySelectorAll('input[type=checkbox]'); b[0].checked = true; b[0].dispatchEvent(new Event('change')); b[1].checked = true; b[1].dispatchEvent(new Event('change')); m.querySelector('input[type=number][max="100"]').value = '30'; });
  await p.click('#tlSaveLifter');
  await p.waitForFunction(() => window.CALLS.some(c => c[0] === 'saveLifter'));
  const saved = await p.evaluate(() => window.CALLS.find(c => c[0] === 'saveLifter')[1]);
  ok('admin: the lifter is saved with the agreement, the share and on the website', saved.name === 'Juno Barbell' && saved.slug === 'juno-barbell' && saved.agreementOnFile === true && saved.isPublished === true && saved.sharePct === 30, JSON.stringify(saved));
  // a new listing from a template: no share, no save; the share pre-fills from the lifter
  await p.evaluate(() => { window.CALLS.length = 0; AdminTL.openListing(null); });
  await p.waitForSelector('#tlAdmModal #tlSaveListing');
  await p.evaluate(() => {
    const m = document.getElementById('tlAdmModal'), sel = m.querySelectorAll('select');
    sel[0].value = 'L1'; sel[0].dispatchEvent(new Event('change'));
  });
  const pre = await p.evaluate(() => document.querySelector('#tlAdmModal input[type=number][max="100"]').value);
  ok('admin: the lifter\'s usual share pre-fills the listing', pre === '25', pre);
  await p.evaluate(() => {
    const m = document.getElementById('tlAdmModal');
    const share = m.querySelector('input[type=number][max="100"]'); share.value = ''; share.dispatchEvent(new Event('input'));
    const txt = m.querySelectorAll('input[type=text]'); txt[0].value = 'Train like Juno';
    m.querySelector('input[type=number][step="0.01"]').value = '49'; m.querySelector('input[type=number][step="0.01"]').dispatchEvent(new Event('input'));
  });
  await p.click('#tlSaveListing');
  await settle(p, 200);
  const noShare = await p.evaluate(() => ({ made: window.CALLS.some(c => c[0] === 'create'), said: window.CALLS.filter(c => c[0] === 'toast').map(c => c[1]).pop() }));
  ok('admin: no share typed, no listing (no default assumed)', !noShare.made && /share/.test(noShare.said || ''), JSON.stringify(noShare));
  await p.evaluate(() => { const s = document.querySelector('#tlAdmModal input[type=number][max="100"]'); s.value = '20'; s.dispatchEvent(new Event('input')); });
  const split = await p.evaluate(() => [...document.querySelectorAll('#tlAdmModal .dim.text-sm')].map(n => n.textContent).find(t => /Each sale/.test(t)));
  ok('admin: the split is shown before saving', /\$9\.80 to Mara Quill, \$39\.20 to POWALIFTA/.test(split || ''), split);
  await shot(p, 'admin-new-listing-1440-dark');
  await p.click('#tlSaveListing');
  await p.waitForFunction(() => window.CALLS.some(c => c[0] === 'create'));
  const made = await p.evaluate(() => window.CALLS.find(c => c[0] === 'create')[1]);
  ok('admin: the listing goes to the database with the lifter, the share, the template\'s program and the price', made.featuredLifterId === 'L1' && made.lifterSharePct === 20 && made.programPayload.weeks.length === 2 && made.weekCount === 2 && made.priceCents === 4900 && made.status === 'pending_review', JSON.stringify(made).slice(0, 300));
  // edit keeps the program unless a new source is picked
  await p.evaluate(() => { window.CALLS.length = 0; AdminTL.openListing({ id: 'mp9', seller: 'platform', featuredLifterId: 'L1', lifterSharePct: 20, title: 'Old', description: '', tier: 'block', priceCents: 4900, weekCount: 2, status: 'published', lsTestMode: false, lsPriceCents: 4900 }); });
  await p.waitForSelector('#tlAdmModal #tlSaveListing');
  await p.click('#tlSaveListing');
  await p.waitForFunction(() => window.CALLS.some(c => c[0] === 'update'));
  const upd = await p.evaluate(() => window.CALLS.find(c => c[0] === 'update'));
  ok('admin: editing keeps the program and the checkout as they were', upd[1] === 'mp9' && !('programPayload' in upd[2]) && upd[2].check.testMode === false && upd[2].check.priceCents === 4900 && upd[2].status === 'published', JSON.stringify(upd).slice(0, 300));
  await ctx.close();
}

ok('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
console.log('train-like browser: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
