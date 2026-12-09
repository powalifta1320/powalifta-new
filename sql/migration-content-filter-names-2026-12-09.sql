-- =====================================================================
-- migration-content-filter-names-2026-12-09.sql — POWALIFTA. The word filter the Terms describe, in the database for
-- everything they name (audit 9 Dec, TRUTH-05).
--
-- The Terms: "A word filter stops slurs, sexual content and threats from being posted in clubs, club names, profile
-- names and handles, and stars out everyday swearing". Before this the database checked only club posts and clubs
-- (migration-content-filter.sql); a profile name "kys now", an Instagram handle "kys" and a club display name "kys"
-- all went in through the API, and swearing was starred only in the browser ("what the fuck a lift" was stored).
--
-- Now, with the same BLOCKED list (powa_text_blocked, from app.js FILTER_BLOCKED + FILTER_PHRASES):
--   profiles       name, instagram, tiktok, bio        refused when blocked (content_blocked, as the app's message)
--   club_members   display_name, instagram, tiktok     refused when blocked
-- and the MASKED list (powa_text_mask, generated from app.js FILTER_MASKED: every letter may repeat, whole words
-- only, the first letter kept: "fuck" → "f***") stars everyday swearing where the app stars it:
--   club_posts.caption, clubs.name / city / description, profiles.bio
-- Names and handles are never starred, only refused (app.js checkUserText { name: true }: "Dick" is a name).
-- Only a value being written is checked: a row with an old value saves its other columns as before.
--
-- What changes for real users: nothing for anyone using the app (it already filters the same words). Text written
-- straight to the API is held to the same rules. The app shows content_blocked as its own message (filterErrorText).
-- Change the lists in app.js first, then regenerate both patterns (test/content-filter-sql.test.mjs checks they match).
-- Needs migration-content-filter.sql (powa_text_blocked) and the club / instagram / boards-tiktok migrations.
-- Idempotent. Tested: test/content-filter-sql.test.mjs.
-- =====================================================================
begin;

create or replace function public.powa_text_mask(t text)
returns text
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  norm text;
  pos  int := 1;
  s    int;
  e    int;
  out_ text := t;
  pat  constant text := '\m(?:f+u+c+k+[a-z]*|m+o+t+h+e+r+f+u+c+k+[a-z]*|f+c+k+|f+c+k+i+n+g+|f+u+k+|f+u+k+s+|f+u+k+i+n+[a-z]*|f+k+i+n+g+|s+h+i+t+[a-z]*|b+u+l+l+s+h+i+t+[a-z]*|s+h+i+t+e+|b+i+t+c+h+[a-z]*|b+a+s+t+a+r+d+[a-z]*|a+s+s+h+o+l+e+[a-z]*|a+r+s+e+h+o+l+e+[a-z]*|d+i+c+k+|d+i+c+k+s+|d+i+c+k+h+e+a+d+[a-z]*|p+i+s+s+|p+i+s+s+e+d+|w+a+n+k+[a-z]*|t+w+a+t+[a-z]*|b+o+l+l+o+c+k+s+|p+r+i+c+k+|p+r+i+c+k+s+|p+u+s+s+y+|p+u+s+s+i+e+s+|t+i+t+s+|t+i+t+t+i+e+s+|c+o+c+k+|c+o+c+k+s+)\M';
begin
  if t is null or t = '' then return t; end if;
  -- The same normalising as powa_text_blocked (lower case, 0→o 1→i 3→e 4→a 5→s 7→t @→a $→s); one character for one,
  -- so a match's place is its place in the original text.
  norm := translate(lower(t), '013457@$', 'oieastas');
  if char_length(norm) <> char_length(t) then return t; end if;
  loop
    s := regexp_instr(norm, pat, pos, 1, 0);
    exit when s = 0;
    e := regexp_instr(norm, pat, pos, 1, 1);
    out_ := overlay(out_ placing repeat('*', e - s - 1) from s + 1 for e - s - 1);
    pos := e;
  end loop;
  return out_;
end;
$fn$;

-- Blocked words in a name or handle: refused. Swearing in a bio: starred.
create or replace function public.powa_profile_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if (tg_op = 'INSERT' or new.name is distinct from old.name) and public.powa_text_blocked(new.name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_text_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_text_blocked(new.tiktok)
     or (tg_op = 'INSERT' or new.bio is distinct from old.bio) and public.powa_text_blocked(new.bio) then
    raise exception 'content_blocked' using errcode = 'check_violation',
      hint = 'That has a word we don''t allow on POWALIFTA. Please change it.';
  end if;
  if tg_op = 'INSERT' or new.bio is distinct from old.bio then
    new.bio := public.powa_text_mask(new.bio);
  end if;
  return new;
end;
$fn$;

drop trigger if exists profiles_text_guard on public.profiles;
create trigger profiles_text_guard
  before insert or update of name, instagram, tiktok, bio on public.profiles
  for each row execute function public.powa_profile_text_guard();

create or replace function public.powa_club_member_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) and public.powa_text_blocked(new.display_name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_text_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_text_blocked(new.tiktok) then
    raise exception 'content_blocked' using errcode = 'check_violation',
      hint = 'That has a word we don''t allow on POWALIFTA. Please change it.';
  end if;
  return new;
end;
$fn$;

drop trigger if exists club_members_text_guard on public.club_members;
create trigger club_members_text_guard
  before insert or update of display_name, instagram, tiktok on public.club_members
  for each row execute function public.powa_club_member_text_guard();

-- Club posts and clubs: still refused when blocked (powa_club_text_guard, migration-content-filter.sql), and now
-- swearing is starred as the app stars it. Runs after the block check (trigger names sort: club_..._text_guard, then
-- club_..._text_mask).
create or replace function public.powa_club_text_mask()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if tg_table_name = 'club_posts' then
    new.caption := public.powa_text_mask(new.caption);
  else
    new.name := public.powa_text_mask(new.name);
    new.city := public.powa_text_mask(new.city);
    new.description := public.powa_text_mask(new.description);
  end if;
  return new;
end;
$fn$;

drop trigger if exists club_posts_text_mask on public.club_posts;
create trigger club_posts_text_mask
  before insert or update of caption on public.club_posts
  for each row execute function public.powa_club_text_mask();

drop trigger if exists clubs_text_mask on public.clubs;
create trigger clubs_text_mask
  before insert or update of name, city, description on public.clubs
  for each row execute function public.powa_club_text_mask();

revoke all on function public.powa_profile_text_guard() from public, anon, authenticated;
revoke all on function public.powa_club_member_text_guard() from public, anon, authenticated;
revoke all on function public.powa_club_text_mask() from public, anon, authenticated;

commit;

-- Check (expect: f*** that | true):
--   select public.powa_text_mask('fuck that'), exists (select 1 from pg_trigger where tgname = 'profiles_text_guard');
