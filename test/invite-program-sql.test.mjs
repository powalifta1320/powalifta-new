// sql/migration-invite-program-2026-12-13.sql in PGlite (STATUS-check row 105, audit WIDE-C05): a program written for an
// invited lifter waits for them and becomes their program in the transaction that links them (claim_invite).
// Proves: the coach reads and writes only their own drafts, only for their own live unused invite; another coach and the
// lifter (before and after joining) read none; the coach can't write when or to whom it landed; claiming the code hands
// the draft over once, to that lifter only; a lifter with their own program keeps it as a past block (theirs only) and
// gets the coach's; a deleted invite takes its draft; an expired invite's draft can't be written and never lands; a
// failing hand-over never fails the join; the notes are said once each and the row goes when both are told. Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/invite-program-sql.test.mjs
import { isDeepStrictEqual } from 'node:util';
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('invite-program-sql');
const FILE = read('sql/migration-invite-program-2026-12-13.sql');

// The live shapes: invites (+ email), programs and program_blocks with their live policies (as review-fixes-sql has them),
// the review-fixes columns on program_blocks, and the live claim_invite / powa_invite_live (migration-invite-age).
const E = '0000000e-0000-4000-8000-000000000006';   // a second coach
const db = await world(`
  alter table public.profiles add column brand_name text, add column brand_logo_url text, add column brand_color text;
  insert into auth.users values ('${E}', 'eve@example.com');
  insert into public.profiles (id, name, user_type) values ('${E}', 'Eve Coach', 'coach');
  create table public.invites (code text primary key, coach_id uuid, email text, used boolean not null default false, created_at timestamptz not null default now());
  alter table public.invites enable row level security;
  create policy invites_owner on public.invites for all to authenticated using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
  create function public.powa_effective_tier(t text, e timestamptz) returns text language sql stable as $$ select coalesce(t, 'free') $$;
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null, weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), maxes jsonb, rev bigint not null default 0,
    starts_on date, meet_date date, set_fields jsonb, constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create policy programs_coach_live on public.programs to authenticated
    using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id))
    with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now(), lifter_only boolean not null default false, moved_by uuid, moved_row jsonb, moved_seen_at timestamptz);
  alter table public.program_blocks enable row level security;
  create policy program_blocks_read on public.program_blocks for select to authenticated using (athlete_id = (select auth.uid())
    or (not lifter_only and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid()))));
`);
ok(!(await run(db, read('sql/migration-invite-age-2026-12-09.sql'))), 'the live invite functions load (row 72)');
await db.exec(`insert into public.invites (code, coach_id, email) values ('SAM111', '${U.C}', 'sam@example.com'), ('TOM222', '${U.C}', null),
  ('DEV333', '${U.C}', null), ('EVE444', '${E}', null), ('DEL555', '${U.C}', null), ('OLD666', '${U.C}', null), ('BAD777', '${U.C}', null)`);
await db.exec(`update public.invites set created_at = now() - interval '61 days' where code = 'OLD666'`);

ok(await statusRow(db, 105) === false, 'row 105 false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 105) === true, 'row 105 true after');

const WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 0, reps: 5, rpe: 7 }, { weight: 0, reps: 5, pct: 75 }] }] }] }]);
const put = (who, code, coach, extra) => as(db, who, `insert into public.invite_programs (code, coach_id, lifter_name, name, weeks${extra ? ', maxes, set_fields' : ''}) values ($1, $2, 'Sam', 'Base block', $3::jsonb${extra ? ", '{\"squat\":140}'::jsonb, '[\"tempo\"]'::jsonb" : ''})`, [code, coach, WEEKS]);

// --- who reads and writes
ok(!(await put(U.C, 'SAM111', U.C, true)).err, 'the coach writes a draft for their invite');
ok(!(await put(U.C, 'TOM222', U.C)).err && !(await put(U.C, 'DEV333', U.C)).err && !(await put(U.C, 'DEL555', U.C)).err && !(await put(U.C, 'BAD777', U.C)).err, 'and for four more');
const up = await as(db, U.C, `insert into public.invite_programs (code, coach_id, name, weeks) values ('SAM111', $1, 'Base block v2', $2::jsonb)
  on conflict (code) do update set name = excluded.name, weeks = excluded.weeks, coach_id = excluded.coach_id, code = excluded.code`, [U.C, WEEKS]);
