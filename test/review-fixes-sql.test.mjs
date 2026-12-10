// sql/migration-review-fixes-2026-12-10.sql in PGlite (STATUS-check row 103; the independent review of 10 Dec,
// ~/powalifta-audit-2026-12-09/review/security.md, REV-S01..S08). Every section first builds the database the way the
// live one is (the 9-10 Dec files as they were at d7960d3, read from git), shows the fault, then runs the new file
// twice and shows it gone; where the original file was corrected too, a fresh database built from the corrected
// files is checked to end the same.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/review-fixes-sql.test.mjs
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { world, run, as, statusRow, counter, read, ROOT, U, CLUB_TABLES } from './sql-world.mjs';
const { ok, done } = counter('review-fixes-sql');
const FILE = read('sql/migration-review-fixes-2026-12-10.sql');
// A file as the live database ran it (before this review's fixes).
const OLD = (rel) => execFileSync('git', ['show', 'd7960d3:' + rel], { cwd: ROOT, encoding: 'utf8' });

// The live programs and program_blocks tables with their live policies (as test/coach-takes-slot-sql.test.mjs has them).
const PROGRAMS = `
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null, weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), maxes jsonb, rev bigint not null default 0,
    starts_on date, meet_date date, constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create policy programs_admin_all on public.programs to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
  create policy programs_athlete_delete_own on public.programs for delete to authenticated
    using (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid())));
  create policy programs_athlete_insert on public.programs for insert to authenticated
    with check (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid())
      or coach_id = (select p.coach_id from public.profiles p where p.id = (select auth.uid()))));
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create policy programs_athlete_update on public.programs for update to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
  create policy programs_coach_live on public.programs to authenticated
    using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id))
    with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create function public.guard_program_coach() returns trigger language plpgsql set search_path = public as $$
  begin
    if current_user not in ('anon', 'authenticated') then return new; end if;
    if auth.uid() is not null and old.athlete_id = auth.uid() and new.coach_id is distinct from old.coach_id then new.coach_id := old.coach_id; end if;
    return new;
  end $$;
  create trigger programs_guard_coach before update on public.programs for each row execute function public.guard_program_coach();
`;
const BLOCKS = `
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now());
  alter table public.program_blocks enable row level security;
  create policy program_blocks_read on public.program_blocks for select to authenticated using (athlete_id = (select auth.uid())
    or exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())));
  create policy program_blocks_insert on public.program_blocks for insert to authenticated with check (
    (coach_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())))
    or (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid()))));
  create policy program_blocks_delete on public.program_blocks for delete to authenticated using (
    (coach_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid())))
    or (athlete_id = (select auth.uid()) and (coach_id is null or coach_id = (select auth.uid()))));
`;
// A training log with one logged bench set and one open set (what "Log a session" writes), and a coach's block.
const LOG_WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Wed 10 Dec', log: true, exercises: [{ lift: 'bench', sets: [
  { weight: 80, reps: 5, completed: true, completedAt: '2026-12-10T18:02:00Z', actualRpe: 7 }, { weight: 80, reps: 5, completed: false }] }] }] }]);
const COACH_WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'bench', sets: [{ weight: 100, reps: 5, rpe: 7 }] }] }] }]);
// The shop's tables as migration-marketplace*.sql left them, and Supabase's storage tables (the Train like file needs them).
const MARKET = `
  create table public.marketplace_programs (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id),
    title text not null, description text, tier text not null default 'block', price_cents int not null check (price_cents > 0),
    week_count int default 0, status text not null default 'pending_review' check (status in ('pending_review', 'published', 'unpublished', 'rejected')),
    ls_product_id text, ls_variant_id text, ls_checkout_url text, program_payload jsonb not null default '{}'::jsonb, sold_count int not null default 0,
    category text, reference_1rms jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  alter table public.marketplace_programs enable row level security;
  create policy marketplace_programs_select on public.marketplace_programs for select using (status = 'published' or coach_id = (select auth.uid()) or (select public.is_admin()));
  create policy mp_coach_update_own on public.marketplace_programs for update using (coach_id = (select auth.uid()) or (select public.is_admin()))
    with check (coach_id = (select auth.uid()) or (select public.is_admin()));
  create table public.program_sales (id uuid primary key default gen_random_uuid(), marketplace_program_id uuid not null references public.marketplace_programs(id),
    buyer_id uuid not null, coach_id uuid not null, amount_cents int not null, platform_fee_cents int not null, coach_payout_cents int not null,
    payout_status text not null default 'pending', paid_at timestamptz, ls_order_id text unique, ls_event_id text unique, created_at timestamptz not null default now());
  alter table public.program_sales enable row level security;
  create policy ps_buyer_read on public.program_sales for select using (buyer_id = (select auth.uid()));
  create policy ps_coach_read on public.program_sales for select using (coach_id = (select auth.uid()));
  create policy ps_admin_all on public.program_sales using ((select public.is_admin())) with check ((select public.is_admin()));
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.objects to anon, authenticated, service_role;
`;
const TABLES = () => CLUB_TABLES + PROGRAMS + BLOCKS + MARKET;

