// node test/seo-pages.test.mjs: the numbers printed as plain HTML on the DOTS guide, the DOTS calculator and the RPE
// calculator are exactly what the app's own functions give (cut out of the shared library by name, run in a vm), and
// the pages' structured data says only what the page says. Change a formula or the percentile file: this fails until
// the pages follow.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.error('FAIL ' + name + '\n  ' + (e && e.message)); } };

const src = read('a' + 'pp.js');
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, 'found ' + from); return src.slice(a, b); };
const ctx = {}; vm.createContext(ctx);
vm.runInContext([cut('const E1RM_FULL_REPS', 'function calcE1RMv1('), cut('function dotsScore(', '// IPF GoodLift'), cut('function ipfGlPoints(', 'window.ipfGlPoints'),
  cut('const IPF_CLASSES', '// The IPF\'s sub-junior'), cut('function oplValues(', '// Everything a screen needs'), cut('function rpePctOfMax(', '// The week\'s main sets'),
  'this.A = { calcE1RM, dotsScore, ipfGlPoints, IPF_CLASSES, oplValues, oplRank, rpePctOfMax };'].join('\n'), ctx);
const A = ctx.A;
const tctx = { window: undefined }; vm.createContext(tctx);
vm.runInContext(read('tools.js').replace('globalThis)', 'this)'), tctx);
const T = tctx.PowaTools, LB = T.KG_PER_LB;
const OPL = JSON.parse(read('opl-percentiles.json'));

const guide = read('guide-dots.html'), dots = read('tools-dots.html'), rpe = read('tools-rpe.html'), board = read('leaderboard.html');
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&middot;/g, '·').replace(/&minus;/g, '−').replace(/&divide;/g, '÷').replace(/&times;/g, '×').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const table = (h, id) => {
  const m = h.match(new RegExp('<table class="[^"]*" id="' + id + '">([\\s\\S]*?)</table>')); assert.ok(m, 'table ' + id);
  return [...m[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => strip(c[1].replace(/<span>/g, ' '))));
};
const SEX = { Men: 'male', Women: 'female' };

