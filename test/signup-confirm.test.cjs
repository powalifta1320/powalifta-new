// node test/signup-confirm.test.cjs — sign-up with Supabase "Confirm email" on or off (security audit 2026-11-16 M1,
// scan blocker 1), offline: db.js runs in a vm against a stub supabase client that records every call, so nothing
// reaches Supabase. Covers where the confirmation link lands, the metadata a sign-up sends, that the invite code
// and the welcome email wait for a session (claimed and sent at the first log-in after confirming), and that they
// happen once only.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'db.js'), 'utf8');

// Load db.js on a page at href, with a client whose auth answers as `auth` says. → { DB, calls, helpers }.
function load(href, auth) {
  auth = auth || {};
  const u = new URL(href);
  const calls = [];
  const store = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
      key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  };
  let session = auth.session || null;
  let meta = {};
  const client = {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      async signUp(o) {
        calls.push(['signUp', o]);
        if (auth.signUpError) return { data: {}, error: auth.signUpError };
        meta = Object.assign({}, o.options.data);
        const user = { id: 'u1', email: o.email, user_metadata: meta };
        session = auth.confirm ? null : { access_token: 'AT1', user };
        return { data: { user, session }, error: null };
      },
      async signInWithPassword(o) {
        calls.push(['signIn', o]);
        if (auth.signInError) return { data: {}, error: auth.signInError };
        const user = { id: 'u1', email: o.email, user_metadata: Object.assign({}, meta) };
        session = { access_token: 'AT2', user };
        return { data: { user, session }, error: null };
      },
      async getSession() { return { data: { session }, error: null }; },
      async updateUser(o) {
        calls.push(['updateUser', o]);
        Object.keys(o.data || {}).forEach((k) => { meta[k] = o.data[k]; });
        return { data: {}, error: null };
      },
      async resend(o) { calls.push(['resend', o]); return { error: null }; }
    },
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      if (auth.claimThrows) throw auth.claimThrows;
      if (auth.claimError) return { data: null, error: auth.claimError };
      return { data: auth.claimTo === undefined ? 'coach-1' : auth.claimTo, error: null };
    },
    from() { return {}; }
  };
  const location = { href: u.href, origin: u.origin, protocol: u.protocol, pathname: u.pathname, search: u.search, hash: u.hash, replace() {} };
  const sandbox = {
    console: { warn() {}, error() {}, log() {} }, URL, URLSearchParams, Date, Promise, JSON, Object, String, Number, Array, RegExp, Error, Map,
    location, sessionStorage: store(), localStorage: store(),
    history: { state: null, replaceState() {} },
    document: { addEventListener() {}, visibilityState: 'visible' }, crypto: require('crypto').webcrypto,
    fetch: async (url, o) => {
      calls.push(['fetch', url, o]);
      if (auth.fetchThrows) throw new TypeError('Failed to fetch');
      if (auth.fetchDelay) { await new Promise((r) => setTimeout(r, auth.fetchDelay)); calls.push(['fetchDone', url]); }
      return { ok: !auth.fetchStatus || auth.fetchStatus < 400, status: auth.fetchStatus || 200 };
    },
    supabase: { createClient: () => client },
    setTimeout, clearTimeout
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC + '\n;globalThis.__H = { DB, powaSignupRedirect, powaSignupMeta, powaSignupOwed, powaClaimReason, powaClaimText, powaJoinPending };', sandbox, { filename: 'db.js' });
  return Object.assign({ calls, meta: () => meta, local: sandbox.localStorage }, sandbox.__H);
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const named = (calls, n) => calls.filter((c) => c[0] === n);

