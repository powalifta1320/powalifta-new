-- =====================================================================
-- migration-coach-page-2026-12-14.sql — POWALIFTA. A coach's public page for an Instagram bio (14 Dec 2026).
-- STATUS-check.sql row 112.
--
-- The coach writes a page at a short address (powalifta.com/@handle) that takes a lifter from "who is this coach" to
-- applying. What this file adds:
--
--   coach_pages            one row per coach: the handle, published or not, a short line, up to 4 services (name, a
--                          line or two, a free-text price the coach types: POWALIFTA takes no money for it), whether
--                          results / counts are shown, applications on or off. Only that coach reads or writes it.
--   coach_handle_holds     a handle a coach moved away from is held for them for 30 days: nobody else can take it,
--                          and the old address still opens their page. Nobody reads it directly.
--   coach_page_lifters     the LIFTER's choices for their coach's page, one row per (lifter, coach): show my meets
--                          (off until they turn it on), the name shown (their choice, first name and initial by
--                          default), and a short testimonial they write themselves. The coach reads these rows and
--                          picks which testimonials and whose meets to show; the coach never writes the words.
--                          A row can only be started while the lifter is that coach's lifter; it stays when they
--                          leave (a past lifter's words and meets from their time with the coach), and the lifter
--                          can withdraw either at any time (switch off, delete the words, or delete the row).
--
--   coach_page_public(p_handle, p_coach)   anon + signed in. The published page's PUBLIC fields as one JSON object,
--                          or null: an unpublished page, an unknown handle and a hidden coach (directory_hidden, the
--                          admin's switch) all answer the same null, so a look-up tells nobody which handles exist.
--                          The coach themselves gets their own page unpublished too (their preview).
--                          Results: only meets of lifters who turned it on, not hidden by the coach, finished, dated
--                          inside the time the lifter was coached there. Counts: only from 5 lifters up.
--   coach_handle_available(p_handle)       a signed-in coach only, rate limited (rl_bump when it exists): 'ok',
--                          'yours', 'invalid', 'reserved', 'blocked' or 'taken'.
--
-- The rules this file enforces (the app says the same words):
--   - a handle is 3-30 characters of a-z, 0-9, dot and underscore, starts and ends with a letter, digit or
--     underscore, no two dots in a row; stored lower case, so unique without regard to case
--   - reserved words (every top-level page and route, brand words, staff words) are refused: coach_page_reserved()
--   - offensive words are refused by the existing filter (powa_name_blocked: whole words, real names pass); dots and
--     underscores count as spaces, so "big_kys" is two words
--   - changing a handle holds the old one for 30 days (the old link keeps working); at most 3 held at once
--   - published needs a handle; a published page is reachable by its link whether or not the coach is listed in
--     Find a coach (directory_listed stays the separate switch for browsing)
--   - headline, services, testimonials and the lifter's shown name go through the same word filter as bios
--     (powa_text_blocked refuses, powa_text_mask stars everyday swearing)
--   - applications off: coach_applications_open() answers false and a new application is refused in the database too
--
-- Needs: public.profiles (user_type, coach_id, directory_hidden), public.meets with status (migration-meets.sql,
-- migration-meet-calendar-2026-10-22.sql). Uses when present: powa_name_blocked / powa_text_blocked / powa_text_mask
-- (rows 15 and 70), powa_effective_tier (branding on Pro / Premium), rl_bump, program_blocks, coach_applications.
-- Idempotent; one transaction.
-- IT ADDS TABLES: when row 60 (two-factor) is in, this file gives each new table its powa_mfa_aal2 itself; before
-- row 60, run migration-mfa-aal2-2026-10-28.sql after this file, as usual. Re-running migration-mfa-aal2 afterwards is
-- always safe.
--
-- Until this runs: coach-profile.html shows the old profile exactly as before (it asks coach_page_public and falls
-- back on "function not found"); the coach's "My public page" says it switches on with the next update.
-- Tested in PGlite: test/coach-page-sql.test.mjs.
-- Undo (by hand): drop function public.coach_page_public(text, uuid); drop function public.coach_handle_available(text);
--   drop table public.coach_page_lifters; drop table public.coach_handle_holds; drop table public.coach_pages;
--   drop function public.coach_page_reserved(text); drop function public.coach_page_handle_ok(text);
--   drop trigger if exists trg_coach_page_lifter_link on public.profiles;
--   drop trigger if exists trg_coach_applications_page_open on public.coach_applications;
-- =====================================================================
begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'migration-coach-page: public.profiles is missing. Run this in the POWALIFTA project. Nothing was changed.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'directory_hidden') then
    raise exception 'migration-coach-page: profiles.directory_hidden is missing: run migration-directory-hidden.sql first. Nothing was changed.';
  end if;
  if to_regclass('public.meets') is null then
    raise exception 'migration-coach-page: public.meets is missing: run migration-meets.sql first. Nothing was changed.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meets' and column_name = 'status') then
    raise exception 'migration-coach-page: meets.status is missing: run migration-meet-calendar-2026-10-22.sql first. Nothing was changed.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Handles: the shape, the reserved words, the word filter.
-- ---------------------------------------------------------------------
-- The same list as coach-page-core.js RESERVED (test/coach-page.test.mjs checks they match).
create or replace function public.coach_page_reserved(h text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(h, '')) = any (array[
    '404','about','admin','athlete','bring-your-spreadsheet','coach-profile','coach','data','exercises','faq','for-coaches','guide-dots',
    'guide-e1rm','guide-peaking','guide-rpe','guides','index','join','leaderboard','marketplace','open','privacy',
    'reset-password','sheet-preview-phone','switch','terms','tests','tools-attempts','tools-dots','tools-plates','tools-rpe',
    'tools','unsubscribe','vs-google-sheets','api','coach-preview','demo-media','docs','email','fonts','native','plates',
    'site-img','sql','supabase','test','vendor','j','c','u','p','app','apps','www','web','mail','help','support','contact',
    'login','log_in','signin','sign_in','signup','sign_up','logout','register','reset','settings','account','accounts',
    'profile','profiles','me','you','home','dashboard','coaches','athletes','lifter','lifters','team','teams','club','clubs',
    'shop','store','pricing','plans','plan','billing','pay','payments','checkout','blog','news','press','careers','jobs',
    'legal','security','status','sitemap','robots','manifest','favicon','static','assets','public','null','undefined',
    'root','system','staff','official','moderator','mod','owner','powalifta','powa','powa.lifta','powalifta.com',
    'powaliftaapp','powalifta_app','powalifta.app','builtforthebarbell','demo','sam','search','explore','discover',
    'apple','google','instagram','tiktok','new','edit','delete','api_v1','v1','www.powalifta.com'
  ])
$$;
revoke all on function public.coach_page_reserved(text) from public;
grant execute on function public.coach_page_reserved(text) to anon, authenticated, service_role;

-- 'ok', 'invalid', 'reserved' or 'blocked' for a handle as typed (lower-cased, a leading @ dropped first).
create or replace function public.coach_page_handle_ok(p text)
returns text language plpgsql stable set search_path = public as $$
declare
  h text := lower(btrim(coalesce(p, '')));
  b boolean := false;
begin
  h := regexp_replace(h, '^@+', '');
  if h !~ '^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$' or position('..' in h) > 0 then return 'invalid'; end if;
  if public.coach_page_reserved(h) then return 'reserved'; end if;
  if to_regprocedure('public.powa_name_blocked(text)') is not null then
    execute 'select public.powa_name_blocked($1)' into b using translate(h, '._', '  ');
    if b then return 'blocked'; end if;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.coach_page_handle_ok(text) from public;
grant execute on function public.coach_page_handle_ok(text) to authenticated, service_role;

-- A piece of coach- or lifter-written text through the bio's filter: refused when blocked, swearing starred.
create or replace function public.coach_page_text(t text)
returns text language plpgsql stable set search_path = public as $$
declare b boolean := false; out_ text := t;
begin
  if t is null or btrim(t) = '' then return t; end if;
  if to_regprocedure('public.powa_text_blocked(text)') is not null then
    execute 'select public.powa_text_blocked($1)' into b using t;
    if b then raise exception 'content_blocked' using errcode = 'check_violation', hint = 'content_blocked'; end if;
  end if;
  if to_regprocedure('public.powa_text_mask(text)') is not null then
    execute 'select public.powa_text_mask($1)' into out_ using t;
  end if;
  return out_;
end;
$$;
revoke all on function public.coach_page_text(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. The coach's page.
-- ---------------------------------------------------------------------
create table if not exists public.coach_pages (
  coach_id          uuid primary key references public.profiles(id) on delete cascade,
  handle            text unique check (handle is null or (handle ~ '^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$' and position('..' in handle) = 0)),
  published         boolean not null default false,
  headline          text not null default '' check (char_length(headline) <= 90),
  services          jsonb not null default '[]'::jsonb
                    check (jsonb_typeof(services) = 'array' and jsonb_array_length(services) <= 4 and octet_length(services::text) <= 4000),
  link_url          text check (link_url is null or link_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^[:space:]<>"]*)?$' and char_length(link_url) <= 300),
  show_results      boolean not null default true,
  show_counts       boolean not null default true,
  applications_open boolean not null default true,
  handle_set_at     timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint coach_pages_published_needs_handle check (not published or handle is not null)
);
comment on table public.coach_pages is 'A coach''s public page (powalifta.com/@handle). Only the coach reads or writes it; strangers read coach_page_public().';

create table if not exists public.coach_handle_holds (
  handle     text primary key,
  coach_id   uuid not null references public.profiles(id) on delete cascade,
  until      timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists coach_handle_holds_coach on public.coach_handle_holds (coach_id);
comment on table public.coach_handle_holds is 'A handle a coach moved away from: theirs for 30 days (the old link opens their page; nobody else takes it).';

-- The guard: the handle checked and held, the services cleaned, the words filtered, the times kept.
create or replace function public.coach_pages_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_state text;
  v_svc jsonb := '[]'::jsonb;
  v_item jsonb;
  v_name text; v_text text; v_price text;
  v_held int;
begin
  if tg_op = 'UPDATE' then
    new.coach_id := old.coach_id;
    new.created_at := old.created_at;
  else
    if not exists (select 1 from public.profiles p where p.id = new.coach_id and p.user_type = 'coach') then
      raise exception 'Only a coach has a public page.' using errcode = 'check_violation';
    end if;
  end if;
  new.handle := nullif(regexp_replace(lower(btrim(coalesce(new.handle, ''))), '^@+', ''), '');
  if new.handle is not null and (tg_op = 'INSERT' or new.handle is distinct from old.handle) then
    v_state := public.coach_page_handle_ok(new.handle);
    if v_state = 'blocked' then raise exception 'content_blocked' using errcode = 'check_violation', hint = 'content_blocked'; end if;
    if v_state = 'reserved' then raise exception 'handle_reserved' using errcode = 'check_violation'; end if;
    if v_state <> 'ok' then raise exception 'handle_invalid' using errcode = 'check_violation'; end if;
    -- Held for someone else in its 30 days: taken.
    if exists (select 1 from public.coach_handle_holds h where h.handle = new.handle and h.coach_id <> new.coach_id and h.until > now()) then
      raise exception 'handle_taken' using errcode = 'unique_violation';
    end if;
    -- Taking back one of your own held handles frees the hold.
    delete from public.coach_handle_holds h where h.handle = new.handle and (h.coach_id = new.coach_id or h.until <= now());
    new.handle_set_at := now();
  end if;
  -- Moving away from a handle holds it for 30 days (at most 3 held at once: no squatting on a row of names).
  if tg_op = 'UPDATE' and old.handle is not null and new.handle is distinct from old.handle then
    delete from public.coach_handle_holds h where h.until <= now();
    select count(*) into v_held from public.coach_handle_holds h where h.coach_id = new.coach_id;
    if v_held >= 3 then
      raise exception 'handle_changes' using errcode = 'check_violation',
        hint = 'You changed your address 3 times in 30 days. Keep this one, or take back an old one.';
    end if;
    insert into public.coach_handle_holds (handle, coach_id, until) values (old.handle, new.coach_id, now() + interval '30 days')
      on conflict (handle) do update set coach_id = excluded.coach_id, until = excluded.until;
  end if;
  if new.published and new.handle is null then
    raise exception 'handle_needed' using errcode = 'check_violation';
  end if;
  -- The words.
  new.headline := coalesce(public.coach_page_text(btrim(regexp_replace(coalesce(new.headline, ''), '[[:cntrl:]]', ' ', 'g'))), '');
  if jsonb_typeof(new.services) <> 'array' then new.services := '[]'::jsonb; end if;
  for v_item in select value from jsonb_array_elements(new.services) loop
    if jsonb_typeof(v_item) <> 'object' then continue; end if;
    v_name := btrim(regexp_replace(coalesce(v_item->>'name', ''), '[[:cntrl:]]', ' ', 'g'));
    v_text := btrim(regexp_replace(coalesce(v_item->>'text', ''), '[[:cntrl:]]', ' ', 'g'));
    v_price := btrim(regexp_replace(coalesce(v_item->>'price', ''), '[[:cntrl:]]', ' ', 'g'));
    if v_name = '' then continue; end if;
    if char_length(v_name) > 60 or char_length(v_text) > 200 or char_length(v_price) > 40 then
      raise exception 'service_too_long' using errcode = 'check_violation',
        hint = 'A service''s name is at most 60 characters, its line 200 and its price 40.';
    end if;
    v_svc := v_svc || jsonb_build_array(jsonb_build_object('name', public.coach_page_text(v_name), 'text', public.coach_page_text(v_text), 'price', public.coach_page_text(v_price)));
  end loop;
  if jsonb_array_length(v_svc) > 4 then raise exception 'services_max' using errcode = 'check_violation', hint = 'At most 4 services.'; end if;
  new.services := v_svc;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.coach_pages_guard() from public, anon, authenticated;
drop trigger if exists trg_coach_pages_guard on public.coach_pages;
create trigger trg_coach_pages_guard before insert or update on public.coach_pages
  for each row execute function public.coach_pages_guard();

alter table public.coach_pages enable row level security;
alter table public.coach_handle_holds enable row level security;
revoke all on public.coach_pages from anon;
revoke all on public.coach_handle_holds from anon, authenticated;
grant select, insert, update, delete on public.coach_pages to authenticated;

drop policy if exists coach_pages_select on public.coach_pages;
create policy coach_pages_select on public.coach_pages for select to authenticated
  using (coach_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists coach_pages_insert on public.coach_pages;
create policy coach_pages_insert on public.coach_pages for insert to authenticated
  with check (coach_id = (select auth.uid()));
drop policy if exists coach_pages_update on public.coach_pages;
create policy coach_pages_update on public.coach_pages for update to authenticated
  using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
drop policy if exists coach_pages_delete on public.coach_pages;
create policy coach_pages_delete on public.coach_pages for delete to authenticated
  using (coach_id = (select auth.uid()));
-- coach_handle_holds: no policies at all (only the security definer functions above and below touch it).

-- ---------------------------------------------------------------------
-- 3. The lifter's choices for their coach's page.
-- ---------------------------------------------------------------------
create table if not exists public.coach_page_lifters (
  athlete_id              uuid not null references public.profiles(id) on delete cascade,
  coach_id                uuid not null references public.profiles(id) on delete cascade,
  show_results            boolean not null default false,
  display_name            text not null check (char_length(btrim(display_name)) between 1 and 40),
  testimonial             text check (testimonial is null or char_length(btrim(testimonial)) between 1 and 400),
  testimonial_at          timestamptz,
  coach_shows_testimonial boolean not null default false,
  coach_hides_results     boolean not null default false,
  coached_from            date not null default current_date,
  coached_until           date,             -- the day they left (not counted); null while coached
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  primary key (athlete_id, coach_id)
);
create index if not exists coach_page_lifters_coach on public.coach_page_lifters (coach_id);
comment on table public.coach_page_lifters is 'The lifter''s own choices for their coach''s public page: show my meets (off by default), my shown name, my testimonial. The coach only picks which to show.';

create or replace function public.coach_page_lifters_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := (select auth.uid());
  v_from date;
  v_d date;
  v_privileged boolean := me is null or coalesce((select public.is_admin()), false);
begin
  if tg_op = 'INSERT' then
    -- When the coaching started, from the product's own records (the earliest block or program this coach wrote for
    -- this lifter); today when there is none. The lifter can't set it.
    v_from := current_date;
    if to_regclass('public.program_blocks') is not null then
      execute 'select min(coalesce(started_on, created_at::date)) from public.program_blocks where athlete_id = $1 and coach_id = $2'
        into v_d using new.athlete_id, new.coach_id;
      if v_d is not null and v_d < v_from then v_from := v_d; end if;
    end if;
    if to_regclass('public.programs') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'created_at') then
      execute 'select min(created_at::date) from public.programs where athlete_id = $1 and coach_id = $2' into v_d using new.athlete_id, new.coach_id;
      if v_d is not null and v_d < v_from then v_from := v_d; end if;
    end if;
    if not v_privileged then
      new.coached_from := v_from;
      new.coached_until := null;
      new.coach_shows_testimonial := false;
      new.coach_hides_results := false;
    end if;
    new.testimonial_at := case when new.testimonial is not null then now() end;
    new.created_at := now();
  else
    new.athlete_id := old.athlete_id;
    new.coach_id := old.coach_id;
    new.created_at := old.created_at;
    -- coached_until moves only through coach_page_lifter_link (leaving or coming back), never by hand.
    if not v_privileged and coalesce(current_setting('powa.coach_page_link', true), '') <> 'on' then
      new.coached_from := old.coached_from;
      new.coached_until := old.coached_until;
    end if;
    if not v_privileged and me = old.coach_id and me <> old.athlete_id then
      -- The coach: only which testimonial and whose meets show. Never the lifter's words or choices.
      new.show_results := old.show_results;
      new.display_name := old.display_name;
      new.testimonial := old.testimonial;
      new.testimonial_at := old.testimonial_at;
      if new.testimonial is null then new.coach_shows_testimonial := false; end if;
    elsif not v_privileged then
      -- The lifter: everything of theirs, nothing of the coach's. New words wait for the coach to pick them again.
      new.coach_shows_testimonial := old.coach_shows_testimonial;
      new.coach_hides_results := old.coach_hides_results;
      if new.testimonial is distinct from old.testimonial then
        new.testimonial_at := case when new.testimonial is not null then now() end;
        new.coach_shows_testimonial := false;
      else
        new.testimonial_at := old.testimonial_at;
      end if;
    end if;
  end if;
  new.display_name := btrim(regexp_replace(coalesce(new.display_name, ''), '[[:cntrl:]]', ' ', 'g'));
  if to_regprocedure('public.powa_name_blocked(text)') is not null
     and (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) then
    if (select public.powa_name_blocked(new.display_name)) then
      raise exception 'content_blocked' using errcode = 'check_violation', hint = 'content_blocked';
    end if;
  end if;
  if new.testimonial is not null and (tg_op = 'INSERT' or new.testimonial is distinct from old.testimonial) then
    new.testimonial := nullif(btrim(regexp_replace(new.testimonial, '[[:cntrl:]]', ' ', 'g')), '');
    new.testimonial := public.coach_page_text(new.testimonial);
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.coach_page_lifters_guard() from public, anon, authenticated;
drop trigger if exists trg_coach_page_lifters_guard on public.coach_page_lifters;
create trigger trg_coach_page_lifters_guard before insert or update on public.coach_page_lifters
  for each row execute function public.coach_page_lifters_guard();

alter table public.coach_page_lifters enable row level security;
revoke all on public.coach_page_lifters from anon;
grant select, insert, update, delete on public.coach_page_lifters to authenticated;

drop policy if exists coach_page_lifters_select on public.coach_page_lifters;
create policy coach_page_lifters_select on public.coach_page_lifters for select to authenticated
  using (athlete_id = (select auth.uid()) or coach_id = (select auth.uid()));
-- Started only by the lifter, only for the coach they have now.
drop policy if exists coach_page_lifters_insert on public.coach_page_lifters;
create policy coach_page_lifters_insert on public.coach_page_lifters for insert to authenticated
  with check (athlete_id = (select auth.uid())
              and coach_id <> (select auth.uid())
              and coach_id = (select me.coach_id from public.profiles me where me.id = (select auth.uid())));
drop policy if exists coach_page_lifters_update on public.coach_page_lifters;
create policy coach_page_lifters_update on public.coach_page_lifters for update to authenticated
  using (athlete_id = (select auth.uid()) or coach_id = (select auth.uid()))
  with check (athlete_id = (select auth.uid()) or coach_id = (select auth.uid()));
drop policy if exists coach_page_lifters_delete on public.coach_page_lifters;
create policy coach_page_lifters_delete on public.coach_page_lifters for delete to authenticated
  using (athlete_id = (select auth.uid()));

-- Leaving a coach closes the time that counts on their page; coming back opens it again.
create or replace function public.coach_page_lifter_link()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('powa.coach_page_link', 'on', true);
  if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
    update public.coach_page_lifters set coached_until = current_date
     where athlete_id = new.id and coach_id = old.coach_id and coached_until is null;
  end if;
  if new.coach_id is not null and new.coach_id is distinct from old.coach_id then
    update public.coach_page_lifters set coached_until = null where athlete_id = new.id and coach_id = new.coach_id;
  end if;
  perform set_config('powa.coach_page_link', '', true);
  return null;
end;
$$;
revoke all on function public.coach_page_lifter_link() from public, anon, authenticated;
drop trigger if exists trg_coach_page_lifter_link on public.profiles;
create trigger trg_coach_page_lifter_link after update of coach_id on public.profiles
  for each row execute function public.coach_page_lifter_link();

-- ---------------------------------------------------------------------
-- 4. The public read: one JSON object of public fields, or null.
-- ---------------------------------------------------------------------
create or replace function public.coach_page_public(p_handle text default null, p_coach uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  h text;
  v_coach uuid;
  v_moved boolean := false;
  cp public.coach_pages%rowtype;
  pj jsonb;
  v_brand boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_words jsonb := '[]'::jsonb;
  v_lifters int := 0;
  v_counts jsonb := null;
  v_self boolean;
begin
  if p_handle is not null then
    h := regexp_replace(lower(btrim(p_handle)), '^@+', '');
    if h !~ '^[a-z0-9_][a-z0-9._]{1,28}[a-z0-9_]$' then return null; end if;
    select c.coach_id into v_coach from public.coach_pages c where c.handle = h;
    if v_coach is null then
      select hh.coach_id into v_coach from public.coach_handle_holds hh where hh.handle = h and hh.until > now();
      v_moved := v_coach is not null;
    end if;
  else
    v_coach := p_coach;
  end if;
  if v_coach is null then return null; end if;
  select * into cp from public.coach_pages c where c.coach_id = v_coach;
  if not found then return null; end if;
  v_self := coalesce(v_coach = (select auth.uid()), false);
  select to_jsonb(p.*) into pj from public.profiles p
   where p.id = v_coach and p.user_type = 'coach' and (v_self or coalesce(p.directory_hidden, false) = false);
  if pj is null then return null; end if;
  if not cp.published and not v_self then return null; end if;

  if to_regprocedure('public.powa_effective_tier(text, timestamptz)') is not null then
    execute 'select public.powa_effective_tier($1, $2) in (''pro'', ''premium'')' into v_brand
      using pj->>'subscription_tier', nullif(pj->>'subscription_period_end', '')::timestamptz;
  end if;

  if cp.show_results then
    select coalesce(jsonb_agg(to_jsonb(r) order by r.meet_date desc), '[]'::jsonb) into v_results from (
      select l.display_name as name, m.name as meet, m.meet_date, m.federation, m.weight_class,
             m.squat_kg, m.bench_kg, m.deadlift_kg,
             case when m.squat_kg is not null and m.bench_kg is not null and m.deadlift_kg is not null
                  then m.squat_kg + m.bench_kg + m.deadlift_kg end as total,
             (m.squat_kg is not null and m.bench_kg is not null and m.deadlift_kg is not null
              and exists (select 1 from public.meets e where e.athlete_id = m.athlete_id and e.status = 'done' and e.meet_date < m.meet_date
                            and e.squat_kg is not null and e.bench_kg is not null and e.deadlift_kg is not null)
              and m.squat_kg + m.bench_kg + m.deadlift_kg > (select max(e.squat_kg + e.bench_kg + e.deadlift_kg) from public.meets e
                            where e.athlete_id = m.athlete_id and e.status = 'done' and e.meet_date < m.meet_date)) as best_total
        from public.coach_page_lifters l
        join public.meets m on m.athlete_id = l.athlete_id
       where l.coach_id = v_coach and l.show_results and not l.coach_hides_results
         and m.status = 'done' and m.meet_date <= current_date
         and m.meet_date >= l.coached_from and (l.coached_until is null or m.meet_date < l.coached_until)
         and (m.squat_kg is not null or m.bench_kg is not null or m.deadlift_kg is not null)
       order by m.meet_date desc
       limit 12) r;
  end if;

  select coalesce(jsonb_agg(to_jsonb(w) order by w.at desc), '[]'::jsonb) into v_words from (
    select l.display_name as name, l.testimonial as text, l.testimonial_at as at, (l.coached_until is null) as current
      from public.coach_page_lifters l
     where l.coach_id = v_coach and l.coach_shows_testimonial and l.testimonial is not null
     order by l.testimonial_at desc
     limit 6) w;

  if cp.show_counts then
    -- Lifters coached here: on the roster now, plus anyone with a block from this coach or a page row. Shown only from
    -- 5 up, so a small roster reveals nobody.
    if to_regclass('public.program_blocks') is not null then
      execute 'select count(*) from (select id as a from public.profiles where coach_id = $1 and user_type = ''athlete''
                 union select athlete_id from public.program_blocks where coach_id = $1
                 union select athlete_id from public.coach_page_lifters where coach_id = $1) x' into v_lifters using v_coach;
    else
      select count(*) into v_lifters from (select id as a from public.profiles where coach_id = v_coach and user_type = 'athlete'
                 union select athlete_id from public.coach_page_lifters where coach_id = v_coach) x;
    end if;
    if v_lifters >= 5 then v_counts := jsonb_build_object('lifters', v_lifters); end if;
  end if;

  return jsonb_build_object(
    'coach', jsonb_build_object(
      'id', v_coach,
      'name', pj->>'name',
      'bio', pj->>'bio',
      'avatar_url', pj->>'avatar_url',
      'instagram', pj->>'instagram',
      'tiktok', pj->>'tiktok',
      'country_code', pj->>'country_code',
      'since', pj->>'created_at',
      'brand_name', case when v_brand then pj->>'brand_name' end,
      'brand_color', case when v_brand then pj->>'brand_color' end,
      'brand_logo_url', case when v_brand then pj->>'brand_logo_url' end),
    'page', jsonb_build_object(
      'handle', cp.handle,
      'moved', v_moved,
      'published', cp.published,
      'headline', cp.headline,
      'services', cp.services,
      'link_url', cp.link_url,
      'applications_open', cp.applications_open),
    'results', v_results,
    'testimonials', v_words,
    'counts', v_counts);
end;
$$;
revoke all on function public.coach_page_public(text, uuid) from public;
grant execute on function public.coach_page_public(text, uuid) to anon, authenticated;

-- Is this handle free? A signed-in coach only (the editor's live check), rate limited per account.
create or replace function public.coach_handle_available(p_handle text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := (select auth.uid());
  h text := regexp_replace(lower(btrim(coalesce(p_handle, ''))), '^@+', '');
  v_state text;
  v_ok boolean;
begin
  if me is null or not exists (select 1 from public.profiles p where p.id = me and p.user_type = 'coach') then
    raise exception 'Only a coach checks a handle.' using errcode = 'insufficient_privilege';
  end if;
  if to_regprocedure('public.rl_bump(text,text,integer,integer)') is not null then
    select r.allowed into v_ok from public.rl_bump('coach-handle', me::text, 3600, 200) r;
    if v_ok is false then raise exception 'Too many checks. Try again later' using errcode = 'check_violation'; end if;
  end if;
  v_state := public.coach_page_handle_ok(h);
  if v_state <> 'ok' then return v_state; end if;
  if exists (select 1 from public.coach_pages c where c.handle = h and c.coach_id = me) then return 'yours'; end if;
  if exists (select 1 from public.coach_handle_holds hh where hh.handle = h and hh.coach_id = me and hh.until > now()) then return 'yours'; end if;
  if exists (select 1 from public.coach_pages c where c.handle = h)
     or exists (select 1 from public.coach_handle_holds hh where hh.handle = h and hh.until > now()) then return 'taken'; end if;
  return 'ok';
end;
$$;
revoke all on function public.coach_handle_available(text) from public, anon;
grant execute on function public.coach_handle_available(text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Applications off means off (when applications are in: row 61).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.coach_applications_open(uuid)') is not null then
    execute $f$
      create or replace function public.coach_applications_open(p_coach uuid)
      returns boolean language sql stable security definer set search_path = public as $b$
        select exists (select 1 from public.profiles p where p.id = p_coach and p.user_type = 'coach' and coalesce(p.directory_hidden, false) = false)
           and coalesce((select c.applications_open from public.coach_pages c where c.coach_id = p_coach), true)
      $b$;
      revoke all on function public.coach_applications_open(uuid) from public, anon, authenticated;
      grant execute on function public.coach_applications_open(uuid) to service_role;
    $f$;
  end if;
  if to_regclass('public.coach_applications') is not null then
    execute $f$
      create or replace function public.coach_applications_page_open()
      returns trigger language plpgsql security definer set search_path = public as $b$
      begin
        if exists (select 1 from public.coach_pages c where c.coach_id = new.coach_id and not c.applications_open) then
          raise exception 'This coach isn''t taking applications right now.' using errcode = 'P0001';
        end if;
        return new;
      end;
      $b$;
      revoke all on function public.coach_applications_page_open() from public, anon, authenticated;
      drop trigger if exists trg_coach_applications_page_open on public.coach_applications;
      create trigger trg_coach_applications_page_open before insert on public.coach_applications
        for each row execute function public.coach_applications_page_open();
    $f$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6. Two-factor on the new tables, when row 60 is in.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.powa_mfa_ok()') is not null then
    drop policy if exists powa_mfa_aal2 on public.coach_pages;
    create policy powa_mfa_aal2 on public.coach_pages as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
    drop policy if exists powa_mfa_aal2 on public.coach_handle_holds;
    create policy powa_mfa_aal2 on public.coach_handle_holds as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
    drop policy if exists powa_mfa_aal2 on public.coach_page_lifters;
    create policy powa_mfa_aal2 on public.coach_page_lifters as restrictive for all to authenticated
      using ((select public.powa_mfa_ok())) with check ((select public.powa_mfa_ok()));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Proof before commit: a stranger reads nothing but published pages' public fields.
-- ---------------------------------------------------------------------
do $$
begin
  if has_table_privilege('anon', 'public.coach_pages', 'select') or has_table_privilege('anon', 'public.coach_page_lifters', 'select')
     or has_table_privilege('anon', 'public.coach_handle_holds', 'select') then
    raise exception 'migration-coach-page: anon can still read a page table. Nothing was changed.';
  end if;
  if has_function_privilege('anon', 'public.coach_handle_available(text)', 'execute') then
    raise exception 'migration-coach-page: anon can still check handles. Nothing was changed.';
  end if;
end $$;

commit;

-- Verify (read-only):
--   select count(*) filter (where published) as published, count(*) as pages from public.coach_pages;
--   select public.coach_page_public('somehandle');              -- as anon: a published page's public fields, or null
--   select has_table_privilege('anon', 'public.coach_pages', 'select');   -- false
