// sql/migration-purchase-safety-2026-12-13.sql in PGlite (STATUS-check row 106). The database is built as the live one
// is (marketplace tables, the 20 Oct column grant, the Train like, review-fixes and Apple programs files), then the new
// file runs twice. Checked on the real grants and policies: a checkout token is made only for the signed-in account and
// a listing on sale, nobody reads another's; holds are admin-only; a buyer claims only holds paid with their own
// CONFIRMED email, once, and the sale is theirs (sold_count once, never for a test order); the admin delivers a hold to
// an account by email or closes it; purchase_email_at and checkout_email stay private.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/purchase-safety-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('purchase-safety-sql');

const FILE = read('sql/migration-purchase-safety-2026-12-13.sql');
const SEC = read('sql/migration-security-2026-10-20.sql');
const COLGRANT = /do \$\$\s*declare cols text;[\s\S]*?end \$\$;/.exec(SEC)[0];
const COACH = U.C, ADMIN = U.ADMIN, BUYER = U.A, OTHER = U.B, NEWBIE = U.D;
const MP = '00000aaa-0000-4000-8000-0000000000a1', MP2 = '00000aaa-0000-4000-8000-0000000000a2';

const TABLES = `
  alter table auth.users add column email_confirmed_at timestamptz;
  update auth.users set email_confirmed_at = now() where id <> '${NEWBIE}';
  create function public.powa_mfa_ok() returns boolean language sql stable as $$ select true $$;
  create table public.marketplace_programs (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id),
    title text not null, description text, tier text not null default 'block', price_cents int not null check (price_cents > 0),
    week_count int default 0, status text not null default 'pending_review' check (status in ('pending_review', 'published', 'unpublished', 'rejected')),
    ls_product_id text, ls_variant_id text, ls_checkout_url text, program_payload jsonb not null default '{}'::jsonb, sold_count int not null default 0,
    category text, reference_1rms jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  alter table public.marketplace_programs enable row level security;
  create policy marketplace_programs_select on public.marketplace_programs for select using (status = 'published' or coach_id = (select auth.uid()) or (select public.is_admin()));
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
  create table public.referral_reward_claims (id uuid primary key default gen_random_uuid(), user_id uuid, status text not null default 'requested');
  insert into public.referral_reward_claims (id, user_id, status) values ('00000ccc-0000-4000-8000-0000000000c1', '${COACH}', 'approved');
  create table public.owner_alerts_sent (kind text not null check (kind in ('report', 'listing')), ref text not null, sent_at timestamptz default now(), primary key (kind, ref));
`;

const db = await world(TABLES);
ok(!(await run(db, COLGRANT)), 'the 20 Oct column grant runs');
for (const f of ['migration-train-like-2026-12-10.sql', 'migration-review-fixes-2026-12-10.sql', 'migration-apple-programs-2026-12-13.sql']) {
  const e = await run(db, read('sql/' + f));
  ok(!e, f + ' runs: ' + (e || 'ok'));
}
ok(await statusRow(db, 106) === false, 'row 106 says false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'the file runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 106) === true, 'row 106 says true after');

