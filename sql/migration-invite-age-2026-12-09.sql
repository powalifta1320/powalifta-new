-- =====================================================================
-- migration-invite-age-2026-12-09.sql — POWALIFTA. One rule for how long an invite works (audit 9 Dec, PROD-06;
-- PAY-07's server side).
--
-- An unused invite was live for 60 days in two places and forever in the third:
--   invite_preview (the join page, /j/CODE)   60 days: an older link shows "invite not found"
--   guard_invite_seats (the plan's seats)     60 days: an older invite stops holding a seat
--   claim_invite (typing the code, sign-up)   no limit: the same old code still linked the lifter to the coach
-- Now all three read public.powa_invite_days() (60) through powa_invite_live(created_at), and the app can read the
-- same number (rpc powa_invite_days, anon and signed in) instead of keeping its own copy (coach-report.js
-- INVITE_DAYS, app.js getPendingInviteCount: listed for their owners). The three function bodies are otherwise the
-- live ones, unchanged (claim_invite from migration-security-2026-10-20.sql with its rate limit and link flag;
-- invite_preview and guard_invite_seats from migration-security-fixes-2026-10-28.sql, keeping its row-59 marker).
--
-- What changes for real users: an invite older than 60 days no longer links a lifter when its code is typed (the
-- join page already said it was gone). On 9 Dec all 15 unused invites in production were older than that: their
-- coaches send a new link. Keeping 60 days, or picking another number, is the owner's call (one line below).
-- Needs rows 21-59 (the invite and security migrations). Idempotent. Tested: test/invite-age-sql.test.mjs.
-- =====================================================================
begin;

create or replace function public.powa_invite_days()
returns integer language sql immutable set search_path = '' as $$ select 60 $$;
revoke all on function public.powa_invite_days() from public;
grant execute on function public.powa_invite_days() to anon, authenticated;

create or replace function public.powa_invite_live(p_created timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select p_created > now() - make_interval(days => public.powa_invite_days())
$$;
revoke all on function public.powa_invite_live(timestamptz) from public, anon;
grant execute on function public.powa_invite_live(timestamptz) to authenticated;

create or replace function public.claim_invite(invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code  text := upper(trim(coalesce(invite_code, '')));
  v_coach uuid;
  v_ok    boolean;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if v_code = '' then
    raise exception 'Enter a code';
  end if;

  -- Ten tries an hour per account (fail-open before migration-edge-rate-limits).
  if to_regprocedure('public.rl_bump(text,text,integer,integer)') is not null then
    select r.allowed into v_ok from public.rl_bump('claim-invite', auth.uid()::text, 3600, 10) r;
    if v_ok is false then
      raise exception 'Too many tries. Wait a bit and try again' using errcode = 'check_violation';
    end if;
  end if;

  select coach_id into v_coach
    from public.invites
   where code = v_code
     and used = false
     and public.powa_invite_live(created_at)   -- migration-invite-age-2026-12-09.sql: the join page's rule
   for update;

  -- From here on, never raise: the rate-limit count above must survive a wrong guess.
  if not found or v_coach is null or v_coach = auth.uid() then
    return null;
  end if;

  -- Authorize the guarded coach_id write for THIS transaction only.
  perform set_config('powa.link_ok', '1', true);

  update public.profiles
     set coach_id = v_coach
   where id = auth.uid();

  update public.invites
     set used = true
   where code = v_code;

  return v_coach;
end;
$$;
revoke all on function public.claim_invite(text) from public, anon;
grant execute on function public.claim_invite(text) to authenticated;

create or replace function public.invite_preview(p_code text)
returns table (coach_name text, avatar_url text, brand_name text, brand_logo_url text, brand_color text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hdr  json;
  v_hops text[];
  v_ip   text;
  v_ok   boolean;
begin
  -- migration-security-fixes-2026-10-28.sql (STATUS-check row 59): the IP is read in _shared/rate-limit.ts
  -- clientIp's order: cf-connecting-ip (Cloudflare sets it), then the LAST x-forwarded-for hop (the first is
  -- whatever the client sent), then x-real-ip.
  if to_regprocedure('public.rl_bump(text,text,integer,integer)') is not null then
    begin
      v_hdr := nullif(current_setting('request.headers', true), '')::json;
    exception when others then v_hdr := null;
    end;
    select coalesce(array_agg(btrim(h.hop) order by h.n) filter (where btrim(h.hop) <> ''), '{}')
      into v_hops
      from unnest(string_to_array(coalesce(v_hdr->>'x-forwarded-for', ''), ',')) with ordinality as h(hop, n);
    v_ip := coalesce(nullif(btrim(v_hdr->>'cf-connecting-ip'), ''),
                     v_hops[cardinality(v_hops)],
                     nullif(btrim(v_hdr->>'x-real-ip'), ''),
                     'unknown');
    select r.allowed into v_ok from public.rl_bump('invite-preview-all', 'all', 3600, 3000) r;
    if v_ok is false then
      raise exception 'Too many lookups. Try again later' using errcode = 'check_violation';
    end if;
    select r.allowed into v_ok from public.rl_bump('invite-preview', left(v_ip, 64), 3600, 30) r;
    if v_ok is false then
      raise exception 'Too many lookups. Try again later' using errcode = 'check_violation';
    end if;
  end if;

  return query
  select split_part(trim(coalesce(p.name, '')), ' ', 1) as coach_name,
         p.avatar_url,
         case when b.ok then p.brand_name end as brand_name,
         case when b.ok then p.brand_logo_url end as brand_logo_url,
         case when b.ok then p.brand_color end as brand_color
    from public.invites i
    join public.profiles p on p.id = i.coach_id
    cross join lateral (
      select public.powa_effective_tier(p.subscription_tier, p.subscription_period_end) in ('pro', 'premium') as ok
    ) b
   where i.code = upper(trim(coalesce(p_code, '')))
     and i.used = false
     and public.powa_invite_live(i.created_at)
   limit 1;
end;
$$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

create or replace function public.guard_invite_seats()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_tier  text;
  v_limit int;
  v_taken int;
begin
  -- migration-security-fixes-2026-10-28.sql (STATUS-check row 59).
  -- No signed-in user: the service role or the SQL editor (a signed-out write is refused by RLS anyway).
  if auth.uid() is null then
    return new;
  end if;
  -- The server's clock: an invite holds a seat while it is live (powa_invite_days), and can't be dated out of the count.
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  -- Counted: a write that makes a seat, i.e. a new unused invite or a used one made unused again.
  if coalesce(new.used, false) then
    return new;
  end if;
  if tg_op = 'UPDATE' and not coalesce(old.used, false) and new.coach_id is not distinct from old.coach_id then
    return new;
  end if;
  -- Another coach's id: invites_owner refuses the write, and this says nothing about how full their plan is.
  if new.coach_id is distinct from auth.uid() and not public.is_admin() then
    return new;
  end if;
  -- The athlete limit's rules (enforce_athlete_limit), under the same per-coach lock as an invite claim.
  perform pg_advisory_xact_lock(hashtext(new.coach_id::text));
  select public.powa_effective_tier(p.subscription_tier, p.subscription_period_end) into v_tier
    from public.profiles p
   where p.id = new.coach_id;
  v_limit := case coalesce(v_tier, 'free')
    when 'basic'   then 10
    when 'pro'     then 25
    when 'premium' then null   -- unlimited
    else 3                     -- free / unknown
  end;
  if v_limit is null then
    return new;
  end if;
  select (select count(*) from public.profiles p where p.coach_id = new.coach_id)
       + (select count(*) from public.invites i
           where i.coach_id = new.coach_id
             and not coalesce(i.used, false)
             and public.powa_invite_live(i.created_at)
             and (tg_op = 'INSERT' or i.code is distinct from old.code))
    into v_taken;
  if v_taken >= v_limit then
    raise exception 'INVITE_LIMIT_REACHED: this coach is at their plan limit (% athletes, counting unused invites). Delete an unused invite or upgrade to add more.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_invite_seats() from public, anon, authenticated;


commit;

-- Check (expect 60, true):
--   select public.powa_invite_days(), position('powa_invite_live' in (select prosrc from pg_proc where oid = 'public.claim_invite(text)'::regprocedure)) > 0;
