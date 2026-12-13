// send-referral-reward (supabase/functions/send-referral-reward) under Node, no Deno and no network: the supabase client
// is an in-memory fake (Auth that knows a few tokens, the claim, profiles, the once-only claim RPC), fetch records Resend.
// Checked: admins only, from the JWT (and aal2 when they have an authenticator); the decision must be the claim's own;
// once per claim and decision (put back when Resend refuses); before the migration: Resend's idempotency key; before the
// referral tables: 503; the referrer's email, plain words, one button to their dashboard; the admin's note never in it.
// Run: node test/send-referral-reward.test.mjs
import { registerHooks } from 'node:module';
console.error = () => {};
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; } catch (e) { fail++; console.log('FAIL', n, '-', e.message); } };
const ok = (v, m) => { if (!v) throw new Error(m || 'not ok'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const FAKE = `
class Q { constructor(t) { this.t = t; this.f = []; } select() { return this; } eq(c, v) { this.f.push(r => r[c] === v); return this; } limit() { return this; }
  then(res) { const W = globalThis.__W; if (W.noTable && this.t === 'referral_reward_claims') return res({ data: null, error: { code: '42P01', message: 'relation "public.referral_reward_claims" does not exist' } });
    return res({ data: (W.db[this.t] || []).filter(r => this.f.every(f => f(r))), error: null }); } }
export function createClient() { const W = globalThis.__W; return {
  auth: { async getUser(j) { const u = W.tokens[j]; return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'bad' } }; }, admin: { async getUserById() { return { data: { user: null } }; } } },
  from: (t) => new Q(t),
  async rpc(n, a) { if (n !== 'referral_reward_email_claim') return { data: null, error: { message: 'no' } };
    if (W.noRpc) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.referral_reward_email_claim' } };
    const k = a.p_claim + ':' + a.p_decision; if (a.p_undo) { W.claimed.delete(k); return { data: true, error: null }; }
    if (W.claimed.has(k)) return { data: false, error: null }; W.claimed.add(k); return { data: true, error: null }; } }; }`;
registerHooks({ resolve(s, c, n) { return /^https:/.test(s) ? { url: 'data:text/javascript,' + encodeURIComponent(FAKE), shortCircuit: true } : n(s, c); } });
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srk', RESEND_API_KEY: 're_test' };
let handler = null;
globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
const SENT = []; let down = false;
globalThis.fetch = async (u, i) => { if (down) return new Response('{}', { status: 500 }); SENT.push(Object.assign(JSON.parse(i.body), { _idem: i.headers['Idempotency-Key'] })); return new Response('{"id":"e"}', { status: 200 }); };
const CLAIM = 'cccccccc-0000-4000-8000-000000000001', ADMIN = 'a1', COACH = 'c1';
const world = (o = {}) => { globalThis.__W = { noTable: !!o.noTable, noRpc: !!o.noRpc, claimed: new Set(),
  tokens: { ADM: { id: ADMIN, factors: [] }, COACH: { id: COACH, factors: [] } },
  db: { profiles: [{ id: ADMIN, is_admin: true }, { id: COACH, is_admin: false, name: 'Sam Ellis', email: 'Sam@Coach.test', user_type: 'coach' }],
    referral_reward_claims: [Object.assign({ id: CLAIM, user_id: COACH, status: 'approved', reward_plan: 'pro', reward_months: 3, granted_until: '2027-03-13T00:00:00Z', note: 'INTERNAL NOTE' }, o.claim || {})] } }; SENT.length = 0; };
const call = async (body, tok) => { const r = await handler(new Request('https://fn.test/x', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, tok ? { authorization: 'Bearer ' + tok } : {}), body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
const FN = await import('../supabase/functions/send-referral-reward/index.ts');

await t('admins only, from the JWT', async () => {
  world();
  eq((await call({ claim_id: CLAIM, decision: 'approved' })).status, 401);
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'FORGED')).status, 401);
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'COACH')).status, 403, 'a referrer can\'t mail themselves');
  eq((await call({ claim_id: 'x', decision: 'approved' }, 'ADM')).status, 400); eq((await call({ claim_id: CLAIM, decision: 'maybe' }, 'ADM')).status, 400);
  eq(SENT.length, 0);
});
await t('approved: one email to the referrer, plain words, the plan and the date, one button to the coach dashboard, no admin note', async () => {
  world();
  const r = await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM');
  eq([r.status, r.body.sent, SENT.length], [200, true, 1]);
  const m = SENT[0];
  eq(m.to, ['sam@coach.test']); eq(m.subject, 'Your referral reward is approved');
  ok(/approved 3 months of the Pro plan/.test(m.text) && /Yours until: 13 March 2027/.test(m.text), m.text.slice(0, 200));
  ok(/class="em-btn-a" href="https:\/\/www\.powalifta\.com\/coach\.html"/.test(m.html) && !/INTERNAL/.test(m.html + m.text), 'the button; never the note');
  eq(m._idem, 'referral-' + CLAIM + '-approved');
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).body.duplicate, true, 'once per claim and decision'); eq(SENT.length, 1);
});
await t('the decision must be the claim\'s own; declined and revoked words', async () => {
  world();
  eq((await call({ claim_id: CLAIM, decision: 'declined' }, 'ADM')).status, 409, 'an approved claim is not told it was declined');
  world({ claim: { status: 'declined' } });
  await call({ claim_id: CLAIM, decision: 'declined' }, 'ADM');
  ok(/wasn't approved/.test(SENT[0].subject) && /still count toward your next reward/.test(SENT[0].text), SENT[0].subject);
  world({ claim: { status: 'revoked' } });
  await call({ claim_id: CLAIM, decision: 'revoked' }, 'ADM');
  ok(/taken back/.test(SENT[0].subject), SENT[0].subject);
  world({ claim: { status: 'fulfilled' } });
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).body.sent, true, 'a fulfilled claim is an approved one');
});
await t('Resend refuses: 502 and the claim is put back, so the next call sends it', async () => {
  world(); down = true;
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).status, 502); down = false;
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).body.sent, true); eq(SENT.length, 1);
});
await t('before the migrations: no claim function = Resend\'s idempotency key; no referral table = 503; no plan columns = plain words', async () => {
  world({ noRpc: true });
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).body.sent, true); ok(SENT[0]._idem, 'the key');
  world({ noTable: true });
  eq((await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM')).status, 503);
  world({ claim: { reward_plan: undefined, reward_months: undefined, granted_until: undefined } });
  await call({ claim_id: CLAIM, decision: 'approved' }, 'ADM');
  ok(/approved your reward/.test(SENT[0].text) && !/Yours until/.test(SENT[0].text), SENT[0].text.slice(0, 160));
});
await t('hostile names are escaped; a text part', async () => {
  const m = FN.rewardEmail({ name: '<img src=x onerror=1> Bob', decision: 'approved', plan: '<b>pro</b>' });
  ok(!/<img src=x/.test(m.html) && m.text.length > 60 && /the reward|your reward/.test(m.text), 'escaped');
});
console.log(`\nsend-referral-reward: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
