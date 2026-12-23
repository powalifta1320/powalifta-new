// node test/sheet-api.test.cjs: the Google Sheets link reader (api/sheet.js), offline. Google is mocked, so this
// checks what the function refuses, which hosts it will follow a redirect to, and what it hands back; it never calls
// docs.google.com. (The real route was checked by hand on 22 Nov against Google's public sample sheet.)
const assert = require('assert');
const handler = require('../api/sheet.js');

const ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
const XLSX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(60, 1)]);
// a fetch that answers from a script of [status, headers, body] by url
let calls = [];
const mock = (routes) => { calls = []; global.fetch = async (url, o) => { calls.push({ url: String(url), redirect: o && o.redirect }); const hit = routes.find((r) => String(url).indexOf(r[0]) === 0) || [null, 599, {}, '']; const body = Buffer.isBuffer(hit[3]) ? hit[3] : Buffer.from(String(hit[3] || '')); return { status: hit[1], ok: hit[1] >= 200 && hit[1] < 300, headers: { get: (k) => (hit[2] || {})[k.toLowerCase()] || null }, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) }; }; };
let ipN = 0;
const call = (body, o) => new Promise((resolve) => {
  o = o || {};
  const headers = {};
  const res = { statusCode: 200, setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, end: (b) => resolve({ status: res.statusCode, headers, body: b, json: (() => { try { return JSON.parse(b); } catch (e) { return null; } })() }) };
  handler({ method: o.method || 'POST', url: '/api/sheet', headers: Object.assign({ 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-real-ip': o.ip || '198.51.100.' + (++ipN) }, o.headers || {}), body }, res);
});

(async () => {
  // a coach's links, as copied
  assert.deepStrictEqual(handler._parseLink('https://docs.google.com/spreadsheets/d/' + ID + '/edit?usp=sharing#gid=0'), { id: ID });
  assert.deepStrictEqual(handler._parseLink('  https://docs.google.com/spreadsheets/d/' + ID + '  '), { id: ID });
  assert.deepStrictEqual(handler._parseLink('https://docs.google.com/spreadsheets/d/e/2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789/pubhtml'), { pub: '2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789' });
  assert.deepStrictEqual(handler._parseLink(ID), { id: ID });
  for (const bad of ['', 'https://example.com/spreadsheets/d/' + ID, 'https://docs.google.com/document/d/' + ID, 'https://docs.google.com/spreadsheets/d/../../etc/passwd', 'not a link']) assert.strictEqual(handler._parseLink(bad), null, bad);
  assert.strictEqual(handler._exportUrl({ id: ID }), 'https://docs.google.com/spreadsheets/d/' + ID + '/export?format=xlsx');

  // a sheet shared by link: Google redirects once to its download host, and the bytes come back as they are
  mock([['https://docs.google.com/spreadsheets/d/' + ID, 307, { location: 'https://doc-08-4o-sheets.googleusercontent.com/export/abc' }, ''], ['https://doc-08-4o-sheets.googleusercontent.com/', 200, { 'content-length': String(XLSX.length) }, XLSX]]);
  let r = await call({ id: ID });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.strictEqual(r.headers['cache-control'], 'no-store');
  assert.strictEqual(r.headers['access-control-allow-origin'], undefined, 'no other site may read this');
  assert.ok(Buffer.isBuffer(r.body) && r.body.equals(XLSX));
  assert.ok(calls.every((c) => c.redirect === 'manual'), 'every hop is followed by hand');
  assert.strictEqual(calls.length, 2);

  // what it refuses before any fetch
  mock([]);
  assert.strictEqual((await call({ id: ID }, { method: 'GET' })).status, 405);
  assert.strictEqual((await call({ id: ID }, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.strictEqual((await call({ id: ID }, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.strictEqual((await call({ id: ID }, { headers: { origin: 'https://evil.example', host: 'www.powalifta.com' } })).status, 403, 'another site\u2019s page');
  assert.strictEqual((await call({ id: ID }, { headers: { origin: 'null', host: 'www.powalifta.com' } })).status, 403, 'a page with no origin of its own');
  for (const body of [{}, { id: 'short' }, { id: '../../../etc/passwd' }, { id: 'https://evil.example/x' }, { url: 'https://evil.example/x' }, { id: 12345 }, { pub: 'nope' }, null]) assert.strictEqual((await call(body)).status, 400, JSON.stringify(body));
  assert.strictEqual(calls.length, 0, 'nothing was fetched for any of those');

  // a sheet that is not shared: Google sends the reader to sign in, or answers with its sign-in page
  mock([['https://docs.google.com/', 302, { location: 'https://accounts.google.com/ServiceLogin?continue=x' }, '']]);
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [403, { error: 'private' }]);
  mock([['https://docs.google.com/', 200, {}, '<!DOCTYPE html><html>Sign in</html>']]);
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [403, { error: 'private' }]);
  mock([['https://docs.google.com/', 401, {}, '']]);
  assert.strictEqual((await call({ id: ID })).status, 403);
  // no such sheet
  mock([['https://docs.google.com/', 400, {}, '']]);
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [404, { error: 'missing' }]);
  // a redirect anywhere else is never followed
  mock([['https://docs.google.com/', 307, { location: 'https://evil.example/steal' }, ''], ['https://evil.example/', 200, {}, XLSX]]);
  r = await call({ id: ID }); assert.strictEqual(r.status, 502); assert.strictEqual(calls.length, 1, 'the other host was never asked');
  mock([['https://docs.google.com/', 307, { location: 'http://doc-1-sheets.googleusercontent.com/x' }, '']]);
  assert.strictEqual((await call({ id: ID })).status, 502, 'never over plain http');
  mock([['https://docs.google.com/', 307, { location: 'https://googleusercontent.com.evil.example/x' }, '']]);
  assert.strictEqual((await call({ id: ID })).status, 502, 'a look-alike host is not Google’s');
  // too big, by its header or by its bytes
  mock([['https://docs.google.com/', 200, { 'content-length': String(5 * 1024 * 1024) }, XLSX]]);
  assert.strictEqual((await call({ id: ID })).status, 413);
  mock([['https://docs.google.com/', 200, {}, Buffer.concat([XLSX, Buffer.alloc(4 * 1024 * 1024 + 8)])]]);
  assert.strictEqual((await call({ id: ID })).status, 413);
  // no Content-Length: the body is read as it arrives and dropped once it passes 4 MB, never held whole
  let pulled = 0, cancelled = false;
  global.fetch = async () => ({ status: 200, ok: true, headers: { get: () => null }, body: { getReader: () => ({ read: async () => { pulled++; return pulled > 400 ? { done: true } : { done: false, value: new Uint8Array(64 * 1024) }; }, cancel: async () => { cancelled = true; } }) } });
  assert.strictEqual((await call({ id: ID })).status, 413);
  assert.ok(cancelled && pulled < 80, 'it stopped reading at the cap: ' + pulled + ' chunks');
  // this site's own page, by its Origin
  mock([['https://docs.google.com/', 200, {}, XLSX]]);
  assert.strictEqual((await call({ id: ID }, { headers: { origin: 'https://www.powalifta.com', host: 'www.powalifta.com' } })).status, 200);
  assert.strictEqual((await call({ id: ID }, { headers: { origin: 'http://127.0.0.1:4320', host: '127.0.0.1:4320' } })).status, 200);
  // not a workbook
  mock([['https://docs.google.com/', 200, {}, 'a,b,c']]);
  assert.strictEqual((await call({ id: ID })).status, 502);
  // a published sheet
  mock([['https://docs.google.com/spreadsheets/d/e/2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789/pub?output=xlsx', 200, {}, XLSX]]);
  assert.strictEqual((await call({ pub: '2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789' })).status, 200);

  // one reader: 30 sheets an hour, then 429 without reaching Google
  const T0 = 1700000000000;
  for (let i = 0; i < 30; i++) assert.strictEqual(handler._allow('203.0.113.1', T0), true);
  assert.strictEqual(handler._allow('203.0.113.1', T0), false);
  assert.strictEqual(handler._allow('203.0.113.2', T0), true);
  assert.strictEqual(handler._allow('203.0.113.1', T0 + 3600000), true);
  // 22 Nov (sheets QA): every link form a coach copies, and the ones that only look like a sheet's
  const PUBID = '2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789';
  for (const l of ['https://docs.google.com/spreadsheets/d/' + ID + '/edit#gid=1234567', 'https://docs.google.com/spreadsheets/d/' + ID + '/edit?gid=0#gid=0', 'https://docs.google.com/spreadsheets/u/1/d/' + ID + '/edit?usp=sharing',
    'https://docs.google.com/a/example.org/spreadsheets/d/' + ID + '/edit', 'https://docs.google.com/spreadsheets/d/' + ID + '/htmlview', 'https://docs.google.com/spreadsheets/d/' + ID + '/export?format=csv&gid=0', 'docs.google.com/spreadsheets/d/' + ID]) assert.deepStrictEqual(handler._parseLink(l), { id: ID }, l);
  for (const l of ['https://docs.google.com/spreadsheets/d/e/' + PUBID + '/pubhtml?gid=0&single=true', 'https://docs.google.com/spreadsheets/d/e/' + PUBID + '/pub?output=csv', 'https://docs.google.com/spreadsheets/u/0/d/e/' + PUBID + '/pubhtml']) assert.deepStrictEqual(handler._parseLink(l), { pub: PUBID }, l);
  for (const l of ['https://evil.example/?next=https://docs.google.com/spreadsheets/d/' + ID, 'https://docs.google.com.evil.example/spreadsheets/d/' + ID, 'https://drive.google.com/file/d/' + ID + '/view']) assert.strictEqual(handler._parseLink(l), null, l);
  // Google's own error page is not a private sheet; its sign-in page is
  mock([['https://docs.google.com/', 200, {}, '<!DOCTYPE html><html><title>Google Sheets - unavailable</title>Sorry, unable to open the file at this time.</html>']]);
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [502, { error: 'upstream' }]);
  mock([['https://docs.google.com/', 200, {}, '<!doctype html><html><head><title>Sign-in</title></head><a href="https://accounts.google.com/ServiceLogin">x</a></html>']]);
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [403, { error: 'private' }]);
  // Google too slow: the read is stopped and said as slow, not as a broken sheet
  global.fetch = (url, o) => new Promise((res, rej) => { o.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); });
  r = await handler._fetchSheet({ id: ID }, 30); assert.deepStrictEqual(r, { status: 504, error: 'slow' });
  // a network failure is upstream, not slow
  global.fetch = async () => { throw new TypeError('fetch failed'); };
  r = await call({ id: ID }); assert.deepStrictEqual([r.status, r.json], [502, { error: 'upstream' }]);
  // a redirect chain that never ends is cut off
  mock([['https://docs.google.com/', 307, { location: 'https://docs.google.com/spreadsheets/d/' + ID + '/again' }, '']]);
  r = await call({ id: ID }); assert.strictEqual(r.status, 502); assert.ok(calls.length <= 4, 'at most four hops: ' + calls.length);
  // every answer, good or bad, is never cached and never sniffed
  assert.strictEqual(r.headers['cache-control'], 'no-store'); assert.strictEqual(r.headers['x-content-type-options'], 'nosniff');
  // the import screen's own copy of the rule (import-core.js sheetLinkRef) reads every link the function would
  const vm = require('vm'), src = require('fs').readFileSync(require('path').join(__dirname, '../import-core.js'), 'utf8');
  const pageRef = vm.runInNewContext('(' + src.slice(src.indexOf('function sheetLinkRef'), src.indexOf('// What went wrong with a link')) + ')');
  for (const tail of ['', '/edit', '/edit?usp=sharing#gid=0', '/htmlview', '/export?format=csv&gid=0']) for (const pre of ['https://docs.google.com/spreadsheets/d/', 'docs.google.com/spreadsheets/u/2/d/', 'https://docs.google.com/a/example.org/spreadsheets/d/', 'https://evil.example/https://docs.google.com/spreadsheets/d/', 'https://docs.google.com/document/d/'])
    assert.strictEqual(JSON.stringify(pageRef(pre + ID + tail)), JSON.stringify(handler._parseLink(pre + ID + tail)), pre + tail);
  console.log('sheet-api: all passed');
})().catch((e) => { console.error('sheet-api: FAILED', e.message); process.exit(1); });