// ================= REV-S03: real names at sign-up, whole words, accents =================
// At least 40 real names from many countries: each must sign up (the profile INSERT the sign-up trigger makes, no JWT)
// and be accepted as a changed name, a handle and a club display name.
const NAMES = [
  'Kike Hernández', 'Irina Slutskaya', 'Federico Faggin', 'Marco Faggioli', 'Hans Nigg', 'Carleton Coon', 'Anna Niggli',
  'Jens Niggemann', 'Vitaly Slutsky', 'Carlo Fagioli', 'Dick Smith', 'Andrea Spicer', 'Lucy Cummings', 'Shawn Cumming',
  'Tom Chinkin', 'Siobhán Ní Bhriain', 'Søren Kierkegaard', 'Zoë Saldaña', 'José Ángel Muñoz', 'François Lefèvre',
  'Björn Borg', 'Małgorzata Kowalska', 'Łukasz Wiśniewski', 'Antonín Dvořák', 'Çağla Yılmaz', 'Şükrü Öztürk',
  'Ngozi Okonjo-Iweala', 'Chidi Nwosu', 'Oluwaseun Adeyemi', 'Wanjiru Kamau', 'Kwame Mensah', 'Aroha Ngata',
  'Priya Raghunathan', 'Arjun Ramaswamy', 'Mohammed Al-Rashid', 'Fatima Zahra Bennani', 'Hiroshi Tanaka', 'Mei Ling Chen',
  'Kim Ji-woo', 'Nguyễn Thị Hoa', 'Ioana Popescu', 'Dmitri Kuntsevich', 'Aleksandra Pornowska', 'Rapeepat Sukprasert',
  'Pedro Pedrosa', 'Sanna Kikelä', 'Gökhan Coşkun', 'Tālis Ozoliņš'
];
// Slurs and threats still caught as whole words (posts and bios: the full list; names and handles: all but Kike / Coon).
const POSTS_REFUSED = ['you n1gger', 'faggot', 'FAGGOTS lol', 'sluts', 'cunt', 'kike', 'coons', 'kill yourself', 'r4pist',
  'nïgger', 'whore', 'pornhub link', 'paedophile', 'kys', 'Hang   yourself'];
const NAMES_REFUSED = ['n1gger', 'Faggot Jones', 'slut', 'Rapist', 'kys now', 'pornhub', 'Nïgga', 'sieg heil'];