test('RPE to percentage chart: reps 1-10 by RPE 10-6, the app\'s rpePctOfMax and the calculator\'s own loads', () => {
  const [head, ...rows] = table(rpe, 'rpeChart'), cols = head.slice(1).map(Number);
  assert.deepEqual(cols, [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6]);
  assert.deepEqual(rows.map((r) => Number(r[0])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const r of rows) cols.forEach((x, i) => {
    assert.equal(r[i + 1], A.rpePctOfMax(Number(r[0]), x).toFixed(1), r[0] + ' @ ' + x);
    assert.ok(Math.abs(T.weightForTarget(1000, Number(r[0]), x, 0.1) / 10 - Number(r[i + 1])) < 0.051, 'the calculator loads the same share');
  });
});

test('RPE examples in the text', () => {
  const t = strip(rpe);
  assert.ok(t.includes('5 reps at RPE 8 is ' + A.rpePctOfMax(5, 8).toFixed(1) + '%, so load ' + T.weightForTarget(200, 5, 8, 2.5) + ' kg'));
  assert.ok(t.includes('With a 440 lb max it is ' + Math.round(4.4 * A.rpePctOfMax(5, 8)) + ' lb, so load ' + Math.round(T.weightForTarget(440 * LB, 5, 8, 5 * LB) / LB) + '.'));
  assert.ok(t.includes('your estimated 1RM is about ' + Math.round(A.calcE1RM(180, 5, 8)) + ' kg'));
  assert.ok(t.includes('is ' + A.rpePctOfMax(3, 9).toFixed(1) + '%, which is about ' + Math.round(A.calcE1RM(315, 3, 9)) + ' lb'));
});

test('DOTS score chart: every class, the smallest loadable total that reaches each score; lbs too', () => {
  for (const [id, sex] of [['chartMen', 'male'], ['chartWomen', 'female']]) {
    const [head, ...rows] = table(dots, id), scores = head.slice(1).map(Number);
    assert.deepEqual(rows.map((r) => Number(r[0])), Array.from(A.IPF_CLASSES[sex]));
    assert.equal(JSON.stringify(rows.map((r) => r.map(Number))), JSON.stringify(T.dotsChart('kg', sex).map((r) => [r.bw, ...r.totals])));
    for (const r of rows) scores.forEach((s, i) => { const t = Number(r[i + 1]); assert.ok(A.dotsScore(t, Number(r[0]), sex) >= s && A.dotsScore(t - 2.5, Number(r[0]), sex) < s, id + ' ' + r[0] + ' ' + s); });
    T.dotsChart('lbs', sex).forEach((r, k) => { const bw = A.IPF_CLASSES[sex][k]; r.totals.forEach((t, i) => { assert.equal(t % 5, 0); assert.ok(A.dotsScore(t * LB, bw, sex) >= scores[i] && A.dotsScore((t - 5) * LB, bw, sex) < scores[i]); }); });
  }
});

test('DOTS examples: the tables and the worked line', () => {
  for (const [id, sex] of [['exMen', 'male'], ['exWomen', 'female']]) for (const r of table(guide, id).slice(1)) {
    const [bw, bwLb] = r[0].match(/[\d.]+/g).map(Number), [tot, totLb] = r[1].match(/[\d.]+/g).map(Number);
    assert.equal(bwLb, Math.round(bw / LB)); assert.equal(totLb, Math.round(tot / LB));
    assert.equal(r[2], A.dotsScore(tot, bw, sex).toFixed(1)); assert.equal(r[3], A.ipfGlPoints(tot, bw, sex).toFixed(1));
  }
  const g = strip(guide), den = T.dotsDenom(83, 'male');
  assert.ok(g.includes('500 ÷ ' + den.toFixed(1) + ' = ' + (500 / den).toFixed(4)));
  assert.ok(g.includes('his DOTS is ' + A.dotsScore(600, 83, 'male').toFixed(1)));
  assert.ok(g.includes('same 600 kg total and he scores ' + A.dotsScore(600, 120, 'male').toFixed(1)));
  assert.ok(Math.abs(A.dotsScore(725, 74, 'female') - 711.18) < 0.02, 'the reported record, from its total and rounded bodyweight');
  const d = strip(dots);
  for (const [b, t, s] of [[83, 600, 'male'], [63, 350, 'female']]) assert.ok(d.includes('gets ' + (500 / T.dotsDenom(b, s)).toFixed(4) + ', so a ' + t + ' kg total scores ' + A.dotsScore(t, b, s).toFixed(1)));
});

test('the constants printed in the guide are the app\'s', () => {
  const body = src.slice(src.indexOf('function dotsScore('), src.indexOf('// IPF GoodLift'));
  const nums = [...strip(guide).matchAll(/[a-e] = (−?[\d.]+)/g)].map((m) => Number(m[1].replace('−', '-')));
  const lib = [...body.matchAll(/\[(-0\.0[^\]]+)\]/g)].map((m) => m[1].split(',').map(Number));
  assert.deepEqual(nums, [...lib[1], ...lib[0]], 'men, then women');
});