ok(!up.err, 'and saves it again as PostgREST upserts it (insert … on conflict do update): ' + (up.err || 'ok'));
ok((await as(db, U.C, `select name from public.invite_programs where code = 'SAM111'`)).rows[0].name === 'Base block v2', 'the save landed');
ok((await put(U.C, 'EVE444', U.C)).err, 'a coach can\'t write a draft on another coach\'s invite');
ok((await put(E, 'TOM222', E)).err, 'another coach can\'t take over a code that isn\'t theirs');
ok((await put(U.C, 'OLD666', U.C)).err, 'an expired invite takes no draft');
ok((await put(U.C, 'NOPE00', U.C)).err, 'nor a code that isn\'t an invite');
ok((await as(db, E, `select * from public.invite_programs`)).rows.length === 0, 'another coach reads none of them');
ok((await as(db, E, `update public.invite_programs set name = 'x'`)).n === 0, 'and changes none');
ok((await as(db, E, `delete from public.invite_programs`)).n === 0, 'and deletes none');
ok((await as(db, U.A, `select * from public.invite_programs`)).rows.length === 0, 'the lifter (not joined) reads none');
ok((await as(db, null, `select * from public.invite_programs`)).err, 'anon reads nothing (no privilege)');
ok((await as(db, U.C, `update public.invite_programs set landed_at = now() where code = 'TOM222'`)).err, 'the coach can\'t write when it landed');
ok((await as(db, U.C, `update public.invite_programs set landed_athlete = $1 where code = 'TOM222'`, [U.A])).err, 'nor to whom');
ok((await as(db, U.A, `select * from public.lifter_invite_programs()`)).rows.length === 0, 'the lifter has no note before joining');

// --- the hand-over: Sarah (U.A, no program) claims SAM111
const claim = (who, code) => as(db, who, `select public.claim_invite($1) as coach`, [code]);
const c1 = await claim(U.A, 'SAM111');
ok(c1.rows && c1.rows[0].coach === U.C, 'Sarah joins with the code: ' + (c1.err || JSON.stringify(c1.rows)));
const prog = (await as(db, U.A, `select * from public.programs where athlete_id = $1`, [U.A])).rows;
ok(prog.length === 1 && prog[0].name === 'Base block v2' && prog[0].coach_id === U.C, 'she has the coach\'s program, from her coach');
ok(prog[0] && isDeepStrictEqual(prog[0].weeks, JSON.parse(WEEKS)), 'every set as written (RPE, %, no load)');
ok(prog[0] && prog[0].maxes && prog[0].maxes.squat === 140 && JSON.stringify(prog[0].set_fields) === '["tempo"]', 'with its maxes and set fields');
ok((await as(db, U.C, `select id from public.programs where athlete_id = $1`, [U.A])).rows.length === 1, 'her coach sees it in her slot (the live coach policy)');
const d1 = (await as(db, U.C, `select * from public.invite_programs where code = 'SAM111'`)).rows[0];
ok(d1 && d1.landed_athlete === U.A && d1.landed_program === prog[0].id && d1.landed_at && JSON.stringify(d1.weeks) === '[]', 'the coach\'s row says it landed, with her, and holds no copy');
ok((await as(db, U.A, `select * from public.invite_programs`)).rows.length === 0, 'the lifter still reads no draft row after joining');
const note = (await as(db, U.A, `select * from public.lifter_invite_programs()`)).rows;
ok(note.length === 1 && note[0].coach_name === 'Nina Park' && note[0].name === 'Base block v2' && note[0].kept === null, 'her note: from Nina, the program\'s name, nothing kept');
ok((await as(db, U.C, `update public.invite_programs set name = 'again' where code = 'SAM111'`)).n === 0, 'a landed draft can\'t be written again');
// exactly once: the code made unused and claimed again moves nothing
await db.exec(`update public.invites set used = false where code = 'SAM111'`);
await db.exec(`update public.programs set name = 'Sarah changed it' where athlete_id = '${U.A}'`);
const c1b = await claim(U.A, 'SAM111');
ok(c1b.rows && c1b.rows[0].coach === U.C, 'the same code claimed again (made unused by hand)');
ok((await db.query(`select name from public.programs where athlete_id = $1`, [U.A])).rows[0].name === 'Sarah changed it', 'hands nothing over twice');
ok((await db.query(`select count(*)::int n from public.program_blocks where athlete_id = $1`, [U.A])).rows[0].n === 0, 'and keeps no block for it');

// --- Tom (U.B) has his own program with a logged set: it is kept as his past block, his only
const OWN = JSON.stringify([{ number: 1, days: [{ name: 'Mon', exercises: [{ lift: 'bench', sets: [{ weight: 80, reps: 5, completed: true, completedAt: '2026-12-01T10:00:00Z' }] }] }] }]);
await db.exec(`insert into public.programs (athlete_id, coach_id, name, weeks) values ('${U.B}', '${U.B}', 'My log', '${OWN}'::jsonb)`);
const c2 = await claim(U.B, 'TOM222');
ok(c2.rows && c2.rows[0].coach === U.C, 'Tom joins');
const tp = (await db.query(`select name, coach_id from public.programs where athlete_id = $1`, [U.B])).rows;
ok(tp.length === 1 && tp[0].name === 'Base block' && tp[0].coach_id === U.C, 'he has the coach\'s program in his slot');
const kept = (await db.query(`select * from public.program_blocks where athlete_id = $1`, [U.B])).rows;
ok(kept.length === 1 && kept[0].name === 'My log' && kept[0].lifter_only === true && kept[0].moved_by === U.C && kept[0].moved_row && kept[0].moved_seen_at, 'his own is his past block: all of it, his only, moved by the coach, its old note marked told');
ok(kept[0] && isDeepStrictEqual(kept[0].weeks, JSON.parse(OWN)) && kept[0].stats && kept[0].stats.done === 1, 'with every logged set');
ok((await as(db, U.C, `select * from public.program_blocks where athlete_id = $1`, [U.B])).rows.length === 0, 'the coach can\'t read it');
ok((await as(db, U.B, `select * from public.program_blocks where athlete_id = $1`, [U.B])).rows.length === 1, 'Tom can');
const tn = (await as(db, U.B, `select * from public.lifter_invite_programs()`)).rows;
ok(tn.length === 1 && tn[0].kept === 'My log', 'his note names his own program, kept');

