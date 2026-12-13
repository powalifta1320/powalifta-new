-- ============================================================
-- POWALIFTA: a paid program always reaches an account, and the "You bought it" email goes once
-- (13 Dec 2026; STATUS-check row 106; tested: test/purchase-safety-sql.test.mjs)
--
-- Before this file a paid Lemon Squeezy order could vanish: the webhook matched the buyer only by the checkout email,
-- answered 404 when no account had it (a buyer who typed another email, or who had no account yet), Lemon Squeezy
-- retried a few times and gave up, and the order was only in a function log that lasts a day.
--
-- What this file adds:
--   1. program_checkouts: one row per Buy tap, made by program_checkout_start(listing) for the signed-in account
--      (auth.uid(), never a client value). Its random token rides the checkout URL; the webhook finds the account by
--      it, so the program reaches the account that tapped Buy whatever email was typed at checkout. A token can only
--      point at the account that made it, so passing one buys nothing for anyone else. Also: a listing taken off
--      sale between the tap and the payment is still delivered to that buyer (it was on sale when they tapped).
--      The buyer reads their own rows (none of anyone else's); nobody writes them except through the function.
--   2. program_sale_holds: a paid order that could not become a sale (no account for the email, listing gone or not
--      on sale, a checkout that failed its checks). Never lost: the admin reads them (admin.html, Payouts, "Paid, not
--      delivered") and the hourly owner alert lists new ones. Admin only.
--   3. claim_held_purchases(): the signed-in account takes every held order paid with ITS OWN CONFIRMED email (a buyer
--      who paid before signing up gets the program the moment they sign in). Only holds of kind 'no_account'.
--   4. admin_hold_deliver(hold, email) / admin_hold_close(hold, note): the admin's two buttons on a hold.
--   5. program_sales.purchase_email_at (the "You bought it" email, once per sale: the edge function sets it with
--      "where purchase_email_at is null" before sending) and checkout_email (the email typed at checkout, when it
--      differs from the account's: the email goes there too). Both stay private: signed-in users read program_sales
--      column by column (migration-review-fixes-2026-12-10.sql) and these two are not in that list.
--   6. owner_alerts_sent (row 71) also takes kind 'hold': the hourly owner alert lists each new hold once (the
--      constraint names every kind, row 108's 'referral' and 'reward' too, so the order the two files run in doesn't matter).
--   7. referral_reward_claims.emails_sent + referral_reward_email_claim(): the referral reward email once per claim and
--      decision (only where that table exists).
--   Two NEW TABLES: re-run migration-mfa-aal2-2026-10-28.sql after this file (STATUS row 60 reads false until then).
--
-- Run AFTER migration-marketplace*.sql, migration-train-like-2026-12-10.sql, migration-review-fixes-2026-12-10.sql and
-- migration-apple-programs-2026-12-13.sql (rows 101, 103, 104). Idempotent: safe to run twice. One transaction.
-- The app copes before it runs: Buy goes to checkout without a token (the webhook matches by email, as before), and a
-- paid order it can't match is written to the error log (admin.html, Logs) instead of a hold.
-- ============================================================
begin;

-- 5. The sale's two new columns ---------------------------------------------------------------------------------
alter table public.program_sales add column if not exists purchase_email_at timestamptz;
alter table public.program_sales add column if not exists checkout_email text;
comment on column public.program_sales.purchase_email_at is 'When the "You bought it" email was sent (claimed before sending: once per sale). Private.';
comment on column public.program_sales.checkout_email is 'The email typed at checkout when it differs from the account''s. Private.';

-- 1. Checkouts ------------------------------------------------------------------------------------------------------
create table if not exists public.program_checkouts (
  token                  uuid primary key default gen_random_uuid(),
  user_id                uuid not null references public.profiles(id) on delete cascade,
  marketplace_program_id uuid not null references public.marketplace_programs(id) on delete cascade,
  created_at             timestamptz not null default now(),
  used_at                timestamptz
);
create index if not exists program_checkouts_user_idx on public.program_checkouts (user_id, created_at desc);
create index if not exists program_checkouts_listing_idx on public.program_checkouts (marketplace_program_id);
alter table public.program_checkouts enable row level security;
drop policy if exists program_checkouts_select on public.program_checkouts;
create policy program_checkouts_select on public.program_checkouts for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.program_checkouts from anon;
revoke insert, update, delete on public.program_checkouts from authenticated;

create or replace function public.program_checkout_start(p_listing uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_tok   uuid;
  v_ok    boolean;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  if not exists (select 1 from public.marketplace_programs where id = p_listing and status = 'published') then
    raise exception 'This program is not on sale.' using errcode = 'P0002';
  end if;
  -- A tap is a row: 30 an hour is far past any real buyer.
  if (select count(*) from public.program_checkouts where user_id = v_uid and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Too many checkouts in an hour. Try again later.' using errcode = '54000';
  end if;
  -- Old unused taps are of no use to anyone.
  delete from public.program_checkouts where user_id = v_uid and used_at is null and created_at < now() - interval '30 days';
  insert into public.program_checkouts (user_id, marketplace_program_id) values (v_uid, p_listing) returning token into v_tok;
  return v_tok;
end;
$$;
revoke all on function public.program_checkout_start(uuid) from public, anon;
grant execute on function public.program_checkout_start(uuid) to authenticated;

-- 2. Holds ----------------------------------------------------------------------------------------------------------
create table if not exists public.program_sale_holds (
  id                     uuid primary key default gen_random_uuid(),
  provider               text not null default 'lemonsqueezy' check (provider in ('lemonsqueezy', 'apple')),
  ls_order_id            text unique,
  apple_transaction_id   text unique,
  marketplace_program_id uuid references public.marketplace_programs(id) on delete set null,
  buyer_id               uuid references public.profiles(id) on delete set null,
  checkout_email         text,
  amount_cents           integer,
  reason                 text not null check (reason in ('no_account', 'no_listing', 'not_on_sale', 'checkout_check', 'variant', 'amount')),
  detail                 text,
  sale                   jsonb,
  test_mode              boolean not null default false,
  created_at             timestamptz not null default now(),
  emailed_at             timestamptz,
  resolved_at            timestamptz,
  resolved_sale_id       uuid,
  resolution             text
);
create index if not exists program_sale_holds_open_idx on public.program_sale_holds (created_at) where resolved_at is null;
create index if not exists program_sale_holds_email_idx on public.program_sale_holds (lower(checkout_email)) where resolved_at is null;
create index if not exists program_sale_holds_listing_idx on public.program_sale_holds (marketplace_program_id);
create index if not exists program_sale_holds_buyer_idx on public.program_sale_holds (buyer_id);
alter table public.program_sale_holds enable row level security;
drop policy if exists program_sale_holds_admin on public.program_sale_holds;
create policy program_sale_holds_admin on public.program_sale_holds for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.program_sale_holds from anon;

-- A hold becomes a sale for one account (internal: the claim and the admin's Deliver call it).
create or replace function public._program_hold_to_sale(p_hold uuid, p_buyer uuid, p_how text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  h     record;
  s     jsonb;
  v_l   record;
  v_id  uuid;
  v_ev  text;
begin
  select * into h from public.program_sale_holds where id = p_hold for update;
  if not found then raise exception 'No such hold.' using errcode = 'P0002'; end if;
  if h.resolved_at is not null then return h.resolved_sale_id; end if;
  s := h.sale;
  if s is null or h.marketplace_program_id is null then
    raise exception 'This hold has no listing to deliver. Use Marketplace, Deliver manually.' using errcode = 'P0001';
  end if;
  select id, coach_id, seller, featured_lifter_id into v_l from public.marketplace_programs where id = h.marketplace_program_id;
  if not found then raise exception 'The listing is gone. Refund the order.' using errcode = 'P0002'; end if;
  -- An Apple hold keys on its transaction (the sale's apple_transaction_id), a Lemon Squeezy one on the order.
  v_ev := case when h.provider = 'apple' then null else coalesce(nullif(s->>'ls_event_id', ''), 'hold-' || h.id::text) end;
  insert into public.program_sales (marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents,
      lifter_payout_cents, seller, featured_lifter_id, payout_status, test_mode, provider, ls_order_id, ls_event_id, checkout_email,
      apple_transaction_id, store_fee_bps, store_fee_cents)
    values (v_l.id, p_buyer, v_l.coach_id, coalesce((s->>'amount_cents')::integer, 0), coalesce((s->>'platform_fee_cents')::integer, 0),
      coalesce((s->>'coach_payout_cents')::integer, 0), coalesce((s->>'lifter_payout_cents')::integer, 0), coalesce(v_l.seller, 'coach'),
      case when v_l.seller = 'platform' then v_l.featured_lifter_id end, 'pending', h.test_mode, h.provider,
      h.ls_order_id, v_ev, h.checkout_email, h.apple_transaction_id,
      coalesce((s->>'store_fee_bps')::integer, 0), coalesce((s->>'store_fee_cents')::integer, 0))
    on conflict do nothing
    returning id into v_id;
  if v_id is null then   -- already a sale for this order (delivered by hand before): point the hold at it
    select id into v_id from public.program_sales
     where (h.ls_order_id is not null and ls_order_id = h.ls_order_id) or (v_ev is not null and ls_event_id = v_ev)
        or (h.apple_transaction_id is not null and apple_transaction_id = h.apple_transaction_id) limit 1;
  elsif not h.test_mode then
    update public.marketplace_programs set sold_count = coalesce(sold_count, 0) + 1, updated_at = now() where id = v_l.id;
  end if;
  update public.program_sale_holds set resolved_at = now(), resolved_sale_id = v_id, buyer_id = p_buyer, resolution = left(p_how, 200)
    where id = h.id;
  return v_id;
end;
$$;
revoke all on function public._program_hold_to_sale(uuid, uuid, text) from public, anon, authenticated;

-- 3. The buyer takes what was paid with their own confirmed email ---------------------------------------------------
create or replace function public.claim_held_purchases()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
  v_conf  boolean := false;
  h       record;
  v_out   jsonb := '[]'::jsonb;
  v_sale  uuid;
begin
  if v_uid is null then return jsonb_build_object('claimed', 0, 'programs', '[]'::jsonb); end if;
  -- The account's email, only once confirmed: nobody signs up with a buyer's address to take their program.
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at') then
    execute 'select lower(email), email_confirmed_at is not null from auth.users where id = $1' into v_email, v_conf using v_uid;
  end if;
  if v_email is null or not v_conf then return jsonb_build_object('claimed', 0, 'programs', '[]'::jsonb); end if;
  for h in select id, marketplace_program_id from public.program_sale_holds
            where resolved_at is null and reason = 'no_account' and sale is not null and lower(checkout_email) = v_email
            order by created_at limit 20 loop
    begin
      v_sale := public._program_hold_to_sale(h.id, v_uid, 'claimed by the buyer at sign-in');
      v_out := v_out || jsonb_build_object('marketplace_program_id', h.marketplace_program_id, 'sale_id', v_sale);
    exception when others then
      -- one bad hold (its listing deleted) never stops the rest; the admin still sees it open
      null;
    end;
  end loop;
  return jsonb_build_object('claimed', jsonb_array_length(v_out), 'programs', v_out);
end;
$$;
revoke all on function public.claim_held_purchases() from public, anon;
grant execute on function public.claim_held_purchases() to authenticated;

-- 4. The admin's two buttons ----------------------------------------------------------------------------------------
create or replace function public.admin_hold_deliver(p_hold uuid, p_email text)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_buyer uuid;
  v_ok    boolean;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'admins only' using errcode = '42501'; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  select id into v_buyer from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if v_buyer is null then raise exception 'No POWALIFTA account has that email.' using errcode = 'P0002'; end if;
  return public._program_hold_to_sale(p_hold, v_buyer, 'delivered by the admin');
end;
$$;
revoke all on function public.admin_hold_deliver(uuid, text) from public, anon;
grant execute on function public.admin_hold_deliver(uuid, text) to authenticated;

create or replace function public.admin_hold_close(p_hold uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare v_ok boolean;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'admins only' using errcode = '42501'; end if;
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then raise exception 'aal2_required' using errcode = '42501'; end if;
  end if;
  update public.program_sale_holds set resolved_at = now(), resolution = left(coalesce(nullif(btrim(p_note), ''), 'closed by the admin'), 200)
    where id = p_hold and resolved_at is null;
end;
$$;
revoke all on function public.admin_hold_close(uuid, text) from public, anon;
grant execute on function public.admin_hold_close(uuid, text) to authenticated;

-- 6. The hourly owner alert tells each new hold once: owner_alerts_sent takes kind 'hold' (row 71's table, if it exists).
do $$
begin
  if to_regclass('public.owner_alerts_sent') is not null then
    alter table public.owner_alerts_sent drop constraint if exists owner_alerts_sent_kind_check;
    -- every kind any file uses (row 108 adds 'referral' and 'reward'): whichever runs last keeps them all
    alter table public.owner_alerts_sent add constraint owner_alerts_sent_kind_check check (kind in ('report', 'listing', 'referral', 'reward', 'hold'));
  end if;
end $$;

-- 7. The referral reward email (edge function send-referral-reward), once per claim and decision: the function claims
--    the decision here before sending. Only where the referral reward table exists (migration-referral-rewards.sql).
do $$
begin
  if to_regclass('public.referral_reward_claims') is not null then
    alter table public.referral_reward_claims add column if not exists emails_sent text[] not null default '{}';
    execute $f$
      create or replace function public.referral_reward_email_claim(p_claim uuid, p_decision text, p_undo boolean default false)
      returns boolean language plpgsql volatile security definer set search_path = public, pg_temp as $b$
      declare v_id uuid;
      begin
        if p_decision not in ('approved', 'declined', 'revoked') then return false; end if;
        if p_undo then
          update public.referral_reward_claims set emails_sent = array_remove(emails_sent, p_decision) where id = p_claim;
          return true;
        end if;
        update public.referral_reward_claims set emails_sent = array_append(emails_sent, p_decision)
         where id = p_claim and not (p_decision = any(emails_sent)) returning id into v_id;
        return v_id is not null;
      end; $b$
    $f$;
    revoke all on function public.referral_reward_email_claim(uuid, text, boolean) from public, anon, authenticated;
    grant execute on function public.referral_reward_email_claim(uuid, text, boolean) to service_role;
  end if;
end $$;

commit;
