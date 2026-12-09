// A small Supabase-shaped Postgres in PGlite for the 9 Dec audit's SQL tests (leaderboard-truth, clubs-truth,
// content-filter-names, invite-age, owner-alerts, db-hygiene). The three API roles, auth.uid() / auth.jwt() reading
// the request's claims as PostgREST sets them, Supabase's default grants, and the tables the files touch in the
// columns production has. `as(db, who, sql, params)` runs one statement as PostgREST would: who = a uid, 'service' or
// null (anon). `statusRow(db, n)` evaluates row n of sql/STATUS-check.sql.
// Needs PGlite (not a repo dependency): PGLITE=/path/to/@electric-sql/pglite/dist/index.js. Without it the tests
// say SKIP and exit 2 (not 0: a test that did not run is not a pass, audit TRUTH-32).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

export async function loadPGlite() {
  try { return (await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')).PGlite; }
  catch (e) { console.log('SKIP: PGlite not found (set PGLITE=/path/to/@electric-sql/pglite/dist/index.js). ' + e.message); process.exit(2); }
}

export const U = {
  A: '0000000a-0000-4000-8000-000000000001', B: '0000000b-0000-4000-8000-000000000002', C: '0000000c-0000-4000-8000-000000000003',
  D: '0000000d-0000-4000-8000-000000000004', ADMIN: '000000ad-0000-4000-8000-000000000005'
};

export async function world(extra) {
  const PGlite = await loadPGlite();
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif((select auth.jwt()) ->> 'sub', '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on all functions in schema auth to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, name text, user_type text,
      coach_id uuid, is_admin boolean not null default false, bio text, instagram text, tiktok text, avatar_url text,
      subscription_tier text default 'free', subscription_period_end timestamptz);
    create table public.workout_logs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, lift text, variant text,
      exercise_name text, weight numeric, reps integer, rpe numeric, e1rm numeric, e1rm_comp numeric, date date not null default current_date);
    create table public.bodyweight (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, date date not null, weight numeric);
    alter table public.profiles enable row level security;
    alter table public.workout_logs enable row level security;
    alter table public.bodyweight enable row level security;
    create policy profiles_select on public.profiles for select to authenticated using (true);
    create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
    create policy logs_own on public.workout_logs for all to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
    create policy bw_own on public.bodyweight for all to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
    create function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
      select coalesce((select p.is_admin from public.profiles p where p.id = (select auth.uid())), false) $$;
    insert into auth.users values ('${U.A}', 'sarah@example.com'), ('${U.B}', 'tom@example.com'), ('${U.C}', 'nina@example.com'),
      ('${U.D}', 'dev@example.com'), ('${U.ADMIN}', 'owner@example.com');
    insert into public.profiles (id, name, user_type, is_admin) values ('${U.A}', 'Sarah Kim', 'athlete', false), ('${U.B}', 'Tom Baker', 'athlete', false),
      ('${U.C}', 'Nina Park', 'coach', false), ('${U.D}', 'Dev Rao', 'athlete', false), ('${U.ADMIN}', 'The Owner', 'coach', true);
  `);
  if (extra) await db.exec(extra);
  return db;
}

// The club tables in the columns production has (migration-clubs*.sql, -instagram, -boards-tiktok), owner-only writes.
export const CLUB_TABLES = `
  create table public.clubs (id uuid primary key default gen_random_uuid(), name text not null, city text, description text, visibility text default 'public');
  create table public.club_members (club_id uuid not null references public.clubs(id) on delete cascade, user_id uuid not null, role text not null default 'member',
    display_name text not null, sex text, bodyweight_kg numeric, squat_kg numeric, bench_kg numeric, deadlift_kg numeric, total_kg numeric, dots numeric,
    week_start date, week_sessions int not null default 0, week_tonnage_kg numeric not null default 0, stats_updated_at timestamptz,
    instagram text, tiktok text, week_points int, week_prs int, week_hard_sets int, improve_pct numeric, season_id int, season_points int, prev_season_points int,
    joined_at timestamptz not null default now(), primary key (club_id, user_id), unique (user_id));
  create table public.club_posts (id uuid primary key default gen_random_uuid(), club_id uuid not null references public.clubs(id) on delete cascade, user_id uuid not null,
    display_name text not null default 'Lifter', kind text not null default 'set' check (kind in ('set', 'pr', 'session', 'note')), lift text, exercise text,
    weight_kg numeric, reps int, rpe numeric, e1rm_kg numeric, sets_count int, tonnage_kg numeric, caption text, created_at timestamptz not null default now());
  alter table public.clubs enable row level security;
  alter table public.club_members enable row level security;
  alter table public.club_posts enable row level security;
  create policy clubs_all on public.clubs for all to authenticated using (true) with check (true);
  create policy cm_select on public.club_members for select to authenticated using (true);
  create policy cm_insert on public.club_members for insert to authenticated with check (user_id = (select auth.uid()));
  create policy cm_update on public.club_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  create policy cp_select on public.club_posts for select to authenticated using (true);
  create policy cp_insert on public.club_posts for insert to authenticated with check (user_id = (select auth.uid()));
`;

export const run = async (db, sql) => { try { await db.exec(sql); return null; } catch (e) { return e.message; } };

export const as = async (db, who, q, p) => {
  const id = who && who !== 'service' ? (who.id || who) : null;
  const role = who === 'service' ? 'service_role' : id ? 'authenticated' : 'anon';
  const claims = id ? JSON.stringify({ sub: id, role: 'authenticated', aal: who.aal || 'aal1' }) : who === 'service' ? JSON.stringify({ role: 'service_role' }) : '';
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${role}`);
  try { const r = await db.query(q, p || []); return { rows: r.rows, n: r.affectedRows }; }
  catch (e) { return { err: e.message }; }
  finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); }
};

export async function statusRow(db, n) {
  const STATUS = read('sql/STATUS-check.sql');
  const m = new RegExp('\\(' + n + ',\\s*\'[^\']*(?:\'\'[^\']*)*\',\\s*([\\s\\S]*?)\\)\\s*(?=,\\s*\\(\\d+,|\\n\\))').exec(STATUS);
  if (!m) return 'missing';
  try { return (await db.query('select (' + m[1] + ') as applied')).rows[0].applied; } catch (e) { return 'error: ' + e.message; }
}

export function counter(name) {
  let pass = 0, fail = 0;
  const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
  const done = () => { console.log(`\n${name}: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };
  return { ok, done };
}
