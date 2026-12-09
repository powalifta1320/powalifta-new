// sql/migration-db-hygiene-2026-12-09.sql in PGlite (STATUS-check row 73, audit PROD-22): every foreign key in public
// gets an index that starts with its columns (a two-column key too, and never a second index where one already
// covers it); session_notes loses the duplicate coach read policy and a coach still reads exactly the same notes (their
// lifters', not another coach's), the lifter their own, the admin all. Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/db-hygiene-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('db-hygiene-sql');

const db = await world(`
  create table public.messages (id uuid primary key default gen_random_uuid(), coach_id uuid references public.profiles(id), athlete_id uuid references public.profiles(id),
    sender_id uuid references public.profiles(id), body text);
  create index messages_thread_idx on public.messages (coach_id, athlete_id);
  create table public.pairs (a uuid, b uuid, primary key (a, b));
  create table public.pair_refs (id serial primary key, a uuid, b uuid, foreign key (a, b) references public.pairs(a, b));
  create table public.session_notes (id uuid primary key default gen_random_uuid(), athlete_id uuid references public.profiles(id), coach_id uuid references public.profiles(id), note text);
  alter table public.session_notes enable row level security;
  create policy notes_athlete_all on public.session_notes for all to authenticated using ((athlete_id = (select auth.uid())) or (select is_admin())) with check ((athlete_id = (select auth.uid())) or (select is_admin()));
  create policy notes_coach_read on public.session_notes for select to authenticated using ((athlete_id in (select profiles.id from profiles where profiles.coach_id = (select auth.uid()))) or (select is_admin()));
  create policy session_notes_coach_select on public.session_notes for select to authenticated using ((athlete_id = (select auth.uid())) or (exists (select 1 from profiles p where p.id = session_notes.athlete_id and p.coach_id = (select auth.uid()))) or (select is_admin()));
  update public.profiles set coach_id = '${U.C}' where id in ('${U.A}', '${U.B}');
  insert into public.session_notes (athlete_id, note) values ('${U.A}', 'a'), ('${U.B}', 'b'), ('${U.D}', 'd');
`);
const reads = async () => {
  const out = {};
  for (const [k, u] of Object.entries({ coach: U.C, a: U.A, d: U.D, admin: U.ADMIN })) out[k] = ((await as(db, u, `select note from public.session_notes order by note`)).rows || []).map(r => r.note).join('');
  return out;
};
const before = await reads();
ok(await statusRow(db, 73) === false, 'row 73 false before');
const r1 = await run(db, read('sql/migration-db-hygiene-2026-12-09.sql')), r2 = await run(db, read('sql/migration-db-hygiene-2026-12-09.sql'));
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 73) === true, 'row 73 true after');
const idx = (await db.query(`select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1`)).rows.map(r => r.indexname);
ok(idx.includes('messages_sender_id_fkey_idx') && idx.includes('messages_athlete_id_fkey_idx') && !idx.some(n => /^messages_coach_id_fkey_idx/.test(n)),
  'messages: sender and athlete indexed, coach already led an index so none added: ' + JSON.stringify(idx.filter(n => n.startsWith('messages'))));
ok(idx.includes('pair_refs_a_b_fkey_idx') && idx.includes('session_notes_coach_id_fkey_idx'), 'a two-column key and session_notes.coach_id indexed');
const n1 = idx.length;
await run(db, read('sql/migration-db-hygiene-2026-12-09.sql'));
ok((await db.query(`select count(*)::int n from pg_indexes where schemaname = 'public'`)).rows[0].n === n1, 'a third run adds nothing');
const pols = (await db.query(`select policyname from pg_policies where tablename = 'session_notes' order by 1`)).rows.map(r => r.policyname);
ok(!pols.includes('notes_coach_read') && pols.includes('session_notes_coach_select'), 'one coach read policy left: ' + JSON.stringify(pols));
const after = await reads();
ok(JSON.stringify(after) === JSON.stringify(before) && after.coach === 'ab' && after.a === 'a' && after.d === 'd' && after.admin === 'abd',
  'everyone reads exactly what they read before: ' + JSON.stringify({ before, after }));
done();