async function s03(db, label) {
  for (const [i, n] of NAMES.entries()) {
    const id = `5e3a${String(i).padStart(4, '0')}-0000-4000-8000-000000000000`;
    await db.query(`insert into auth.users values ($1, $2)`, [id, `n${i}@example.com`]);
    let r = null; try { await db.query(`insert into public.profiles (id, name, user_type) values ($1, $2, 'athlete')`, [id, n]); } catch (e) { r = e.message; }
    if (r) { ok(false, `${label}: sign-up refused "${n}": ${r}`); continue; }
    const h = await as(db, id, `update public.profiles set name = $2, instagram = $3 where id = $1 returning name`, [id, n + ' ', n.toLowerCase().replace(/\s+/g, '.')]);
    ok(!h.err && h.rows[0].name === n + ' ', `${label}: "${n}" as a changed name and a handle: ` + (h.err || 'ok'));
  }
  const all = (await db.query(`select count(*)::int as n from public.profiles where id::text like '5e3a%'`)).rows[0].n;
  ok(all === NAMES.length, `${label}: all ${NAMES.length} real names signed up (${all})`);
  // a sign-up never fails over a name, even a slur from a provider: stored as given (changing it later is checked)
  await db.query(`insert into auth.users values ('5e3affff-0000-4000-8000-000000000000', 'x@example.com')`);
  let e = null; try { await db.query(`insert into public.profiles (id, name, user_type) values ('5e3affff-0000-4000-8000-000000000000', 'Faggot', 'athlete')`); } catch (x) { e = x.message; }
  ok(!e, `${label}: the sign-up insert never raises over a name: ` + (e || 'ok'));
  for (const t of POSTS_REFUSED) {
    const r = await as(db, U.A, `insert into public.club_posts (club_id, user_id, kind, caption) values ($1, $2, 'note', $3)`, [CLUB, U.A, t]);
    ok(r.err && /content_blocked/.test(r.err), `${label}: post "${t}" refused: ` + (r.err || 'accepted'));
    const b = await as(db, U.A, `update public.profiles set bio = $2 where id = $1`, [U.A, t]);
    ok(b.err && /content_blocked/.test(b.err), `${label}: bio "${t}" refused: ` + (b.err || 'accepted'));
  }
  for (const t of NAMES_REFUSED) {
    const r = await as(db, U.A, `update public.profiles set name = $2 where id = $1`, [U.A, t]);
    ok(r.err && /content_blocked/.test(r.err), `${label}: name "${t}" refused: ` + (r.err || 'accepted'));
    if (/\s/.test(t)) continue;   // a phrase is words with spaces; a handle has none
    const h = await as(db, U.A, `update public.profiles set tiktok = $2 where id = $1`, [U.A, t]);
    ok(h.err && /content_blocked/.test(h.err), `${label}: handle "${t}" refused: ` + (h.err || 'accepted'));
  }
  const cm = await as(db, U.B, `insert into public.club_members (club_id, user_id, display_name) values ($1, $2, 'Kike H')`, [CLUB, U.B]);
  ok(!cm.err, `${label}: club display name "Kike H" joins: ` + (cm.err || 'ok'));
  const ok2 = await as(db, U.A, `insert into public.club_posts (club_id, user_id, kind, caption) values ($1, $2, 'note', 'Faggin and Slutskaya pulled heavy, Scunthorpe class') returning caption`, [CLUB, U.A]);
  ok(!ok2.err, `${label}: surnames in a post pass: ` + (ok2.err || 'ok'));
  const m = await as(db, U.A, `update public.profiles set bio = 'Fück yes, Zoë' where id = $1 returning bio`, [U.A]);
  ok(m.rows && m.rows[0].bio === 'F*** yes, Zoë', `${label}: accents dropped before starring, text kept: ` + (m.err || m.rows[0].bio));
}

const CLUB = '00000c1b-0000-4000-8000-000000000001';
{
  // The live database: the old filter files, then the review fixes.
  const db = await world(TABLES());
  await db.exec(`insert into public.clubs (id, name) values ('${CLUB}', 'Iron Temple');`);
  ok(!(await run(db, OLD('sql/migration-content-filter.sql'))) && !(await run(db, OLD('sql/migration-content-filter-names-2026-12-09.sql'))), 'S03: old filter files load');
  await db.query(`insert into auth.users values ('5e3b0000-0000-4000-8000-000000000000', 'k@example.com')`);
  let before = null; try { await db.query(`insert into public.profiles (id, name, user_type) values ('5e3b0000-0000-4000-8000-000000000000', 'Kike Hernández', 'athlete')`); } catch (e) { before = e.message; }
  ok(before && /content_blocked/.test(before), 'S03 before: the sign-up insert of "Kike Hernández" is refused (the fault): ' + (before || 'accepted'));
  const oldFaggin = (await db.query(`select public.powa_text_blocked('Federico Faggin') as b`)).rows[0].b;
  ok(oldFaggin === true, 'S03 before: "Federico Faggin" reads as blocked (the fault)');
  ok(await statusRow(db, 103) === false, 'row 103 false before');
  const r1 = await run(db, FILE), r2 = await run(db, FILE);
  ok(!r1 && !r2, 'the review-fixes file runs twice: ' + (r1 || r2 || 'ok'));
  await s03(db, 'S03 live+fix');
}
{
  // A fresh database from the corrected files ends the same.
  const db = await world(TABLES());
  await db.exec(`insert into public.clubs (id, name) values ('${CLUB}', 'Iron Temple');`);
  ok(!(await run(db, read('sql/migration-content-filter.sql'))) && !(await run(db, read('sql/migration-content-filter-names-2026-12-09.sql'))), 'S03: corrected filter files load');
  await s03(db, 'S03 fresh');
}

