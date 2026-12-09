// sql/migration-push-save-2026-12-09.sql in PGlite (STATUS-check row 68; audit PROD-03 / NATIVE-04). On the real
// migration-push-subscriptions.sql + migration-push-platform.sql and the live endpoint shape check: the old upsert
// fails when another account saved the same device first (the cause this fixes), the function saves it for the caller
// and takes it off the other account, re-saving is idempotent, the shape check still refuses junk, a web row needs its
// keys, signed-out and anon can't call it, and the caller is the token's user. Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/push-save-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('push-save-sql');

const db = await world();
ok(!(await run(db, read('sql/migration-push-subscriptions.sql') + read('sql/migration-push-platform.sql'))), 'the push table loads');
await db.exec(`alter table public.push_subscriptions add constraint push_endpoint_shape check (
     (coalesce(platform, 'web') = 'ios'     and endpoint ~ '^[0-9a-fA-F]{64,200}$')
  or (coalesce(platform, 'web') = 'android' and endpoint ~ '^[A-Za-z0-9_:.-]{20,255}$')
  or (coalesce(platform, 'web') = 'web'     and endpoint ~ '^https://(fcm\\.googleapis\\.com|updates\\.push\\.services\\.mozilla\\.com|[a-z0-9.-]+\\.notify\\.windows\\.com|web\\.push\\.apple\\.com)/'))`);
const IOS = 'a1b2'.repeat(16);
const WEB = 'https://fcm.googleapis.com/fcm/send/abc123';

// The fault: account A saved this phone, then B signs in on it and the app's upsert fails.
await as(db, U.A, `insert into public.push_subscriptions (user_id, endpoint, platform) values ($1, $2, 'ios')`, [U.A, IOS]);
const old = await as(db, U.B, `insert into public.push_subscriptions (user_id, endpoint, platform) values ($1, $2, 'ios')
  on conflict (endpoint) do update set user_agent = excluded.user_agent`, [U.B, IOS]);
ok(old.err && /row-level security/i.test(old.err), 'the old upsert fails on a device another account saved: ' + (old.err || 'it worked'));

ok(await statusRow(db, 68) === false, 'row 68 false before');
const r1 = await run(db, read('sql/migration-push-save-2026-12-09.sql')), r2 = await run(db, read('sql/migration-push-save-2026-12-09.sql'));
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 68) === true, 'row 68 true after');

const SAVE = `select public.save_push_subscription($1, $2, $3, $4, $5) as ok`;
const b = await as(db, U.B, SAVE, [IOS, null, null, 'ios', 'iPhone']);
const rows = (await db.query(`select user_id, platform, user_agent from public.push_subscriptions where endpoint = $1`, [IOS])).rows;
ok(!b.err && rows.length === 1 && rows[0].user_id === U.B && rows[0].platform === 'ios', 'the function saves it for B and takes it off A: ' + (b.err || JSON.stringify(rows)));
const again = await as(db, U.B, SAVE, [IOS, null, null, 'ios', 'iPhone 2']);
ok(!again.err && (await db.query(`select count(*)::int n from public.push_subscriptions`)).rows[0].n === 1, 'saving again changes nothing but the details');
const web = await as(db, U.A, SAVE, [WEB, 'pk', 'ak', 'web', 'Chrome']);
ok(!web.err, 'a browser saves with its keys: ' + (web.err || 'ok'));
const nokeys = await as(db, U.A, SAVE, ['https://fcm.googleapis.com/fcm/send/zzz', null, null, 'web', 'Chrome']);
ok(nokeys.err && /push_keys_missing/.test(nokeys.err), 'a browser row without keys is refused');
const junk = await as(db, U.A, SAVE, ['https://evil.test/x', 'pk', 'ak', 'web', null]);
ok(junk.err && /push_endpoint_shape/.test(junk.err), 'the shape check still refuses a made-up address: ' + (junk.err || 'accepted'));
const anon = await as(db, null, SAVE, [IOS, null, null, 'ios', null]);
ok(anon.err && /permission denied/i.test(anon.err), 'anon can\'t call it: ' + (anon.err || 'it ran'));
const mine = (await db.query(`select user_id from public.push_subscriptions where endpoint = $1`, [WEB])).rows[0];
ok(mine && mine.user_id === U.A, 'the row is the caller\'s (from the token, never an argument)');
done();
