-- ============================================================
-- POWALIFTA: marketplace programs bought inside the iPhone app with Apple in-app purchase
-- (13 Dec 2026; STATUS-check row 104; tested: test/apple-programs-sql.test.mjs)
--
-- On the web a program is bought through Lemon Squeezy (ls-marketplace-webhook writes the sale). In the iPhone app
-- the shop was hidden (Apple 3.1.1). With this file a listing can carry an App Store product id; the app sells that
-- listing as a non-consumable in-app purchase, and the apple-iap edge function (after verifying Apple's signed
-- transaction) records the sale through apple_program_sale_record(). Owning works exactly as before: a program_sales
-- row that is not cancelled is ownership (My programs, get_marketplace_payload).
--
-- What this file adds:
--   1. marketplace_programs.apple_product_id: nullable, unique, shaped com.powalifta.app.program.<slug>. Public read
--      (the app needs it to ask StoreKit for the price), granted explicitly (the table's SELECT is column by column).
--      Only an admin (or the service role) sets or changes it: a coach can't point their listing at a product the
--      owner made for another listing (mp_guard_apple_product).
--   2. program_sales: provider ('lemonsqueezy' | 'apple' | 'manual'; old manual deliveries are back-filled),
--      apple_transaction_id (unique: one Apple transaction is one sale, however often it is sent),
--      apple_original_transaction_id, apple_environment, apple_currency + apple_price_milli (what Apple charged, in the
--      storefront's currency, for reconciling with App Store Connect), and Apple's cut as a RATE ON THE ROW:
--      store_fee_bps (3000 = 30 %, 1500 = 15 % on the Small Business Program) and store_fee_cents. On an Apple sale
--      amount_cents = store_fee_cents + platform_fee_cents + coach_payout_cents + lifter_payout_cents: the coach's 80 %
--      (or the featured lifter's share) is worked out on what is left after Apple's cut.
--      Signed-in users may read provider, store_fee_bps and store_fee_cents of the rows they could already read (a
--      buyer their own, a coach their sales); the Apple ids, the environment and the price stay admin-only
--      (admin_sales() returns every column).
--   3. apple_program_sale_record(jsonb): the sale, in one statement, idempotent on apple_transaction_id; the listing
--      must be on sale (published) and carry the product id the transaction is for; the shares must add up to the
--      amount. sold_count goes up once, never for a Sandbox (test) sale. Service role only.
--   4. apple_program_sale_refund(text, boolean): Apple's REFUND / REVOKE voids the sale as order_refunded does
--      (payout_status 'cancelled', refunded_at; paid_at kept so a refund after payout shows as money to recover;
--      sold_count back down). REFUND_REVERSED (p_reversed) puts it back. Service role only.
--   No new table: migration-mfa-aal2-2026-10-28.sql does NOT need re-running for this file (it would only if a table
--   were added).
--
-- Run AFTER migration-marketplace*.sql, migration-security-2026-10-20.sql, migration-train-like-2026-12-10.sql and
-- migration-review-fixes-2026-12-10.sql (rows 101, 103). Idempotent: safe to run twice. One transaction.
-- The app copes before it runs: the iPhone shop stays hidden (no apple_product_id to read) and apple-iap answers
-- 'not_ready' for a program purchase (the app keeps the transaction and sends it again later).
-- ============================================================
begin;

-- 1. The listing's App Store product ------------------------------------------------------------------------------
alter table public.marketplace_programs add column if not exists apple_product_id text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_apple_product_id_key') then
    alter table public.marketplace_programs add constraint marketplace_programs_apple_product_id_key unique (apple_product_id);
  end if;
  -- Only program products (never a coach plan's id), lower case, as App Store Connect product ids are typed.
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_apple_product_id_check') then
    alter table public.marketplace_programs add constraint marketplace_programs_apple_product_id_check
      check (apple_product_id is null
             or (apple_product_id ~ '^com\.powalifta\.app\.program\.[a-z0-9]+([._-][a-z0-9]+)*$' and char_length(apple_product_id) <= 100));
  end if;
end $$;
grant select (apple_product_id) on public.marketplace_programs to anon, authenticated;
comment on column public.marketplace_programs.apple_product_id is
  'The App Store Connect product id (non-consumable) that sells this listing inside the iPhone app, e.g. com.powalifta.app.program.peaking-block. Null = not sold in the app. Admin only writes it.';

create or replace function public.mp_guard_apple_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A signed-in non-admin (a coach editing their own listing) can't set or change the App Store product.
  if auth.uid() is not null and not public.is_admin() then
    if (tg_op = 'INSERT' and new.apple_product_id is not null)
       or (tg_op = 'UPDATE' and new.apple_product_id is distinct from old.apple_product_id) then
      raise exception 'Only an admin can link a listing to an App Store product.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.mp_guard_apple_product() from public, anon, authenticated;

drop trigger if exists mp_guard_apple_product_trig on public.marketplace_programs;
create trigger mp_guard_apple_product_trig
  before insert or update on public.marketplace_programs
  for each row execute function public.mp_guard_apple_product();

-- 2. The sale: who sold it, Apple's ids, Apple's cut -------------------------------------------------------------
alter table public.program_sales add column if not exists provider text not null default 'lemonsqueezy';
alter table public.program_sales add column if not exists apple_transaction_id text;
alter table public.program_sales add column if not exists apple_original_transaction_id text;
alter table public.program_sales add column if not exists apple_environment text;
alter table public.program_sales add column if not exists apple_currency text;
alter table public.program_sales add column if not exists apple_price_milli bigint;
alter table public.program_sales add column if not exists store_fee_bps integer not null default 0;
alter table public.program_sales add column if not exists store_fee_cents integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'program_sales_provider_check') then
    alter table public.program_sales add constraint program_sales_provider_check check (provider in ('lemonsqueezy', 'apple', 'manual'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'program_sales_apple_transaction_id_key') then
    alter table public.program_sales add constraint program_sales_apple_transaction_id_key unique (apple_transaction_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'program_sales_apple_needs_transaction') then
    alter table public.program_sales add constraint program_sales_apple_needs_transaction
      check (provider <> 'apple' or apple_transaction_id is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'program_sales_store_fee_check') then
    alter table public.program_sales add constraint program_sales_store_fee_check
      check (store_fee_bps between 0 and 10000 and store_fee_cents >= 0);
  end if;
end $$;
-- Manual deliveries (admin, Deliver manually) were recorded with an ls_event_id of manual-...: say so.
update public.program_sales set provider = 'manual' where provider = 'lemonsqueezy' and ls_event_id like 'manual-%';
create index if not exists program_sales_apple_original_idx on public.program_sales (apple_original_transaction_id);

-- Signed-in reads, column by column (REV-S02's allow-list plus the three new public ones). The Apple ids, the
-- environment and the price are not on it: the admin reads them through admin_sales().
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'program_sales'
     and column_name in ('id', 'marketplace_program_id', 'buyer_id', 'coach_id', 'amount_cents', 'coach_payout_cents', 'payout_status',
                         'paid_at', 'ls_order_id', 'created_at', 'seller', 'featured_lifter_id', 'test_mode', 'refunded_at',
                         'provider', 'store_fee_bps', 'store_fee_cents');
  execute 'revoke select on public.program_sales from anon, authenticated';
  execute format('grant select (%s) on public.program_sales to authenticated', cols);
end $$;

-- 3. Record an Apple sale (apple-iap, after Apple's signature, the bundle, the product and the account are checked) -
-- p: { buyer_id, listing_id, product_id, transaction_id, original_transaction_id, environment, currency, price_milli,
--      amount_cents, store_fee_bps, store_fee_cents, platform_fee_cents, coach_payout_cents, lifter_payout_cents,
--      test_mode }
-- → { status: 'recorded' | 'duplicate' | 'not_on_sale', sale_id?, cancelled?, buyer_id? }
create or replace function public.apple_program_sale_record(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_txn    text := nullif(btrim(p->>'transaction_id'), '');
  v_buyer  uuid := (p->>'buyer_id')::uuid;
  v_prod   text := nullif(btrim(p->>'product_id'), '');
  v_l      record;
  v_old    record;
  v_id     uuid;
  v_test   boolean := coalesce((p->>'test_mode')::boolean, false);
  v_amount integer := (p->>'amount_cents')::integer;
  v_fee    integer := coalesce((p->>'store_fee_cents')::integer, 0);
  v_plat   integer := coalesce((p->>'platform_fee_cents')::integer, 0);
  v_coach  integer := coalesce((p->>'coach_payout_cents')::integer, 0);
  v_lifter integer := coalesce((p->>'lifter_payout_cents')::integer, 0);
begin
  if v_txn is null or v_buyer is null or v_prod is null or v_amount is null then
    raise exception 'apple_program_sale_record: transaction_id, buyer_id, product_id and amount_cents are required';
  end if;
  -- Already recorded (a retry, a restore, the same transaction from the listener): the sale as it stands.
  select id, buyer_id, payout_status into v_old from public.program_sales where apple_transaction_id = v_txn;
  if found then
    return jsonb_build_object('status', 'duplicate', 'sale_id', v_old.id, 'buyer_id', v_old.buyer_id, 'cancelled', v_old.payout_status = 'cancelled');
  end if;
  -- The listing this product sells, on sale now.
  select id, coach_id, seller, featured_lifter_id, status into v_l
    from public.marketplace_programs where apple_product_id = v_prod for update;
  if not found or v_l.status <> 'published' or (p->>'listing_id' is not null and v_l.id <> (p->>'listing_id')::uuid) then
    return jsonb_build_object('status', 'not_on_sale');
  end if;
  if v_amount < 0 or v_fee < 0 or v_plat < 0 or v_coach < 0 or v_lifter < 0 or v_fee + v_plat + v_coach + v_lifter <> v_amount then
    raise exception 'apple_program_sale_record: the shares (% + % + % + %) do not add up to %', v_fee, v_plat, v_coach, v_lifter, v_amount;
  end if;
  if v_l.seller = 'platform' and v_coach <> 0 then
    raise exception 'apple_program_sale_record: a platform listing pays no coach';
  end if;
  insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents,
      lifter_payout_cents, seller, featured_lifter_id, payout_status, test_mode, provider, apple_transaction_id,
      apple_original_transaction_id, apple_environment, apple_currency, apple_price_milli, store_fee_bps, store_fee_cents)
    values (v_l.id, v_buyer, v_l.coach_id, v_amount, v_plat, v_coach, v_lifter, coalesce(v_l.seller, 'coach'),
      case when v_l.seller = 'platform' then v_l.featured_lifter_id end, 'pending', v_test, 'apple', v_txn,
      nullif(btrim(p->>'original_transaction_id'), ''), left(nullif(btrim(p->>'environment'), ''), 40),
      left(nullif(btrim(p->>'currency'), ''), 8), nullif(p->>'price_milli', '')::bigint,
      coalesce((p->>'store_fee_bps')::integer, 0), v_fee)
    on conflict (apple_transaction_id) do nothing
    returning id into v_id;
  if v_id is null then   -- the same transaction, recorded a moment ago by a parallel call
    select id, buyer_id, payout_status into v_old from public.program_sales where apple_transaction_id = v_txn;
    return jsonb_build_object('status', 'duplicate', 'sale_id', v_old.id, 'buyer_id', v_old.buyer_id, 'cancelled', v_old.payout_status = 'cancelled');
  end if;
  if not v_test then
    update public.marketplace_programs set sold_count = coalesce(sold_count, 0) + 1, updated_at = now() where id = v_l.id;
  end if;
  return jsonb_build_object('status', 'recorded', 'sale_id', v_id, 'listing_id', v_l.id);
end;
$$;
revoke all on function public.apple_program_sale_record(jsonb) from public, anon, authenticated;
grant execute on function public.apple_program_sale_record(jsonb) to service_role;

-- 4. Apple refunded (or revoked, or reversed a refund) --------------------------------------------------------------
-- → { status: 'voided' | 'already' | 'restored' | 'unchanged' | 'no_sale', sale_id?, after_payout?, owed_cents?, seller? }
create or replace function public.apple_program_sale_refund(p_transaction_id text, p_reversed boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_s record;
begin
  if nullif(btrim(p_transaction_id), '') is null then
    return jsonb_build_object('status', 'no_sale');
  end if;
  if p_reversed then
    update public.program_sales
       set payout_status = case when paid_at is not null then 'paid' else 'pending' end, refunded_at = null
     where apple_transaction_id = p_transaction_id and payout_status = 'cancelled'
     returning id, marketplace_program_id, test_mode into v_s;
    if not found then
      return jsonb_build_object('status', case when exists (select 1 from public.program_sales where apple_transaction_id = p_transaction_id) then 'unchanged' else 'no_sale' end);
    end if;
    if not v_s.test_mode then
      update public.marketplace_programs set sold_count = coalesce(sold_count, 0) + 1, updated_at = now() where id = v_s.marketplace_program_id;
    end if;
    return jsonb_build_object('status', 'restored', 'sale_id', v_s.id);
  end if;
  update public.program_sales set payout_status = 'cancelled', refunded_at = now()
   where apple_transaction_id = p_transaction_id and payout_status <> 'cancelled'
   returning id, marketplace_program_id, test_mode, paid_at, seller, coach_payout_cents, lifter_payout_cents into v_s;
  if not found then
    return jsonb_build_object('status', case when exists (select 1 from public.program_sales where apple_transaction_id = p_transaction_id) then 'already' else 'no_sale' end);
  end if;
  if not v_s.test_mode then
    update public.marketplace_programs set sold_count = greatest(0, coalesce(sold_count, 0) - 1), updated_at = now() where id = v_s.marketplace_program_id;
  end if;
  return jsonb_build_object('status', 'voided', 'sale_id', v_s.id, 'after_payout', v_s.paid_at is not null,
    'owed_cents', coalesce(v_s.coach_payout_cents, 0) + coalesce(v_s.lifter_payout_cents, 0), 'seller', v_s.seller);
end;
$$;
revoke all on function public.apple_program_sale_refund(text, boolean) from public, anon, authenticated;
grant execute on function public.apple_program_sale_refund(text, boolean) to service_role;

commit;

-- Verify (read-only): run sql/STATUS-check.sql, row 104 says true. And:
--   select has_column_privilege('anon', 'public.marketplace_programs', 'apple_product_id', 'select');            -- true
--   select has_column_privilege('authenticated', 'public.program_sales', 'apple_transaction_id', 'select');      -- false
