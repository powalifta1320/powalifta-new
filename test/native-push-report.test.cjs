// node test/native-push-report.test.cjs — native-bridge.js registerPush (audit 9 Dec, NATIVE-04 / PROD-03): it is "on"
// only when the device token was actually saved, and every failure (no account, the save, Apple's error, the 8 s
// timeout) reaches client_errors through error-log.js __powaWarn, not just the console. Capacitor is a stub.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
// A document that absorbs any chain (classList.add, querySelector(...).foo, ...).
function stub() { const f = function () { return P; }; const P = new Proxy(f, { get(t, k) { return k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function* () {} : P; }, set() { return true; }, apply() { return P; } }); return P; }
const SRC = fs.readFileSync(path.join(__dirname, '..', 'native-bridge.js'), 'utf8');

function load(o) {
  const warns = [], saved = [];
  let listeners = {};
  const Push = {
    async checkPermissions() { return { receive: 'granted' }; },
    async requestPermissions() { return { receive: 'granted' }; },
    addListener(ev, fn) { listeners[ev] = fn; return { remove() {} }; },
    register() {
      setTimeout(() => {
        if (o.apnsError) listeners.registrationError({ error: 'no valid aps-environment' });
        else if (!o.silent) listeners.registration({ value: 'ab'.repeat(32) });
      }, 1);
    }
  };
  const sandbox = {
    console: { warn() {}, log() {}, error() {} }, setTimeout: (f, ms) => setTimeout(f, o.fastTimeout && ms === 8000 ? 5 : ms), clearTimeout,
    navigator: { userAgent: 'iPhone' }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {} }, document: stub(), location: { href: 'capacitor://localhost/athlete.html' },
    addEventListener() {}, Promise, JSON, String, Object, Error,
    Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { PushNotifications: Push } },
    DB: {
      async getUserId() { return o.noUser ? null : 'u1'; },
      async saveNativePushToken(uid, token, platform) { if (o.saveFails) throw new Error('new row violates row-level security policy'); saved.push([uid, token, platform]); return true; }
    },
    __powaWarn: (msg, detail) => warns.push([msg, detail])
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'native-bridge.js' });
  return { N: sandbox.PowaNative, warns, saved };
}

(async () => {
  let t = load({});
  assert.strictEqual(await t.N.registerPush(true), true, 'saved: on');
  assert.deepStrictEqual(t.saved[0], ['u1', 'ab'.repeat(32), 'ios']);
  assert.strictEqual(t.warns.length, 0, 'nothing reported when it worked');

  t = load({ noUser: true });
  assert.strictEqual(await t.N.registerPush(true), false, 'no account to save it under: NOT on (it used to say yes)');
  assert.strictEqual(t.N._regErr, 'save');
  assert.ok(/push registration failed: save/.test(t.warns[0][0]) && /not signed in/.test(t.warns[0][1].message), 'reported: ' + JSON.stringify(t.warns));

  t = load({ saveFails: true });
  assert.strictEqual(await t.N.registerPush(true), false, 'a save the database refused: not on');
  assert.ok(/row-level security/.test(t.warns[0][1].message), 'with the reason');

  t = load({ apnsError: true });
  assert.strictEqual(await t.N.registerPush(true), false, 'Apple refused: not on');
  assert.ok(t.warns[0][0] === 'push registration failed: apns' && /aps-environment/.test(t.warns[0][1].message), 'reported with Apple\'s words');

  t = load({ silent: true, fastTimeout: true });
  assert.strictEqual(await t.N.registerPush(true), false, 'no answer from Apple: not on');
  assert.ok(t.warns[0][0] === 'push registration failed: timeout', 'the timeout is reported');

  console.log('native-push-report: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
