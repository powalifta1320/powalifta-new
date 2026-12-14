// The coach page's rules (coach-page-core.js), its address (vercel.json), its link card (api/coach-card.js), and that
// the browser's rules match the database's (sql/migration-coach-page-2026-12-14.sql). No browser, no database.
// Run: node test/coach-page.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const C = require(path.join(ROOT, 'coach-page-core.js'));
const CARD = require(path.join(ROOT, 'api/coach-card.js'));
const SQL = fs.readFileSync(path.join(ROOT, 'sql/migration-coach-page-2026-12-14.sql'), 'utf8');
const VERCEL = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// ---- handles
ok(C.handleNorm(' @Nina.Lifts ') === 'nina.lifts' && C.handleNorm('ni na') === 'nina', 'norm: lower case, @ and spaces dropped');
for (const h of ['nina', 'nina.lifts', 'sam_ellis', '_sam_', 'a1b', 'x'.repeat(30), 'dick.smith', 'scunthorpe_lifts'])
  ok(C.handleShape(h) === 'ok', 'ok: ' + h);
for (const h of ['ab', 'x'.repeat(31), 'nina..lifts', '.nina', 'nina.', 'nina-lifts', 'nína', '', 'a@b'])
  ok(C.handleShape(h) === 'invalid', 'invalid: ' + JSON.stringify(h));
for (const h of ['admin', 'api', 'join', 'open', 'powalifta', 'support', 'leaderboard', 'marketplace', 'coach', 'demo', 'Admin'])
  ok(C.handleShape(h) === 'reserved', 'reserved: ' + h);
// The name filter is the app's (whole words): dots and underscores split words.
const fakeFilter = (t) => ({ ok: !/\bkys\b/.test(t) });
ok(C.handleShape('big_kys', fakeFilter) === 'blocked', 'blocked: a word between underscores');
ok(C.handleShape('kyshawn', fakeFilter) === 'ok', 'whole words only: a real name that starts with one passes');
// Every top-level page is reserved, and the lists in JS and SQL are the same.
const pages = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f)).map((f) => f.replace(/\.html$/, ''));
ok(pages.every((p) => C.RESERVED.includes(p)), 'every top-level page is reserved: ' + pages.filter((p) => !C.RESERVED.includes(p)));
const sqlList = /coach_page_reserved[\s\S]*?array\[([\s\S]*?)\]/.exec(SQL)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
ok(JSON.stringify(sqlList) === JSON.stringify(C.RESERVED), 'the reserved words in JS and SQL are the same list');
ok(SQL.includes(C.HANDLE_RE.source.replace(/\\\./g, '.').replace(/\\/g, '')) || SQL.includes("'^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$'"), 'the handle shape in JS and SQL is the same');
ok(/already has/.test(C.handleMessage('taken', 'x')) && /free/.test(C.handleMessage('ok', 'nina')) && /3 characters/.test(C.handleMessage('invalid', 'ab')), 'the words for each state');

// ---- the address
ok(C.handleFromLocation('/@sam.ellis', '') === 'sam.ellis', '/@handle');
ok(C.handleFromLocation('/%40Sam.Ellis', '') === 'sam.ellis', '/%40handle (an encoded @)');
ok(C.handleFromLocation('/@sam.ellis/', '') === 'sam.ellis', 'a trailing slash');
ok(C.handleFromLocation('/c/sam.ellis', '') === 'sam.ellis', '/c/handle');
ok(C.handleFromLocation('/coach-profile.html', '?h=sam.ellis') === 'sam.ellis', '?h=');
ok(C.handleFromLocation('/coach-profile.html', '?id=1234') === '', '?id= is not a handle');
ok(C.handleFromLocation('/@a', '') === '' && C.handleFromLocation('/@../etc', '') === '', 'junk is no handle');
ok(C.pageUrl('Sam.Ellis') === 'https://www.powalifta.com/@sam.ellis' && C.pageShort('sam.ellis') === 'powalifta.com/@sam.ellis', 'the link');
const rw = VERCEL.rewrites.map((r) => r.source + (r.has ? ' [has]' : '') + ' → ' + r.destination);
const iBot = rw.indexOf('/@:handle [has] → /api/coach-card?handle=:handle'), iPage = rw.indexOf('/@:handle → /coach-profile.html');
ok(iBot >= 0 && iPage > iBot, 'vercel.json: unfurlers to the card first, everyone else to the page: ' + JSON.stringify(rw));
const ua = new RegExp(VERCEL.rewrites[iBot].has[0].value);
ok(ua.test('facebookexternalhit/1.1 Facebot Twitterbot/1.0') && ua.test('WhatsApp/2.23') && !ua.test('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Instagram 300.0') && !ua.test('Mozilla/5.0 (compatible; Googlebot/2.1)'),
  'the card is for unfurlers (iMessage sends facebookexternalhit), never a person or Google');
