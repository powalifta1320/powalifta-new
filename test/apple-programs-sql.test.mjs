// sql/migration-apple-programs-2026-12-13.sql in PGlite (STATUS-check row 104): marketplace programs bought in the
// iPhone app with Apple in-app purchase. The database is built the way the live one is (the marketplace tables, the
// 20 Oct column-by-column SELECT grant run from its own file, the Train like and review-fixes files), then the new file
// runs twice. Checked on the REAL grants: the product id is public, the Apple ids and price are not; a coach can't link
// their listing to an App Store product, the admin can; the product id is unique and shaped like a program product;
// apple_program_sale_record is the service role's only, records a sale once per Apple transaction (sold_count once),
// refuses a listing off sale or another product, refuses shares that don't add up, never counts a Sandbox sale;
// apple_program_sale_refund voids it as order_refunded does (paid_at kept, sold_count back), once, and a reversal puts
// it back; re-running the older files after this one keeps the new grants.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/apple-programs-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('apple-programs-sql');

const FILE = read('sql/migration-apple-programs-2026-12-13.sql');
const SEC = read('sql/migration-security-2026-10-20.sql');
const COLGRANT = /do \$\$\s*declare cols text;[\s\S]*?end \$\$;/.exec(SEC)[0];
const COACH = U.C, ADMIN = U.ADMIN, BUYER = U.A, OTHER = U.B;
const MP = '00000aaa-0000-4000-8000-0000000000a1', MP2 = '00000aaa-0000-4000-8000-0000000000a2', PL = '00000aaa-0000-4000-8000-0000000000a3';
const L1 = '00000111-0000-4000-8000-000000000001';

const TABLES = `
  create function public.powa_mfa_ok() returns boolean language sql stable as $$ select true $$;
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
    payout_status text not null default 'pending' check (payout_status in ('pending', 'paid', 'cancelled')), paid_at timestamptz,
    ls_order_id text unique, ls_event_id text unique, created_at timestamptz not null default now());
  alter table public.program_sales enable row level security;
  create policy ps_buyer_read on public.program_sales for select using (buyer_id = (select auth.uid()));
  create policy ps_coach_read on public.program_sales for select using (coach_id = (select auth.uid()));
  create policy ps_admin_all on public.program_sales using ((select public.is_admin())) with check ((select public.is_admin()));
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now());
  alter table public.program_blocks enable row level security;
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects to anon, authenticated, service_role;
  insert into public.marketplace_programs (id, coach_id, title, price_cents, status) values
    ('${MP}', '${COACH}', 'Peaking block', 4999, 'published'), ('${MP2}', '${COACH}', 'Off-season base', 2999, 'unpublished');
  insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, ls_order_id, ls_event_id)
    values ('${MP}', '${OTHER}', '${COACH}', 4999, 1000, 3999, 'ls-1', 'ev-1'), ('${MP}', '${OTHER}', '${COACH}', 4999, 1000, 3999, null, 'manual-77-0000000b');
`;

const db = await world(TABLES);
ok(!(await run(db, COLGRANT)), 'the 20 Oct column grant runs');
ok(!(await run(db, read('sql/migration-train-like-2026-12-10.sql'))), 'the Train like file runs');
ok(!(await run(db, read('sql/migration-review-fixes-2026-12-10.sql'))), 'the review-fixes file runs');
ok(await statusRow(db, 104) === false, 'row 104 says false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'the file runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 104) === true, 'row 104 says true after');

// ---- the old rows: provider back-filled
let x = await db.query(`select ls_event_id, provider, store_fee_bps, store_fee_cents from public.program_sales order by ls_event_id`);
ok(x.rows.find(r => r.ls_event_id === 'ev-1').provider === 'lemonsqueezy' && x.rows.find(r => r.ls_event_id === 'manual-77-0000000b').provider === 'manual',
  'old sales: Lemon Squeezy, and the manual delivery says manual: ' + JSON.stringify(x.rows));
ok(x.rows.every(r => r.store_fee_bps === 0 && r.store_fee_cents === 0), 'old sales carry no store fee');