// --- a coach marking their own invite used, or the service role, moves nothing
await db.exec(`insert into public.programs (athlete_id, coach_id, name, weeks) values ('${U.D}', '${U.D}', 'Dev own', '[]'::jsonb)`);
ok(!(await as(db, U.C, `update public.invites set used = true where code = 'DEV333'`)).err, 'the coach marks DEV333 used');
ok((await db.query(`select landed_at from public.invite_programs where code = 'DEV333'`)).rows[0].landed_at === null, 'nothing lands');
ok((await db.query(`select name from public.programs where athlete_id = $1`, [U.D])).rows[0].name === 'Dev own', 'Dev\'s program untouched');
// a lifter linked to another coach can't land Nina's draft by any claim of their own (no live code)
ok((await claim(U.D, 'DEV333')).rows[0].coach === null, 'a used code links nobody and lands nothing');

// --- deleting the invite takes the draft; a landed note stays until read
ok(!(await as(db, U.C, `delete from public.invites where code = 'DEL555'`)).err, 'the coach revokes DEL555');
ok((await db.query(`select count(*)::int n from public.invite_programs where code = 'DEL555'`)).rows[0].n === 0, 'its draft is gone with it');
ok(!(await as(db, U.C, `delete from public.invites where code = 'SAM111'`)).err && (await db.query(`select count(*)::int n from public.invite_programs where code = 'SAM111'`)).rows[0].n === 1, 'a used invite deleted: the landed note stays');

// --- the notes: once each, then the row goes
ok(!(await as(db, U.A, `select public.invite_program_seen('SAM111')`)).err, 'Sarah is told');
ok((await as(db, U.A, `select * from public.lifter_invite_programs()`)).rows.length === 0, 'and not again');
ok((await db.query(`select count(*)::int n from public.invite_programs where code = 'SAM111'`)).rows[0].n === 1, 'the row waits for the coach');
ok(!(await as(db, E, `select public.invite_program_seen('SAM111')`)).err && (await db.query(`select coach_seen_at from public.invite_programs where code = 'SAM111'`)).rows[0].coach_seen_at === null, 'another coach marks nothing');
ok(!(await as(db, U.C, `select public.invite_program_seen('SAM111')`)).err, 'the coach is told');
ok((await db.query(`select count(*)::int n from public.invite_programs where code = 'SAM111'`)).rows[0].n === 0, 'both told: the row is gone');
ok((await as(db, null, `select public.invite_program_seen('TOM222')`)).err, 'anon can\'t call it');

// --- a hand-over that fails never fails the join (forced: a check on programs refuses the draft's name), and the draft
// stays waiting
await db.exec(`alter table public.programs add constraint no_bad check (name <> 'Breaks')`);
await db.exec(`update public.invite_programs set name = 'Breaks' where code = 'BAD777'`);
await db.exec(`insert into auth.users values ('0000000f-0000-4000-8000-000000000007', 'kai@example.com'); insert into public.profiles (id, name, user_type) values ('0000000f-0000-4000-8000-000000000007', 'Kai', 'athlete')`);
const c3 = await claim('0000000f-0000-4000-8000-000000000007', 'BAD777');
ok(c3.rows && c3.rows[0].coach === U.C, 'Kai still joins when the hand-over can\'t be done: ' + (c3.err || 'ok'));
ok((await db.query(`select landed_at from public.invite_programs where code = 'BAD777'`)).rows[0].landed_at === null, 'the draft stays waiting');
ok((await db.query(`select count(*)::int n from public.programs where athlete_id = '0000000f-0000-4000-8000-000000000007'`)).rows[0].n === 0, 'and nothing half-written');

// --- seats unchanged: the invite holds the seat, the draft holds nothing (guard_invite_seats counts invites + lifters)
const seats = (await db.query(`select count(*)::int n from pg_proc where proname = 'guard_invite_seats' and position('invite_programs' in prosrc) > 0`)).rows[0].n;
ok(seats === 0, 'the seat count never reads drafts');
done();
