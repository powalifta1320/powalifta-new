// send-client-error (audit 9 Dec PROD-26) under Node with a fake client: an error from a local or test copy of the
// site is answered ok and not stored; the website's and the iPhone app's (capacitor://localhost) are stored as before.
// Run: node test/send-client-error.test.mjs
import { registerHooks } from 'node:module';
console.error = () => {};
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const ROWS = [];
const FAKE = `export function createClient() { return {
  from: () => ({ insert: async (row) => { globalThis.__ROWS.push(row); return { error: null }; } }),
  rpc: async () => ({ data: [{ allowed: true, cur: 1, limit_val: 99, reset_at: null }], error: null }) }; }`;
globalThis.__ROWS = ROWS;
registerHooks({ resolve(s, c, next) { return s.startsWith('https://esm.sh/@supabase/supabase-js') ? { url: 'data:text/javascript,' + encodeURIComponent(FAKE), shortCircuit: true } : next(s, c); } });
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srk' };
let handler = null;
globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
const FN = await import('../supabase/functions/send-client-error/index.ts');
const send = async (url) => {
  const res = await handler(new Request('https://fn.test/send-client-error', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://www.powalifta.com' },
    body: JSON.stringify({ kind: 'error', ts: new Date().toISOString(), url, msg: 'boom' }) }));
  return res.status;
};
for (const u of ['http://127.0.0.1:4400/athlete.html', 'http://localhost:8080/coach.html', 'http://app.localhost:3000/', 'https://staging.powalifta.test/x'])
  ok(FN.isLocalPage(u), 'local: ' + u);
for (const u of ['https://www.powalifta.com/athlete.html', 'capacitor://localhost/athlete.html', '', null, 'not a url'])
  ok(!FN.isLocalPage(u), 'kept: ' + u);
ok(await send('http://127.0.0.1:4400/athlete.html') === 200 && ROWS.length === 0, 'a local error is answered ok and not stored');
ok(await send('capacitor://localhost/athlete.html') === 200 && ROWS.length === 1, 'the iPhone app\'s is stored');
ok(await send('https://www.powalifta.com/coach.html') === 200 && ROWS.length === 2, 'the website\'s is stored');
console.log(`\nsend-client-error: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