// ================= REV-S01 / S06 / C01: the lifter's own program is kept, private, told, and given back on Undo ==========
const COACH = U.C, LOU = U.A, SOLO = U.B, STRANGER = U.D;
const OWN = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'squat', sets: [{ weight: 120, reps: 5, completed: false }] }] }] }]);
const SOLD = JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'bench', sets: [{ weight: 90, reps: 5, completed: true, completedAt: '2026-12-08T10:00:00Z' }, { weight: 90, reps: 5 }] }] }] }]);
const INFO = `select public.coach_program_slot($1) as r`, TAKE = `select public.coach_take_program_slot($1) as r`, BACK = `select public.coach_give_back_program_slot($1) as r`;
const SAVE = `insert into public.programs (id, athlete_id, coach_id, name, weeks) values (gen_random_uuid(), $1, $2, 'Coach block', $3::jsonb)`;
const R = (x) => x.rows && x.rows[0] && x.rows[0].r;
async function seedS01(db) {
  await db.exec(`update public.profiles set coach_id = '${COACH}' where id in ('${LOU}', '${SOLO}')`);
  // Lou built his own 1-week program and logged nothing; Tom bought one and logged a set of it.
  await db.exec(`insert into public.programs (id, athlete_id, coach_id, name, weeks, maxes) values ('0000aa01-0000-4000-8000-000000000001', '${LOU}', '${LOU}', 'Base', '${OWN}', '{"squat":150}')`);
  await db.exec(`insert into public.programs (athlete_id, coach_id, name, weeks) values ('${SOLO}', '${SOLO}', 'Bought: Peaking block', '${SOLD}')`);
}
{
  const db = await world(TABLES());
  await seedS01(db);
  ok(!(await run(db, OLD('sql/migration-coach-takes-slot-2026-12-10.sql'))), 'S01: the old take-slot file loads');
  const t0 = await as(db, COACH, TAKE, [LOU]);
  const lost = (await db.query(`select (select count(*) from public.programs where athlete_id = $1)::int p, (select count(*) from public.program_blocks where athlete_id = $1)::int b`, [LOU])).rows[0];
  ok(R(t0) && R(t0).status === 'taken' && lost.p === 0 && lost.b === 0, 'S01 before: Lou\'s unlogged program is deleted with no copy (the fault): ' + JSON.stringify(lost));
  await as(db, COACH, TAKE, [SOLO]);
  const peek = await as(db, COACH, `select name from public.program_blocks where athlete_id = $1`, [SOLO]);
  ok(peek.rows && peek.rows.length === 1, 'S06 before: the new coach reads Tom\'s bought program in his history (the fault)');
}
{
  const db = await world(TABLES());
  await seedS01(db);
  ok(!(await run(db, OLD('sql/migration-coach-takes-slot-2026-12-10.sql'))), 'S01: the old take-slot file loads (live)');
  const r1 = await run(db, FILE), r2 = await run(db, FILE);
  ok(!r1 && !r2, 'S01: the review-fixes file runs twice on it: ' + (r1 || r2 || 'ok'));
  await s01(db, 'S01 live+fix');
}
{
  const db = await world(TABLES());
  await seedS01(db);
  ok(!(await run(db, read('sql/migration-coach-takes-slot-2026-12-10.sql'))), 'S01: the corrected take-slot file loads (fresh)');
  await s01(db, 'S01 fresh');
}
async function s01(db, L) {
  // Nobody but the lifter's current coach asks or acts.
  for (const [who, m] of [[null, 'anon'], [LOU, 'the lifter'], [STRANGER, 'a stranger']]) {
    const r = await as(db, who, INFO, [LOU]);
    ok(r.err && /permission denied|not your lifter|Not signed in/i.test(r.err), `${L}: ${m} can't ask about Lou's slot: ` + (r.err || 'it ran'));
  }
  // The question moves nothing and says only the name.
  const q = await as(db, COACH, INFO, [LOU]);
  ok(!q.err && R(q).status === 'lifter_own' && R(q).name === 'Base' && Object.keys(R(q)).length === 2, `${L}: the coach is told "Base" is there: ` + (q.err || JSON.stringify(R(q))));
  ok((await db.query(`select count(*)::int n from public.programs where athlete_id = $1`, [LOU])).rows[0].n === 1, `${L}: asking moved nothing`);
  // Send: an unlogged program is kept too, the lifter's only.
  const t = await as(db, COACH, TAKE, [LOU]);
  ok(!t.err && R(t).status === 'taken' && R(t).block_id, `${L}: the slot is taken: ` + (t.err || JSON.stringify(R(t))));
  const blk = (await db.query(`select name, weeks, coach_id, lifter_only, moved_by from public.program_blocks where athlete_id = $1`, [LOU])).rows;
  ok(blk.length === 1 && blk[0].name === 'Base' && isDeepStrictEqual(blk[0].weeks, JSON.parse(OWN)) && blk[0].coach_id === null && blk[0].lifter_only && blk[0].moved_by === COACH,
    `${L}: Lou's unlogged program is kept whole as his past block: ` + JSON.stringify(blk.map(b => [b.name, b.coach_id, b.lifter_only])));
  const cSees = await as(db, COACH, `select name from public.program_blocks where athlete_id = $1`, [LOU]);
  ok(!cSees.err && cSees.rows.length === 0, `${L}: the coach can't read it (S06)`);
  const lSees = await as(db, LOU, `select name from public.program_blocks`);
  ok(!lSees.err && lSees.rows.length === 1, `${L}: Lou reads it`);
  // Tom's bought, logged program: kept whole, never the coach's to read.
  const t2 = await as(db, COACH, TAKE, [SOLO]);
  ok(!t2.err && R(t2).status === 'taken', `${L}: Tom's slot is taken`);
  const tSees = await as(db, COACH, `select name from public.program_blocks where athlete_id = $1`, [SOLO]);
  ok(!tSees.err && tSees.rows.length === 0, `${L}: the coach can't read Tom's bought program (S06)`);
  // The lifter is told once.
  const n1 = await as(db, LOU, `select * from public.lifter_moved_blocks()`);
  ok(!n1.err && n1.rows.length === 1 && n1.rows[0].name === 'Base' && n1.rows[0].coach_name === 'Nina Park', `${L}: Lou's note: ` + (n1.err || JSON.stringify(n1.rows)));
  const nOther = await as(db, COACH, `select * from public.lifter_moved_blocks()`);
  ok(!nOther.err && nOther.rows.length === 0, `${L}: the coach gets no lifter notes`);
  // The four columns are the functions' only: the API can't forge a moved block.
  const forge = await as(db, LOU, `insert into public.program_blocks (athlete_id, name, moved_by, moved_row) values ($1, 'x', $2, '{}'::jsonb)`, [LOU, COACH]);
  ok(forge.err && /permission denied/i.test(forge.err), `${L}: a moved block can't be written through the API: ` + (forge.err || 'accepted'));
  // The coach's program goes in; Undo gives Lou his own back exactly and removes the coach's.
  ok(!(await as(db, COACH, SAVE, [LOU, COACH, COACH_WEEKS])).err, `${L}: the coach's save lands`);
  const bad = await as(db, STRANGER, BACK, [R(t).block_id]);
  ok(bad.err && /not your lifter/.test(bad.err), `${L}: a stranger can't undo it`);
  const back = await as(db, COACH, BACK, [R(t).block_id]);
  ok(!back.err && R(back).status === 'restored', `${L}: Undo: ` + (back.err || JSON.stringify(R(back))));
  const now = (await db.query(`select id::text, coach_id, name, weeks, maxes from public.programs where athlete_id = $1`, [LOU])).rows;
  ok(now.length === 1 && now[0].id === '0000aa01-0000-4000-8000-000000000001' && now[0].coach_id === LOU && now[0].name === 'Base'
    && isDeepStrictEqual(now[0].weeks, JSON.parse(OWN)) && now[0].maxes && now[0].maxes.squat === 150, `${L}: Lou has his own program back, as it was: ` + JSON.stringify(now));
  ok((await db.query(`select count(*)::int n from public.program_blocks where athlete_id = $1`, [LOU])).rows[0].n === 0, `${L}: the kept copy is gone with the Undo`);
  // Undo when the lifter already trained on the coach's program: nothing changes, and it says so.
  await as(db, COACH, SAVE, [SOLO, COACH, JSON.stringify([{ number: 1, days: [{ name: 'Day 1', exercises: [{ lift: 'bench', sets: [{ weight: 100, reps: 5, completed: true }] }] }] }])]);
  const tb = await as(db, COACH, BACK, [R(t2).block_id]);
  ok(!tb.err && R(tb).status === 'logged' && (await db.query(`select coach_id from public.programs where athlete_id = $1`, [SOLO])).rows[0].coach_id === COACH,
    `${L}: Undo after Tom logged on the coach's program changes nothing: ` + (tb.err || JSON.stringify(R(tb))));
  const seen = await as(db, SOLO, `select public.lifter_moved_block_seen($1)`, [R(t2).block_id]);
  const n2 = await as(db, SOLO, `select * from public.lifter_moved_blocks()`);
  ok(!seen.err && !n2.err && n2.rows.length === 0, `${L}: told once: ` + (seen.err || n2.err || n2.rows.length));
  ok(await statusRow(db, 102) === true, `${L}: row 102 true`);
}

