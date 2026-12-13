// The purchase email's landing (open.html) and the "Adding <program> to your account" state (purchase-pending.js), in a
// real headless Chromium. No network beyond the local server: Supabase, Plausible and everything else are refused.
// Checked:
//   open.html
//   - a laptop, signed in: straight to My programs (athlete.html?tab=library), no page in between;
//   - a laptop, signed out: "Log in to see your program" with Log in (index.html#login) and Sign up, and it remembers
//     where to land after sign-in (powa-open-tab), one crimson action;
//   - an iPhone (Safari, and Gmail's in-app browser) with the app installed (stubbed: the page goes to the background
//     when the app scheme is opened): one tap opens powalifta://programs and the page stays put, no web jump;
//   - an iPhone without the app: the tap tries the app, then goes on to the website in the same tab (signed in: My
//     programs; signed out: log in), no error page; nothing is tried on load;
//   purchase-pending.js
//   - Buy: the checkout URL carries the account's token (checkout[custom][checkout]) beside user_id and the listing id;
//     the purchase is remembered for this account; a listing off sale is refused in words, nothing remembered;
//   - the card: "Adding <program> to your account", a live region, the check runs by itself and stops when the
//     purchase lands (onOwned once), the card is gone; held orders are claimed on each check;
//   - after 15 minutes: "taking longer than usual", Check again (the one crimson action), Email us;
//   - "I didn't finish paying" removes it; another account's purchase never shows.
// Needs a server on the repo root:
//   python3 -m http.server 4931 --bind 127.0.0.1 &   BASE=http://127.0.0.1:4931 CHROME_PATH=… node test/purchase-open.browser.mjs
import { needChromium } from './need.mjs';
const chromium = await needChromium('purchase-open');
const BASE = (process.env.BASE || 'http://127.0.0.1:4931').replace(/\/$/, '');
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const GMAIL = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 GSA/340.0.0 Mobile/15E148 Safari/604.1';
const TOKEN = JSON.stringify({ access_token: 'a', refresh_token: 'r', user: { id: 'u1' } });

async function ctxFor(o) {
  const ctx = await b.newContext({ userAgent: o.ua, viewport: o.ua ? { width: 393, height: 852 } : { width: 1280, height: 800 }, hasTouch: !!o.ua, isMobile: !!o.ua, serviceWorkers: 'block' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (!u.startsWith(BASE)) return r.abort();
    // the destinations: a stand-in page, so the test sees where it went without booting the app
    if (/\/(athlete|index)\.html/.test(new URL(u).pathname)) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>dest</title><p id="dest">dest</p>' });
    return r.continue();
  });
  if (o.signedIn) await ctx.addInitScript((t) => { try { localStorage.setItem('sb-test-auth-token', t); } catch (e) {} }, TOKEN);
  return ctx;
}

