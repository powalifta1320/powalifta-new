// train-like.js and admin-train-like.js, their pure parts, under Node (no browser, no network), TLX-02..07:
// the sale split agrees with the webhook's for every case; the coached words; which lifters a Train like row shows
// (none: no row); a bought program as started (weights blank, fresh ids, the listing untouched); the demo lifter is
// made up and has no photo; the escaping of author text in the cards; the admin's program sources (JSON, text,
// template) and the slug. Run: node test/train-like.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };

// A tiny DOM for siteRow / byHtml (they build strings into one element).
class Elem { constructor(tag) { this.tagName = tag; this.attrs = {}; this.innerHTML = ''; this.className = ''; this.id = ''; } setAttribute(k, v) { this.attrs[k] = v; } }
const win = { location: { search: '' }, document: { createElement: (t) => new Elem(t) }, crypto: globalThis.crypto };
win.window = win;
const ctx = vm.createContext(Object.assign(win, { console, JSON, Math, Number, String, Object, Array, Promise, isFinite, Date, encodeURIComponent }));
vm.runInContext(fs.readFileSync(path.join(ROOT, 'train-like.js'), 'utf8'), ctx);
const TL = ctx.TrainLike;

// The webhook's own split (the module registers a Deno.serve handler: stub it)
registerHooks({ resolve(s, c, n) { if (s.startsWith('https://esm.sh/')) return { url: 'data:text/javascript,export function createClient(){return {}}', shortCircuit: true }; return n(s, c); } });
globalThis.Deno = { env: { get: () => '' }, serve: () => {} };
const W = await import('../supabase/functions/ls-marketplace-webhook/index.ts');

t('the sale split: the app and the webhook agree, every case', () => {
  const cases = [[7900, null], [7900, 20], [4900, 80], [4999, 33.3], [1, 50], [0, 20], [12345, 0], [12345, 100], [5000, -1], [5000, 101], [5000, ''], [5000, 'x']];
  for (const [total, pct] of cases) {
    const wh = W.saleSplit(total, pct === null ? { seller: 'coach' } : { seller: 'platform', featured_lifter_id: 'L', lifter_share_pct: pct });
    const app = TL.saleSplit(total, pct === null ? { seller: 'coach' } : { seller: 'platform', featuredLifterId: 'L', lifterSharePct: pct });
    if (wh === null || app === null) { eq(app, null, 'both refuse ' + pct); eq(wh, null, 'both refuse ' + pct); continue; }
    eq([app.platformFeeCents, app.coachPayoutCents, app.lifterPayoutCents, app.seller], [wh.platformFeeCents, wh.coachPayoutCents, wh.lifterPayoutCents, wh.seller], total + ' at ' + pct);
    eq(app.platformFeeCents + app.coachPayoutCents + app.lifterPayoutCents, total, 'nothing lost or made up');
  }
  eq(TL.saleSplit(4900, { seller: 'platform', lifterSharePct: 20 }).coachPayoutCents, 0, 'no coach is paid for a platform sale');
});

t('the words a coached lifter reads', () => {
  eq(TL.coachedNote('Sam Ellis'), 'You train with Sam Ellis. This won\'t replace your coach\'s program. It stays in My programs.');
  eq(TL.coachedNote(''), 'You train with a coach. This won\'t replace your coach\'s program. It stays in My programs.');
  eq(TL.coachedStart('Sam Ellis'), 'Ask Sam Ellis about running it, or start it if you stop working with them.');
  eq(TL.coachedStart(null), 'Ask your coach about running it, or start it if you stop working with them.');
  for (const s of [TL.coachedNote('A'), TL.coachedStart('A')]) ok(!/[—!]/.test(s) && !/[\u{1F300}-\u{1FAFF}]/u.test(s), 'no em dash, no exclamation, no emoji: ' + s);
});

t('the Train like row: only published lifters with a program on sale; none, no row', () => {
  const L = [{ id: 'a', name: 'A', slug: 'a', isPublished: true }, { id: 'b', name: 'B', slug: 'b', isPublished: true }, { id: 'c', name: 'C', slug: 'c', isPublished: false }];
  const P = [{ id: 1, seller: 'platform', featuredLifterId: 'a', status: 'published' }, { id: 2, seller: 'platform', featuredLifterId: 'a', status: 'published' },
    { id: 3, seller: 'platform', featuredLifterId: 'b', status: 'unpublished' }, { id: 4, seller: 'platform', featuredLifterId: 'c', status: 'published' }, { id: 5, seller: 'coach', status: 'published' }];
  eq(TL.rowLifters(L, P).map(l => l.id), ['a']);
  eq(TL.countsFor(P).a, 2);
  eq(TL.siteRow(L, []), null, 'no programs: no row at all');
  eq(TL.siteRow([], P), null, 'no lifters: no row at all');
  const row = TL.siteRow(L, P);
  ok(row && /2 programs/.test(row.innerHTML) && row.id === 'train-like', 'one card with its count');
});

t('author text is escaped on the cards and the by line', () => {
  const evil = { id: 'x', slug: 'x', name: '<img src=x onerror=alert(1)>', headline: '"><script>', isPublished: true, photoUrl: 'https://e.test/a.jpg" onerror="alert(1)' };
  const row = TL.siteRow([evil], [{ id: 1, seller: 'platform', featuredLifterId: 'x', status: 'published' }]);
  ok(!/<img src=x/.test(row.innerHTML) && !/<script>/.test(row.innerHTML) && !/" onerror="/.test(row.innerHTML), row.innerHTML);
  ok(/&lt;img/.test(TL.portraitHtml(evil)), 'the name is escaped in the picture too');
});

