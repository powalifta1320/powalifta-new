// sql/migration-apple-sandbox-grants-2026-12-13.sql (D8) in PGlite: idempotent; only admins read; nobody signed in
// writes; anon reads nothing; STATUS row 111 false before, true after.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/apple-sandbox-sql.test.mjs
import { world, as, read, U, run, statusRow, counter } from './sql-world.mjs';
const { ok, done } = counter('apple-sandbox-sql');
const db = await world('alter table public.profiles add column apple_original_transaction_id text;');
ok(await statusRow(db, 111) === false, 'row 111 false before');
const SQL = read('sql/migration-apple-sandbox-grants-2026-12-13.sql');
ok((await run(db, SQL)) === null, 'runs');
ok((await run(db, SQL)) === null, 'runs twice');
ok(await statusRow(db, 111) === true, 'row 111 true after');
await db.exec(`insert into public.apple_sandbox_grants (original_transaction_id, user_id, product_id) values ('2000000900', '${U.C}', 'com.powalifta.app.coach.pro')`);
ok((await as(db, U.ADMIN, 'select * from public.apple_sandbox_grants')).rows?.length === 1, 'the admin reads it');
ok((await as(db, U.C, 'select * from public.apple_sandbox_grants')).rows?.length === 0, 'the coach it is about reads nothing');
ok(/permission denied/.test((await as(db, null, 'select * from public.apple_sandbox_grants')).err || ''), 'anon: permission denied');
const ins = await as(db, U.C, `insert into public.apple_sandbox_grants (original_transaction_id, user_id, product_id) values ('x', '${U.C}', 'p')`);
ok(/permission denied/.test(ins.err || ''), 'a signed-in user cannot write: ' + JSON.stringify(ins));
const insA = await as(db, U.ADMIN, `insert into public.apple_sandbox_grants (original_transaction_id, user_id, product_id) values ('y', '${U.C}', 'p')`);
ok(/permission denied/.test(insA.err || ''), 'not even the admin writes (only the service role)');
ok((await as(db, 'service', `insert into public.apple_sandbox_grants (original_transaction_id, user_id, product_id) values ('z', '${U.C}', 'p')`)).err === undefined, 'the service role writes');
done();