// ---- the product id: public read, admin-only write, unique, shaped
x = await as(db, ADMIN, `update public.marketplace_programs set apple_product_id = 'com.powalifta.app.program.peaking-block' where id = '${MP}'`);
ok(!x.err && x.n === 1, 'the admin links a listing to its App Store product: ' + (x.err || 'ok'));
for (const who of [null, BUYER]) {
  x = await as(db, who, `select id, apple_product_id from public.marketplace_programs where apple_product_id is not null`);
  ok(!x.err && x.rows.length === 1 && x.rows[0].apple_product_id === 'com.powalifta.app.program.peaking-block', (who || 'anon') + ' reads the product id: ' + (x.err || JSON.stringify(x.rows)));
}
x = await as(db, COACH, `update public.marketplace_programs set apple_product_id = 'com.powalifta.app.program.mine' where id = '${MP2}'`);
ok(x.err && /admin/.test(x.err), 'a coach cannot link their own listing to a product: ' + (x.err || 'accepted'));
x = await as(db, COACH, `update public.marketplace_programs set apple_product_id = null where id = '${MP}'`);
ok(x.err && /admin/.test(x.err), 'nor unlink one: ' + (x.err || 'accepted'));
x = await as(db, COACH, `insert into public.marketplace_programs (coach_id, title, price_cents, apple_product_id) values ('${COACH}', 'Sneaky', 999, 'com.powalifta.app.program.sneaky')`);
ok(x.err && /admin/.test(x.err), 'nor make a listing with one: ' + (x.err || 'accepted'));
x = await as(db, COACH, `update public.marketplace_programs set title = 'Peaking block II' where id = '${MP}'`);
ok(!x.err && x.n === 1, 'the coach still edits their words: ' + (x.err || 'ok'));
x = await as(db, ADMIN, `update public.marketplace_programs set apple_product_id = 'com.powalifta.app.program.peaking-block' where id = '${MP2}'`);
ok(x.err && /unique|duplicate/.test(x.err), 'one product sells one listing: ' + (x.err || 'accepted'));
for (const bad of ['com.powalifta.app.coach.pro', 'com.powalifta.app.program.', 'com.powalifta.app.program.Peaking', 'com.other.app.program.x', 'com.powalifta.app.program.a b']) {
  x = await as(db, ADMIN, `update public.marketplace_programs set apple_product_id = $1 where id = '${MP2}'`, [bad]);
  ok(x.err && /check/.test(x.err), 'not a program product id: "' + bad + '" ' + (x.err ? 'refused' : 'accepted'));
}
x = await as(db, 'service', `update public.marketplace_programs set apple_product_id = 'com.powalifta.app.program.off-season.v2' where id = '${MP2}'`);
ok(!x.err && x.n === 1, 'the service role may set one too (dots and dashes allowed): ' + (x.err || 'ok'));

// ---- recording a sale: the service role only, once per transaction
const sale = (o) => JSON.stringify(Object.assign({ buyer_id: BUYER, listing_id: MP, product_id: 'com.powalifta.app.program.peaking-block', transaction_id: '2000000111',
  original_transaction_id: '2000000111', environment: 'Production', currency: 'USD', price_milli: 49990, amount_cents: 4999, store_fee_bps: 3000,
  store_fee_cents: 1500, platform_fee_cents: 700, coach_payout_cents: 2799, lifter_payout_cents: 0 }, o || {}));
const REC = `select public.apple_program_sale_record($1::jsonb) as r`;
for (const who of [null, BUYER, COACH, ADMIN]) {
  x = await as(db, who, REC, [sale()]);
  ok(x.err && /permission denied/.test(x.err), (who || 'anon') + ' cannot record a sale: ' + (x.err || 'accepted'));
  x = await as(db, who, `select public.apple_program_sale_refund('2000000111') as r`);
  ok(x.err && /permission denied/.test(x.err), (who || 'anon') + ' cannot refund one: ' + (x.err || 'accepted'));
}
const sold = async (id) => (await db.query(`select sold_count from public.marketplace_programs where id = $1`, [id])).rows[0].sold_count;
const before = await sold(MP);
x = await as(db, 'service', REC, [sale()]);
ok(!x.err && x.rows[0].r.status === 'recorded' && x.rows[0].r.sale_id, 'the service role records the sale: ' + (x.err || JSON.stringify(x.rows[0].r)));
const saleId = x.rows && x.rows[0].r.sale_id;
ok(await sold(MP) === before + 1, 'sold_count up by one');
x = await as(db, 'service', REC, [sale()]);
ok(!x.err && x.rows[0].r.status === 'duplicate' && x.rows[0].r.sale_id === saleId && x.rows[0].r.cancelled === false, 'the same transaction again: duplicate, the same sale: ' + (x.err || JSON.stringify(x.rows[0].r)));
ok(await sold(MP) === before + 1, 'sold_count not raised twice');
x = await db.query(`select provider, coach_id, seller, store_fee_bps, store_fee_cents, platform_fee_cents, coach_payout_cents, lifter_payout_cents, amount_cents,
  apple_environment, apple_currency, apple_price_milli, test_mode, payout_status from public.program_sales where id = $1`, [saleId]);
