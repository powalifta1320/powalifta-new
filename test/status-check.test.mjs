// sql/STATUS-check.sql (audit 9 Dec PROD-23 / TRUTH-35): every sql/migration-*.sql file has a row, row numbers are
// unique and in order, and (with PGLITE set) the whole read-only query runs on a bare Supabase-shaped database and
// answers false for the rows of 9 Dec, as it should before they are applied.
// Run: node test/status-check.test.mjs   (the PGlite part: PGLITE=/path/to/@electric-sql/pglite/dist/index.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read } from './sql-world.mjs';
import { maybePGlite, exitFor } from './need.mjs';
// Row numbers held for a branch that has not merged yet (its migration will take that number). Delete an entry the
// moment its migration lands: the test fails if a reserved number is ALSO a row, so a stale entry cannot hide a repeat.
const RESERVED = [112];   // 112: held for a branch not merged into next on 14 Dec (feat/retention took 113 as briefed)
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const STATUS = read('sql/STATUS-check.sql');
const files = fs.readdirSync(path.join(ROOT, 'sql')).filter((f) => /^migration-.*\.sql$/.test(f));
const missing = files.filter((f) => !STATUS.includes("'" + f));
ok(missing.length === 0, 'every migration file has a row: missing ' + JSON.stringify(missing));
const nums = [...STATUS.matchAll(/^\s*\((\d+),\s*'/gm)].map((m) => Number(m[1]));
const present = RESERVED.filter((n) => nums.includes(n));
ok(present.length === 0, 'reserved row numbers are also present as rows (delete them from RESERVED): ' + JSON.stringify(present));
// The numbers expected, in order: 1, 2, 3 ... skipping each reserved one; the rows must be exactly that, none out of order or repeated.
const expected = []; for (let n = 1; expected.length < nums.length; n++) if (!RESERVED.includes(n)) expected.push(n);
ok(nums.length >= files.length && nums.every((n, i) => n === expected[i]), 'rows numbered 1..' + nums.length + (RESERVED.length ? ' (reserved ' + RESERVED.join(', ') + ' skipped)' : '') + ' with no gap or repeat, in order');

if (await maybePGlite('status-check', 'the PGlite part (the whole query on a bare database)')) {
  const { world } = await import('./sql-world.mjs');
  const db = await world(`create schema storage; create table storage.buckets (id text primary key, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid); create table public.email_preferences (user_id uuid);`);
  let rows = null, err = null;
  try { rows = (await db.query(STATUS.replace(/;\s*$/, ''))).rows; } catch (e) { err = e.message; }
  ok(rows && rows.length === nums.length, 'the whole check runs on a bare database: ' + (err || rows.length + ' rows'));
  ok(rows && rows.filter((r) => r.n >= 67 && r.n <= 72).every((r) => r.applied === false), 'the 9 Dec rows say false before they run (73 is true on a database with nothing to index)');
  // Row 78 (migration-coach-profile.sql) on the database as it is after migration-limits-2026-10-22.sql renamed the
  // avatars read policy (the live one has avatars_owner_read / _insert / _update / _delete): true, and false without it.
  const { statusRow } = await import('./sql-world.mjs');
  ok(await statusRow(db, 78) === false, 'row 78 false on a bare database');
  await db.exec(`alter table public.profiles add column if not exists country_code text; alter table storage.objects add column if not exists bucket_id text;
    alter table storage.objects enable row level security;
    create policy avatars_owner_insert on storage.objects for insert to authenticated with check (bucket_id = 'avatars');
    create policy avatars_owner_update on storage.objects for update to authenticated using (bucket_id = 'avatars');
    create policy avatars_owner_delete on storage.objects for delete to authenticated using (bucket_id = 'avatars');`);
  ok(await statusRow(db, 78) === false, 'row 78 false with no read policy');
  await db.exec(`create policy avatars_owner_read on storage.objects for select to authenticated using (bucket_id = 'avatars');`);
  ok(await statusRow(db, 78) === true, 'row 78 true on the live shape (avatars_owner_read, no avatars_public_read)');
}
console.log(`\nstatus-check: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));
