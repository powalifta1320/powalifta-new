-- ============================================================
-- POWALIFTA: Find a coach lists only coaches with a bio who said yes (2026-12-13, decision D30)
--
-- The owner, 13 Dec: "only coaches with a bio, and they need to put in permission to be displayed".
-- Before this, list_public_coaches() returned every coach that wasn't directory_hidden, so Find a coach and the public
-- coach-profile.html showed test accounts and coaches with "No bio yet." (audit LIFTER-17).
--
--   1. profiles.directory_listed boolean not null default false: the coach's own "Show me in Find a coach" switch.
--      Nobody is listed until they turn it on. It is the coach's own column: they write it on their own row through
--      the existing profiles_update policy (it is not one of the privileged columns the guard freezes).
--   2. list_public_coaches(): the same safe columns as before (migration-boards-tiktok.sql), plus directory_listed,
--      and only
--        - a coach who turned it on, has a bio that isn't blank, and isn't directory_hidden (the admin's switch); or
--        - the caller's own coach (a lifter's Coach tab and their coach's profile page work whatever the coach chose); or
--        - the caller themselves (a coach previews their own public page before turning it on).
--      The app's Find a coach keeps only rows with directory_listed true and a bio (app.js coachListedInDirectory), so the
--      last two never show there. coach-profile.html reads the same list: an unlisted coach's page says "Coach not
--      found" to strangers.
--   3. It PROVES the result before committing: as anon, a coach without the switch or without a bio isn't returned.
--
-- Until this runs: the RPC has no directory_listed column, so the app lists nobody in Find a coach ("No coaches listed
-- yet" with what to do instead), and a coach's switch save keeps the rest of the save and says it switches on with the
-- next update (db.js updateProfile drops the missing column).
--
-- Idempotent, one transaction. Run AFTER migration-boards-tiktok.sql (tiktok) and migration-directory-hidden.sql.
-- STATUS-check.sql row 107.
-- Undo, if ever needed: run the list_public_coaches block of migration-boards-tiktok.sql again (the column can stay).
-- ============================================================

begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles is missing: run this in the POWALIFTA project.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'tiktok') then
    raise exception 'profiles.tiktok is missing: run migration-boards-tiktok.sql first.';
  end if;
end $$;

-- 1. The coach's own switch, off for everyone.
alter table public.profiles add column if not exists directory_listed boolean not null default false;
alter table public.profiles add column if not exists directory_hidden boolean not null default false;
comment on column public.profiles.directory_listed is
  'D30: the coach''s own "Show me in Find a coach". Listed only when true, with a bio, and not directory_hidden.';

-- 2. The directory. The return type gains a column, so the function is dropped and made again, with its grants.
drop function if exists public.list_public_coaches();
create function public.list_public_coaches()
returns table (id uuid, name text, bio text, avatar_url text, country_code text, instagram text, tiktok text, created_at timestamptz,
               directory_listed boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.bio, p.avatar_url, p.country_code, p.instagram, p.tiktok, p.created_at,
         (p.directory_listed and coalesce(p.directory_hidden, false) = false and length(btrim(coalesce(p.bio, ''))) > 0) as directory_listed
    from public.profiles p
   where p.user_type = 'coach'
     and ((p.directory_listed and coalesce(p.directory_hidden, false) = false and length(btrim(coalesce(p.bio, ''))) > 0)
          or p.id = (select me.coach_id from public.profiles me where me.id = (select auth.uid()))
          or p.id = (select auth.uid()))
   order by p.created_at
$$;
revoke all on function public.list_public_coaches() from public;
grant execute on function public.list_public_coaches() to anon, authenticated;

-- 3. Proof, as a stranger (anon): every row returned is listed, has a bio and isn't hidden.
do $$
declare bad int;
begin
  perform set_config('request.jwt.claims', '', true);
  select count(*) into bad
    from public.list_public_coaches() c join public.profiles p on p.id = c.id
   where not (p.directory_listed and coalesce(p.directory_hidden, false) = false and length(btrim(coalesce(p.bio, ''))) > 0);
  if bad > 0 then
    raise exception 'list_public_coaches() still returns % coach(es) who did not say yes or have no bio: nothing changed.', bad;
  end if;
end $$;

commit;

-- Verify (optional):
-- select count(*) filter (where directory_listed) as listed, count(*) as coaches from public.profiles where user_type = 'coach';
-- select * from public.list_public_coaches() limit 5;   -- as anon: only coaches who turned it on, each with a bio