// ---- checkout tokens
let x = await as(db, null, `select public.program_checkout_start('${MP}') as t`);
ok(x.err && /permission denied/.test(x.err), 'anon cannot start a checkout: ' + (x.err || 'accepted'));
x = await as(db, BUYER, `select public.program_checkout_start('${MP}') as t`);
const tok = x.rows && x.rows[0].t;
ok(!x.err && /^[0-9a-f-]{36}$/.test(tok || ''), 'a signed-in buyer gets a token: ' + (x.err || tok));
x = await db.query(`select user_id, marketplace_program_id from public.program_checkouts where token = $1`, [tok]);
ok(x.rows[0].user_id === BUYER && x.rows[0].marketplace_program_id === MP, 'the token is the caller\'s own account (auth.uid), for that listing');
x = await as(db, BUYER, `select public.program_checkout_start('${MP2}') as t`);
ok(x.err && /not on sale/.test(x.err), 'no token for a listing off sale: ' + (x.err || 'accepted'));
x = await as(db, OTHER, `select token from public.program_checkouts`);
ok(!x.err && x.rows.length === 0, 'another account reads none of the buyer\'s tokens');
x = await as(db, BUYER, `select token from public.program_checkouts`);
ok(!x.err && x.rows.length === 1, 'the buyer reads their own');
x = await as(db, BUYER, `insert into public.program_checkouts (user_id, marketplace_program_id) values ('${OTHER}', '${MP}')`);
ok(x.err && /permission denied/.test(x.err), 'nobody writes a token for another account directly: ' + (x.err || 'accepted'));
x = await as(db, BUYER, `update public.program_checkouts set user_id = '${OTHER}'`);
ok(x.err && /permission denied/.test(x.err), 'nor moves one: ' + (x.err || 'accepted'));
for (let i = 0; i < 30; i++) await as(db, OTHER, `select public.program_checkout_start('${MP}')`);
x = await as(db, OTHER, `select public.program_checkout_start('${MP}')`);
ok(x.err && /Too many/.test(x.err), '30 an hour, the 31st refused: ' + (x.err || 'accepted'));

// ---- holds: admin only
const HOLD = (o) => Object.assign({ provider: 'lemonsqueezy', ls_order_id: 'ord-h1', marketplace_program_id: MP, checkout_email: 'Sarah@Example.com', amount_cents: 4999,
  reason: 'no_account', sale: { amount_cents: 4999, platform_fee_cents: 1000, coach_payout_cents: 3999, lifter_payout_cents: 0, ls_event_id: 'ev-h1' } }, o || {});
const insHold = async (o) => {
  const h = HOLD(o);
  const r = await db.query(`insert into public.program_sale_holds (provider, ls_order_id, marketplace_program_id, checkout_email, amount_cents, reason, sale, test_mode)
    values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) returning id`, [h.provider, h.ls_order_id, h.marketplace_program_id, h.checkout_email, h.amount_cents, h.reason, JSON.stringify(h.sale), !!h.test_mode]);
  return r.rows[0].id;
};
const H1 = await insHold();
for (const who of [null, BUYER, COACH]) {
  x = await as(db, who, `select id from public.program_sale_holds`);
  ok(x.err ? /permission denied/.test(x.err) : x.rows.length === 0, (who || 'anon') + ' reads no holds: ' + (x.err || x.rows.length));
}
x = await as(db, ADMIN, `select id from public.program_sale_holds`);
ok(!x.err && x.rows.length === 1, 'the admin reads them');
x = await as(db, BUYER, `select public._program_hold_to_sale('${H1}', '${BUYER}', 'x')`);
ok(x.err && /permission denied/.test(x.err), 'the internal delivery is nobody\'s to call: ' + (x.err || 'accepted'));

