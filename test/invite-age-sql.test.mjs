// sql/migration-invite-age-2026-12-09.sql in PGlite (STATUS-check row 72, audit PROD-06 / PAY-07 server side): one
// rule for how long an invite works. Before it, a 90-day-old code is "not found" on the join page yet still links the
// lifter when typed; after it the join page, the claim and the seat count agree: under 60 days works everywhere and
// holds a seat, over 60 works nowhere and holds none. The rest of each function is unchanged (a used code, a coach
// claiming their own, a fresh code). The number is readable by anon (powa_invite_days). Row 59's marker survives.
// Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/invite-age-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('invite-age-sql');

const db = await world(`
  alter table public.profiles add column brand_name text, add column brand_logo_url text, add column brand_color text;
  create table public.invites (code text primary key, coach_id uuid, used boolean not null default false, created_at timestamptz not null default now());
  alter table public.invites enable row level security;
  create policy invites_owner on public.invites for all to authenticated using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
  create function public.powa_effective_tier(t text, e timestamptz) returns text language sql stable as $$ select coalesce(t, 'free') $$;
`);
// The live functions first (as production has them), then the old codes.
const SF = read('sql/migration-security-fixes-2026-10-28.sql');
const pick = (src, from, to) => { const a = src.indexOf(from); const b = src.indexOf(to, a) + to.length; return src.slice(a, b); };
ok(!(await run(db, pick(read('sql/migration-security-2026-10-20.sql'), 'create or replace function public.claim_invite(invite_code text)', 'grant execute on function public.claim_invite(text) to authenticated;'))), 'the live claim_invite loads');
ok(!(await run(db, pick(SF, 'create or replace function public.invite_preview(p_code text)\nreturns table', 'grant execute on function public.invite_preview(text) to anon, authenticated;'))), 'the live invite_preview loads');
ok(!(await run(db, pick(SF, 'create or replace function public.guard_invite_seats()', 'for each row execute function public.guard_invite_seats();'))), 'the live guard_invite_seats loads');
await db.exec(`insert into public.invites (code, coach_id, created_at) values
  ('OLD901', '${U.C}', now() - interval '90 days'), ('OLD902', '${U.C}', now() - interval '90 days'), ('NEW301', '${U.C}', now() - interval '30 days')`);

const preview = async (code) => (await as(db, null, `select * from public.invite_preview($1)`, [code])).rows || [];
const claim = async (who, code) => as(db, who, `select public.claim_invite($1) as coach`, [code]);
ok((await preview('OLD901')).length === 0, 'before: the join page doesn\'t find a 90-day-old code');
const before = await claim(U.A, 'OLD901');
ok(before.rows && before.rows[0].coach === U.C, 'before: typing the same code still links the lifter (the split the audit found)');

ok(await statusRow(db, 72) === false, 'row 72 false before');
const r1 = await run(db, read('sql/migration-invite-age-2026-12-09.sql')), r2 = await run(db, read('sql/migration-invite-age-2026-12-09.sql'));
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 72) === true, 'row 72 true after');
const marker = (await db.query(`select count(*)::int n from pg_proc where proname in ('invite_preview', 'guard_invite_seats') and position('migration-security-fixes-2026-10-28' in prosrc) > 0`)).rows[0].n;
ok(marker === 2, 'both keep row 59\'s marker (row 59 stays true)');

const after = await claim(U.B, 'OLD902');
ok(after.rows && after.rows[0].coach === null, 'after: a 90-day-old code no longer links (same answer as a wrong code)');
ok((await db.query(`select coach_id from public.profiles where id = $1`, [U.B])).rows[0].coach_id === null, 'and the lifter is not linked');
ok((await preview('NEW301')).length === 1, 'a 30-day-old code: the join page finds it');
const fresh = await claim(U.D, 'NEW301');
ok(fresh.rows && fresh.rows[0].coach === U.C, 'and typing it links: ' + (fresh.err || JSON.stringify(fresh.rows)));
ok((await claim(U.B, 'NEW301')).rows[0].coach === null, 'a used code still doesn\'t');
await db.exec(`insert into public.invites (code, coach_id) values ('OWN111', '${U.C}')`);
ok((await claim(U.C, 'OWN111')).rows[0].coach === null, 'a coach still can\'t claim their own');

// Seats: the free plan's 3. The coach has 2 linked lifters (A from before, D now) and one live unused invite.
const seat = await as(db, U.C, `insert into public.invites (code, coach_id) values ('SEAT01', $1)`, [U.C]);
ok(seat.err && /INVITE_LIMIT_REACHED/.test(seat.err), 'two lifters + one live invite fill the free plan: ' + (seat.err || 'accepted'));
await db.exec(`update public.invites set created_at = now() - interval '61 days' where code = 'OWN111'`);
const seat2 = await as(db, U.C, `insert into public.invites (code, coach_id) values ('SEAT02', $1)`, [U.C]);
ok(!seat2.err, 'once that invite is past 60 days it holds no seat (and can\'t be claimed): ' + (seat2.err || 'ok'));
const days = await as(db, null, `select public.powa_invite_days() as d`);
ok(days.rows && days.rows[0].d === 60, 'anyone can read the rule: ' + (days.err || days.rows[0].d));
done();
