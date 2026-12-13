-- ============================================================
-- POWALIFTA: "Train like" programs sold by POWALIFTA under a featured lifter's name and photo
-- (10 Dec 2026, TLX-01; STATUS-check row 101)
--
-- The owner sells programs written by well-known lifters and coaches himself, through POWALIFTA's own checkout,
-- and pays each lifter their share by hand. What this file adds:
--   1. featured_lifters: the people these programs are sold under (name, photo, one-line headline, bio, bests, a
--      social link). A lifter is published only with agreement_on_file. Public reads see published rows and PUBLIC columns only: the agreement record
--      (agreement_on_file, agreement_date, agreement_note) and the default share (share_pct) are never granted to
--      anon or authenticated; the admin reads them through admin_featured_lifters(). Only an admin writes.
--   2. A public Storage bucket `lifter-photos` (pictures only, 2 MB, like `avatars`): anyone reads, only an admin
--      writes. Skipped when Storage is not there (a test database).
--   3. marketplace_programs: seller ('coach' as today, or 'platform'), featured_lifter_id, lifter_share_pct (the
--      lifter's share in percent, typed per listing by the admin; never public: read through admin_listing_shares()).
--      A platform listing keeps coach_id = the admin who made it, so NOT NULL and every existing rule keeps working;
--      the app never shows or pays that coach_id for a platform listing.
--      A coach can't make a platform listing or set these columns (mp_guard_platform_listing).
--      A platform listing can't be published unless its lifter exists, is published, has agreement_on_file = true,
--      and the listing has a share: selling under a real person's name and photo needs their agreement, and this is
--      the record of it. Unpublishing a lifter, or taking the agreement tick off, takes their listings off sale.
--   4. program_sales: seller, featured_lifter_id, lifter_payout_cents. A platform sale has coach_payout_cents = 0 and
--      the lifter's share in lifter_payout_cents, with the same pending / paid / cancelled flow.
--   Ownership: a program_sales row that is not cancelled is ownership already (get_marketplace_payload and the app's
--   My programs read it), so no new table. Buying no longer installs or deletes anything (the app's side).
--   Reviews and get_marketplace_payload need no change: both key on the listing, and a platform listing's coach_id
--   is copied into its reviews as before.
--
-- Run AFTER migration-marketplace*.sql, migration-security-2026-10-20.sql (the column grants) and
-- migration-mfa-aal2-2026-10-28.sql. It does not need migration-marketplace-checkout-check-2026-12-09.sql (row 100).
-- Idempotent: safe to run twice. One transaction.
-- ============================================================
begin;

-- 1. featured_lifters ---------------------------------------------------------------------------------------------
create table if not exists public.featured_lifters (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name              text not null check (char_length(btrim(name)) between 1 and 80),
  photo_path        text check (photo_path is null or char_length(photo_path) <= 200),
  headline          text check (headline is null or char_length(headline) <= 120),
  bio               text check (bio is null or char_length(bio) <= 2000),
  best_squat        numeric check (best_squat is null or (best_squat > 0 and best_squat < 1000)),
  best_bench        numeric check (best_bench is null or (best_bench > 0 and best_bench < 1000)),
  best_deadlift     numeric check (best_deadlift is null or (best_deadlift > 0 and best_deadlift < 1000)),
  best_total        numeric check (best_total is null or (best_total > 0 and best_total < 3000)),
  bests_unit        text not null default 'kg' check (bests_unit in ('kg', 'lb')),
  social_url        text check (social_url is null or (social_url ~* '^https://[^\s]+$' and char_length(social_url) <= 300)),
  agreement_on_file boolean not null default false,
  agreement_date    date,
  agreement_note    text check (agreement_note is null or char_length(agreement_note) <= 2000),
  share_pct         numeric check (share_pct is null or (share_pct >= 0 and share_pct <= 100)),
  is_published      boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists featured_lifters_published_idx on public.featured_lifters (is_published);
-- A lifter's page shows their name and photo, so it goes up only with their agreement on file (and comes down
-- before the agreement tick can come off).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'featured_lifters_published_needs_agreement') then
    alter table public.featured_lifters add constraint featured_lifters_published_needs_agreement
      check (not is_published or agreement_on_file);
  end if;
end $$;

alter table public.featured_lifters enable row level security;

drop policy if exists featured_lifters_select on public.featured_lifters;
create policy featured_lifters_select on public.featured_lifters for select
  using (is_published or (select public.is_admin()));
drop policy if exists featured_lifters_insert on public.featured_lifters;
create policy featured_lifters_insert on public.featured_lifters for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists featured_lifters_update on public.featured_lifters;
create policy featured_lifters_update on public.featured_lifters for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists featured_lifters_delete on public.featured_lifters;
create policy featured_lifters_delete on public.featured_lifters for delete to authenticated
  using ((select public.is_admin()));

-- The public columns only. A table-wide SELECT (Supabase's default grant) would hand out the agreement and the
-- share, so it is taken away and given back column by column. Writes stay table-wide (RLS: admin only); the app's
-- admin writes ask for no row back, so they never need SELECT on the private columns.
revoke select on public.featured_lifters from anon, authenticated;
grant select (id, slug, name, photo_path, headline, bio, best_squat, best_bench, best_deadlift, best_total, bests_unit,
  social_url, is_published, created_at, updated_at) on public.featured_lifters to anon, authenticated;
revoke insert, update, delete on public.featured_lifters from anon;
grant insert, update, delete on public.featured_lifters to authenticated;

comment on column public.featured_lifters.agreement_on_file is
  'true = the lifter''s signed agreement to sell under their name and photo is on file. Admin only, never public. A platform listing can''t be published without it.';
comment on column public.featured_lifters.share_pct is
  'The share (percent) the admin usually agrees with this lifter: pre-fills a new listing''s lifter_share_pct. Admin only.';

-- 2. The photo bucket ----------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'migration-train-like: no Storage here, the lifter-photos bucket was not made';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('lifter-photos', 'lifter-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
  execute 'drop policy if exists lifter_photos_read on storage.objects';
  execute $p$create policy lifter_photos_read on storage.objects for select using (bucket_id = 'lifter-photos')$p$;
  execute 'drop policy if exists lifter_photos_insert on storage.objects';
  execute $p$create policy lifter_photos_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'lifter-photos' and (select public.is_admin()))$p$;
  execute 'drop policy if exists lifter_photos_update on storage.objects';
  execute $p$create policy lifter_photos_update on storage.objects for update to authenticated
    using (bucket_id = 'lifter-photos' and (select public.is_admin())) with check (bucket_id = 'lifter-photos' and (select public.is_admin()))$p$;
  execute 'drop policy if exists lifter_photos_delete on storage.objects';
  execute $p$create policy lifter_photos_delete on storage.objects for delete to authenticated
    using (bucket_id = 'lifter-photos' and (select public.is_admin()))$p$;
end $$;

-- 3. marketplace_programs -----------------------------------------------------------------------------------------
alter table public.marketplace_programs add column if not exists seller text not null default 'coach';
alter table public.marketplace_programs add column if not exists featured_lifter_id uuid;
alter table public.marketplace_programs add column if not exists lifter_share_pct numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_seller_check') then
    alter table public.marketplace_programs add constraint marketplace_programs_seller_check
      check ((seller = 'coach' and featured_lifter_id is null and lifter_share_pct is null)
          or (seller = 'platform' and featured_lifter_id is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_lifter_share_check') then
    alter table public.marketplace_programs add constraint marketplace_programs_lifter_share_check
      check (lifter_share_pct is null or (lifter_share_pct >= 0 and lifter_share_pct <= 100));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'marketplace_programs_featured_lifter_fk') then
    alter table public.marketplace_programs add constraint marketplace_programs_featured_lifter_fk
      foreign key (featured_lifter_id) references public.featured_lifters(id) on delete restrict;
  end if;
end $$;
create index if not exists marketplace_programs_lifter_idx on public.marketplace_programs (featured_lifter_id);

-- The shop reads who sells and under whose name; the share stays private (migration-security-2026-10-20.sql grants
-- this table's SELECT column by column: a column added later is unreadable until granted).
grant select (seller, featured_lifter_id) on public.marketplace_programs to anon, authenticated;

create or replace function public.mp_guard_platform_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
begin
  -- A coach (anyone but an admin or the service role) can't make or change a platform listing.
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      if new.seller is distinct from 'coach' or new.featured_lifter_id is not null or new.lifter_share_pct is not null then
        raise exception 'Only an admin can sell a program under a featured lifter.';
      end if;
    elsif new.seller is distinct from old.seller or new.featured_lifter_id is distinct from old.featured_lifter_id
       or new.lifter_share_pct is distinct from old.lifter_share_pct then
      raise exception 'Only an admin can sell a program under a featured lifter.';
    end if;
  end if;
  -- Going on sale under a person's name needs their agreement on file and a share to pay them.
  if new.seller = 'platform' and new.status = 'published'
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.seller is distinct from new.seller
          or old.featured_lifter_id is distinct from new.featured_lifter_id or old.lifter_share_pct is distinct from new.lifter_share_pct) then
    select is_published, agreement_on_file into l from public.featured_lifters where id = new.featured_lifter_id;
    if not found then
      raise exception 'This listing''s lifter does not exist.';
    end if;
    if not l.agreement_on_file then
      raise exception 'Record the lifter''s agreement before this listing goes on sale.';
    end if;
    if not l.is_published then
      raise exception 'Publish the lifter before this listing goes on sale.';
    end if;
    if new.lifter_share_pct is null then
      raise exception 'Set the lifter''s share before this listing goes on sale.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.mp_guard_platform_listing() from public, anon, authenticated;

drop trigger if exists mp_guard_platform_listing_trig on public.marketplace_programs;
create trigger mp_guard_platform_listing_trig
  before insert or update on public.marketplace_programs
  for each row execute function public.mp_guard_platform_listing();

-- A lifter taken off the site, or whose agreement tick comes off, takes their listings off sale with them.
create or replace function public.featured_lifter_offsale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (not new.is_published or not new.agreement_on_file)
     and (old.is_published is distinct from new.is_published or old.agreement_on_file is distinct from new.agreement_on_file) then
    update public.marketplace_programs set status = 'unpublished', updated_at = now()
     where featured_lifter_id = new.id and seller = 'platform' and status = 'published';
  end if;
  return new;
end;
$$;
revoke all on function public.featured_lifter_offsale() from public, anon, authenticated;

drop trigger if exists featured_lifter_offsale_trig on public.featured_lifters;
create trigger featured_lifter_offsale_trig
  after update on public.featured_lifters
  for each row execute function public.featured_lifter_offsale();

-- 4. program_sales ------------------------------------------------------------------------------------------------
alter table public.program_sales add column if not exists seller text not null default 'coach';
alter table public.program_sales add column if not exists featured_lifter_id uuid;
alter table public.program_sales add column if not exists lifter_payout_cents integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'program_sales_seller_check') then
    alter table public.program_sales add constraint program_sales_seller_check check (seller in ('coach', 'platform'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'program_sales_lifter_payout_check') then
    alter table public.program_sales add constraint program_sales_lifter_payout_check check (lifter_payout_cents >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'program_sales_featured_lifter_fk') then
    alter table public.program_sales add constraint program_sales_featured_lifter_fk
      foreign key (featured_lifter_id) references public.featured_lifters(id) on delete set null;
  end if;
end $$;

-- 5. What the admin reads that nobody else may -------------------------------------------------------------------
create or replace function public.admin_featured_lifters()
returns setof public.featured_lifters
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return query select * from public.featured_lifters order by name;
end;
$$;
revoke all on function public.admin_featured_lifters() from public, anon;
grant execute on function public.admin_featured_lifters() to authenticated;

create or replace function public.admin_listing_shares()
returns table (id uuid, lifter_share_pct numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return query select m.id, m.lifter_share_pct from public.marketplace_programs m where m.seller = 'platform';
end;
$$;
revoke all on function public.admin_listing_shares() from public, anon;
grant execute on function public.admin_listing_shares() to authenticated;

-- 6. Two-factor: the restrictive policy every public table carries (migration-mfa-aal2-2026-10-28.sql, row 60).
do $$
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    drop policy if exists powa_mfa_aal2 on public.featured_lifters;
    create policy powa_mfa_aal2 on public.featured_lifters as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
  end if;
end $$;

commit;

-- Verify (read-only):
--   select count(*) from information_schema.column_privileges where table_schema = 'public' and table_name = 'featured_lifters'
--     and column_name in ('agreement_on_file', 'agreement_date', 'agreement_note', 'share_pct') and grantee in ('anon', 'authenticated')
--     and privilege_type = 'SELECT';                                                    -- 0
--   select id, public, file_size_limit from storage.buckets where id = 'lifter-photos'; -- lifter-photos | true | 2097152
--   Then run sql/STATUS-check.sql: row 101 says true.

-- every foreign key has an index (row 73): the sales column's, added 10 Dec after the first run of this file
create index if not exists program_sales_lifter_idx on public.program_sales (featured_lifter_id);

-- CORRECTED 10 Dec (review REV-S02): lifter_payout_cents was readable by every buyer of their own sale (the table
-- kept its table-wide SELECT). Signed-in users read program_sales column by column, never lifter_payout_cents or
-- platform_fee_cents; the admin reads every column through admin_sales(). The same as
-- migration-review-fixes-2026-12-10.sql (which also adds test_mode and refunded_at to the list).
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

create or replace function public.admin_sales()
returns setof public.program_sales language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ok boolean;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  return query select * from public.program_sales order by created_at desc;
end;
$$;
revoke all on function public.admin_sales() from public, anon;
grant execute on function public.admin_sales() to authenticated;