// ---- claim: own confirmed email only
const sold = async (id) => (await db.query(`select sold_count from public.marketplace_programs where id = $1`, [id])).rows[0].sold_count;
const before = await sold(MP);
x = await as(db, OTHER, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 0, 'another account (other email) claims nothing: ' + (x.err || JSON.stringify(x.rows[0].r)));
x = await as(db, BUYER, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 1 && x.rows[0].r.programs[0].marketplace_program_id === MP, 'the buyer (same email, any case) claims it: ' + (x.err || JSON.stringify(x.rows[0].r)));
x = await as(db, BUYER, `select marketplace_program_id, buyer_id, payout_status, ls_order_id from public.program_sales where ls_order_id = 'ord-h1'`);
ok(!x.err && x.rows.length === 1 && x.rows[0].buyer_id === BUYER && x.rows[0].payout_status === 'pending', 'the sale is theirs, readable as their purchase: ' + (x.err || JSON.stringify(x.rows)));
ok(await sold(MP) === before + 1, 'counted once');
x = await as(db, BUYER, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 0, 'claiming again does nothing');
ok(await sold(MP) === before + 1, 'not counted twice');
x = await db.query(`select resolved_at, resolved_sale_id, buyer_id, resolution from public.program_sale_holds where id = $1`, [H1]);
ok(x.rows[0].resolved_at && x.rows[0].resolved_sale_id && x.rows[0].buyer_id === BUYER && /buyer/.test(x.rows[0].resolution), 'the hold says who took it and when');
// an unconfirmed account with the address can't take a hold
await insHold({ ls_order_id: 'ord-h2', checkout_email: 'dev@example.com', sale: { amount_cents: 4999, platform_fee_cents: 1000, coach_payout_cents: 3999, ls_event_id: 'ev-h2' } });
x = await as(db, NEWBIE, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 0, 'an unconfirmed email claims nothing (nobody signs up with a buyer\'s address to take it)');
await db.query(`update auth.users set email_confirmed_at = now() where id = '${NEWBIE}'`);
x = await as(db, NEWBIE, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 1, 'once confirmed, it is theirs');
// a hold of another kind is never claimed by email; a test order is not counted
await insHold({ ls_order_id: 'ord-h3', checkout_email: 'tom@example.com', reason: 'not_on_sale', sale: { amount_cents: 4999, platform_fee_cents: 1000, coach_payout_cents: 3999, ls_event_id: 'ev-h3' } });
x = await as(db, OTHER, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 0, 'a not-on-sale hold waits for the admin, not the email');
const H4 = await insHold({ ls_order_id: 'ord-h4', checkout_email: 'tom@example.com', test_mode: true, sale: { amount_cents: 4999, platform_fee_cents: 1000, coach_payout_cents: 3999, ls_event_id: 'ev-h4' } });
const b4 = await sold(MP);
x = await as(db, OTHER, `select public.claim_held_purchases() as r`);
ok(!x.err && x.rows[0].r.claimed === 1 && await sold(MP) === b4, 'a test order is owned but not counted');
x = await db.query(`select test_mode from public.program_sales where ls_order_id = 'ord-h4'`);
ok(x.rows[0].test_mode === true, 'and marked test');

// ---- the admin's buttons
const H5 = (await db.query(`select id from public.program_sale_holds where ls_order_id = 'ord-h3'`)).rows[0].id;
x = await as(db, COACH, `select public.admin_hold_deliver('${H5}', 'tom@example.com')`);
ok(x.err && /admins only/.test(x.err), 'a coach cannot deliver a hold: ' + (x.err || 'accepted'));
x = await as(db, ADMIN, `select public.admin_hold_deliver('${H5}', 'nobody@example.com')`);
ok(x.err && /No POWALIFTA account/.test(x.err), 'an unknown email is refused in words: ' + (x.err || 'accepted'));
x = await as(db, ADMIN, `select public.admin_hold_deliver('${H5}', ' TOM@example.com ') as s`);
ok(!x.err && x.rows[0].s, 'the admin delivers it to the account with that email: ' + (x.err || 'ok'));
x = await db.query(`select buyer_id from public.program_sales where ls_order_id = 'ord-h3'`);
ok(x.rows[0].buyer_id === OTHER, 'to Tom');
const H6 = await insHold({ ls_order_id: 'ord-h6', checkout_email: 'x@example.com', reason: 'amount' });
x = await as(db, BUYER, `select public.admin_hold_close('${H6}', 'refunded')`);
ok(x.err && /admins only/.test(x.err), 'a buyer cannot close one');
x = await as(db, ADMIN, `select public.admin_hold_close('${H6}', 'Refunded in Lemon Squeezy')`);
x = await db.query(`select resolved_at, resolution from public.program_sale_holds where id = $1`, [H6]);
ok(x.rows[0].resolved_at && x.rows[0].resolution === 'Refunded in Lemon Squeezy', 'the admin closes it with a note');