// ================= REV-S02 / S05: the lifter's share and payout stay private =================
const COLGRANT = (sec) => /do \$\$\s*declare cols text;[\s\S]*?end \$\$;/.exec(sec)[0];
const MP = '00000aaa-0000-4000-8000-000000000001', L1 = '00000111-0000-4000-8000-000000000001', SALE = '00005a1e-0000-4000-8000-000000000001';
async function seedMarket(db) {
  await db.exec(`insert into public.marketplace_programs (id, coach_id, title, price_cents, status) values ('${MP}', '${U.ADMIN}', 'Train like Mara', 10000, 'published')`);
  await db.exec(`insert into public.featured_lifters (id, slug, name, agreement_on_file, share_pct, is_published) values ('${L1}', 'mara', 'Mara', true, 30, true)`);
  await db.exec(`update public.marketplace_programs set seller = 'platform', featured_lifter_id = '${L1}', lifter_share_pct = 30 where id = '${MP}'`);
  await db.exec(`insert into public.program_sales (id, marketplace_program_id, buyer_id, coach_id, amount_cents, platform_fee_cents, coach_payout_cents, seller, featured_lifter_id, lifter_payout_cents)
    values ('${SALE}', '${MP}', '${U.B}', '${U.ADMIN}', 10000, 7000, 0, 'platform', '${L1}', 3000)`);
}
async function s02(db, L) {
  for (const col of ['lifter_payout_cents', 'platform_fee_cents']) {
    const r = await as(db, U.B, `select ${col} from public.program_sales`);
    ok(r.err && /permission denied/i.test(r.err), `${L}: the buyer can't read ${col}: ` + (r.err || JSON.stringify(r.rows)));
  }
  const star = await as(db, U.B, `select * from public.program_sales`);
  ok(star.err && /permission denied/i.test(star.err), `${L}: select * is refused (the app names its columns)`);
  const rc = await as(db, U.B, `select id, marketplace_program_id, buyer_id, coach_id, amount_cents, coach_payout_cents, payout_status, paid_at, ls_order_id, created_at, seller, featured_lifter_id, test_mode, refunded_at from public.program_sales`);
  ok(!rc.err && rc.rows.length === 1 && rc.rows[0].amount_cents === 10000, `${L}: the buyer reads their receipt (the app's SALE_COLS): ` + (rc.err || rc.rows.length));
  const own = await as(db, U.B, `select id from public.program_sales where buyer_id = $1 and marketplace_program_id = $2 and payout_status <> 'cancelled'`, [U.B, MP]);
  ok(!own.err && own.rows.length === 1, `${L}: ownership check (ownedProgram) still works: ` + (own.err || ''));
  const anon = await as(db, null, `select id from public.program_sales`);
  ok(anon.err && /permission denied/i.test(anon.err), `${L}: anon reads no sales`);
  const adm = await as(db, U.ADMIN, `select lifter_payout_cents, platform_fee_cents from public.admin_sales()`);
  ok(!adm.err && adm.rows[0].lifter_payout_cents === 3000 && adm.rows[0].platform_fee_cents === 7000, `${L}: the admin reads every column through admin_sales(): ` + (adm.err || JSON.stringify(adm.rows)));
  const notAdm = await as(db, U.B, `select * from public.admin_sales()`);
  ok(notAdm.err && /admins only/.test(notAdm.err), `${L}: nobody else can call admin_sales()`);
  const paid = await as(db, U.ADMIN, `update public.program_sales set payout_status = 'paid', paid_at = now() where id = $1`, [SALE]);
  ok(!paid.err && paid.n === 1, `${L}: the admin still marks a payout paid: ` + (paid.err || paid.n));
  for (const who of [null, U.B]) {
    const r = await as(db, who, `select lifter_share_pct from public.marketplace_programs`);
    ok(r.err && /permission denied/i.test(r.err), `${L}: ${who ? 'a buyer' : 'anon'} can't read lifter_share_pct`);
  }
  const shop = await as(db, null, `select id, coach_id, title, description, tier, price_cents, week_count, status, ls_checkout_url, sold_count, category, reference_1rms, seller, featured_lifter_id from public.marketplace_programs`);
  ok(!shop.err && shop.rows.length === 1, `${L}: the shop reads every public column: ` + (shop.err || ''));
  // REV-S05: the 20 Oct file, run again now, keeps the share private
  ok(!(await run(db, COLGRANT(read('sql/migration-security-2026-10-20.sql')))), `${L}: the corrected 20 Oct grant block runs again`);
  const again = await as(db, null, `select lifter_share_pct from public.marketplace_programs`);
  ok(again.err && /permission denied/i.test(again.err), `${L}: after re-running the 20 Oct file anon still can't read lifter_share_pct (REV-S05): ` + (again.err || JSON.stringify(again.rows)));
  const shop2 = await as(db, null, `select title, seller, featured_lifter_id from public.marketplace_programs`);
  ok(!shop2.err, `${L}: and the shop still reads its columns`);
}
{
  const db = await world(TABLES());
  ok(!(await run(db, COLGRANT(OLD('sql/migration-security-2026-10-20.sql')))) && !(await run(db, OLD('sql/migration-train-like-2026-12-10.sql')))
    && !(await run(db, read('sql/migration-leaderboard.sql'))) && !(await run(db, OLD('sql/migration-leaderboard-truth-2026-12-09.sql'))), 'S02: the live grants, the old train-like and leaderboard files load');
  await seedMarket(db);
  const leak = await as(db, U.B, `select amount_cents, platform_fee_cents, lifter_payout_cents from public.program_sales`);
  ok(!leak.err && leak.rows[0].lifter_payout_cents === 3000, 'S02 before: the buyer reads the lifter\'s payout (the fault)');
  ok(!(await run(db, COLGRANT(OLD('sql/migration-security-2026-10-20.sql')))), 'S05: re-run the old 20 Oct block');
  const share = await as(db, null, `select lifter_share_pct from public.marketplace_programs`);
  ok(!share.err && Number(share.rows[0].lifter_share_pct) === 30, 'S05 before: re-running the old 20 Oct file shows anon the share (the fault)');
  const r1 = await run(db, FILE), r2 = await run(db, FILE);
  ok(!r1 && !r2, 'S02: the review-fixes file runs twice: ' + (r1 || r2 || 'ok'));
  await s02(db, 'S02 live+fix');
  ok(await statusRow(db, 103) === true, 'row 103 true after the review-fixes file (live)');
}
{
  const db = await world(TABLES());
  ok(!(await run(db, COLGRANT(read('sql/migration-security-2026-10-20.sql')))) && !(await run(db, read('sql/migration-train-like-2026-12-10.sql')))
    && !(await run(db, read('sql/migration-leaderboard.sql'))) && !(await run(db, read('sql/migration-leaderboard-truth-2026-12-09.sql'))), 'S02: the corrected files load (fresh)');
  ok(!(await run(db, FILE)), 'S02: and the review-fixes file');
  await seedMarket(db);
  await s02(db, 'S02 fresh');
  ok(await statusRow(db, 103) === true, 'row 103 true (fresh)');
  // the corrected train-like file alone (before the review file): the payout and the fee are already private
  const db2 = await world(TABLES());
  await run(db2, COLGRANT(read('sql/migration-security-2026-10-20.sql'))); await run(db2, read('sql/migration-train-like-2026-12-10.sql'));
  await seedMarket(db2);
  const r = await as(db2, U.B, `select lifter_payout_cents from public.program_sales`);
  ok(r.err && /permission denied/i.test(r.err), 'S02: the corrected train-like file alone keeps the payout private');
}

