-- =====================================================================
-- migration-review-fixes-2026-12-10.sql — POWALIFTA. The independent review of 10 Dec (database, payments,
-- security: REV-S01..S08), for a database that already ran the 9-10 Dec files. Each section names its finding.
-- The original files are corrected too, so a fresh database built from them ends the same as one that runs this.
--
-- Run AFTER every 9-10 Dec migration (content-filter-names, train-like, coach-takes-slot, marketplace-checkout,
-- owner-alerts). Idempotent: safe to run twice. STATUS-check row 103. Tested: test/review-fixes-sql.test.mjs.
-- The app copes before and after it runs (each client change says how).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- REV-S03  A sign-up never fails over a name; real names are not slurs.
-- Before: the profile INSERT that sign-up makes (handle_new_user, from Google / Apple / the form) was refused when
-- the name matched the blocked list, and stems such as fagg*, slut*, nigg* matched surnames ("Federico Faggin",
-- "Irina Slutskaya", "Hans Nigg"), plus Kike (Enrique) and Coon: "Database error saving new user".
-- Now: whole words only, accents dropped first; those slurs are listed in full, never as stems; names, handles and
-- club display names use the name list (Kike and Coon pass there, not in posts or bios); the profile INSERT does
-- not check the name at all (a changed name is checked). Generated from app.js FILTER_BLOCKED / FILTER_NAME_OK /
-- FILTER_PHRASES (test/content-filter-sql.test.mjs checks they match).
-- ---------------------------------------------------------------------
create or replace function public.powa_text_fold(t text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  -- Accents dropped (both cases, one character for one), lower case, number swaps undone (the same reading as app.js
  -- _filterNorm). One character for one, so powa_text_mask can star in place.
  select translate(lower(translate(t, 'àÀáÁâÂãÃäÄåÅāĀăĂąĄçÇćĆĉĈčČďĎđĐèÈéÉêÊëËēĒĕĔėĖęĘěĚĝĜğĞġĠģĢĥĤìÌíÍîÎïÏĩĨīĪĭĬįĮıIĵĴķĶĺĹļĻľĽłŁñÑńŃņŅňŇòÒóÓôÔõÕöÖøØōŌŏŎőŐŕŔřŘśŚŝŜşŞšŠţŢťŤùÙúÚûÛüÜũŨūŪŭŬůŮűŰųŲŵŴýÝÿŸŷŶźŹżŻžŽ', 'aaaaaaaaaaaaaaaaaaccccccccddddeeeeeeeeeeeeeeeeeegggggggghhiiiiiiiiiiiiiiiiiijjkkllllllllnnnnnnnnoooooooooooooooooorrrrssssssssttttuuuuuuuuuuuuuuuuuuuuwwyyyyyyzzzzzz')), '013457@$', 'oieastas');
$fn$;

create or replace function public.powa_text_blocked(t text)
returns boolean
language sql
immutable
set search_path = public
as $fn$
  select coalesce(public.powa_text_fold(t) ~ '\m(?:(?:n+i+g+g+e+r+|n+i+g+g+e+r+s+|n+i+g+g+e+r+i+s+h+|n+i+g+g+a+|n+i+g+g+a+s+|n+i+g+g+a+z+|n+i+g+g+a+h+|n+i+g+g+a+h+s+|n+i+g+g+u+h+|s+a+n+d+n+i+g+g+[a-z]*|n+i+g+a+|n+i+g+a+s+|f+a+g+g+o+t+|f+a+g+g+o+t+s+|f+a+g+g+o+t+r+y+|f+a+g+g+y+|f+a+g+g+i+t+|f+a+g+g+i+t+s+|f+a+g+|f+a+g+s+|r+e+t+a+r+d+[a-z]*|t+r+a+n+n+y+|t+r+a+n+n+i+e+s+|k+i+k+e+|k+i+k+e+s+|s+p+i+c+|s+p+i+c+s+|c+h+i+n+k+|c+h+i+n+k+s+|g+o+o+k+|g+o+o+k+s+|w+e+t+b+a+c+k+[a-z]*|p+a+k+i+|p+a+k+i+s+|r+a+g+h+e+a+d+[a-z]*|t+o+w+e+l+h+e+a+d+[a-z]*|c+o+o+n+|c+o+o+n+s+|b+e+a+n+e+r+[a-z]*|c+u+n+t+|c+u+n+t+s+|c+u+n+t+y+|c+u+n+t+i+n+g+|s+l+u+t+|s+l+u+t+s+|s+l+u+t+t+y+|s+l+u+t+t+i+s+h+|w+h+o+r+e+|w+h+o+r+e+s+|w+h+o+r+e+d+|w+h+o+r+i+n+g+|w+h+o+r+i+s+h+|p+o+r+n+|p+o+r+n+s+|p+o+r+n+o+|p+o+r+n+o+s+|p+o+r+n+h+u+b+|p+o+r+n+s+t+a+r+[a-z]*|p+o+r+n+o+g+r+a+p+h+[a-z]*|n+u+d+e+s+|o+n+l+y+f+a+n+s+|b+l+o+w+j+o+b+[a-z]*|h+a+n+d+j+o+b+[a-z]*|d+i+l+d+o+[a-z]*|c+u+m+|c+u+m+s+h+o+t+[a-z]*|r+a+p+e+|r+a+p+e+d+|r+a+p+e+s+|r+a+p+i+n+g+|r+a+p+i+s+t+|r+a+p+i+s+t+s+|p+e+d+o+|p+e+d+o+s+|p+e+d+o+p+h+i+l+[a-z]*|p+a+e+d+o+|p+a+e+d+o+s+|p+a+e+d+o+p+h+i+l+[a-z]*|m+o+l+e+s+t+[a-z]*|k+y+s+)|k+i+l+l+\s+y+o+u+r+s+e+l+f+|k+i+l+l+\s+u+r+s+e+l+f+|k+i+l+l+\s+y+o+u+r+\s+s+e+l+f+|h+a+n+g+\s+y+o+u+r+s+e+l+f+|n+e+c+k+\s+y+o+u+r+s+e+l+f+|h+e+i+l+\s+h+i+t+l+e+r+|s+i+e+g+\s+h+e+i+l+)\M', false);
$fn$;

-- A name, a handle or a club display name: the same whole words minus the ones that are also real names (app.js
-- FILTER_NAME_OK: Kike, Coon).
create or replace function public.powa_name_blocked(t text)
returns boolean
language sql
immutable
set search_path = public
as $fn$
  select coalesce(public.powa_text_fold(t) ~ '\m(?:(?:n+i+g+g+e+r+|n+i+g+g+e+r+s+|n+i+g+g+e+r+i+s+h+|n+i+g+g+a+|n+i+g+g+a+s+|n+i+g+g+a+z+|n+i+g+g+a+h+|n+i+g+g+a+h+s+|n+i+g+g+u+h+|s+a+n+d+n+i+g+g+[a-z]*|n+i+g+a+|n+i+g+a+s+|f+a+g+g+o+t+|f+a+g+g+o+t+s+|f+a+g+g+o+t+r+y+|f+a+g+g+y+|f+a+g+g+i+t+|f+a+g+g+i+t+s+|f+a+g+|f+a+g+s+|r+e+t+a+r+d+[a-z]*|t+r+a+n+n+y+|t+r+a+n+n+i+e+s+|s+p+i+c+|s+p+i+c+s+|c+h+i+n+k+|c+h+i+n+k+s+|g+o+o+k+|g+o+o+k+s+|w+e+t+b+a+c+k+[a-z]*|p+a+k+i+|p+a+k+i+s+|r+a+g+h+e+a+d+[a-z]*|t+o+w+e+l+h+e+a+d+[a-z]*|b+e+a+n+e+r+[a-z]*|c+u+n+t+|c+u+n+t+s+|c+u+n+t+y+|c+u+n+t+i+n+g+|s+l+u+t+|s+l+u+t+s+|s+l+u+t+t+y+|s+l+u+t+t+i+s+h+|w+h+o+r+e+|w+h+o+r+e+s+|w+h+o+r+e+d+|w+h+o+r+i+n+g+|w+h+o+r+i+s+h+|p+o+r+n+|p+o+r+n+s+|p+o+r+n+o+|p+o+r+n+o+s+|p+o+r+n+h+u+b+|p+o+r+n+s+t+a+r+[a-z]*|p+o+r+n+o+g+r+a+p+h+[a-z]*|n+u+d+e+s+|o+n+l+y+f+a+n+s+|b+l+o+w+j+o+b+[a-z]*|h+a+n+d+j+o+b+[a-z]*|d+i+l+d+o+[a-z]*|c+u+m+|c+u+m+s+h+o+t+[a-z]*|r+a+p+e+|r+a+p+e+d+|r+a+p+e+s+|r+a+p+i+n+g+|r+a+p+i+s+t+|r+a+p+i+s+t+s+|p+e+d+o+|p+e+d+o+s+|p+e+d+o+p+h+i+l+[a-z]*|p+a+e+d+o+|p+a+e+d+o+s+|p+a+e+d+o+p+h+i+l+[a-z]*|m+o+l+e+s+t+[a-z]*|k+y+s+)|k+i+l+l+\s+y+o+u+r+s+e+l+f+|k+i+l+l+\s+u+r+s+e+l+f+|k+i+l+l+\s+y+o+u+r+\s+s+e+l+f+|h+a+n+g+\s+y+o+u+r+s+e+l+f+|n+e+c+k+\s+y+o+u+r+s+e+l+f+|h+e+i+l+\s+h+i+t+l+e+r+|s+i+e+g+\s+h+e+i+l+)\M', false);
$fn$;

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
  -- The same normalising as powa_text_blocked (powa_text_fold: accents dropped, lower case, number swaps undone); one
  -- character for one, so a match's place is its place in the original text.
  norm := public.powa_text_fold(t);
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

-- Blocked words in a handle or a changed name: refused (the name list: whole words, real names pass). Never on the
-- INSERT that sign-up makes: the sign-up trigger copies the name Google, Apple or the form gave, and a refusal there
-- fails the whole sign-up ("Database error saving new user"; review 10 Dec, REV-S03). Swearing in a bio: starred.
create or replace function public.powa_profile_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if tg_op = 'UPDATE' and new.name is distinct from old.name and public.powa_name_blocked(new.name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_name_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_name_blocked(new.tiktok)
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

create or replace function public.powa_club_member_text_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) and public.powa_name_blocked(new.display_name)
     or (tg_op = 'INSERT' or new.instagram is distinct from old.instagram) and public.powa_name_blocked(new.instagram)
     or (tg_op = 'INSERT' or new.tiktok is distinct from old.tiktok) and public.powa_name_blocked(new.tiktok) then
    raise exception 'content_blocked' using errcode = 'check_violation',
      hint = 'That has a word we don''t allow on POWALIFTA. Please change it.';
  end if;
  return new;
end;
$fn$;


-- (the triggers already call these functions by name: nothing to re-create)

-- @@NEXT@@

commit;
