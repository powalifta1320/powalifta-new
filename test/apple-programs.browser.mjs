// Buying a marketplace program in the iPhone app (13 Dec 2026), in a real browser, on the lifter demo, with the App
// Store stubbed: window.Capacitor says "native iOS" and PowaIAP answers as StoreKitPlugin.swift does; the database's
// three calls (listAppleProgramProducts, appleProgramSync, listMyPurchases) are replaced in the page. The demo's one
// made-up listing (train-like.js, no real person) is the one the App Store "prices". The demo allows no purchase in the
// app on its own; the test switches that on with window.__APPLE_PROGRAMS_DEMO_OK.
// Checked:
//   - the website (no Capacitor), wide and phone-width: the web's shop (no apple-shop, the web demo's own buy);
//   - the app without any App Store product: the shop stays hidden (no Browse programs; the pane, if opened, says where
//     programs come from in the app: no listing, no price, no buy);
//   - the app with one: You → Browse programs, the pane lists only that listing at Apple's localized string (€54,99),
//     no "$", no Lemon Squeezy, no link out; its detail has one crimson action "Buy for €54,99" and Restore purchases;
//   - every state says what happened: loading (the button waits, disabled), cancelled, Ask to Buy pending, a refusal
//     before the sheet, a server failure after the charge (kept unfinished), already owned, and the purchase itself
//     ending in "You own it" with the transaction finished only after the server answered, then Owned in the list;
//   - a coached lifter reads the existing note before the Buy button;
//   - Restore purchases says what came back.
// Needs a server on the repo root and playwright-core with a Chromium:
//   python3 -m http.server 4901 --bind 127.0.0.1 &   BASE=http://127.0.0.1:4901 CHROME_PATH=… node test/apple-programs.browser.mjs
import fs from 'node:fs';
import path from 'node:path';
import { needChromium } from './need.mjs';
const chromium = await needChromium('apple-programs');
const BASE = (process.env.BASE || 'http://127.0.0.1:4901').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const errs = [];
const PROD = 'com.powalifta.app.program.mara-test';
const LISTING = 'demo-tl-mkt-1';

// The App Store and the database, as the page sees them. `cfg`: { app, rows }.
function stub(cfg) {
  window.__toasts = []; window.__finished = []; window.__purchases = []; window.__syncs = [];
  window.__purchase = { state: 'purchased', jws: 'jws-buy', productId: 'com.powalifta.app.program.mara-test', transactionId: '4242' };
  window.__server = { ok: true, kind: 'program', programId: 'demo-tl-mkt-1', saleId: 'sale-apple-1', status: 200 };
  window.__owned = [];
  window.__ents = { synced: true, entitlements: [] };
  window.__purchaseGate = null;
  try {
    localStorage.setItem('powa-consent', 'essential'); localStorage.setItem('powa-theme', 'dark'); localStorage.setItem('powa-daily-quiet', '1');
    ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1'));
    ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1'));
  } catch (e) { /* none */ }
  if (!cfg.app) return;
  window.__APPLE_PROGRAMS_DEMO_OK = true;
  const patchDb = () => {
    if (!window.DB || window.DB.__patched) return;
    window.DB.__patched = true;
    window.DB.listAppleProgramProducts = async () => cfg.rows;
    window.DB.appleProgramSync = async (jws) => { window.__syncs.push(jws); const s = window.__server; if (s && s.ok) window.__owned = [{ id: s.saleId || 'sale-x', marketplaceProgramId: s.programId, payoutStatus: 'pending', provider: 'apple' }]; return s; };
    window.DB.listMyPurchases = async () => window.__owned.slice();
  };
  const listeners = {};
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    Plugins: { PowaIAP: {
      isSupported: async () => { patchDb(); return { supported: true }; },
      getEntitlements: async () => ({ entitlements: [] }),
      getProgramProducts: async ({ productIds }) => { patchDb(); return { products: productIds.filter((id) => id === 'com.powalifta.app.program.mara-test').map((id) => ({ id, displayName: 'Train like Mara', displayPrice: '€54,99', price: 54.99 })), requested: productIds }; },
      purchaseProgram: async (o) => { window.__purchases.push(o); if (window.__purchaseGate) await window.__purchaseGate; const p = window.__purchase; if (p.state === 'error') throw new Error(p.message); return p; },
      finishProgramTransaction: async ({ transactionId }) => { window.__finished.push(transactionId); return { finished: true }; },
      getProgramEntitlements: async () => window.__ents,
      restorePrograms: async () => window.__ents,
      addListener: (name, fn) => { listeners[name] = fn; return { remove() {} }; },
    } },
  };
}