// ================= REV-S09: sql/fix-expired-ls-test-plans-2026-12-09.sql (not applied; the owner runs it) =================
{
  const FIX = read('sql/fix-expired-ls-test-plans-2026-12-09.sql');
  const STEP2 = FIX.slice(FIX.indexOf('-- ====================================================================================================== STEP 2'), FIX.indexOf('-- ====================================================================================================== STEP 3'));
  const mk = async () => {
    const db = await world();
    await db.exec(`alter table public.profiles add column email text, add column subscription_status text, add column ls_subscription_id text,
      add column billing_provider text, add column subscription_updated_at timestamptz, add column apple_original_transaction_id text;
      update public.profiles set ls_subscription_id = 'sub-' || left(id::text, 4), subscription_status = 'expired', subscription_tier = 'pro',
        subscription_updated_at = '2026-08-07' where id in ('${U.C}', '${U.ADMIN}', '${U.D}');`);
    return db;
  };
  let db = await mk();
  const whole = await run(db, FIX);
  const n0 = (await db.query(`select count(*)::int n from public.profiles where subscription_tier = 'pro'`)).rows[0].n;
  ok(whole && /type step 1''s would_change|type step 1's would_change/.test(whole) && n0 === 3, 'S09: the whole file pasted at once changes nothing (step 2 waits for the count): ' + (whole || 'it ran'));
  const cnt = (await db.query(FIX.slice(FIX.indexOf('select count(*) as would_change'), FIX.indexOf(';', FIX.indexOf('select count(*) as would_change'))))).rows[0].would_change;
  ok(Number(cnt) === 2, 'S09: step 1 counts 2, the admin left out: ' + cnt);
  const wrong = await run(db, STEP2.replace('v_expected int := null;', 'v_expected int := 6;'));
  ok(wrong && /would change 2 rows, not the 6/.test(wrong) && (await db.query(`select count(*)::int n from public.profiles where subscription_tier = 'pro'`)).rows[0].n === 3, 'S09: a count that differs raises and changes nothing: ' + (wrong || 'it ran'));
  const right = await run(db, STEP2.replace('v_expected int := null;', 'v_expected int := 2;'));
  const after = (await db.query(`select id, subscription_tier from public.profiles where ls_subscription_id is not null order by id`)).rows;
  ok(!right && after.find(r => r.id === U.ADMIN).subscription_tier === 'pro' && after.filter(r => r.subscription_tier === 'free').length === 2, 'S09: the right count moves the two coaches, never the admin: ' + (right || JSON.stringify(after)));
}

// ================= Suspected (review): older sets with a stored e1RM and no RPE refused the board publish =================
{
  const e1 = (w, r, rpe) => { const reps = r <= 10 ? r : Math.min(12, 10 + (r - 10) / 2); const adj = Math.min(10, (reps - 1) + (10 - Math.min(10, Math.max(6, rpe)))); return adj <= 0 ? w : w / (1 - adj * 0.0333); };
  // what app.js boardTotal now sends: the old squat at RPE 10 (under its stored 230.7), bench and deadlift as rated
  const total = Math.round((Math.min(230.7, e1(200, 3, 10)) + 130 + 230) * 10) / 10;
  const INS = `insert into public.leaderboard_entries (user_id, display_name, sex, bodyweight_kg, total_kg, dots, basis) values ($1, 'x', 'male', 83, $2, 1, 'gym')`;
  const mk = async (truth) => {
    const db = await world(TABLES());
    ok(!(await run(db, read('sql/migration-leaderboard.sql'))) && !(await run(db, truth)), 'LB: the leaderboard files load');
    await db.exec(`insert into public.bodyweight (athlete_id, date, weight) values ('${U.A}', '2026-12-01', 83);
      insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, e1rm_comp, date) values
        ('${U.A}', 'squat', 200, 3, null, 230.7, '2026-10-01'), ('${U.A}', 'bench', 130, 1, 10, 130, '2026-12-01'), ('${U.A}', 'deadlift', 230, 1, 10, 230, '2026-12-01');`);
    return db;
  };
  let db = await mk(OLD('sql/migration-leaderboard-truth-2026-12-09.sql'));
  const before = await as(db, U.A, INS, [U.A, total]);
  ok(before.err && /leaderboard_unbacked/.test(before.err), 'LB before: the honest total is refused (the fault): ' + (before.err || 'accepted'));
  const r1 = await run(db, FILE), r2 = await run(db, FILE);
  ok(!r1 && !r2, 'LB: the review-fixes file runs twice: ' + (r1 || r2 || 'ok'));
  const after = await as(db, U.A, INS, [U.A, total]);
  ok(!after.err, 'LB after: the honest total goes on the board: ' + (after.err || 'ok'));
  const over = await as(db, U.A, `update public.leaderboard_entries set total_kg = $2 where user_id = $1`, [U.A, total + 20]);
  ok(over.err && /leaderboard_unbacked/.test(over.err), 'LB after: the stored 230.7 still cannot lift it higher');
  db = await mk(read('sql/migration-leaderboard-truth-2026-12-09.sql'));
  const fresh = await as(db, U.A, INS, [U.A, total]);
  ok(!fresh.err, 'LB fresh (corrected file): accepted: ' + (fresh.err || 'ok'));
}

done();
