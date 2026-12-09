-- =====================================================================
-- migration-push-save-2026-12-09.sql — POWALIFTA. Saving a device for push can't fail because someone else used the
-- same phone or browser first (audit 9 Dec, PROD-03 / NATIVE-04: production has no push device at all).
--
-- A push address (an iPhone's APNs token, a browser's Web Push endpoint) is unique in push_subscriptions. The app
-- saved it with an upsert on that address. When the address already belonged to ANOTHER account (two accounts signed
-- in on one phone, a test account, a coach and their own lifter account), the update half of the upsert hit RLS
-- ("new row violates row-level security policy"): the save failed, and before 9 Dec the app said nothing.
-- save_push_subscription(...) saves it for the caller: the device belongs to whoever is signed in on it now, so a
-- row for the same address under another account is removed first (that account stops getting pushes on a device it
-- is no longer signed in on, which is what should happen). The address shape check (push_endpoint_shape) and every
-- column rule still apply. Signed-in callers only; the caller is the token's user, never an argument.
--
-- What changes for real users: turning notifications on works on a shared device. The app (db.js) calls this and
-- falls back to the old upsert while it isn't there, so nothing breaks before this runs.
-- Needs migration-push-subscriptions.sql + migration-push-platform.sql (rows 5, 6). Idempotent.
-- Tested: test/push-save-sql.test.mjs.
-- =====================================================================
begin;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_platform text, p_user_agent text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ok boolean;
  v_platform text := case when p_platform in ('ios', 'android') then p_platform else 'web' end;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- Two-factor (row 60) as every table's powa_mfa_aal2 policy has it: this function skips RLS, so it asks itself.
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    execute 'select public.powa_mfa_ok()' into v_ok;
    if v_ok is not true then
      raise exception 'aal2_required' using errcode = '42501';
    end if;
  end if;
  if p_endpoint is null or char_length(p_endpoint) > 1000 then
    raise exception 'push_endpoint_bad' using errcode = 'check_violation';
  end if;
  if v_platform = 'web' and (coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '') then
    raise exception 'push_keys_missing' using errcode = 'check_violation';
  end if;
  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id <> v_uid;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, platform)
  values (v_uid, p_endpoint, case when v_platform = 'web' then p_p256dh end, case when v_platform = 'web' then p_auth end,
          left(p_user_agent, 500), v_platform)
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, platform = excluded.platform;
  return true;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text, text) to authenticated;

commit;

-- Check (expect true):
--   select has_function_privilege('authenticated', 'public.save_push_subscription(text,text,text,text,text)', 'execute');
