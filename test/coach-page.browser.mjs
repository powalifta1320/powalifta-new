// A coach's public page in a real (headless) browser: the demo at 393 and 1440 (light), empty sections not drawn, one
// crimson on screen at a time, applications off, hostile text escaped, the iPhone app hides prices; the real page with
// the network mocked (a published page by handle, the apply flow end to end on the page, an unknown handle, the
// migration not run, an ?id= link falling back to the old profile); the coach's editor (address checked as typed,
// save, Copy link, QR, live preview); the lifter's own choices.
// Needs a server on the repo root and playwright-core with a Chromium:
//   python3 -m http.server 5052 --bind 127.0.0.1 &
//   BASE=http://127.0.0.1:5052 NODE_PATH=… CHROME_PATH=… node test/coach-page.browser.mjs
// SHOTS=/dir saves screenshots there.
import { needChromium } from './need.mjs';
import fs from 'node:fs';
const chromium = await needChromium('coach-page');
const BASE = (process.env.BASE || 'http://127.0.0.1:5052').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra != null && extra !== '' ? '  (' + extra + ')' : '')); };

const COACH = '0000000c-0000-4000-8000-000000000003';
const PUBLISHED = { coach: { id: COACH, name: 'Nina Park', bio: 'Strength coach for first meets.', avatar_url: null, instagram: 'nina.lifts', tiktok: null, country_code: null, since: '2025-05-01T00:00:00Z', brand_name: null, brand_color: null, brand_logo_url: null },
  page: { handle: 'nina.lifts', moved: false, published: true, headline: 'Raw meet prep, online', services: [{ name: 'Online coaching', text: 'Weekly programming.', price: 'from £120 a month' }], link_url: null, applications_open: true },
  results: [{ name: 'Sarah K.', meet: 'Autumn Open', meet_date: '2026-11-15', federation: 'BP', weight_class: '63', squat_kg: 140, bench_kg: 75, deadlift_kg: 170, total: 385, best_total: true }],
  testimonials: [], counts: null };

async function open(path, { w = 393, h = 852, native = false, scheme = 'light', mock } = {}) {
  const mobile = w < 800;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', colorScheme: scheme });
  await ctx.addInitScript(([nat]) => {
    if (nat) { const add = () => { if (!document.documentElement) return false; document.documentElement.classList.add('native'); return true; }; if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); } }
    try { localStorage.setItem('powa-consent', 'essential'); ['athlete', 'coach'].forEach((k) => localStorage.setItem('powa-tour-' + k + '-done', '1')); ['desk', 'lifter', 'solo', 'coach'].forEach((k) => localStorage.setItem('powa-demo-tour-seen-' + k, '1')); localStorage.setItem('powa-daily-quiet', '1'); } catch (e) { /* none */ }
  }, [native]);
  const calls = [];
  if (mock) await ctx.route(/supabase\.co/, async (route) => {
    const req = route.request(), url = req.url();
    let body = null; try { body = req.postDataJSON(); } catch (e) { /* none */ }
    calls.push({ url, body });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const r = await mock(url, body);
    if (!r) return route.abort('blockedbyclient');
    return route.fulfill({ status: r.status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(r.json === undefined ? null : r.json) });
  });
  else await ctx.route(/supabase\.co/, (r) => r.abort('blockedbyclient'));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.goto(BASE + path);
  await page.waitForFunction(() => window.__cpgReady === true || !!document.querySelector('.cpe'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { ctx, page, errs, calls };
}
// How many crimson buttons are on screen now.
const crimsonsInView = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.btn-primary')).filter((n) => {
  const r = n.getBoundingClientRect(), cs = getComputedStyle(n);
  if (!r.width || cs.visibility === 'hidden' || cs.display === 'none') return false;
  const bar = n.closest('.cpg-bar'); if (bar && !bar.classList.contains('is-on')) return false;
  return r.bottom > 0 && r.top < innerHeight;
}).length);