// ---------------------------------------------------------------- open.html
{
  const ctx = await ctxFor({ signedIn: true }); const p = await ctx.newPage();
  await p.goto(BASE + '/open.html');
  await p.waitForURL(/athlete\.html\?tab=library/, { timeout: 4000 }).catch(() => {});
  ok('laptop, signed in: straight to My programs', /\/athlete\.html\?tab=library$/.test(p.url()), p.url());
  await ctx.close();
}
{
  const ctx = await ctxFor({}); const p = await ctx.newPage();
  await p.goto(BASE + '/open.html');
  ok('laptop, signed out: Log in to see your program', await p.isVisible('#opSignedOut') && !(await p.isVisible('#opPhone')) && !(await p.isVisible('#opGo')));
  ok('  Log in goes to the login, Sign up to sign-up', (await p.getAttribute('#opLogin', 'href')) === '/index.html#login' && (await p.getAttribute('#opSignup', 'href')) === '/index.html#signup-solo');
  const mem = await p.evaluate(() => JSON.parse(localStorage.getItem('powa-open-tab') || 'null'));
  ok('  remembers to land on My programs after sign-in', mem && mem.tab === 'library' && Date.now() - mem.at < 60000, JSON.stringify(mem));
  ok('  one crimson action', (await p.$$('#opSignedOut .btn-primary')).length === 1);
  ok('  still there a moment later (no jump)', /open\.html$/.test(p.url()));
  await ctx.close();
}
for (const [label, ua] of [['iPhone Safari', IPHONE], ['Gmail in-app browser', GMAIL]]) {
  // the app installed: opening the scheme sends the page to the background
  {
    const ctx = await ctxFor({ ua, signedIn: false }); const p = await ctx.newPage();
    await p.goto(BASE + '/open.html');
    ok(label + ': the phone page, nothing tried on load', await p.isVisible('#opPhone') && /open\.html$/.test(p.url()));
    ok(label + ':   the button opens the app scheme', (await p.getAttribute('#opOpen', 'href')) === 'powalifta://programs');
    ok(label + ':   the website link (signed out: log in first)', (await p.getAttribute('#opWeb', 'href')) === '/index.html#login');
    await p.evaluate(() => {
      // the stub "app": when the page asks for powalifta://, iOS hands over and the page is hidden
      document.getElementById('opOpen').addEventListener('click', () => { setTimeout(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, 200); }, true);
    });
    await p.click('#opOpen');
    await p.waitForTimeout(2300);
    ok(label + ', app installed: the app opened, the page did not jump to the web', /open\.html$/.test(p.url()), p.url());
    await ctx.close();
  }
  // no app: the tap tries it, then the website in the same tab
  for (const signedIn of [false, true]) {
    const ctx = await ctxFor({ ua, signedIn }); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE + '/open.html');
    await p.click('#opOpen');
    await p.waitForURL(/(athlete|index)\.html/, { timeout: 4000 }).catch(() => {});
    const want = signedIn ? /\/athlete\.html\?tab=library$/ : /\/index\.html#login$/;
    ok(label + ', no app, ' + (signedIn ? 'signed in' : 'signed out') + ': on to the website in the same tab', want.test(p.url()) && (await p.isVisible('#dest')) && !errs.length, p.url() + ' ' + errs.join(' '));
    await ctx.close();
  }
}