(async () => {
  // ---- where the confirmation link lands (pure)
  const { powaSignupRedirect, powaSignupMeta, powaSignupOwed } = load('https://www.powalifta.com/');
  assert.strictEqual(powaSignupRedirect({ protocol: 'https:', origin: 'https://www.powalifta.com' }), 'https://www.powalifta.com/index.html');
  assert.strictEqual(powaSignupRedirect({ protocol: 'http:', origin: 'http://localhost:8080' }), 'http://localhost:8080/index.html', 'a local copy comes back to itself');
  assert.strictEqual(powaSignupRedirect({ protocol: 'capacitor:', origin: 'capacitor://localhost' }), 'https://www.powalifta.com/index.html?from=app', 'the iPhone app: the website, which offers the app');
  assert.strictEqual(powaSignupRedirect(null), 'https://www.powalifta.com/index.html?from=app');

  // ---- the metadata a sign-up sends (pure)
  let m = powaSignupMeta({ name: 'Ana', user_type: 'athlete', age_16_plus: true }, ' abc234 ');
  assert.strictEqual(m.name, 'Ana');
  assert.strictEqual(m.age_16_plus, true);
  assert.strictEqual(m.powa_welcome, 'athlete');
  assert.strictEqual(m.powa_invite, 'ABC234', 'the code, upper case and trimmed');
  m = powaSignupMeta({ name: 'Sam', user_type: 'coach' }, '');
  assert.strictEqual(m.powa_welcome, 'coach');
  assert.ok(!('powa_invite' in m), 'no code: no invite marker');
  assert.ok(!('powa_invite' in powaSignupMeta({ user_type: 'athlete' }, 'AB<1>')), 'a malformed code is dropped');
  assert.ok(!('powa_invite' in powaSignupMeta({ user_type: 'athlete' }, 'ABCDEFG')), 'seven characters is not a code');
  const base = { user_type: 'athlete' };
  powaSignupMeta(base, 'ABC234');
  assert.deepStrictEqual(base, { user_type: 'athlete' }, 'the caller\'s object is left alone');

  // ---- what a user still owes (pure)
  assert.strictEqual(powaSignupOwed(null), null);
  assert.strictEqual(powaSignupOwed({ user_metadata: { name: 'Old account', user_type: 'athlete' } }), null, 'an account from before: nothing');
  assert.strictEqual(powaSignupOwed({ user_metadata: { powa_welcome: null, powa_invite: null } }), null, 'cleared markers: nothing');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(powaSignupOwed({ user_metadata: { name: 'Ana', powa_welcome: 'athlete', powa_invite: 'abc234' } }))),
    { welcome: 'athlete', invite: 'ABC234', name: 'Ana' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(powaSignupOwed({ user_metadata: { powa_welcome: 'admin' } }))), null, 'only the two welcome kinds');

  // ---- Confirm email ON: a coached lifter signs up on the website. No session, so nothing is claimed or sent yet.
  let t = load('https://www.powalifta.com/index.html?code=ABC234', { confirm: true });
  let user = await t.DB.signUpAthlete('Ana', 'ana@example.com', 'longpassword', 'abc234', { age_16_plus: true });
  assert.strictEqual(user.needsConfirm, true);
  const su = named(t.calls, 'signUp')[0][1];
  assert.strictEqual(su.options.emailRedirectTo, 'https://www.powalifta.com/index.html');
  assert.strictEqual(su.options.data.powa_invite, 'ABC234', 'the invite code rides with the account');
  assert.strictEqual(su.options.data.user_type, 'athlete');
  await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 0, 'no claim without a session');
  assert.strictEqual(named(t.calls, 'fetch').length, 0, 'no welcome email before the address is confirmed');
  assert.strictEqual(named(t.calls, 'updateUser').length, 0);

  // ... they confirm, then log in: the code is claimed, the welcome goes out, both markers are cleared.
  await t.DB.signIn('ana@example.com', 'longpassword');
  await tick(); await tick();
  const rpc = named(t.calls, 'rpc');
  assert.strictEqual(rpc.length, 1);
  assert.deepStrictEqual([rpc[0][1], rpc[0][2].invite_code], ['claim_invite', 'ABC234']);
  const up = named(t.calls, 'updateUser');
  assert.strictEqual(up.length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(up[0][1].data)), { powa_welcome: null, powa_invite: null });
  let f = named(t.calls, 'fetch');
  assert.strictEqual(f.length, 1, 'one welcome email');
  assert.ok(/\/functions\/v1\/send-welcome$/.test(f[0][1]));
  assert.deepStrictEqual(JSON.parse(f[0][2].body), { email: 'ana@example.com', name: 'Ana', type: 'athlete' });
  assert.strictEqual(f[0][2].headers.Authorization, 'Bearer AT2', 'with the signed-in person\'s token');

  // ... and the next log-in does neither again.
  await t.DB.signIn('ana@example.com', 'longpassword');
  await tick(); await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 1, 'claimed once');
  assert.strictEqual(named(t.calls, 'fetch').length, 1, 'welcomed once');
  assert.strictEqual(named(t.calls, 'updateUser').length, 1, 'nothing left to clear');

  // ---- Confirm email ON, from the iPhone app: the link goes to the website with ?from=app. A coach: no claim.
  t = load('capacitor://localhost/index.html', { confirm: true });
  user = await t.DB.signUpCoach('Sam', 'sam@example.com', 'longpassword', '', {});
  assert.strictEqual(user.needsConfirm, true);
  assert.strictEqual(named(t.calls, 'signUp')[0][1].options.emailRedirectTo, 'https://www.powalifta.com/index.html?from=app');
  await t.DB.signIn('sam@example.com', 'longpassword');
  await tick(); await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 0, 'a coach claims no invite');
  f = named(t.calls, 'fetch');
  assert.strictEqual(f.length, 1);
  assert.strictEqual(JSON.parse(f[0][2].body).type, 'coach');

  // ---- Confirm email OFF (today's setting): signed straight in, so the claim and the welcome happen at sign-up.
  t = load('https://www.powalifta.com/index.html', { confirm: false });
  user = await t.DB.signUpAthlete('Kofi', 'kofi@example.com', 'longpassword', 'XYZ789', {});
  await tick(); await tick();
  assert.strictEqual(user.needsConfirm, false);
  assert.strictEqual(named(t.calls, 'rpc').length, 1);
  assert.strictEqual(named(t.calls, 'fetch').length, 1);
  assert.strictEqual(named(t.calls, 'fetch')[0][2].headers.Authorization, 'Bearer AT1');
  await t.DB.signIn('kofi@example.com', 'longpassword');
  await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 1, 'not again at the next log-in');
  assert.strictEqual(named(t.calls, 'fetch').length, 1);

  // ---- A solo lifter: no code, only the welcome.
  t = load('https://www.powalifta.com/index.html', { confirm: true });
  await t.DB.signUpAthlete('Lee', 'lee@example.com', 'longpassword', '', {});
  assert.ok(!('powa_invite' in named(t.calls, 'signUp')[0][1].options.data));
  await t.DB.signIn('lee@example.com', 'longpassword');
  await tick(); await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 0);
  assert.strictEqual(named(t.calls, 'fetch').length, 1);

  // ---- A log-in refused (not confirmed yet): the error reaches the screen, nothing else happens.
  t = load('https://www.powalifta.com/index.html', { signInError: Object.assign(new Error('Email not confirmed'), { code: 'email_not_confirmed' }) });
  await assert.rejects(() => t.DB.signIn('ana@example.com', 'x'), /Email not confirmed/);
  assert.strictEqual(named(t.calls, 'updateUser').length, 0);

  // ---- A sign-up Auth refuses throws, as before.
  t = load('https://www.powalifta.com/index.html', { signUpError: new Error('Password should be at least 8 characters.') });
  await assert.rejects(() => t.DB.signUpAthlete('A', 'a@example.com', 'short', '', {}), /at least 8/);

  // ---- Send it again: the confirmation email, back to the same landing page.
  t = load('capacitor://localhost/index.html', {});
  await t.DB.resendConfirmation('ana@example.com');
  const rs = named(t.calls, 'resend')[0][1];
  assert.deepStrictEqual([rs.type, rs.email, rs.options.emailRedirectTo], ['signup', 'ana@example.com', 'https://www.powalifta.com/index.html?from=app']);

  // ---- A code that doesn't link (8 Dec 2026): before, a console line, the code erased and a solo dashboard.
  // Why, in words (pure).
  const R = load('https://www.powalifta.com/');
  assert.strictEqual(R.powaClaimReason(null), 'used', 'claim_invite returned null: wrong, used or own code');
  assert.strictEqual(R.powaClaimReason({ message: 'ATHLETE_LIMIT_REACHED: this coach is at their plan limit (3 athletes). Upgrade to add more.' }), 'full');
  assert.strictEqual(R.powaClaimReason({ message: 'Too many tries. Wait a bit and try again' }), 'rate');
  assert.strictEqual(R.powaClaimReason(new Error('Invalid or already-used code')), 'used', 'DB.claimInviteCode\'s own error');
  assert.strictEqual(R.powaClaimReason(new TypeError('Failed to fetch')), 'offline');
  ['used', 'full', 'rate', 'offline'].forEach((k) => assert.ok(R.powaClaimText(k).length > 20, k + ' has words'));
  assert.notStrictEqual(R.powaClaimText('full'), R.powaClaimText('used'));

  // A used code, signed straight in: no coach, the code kept on the device with its reason, the markers still cleared
  // (so a later log-in never links by itself), and the caller told.
  t = load('https://www.powalifta.com/index.html', { confirm: false, claimTo: null });
  user = await t.DB.signUpAthlete('Ida', 'ida@example.com', 'longpassword', 'USED12', {});
  await tick(); await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(user.claim)), { invite: 'USED12', claimed: null, claimError: 'used' });
  let kept = t.DB.joinPending();
  assert.strictEqual(kept.code, 'USED12');
  assert.strictEqual(kept.reason, 'used');
  assert.ok(/new link/.test(kept.text));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(named(t.calls, 'updateUser')[0][1].data)), { powa_welcome: null, powa_invite: null }, 'markers cleared: no silent retry later');
  await t.DB.signIn('ida@example.com', 'longpassword');
  await tick(); await tick();
  assert.strictEqual(named(t.calls, 'rpc').length, 1, 'the next log-in does not try the code again by itself');
  assert.strictEqual(t.DB.joinPending().code, 'USED12', 'still waiting on the Coach tab');
  t.DB.clearJoinPending();
  assert.strictEqual(t.DB.joinPending(), null);

  // The coach's plan is full (the trigger raises through claim_invite).
  t = load('https://www.powalifta.com/index.html', { confirm: false, claimError: { message: 'ATHLETE_LIMIT_REACHED: this coach is at their plan limit (3 athletes). Upgrade to add more.' } });
  user = await t.DB.signUpAthlete('Jo', 'jo@example.com', 'longpassword', 'FULL34', {});
  assert.strictEqual(user.claim.claimError, 'full');
  assert.strictEqual(t.DB.joinPending().reason, 'full');
  assert.ok(/plan is full/.test(t.DB.joinPending().text));

  // No connection at the first log-in after confirming: the log-in still succeeds, the code waits.
  t = load('https://www.powalifta.com/index.html', { confirm: true, claimThrows: new TypeError('Failed to fetch') });
  await t.DB.signUpAthlete('Max', 'max@example.com', 'longpassword', 'NET567', {});
  const li = await t.DB.signIn('max@example.com', 'longpassword');
  assert.strictEqual(li.claim.claimError, 'offline');
  assert.strictEqual(t.DB.joinPending().code, 'NET567');

  // A code that links clears anything waiting, and says so.
  t = load('https://www.powalifta.com/index.html', { confirm: false });
  t.local.setItem('powa-join-pending', JSON.stringify({ code: 'OLD999', reason: 'used', at: Date.now() }));
  user = await t.DB.signUpAthlete('Ola', 'ola@example.com', 'longpassword', 'GOOD12', {});
  assert.deepStrictEqual(JSON.parse(JSON.stringify(user.claim)), { invite: 'GOOD12', claimed: 'coach-1', claimError: null });
  assert.strictEqual(t.DB.joinPending(), null);

  // A kept code goes stale after two weeks; a malformed one is ignored.
  t = load('https://www.powalifta.com/index.html', {});
  t.local.setItem('powa-join-pending', JSON.stringify({ code: 'ABC123', reason: 'used', at: Date.now() - 15 * 86400000 }));
  assert.strictEqual(t.DB.joinPending(), null);
  t.local.setItem('powa-join-pending', JSON.stringify({ code: '<x>', reason: 'used', at: Date.now() }));
  assert.strictEqual(t.DB.joinPending(), null);
  // Why a Join on the Coach tab didn't work, in words.
  assert.ok(/plan is full/.test(t.DB.claimProblemText({ message: 'ATHLETE_LIMIT_REACHED: x' })));

  // ---- PROD-01 (audit 9 Dec): the welcome POST is made BEFORE sign-up returns (the form navigates right after, which
  // cancelled the request: only the preflight ever reached send-welcome). No tick() here on purpose.
  t = load('https://www.powalifta.com/index.html', { fetchDelay: 30 });
  await t.DB.signUpCoach('Sam', 'sam2@example.com', 'longpassword', {});
  let posts = named(t.calls, 'fetch');
  assert.strictEqual(posts.length, 1, 'the welcome request has been sent by the time sign-up resolves');
  assert.strictEqual(named(t.calls, 'fetchDone').length, 1, 'and it has finished: sign-up waited for it (a slow 30 ms answer)');
  assert.ok(/send-welcome$/.test(posts[0][1]) && posts[0][2].headers.Authorization === 'Bearer AT1', 'with the new session\'s token');
  // A welcome that fails never fails the sign-up: it resolves false (and is reported), it never rejects.
  assert.strictEqual(await t.DB.sendWelcome('x@example.com', 'X', 'athlete'), true, 'a 200 resolves true');
  t = load('https://www.powalifta.com/index.html', { fetchStatus: 500 });
  assert.strictEqual(await t.DB.sendWelcome('x@example.com', 'X', 'athlete'), false, 'a 500 resolves false');
  user = await t.DB.signUpAthlete('Bo', 'bo@example.com', 'longpassword', '', {});
  assert.ok(user && !user.needsConfirm, 'the sign-up still succeeds when the welcome fails');
  t = load('https://www.powalifta.com/index.html', { fetchThrows: true });
  assert.strictEqual(await t.DB.sendWelcome('x@example.com', 'X', 'athlete'), false, 'a network error resolves false');

  console.log('signup-confirm: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