ok(VERCEL.redirects.some((r) => r.source === '/c/:handle' && r.destination === '/@:handle'), '/c/handle redirects to /@handle');

// ---- counts, consent, words
ok(C.countsLine({ lifters: 4 }) === '' && C.countsLine({ lifters: 5 }) === '5 lifters coached here' && C.countsLine(null) === '', 'counts only from 5');
ok(C.MIN_COUNT === 5 && /v_lifters >= 5/.test(SQL), 'the same minimum in SQL');
const T = '2026-12-14';
const rows = [
  { name: 'Yes', date: '2026-11-01', consent: true, status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'NoConsent', date: '2026-11-01', consent: false, status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'Unset', date: '2026-11-01', status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'Hidden', date: '2026-11-01', consent: true, coachHides: true, status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'Planned', date: '2026-11-01', consent: true, status: 'planned', squat: 100, from: '2026-01-01' },
  { name: 'Future', date: '2026-12-20', consent: true, status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'Before', date: '2025-11-01', consent: true, status: 'done', squat: 100, from: '2026-01-01' },
  { name: 'AfterLeaving', date: '2026-10-01', consent: true, status: 'done', squat: 100, from: '2026-01-01', until: '2026-09-01' },
  { name: 'LeftDay', date: '2026-09-01', consent: true, status: 'done', squat: 100, from: '2026-01-01', until: '2026-09-01' },
  { name: 'Empty', date: '2026-11-02', consent: true, status: 'done', from: '2026-01-01' },
  { name: 'Older', date: '2026-06-01', consent: true, status: 'done', bench: 60, from: '2026-01-01' }
];
ok(JSON.stringify(C.visibleResults(rows, T).map((r) => r.name)) === '["Yes","Older"]', 'consent filtering: only a yes, not hidden, finished, inside the coached time, newest first: ' + JSON.stringify(C.visibleResults(rows, T).map((r) => r.name)));
ok(C.defaultShownName('Sarah Kim') === 'Sarah K.' && C.defaultShownName('Arjun Mehta Rao') === 'Arjun R.' && C.defaultShownName('Cher') === 'Cher' && C.defaultShownName('') === 'A lifter', 'first name and initial by default');
ok(C.safeHttps('https://samellis.co.uk/coaching') && !C.safeHttps('http://x.com') && !C.safeHttps('javascript:alert(1)') && !C.safeHttps('https://x') && !C.safeHttps('https://a.com/"><script>'), 'links: https with a real host only');
const sv = C.cleanServices([{ name: ' A ', text: 'x'.repeat(300), price: 'p'.repeat(50) }, { name: '' }, 3, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }]);
ok(sv.length === 4 && sv[0].name === 'A' && sv[0].text.length === 200 && sv[0].price.length === 40 && sv[3].name === 'D', 'services: at most 4, nameless dropped, capped');

// ---- the demo: invented people, nobody shown without a yes
const d = C.demoPage({ today: T });
ok(d.results.length === 4 && !d.results.some((r) => /Kofi|Nina|Planned|Before Sam|Hidden/.test(r.name + r.meet)), 'demo results: only the lifters who said yes, finished, in time');
ok(d.counts.lifters >= 5 && C.demoPage({ empty: true }).results.length === 0 && C.demoPage({ empty: true }).testimonials.length === 0 && C.demoPage({ empty: true }).page.services.length === 0, 'the empty demo has nothing to draw');
ok(C.demoPage({ closed: true }).page.applications_open === false, 'the closed demo');

// ---- the link card
const card = CARD._card('sam.ellis', { coach: { name: 'Sam <b>Ellis</b>', bio: '"quoted" & <i>', avatar_url: 'https://evil.example/x.jpg' }, page: { published: true, handle: 'sam.ellis', headline: '<script>alert(1)</script>' } });
ok(!/<script>|<b>|<i>/.test(card) && /Sam &lt;b&gt;Ellis/.test(card), 'card: every value escaped');
ok(/og:image" content="https:\/\/www\.powalifta\.com\/og-home\.jpg/.test(card), 'card: a photo from another host is never used (the site card instead)');
ok(/og:url" content="https:\/\/www\.powalifta\.com\/@sam\.ellis"/.test(card) && !/noindex/.test(card), 'card: the page\'s own address');
const unpub = CARD._card('nina', { coach: { name: 'Nina Park' }, page: { published: false, handle: 'nina' } });
ok(!/Nina/.test(unpub) && /Coach on POWALIFTA/.test(unpub) && /noindex/.test(unpub), 'card: an unpublished page says nothing about the coach');
ok(!/Nina/.test(CARD._card('nina', null)), 'card: no data, the site card');

console.log(`\ncoach-page: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
