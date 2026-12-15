// vercel.json (audit 9 Dec PROD-16, PROD-18), offline: no Permissions-Policy feature browsers reject (interest-cohort
// logged an error on every page), every sitemap page answers at its short address (/faq → /faq.html, 308, not 404),
// the redirect pattern doesn't catch /j/CODE, /api or a file, and the rules CLAUDE.md calls critical still hold
// (CSP frame-ancestors 'self', frame-src 'self'). docs/vercel-headers-snippet.json mirrors the headers.
// Run: node test/vercel-config.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const SNIP = fs.readFileSync(path.join(ROOT, 'docs/vercel-headers-snippet.json'), 'utf8');
const all = (V.headers || []).flatMap((h) => h.headers);
const pp = all.find((h) => h.key === 'Permissions-Policy');
ok(pp && !/interest-cohort/.test(pp.value) && !/interest-cohort/.test(SNIP), 'no interest-cohort in Permissions-Policy (vercel.json and the snippet)');
const csp = all.find((h) => h.key === 'Content-Security-Policy').value;
ok(/frame-ancestors 'self'/.test(csp) && /frame-src 'self'/.test(csp), 'critical fix 4: same-origin framing still allowed');

// The redirect, as Vercel reads it: "/:page(a|b)" matches the whole path.
const red = (V.redirects || []).find((r) => /^\/:page\(/.test(r.source));
ok(red && red.permanent === true && red.destination === '/:page.html', 'a permanent redirect to the .html page');
const alt = /^\/:page\((.*)\)$/.exec(red.source)[1];
const re = new RegExp('^/(' + alt + ')$');
const sitemap = [...fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>https:\/\/www\.powalifta\.com\/([^<]*)<\/loc>/g)].map((m) => m[1]).filter((p) => p.endsWith('.html'));
const missing = sitemap.map((p) => '/' + p.replace(/\.html$/, '')).filter((p) => !re.test(p));
ok(sitemap.length > 10 && missing.length === 0, 'every sitemap page has its short address: missing ' + JSON.stringify(missing));
ok(alt.split('|').every((p) => fs.existsSync(path.join(ROOT, p + '.html'))), 'every short address points at a page that exists');
ok(['/j/ABC123', '/api/opl', '/faq.html', '/', '/coach-preview', '/sw.js'].every((p) => !re.test(p)), 'it never catches /j/CODE, /api, a file, the homepage or /coach-preview');
ok((V.rewrites || []).some((r) => r.source === '/j/:code'), 'the invite rewrite is still there');
console.log(`\nvercel-config: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
