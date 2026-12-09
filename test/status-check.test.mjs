// sql/STATUS-check.sql (audit 9 Dec PROD-23 / TRUTH-35): every sql/migration-*.sql file has a row, row numbers are
// unique and in order, and (with PGLITE set) the whole read-only query runs on a bare Supabase-shaped database and
// answers false for the rows of 9 Dec, as it should before they are applied.
// Run: node test/status-check.test.mjs   (the PGlite part: PGLITE=/path/to/@electric-sql/pglite/dist/index.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read } from './sql-world.mjs';
import { maybePGlite, exitFor } from './need.mjs';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const STATUS = read('sql/STATUS-check.sql');
const files = fs.readdirSync(path.join(ROOT, 'sql')).filter((f) => /^migration-.*\.sql$/.test(f));
const missing = files.filter((f) => !STATUS.includes("'" + f));
ok(missing.length === 0, 'every migration file has a row: missing ' + JSON.stringify(missing));
const nums = [...STATUS.matchAll(/^\s*\((\d+),\s*'/gm)].map((m) => Number(m[1]));
ok(nums.length >= files.length && nums.every((n, i) => n === i + 1), 'rows numbered 1..' + nums.length + ' with no gap or repeat');

if (await maybePGlite('status-check', 'the PGlite part (the whole query on a bare database)')) {
  const { world } = await import('./sql-world.mjs');
  const db = await world(`create schema storage; create table storage.buckets (id text primary key, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid); create table public.email_preferences (user_id uuid);`);
  let rows = null, err = null;
  try { rows = (await db.query(STATUS.replace(/;\s*$/, ''))).rows; } catch (e) { err = e.message; }
  ok(rows && rows.length === nums.length, 'the whole check runs on a bare database: ' + (err || rows.length + ' rows'));
  ok(rows && rows.filter((r) => r.n >= 67 && r.n <= 72).every((r) => r.applied === false), 'the 9 Dec rows say false before they run (73 is true on a database with nothing to index)');
}
console.log(`\nstatus-check: ${pass} passed, ${fail} failed`);
process.exit(exitFor(fail));