test('good DOTS scores: the class tables and the bands come from the percentile file', () => {
  for (const [id, k, sex] of [['dotsMen', 'M', 'male'], ['dotsWomen', 'F', 'female']]) {
    const rows = table(guide, id).slice(1);
    assert.deepEqual(rows.map((r) => parseInt(r[0], 10)), Array.from(A.IPF_CLASSES[sex]));
    for (const r of rows) { const bw = parseInt(r[0], 10), v = A.oplValues(OPL.b[k + '|raw|' + bw].t); [50, 75, 90, 99].forEach((p, i) => assert.equal(Number(r[i + 1]), Math.round(A.dotsScore(v[p - 1], bw, sex)), id + ' ' + r[0] + ' p' + p)); }
  }
  // The share of raw lifters under a score: each class ranked at its limit, weighted by how many lifters it has.
  const share = (k, sex, score) => {
    let n = 0, s = 0;
    for (const bw of A.IPF_CLASSES[sex]) {
      const g = OPL.b[k + '|raw|' + bw], v = A.oplValues(g.t), x = score * T.dotsDenom(bw, sex) / 500;
      let i = 0; while (i < 98 && v[i + 1] < x) i++;
      const r = x < v[0] ? 0 : x >= v[98] ? 99 : i + 1 + (v[i + 1] > v[i] ? (x - v[i]) / (v[i + 1] - v[i]) : 0);
      n += g.n; s += g.n * r;
    }
    return s / n;
  };
  for (const r of table(guide, 'dotsBands').slice(1)) { assert.equal(r[2], Math.round(share('M', 'male', Number(r[0]))) + '%'); assert.equal(r[3], Math.round(share('F', 'female', Number(r[0]))) + '%'); }
  assert.ok(Math.abs(share('M', 'male', 350) - 50) < 1.5 && Math.abs(share('F', 'female', 315) - 50) < 1.5, '350 and 315 are the middle');
  assert.equal(OPL.data, '2026-10-24', 'the page names the data date: change both');
});

test('structured data parses; every FAQ question and answer is on its page, word for word', () => {
  let faqs = 0;
  for (const [f, h] of [['guide-dots.html', guide], ['tools-dots.html', dots], ['tools-rpe.html', rpe], ['leaderboard.html', board]]) {
    const vis = strip(h.slice(h.indexOf('<main'), h.indexOf('</main>')));
    for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) for (const x of [].concat(JSON.parse(m[1]))) {
      assert.equal(x['@context'], 'https://schema.org');
      if (x['@type'] === 'FAQPage') for (const q of x.mainEntity) { faqs++; assert.ok(vis.includes(q.name), f + ': ' + q.name); assert.ok(vis.includes(q.acceptedAnswer.text), f + ': answer to ' + q.name); }
    }
  }
  assert.ok(faqs >= 14);
});

test('titles, descriptions, one h1, no em dash; every page link resolves, with its #place', () => {
  for (const f of ['guide-dots.html', 'tools-dots.html', 'tools-rpe.html', 'leaderboard.html', 'guide-rpe.html', 'guide-e1rm.html', 'guide-peaking.html', 'guides.html', 'tools.html']) {
    const h = read(f), main = h.slice(h.indexOf('<main'), h.indexOf('</footer>'));
    const title = h.match(/<title>([^<]*)/)[1], desc = h.match(/<meta name="description" content="([^"]*)"/)[1];
    if (/dots|tools-rpe|leaderboard/.test(f)) { assert.ok(title.length <= 65, f + ' title ' + title.length); assert.ok(desc.length >= 110 && desc.length <= 165, f + ' description ' + desc.length); assert.ok(!main.includes('—'), f); }
    assert.equal((h.match(/<h1[ >]/g) || []).length, 1, f);
    for (const [, href] of main.matchAll(/href="([^"]+)"/g)) {
      if (/^(https?:|mailto:|data:)/.test(href)) continue;
      const [p, hash] = href.split('#'), file = p === '' ? f : p.split('?')[0].replace(/^\//, '') || 'index.html';
      assert.ok(fs.existsSync(path.join(ROOT, file)), f + ' -> ' + href);
      if (hash && file !== 'index.html') assert.ok(read(file).includes('id="' + hash + '"'), f + ' -> ' + href);
    }
  }
});

test('the tools hub, its four tools, the shop and the Google Sheets page are in the sitemap, and the hub is in every footer', () => {
  const sm = read('sitemap.xml');
  for (const f of ['tools', 'tools-plates', 'tools-attempts', 'marketplace', 'vs-google-sheets', 'tools-dots', 'tools-rpe', 'guide-dots']) assert.ok(sm.includes('/' + f + '.html</loc>'), f);
  for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.html'))) { const h = read(f), i = h.indexOf('<p class="fc-h">Learn</p>'); if (i > 0) assert.ok(h.slice(i, i + 200).includes('href="/tools.html"'), f); }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
