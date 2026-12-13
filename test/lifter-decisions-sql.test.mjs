// sql/migration-lifter-decisions-2026-12-13.sql in PGlite (STATUS-check row 107, decision D30): Find a coach lists only
// coaches with a bio who turned on "Show me in Find a coach" (profiles.directory_listed).
// Proves: nobody is listed until they turn it on; a coach with the switch on but a blank bio isn't; a hidden coach isn't;
// anon and a signed-in stranger see the same list; a lifter still gets their own coach (unlisted) and a coach their own
// row, each with directory_listed false so Find a coach leaves them out; a coach writes their own switch and nobody
// else's; the function keeps its grants; row 107 false before, true after; it runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/lifter-decisions-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('lifter-decisions-sql');
const FILE = read('sql/migration-lifter-decisions-2026-12-13.sql');

const E = '0000000e-0000-4000-8000-000000000006', F = '0000000f-0000-4000-8000-000000000007', G = '00000001-0000-4000-8000-000000000008';
// The live shape before: list_public_coaches from migration-boards-tiktok.sql, directory_hidden, country_code, created_at.
const db = await world(`
  alter table public.profiles add column directory_hidden boolean not null default false, add column country_code text,
    add column created_at timestamptz not null default now();
  insert into auth.users values ('${E}', 'eve@example.com'), ('${F}', 'finn@example.com'), ('${G}', 'gia@example.com');
  insert into public.profiles (id, name, user_type, bio) values ('${E}', 'Eve Coach', 'coach', 'Raw coach, meet prep.'),
    ('${F}', 'Finn Coach', 'coach', '   '), ('${G}', 'Gia Coach', 'coach', 'Hidden by the admin.');
  update public.profiles set bio = 'Strength coach for first meets.' where id = '${U.C}';
  update public.profiles set directory_hidden = true where id = '${G}';
  update public.profiles set coach_id = '${U.C}' where id = '${U.A}';
  create function public.list_public_coaches()
  returns table (id uuid, name text, bio text, avatar_url text, country_code text, instagram text, tiktok text, created_at timestamptz)
  language sql stable security definer set search_path = public as $$
    select p.id, p.name, p.bio, p.avatar_url, p.country_code, p.instagram, p.tiktok, p.created_at
      from public.profiles p
     where p.user_type = 'coach'
       and (coalesce(p.directory_hidden, false) = false
            or p.id = (select me.coach_id from public.profiles me where me.id = (select auth.uid())))
     order by p.created_at
  $$;
  revoke all on function public.list_public_coaches() from public;
  grant execute on function public.list_public_coaches() to anon, authenticated;
`);
const list = async (who) => {
  const r = await as(db, who, 'select id, directory_listed from public.list_public_coaches()');
  if (r.err) return { err: r.err };
  return { ids: r.rows.map((x) => x.id).sort(), listed: r.rows.filter((x) => x.directory_listed).map((x) => x.id).sort() };
};
const before = await as(db, null, 'select id from public.list_public_coaches()').then((r) => r.err ? { err: r.err } : { ids: r.rows.map((x) => x.id) });
ok(!before.err && before.ids.length === 4, 'before: anon sees every coach that is not hidden (4, the admin coach too): ' + JSON.stringify(before));

ok(await statusRow(db, 107) === false, 'row 107 false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 107) === true, 'row 107 true after');

let a = await list(null);
ok(!a.err && a.ids.length === 0, 'after, nobody has said yes: anon sees no coach: ' + JSON.stringify(a));

// The coaches turn the switch on, each on their own row.
for (const id of [U.C, E, F, G]) {
  const w = await as(db, id, 'update public.profiles set directory_listed = true where id = $1', [id]);
  ok(!w.err && w.n === 1, 'a coach turns their own switch on: ' + (w.err || w.n));
}
const other = await as(db, E, 'update public.profiles set directory_listed = false where id = $1', [U.C]);
ok(!other.err && other.n === 0, 'and can\'t turn another coach\'s off');

a = await list(null);
ok(!a.err && JSON.stringify(a.ids) === JSON.stringify([U.C, E].sort()), 'anon: Nina and Eve (bio, switch on); not Finn (blank bio), Gia (hidden): ' + JSON.stringify(a));
ok(JSON.stringify(a.listed) === JSON.stringify(a.ids), 'every row anon gets says directory_listed true');
const stranger = await list(U.B);
ok(JSON.stringify(stranger.ids) === JSON.stringify(a.ids), 'a signed-in stranger sees the same list');

// Nina turns it off: her own lifter still reads her (the Coach tab), flagged as not listed; strangers don't.
await as(db, U.C, 'update public.profiles set directory_listed = false where id = $1', [U.C]);
const lifter = await list(U.A);
ok(lifter.ids.includes(U.C) && !lifter.listed.includes(U.C), 'her lifter still gets her, with directory_listed false: ' + JSON.stringify(lifter));
ok(!(await list(null)).ids.includes(U.C), 'strangers no longer do');
const self = await list(U.C);
ok(self.ids.includes(U.C) && !self.listed.includes(U.C), 'and she gets her own row (her public page preview), not listed');
// Finn writes a bio: listed.
await as(db, F, 'update public.profiles set bio = $2 where id = $1', [F, 'Online coaching, RPE based.']);
ok((await list(null)).listed.includes(F), 'Finn writes a bio: listed');
// Grants stay.
const g = await db.query(`select has_function_privilege('anon', 'public.list_public_coaches()', 'execute') as anon,
  has_function_privilege('authenticated', 'public.list_public_coaches()', 'execute') as auth`);
ok(g.rows[0].anon && g.rows[0].auth, 'anon and signed-in may still call it');
const col = await db.query(`select column_default, is_nullable from information_schema.columns where table_name = 'profiles' and column_name = 'directory_listed'`);
ok(col.rows[0] && /false/.test(col.rows[0].column_default) && col.rows[0].is_nullable === 'NO', 'directory_listed is not null default false');
done();