// ---------- the demo, 393 and 1440, light
for (const w of [393, 1440]) {
  const { ctx, page, errs } = await open('/coach-profile.html?demo=1', { w, h: w < 800 ? 852 : 900 });
  ok(`${w}: the demo draws`, await page.locator('h1.cpg-name').innerText() === 'Sam Ellis');
  for (const id of ['offer', 'results', 'words', 'programs', 'apply']) ok(`${w}: #${id} drawn`, await page.locator('#' + id).count() === 1);
  ok(`${w}: four services, three testimonials`, (await page.locator('.cpg-svc').count()) === 4 && (await page.locator('.cpg-q').count()) === 3);
  // Eight results in the demo's data, three to show: the coach demo's own lifters (5e412c2, 18 Dec). No consent, hidden by
  // the coach, still planned, or from before the coaching: never on the page.
  const names = await page.locator('.cpg-r .cpg-r-name').allInnerTexts();
  ok(`${w}: the three results lifters agreed to, newest first, none of the five that must not show`, names.join('|') === 'Arjun M.|Tom B.|Sarah K.' && !/Hidden|Planned|Before Sam|Kofi|Nina/.test(await page.locator('#results').innerText()), names.join('|'));
  ok(`${w}: the count line`, /18 lifters coached here/.test(await page.locator('.cpg-facts').innerText()));
  ok(`${w}: the hero's action is Apply for coaching`, (await page.locator('.cpg-go').innerText()) === 'Apply for coaching');
  ok(`${w}: prices show on the website, with what they are`, await page.locator('.cpg-price').first().isVisible() && /pay Sam directly, not through POWALIFTA/.test(await page.locator('.cpg-note').innerText()));
  ok(`${w}: noindex on the demo`, await page.locator('meta[name="robots"][content="noindex"]').count() === 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(`${w}: no sideways scroll`, overflow <= 0, overflow);
  // One crimson at a time, top to bottom.
  const H = await page.evaluate(() => document.documentElement.scrollHeight);
  let worst = 0;
  for (let y = 0; y < H; y += 300) { await page.evaluate((yy) => scrollTo(0, yy), y); await page.waitForTimeout(120); worst = Math.max(worst, await crimsonsInView(page)); }
  ok(`${w}: never two crimson actions on screen`, worst <= 1, worst);
  if (w < 800) {
    await page.evaluate(() => scrollTo(0, document.getElementById('results').offsetTop));
    await page.waitForTimeout(500);
    ok('393: the action bar is in reach once the hero scrolls away', await page.locator('#cpgBar.is-on').count() === 1);
    await page.locator('#cpgBar .cpg-bar-go').click();
    await page.waitForTimeout(900);
    ok('393: it goes to the form', await page.evaluate(() => { const r = document.getElementById('apply-form').getBoundingClientRect(); return r.top < innerHeight; }));
    ok('393: and steps aside there', await page.locator('#cpgBar.is-on').count() === 0);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/demo-${w}-top.png` });
    await page.screenshot({ path: `${SHOTS}/demo-${w}-full.png`, fullPage: true });
  }
  // The demo's form sends nothing.
  await page.fill('#apply-form input[name=name]', 'Kai Test');
  await page.fill('#apply-form input[name=email]', 'kai@example.com');
  await page.click('#apply-form .cp-send');
  ok(`${w}: the demo's form says what would happen and sends nothing`, /nothing was sent/.test(await page.locator('#apply-form').innerText()));
  ok(`${w}: no errors`, !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- brand
{
  const { ctx, page } = await open('/coach-profile.html?demo=1&brand=1', { w: 393 });
  ok('brand: the team line', (await page.locator('.cpg-team').innerText()).trim() === 'Ellis Barbell');
  const bg = await page.locator('.cpg-av').evaluate((n) => getComputedStyle(n).backgroundColor);
  ok('brand: the initials wear the team colour', bg === 'rgb(31, 111, 235)', bg);
  const act = await page.locator('.cpg-go').evaluate((n) => getComputedStyle(n).backgroundImage);
  ok('brand: the action stays the crimson', /220, 38, 55|dc2637/i.test(act), act);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/demo-393-brand.png` });
  await ctx.close();
}
// ---------- empty: nothing true to show, nothing drawn
{
  const { ctx, page } = await open('/coach-profile.html?demo=1&empty=1', { w: 393 });
  for (const id of ['offer', 'results', 'words', 'programs']) ok(`empty: #${id} not drawn`, await page.locator('#' + id).count() === 0);
  ok('empty: no count line', !(await page.locator('.cpg-facts').innerText()).includes('lifters'));
  ok('empty: Apply still there', await page.locator('#apply-form form').count() === 1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/demo-393-empty.png`, fullPage: true });
  await ctx.close();
}
// ---------- applications off
{
  const { ctx, page } = await open('/coach-profile.html?demo=1&closed=1', { w: 393 });
  ok('closed: the action is Join with an invite code', (await page.locator('.cpg-go').innerText()) === 'Join with an invite code');
  ok('closed: it goes to sign-up with a code', /signup-athlete/.test(await page.locator('.cpg-go').getAttribute('href')));
  ok('closed: no form, a plain line', (await page.locator('#apply-form').count()) === 0 && /isn’t taking applications/.test(await page.locator('#apply').innerText()));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/demo-393-closed.png` });
  await ctx.close();
}
// ---------- hostile text
{
  const { ctx, page, errs } = await open('/coach-profile.html?demo=1&hostile=1', { w: 393 });
  ok('hostile: nothing ran', await page.evaluate(() => window.__pwned === undefined));
  ok('hostile: no element made from text', await page.evaluate(() => document.querySelectorAll('#cpRoot script, #cpRoot img[src="x"], #cpRoot [onerror]').length === 0));
  ok('hostile: shown as text', /<script>window.__pwned=1<\/script>/.test(await page.locator('.cpg-line').innerText()));
  ok('hostile: a javascript: link is never drawn', await page.locator('.cpg-site').count() === 0 && await page.locator('a[href^="javascript"]').count() === 0);
  ok('hostile: no errors', !errs.length, errs.join(' | '));
  await ctx.close();
}
// ---------- inside the iPhone app: no prices, no shop
{
  const { ctx, page } = await open('/coach-profile.html?demo=1', { w: 393, native: true });
  ok('app: price lines hidden', await page.locator('.cpg-price').first().isHidden() && await page.locator('.cpg-note').isHidden());
  ok('app: the shop section hidden', await page.locator('#programs').isHidden());
  ok('app: the services themselves show', await page.locator('.cpg-svc h3').first().isVisible());
  ok('app: no price text visible anywhere', !/£/.test(await page.evaluate(() => document.body.innerText)));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/app-393-offer.png` });
  await ctx.close();
}

// ---------- the real page, network mocked
const fnOpen = (on) => (url, body) => {
  if (/rpc\/coach_page_public/.test(url)) return { json: body && body.p_handle === 'nina.lifts' || (body && body.p_coach === COACH) ? PUBLISHED : null };
  if (/functions\/v1\/apply-to-coach/.test(url)) {
    if (body.action === 'open') return { json: { open: on } };
    if (body.action === 'apply') return { json: { ok: true } };
  }
  if (/marketplace_programs/.test(url)) return { json: [] };
  return { json: [] };
};
{
  const { ctx, page, errs, calls } = await open('/coach-profile.html?h=nina.lifts', { w: 393, mock: fnOpen(true) });
  ok('handle: the published page', (await page.locator('h1.cpg-name').innerText()) === 'Nina Park');
  ok('handle: the address bar keeps /coach-profile.html?h= or becomes /@nina.lifts', /\/@nina\.lifts$|h=nina\.lifts/.test(page.url()), page.url());
  ok('handle: indexable, canonical /@nina.lifts', await page.locator('meta[name="robots"]').count() === 0 && (await page.locator('link[rel=canonical]').getAttribute('href')) === 'https://www.powalifta.com/@nina.lifts');
  const ld = JSON.parse(await page.locator('#cpgLd').textContent());
  ok('handle: JSON-LD Person + ProfessionalService, public fields only', ld['@graph'][0]['@type'] === 'Person' && ld['@graph'][1]['@type'] === 'ProfessionalService' && !/@example|email/i.test(JSON.stringify(ld)));
  ok('handle: per-coach title and description', /Nina Park/.test(await page.title()) && /Raw meet prep/.test(await page.locator('meta[name=description]').getAttribute('content')));
  ok('handle: results from the server shown', /Sarah K\./.test(await page.locator('#results').innerText()));
  ok('handle: no testimonials, no section', await page.locator('#words').count() === 0);
  // Apply, end to end on the page.
  await page.locator('.cpg-go').click();
  await page.waitForTimeout(700);
  await page.fill('#apply-form input[name=name]', 'Kai Lee');
  await page.fill('#apply-form input[name=email]', 'Kai@Example.com');
  await page.fill('#apply-form input[name=squat]', '140');
  await page.click('#apply-form .cp-send');
  await page.waitForSelector('#apply-form .cp-sent', { timeout: 5000 }).catch(() => {});
  const sent = calls.find((c) => /apply-to-coach/.test(c.url) && c.body && c.body.action === 'apply');
  ok('apply: sent to apply-to-coach with this coach, the email lower case, the lift in kg', sent && sent.body.coachId === COACH && sent.body.email === 'kai@example.com' && sent.body.squat === 140, JSON.stringify(sent && sent.body));
  ok('apply: "Check your email" and what happens next', /Check your email/.test(await page.locator('#apply-form').innerText()) && /linked to Nina/.test(await page.locator('#apply-form').innerText()));
  ok('apply: no errors', !errs.length, errs.join(' | '));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/mock-393-sent.png` });
  await ctx.close();
}
{
  // The page says open but the function isn't live yet: no form, the invite route and a plain line.
  const { ctx, page } = await open('/coach-profile.html?h=nina.lifts', { w: 393, mock: fnOpen(false) });
  ok('function not live: no form, Join with an invite code', (await page.locator('#apply-form').count()) === 0 && (await page.locator('.cpg-go').innerText()) === 'Join with an invite code');
  await ctx.close();
}
{
  const { ctx, page } = await open('/coach-profile.html?h=nobody.here', { w: 393, mock: fnOpen(true) });
  ok('unknown handle: a plain "no page" with no coach named', /No coach page here/.test(await page.locator('h1').innerText()) && await page.locator('meta[name="robots"][content="noindex"]').count() === 1);
  await ctx.close();
}
{
  const { ctx, page } = await open('/coach-profile.html?h=nina.lifts', { w: 393, mock: (url) => /rpc\/coach_page_public/.test(url) ? { status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.coach_page_public' } } : { json: [] } });
  ok('migration not run: says the pages switch on soon, never "not found"', /isn’t ready yet/.test(await page.locator('h1').innerText()));
  await ctx.close();
}
{
  // An ?id= link to a coach with no published page: the old profile, as before (noindex until they publish).
  const legacy = (url, body) => {
    if (/rpc\/coach_page_public/.test(url)) return { json: null };
    if (/rpc\/list_public_coaches/.test(url)) return { json: [{ id: COACH, name: 'Nina Park', bio: 'Old bio.', avatar_url: null, directory_listed: true, created_at: '2025-01-01T00:00:00Z' }] };
    if (/apply-to-coach/.test(url)) return { json: { open: false } };
    return { json: [] };
  };
  const { ctx, page, errs } = await open('/coach-profile.html?id=' + COACH, { w: 393, mock: legacy });
  ok('?id= without a page: the old profile', (await page.locator('h1.cpg-name').innerText()) === 'Nina Park' && /Old bio/.test(await page.locator('.cpg-bio').innerText()));
  ok('?id= without a page: noindex, no edit note', await page.locator('meta[name="robots"][content="noindex"]').count() === 1 && await page.locator('.cpg-own').count() === 0);
  ok('?id= without a page: no errors', !errs.length, errs.join(' | '));
  await ctx.close();
  const pub = await open('/coach-profile.html?id=' + COACH, { w: 393, mock: fnOpen(true) });
  ok('?id= with a published page: the page, and the address becomes /@nina.lifts', (await pub.page.locator('.cpg-line').innerText()) === 'Raw meet prep, online' && /\/@nina\.lifts$/.test(pub.page.url()), pub.page.url());
  await pub.ctx.close();
}

// ---------- the coach's editor (coach.html?demo=1#page)
for (const w of [393, 1440]) {
  const { ctx, page, errs } = await open('/coach.html?demo=1#page', { w, h: w < 800 ? 852 : 900 });
  await page.waitForSelector('.cpe #cpeHandle', { timeout: 15000 }).catch(() => {});
  ok(`${w} editor: opens from coach.html#page`, await page.locator('.cpe #cpeHandle').count() === 1);
  ok(`${w} editor: the saved address, Copy link and a QR`, (await page.locator('#cpeHandle').inputValue()) === 'sam.ellis' && await page.locator('#cpeCopy').count() === 1 && await page.locator('.cpe-qr svg').count() === 1);
  ok(`${w} editor: the Instagram hint`, /Instagram bio/.test(await page.locator('#cpeLink').innerText()));
  const say = async (v) => { await page.fill('#cpeHandle', v); await page.waitForTimeout(600); return page.locator('#cpeHandleSay').innerText(); };
  ok(`${w} editor: a reserved word`, /kept for POWALIFTA/.test(await say('admin')));
  ok(`${w} editor: taken`, /already has/.test(await say('nina')));
  ok(`${w} editor: too short`, /At least 3/.test(await say('ab')));
  ok(`${w} editor: upper case and @ cleaned as typed`, (await say('@Sam.Coach')) && (await page.locator('#cpeHandle').inputValue()) === 'sam.coach');
  ok(`${w} editor: free`, /is free/.test(await page.locator('#cpeHandleSay').innerText()));
  ok(`${w} editor: Save is the one crimson, ready`, (await page.locator('.cpe .btn-primary').count()) === 1 && !(await page.locator('#cpeSave').isDisabled()));
  // Live preview.
  await page.click('#cpePrevBtn');
  await page.waitForTimeout(2500);
  const fr = page.frameLocator('.cpe-prev iframe');
  ok(`${w} editor: the preview draws the page`, /Online coaching for Classic lifters/.test(await fr.locator('.cpg-line').innerText().catch(() => '')));
  await page.fill('#cpeLine', 'Meet prep for Classic lifters');
  await page.waitForTimeout(800);
  ok(`${w} editor: the preview follows the typing`, (await fr.locator('.cpg-line').innerText().catch(() => '')) === 'Meet prep for Classic lifters');
  ok(`${w} editor: Nina's hidden words aren't in the preview`, !/rewrote my week/.test(await fr.locator('body').innerText().catch(() => '')));
  await page.click('#cpeSave');
  await page.waitForTimeout(400);
  ok(`${w} editor: saved, the new link shown`, /Saved/.test(await page.locator('.cpe-msg').innerText()) && /@sam\.coach/.test(await page.locator('#cpeLink').innerText()));
  if (SHOTS) {
    await page.evaluate(() => { const s = document.querySelector('.ui-sheet.cpe'); if (s) s.scrollTop = 0; });
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SHOTS}/editor-${w}.png` });
  }
  ok(`${w} editor: no errors`, !errs.length, errs.join(' | '));
  await ctx.close();
}
// The laptop's Settings › Profile row and the phone's You row.
{
  const { ctx, page } = await open('/coach.html?demo=1', { w: 393 });
  await page.evaluate(() => { const t = document.getElementById('tab-you'); if (t) t.click(); });
  await page.waitForTimeout(800);
  ok('phone You: My public page row', await page.locator('#youCoachPage').count() === 1 && /@sam\.ellis/.test(await page.locator('#youCoachPage').innerText()));
  await ctx.close();
}

// ---------- the lifter's choices (athlete.html?demo=1)
{
  const { ctx, page, errs } = await open('/athlete.html?demo=1', { w: 393 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.CoachPageLifter && CoachPageLifter.open());
  await page.waitForSelector('#cplWords', { timeout: 8000 }).catch(() => {});
  ok('lifter: the sheet opens, meets off by default', await page.locator('.cpl input[role=switch]').count() === 1 && !(await page.locator('.cpl input[role=switch]').isChecked()));
  ok('lifter: first name and initial by default', /^\S+ [A-Z]\.$/.test(await page.locator('#cplName').inputValue()), await page.locator('#cplName').inputValue());
  await page.fill('#cplWords', 'Best block I have run.');
  await page.click('#cplSave');
  await page.waitForTimeout(500);
  ok('lifter: words wait for the coach', /Waiting for/.test(await page.locator('.cpl').innerText()));
  ok('lifter: can take it all back', /Remove me from/.test(await page.locator('.cpl').innerText()));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lifter-393.png` });
  ok('lifter: no errors', !errs.length, errs.join(' | '));
  await ctx.close();
}

await b.close();
console.log(`\ncoach-page browser: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