async function open(url, o) {
  o = o || {};
  const ctx = await b.newContext({ viewport: { width: o.w || 393, height: o.h || 852 }, serviceWorkers: 'block', colorScheme: 'dark' });
  await ctx.route(/supabase\.co|plausible\.io|cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort('blockedbyclient'));
  await ctx.addInitScript(stub, { app: !!o.app, rows: o.rows || [{ id: LISTING, appleProductId: PROD }] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push((o.label || url) + ': ' + e.message.slice(0, 200)));
  await p.goto(BASE + url, { waitUntil: 'load' });
  await p.waitForFunction(() => window.Store && document.querySelector('#pane-today, #pane-you'), null, { timeout: 20000 });
  await p.waitForTimeout(1200);
  await p.evaluate(() => { const orig = window.toast; window.toast = (m, ms) => { window.__toasts.push(m); return orig(m, ms); }; });
  return { p, ctx };
}
const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false }); } };
const youRows = (p) => p.evaluate(() => { document.getElementById('tab-you')?.click(); return new Promise((r) => setTimeout(() => r(Array.from(document.querySelectorAll('#pane-you .ui-row, #pane-you [class*="row"]')).map((x) => x.textContent.replace(/\s+/g, ' ').trim())), 500)); });
async function openShop(p) {
  await p.evaluate(() => document.getElementById('tab-marketplace').click());
  await p.waitForTimeout(800);
}
async function openDetail(p) {
  await p.evaluate((id) => openMarketplaceDetail(id), LISTING);
  await p.waitForSelector('#mpDetailModal.open', { timeout: 5000 });
}
const lastToast = (p) => p.evaluate(() => window.__toasts[window.__toasts.length - 1] || '');

// ---------------------------------------------------------------- the website: unchanged
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { w: 1440, h: 900, label: 'web wide' });
  const r = await p.evaluate(() => ({ shop: document.documentElement.classList.contains('apple-shop'), ap: !!window.ApplePrograms, on: window.ApplePrograms && ApplePrograms.on }));
  ok('web: no apple-shop, nothing on', r.ap && !r.shop && !r.on, JSON.stringify(r));
  await openShop(p); await openDetail(p);
  const d = await p.evaluate(() => ({ demoBuy: (document.getElementById('mpBuyBtn') || {}).textContent || '', apple: !!document.getElementById('mpAppleBuyBtn') }));
  ok('web: the demo\'s own buy, no Apple button', /\$49\.00 \(demo\)/.test(d.demoBuy) && !d.apple, JSON.stringify(d));
  await ctx.close();
}
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { label: 'web phone' });
  const r = await p.evaluate(() => ({ cls: document.documentElement.className, shop: document.documentElement.classList.contains('apple-shop') }));
  ok('web phone demo (app layout, no Capacitor): the website, no Apple shop', /web-demo/.test(r.cls) && !r.shop, JSON.stringify(r));
  const rows = await youRows(p);
  // ec029a6 (18 Dec): the phone-width website sells as the website does (it was a black pane before).
  ok('web phone demo: You has Browse programs', rows.some((t) => /Browse programs/.test(t)), rows.join(' | ').slice(0, 300));
  await openShop(p);
  const s = await p.evaluate(() => { const e = document.getElementById('pane-marketplace'); return { h: e.getBoundingClientRect().height, t: e.innerText }; });
  ok('web phone demo: the shop opens with its listing', s.h > 200 && /Train like Mara/i.test(s.t), s.t.replace(/\n+/g, ' | ').slice(0, 160));
  await openDetail(p);
  const d = await p.evaluate(() => ({ demoBuy: (document.getElementById('mpBuyBtn') || {}).textContent || '', apple: !!document.getElementById('mpAppleBuyBtn') }));
  ok('web phone demo: the web\'s own buy, no Apple button', /\$49\.00 \(demo\)/.test(d.demoBuy) && !d.apple, JSON.stringify(d));
  await ctx.close();
}