// ---------------------------------------------------------------- purchase-pending.js
{
  const ctx = await ctxFor({}); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/404.html');
  await p.addStyleTag({ url: BASE + '/pages.css' }).catch(() => {});
  await p.addScriptTag({ url: BASE + '/purchase-pending.js' });
  // Buy: the token rides the URL
  const url = await p.evaluate(async () => {
    let went = null;
    window.DB = { programCheckoutStart: async () => ({ token: '11111111-2222-4333-8444-555555555555' }) };
    await PowaPurchase.startCheckout({ id: 'mp1', title: 'Spring peak', lsCheckoutUrl: 'https://store.example/checkout/buy/abc' }, { id: 'u1', email: 'ana@example.com', name: 'Ana' }, { go: (u) => { went = u; } });
    return went;
  });
  const q = new URL(url).searchParams;
  ok('Buy: the checkout carries the account\'s token, its id and the listing', q.get('checkout[custom][checkout]') === '11111111-2222-4333-8444-555555555555' && q.get('checkout[custom][user_id]') === 'u1' && q.get('checkout[custom][marketplace_program_id]') === 'mp1' && q.get('checkout[email]') === 'ana@example.com', url);
  ok('  the purchase is remembered for this account', await p.evaluate(() => PowaPurchase.pending('u1').length === 1 && PowaPurchase.pending('u2').length === 0));
  const refused = await p.evaluate(async () => {
    const said = []; let went = null;
    window.DB = { programCheckoutStart: async () => ({ refused: 'This program isn\'t on sale right now.' }) };
    await PowaPurchase.startCheckout({ id: 'mp2', title: 'Old', lsCheckoutUrl: 'https://store.example/x' }, { id: 'u1' }, { go: (u) => { went = u; }, onRefused: (m) => said.push(m) });
    return { said, went, n: PowaPurchase.pending('u1').length };
  });
  ok('  a listing off sale: refused in words, no checkout, nothing remembered', refused.said.length === 1 && refused.went === null && refused.n === 1, JSON.stringify(refused));
  const noToken = await p.evaluate(async () => { let went = null; window.DB = { programCheckoutStart: async () => null };
    await PowaPurchase.startCheckout({ id: 'mp3', title: 'X', lsCheckoutUrl: 'https://store.example/y' }, { id: 'u1' }, { go: (u) => { went = u; } }); return went; });
  ok('  before the migration (no token): the checkout still opens, without one', /store\.example\/y/.test(noToken) && !/checkout%5Bcustom%5D%5Bcheckout%5D/.test(noToken));
  await p.evaluate(() => PowaPurchase.clear('mp3'));

  // the card + the watch
  await p.evaluate(() => {
    document.body.innerHTML = '<div id="area"></div>';
    window.__owned = new Set(); window.__claims = 0; window.__refresh = 0; window.__landed = [];
    window.DB = { claimHeldPurchases: async () => { window.__claims++; return { claimed: 0 }; } };
    const draw = () => { const a = document.getElementById('area'); a.innerHTML = '';
      PowaPurchase.pending('u1').filter(x => !window.__owned.has(x.id)).forEach(x => a.appendChild(PowaPurchase.card(x, { onRemove: draw }))); };
    window.__draw = draw; draw();
    PowaPurchase.watch({ uid: 'u1', owned: () => window.__owned, onChange: draw, onOwned: (id) => window.__landed.push(id),
      refresh: async () => { window.__refresh++; if (window.__refresh === 2) window.__owned.add('mp1'); } });
  });
  const card = await p.$('[data-pending="mp1"]');
  ok('the card: Adding Spring peak to your account, a live region', card && /Adding Spring peak to your account/.test(await card.innerText()) && (await card.getAttribute('aria-live')) === 'polite');
  ok('  says it updates by itself, never that the payment went through', /updates by itself/.test(await card.innerText()) && !/payment went through/i.test(await card.innerText()));
  await p.waitForFunction(() => window.__landed.length === 1, null, { timeout: 15000 }).catch(() => {});
  const st = await p.evaluate(() => ({ landed: window.__landed, claims: window.__claims, left: PowaPurchase.pending('u1').map(x => x.id), card: !!document.querySelector('[data-pending="mp1"]') }));
  ok('  checks by itself; when it lands: onOwned once, the card goes, nothing left', st.landed.join() === 'mp1' && !st.card && !st.left.includes('mp1'), JSON.stringify(st));
  ok('  held orders claimed on each check', st.claims >= 2, String(st.claims));
  // the slow state
  await p.evaluate(() => { PowaPurchase.stop(); localStorage.setItem(PowaPurchase.KEY, JSON.stringify([{ id: 'mp9', title: 'Spring peak', at: Date.now() - 16 * 60000, uid: 'u1' }, { id: 'mpX', title: 'Theirs', at: Date.now(), uid: 'u2' }])); window.__owned = new Set(); window.__draw(); });
  const slow = await p.$('[data-pending="mp9"]');
  ok('after 15 minutes: taking longer than usual, Check again, Email us', slow && /taking longer than usual/.test(await slow.innerText()) && (await slow.$$('.btn-primary')).length === 1 && !!(await slow.$('a.pp-mail[href^="mailto:"]')));
  ok('  another account\'s purchase never shows', !(await p.$('[data-pending="mpX"]')));
  await p.click('[data-pending="mp9"] .pp-remove');
  ok('"I didn\'t finish paying" removes it', !(await p.$('[data-pending="mp9"]')) && await p.evaluate(() => !PowaPurchase.pending('u1').some(x => x.id === 'mp9')));
  ok('no page errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

await b.close();
console.log(`\npurchase-open: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