const row = x.rows[0];
ok(row.provider === 'apple' && row.coach_id === COACH && row.seller === 'coach' && row.store_fee_bps === 3000 && row.store_fee_cents === 1500 &&
  row.store_fee_cents + row.platform_fee_cents + row.coach_payout_cents + row.lifter_payout_cents === row.amount_cents && row.apple_currency === 'USD' &&
  Number(row.apple_price_milli) === 49990 && row.test_mode === false && row.payout_status === 'pending', 'the row: Apple, the coach\'s, Apple\'s cut on it: ' + JSON.stringify(row));
x = await as(db, 'service', REC, [sale({ transaction_id: '2000000112', product_id: 'com.powalifta.app.program.off-season.v2', listing_id: MP2 })]);
ok(!x.err && x.rows[0].r.status === 'not_on_sale', 'a listing off sale records nothing: ' + (x.err || JSON.stringify(x.rows[0].r)));
x = await as(db, 'service', REC, [sale({ transaction_id: '2000000113', product_id: 'com.powalifta.app.program.unknown' })]);
ok(!x.err && x.rows[0].r.status === 'not_on_sale', 'an unknown product records nothing');
x = await as(db, 'service', REC, [sale({ transaction_id: '2000000114', listing_id: MP2 })]);
ok(!x.err && x.rows[0].r.status === 'not_on_sale', 'a product that sells another listing records nothing');
x = await as(db, 'service', REC, [sale({ transaction_id: '2000000115', coach_payout_cents: 2800 })]);
ok(x.err && /add up/.test(x.err), 'shares that don\'t add up are refused: ' + (x.err || 'accepted'));
x = await as(db, 'service', REC, [sale({ transaction_id: '2000000116', test_mode: true, environment: 'Sandbox' })]);
ok(!x.err && x.rows[0].r.status === 'recorded', 'a Sandbox sale is recorded (the tester owns it)');
ok(await sold(MP) === before + 1, 'but not counted as sold');
x = await db.query(`select count(*)::int as n from public.program_sales where apple_transaction_id in ('2000000112', '2000000113', '2000000114', '2000000115')`);
ok(x.rows[0].n === 0, 'no row for any refused one');
x = await as(db, 'service', `insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, provider)
  values ('${MP}', '${BUYER}', '${COACH}', 100, 20, 80, 'apple')`);
ok(x.err && /program_sales_apple_needs_transaction/.test(x.err), 'an Apple sale always carries its transaction id');

// ---- a platform (Train like) listing: the lifter's share after Apple's cut, no coach
await db.exec(`insert into public.featured_lifters (id, slug, name, agreement_on_file, is_published) values ('${L1}', 'demo-lifter', 'Demo Lifter', true, true);
  insert into public.marketplace_programs (id, coach_id, title, price_cents, status, seller, featured_lifter_id, lifter_share_pct, apple_product_id)
    values ('${PL}', '${ADMIN}', 'Train like Demo', 7999, 'published', 'platform', '${L1}', 40, 'com.powalifta.app.program.train-like-demo');`);
const plSale = (o) => sale(Object.assign({ listing_id: PL, product_id: 'com.powalifta.app.program.train-like-demo', transaction_id: '2000000200', amount_cents: 7999,
  store_fee_cents: 2400, platform_fee_cents: 3359, coach_payout_cents: 0, lifter_payout_cents: 2240 }, o || {}));
x = await as(db, 'service', REC, [plSale({ coach_payout_cents: 100, platform_fee_cents: 3259 })]);
ok(x.err && /platform listing pays no coach/.test(x.err), 'a platform listing pays no coach');
x = await as(db, 'service', REC, [plSale()]);
ok(!x.err && x.rows[0].r.status === 'recorded', 'a platform sale is recorded: ' + (x.err || ''));
x = await db.query(`select seller, featured_lifter_id, lifter_payout_cents, coach_payout_cents from public.program_sales where apple_transaction_id = '2000000200'`);
ok(x.rows[0].seller === 'platform' && x.rows[0].featured_lifter_id === L1 && x.rows[0].lifter_payout_cents === 2240 && x.rows[0].coach_payout_cents === 0, 'the featured lifter is owed their share: ' + JSON.stringify(x.rows[0]));

