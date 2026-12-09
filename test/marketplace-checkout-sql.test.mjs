// sql/migration-marketplace-checkout-check-2026-12-09.sql in PGlite (STATUS-check row 100, 9 Dec audit PAY-08): the two
// columns a listing's checkout check needs, the price check, and the guard that only an admin or the service role sets
// them. It runs twice (also on a table that already has rows); row 100 says false before and true after; a coach can't
// mark their own listing as checked (insert or update) but can still edit its words; an admin and the service role can.
// Needs PGlite (not a repo dependency): PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/marketplace-checkout-sql.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { needPGlite } from './need.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PGlite = await needPGlite('marketplace-checkout-sql');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const FILE = fs.readFileSync(path.join(ROOT, 'sql/migration-marketplace-checkout-check-2026-12-09.sql'), 'utf8');
const STATUS = fs.readFileSync(path.join(ROOT, 'sql/STATUS-check.sql'), 'utf8');
const COACH = '0000000c-0000-4000-8000-000000000003', ADMIN = '000000ad-0000-4000-8000-000000000005', MP = '00000aaa-0000-4000-8000-000000000001';

// migration-security-2026-10-20.sql part 1, as it runs on the live database: the table-wide SELECT taken away from
// anon and authenticated and given back column by column (every column but program_payload, as the table stood).
const SEC = fs.readFileSync(path.join(ROOT, 'sql/migration-security-2026-10-20.sql'), 'utf8');
const COLGRANT = /do \$\$\s*declare cols text;[\s\S]*?end \$\$;/.exec(SEC);
if (!COLGRANT || !/grant select \(%s\) on public\.marketplace_programs/.test(COLGRANT[0])) { console.log('FAIL the 20 Oct column grant block was not found'); process.exit(1); }
const GRANT_LINE = /^grant select \(ls_test_mode, ls_price_cents\) on public\.marketplace_programs to anon, authenticated;$/m;
ok(GRANT_LINE.test(FILE), 'the file grants SELECT on its two new columns');

const SETUP = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif((select auth.jwt()) ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, user_type text, is_admin boolean not null default false);
  create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select p.is_admin from public.profiles p where p.id = (select auth.uid())), false) $$;
  insert into public.profiles values ('${COACH}', 'coach', false), ('${ADMIN}', 'coach', true);
  -- the live table as migration-marketplace.sql made it (the columns this file touches and the ones it sits beside)
  create table public.marketplace_programs (id uuid primary key default gen_random_uuid(), coach_id uuid not null, title text not null,
    price_cents int not null check (price_cents > 0), status text not null default 'pending_review', ls_checkout_url text,
    program_payload jsonb);
  grant all on public.marketplace_programs to anon, authenticated, service_role;
  insert into public.marketplace_programs (id, coach_id, title, price_cents, status, ls_checkout_url)
    values ('${MP}', '${COACH}', 'Peaking block', 7900, 'published', 'https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7');
` + COLGRANT[0];
const db = new PGlite();
await db.exec(SETUP);
const statusRow = async (n) => {
  const m = new RegExp('\\(' + n + ',\\s*\'[^\']*(?:\'\'[^\']*)*\',\\s*([\\s\\S]*?)\\)\\s*(?=,\\s*\\(\\d+,|\\n\\))').exec(STATUS);
  if (!m) return 'missing';
  return (await db.query('select (' + m[1] + ') as applied')).rows[0].applied;
};
const run = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const as = async (who, q, p) => {
  const id = who && who !== 'service' ? who : null;
  const role = who === 'service' ? 'service_role' : id ? 'authenticated' : 'anon';
  const claims = id ? JSON.stringify({ sub: id, role: 'authenticated' }) : who === 'service' ? JSON.stringify({ role: 'service_role' }) : '';
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${role}`);
  try { const r = await db.query(q, p || []); return { rows: r.rows, n: r.affectedRows }; }
  catch (e) { return { err: e.message }; }
  finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); }
};
const row = async () => (await db.query(`select ls_test_mode, ls_price_cents, title from public.marketplace_programs where id = '${MP}'`)).rows[0];