// ---------------------------------------------------------------- the app, no App Store product: hidden as today
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { app: true, rows: [], label: 'app none' });
  const r = await p.evaluate(() => ({ native: document.documentElement.classList.contains('native'), webDemo: document.documentElement.classList.contains('web-demo'),
    shop: document.documentElement.classList.contains('apple-shop'), loaded: ApplePrograms.loaded }));
  ok('app without products: native, loaded, no shop', r.native && !r.webDemo && r.loaded && !r.shop, JSON.stringify(r));
  const rows = await youRows(p);
  ok('app without products: no Browse programs row', !rows.some((t) => /Browse programs/.test(t)), rows.join(' | ').slice(0, 300));
  await openShop(p);
  // ec029a6 (18 Dec): if anything routes to the pane it says where programs come from in the app, never a black page. Apple
  // 3.1.1: nothing in it sells (no listing, no price, no buy, no link out), the shop's head and search hidden.
  const np = await p.evaluate(() => { const e = document.getElementById('pane-marketplace'); return { t: e.innerText.replace(/\n+/g, ' | '), tab: getComputedStyle(document.getElementById('tab-marketplace')).display,
    inputs: [...e.querySelectorAll('input, select')].filter((x) => x.offsetParent).length, links: [...e.querySelectorAll('a[href]')].filter((x) => x.offsetParent).map((x) => x.getAttribute('href')) }; });
  ok('app without products: the pane says where programs come from in the app', /Programs in the app/.test(np.t) && /Pick a program/.test(np.t) && np.tab === 'none', np.t.slice(0, 240));
  ok('app without products: nothing in the pane sells', !/[$€£]|\bUSD\b|\bbuy\b|purchase|checkout|Train like|Mara/i.test(np.t) && !np.inputs && !np.links.length, JSON.stringify(np).slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- the app with one product
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { app: true, label: 'app shop' });
  const r = await p.evaluate(() => ({ shop: document.documentElement.classList.contains('apple-shop'), price: ApplePrograms.priceOf({ id: 'demo-tl-mkt-1' }) }));
  ok('app: the App Store priced the listing, apple-shop on', r.shop && r.price === '€54,99', JSON.stringify(r));
  const rows = await youRows(p);
  ok('app: You shows Browse programs (and My programs)', rows.some((t) => /Browse programs/.test(t)) && rows.some((t) => /My programs/.test(t)), rows.join(' | ').slice(0, 400));
  await openShop(p);
  const s = await p.evaluate(() => {
    const pane = document.getElementById('pane-marketplace');
    return { display: getComputedStyle(pane).display, cards: Array.from(pane.querySelectorAll('[data-mp]')).map((c) => c.getAttribute('data-mp')),
      badge: (pane.querySelector('[data-apple-price]') || {}).textContent, text: pane.innerText, links: Array.from(pane.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')),
      restore: !!pane.querySelector('#mpAppleRestore') };
  });
  ok('app: the pane shows', s.display !== 'none', s.display);
  ok('app: only the listing sold in the app, at Apple\'s string', s.cards.length === 1 && s.cards[0] === 'demo-tl-mkt-1' && s.badge === '€54,99', JSON.stringify({ cards: s.cards, badge: s.badge }));
  ok('app: no web price, no Lemon Squeezy, no link out in the shop', !/\$\s?\d/.test(s.text) && !/Lemon|powalifta\.com|checkout/i.test(s.text) && !s.links.some((h) => /^https?:/.test(h)), JSON.stringify(s.links));
  ok('app: Restore purchases under the list', s.restore);
  await shot(p, 'app-shop-393');
  await openDetail(p);
  const d = await p.evaluate(() => {
    const m = document.getElementById('mpDetailModal');
    const btn = document.getElementById('mpAppleBuyBtn');
    return { btn: btn && btn.textContent, crimson: m.querySelectorAll('.btn-primary').length, text: m.innerText,
      tap: btn ? Math.round(btn.getBoundingClientRect().height) : 0 };
  });
  ok('app detail: one crimson action, "Buy for €54,99"', d.btn === 'Buy for €54,99' && d.crimson === 1, JSON.stringify({ btn: d.btn, crimson: d.crimson }));
  ok('app detail: the button is a full tap target (44 pt)', d.tap >= 44, String(d.tap));
  ok('app detail: no web price or checkout words', !/\$\s?\d|Lemon|checkout|powalifta\.com/i.test(d.text), d.text.slice(0, 200));
  await shot(p, 'app-detail-393');

  // cancelled
  await p.evaluate(() => { window.__purchase = { state: 'cancelled' }; });
  await p.click('#mpAppleBuyBtn'); await p.waitForTimeout(500);
  ok('cancelled: says so, nothing sent or finished', /Purchase cancelled\. Nothing was charged\./.test(await lastToast(p)) && (await p.evaluate(() => window.__syncs.length + window.__finished.length)) === 0, await lastToast(p));
  // pending (Ask to Buy)
  await p.evaluate(() => { window.__purchase = { state: 'pending' }; });
  await p.click('#mpAppleBuyBtn'); await p.waitForTimeout(500);
  ok('Ask to Buy: says it waits for approval', /Waiting for approval/.test(await lastToast(p)), await lastToast(p));
  // refused before the sheet
  await p.evaluate(() => { window.__purchase = { state: 'error', message: 'unknown_product' }; });
  await p.click('#mpAppleBuyBtn'); await p.waitForTimeout(500);
  ok('refused before the sheet: says why, nothing charged', /isn't on sale in your App Store country right now\. Nothing was charged\./.test(await lastToast(p)), await lastToast(p));
  // loading: the button waits, disabled, while Apple's sheet is up
  await p.evaluate(() => { window.__purchase = { state: 'purchased', jws: 'jws-buy', productId: 'com.powalifta.app.program.mara-test', transactionId: '4242' };
    window.__server = { ok: false, reason: 'record_failed', status: 500 }; let go; window.__purchaseGate = new Promise((r) => { go = r; }); window.__go = go; });
  await p.click('#mpAppleBuyBtn'); await p.waitForTimeout(200);
  const busy = await p.evaluate(() => { const x = document.getElementById('mpAppleBuyBtn'); return { t: x.textContent, d: x.disabled, a: x.getAttribute('aria-busy') }; });
  ok('loading: "Waiting for the App Store…", disabled, aria-busy', busy.t === 'Waiting for the App Store…' && busy.d && busy.a === 'true', JSON.stringify(busy));
  await p.evaluate(() => { window.__purchaseGate = null; window.__go(); }); await p.waitForTimeout(600);
  // server failure after the charge
  const f = await p.evaluate(() => ({ fin: window.__finished.slice(), syncs: window.__syncs.slice(), btn: document.getElementById('mpAppleBuyBtn').textContent, open: document.getElementById('mpDetailModal').classList.contains('open') }));
  ok('server failure after the charge: says it went through, kept unfinished, button back', /went through with Apple.*Restore purchases/.test(await lastToast(p)) && f.fin.length === 0 && f.syncs.length === 1 && f.btn === 'Buy for €54,99' && f.open, JSON.stringify(f));
  await shot(p, 'app-retry-393');
  // the purchase that works: recorded, finished, "You own it", then Owned
  await p.evaluate(() => { window.__server = { ok: true, kind: 'program', programId: 'demo-tl-mkt-1', saleId: 'sale-apple-1', status: 200 }; window.__finishedAtSheet = null;
    const mo = new MutationObserver(() => { if (document.querySelector('.tl-own-sheet') && window.__finishedAtSheet === null) { window.__finishedAtSheet = window.__finished.slice(); mo.disconnect(); } });
    mo.observe(document.body, { childList: true, subtree: true }); });
  await p.click('#mpAppleBuyBtn');
  await p.waitForSelector('.tl-own-sheet', { timeout: 5000 }).catch(() => null);
  await p.waitForTimeout(500);
  const own = await p.evaluate(() => ({ sheet: !!document.querySelector('.tl-own-sheet'), k: (document.querySelector('.tl-own-k') || {}).textContent, name: (document.querySelector('.tl-own-name') || {}).textContent,
    start: (document.getElementById('tlOwnGo') || {}).textContent, fin: window.__finishedAtSheet, modal: document.getElementById('mpDetailModal').classList.contains('open'),
    owned: (Store.get().myPurchases || []).map((x) => x.marketplaceProgramId) }));
  ok('bought: "You own it" with the program and the crimson Start', own.sheet && own.k === 'You own it' && /Train like Mara/.test(own.name || '') && own.start === 'Start this program', JSON.stringify(own));
  ok('bought: the transaction was finished before the ending showed (after the server recorded it)', JSON.stringify(own.fin) === '["4242"]', JSON.stringify(own.fin));
  ok('bought: the detail closed, My programs has it', !own.modal && own.owned.includes('demo-tl-mkt-1'), JSON.stringify(own));
  await shot(p, 'app-owned-393');
  await p.evaluate(() => { const v = document.querySelector('.tl-own-sheet'); const btn = v && Array.from(v.querySelectorAll('button')).find((x) => /later/i.test(x.textContent)); if (btn) btn.click(); });
  await p.waitForTimeout(500);
  const card = await p.evaluate(() => (document.querySelector('#pane-marketplace [data-mp="demo-tl-mkt-1"] .badge') || {}).textContent);
  ok('bought: the card says Owned', card === 'Owned', card);
  await openDetail(p);
  const od = await p.evaluate(() => ({ apple: !!document.getElementById('mpAppleBuyBtn'), start: !!document.getElementById('mpStartBtn'), owned: /Owned/.test(document.getElementById('mpDetailBody').textContent) }));
  ok('already owned: the detail offers Start, no Buy', !od.apple && od.start && od.owned, JSON.stringify(od));
  await p.evaluate(() => closeModal('mpDetailModal'));

  // Restore purchases
  await p.evaluate(() => { window.__ents = { synced: true, entitlements: [{ productId: 'com.powalifta.app.program.mara-test', jws: 'jws-restore', transactionId: '4242' }] };
    window.__server = { ok: true, kind: 'program', programId: 'demo-tl-mkt-1', saleId: 'sale-apple-1', duplicate: true, status: 200 }; });
  await p.click('#mpAppleRestore'); await p.waitForTimeout(700);
  ok('Restore purchases: says the programs are already there', /already in My programs/.test(await lastToast(p)), await lastToast(p));
  await ctx.close();
}

// ---------------------------------------------------------------- already owned on Apple's side (a new account view)
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { app: true, label: 'app already' });
  await openShop(p); await openDetail(p);
  await p.evaluate(() => { window.__server = { ok: true, kind: 'program', programId: 'demo-tl-mkt-1', saleId: 'sale-apple-1', duplicate: true, status: 200 }; });
  await p.click('#mpAppleBuyBtn'); await p.waitForTimeout(800);
  const r = await p.evaluate(() => ({ sheet: !!document.querySelector('.tl-own-sheet'), fin: window.__finished.slice() }));
  ok('Apple says already bought: "You already own this program", finished, no greeting sheet', /You already own this program\. It's in My programs\./.test(await lastToast(p)) && !r.sheet && r.fin.includes('4242'), JSON.stringify(r) + ' ' + await lastToast(p));
  await ctx.close();
}