// ---- what signed-in users read: the receipt and the new public three, never the Apple ids or price
const SALE_COLS = 'id, marketplace_program_id, buyer_id, coach_id, amount_cents, coach_payout_cents, payout_status, paid_at, ls_order_id, created_at, seller, featured_lifter_id, test_mode, refunded_at, provider, store_fee_bps, store_fee_cents';
x = await as(db, BUYER, `select ${SALE_COLS} from public.program_sales`);
ok(!x.err && x.rows.length === 3 && x.rows.every(r => r.buyer_id === BUYER && r.provider === 'apple'), 'the buyer reads their own sales with provider and fee (the app\'s columns): ' + (x.err || x.rows.length));
x = await as(db, COACH, `select ${SALE_COLS} from public.program_sales`);
ok(!x.err && x.rows.filter(r => r.provider === 'apple').length === 2, 'the coach reads their Apple sales (net of Apple\'s cut): ' + (x.err || x.rows.length));
for (const col of ['apple_transaction_id', 'apple_original_transaction_id', 'apple_environment', 'apple_currency', 'apple_price_milli', 'platform_fee_cents', 'lifter_payout_cents']) {
  x = await as(db, BUYER, `select ${col} from public.program_sales`);
  ok(x.err && /permission denied/.test(x.err), 'a buyer cannot read ' + col);
}
x = await as(db, null, `select provider from public.program_sales`);
ok(x.err && /permission denied/.test(x.err), 'anon reads nothing of sales');
x = await as(db, ADMIN, `select apple_transaction_id, store_fee_cents from public.admin_sales() where provider = 'apple'`);
ok(!x.err && x.rows.length === 3, 'the admin reads every column through admin_sales(): ' + (x.err || x.rows.length));

// ---- refund: voided once, sold_count back, paid_at kept; a reversal puts it back
const REF = `select public.apple_program_sale_refund($1, $2) as r`;
let cnt = await sold(MP);
x = await as(db, 'service', REF, ['2000000111', false]);
ok(!x.err && x.rows[0].r.status === 'voided' && x.rows[0].r.after_payout === false, 'a refund voids the sale: ' + (x.err || JSON.stringify(x.rows[0].r)));
ok(await sold(MP) === cnt - 1, 'sold_count back down');
x = await db.query(`select payout_status, refunded_at from public.program_sales where apple_transaction_id = '2000000111'`);
ok(x.rows[0].payout_status === 'cancelled' && x.rows[0].refunded_at, 'cancelled, with when');
x = await as(db, 'service', REF, ['2000000111', false]);
ok(x.rows[0].r.status === 'already' && await sold(MP) === cnt - 1, 'a second refund changes nothing');
x = await as(db, 'service', REC, [sale()]);
ok(x.rows[0].r.status === 'duplicate' && x.rows[0].r.cancelled === true, 'sending the refunded transaction again re-grants nothing (duplicate, cancelled)');
x = await as(db, 'service', REF, ['2000000111', true]);
ok(!x.err && x.rows[0].r.status === 'restored' && await sold(MP) === cnt, 'a refund reversed puts it back: ' + (x.err || JSON.stringify(x.rows[0].r)));
x = await db.query(`select payout_status, refunded_at from public.program_sales where apple_transaction_id = '2000000111'`);
ok(x.rows[0].payout_status === 'pending' && x.rows[0].refunded_at === null, 'pending again');
// after the payout: refunded_at set, paid_at kept, flagged
await db.exec(`update public.program_sales set payout_status = 'paid', paid_at = now() where apple_transaction_id = '2000000200'`);
x = await as(db, 'service', REF, ['2000000200', false]);
ok(x.rows[0].r.status === 'voided' && x.rows[0].r.after_payout === true && x.rows[0].r.owed_cents === 2240 && x.rows[0].r.seller === 'platform', 'a refund after the payout says so, with what to recover: ' + JSON.stringify(x.rows[0].r));
x = await db.query(`select paid_at, payout_status from public.program_sales where apple_transaction_id = '2000000200'`);
ok(x.rows[0].paid_at && x.rows[0].payout_status === 'cancelled', 'paid_at kept (admin Payouts: to recover)');
x = await as(db, 'service', REF, ['2000000200', true]);
x = await db.query(`select payout_status from public.program_sales where apple_transaction_id = '2000000200'`);
ok(x.rows[0].payout_status === 'paid', 'reversed after a payout: paid again');
x = await as(db, 'service', REF, ['9999', false]);
ok(x.rows[0].r.status === 'no_sale', 'a refund for a transaction we never recorded: no_sale');
cnt = await sold(MP);
x = await as(db, 'service', REF, ['2000000116', false]);
ok(x.rows[0].r.status === 'voided' && await sold(MP) === cnt, 'refunding a Sandbox sale never lowers sold_count');

// ---- the older files run again after this one: the new grants survive
ok(!(await run(db, COLGRANT)) && !(await run(db, read('sql/migration-train-like-2026-12-10.sql'))) && !(await run(db, read('sql/migration-review-fixes-2026-12-10.sql'))),
  'the 20 Oct grant, Train like and review-fixes files run again');
ok(await statusRow(db, 104) === true, 'row 104 still true after them');
x = await as(db, null, `select apple_product_id from public.marketplace_programs where status = 'published'`);
ok(!x.err, 'anon still reads the product id: ' + (x.err || 'ok'));
x = await as(db, BUYER, `select provider, store_fee_cents from public.program_sales`);
ok(!x.err, 'the buyer still reads provider and the store fee: ' + (x.err || 'ok'));

done();