t('a bought program as started: weights blank, new ids, nothing shared with the listing', () => {
  const listing = TL.demoListings()[0];
  listing.programPayload.weeks[0].days[0].exercises[0].sets[0].weight = 140;
  const before = JSON.stringify(listing);
  const p = TL.programFrom(listing);
  eq(p.name, listing.title); eq(p.weeks.length, 4);
  const sets = p.weeks.flatMap(w => w.days.flatMap(d => d.exercises.flatMap(e => e.sets)));
  ok(sets.length > 0 && sets.every(s => s.weight === 0 && s.completed === false), 'blank weights, not done');
  ok(sets.every(s => s.reps > 0 && s.rpe > 0), 'reps and RPE kept');
  const ids = [...p.weeks.map(w => w.id), ...sets.map(s => s.id)];
  ok(new Set(ids).size === ids.length && !ids.some(id => /^demo-tl-/.test(id)), 'fresh, unique ids');
  eq(JSON.stringify(listing), before, 'the listing is untouched');
});

t('the demo lifter is made up, has no photo, and says so', () => {
  const d = TL.DEMO_LIFTER;
  ok(d.demo && !d.photoPath && !TL.photoUrl(d), 'no photo');
  ok(/made up/i.test(d.headline) && /not a real person/i.test(d.bio), 'it says so');
  ok(/tl-sil/.test(TL.portraitHtml(d)) && !/<img/.test(TL.portraitHtml(d)), 'a silhouette');
  const l = TL.demoListings();
  eq(l.length, 1); eq(l[0].seller, 'platform'); eq(l[0].featuredLifterId, d.id); eq(l[0].lsCheckoutUrl, null, 'nothing to sell');
});

t('the website\'s links keep the demo on, and only then', () => {
  eq(TL.lifterHref({ slug: 'mara-quill' }), 'marketplace.html?lifter=mara-quill');
  win.location.search = '?demo=1';
  eq(TL.lifterHref({ slug: 'mara-quill' }), 'marketplace.html?lifter=mara-quill&demo=1');
  eq(TL.programHref({ id: 'a b' }), 'marketplace.html?id=a%20b&demo=1');
  win.location.search = '';
});

// ---------------------------------------------------------------- the admin's helpers
const actx = vm.createContext(Object.assign({}, win, { escHtml: (s) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), TrainLike: TL,
  parseProgramSheet: (text) => ({ weeks: /3x5/.test(text) ? [{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ reps: 5, rpe: 8 }] }] }] }] : [], warnings: [], unsure: [] }) }));
actx.window = actx;
vm.runInContext(fs.readFileSync(path.join(ROOT, 'admin-train-like.js'), 'utf8'), actx);
const AD = actx.AdminTL;
t('admin: the three program sources', () => {
  const json = AD.readProgram('json', JSON.stringify({ weeks: [{ number: 1, days: [] }] }));
  eq(json.weeks.length, 1);
  eq(AD.readProgram('json', JSON.stringify([{ number: 1, days: [] }, { number: 2, days: [] }])).weeks.length, 2, 'a bare list of weeks');
  for (const bad of ['not json', '{}', '{"weeks":[]}', '{"weeks":[{"number":1}]}']) {
    let e = null; try { AD.readProgram('json', bad); } catch (x) { e = x.message; }
    ok(e, 'refused: ' + bad);
  }
  eq(AD.readProgram('text', 'Week 1\nDay 1\nSquat 3x5 @8').weeks.length, 1);
  let e = null; try { AD.readProgram('text', 'hello'); } catch (x) { e = x.message; } ok(/No weeks/.test(e || ''), 'text with no program');
  const tpl = [{ id: 't1', payload: { weeks: [{ number: 1, days: [] }] } }];
  const got = AD.readProgram('template', 't1', tpl); got.weeks[0].number = 9;
  eq(tpl[0].payload.weeks[0].number, 1, 'a copy, never the template itself');
  e = null; try { AD.readProgram('template', 'nope', tpl); } catch (x) { e = x.message; } ok(e, 'a missing template');
});
t('admin: the web address from a name', () => {
  eq(AD.slugify('Mara Quill'), 'mara-quill');
  eq(AD.slugify('  Zoë  Ångström-Ræ '), 'zoe-angstrom-r');
  eq(AD.slugify('<b>'), 'b');
});
t('admin: a Train like sale is owed to its lifter, a coach sale to the coach', () => {
  eq(AD.payeeKey({ seller: 'platform', featuredLifterId: 'L1', coachId: 'admin' }), 'lifter:L1');
  eq(AD.payeeKey({ seller: 'coach', coachId: 'c1' }), 'c1');
  eq(AD.owed({ coachPayoutCents: 0, lifterPayoutCents: 980 }), 980);
  eq(AD.owed({ coachPayoutCents: 6320 }), 6320);
  eq(AD.payeeName('c1'), null);
  ok(/Owed to a featured lifter/.test(AD.payeeName('lifter:zzz').name));
});

console.log('train-like: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