// ---------------------------------------------------------------- a coached lifter: the note before paying
{
  const { p, ctx } = await open('/athlete.html?demo=1', { app: true, label: 'app coached' });
  const coached = await p.evaluate(() => typeof _isCoached === 'function' && _isCoached());
  await openShop(p); await openDetail(p);
  const r = await p.evaluate(() => {
    const body = document.getElementById('mpDetailBody'), note = body.querySelector('.tl-coached'), btn = document.getElementById('mpAppleBuyBtn');
    return { note: note && note.textContent, before: !!(note && btn && (note.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)), btn: btn && btn.textContent };
  });
  ok('coached: the existing note ("won\'t replace your coach\'s program") shows above Buy', coached && r.before && /coach/i.test(r.note || '') && r.btn === 'Buy for €54,99', JSON.stringify(r));
  await shot(p, 'app-coached-393');
  await ctx.close();
}

// ---------------------------------------------------------------- the admin's listing form (admin-train-like.js)
// admin.html needs an admin session, so the form is opened on the demo page with the admin file loaded and the
// database's writes recorded instead of sent.
{
  const { p, ctx } = await open('/athlete.html?demo=1&solo=1', { w: 1440, h: 1000, label: 'admin form' });
  await p.addScriptTag({ url: BASE + '/admin-train-like.js' });
  await p.evaluate(() => {
    window.cache = { marketplace: Object.assign([], { appleProducts: true, trainLike: true }) };
    window.__saved = [];
    DB.adminListFeaturedLifters = async () => ({ rows: [] });
    DB.listTemplates = async () => [];
    DB.adminUpdateListing = async (id, rec) => { window.__saved.push([id, rec]); };
    DB.listAllMarketplaceProgramsAdmin = async () => Object.assign([], { appleProducts: true });
    window.renderAdminMarketplace = () => {};
    AdminTL.openListing({ id: 'mp-coach-1', seller: 'coach', coachId: 'c1', title: 'Peaking block', description: 'x', tier: 'block', priceCents: 4999, weekCount: 4,
      status: 'published', lsCheckoutUrl: 'https://powalifta.lemonsqueezy.com/checkout/buy/abc', lsTestMode: false, lsPriceCents: 4999, appleProductId: null });
  });
  await p.waitForSelector('#tlAppleProduct', { timeout: 5000 });
  const f = await p.evaluate(() => { const i = document.getElementById('tlAppleProduct'); const g = i.closest('.form-group');
    return { ph: i.placeholder, hint: g.textContent, pay: Array.from(document.querySelectorAll('#tlAdmModal .dim.text-sm')).map((x) => x.textContent).join(' ') }; });
  ok('admin: an "Apple product id" field with the naming pattern', /Apple product id/.test(f.hint) && /com\.powalifta\.app\.program\.<slug>/.test(f.hint) && f.ph === 'com.powalifta.app.program.peaking-block', JSON.stringify(f).slice(0, 300));
  ok('admin: the split preview says what the coach gets after Apple\'s 30%', /Apple keeps its cut first: at 30%, \$15\.00 to Apple and \$27\.99 to the coach/.test(f.pay), f.pay.slice(0, 300));
  await p.fill('#tlAppleProduct', 'com.powalifta.app.coach.pro');
  await p.click('#tlSaveListing'); await p.waitForTimeout(300);
  ok('admin: a non-program id is refused before saving', /must look like com\.powalifta\.app\.program/.test(await lastToast(p)) && (await p.evaluate(() => window.__saved.length)) === 0, await lastToast(p));
  await p.fill('#tlAppleProduct', 'com.powalifta.app.program.peaking-block');
  await p.click('#tlSaveListing'); await p.waitForTimeout(500);
  const saved = await p.evaluate(() => window.__saved);
  ok('admin: the id is saved on the listing', saved.length === 1 && saved[0][0] === 'mp-coach-1' && saved[0][1].appleProductId === 'com.powalifta.app.program.peaking-block', JSON.stringify(saved).slice(0, 200));
  await ctx.close();
}

ok('no page errors', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
console.log(`\napple-programs browser: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
