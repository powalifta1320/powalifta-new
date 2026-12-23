// The pictures on for-coaches.html (the page for established coaches, 23 Dec 2026): the live dashboards' own demos,
// coach.html?demo=1 on a laptop and in the iPhone app layout, athlete.html?demo=1 in the app layout, and the sample on
// bring-your-spreadsheet.html, on lib.mjs's fixed day (Wed 28 Oct 2026). Each is cut close to the size the page shows it
// at, so its words can be read; the -ph ones are what a phone is given instead of a shrunk laptop.
// Nothing in the demo is changed. As on the homepage, a screen's own red button is drawn as its quiet neighbour, so the
// page keeps one crimson action.
//   BASE=http://127.0.0.1:<port>/ CAP=<dir> THEME=dark|light node test/site-capture/cap-coaches.mjs
//   then python3 test/site-capture/mkcoaches.py <dir>   (writes site-img/coaches/ and site-img/coaches-light/)
import { launch, deskCtx, phoneCtx, safeAreas, BASE, CAP, THEME } from './lib.mjs';
const b = await launch(), errs = [];
const seen = () => { for (const k of ['desk', 'lifter', 'coach', 'coach-phone', 'phone']) localStorage.setItem('powa-demo-tour-seen-' + k, '1'); };
const C = 'coach.html?demo=1';
const ctxs = {};
async function open(kind, url, { w, h }) {
  const key = kind;
  if (!ctxs[key]) { ctxs[key] = kind === 'desk' ? await deskCtx(b, { theme: THEME }) : await phoneCtx(b, { theme: THEME, h: 1500 }); await ctxs[key].addInitScript(seen); }
  const p = await ctxs[key].newPage();
  p.on('pageerror', (e) => errs.push(url + ': ' + e.message.slice(0, 160)));
  if (w) await p.setViewportSize({ width: w, height: h });
  if (kind !== 'desk') await safeAreas(ctxs[key], p);
  await p.goto(BASE + url, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(2200);
  return p;
}
const click = async (p, re, sel = 'button, a') => {
  const ok = await p.evaluate(({ s, sel }) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.offsetParent).find((x) => new RegExp(s).test((x.innerText + ' ' + (x.getAttribute('aria-label') || '')).trim())); if (e) e.click(); return !!e; }, { s: re.source, sel });
  if (!ok) throw new Error('cap-coaches: no button ' + re);
  await p.waitForTimeout(800);
};
// Every visible crimson button on the screen, drawn quiet.
const quiet = (p) => p.evaluate((light) => {
  [...document.querySelectorAll('button, a')].filter((x) => x.offsetParent && /212, 34, 51|220, 38, 55|255, 45, 63|196, 26, 44|209, 32, 47/.test(getComputedStyle(x).backgroundImage + getComputedStyle(x).backgroundColor)).forEach((x) => {
    const set = (k, v) => x.style.setProperty(k, v, 'important');
    set('background', light ? '#e9e9ee' : 'rgba(255,255,255,0.14)'); set('color', light ? '#0b0b0d' : '#f4f4f6'); set('box-shadow', 'none'); set('border-color', 'transparent');
  });
}, THEME === 'light');
// The rectangle from the line that reads `top` to the line that reads `bottom` (their own boxes, in the page).
const between = (p, top, bottom, { x, w, up = 12, down = 12, root = 'body' }) => p.evaluate(({ t, bt, x, w, up, down, root }) => {
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
  const all = [...document.querySelectorAll(root + ' *')].filter((e) => e.getClientRects().length);
  const find = (s, after) => { const e = all.find((k) => new RegExp(s).test(own(k)) && k.getBoundingClientRect().top >= after); if (!e) throw new Error('cap-coaches: not on the screen: ' + s); return e.getBoundingClientRect(); };
  const a = find(t, -1e9), z = find(bt, a.top);
  return { x, y: Math.round(a.top - up), width: w, height: Math.round(z.bottom + down - a.top + up) };
}, { t: top.source, bt: bottom.source, x, w, up, down, root });
const shot = async (p, name, clip) => { await quiet(p); await p.mouse.move((p.viewportSize().width) - 2, 4); await p.waitForTimeout(350); await quiet(p); await p.screenshot({ path: CAP + 'co-' + name + '-' + THEME + '.png', clip }); console.log(name, clip ? clip.width + 'x' + clip.height : 'full'); await p.close(); };
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const step = async (n, f) => { if (only && !only.includes(n)) return; try { await f(); } catch (e) { errs.push(n + ': ' + String(e.message).split('\n')[0]); } };