// ---- an Apple hold delivers as an Apple sale (its transaction id, Apple's cut kept)
const HA = (await db.query(`insert into public.program_sale_holds (provider, apple_transaction_id, marketplace_program_id, buyer_id, amount_cents, reason, sale)
  values ('apple', '2000000999', '${MP}', '${BUYER}', 4999, 'not_on_sale', '{"amount_cents":4999,"platform_fee_cents":700,"coach_payout_cents":2799,"lifter_payout_cents":0,"store_fee_bps":3000,"store_fee_cents":1500}'::jsonb) returning id`)).rows[0].id;
x = await as(db, ADMIN, `select public.admin_hold_deliver('${HA}', 'sarah@example.com') as s`);
ok(!x.err, 'the admin delivers an Apple hold: ' + (x.err || 'ok'));
x = await db.query(`select provider, apple_transaction_id, store_fee_cents, ls_event_id from public.program_sales where apple_transaction_id = '2000000999'`);
ok(x.rows.length === 1 && x.rows[0].provider === 'apple' && x.rows[0].store_fee_cents === 1500 && x.rows[0].ls_event_id === null, 'as an Apple sale: ' + JSON.stringify(x.rows));
x = await as(db, ADMIN, `select public.admin_hold_deliver('${HA}', 'sarah@example.com') as s`);
ok(!x.err && (await db.query(`select count(*)::int n from public.program_sales where apple_transaction_id = '2000000999'`)).rows[0].n === 1, 'delivering twice is still one sale');

// ---- the new sale columns stay private
x = await as(db, BUYER, `select purchase_email_at from public.program_sales`);
ok(x.err && /permission denied/.test(x.err), 'buyers do not read purchase_email_at: ' + (x.err || 'readable'));
x = await as(db, BUYER, `select checkout_email from public.program_sales`);
ok(x.err && /permission denied/.test(x.err), 'nor checkout_email');
x = await as(db, 'service', `update public.program_sales set purchase_email_at = now() where ls_order_id = 'ord-h1' and purchase_email_at is null returning id`);
ok(!x.err && x.rows.length === 1, 'the service role claims the email once');
x = await as(db, 'service', `update public.program_sales set purchase_email_at = now() where ls_order_id = 'ord-h1' and purchase_email_at is null returning id`);
ok(!x.err && x.rows.length === 0, 'and only once');

// ---- the referral reward email, once per claim and decision; the owner alert's kinds
const RC = '00000ccc-0000-4000-8000-0000000000c1';
x = await as(db, ADMIN, `select public.referral_reward_email_claim('${RC}', 'approved') as ok`);
ok(x.err && /permission denied/.test(x.err), 'nobody but the service role claims a referral email: ' + (x.err || 'accepted'));
x = await as(db, 'service', `select public.referral_reward_email_claim('${RC}', 'approved') as ok`);
ok(!x.err && x.rows[0].ok === true, 'the first claim wins: ' + (x.err || ''));
x = await as(db, 'service', `select public.referral_reward_email_claim('${RC}', 'approved') as ok`);
ok(!x.err && x.rows[0].ok === false, 'the second does not');
x = await as(db, 'service', `select public.referral_reward_email_claim('${RC}', 'revoked') as ok`);
ok(!x.err && x.rows[0].ok === true, 'another decision is its own email');
await as(db, 'service', `select public.referral_reward_email_claim('${RC}', 'approved', true)`);
x = await as(db, 'service', `select public.referral_reward_email_claim('${RC}', 'approved') as ok`);
ok(!x.err && x.rows[0].ok === true, 'a send that failed is put back and can go again');
for (const k of ['hold', 'referral', 'reward', 'report']) {
  const e = await run(db, `insert into public.owner_alerts_sent (kind, ref) values ('${k}', 'x-${k}')`);
  ok(!e, 'owner_alerts_sent takes kind ' + k + ': ' + (e || 'ok'));
}

// ---- re-running the older files keeps it all
for (const f of ['migration-review-fixes-2026-12-10.sql', 'migration-apple-programs-2026-12-13.sql']) await run(db, read('sql/' + f));
ok(await statusRow(db, 106) === true, 'row 106 still true after the older files run again');
done();
