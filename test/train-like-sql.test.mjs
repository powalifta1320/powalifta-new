// sql/migration-train-like-2026-12-10.sql in PGlite (STATUS-check row 101, TLX-01): featured lifters, platform
// listings and the lifter's share, on the REAL grant set-up (migration-security-2026-10-20.sql's column-by-column
// SELECT on marketplace_programs, run from the file itself). It runs twice; row 101 says false before and true after;
// the shop (anon, signed in) reads a published lifter's public columns and never the agreement or the share; only an
// admin writes lifters and reads the private columns (through admin_featured_lifters / admin_listing_shares); a coach
// can't make a platform listing; a platform listing can't go on sale without a published lifter, an agreement on file
// and a share; taking the lifter off (or the agreement tick) takes the listing off sale; the photo bucket is public,
// 2 MB, admin-written; the two-factor policy is on the new table; sales carry the lifter's payout.
// Needs PGlite: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/train-like-sql.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { needPGlite } from './need.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PGlite = await needPGlite('train-like-sql');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const FILE = fs.readFileSync(path.join(ROOT, 'sql/migration-train-like-2026-12-10.sql'), 'utf8');
const STATUS = fs.readFileSync(path.join(ROOT, 'sql/STATUS-check.sql'), 'utf8');
const SEC = fs.readFileSync(path.join(ROOT, 'sql/migration-security-2026-10-20.sql'), 'utf8');
const COLGRANT = /do \$\$\s*declare cols text;[\s\S]*?end \$\$;/.exec(SEC);
if (!COLGRANT) { console.log('FAIL the 20 Oct column grant block was not found'); process.exit(1); }

const COACH = '0000000c-0000-4000-8000-000000000003', ADMIN = '000000ad-0000-4000-8000-000000000005', BUYER = '0000000b-0000-4000-8000-000000000002';
const MP = '00000aaa-0000-4000-8000-000000000001', L1 = '00000111-0000-4000-8000-000000000001';

const SETUP = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif((select auth.jwt()) ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, user_type text, is_admin boolean not null default false);
  create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select p.is_admin from public.profiles p where p.id = (select auth.uid())), false) $$;
  create function public.powa_mfa_ok() returns boolean language sql stable as $$ select true $$;
  insert into public.profiles values ('${COACH}', 'coach', false), ('${ADMIN}', 'coach', true), ('${BUYER}', 'athlete', false);
  -- marketplace_programs and program_sales as migration-marketplace*.sql left them (the columns this file sits beside)
  create table public.marketplace_programs (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id),
    title text not null, description text, tier text not null default 'block', price_cents int not null check (price_cents > 0),
    week_count int default 0, status text not null default 'pending_review' check (status in ('pending_review', 'published', 'unpublished', 'rejected')),
    ls_product_id text, ls_variant_id text, ls_checkout_url text, program_payload jsonb not null default '{}'::jsonb, sold_count int not null default 0,
    category text, reference_1rms jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  alter table public.marketplace_programs enable row level security;
  create policy marketplace_programs_select on public.marketplace_programs for select using (status = 'published' or coach_id = (select auth.uid()) or (select public.is_admin()));
  create policy mp_coach_insert on public.marketplace_programs for insert with check (coach_id = (select auth.uid()) or (select public.is_admin()));
  create policy mp_coach_update_own on public.marketplace_programs for update using (coach_id = (select auth.uid()) or (select public.is_admin()))
    with check (coach_id = (select auth.uid()) or (select public.is_admin()));
  create table public.program_sales (id uuid primary key default gen_random_uuid(), marketplace_program_id uuid not null references public.marketplace_programs(id),
    buyer_id uuid not null, coach_id uuid not null, amount_cents int not null, platform_fee_cents int not null, coach_payout_cents int not null,
    payout_status text not null default 'pending', paid_at timestamptz, ls_order_id text unique, ls_event_id text unique, created_at timestamptz not null default now());
  insert into public.marketplace_programs (id, coach_id, title, price_cents, status) values ('${MP}', '${COACH}', 'Peaking block', 7900, 'published');
  -- Storage as Supabase has it (the columns this file touches)
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects to anon, authenticated, service_role;
` + COLGRANT[0];

async function fresh() { const db = new PGlite(); await db.exec(SETUP); return db; }
const statusRow = async (db, n) => {
  const m = new RegExp('\\(' + n + ',\\s*\'[^\']*(?:\'\'[^\']*)*\',\\s*([\\s\\S]*?)\\)\\s*(?=,\\s*\\(\\d+,|\\n\\))').exec(STATUS);
  if (!m) return 'missing';
  return (await db.query('select (' + m[1] + ') as applied')).rows[0].applied;
};
const run = async (db, sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };
const as = async (db, who, q, p) => {
  const id = who && who !== 'service' ? who : null;
  const role = who === 'service' ? 'service_role' : id ? 'authenticated' : 'anon';
  const claims = id ? JSON.stringify({ sub: id, role: 'authenticated' }) : who === 'service' ? JSON.stringify({ role: 'service_role' }) : '';
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${role}`);
  try { const r = await db.query(q, p || []); return { rows: r.rows, n: r.affectedRows }; }
  catch (e) { return { err: e.message }; }
  finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); }
};