ok(await statusRow(100) === false, 'row 100 says false before');
const r1 = await run(FILE), r2 = await run(FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(100) === true, 'row 100 says true after');
// the shop (anon and signed in) and the admin list read the two new columns; the payload stays closed
const READ = `select id, title, price_cents, ls_checkout_url, ls_test_mode, ls_price_cents from public.marketplace_programs where id = '${MP}'`;
for (const who of [null, COACH, ADMIN]) {
  const q = await as(who, READ);
  ok(!q.err && q.rows.length === 1, (who || 'anon') + ' reads ls_test_mode / ls_price_cents: ' + JSON.stringify(q));
  const pl = await as(who, `select program_payload from public.marketplace_programs where id = '${MP}'`);
  ok(pl.err && /permission denied/.test(pl.err), (who || 'anon') + ' still cannot read program_payload: ' + JSON.stringify(pl));
}
let r = await row();
ok(r.ls_test_mode === null && r.ls_price_cents === null, 'the existing listing starts unchecked (so it is not sold on powalifta.com)');

// a coach can't mark their own listing checked, or change the check
let x = await as(COACH, `update public.marketplace_programs set ls_test_mode = false, ls_price_cents = 7900 where id = '${MP}'`);
ok(x.err && /admin/.test(x.err), 'coach update refused: ' + JSON.stringify(x));
x = await as(COACH, `insert into public.marketplace_programs (coach_id, title, price_cents, ls_test_mode) values ('${COACH}', 'Mine', 5000, false)`);
ok(x.err && /admin/.test(x.err), 'coach insert with the check refused: ' + JSON.stringify(x));
x = await as(COACH, `update public.marketplace_programs set title = 'Peaking block v2' where id = '${MP}'`);
ok(!x.err && x.n === 1, 'the coach can still edit the words: ' + JSON.stringify(x));
x = await as(COACH, `insert into public.marketplace_programs (coach_id, title, price_cents) values ('${COACH}', 'Plain', 5000)`);
ok(!x.err, 'a plain new listing still goes in: ' + JSON.stringify(x));

// the admin and the service role can
x = await as(ADMIN, `update public.marketplace_programs set ls_test_mode = true, ls_price_cents = 7999 where id = '${MP}'`);
ok(!x.err && x.n === 1, 'admin records the audit\'s test checkout: ' + JSON.stringify(x));
r = await row(); ok(r.ls_test_mode === true && r.ls_price_cents === 7999, 'saved');
x = await as('service', `update public.marketplace_programs set ls_test_mode = false, ls_price_cents = 7900 where id = '${MP}'`);
ok(!x.err && x.n === 1, 'service role: ' + JSON.stringify(x));
x = await as(ADMIN, `update public.marketplace_programs set ls_price_cents = 0 where id = '${MP}'`);
ok(x.err && /check/.test(x.err), 'a price of 0 is refused: ' + JSON.stringify(x));
x = await as(ADMIN, `update public.marketplace_programs set ls_price_cents = null, ls_test_mode = null where id = '${MP}'`);
ok(!x.err, 'back to unchecked: ' + JSON.stringify(x));
const priv = (await db.query(`select has_function_privilege('authenticated', 'public.mp_guard_checkout_check()', 'execute') a`)).rows[0];
ok(priv.a === false, 'nobody calls the guard directly');

// the same file without its grant line leaves both columns unreadable (the fault this line fixes; proves the check bites)
{
  const db2 = new PGlite();
  await db2.exec(SETUP);
  await db2.exec(FILE.replace(GRANT_LINE, ''));
  await db2.exec(`set role anon`);
  let e = null; try { await db2.query(READ); } catch (x) { e = x.message; }
  await db2.exec('reset role');
  ok(e && /permission denied/.test(e), 'without the grant line anon is refused: ' + e);
  const st = (await db2.query(`select count(*)::int n from information_schema.column_privileges where table_schema = 'public' and table_name = 'marketplace_programs'
    and column_name in ('ls_test_mode', 'ls_price_cents') and grantee in ('anon', 'authenticated') and privilege_type = 'SELECT'`)).rows[0].n;
  ok(st === 0, 'and row 100 would say false (column grants: ' + st + ')');
  await db2.close();
}

console.log('marketplace-checkout-sql: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