await step('overview', async () => { const p = await open('desk', C, { w: 1440, h: 900 }); await shot(p, 'overview'); });
await step('needs', async () => { const p = await open('desk', C, { w: 1440, h: 1200 }); await shot(p, 'needs', await between(p, /^Needs you$/, /Can we move Friday/, { x: 92, w: 952, up: 14, down: 24 })); });
await step('home-ph', async () => { const p = await open('phone', C, {}); await shot(p, 'home-ph', await between(p, /^need you$/, /^Can train 2 days/, { x: 0, w: 393, up: 10, down: 16 })); });
await step('needs-ph', async () => { const p = await open('phone', C, {}); await click(p, /^See all/); await shot(p, 'needs-ph', await between(p, /^Needs you$/, /^Wrote you/, { x: 0, w: 393, up: 62, down: 28 })); });
await step('session', async () => {
  const p = await open('desk', C, { w: 1000, h: 900 });
  await p.evaluate(() => openAthletePage('demo-a3')); await p.waitForTimeout(1300);
  await p.locator('.dk-sess-open:visible').first().click(); await p.waitForTimeout(800); await quiet(p);
  await p.evaluate(() => { document.activeElement && document.activeElement.blur(); });
  await p.locator('.dk-sesm').screenshot({ path: CAP + 'co-session-' + THEME + '.png' }); console.log('session', JSON.stringify(await p.locator('.dk-sesm').boundingBox())); await p.close();
});
await step('session-ph', async () => {
  const p = await open('phone', C, {});
  await p.evaluate(() => CoachLifters.open('demo-a3')); await p.waitForTimeout(700);
  await click(p, /Sessions/, '#lifterPage [data-row="sessions"]'); await click(p, /short\s+on\s+reps/, '#lifterPage [data-ses]');
  await shot(p, 'session-ph', process.env.FULL ? undefined : await between(p, /^Squat Day$/, /^Added/, { x: 0, w: 393, up: 12, down: 24, root: '#lifterPage' }));
});
await step('program', async () => { const p = await open('desk', C + '#programs?lifter=demo-a1', { w: 1440, h: 900 }); await shot(p, 'program', { x: 406, y: 12, width: 1020, height: 636 }); });
await step('program-ph', async () => { const p = await open('phone', C, {}); await click(p, /^Programs/); await click(p, /^Squat/); await shot(p, 'program-ph', await between(p, /^Week 1/, /147\.5×4 @7/, { x: 0, w: 393, up: 24, down: 30 })); });
await step('plan', async () => {
  const p = await open('desk', C + '#meets', { w: 1440, h: 1000 }); await click(p, /^Plan attempts/);
  await shot(p, 'plan', process.env.FULL ? undefined : await between(p, /^Elena Rossi$/, /^IPF GL/, { x: 214, w: 1012, up: 20, down: 32, root: '.md-planner' }));
});
await step('plan-ph', async () => { const p = await open('phone', C, {}); await p.evaluate(() => openAttemptPlanner('demo-a3')); await p.waitForTimeout(900); await shot(p, 'plan-ph', await between(p, /^Tom Boyle$/, /^Third$/, { x: 0, w: 393, up: 20, down: 40, root: '.md-planner' })); });
await step('invite-ph', async () => { const p = await open('phone', C, {}); await p.evaluate(() => openInviteModal()); await p.waitForTimeout(900); await shot(p, 'invite-ph', Object.assign(await between(p, /^Invite a lifter$/, /^Send$/, { x: 0, w: 393, up: 26 }), { height: 358 })); });
await step('clients-ph', async () => { const p = await open('phone', C, {}); await click(p, /^Clients/);
  // The card above the list sheds its shadow, or a grey smear crosses the cut's top edge.
  await p.evaluate(() => { document.querySelectorAll('button').forEach((x) => { const c = /^Mark .* paid$/.test(x.innerText.trim()) && x.parentElement; for (let e = c, i = 0; e && i < 4; i++, e = e.parentElement) e.style.setProperty('box-shadow', 'none', 'important'); }); });
  await shot(p, 'clients-ph', Object.assign(await between(p, /^Everyone$/, /^Nina Petrova$/, { x: 0, w: 393, up: 24 }), { height: 358 })); });
await step('today', async () => { const p = await open('phone', 'athlete.html?demo=1', {});
  const r = await between(p, /^Log live/, /^Log live/, { x: 0, w: 393, down: 6 }); r.height += r.y - 46; r.y = 46;   // from the title's air to the last way to log
  await shot(p, 'today', r);
 });
await step('sheet', async () => {
  const p = await open('desk', 'bring-your-spreadsheet.html', { w: 1100, h: 1200 }); await p.click('#spSample'); await p.waitForTimeout(2500);
  await p.addStyleTag({ content: '.sp-phone-wrap figcaption{visibility:hidden}' });
  // The program beside day 1 on the phone, to the phone's own bottom edge (its caption is this page's to write).
  await p.setViewportSize({ width: 1100, height: 1500 }); await p.locator('.sp-view').scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
  const v = await p.locator('.sp-view').boundingBox(), f = await p.locator('.sp-phone').boundingBox(), y = Math.round(Math.min(v.y, f.y) - 28);
  await shot(p, 'sheet', { x: Math.round(v.x - 28), y, width: Math.round(v.width + 56), height: Math.round(f.y + f.height + 28 - y) });
});
// A phone gets day 1 alone, as its lifter would hold it.
await step('sheet-ph', async () => {
  const p = await open('phone', 'bring-your-spreadsheet.html', {}); await p.evaluate(() => document.querySelector('#spSample').click()); await p.waitForTimeout(2500);
  await p.addStyleTag({ content: '.sp-phone-wrap figcaption{visibility:hidden} .bar{display:none!important}' });
  await p.evaluate(() => document.querySelector('.sp-phone').scrollIntoView({ block: 'center' })); await p.waitForTimeout(500);
  const f = await p.locator('.sp-phone').boundingBox(), y = Math.round(f.y - 24);
  await shot(p, 'sheet-ph', { x: 0, y, width: 393, height: Math.round(f.height + 48) });
});
await b.close();
if (errs.length) { console.log('PAGE ERRORS', errs); process.exit(1); }