const db = await fresh();
ok(await statusRow(db, 101) === false, 'row 101 says false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 101) === true, 'row 101 says true after');
ok(await statusRow(db, 100) === false, 'it does not need row 100');

// Lifters: only an admin writes; the admin's write asks for nothing back (the app's way)
const INS = `insert into public.featured_lifters (id, slug, name, headline, bio, best_squat, best_total, agreement_on_file, agreement_date, agreement_note, share_pct, is_published)
  values ('${L1}', 'mara-quill', 'Mara Quill', 'Demo lifter · 76 kg', 'Made up for the test.', 210, 560, true, '2026-12-01', 'Signed PDF in the drive', 30, true)`;
let x = await as(db, COACH, INS);
ok(x.err && /row-level security/.test(x.err), 'a coach cannot add a lifter: ' + JSON.stringify(x));
x = await as(db, null, INS);
ok(x.err, 'anon cannot add a lifter: ' + JSON.stringify(x));
x = await as(db, ADMIN, INS);
ok(!x.err && x.n === 1, 'the admin adds a lifter: ' + JSON.stringify(x));
x = await as(db, ADMIN, `insert into public.featured_lifters (slug, name) values ('Bad Slug!', 'X')`);
ok(x.err && /check/.test(x.err), 'a slug must be lower-case words and dashes: ' + JSON.stringify(x));
x = await as(db, ADMIN, `insert into public.featured_lifters (slug, name, social_url) values ('ok-slug', 'X', 'javascript:alert(1)')`);
ok(x.err && /check/.test(x.err), 'a social link must be https: ' + JSON.stringify(x));

// The public sees the public columns of a published lifter, never the agreement or the share
const PUB = `select id, slug, name, photo_path, headline, bio, best_squat, best_bench, best_deadlift, best_total, bests_unit, social_url, is_published from public.featured_lifters`;
for (const who of [null, BUYER, COACH]) {
  const q = await as(db, who, PUB);
  ok(!q.err && q.rows.length === 1 && q.rows[0].name === 'Mara Quill', (who || 'anon') + ' reads the published lifter: ' + JSON.stringify(q));
  for (const col of ['agreement_on_file', 'agreement_date', 'agreement_note', 'share_pct']) {
    const p = await as(db, who, `select ${col} from public.featured_lifters`);
    ok(p.err && /permission denied/.test(p.err), (who || 'anon') + ' cannot read ' + col + ': ' + JSON.stringify(p));
  }
  const s = await as(db, who, `select * from public.featured_lifters`);
  ok(s.err && /permission denied/.test(s.err), (who || 'anon') + ' select * is refused (no private column leaks through it)');
  const a = await as(db, who, `select * from public.admin_featured_lifters()`);
  ok(a.err, (who || 'anon') + ' cannot call admin_featured_lifters: ' + JSON.stringify(a));
}
x = await as(db, ADMIN, `select slug, agreement_on_file, share_pct from public.admin_featured_lifters()`);
ok(!x.err && x.rows.length === 1 && x.rows[0].agreement_on_file === true && Number(x.rows[0].share_pct) === 30, 'the admin reads the private columns: ' + JSON.stringify(x));
x = await as(db, ADMIN, `insert into public.featured_lifters (slug, name, is_published, agreement_on_file) values ('no-deal', 'No Deal', true, false)`);
ok(x.err && /featured_lifters_published_needs_agreement/.test(x.err), 'a lifter goes on the website only with their agreement on file: ' + JSON.stringify(x));
await as(db, ADMIN, `insert into public.featured_lifters (slug, name, is_published) values ('hidden-one', 'Hidden One', false)`);
x = await as(db, null, `select slug from public.featured_lifters`);
ok(!x.err && x.rows.length === 1, 'an unpublished lifter is not public: ' + JSON.stringify(x));

// Listings: a coach can't make a platform listing or turn theirs into one
x = await as(db, COACH, `insert into public.marketplace_programs (coach_id, title, price_cents, seller, featured_lifter_id) values ('${COACH}', 'Mine', 5000, 'platform', '${L1}')`);
ok(x.err && /admin/.test(x.err), 'a coach cannot sell under a lifter: ' + JSON.stringify(x));
x = await as(db, COACH, `update public.marketplace_programs set seller = 'platform', featured_lifter_id = '${L1}' where id = '${MP}'`);
ok(x.err && /admin/.test(x.err), 'a coach cannot turn their listing into one: ' + JSON.stringify(x));
x = await as(db, COACH, `insert into public.marketplace_programs (coach_id, title, price_cents) values ('${COACH}', 'Plain', 5000)`);
ok(!x.err, 'a coach still lists as before: ' + JSON.stringify(x));
x = await as(db, COACH, `update public.marketplace_programs set title = 'Peaking block v2' where id = '${MP}'`);
ok(!x.err && x.n === 1, 'and edits the words: ' + JSON.stringify(x));
x = await as(db, ADMIN, `insert into public.marketplace_programs (coach_id, title, price_cents, seller) values ('${ADMIN}', 'No lifter', 5000, 'platform')`);
ok(x.err && /check/.test(x.err), 'a platform listing needs a lifter: ' + JSON.stringify(x));

// The admin's platform listing: not on sale until the lifter is published, the agreement is on file and a share is set
const PL = '00000aaa-0000-4000-8000-000000000002';
x = await as(db, ADMIN, `insert into public.marketplace_programs (id, coach_id, title, price_cents, seller, featured_lifter_id, status)
  values ('${PL}', '${ADMIN}', 'Train like Mara', 4900, 'platform', '${L1}', 'pending_review')`);
ok(!x.err, 'the admin makes a platform listing (in review): ' + JSON.stringify(x));
x = await as(db, ADMIN, `update public.marketplace_programs set status = 'published' where id = '${PL}'`);
ok(x.err && /share/.test(x.err), 'no share, no sale: ' + JSON.stringify(x));
x = await as(db, ADMIN, `update public.marketplace_programs set status = 'published', lifter_share_pct = 20 where id = '${PL}'`);
ok(!x.err && x.n === 1, 'with all three it goes on sale: ' + JSON.stringify(x));
x = await as(db, ADMIN, `update public.marketplace_programs set lifter_share_pct = 120 where id = '${PL}'`);
ok(x.err && /check/.test(x.err), 'a share is 0 to 100: ' + JSON.stringify(x));
x = await as(db, 'service', `update public.marketplace_programs set sold_count = sold_count + 1 where id = '${PL}'`);
ok(!x.err && x.n === 1, 'the webhook still counts a sale: ' + JSON.stringify(x));

// The shop reads seller and lifter, not the share; the admin reads the share through its function
const READ = `select id, title, seller, featured_lifter_id from public.marketplace_programs where id = '${PL}'`;
for (const who of [null, BUYER]) {
  const q = await as(db, who, READ);
  ok(!q.err && q.rows.length === 1 && q.rows[0].seller === 'platform' && q.rows[0].featured_lifter_id === L1, (who || 'anon') + ' reads seller and lifter: ' + JSON.stringify(q));
  const s = await as(db, who, `select lifter_share_pct from public.marketplace_programs where id = '${PL}'`);
  ok(s.err && /permission denied/.test(s.err), (who || 'anon') + ' cannot read the share: ' + JSON.stringify(s));
  const pl = await as(db, who, `select program_payload from public.marketplace_programs where id = '${PL}'`);
  ok(pl.err && /permission denied/.test(pl.err), (who || 'anon') + ' still cannot read the payload');
}
x = await as(db, ADMIN, `select * from public.admin_listing_shares()`);
ok(!x.err && x.rows.length === 1 && Number(x.rows[0].lifter_share_pct) === 20, 'the admin reads the share: ' + JSON.stringify(x));
x = await as(db, COACH, `select * from public.admin_listing_shares()`);
ok(x.err && /Admins only/.test(x.err), 'a coach cannot: ' + JSON.stringify(x));

// The agreement tick can't come off a lifter on the website; taking the lifter off (or both) takes the listing off sale
x = await as(db, ADMIN, `update public.featured_lifters set agreement_on_file = false where id = '${L1}'`);
ok(x.err && /needs_agreement/.test(x.err), 'the agreement cannot come off while the lifter is on the website: ' + JSON.stringify(x));
await as(db, ADMIN, `update public.featured_lifters set is_published = false where id = '${L1}'`);
let st = (await db.query(`select status from public.marketplace_programs where id = '${PL}'`)).rows[0].status;
ok(st === 'unpublished', 'lifter unpublished: the listing is off sale (' + st + ')');
x = await as(db, ADMIN, `update public.marketplace_programs set status = 'published' where id = '${PL}'`);
ok(x.err && /Publish the lifter/.test(x.err), 'and cannot go back on sale while the lifter is off: ' + JSON.stringify(x));
await as(db, ADMIN, `update public.featured_lifters set agreement_on_file = false where id = '${L1}'`);
x = await as(db, ADMIN, `update public.marketplace_programs set status = 'published' where id = '${PL}'`);
ok(x.err && /agreement/.test(x.err), 'no agreement, no sale: ' + JSON.stringify(x));
await as(db, ADMIN, `update public.featured_lifters set agreement_on_file = true, is_published = true where id = '${L1}'`);
await as(db, ADMIN, `update public.marketplace_programs set status = 'published' where id = '${PL}'`);
await as(db, ADMIN, `update public.featured_lifters set agreement_on_file = false, is_published = false where id = '${L1}'`);
st = (await db.query(`select status from public.marketplace_programs where id = '${PL}'`)).rows[0].status;
ok(st === 'unpublished', 'agreement and lifter off together: the listing is off sale (' + st + ')');
x = await as(db, ADMIN, `delete from public.featured_lifters where id = '${L1}'`);
ok(x.err && /foreign key|violates/.test(x.err), 'a lifter with listings cannot be deleted: ' + JSON.stringify(x));

// Sales carry the lifter's payout; a coach sale is as before
x = await as(db, 'service', `insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, seller, featured_lifter_id, lifter_payout_cents, ls_event_id)
  values ('${PL}', '${BUYER}', '${ADMIN}', 4900, 3920, 0, 'platform', '${L1}', 980, 'e1')`);
ok(!x.err, 'a platform sale: ' + JSON.stringify(x));
x = await as(db, 'service', `insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, ls_event_id)
  values ('${MP}', '${BUYER}', '${COACH}', 7900, 1580, 6320, 'e2')`);
ok(!x.err, 'a coach sale, as before: ' + JSON.stringify(x));
const sale = (await db.query(`select seller, lifter_payout_cents from public.program_sales where ls_event_id = 'e2'`)).rows[0];
ok(sale.seller === 'coach' && sale.lifter_payout_cents === 0, 'defaults: coach, 0');
x = await as(db, 'service', `insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, seller, ls_event_id)
  values ('${MP}', '${BUYER}', '${COACH}', 1, 1, 0, 'someone', 'e3')`);
ok(x.err && /check/.test(x.err), 'seller is coach or platform');

// The bucket and its rules; the two-factor policy
const b = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'lifter-photos'`)).rows[0];
ok(b && b.public === true && Number(b.file_size_limit) === 2097152 && b.allowed_mime_types.length === 3, 'the photo bucket: ' + JSON.stringify(b));
x = await as(db, COACH, `insert into storage.objects (bucket_id, name) values ('lifter-photos', 'x/photo.jpg')`);
ok(x.err && /row-level security/.test(x.err), 'a coach cannot upload a lifter photo: ' + JSON.stringify(x));
x = await as(db, ADMIN, `insert into storage.objects (bucket_id, name) values ('lifter-photos', 'x/photo.jpg')`);
ok(!x.err, 'the admin can: ' + JSON.stringify(x));
x = await as(db, null, `select name from storage.objects where bucket_id = 'lifter-photos'`);
ok(!x.err && x.rows.length === 1, 'anyone reads it: ' + JSON.stringify(x));
const mfa = (await db.query(`select count(*)::int n from pg_policies where tablename = 'featured_lifters' and policyname = 'powa_mfa_aal2' and permissive = 'RESTRICTIVE'`)).rows[0].n;
ok(mfa === 1, 'the two-factor policy is on featured_lifters');
const priv = (await db.query(`select has_function_privilege('authenticated', 'public.mp_guard_platform_listing()', 'execute') a,
  has_function_privilege('anon', 'public.admin_featured_lifters()', 'execute') b`)).rows[0];
ok(priv.a === false && priv.b === false, 'nobody calls the triggers directly; anon not the admin read');
await db.close();

// Without its grant line the shop's read fails and row 101 says false (proves the check bites)
{
  const db2 = await fresh();
  await db2.exec(FILE.replace(/^grant select \(seller, featured_lifter_id\) on public\.marketplace_programs to anon, authenticated;$/m, ''));
  const q = await as(db2, null, `select seller from public.marketplace_programs`);
  ok(q.err && /permission denied/.test(q.err), 'without the grant line anon is refused: ' + JSON.stringify(q));
  ok(await statusRow(db2, 101) === false, 'and row 101 says false');
  await db2.close();
}
// The security migration re-run after this one used to grant every column but the payload (row 101 then said false).
// REV-S05 (review 10 Dec): it now grants the public columns by name, so a re-run keeps the share private.
{
  const db3 = await fresh();
  await db3.exec(FILE);
  await db3.exec(COLGRANT[0]);
  ok(await statusRow(db3, 101) === true, 'a later re-run of the 20 Oct grant block keeps row 101 true (REV-S05)');
  await db3.close();
}

console.log('train-like-sql: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
