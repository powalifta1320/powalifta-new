-- =====================================================================
-- unpublish-test-listing-2026-12-13.sql — POWALIFTA. ONE-OFF data fix, decision D3 (owner, 13 Dec 2026):
-- "unpublish the test listing, cancel the two test payouts". Audit PAY-08 (9 Dec).
--
-- NOT a migration (no STATUS row). The owner runs it once in the Supabase SQL Editor, as postgres. Nobody has run it.
--
-- What the audit saw in production: ONE published marketplace program whose Buy button pointed at a Lemon Squeezy
-- TEST-mode checkout (https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7-..., product "marketplace test 1",
-- $79.99 while the listing says $79.00; a GET of the link returned "test_mode": true), and TWO program_sales rows for
-- it (May and June 2026, 7999 cents each = the test checkout's price, payout "pending"): test purchases, owed to nobody.
--
-- The markers this script matches on (and nothing else):
--   the listing: its checkout link is that test checkout (prefix .../checkout/buy/e4627ac7-) OR the admin has recorded
--                it as a test checkout (ls_test_mode = true, once migration-marketplace-checkout-check-2026-12-09.sql
--                has run); whatever its status, so a listing someone already unpublished by hand still gets its sales fixed
--   the sales:   for that listing only, amount_cents = 7999 (the test checkout's price; the listing's own is 7900, and
--                since 9 Dec a checkout at another price never sells), payout_status = 'pending', bought before
--                1 Jul 2026, never paid out (paid_at is null)
--
-- What it does, in one transaction:
--   1. the listing: status 'published' -> 'unpublished' (it leaves the shop; the coach's program itself is untouched,
--      and anyone who owns it keeps it)
--   2. the sales: payout_status 'pending' -> 'cancelled' (cancelled = owed to nobody, as a refund marks it), and
--      test_mode = true where that column exists (admin Payouts and the analytics then leave them out)
--   3. the listing's sold_count goes down by the number of sales cancelled here (never below 0): they were not sales
-- It REFUSES (raises, changes nothing) if it finds more than one such listing or more than two such sales.
-- Run it twice: the second run finds nothing to change and says so. Tested in PGlite: test/unpublish-test-listing-sql.test.mjs.
-- =====================================================================

-- STEP 0 (read-only). Run this SELECT alone first and look: expect one listing row (status published, until this has
-- run) and at most two sale rows (none once this has run).
select 'listing' as what, mp.id::text as id, mp.title as detail, mp.status, mp.price_cents as cents, mp.sold_count::text as extra
  from public.marketplace_programs mp
 where (mp.ls_checkout_url like 'https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7-%'
        or coalesce((to_jsonb(mp) ->> 'ls_test_mode')::boolean, false))
union all
select 'sale', ps.id::text, coalesce(ps.ls_order_id, '(no order id)'), ps.payout_status, ps.amount_cents, ps.created_at::text
  from public.program_sales ps
  join public.marketplace_programs mp on mp.id = ps.marketplace_program_id
 where (mp.ls_checkout_url like 'https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7-%'
        or coalesce((to_jsonb(mp) ->> 'ls_test_mode')::boolean, false))
   and ps.amount_cents = 7999 and ps.payout_status = 'pending' and ps.paid_at is null
   and ps.created_at < timestamptz '2026-07-01 00:00:00+00';

-- STEPS 1-3 (the change). Runs as one block: all of it or none of it.
do $$
declare
  v_listings uuid[];
  v_listing  uuid;
  v_sales    uuid[];
  v_n        int;
  v_has_test boolean := exists (select 1 from information_schema.columns
                                 where table_schema = 'public' and table_name = 'program_sales' and column_name = 'test_mode');
begin
  select coalesce(array_agg(mp.id), '{}') into v_listings
    from public.marketplace_programs mp
     where (mp.ls_checkout_url like 'https://powalifta.lemonsqueezy.com/checkout/buy/e4627ac7-%'
          or coalesce((to_jsonb(mp) ->> 'ls_test_mode')::boolean, false));

  if cardinality(v_listings) = 0 then
    raise notice 'Nothing to do: no listing on the test checkout. Nothing changed.';
    return;
  end if;
  if cardinality(v_listings) > 1 then
    raise exception 'Refused: % listings match the test-checkout markers, expected 1. Nothing changed.', cardinality(v_listings);
  end if;
  v_listing := v_listings[1];

  select coalesce(array_agg(ps.id), '{}') into v_sales
    from public.program_sales ps
   where ps.marketplace_program_id = v_listing
     and ps.amount_cents = 7999 and ps.payout_status = 'pending' and ps.paid_at is null
     and ps.created_at < timestamptz '2026-07-01 00:00:00+00';
  v_n := cardinality(v_sales);
  if v_n > 2 then
    raise exception 'Refused: % sales match the test markers, expected at most 2. Nothing changed.', v_n;
  end if;

  update public.marketplace_programs set status = 'unpublished' where id = v_listing and status = 'published';

  if v_n > 0 then
    update public.program_sales set payout_status = 'cancelled' where id = any (v_sales);
    if v_has_test then
      execute 'update public.program_sales set test_mode = true where id = any ($1)' using v_sales;
    end if;
    update public.marketplace_programs set sold_count = greatest(0, coalesce(sold_count, 0) - v_n) where id = v_listing;
  end if;

  raise notice 'Done: listing % is unpublished; % test sale(s) cancelled now%.', v_listing, v_n,
    case when v_has_test and v_n > 0 then ' and marked as tests' else '' end;
end $$;

-- Check afterwards (expect: the listing 'unpublished', the two sales 'cancelled'):
--   select id, title, status, sold_count from public.marketplace_programs where ls_checkout_url like '%/checkout/buy/e4627ac7-%';
--   select id, amount_cents, payout_status, created_at from public.program_sales where amount_cents = 7999 order by created_at;
