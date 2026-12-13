// sql/unpublish-test-listing-2026-12-13.sql (D3, one-off) in PGlite: unpublishes only the listing on the test
// checkout, cancels only its two test sales (and marks them tests), lowers sold_count by them, touches nothing else,
// does nothing on a second run, and refuses (changing nothing) with two such listings or three such sales.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/unpublish-test-listing-sql.test.mjs
import { world, read, run, U, counter } from './sql-world.mjs';
const { ok, done } = counter('unpublish-test-listing-sql');
const SQL = read('sql/unpublish-test-listing-2026-12-13.sql');
const TEST_URL = 'https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7-1111-2222-3333-444455556666';
const SCHEMA = `
  create table public.marketplace_programs (id uuid primary key default gen_random_uuid(), coach_id uuid, title text, status text not null,
    price_cents int, sold_count int default 0, ls_checkout_url text, ls_test_mode boolean);
  create table public.program_sales (id uuid primary key default gen_random_uuid(), marketplace_program_id uuid, buyer_id uuid,
    amount_cents int, payout_status text not null default 'pending', paid_at timestamptz, ls_order_id text, test_mode boolean not null default false,
    created_at timestamptz not null default now());`;
async function fresh(extra) {
  const db = await world(SCHEMA);
  await db.exec(`
    insert into public.marketplace_programs (id, title, status, price_cents, sold_count, ls_checkout_url) values
      ('00000000-0000-4000-8000-0000000000e1', 'Test block', 'published', 7900, 2, '${TEST_URL}'),
      ('00000000-0000-4000-8000-0000000000e2', 'Real block', 'published', 4900, 5, 'https://powalifta.lemonsqueezy.com/checkout/buy/aaaa'),
      ('00000000-0000-4000-8000-0000000000e3', 'Draft', 'pending_review', 2900, 0, null);
    insert into public.program_sales (marketplace_program_id, buyer_id, amount_cents, payout_status, ls_order_id, created_at) values
      ('00000000-0000-4000-8000-0000000000e1', '${U.A}', 7999, 'pending', 'o-may', '2026-05-10'),
      ('00000000-0000-4000-8000-0000000000e1', '${U.B}', 7999, 'pending', 'o-jun', '2026-06-12'),
      ('00000000-0000-4000-8000-0000000000e2', '${U.A}', 4900, 'pending', 'o-real', '2026-06-01'),
      ('00000000-0000-4000-8000-0000000000e2', '${U.B}', 7999, 'pending', 'o-real2', '2026-06-02');`);
  if (extra) await db.exec(extra);
  return db;
}
const state = async (db) => ({
  mp: (await db.query('select title, status, sold_count from public.marketplace_programs order by title')).rows,
  ps: (await db.query('select ls_order_id, payout_status, test_mode from public.program_sales order by ls_order_id')).rows,
});
// STEP 0 alone is read-only and shows the three rows.
{
  const db = await fresh();
  const before = JSON.stringify(await state(db));
  const step0 = SQL.slice(SQL.indexOf('select \'listing\''), SQL.indexOf('-- STEPS 1-3'));
  const r = await db.query(step0.trim().replace(/;\s*$/, ''));
  ok(r.rows.length === 3 && r.rows.filter((x) => x.what === 'sale').length === 2, 'step 0 lists 1 listing + 2 sales: ' + r.rows.length);
  ok(JSON.stringify(await state(db)) === before, 'step 0 changes nothing');
}
{
  const db = await fresh();
  ok((await run(db, SQL)) === null, 'runs');
  const s = await state(db);
  const t = s.mp.find((m) => m.title === 'Test block'), real = s.mp.find((m) => m.title === 'Real block'), d = s.mp.find((m) => m.title === 'Draft');
  ok(t.status === 'unpublished' && t.sold_count === 0, 'the test listing unpublished, sold_count 2 -> 0: ' + JSON.stringify(t));
  ok(real.status === 'published' && real.sold_count === 5, 'the real listing untouched');
  ok(d.status === 'pending_review', 'the draft untouched');
  const by = Object.fromEntries(s.ps.map((p) => [p.ls_order_id, p]));
  ok(by['o-may'].payout_status === 'cancelled' && by['o-may'].test_mode === true, 'May test sale cancelled + marked test');
  ok(by['o-jun'].payout_status === 'cancelled' && by['o-jun'].test_mode === true, 'June test sale cancelled + marked test');
  ok(by['o-real'].payout_status === 'pending' && by['o-real'].test_mode === false, 'the real sale untouched');
  ok(by['o-real2'].payout_status === 'pending', 'a 7999 sale of ANOTHER listing untouched');
  const after = JSON.stringify(s);
  ok((await run(db, SQL)) === null, 'runs a second time');
  ok(JSON.stringify(await state(db)) === after, 'the second run changes nothing');
}
{
  const db = await fresh(`update public.marketplace_programs set ls_test_mode = true where title = 'Real block'`);
  const before = JSON.stringify(await state(db));
  const err = await run(db, SQL);
  ok(/Refused: 2 listings/.test(err || ''), 'two matching listings: refused: ' + err);
  ok(JSON.stringify(await state(db)) === before, 'refused = nothing changed');
}
{
  const db = await fresh(`insert into public.program_sales (marketplace_program_id, amount_cents, ls_order_id, created_at) values ('00000000-0000-4000-8000-0000000000e1', 7999, 'o-x', '2026-06-20')`);
  const before = JSON.stringify(await state(db));
  const err = await run(db, SQL);
  ok(/Refused: 3 sales/.test(err || ''), 'three matching sales: refused: ' + err);
  ok(JSON.stringify(await state(db)) === before, 'refused = nothing changed');
}
{
  // Already unpublished by hand, sales still pending: the sales are fixed, the status stays unpublished.
  const db = await fresh(`update public.marketplace_programs set status = 'unpublished' where title = 'Test block'`);
  ok((await run(db, SQL)) === null, 'runs on a hand-unpublished listing');
  const s = await state(db);
  ok(s.ps.filter((p) => p.payout_status === 'cancelled').length === 2, 'its two test sales cancelled');
}
{
  // A database before the 10 Dec migration (no program_sales.test_mode): still works.
  const db = await fresh('alter table public.program_sales drop column test_mode');
  ok((await run(db, SQL)) === null, 'runs without the test_mode column');
  ok((await db.query(`select count(*)::int n from public.program_sales where payout_status = 'cancelled'`)).rows[0].n === 2, 'two cancelled');
}
done();
