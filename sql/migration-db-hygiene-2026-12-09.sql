-- =====================================================================
-- migration-db-hygiene-2026-12-09.sql — POWALIFTA. Two of the database advisor's performance findings (audit 9 Dec,
-- PROD-22).
--
-- 1. Unindexed foreign keys (19 on 9 Dec, e.g. messages.sender_id, session_notes.coach_id,
--    program_sales.marketplace_program_id, workout_logs.imported_by). A foreign key with no index makes every delete
--    of the row it points at (an account deletion, a program removed) scan the whole child table. This adds one plain
--    btree index for every foreign key in the public schema whose columns are not already the leading columns of an
--    index, named <table>_<columns>_fkey_idx. It works from the live catalogue, so it covers exactly what the
--    advisor lists and nothing that already has one. Indexes only; no row, policy or function changes.
-- 2. Two coach read policies on session_notes (notes_coach_read and session_notes_coach_select), against the rule of
--    one merged policy per table and command (CLAUDE.md, row 55). notes_coach_read lets a coach read their lifters'
--    notes and an admin read all; session_notes_coach_select already allows exactly that (plus the athlete's own),
--    so notes_coach_read is dropped and nobody reads less. It runs only when session_notes_coach_select is there.
--
-- Not done here (the owner's, listed in the audit notes): the 31 unused indexes (a few days of traffic is too little
-- to call an index unused) and the other 16 overlapping-policy pairs (each needs reading against the app).
-- What changes for real users: nothing visible; deletes and the coach's reads get cheaper as data grows.
-- Undo for 2: create policy notes_coach_read on public.session_notes for select to authenticated using
--   ((athlete_id in (select profiles.id from profiles where profiles.coach_id = (select auth.uid()))) or (select is_admin()));
-- Idempotent. Tested: test/db-hygiene-sql.test.mjs.
-- =====================================================================
do $$
declare
  fk record;
  v_name text;
begin
  for fk in
    select c.conrelid, c.conrelid::regclass as tbl, c.conkey,
           (select string_agg(a.attname, '_' order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols_name,
           (select string_agg(quote_ident(a.attname), ', ' order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols_list,
           (select relname from pg_class where oid = c.conrelid) as relname
      from pg_constraint c
      join pg_namespace n on n.oid = c.connamespace
     where c.contype = 'f' and n.nspname = 'public'
  loop
    -- Covered when some index starts with exactly these columns, in this order.
    if not exists (
      select 1 from pg_index i
       where i.indrelid = fk.conrelid
         and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(fk.conkey)] = fk.conkey::int2[]
    ) then
      v_name := left(fk.relname || '_' || fk.cols_name, 54) || '_fkey_idx';
      execute format('create index if not exists %I on %s (%s)', v_name, fk.tbl, fk.cols_list);
      raise notice 'indexed %.%', fk.relname, fk.cols_name;
    end if;
  end loop;
end $$;

do $$
begin
  if to_regclass('public.session_notes') is not null
     and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'session_notes' and policyname = 'session_notes_coach_select') then
    drop policy if exists notes_coach_read on public.session_notes;
  end if;
end $$;

-- Check (expect 0 rows: no foreign key in public without an index that starts with its columns):
--   select c.conrelid::regclass, c.conname from pg_constraint c join pg_namespace n on n.oid = c.connamespace
--    where c.contype = 'f' and n.nspname = 'public'
--      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
--                       and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] = c.conkey::int2[]);
