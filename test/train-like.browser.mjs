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
  await ctx.route(/supabase\.co|plausible\.io/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(([native, theme]) => {
    if (native) {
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
  await p.waitForSelector('#train-like .tl-card', { timeout: 15000 });
  if (theme === 'dark') {
    const r = await p.evaluate(() => {
      const card = document.querySelector('#train-like .tl-card');
      const row = document.querySelector('#train-like').getBoundingClientRect(), grid = document.querySelector('.mk-grid');
      const prog = document.querySelector('.mk-grid .mk-card');
      return { cards: document.querySelectorAll('#train-like .tl-card').length, href: card.getAttribute('href'), name: card.querySelector('.tl-card-name').textContent,
        sil: !!card.querySelector('.tl-sil svg'), img: !!card.querySelector('img'), first: row.top < grid.getBoundingClientRect().top,
        leftEdge: Math.round(card.getBoundingClientRect().left) === Math.round(prog.getBoundingClientRect().left),
        sameWidth: Math.abs(card.getBoundingClientRect().width - prog.getBoundingClientRect().width) < 1,
        byOnCard: !!prog.querySelector('.tl-by'), coachLine: prog.querySelector('.mk-card-coach').textContent };
    });
    ok('shop: one lifter card, first', r.cards === 1 && r.first, JSON.stringify(r));
    ok('shop: the card links to the lifter page', /lifter=mara-quill/.test(r.href) && /demo=1/.test(r.href), r.href);
    ok('shop: a silhouette, no photo', r.sil && !r.img);
    ok('shop: the lifter card lines up with the program cards (left edge, width)', r.leftEdge && r.sameWidth, JSON.stringify(r));
    ok('shop: the program card shows the lifter, not a coach', r.byOnCard && /Mara Quill/.test(r.coachLine) && !/by /.test(r.coachLine), r.coachLine);
  }
  await shot(p, 'shop-1440-' + theme);
  await p.goto(BASE + '/marketplace.html?demo=1&lifter=mara-quill', { waitUntil: 'load' });
  await p.waitForSelector('.tl-hero h1', { timeout: 15000 });
  const lp = await p.evaluate(() => ({ h1: document.querySelector('.tl-hero h1').textContent, bests: document.querySelectorAll('.tl-bests li').length,
    progs: document.querySelectorAll('.mk-grid .mk-card').length, title: document.title }));
  ok('lifter page (' + theme + '): name, four bests, their program', lp.h1 === 'Mara Quill' && lp.bests === 4 && lp.progs === 1, JSON.stringify(lp));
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
  await p.waitForSelector('#train-like .tl-card', { timeout: 15000 });
  const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, card: document.querySelector('#train-like .tl-card').getBoundingClientRect().width, prog: document.querySelector('.mk-grid .mk-card').getBoundingClientRect().width }));
  ok('shop at 393: no sideways scroll, cards as wide as the programs', r.sw <= 393 && Math.abs(r.card - r.prog) < 1, JSON.stringify(r));
  await shot(p, 'shop-393-dark');
  await p.goto(BASE + '/marketplace.html?demo=1&lifter=mara-quill', { waitUntil: 'load' });
  await p.waitForSelector('.tl-hero h1');
  ok('lifter page at 393: no sideways scroll', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 393);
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

ok('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
console.log('train-like browser: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
