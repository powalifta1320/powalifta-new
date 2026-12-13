// send-welcome (supabase/functions/send-welcome) under Node, no Deno and no network. Deno.env / Deno.serve are stubbed,
// the esm.sh supabase client is a fake (Auth that knows a few tokens, rl_bump), fetch records Resend.
// Audit 9 Dec: PROD-15 (only a signed-in account's own address, never a body `email`; no token or a bad one is 401),
// TRUTH-07 (a real Reply-To, and the email says where replies go), TRUTH-38 (invite links, RPE 6 to 10).
// Run: node test/send-welcome.test.mjs
import { registerHooks } from 'node:module';
console.error = () => {};
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

const FAKE = `
export function createClient() {
  const W = globalThis.__W;
  return {
    auth: { async getUser(jwt) { W.calls.push('getUser'); const u = W.tokens[jwt]; return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } }; } },
    async rpc(name, args) { W.calls.push('rpc:' + name + ':' + args.p_bucket); const n = (W.rl[args.p_bucket + args.p_identity] = (W.rl[args.p_bucket + args.p_identity] || 0) + 1);
      return { data: [{ allowed: n <= args.p_limit, cur: n, limit_val: args.p_limit, reset_at: null }], error: null }; }
  };
}`;
registerHooks({ resolve(s, c, next) { return s.startsWith('https://esm.sh/@supabase/supabase-js') ? { url: 'data:text/javascript,' + encodeURIComponent(FAKE), shortCircuit: true } : next(s, c); } });
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srk', RESEND_API_KEY: 're_test' };
let handler = null;
globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
const SENT = [];
globalThis.fetch = async (url, init) => { if (String(url).startsWith('https://api.resend.com/')) { SENT.push(JSON.parse(init.body)); return new Response('{"id":"em1"}', { status: 200 }); } throw new Error('unexpected ' + url); };
globalThis.__W = { calls: [], rl: {}, tokens: { GOOD: { id: 'u1', email: 'Ana@Example.com' }, NOMAIL: { id: 'u2', email: null } } };
const FN = await import('../supabase/functions/send-welcome/index.ts');

const call = async (body, token) => {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await handler(new Request('https://fn.test/send-welcome', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json().catch(() => null) };
};

// PROD-15: who it goes to
let r = await call({ email: 'victim@example.org', name: 'Ana', type: 'athlete' });
ok(r.status === 401 && SENT.length === 0, 'no token: 401, nothing sent (' + r.status + ')');
r = await call({ email: 'victim@example.org', name: 'Ana', type: 'athlete' }, 'FORGED');
ok(r.status === 401 && SENT.length === 0, 'a bad token: 401, nothing sent (' + r.status + ')');
r = await call({ email: 'victim@example.org', name: 'Ana Silva', type: 'athlete' }, 'GOOD');
ok(r.status === 200 && SENT.length === 1 && SENT[0].to[0] === 'ana@example.com', 'a real session: sent to the ACCOUNT\'s address, the body\'s ignored: ' + JSON.stringify(SENT[0] && SENT[0].to));
r = await call({ name: 'X' }, 'NOMAIL');
ok(r.status === 400 && SENT.length === 1, 'an account with no email: 400');
for (let i = 0; i < 3; i++) await call({ name: 'Ana', type: 'coach' }, 'GOOD');
ok(SENT.length === 3, 'the per-address cap still holds (3 a day): ' + SENT.length);

// TRUTH-07: replies go somewhere real
ok(SENT[0].reply_to === 'powalifta1320@gmail.com' && FN.REPLY_TO === 'powalifta1320@gmail.com', 'Reply-To is the published contact address: ' + SENT[0].reply_to);
for (const type of ['athlete', 'coach']) {
  const e = FN.buildEmail('Ana', type);
  ok(!/Just reply/.test(e.text + e.html) && /write to powalifta1320@gmail\.com/.test(e.text) && /write to powalifta1320@gmail\.com/.test(e.html), type + ': says where to write');
  // TRUTH-38: today's app
  ok(!/invite code \(one per athlete\)|RPE 1.10|actual RPE/.test(e.text + e.html), type + ': no invite codes per athlete, no RPE 1-10');
}
ok(/invite link or QR code/.test(FN.buildEmail('Sam', 'coach').text) && /RPE 6 to 10/.test(FN.buildEmail('Ana', 'athlete').text), 'invite links and RPE 6 to 10');
ok(/^Welcome, Ana\n/.test(FN.buildEmail('Ana <a href=x>', 'athlete').text) && !/href=x/.test(FN.buildEmail('Ana <a href=x>', 'athlete').html), 'the name is still cleaned to one safe word');

console.log(`\nsend-welcome: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
