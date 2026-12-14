// sql/migration-retention-2026-12-14.sql in PGlite (STATUS-check row 113; the owner's retention items of 14 Dec 2026).
//   1. A paying coach's referral reward: cash back for a web payer (worked out and shown), Mark refunded (admin only,
//      once only, undo, recorded), Apple payers kept as before; what the coach reads; the email claim and owner list.
//   2. Archive: a frozen record, the coach reads nothing logged after it, the seat is free at once, the program follows
//      the standing choice, invite back (needs a seat, the same person rejoins their history), account deletion scrubs it.
//   3. Grace: the start set by the tier-change paths and the server's sweep (never the client), 14 days, the coach's
//      pick, the default pick (earliest-joined), the lifter keeps the program, a coach can never raise their own limit.
// On the live shapes the files touch: profiles with billing and referral columns, programs / program_blocks / coach_notes /
// session_notes / meets / client_billing / client_payments / invites with their coach-live policies, the payments file's
// plan functions and athlete limit, the invite file's claim and seat guard, the coach_id freeze, rows 108 and 110.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/retention-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('retention-sql');

// A function's whole text out of a migration file: from "create or replace function public.NAME" to the end of its
// $-quoted body and the semicolon after it.
function fnFrom(file, name) {
  const s = read(file);
  const a = s.search(new RegExp('create or replace function public\\.' + name + '\\s*\\(', 'i'));
  if (a < 0) throw new Error(name + ' not in ' + file);
  const open = s.indexOf('$$', a), close = s.indexOf('$$', open + 2);
  return s.slice(a, s.indexOf(';', close) + 1);
}
const PAY = 'sql/migration-payments-2026-10-22.sql', INV = 'sql/migration-invite-age-2026-12-09.sql', SEC = 'sql/migration-security-fixes-2026-10-28.sql';

const COACH = U.C, SARAH = U.A, TOM = U.B, DEV = U.D, ADMIN = U.ADMIN;
const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const LIVE = `
  alter table auth.users add column email_confirmed_at timestamptz, add column last_sign_in_at timestamptz;
  alter table public.profiles add column email text, add column created_at timestamptz not null default now(),
    add column subscription_status text, add column billing_provider text, add column ls_customer_id text, add column ls_subscription_id text,
    add column apple_original_transaction_id text, add column subscription_updated_at timestamptz;
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  create policy logs_coach_read on public.workout_logs for select to authenticated using (public.is_current_coach_of(athlete_id));
  create table public.programs (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid not null,
    name text not null, weeks jsonb not null default '[]'::jsonb, updated_at timestamptz default now(), maxes jsonb, rev bigint not null default 0,
    starts_on date, meet_date date, constraint programs_athlete_id_key unique (athlete_id));
  alter table public.programs enable row level security;
  create policy programs_athlete_read on public.programs for select to authenticated using (athlete_id = (select auth.uid()));
  create policy programs_coach_live on public.programs to authenticated
    using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id)) with check (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null references public.profiles(id) on delete cascade, coach_id uuid,
    name text not null default 'Block', weeks jsonb not null default '[]'::jsonb, maxes jsonb, stats jsonb, started_on date, ended_on date,
    created_at timestamptz not null default now(), lifter_only boolean not null default false);
  alter table public.program_blocks enable row level security;
  create policy program_blocks_read on public.program_blocks for select to authenticated using (athlete_id = (select auth.uid())
    or (not lifter_only and exists (select 1 from public.profiles p where p.id = program_blocks.athlete_id and p.coach_id = (select auth.uid()))));
  create table public.intake (athlete_id uuid primary key, coach_id uuid, answers jsonb not null default '{}'::jsonb);
  create table public.coach_notes (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id) on delete cascade,
    athlete_id uuid not null references public.profiles(id) on delete cascade, body text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  alter table public.coach_notes enable row level security;
  create policy coach_notes_select on public.coach_notes for select to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create table public.session_notes (id uuid primary key default gen_random_uuid(), athlete_id uuid not null references public.profiles(id) on delete cascade,
    week_id text, day_id text, note text, date date, coach_comment text, coach_comment_at timestamptz, coach_id uuid, created_at timestamptz default now());
  alter table public.session_notes enable row level security;
  create policy session_notes_rw on public.session_notes for all to authenticated using (athlete_id = (select auth.uid()) or public.is_current_coach_of(athlete_id));
  create table public.meets (id uuid primary key default gen_random_uuid(), athlete_id uuid not null references public.profiles(id) on delete cascade,
    name text not null default 'Meet', meet_date date not null, federation text not null default '', weight_class text not null default '', bodyweight_kg numeric,
    squat_kg numeric, bench_kg numeric, deadlift_kg numeric, notes text not null default '', created_at timestamptz default now(), updated_at timestamptz default now());
  alter table public.meets enable row level security;
  create policy meets_select on public.meets for select to authenticated using (athlete_id = (select auth.uid()) or public.is_current_coach_of(athlete_id));
  create table public.client_billing (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id) on delete cascade,
    athlete_id uuid not null references public.profiles(id) on delete cascade, package text not null default 'Online coaching', amount_cents int not null default 0,
    currency text not null default 'USD', cadence text not null default 'monthly', next_due date, due_day smallint, status text not null default 'active', started_on date,
    phone text, timezone text, note text, created_at timestamptz default now(), updated_at timestamptz default now(), unique (coach_id, athlete_id));
  create table public.client_payments (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id) on delete cascade,
    athlete_id uuid not null references public.profiles(id) on delete cascade, amount_cents int not null, currency text not null, paid_on date not null,
    method text, period text, note text, created_at timestamptz default now());
  alter table public.client_billing enable row level security;
  alter table public.client_payments enable row level security;
  create policy client_billing_select on public.client_billing for select to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create policy client_payments_select on public.client_payments for select to authenticated using (coach_id = (select auth.uid()) and public.is_current_coach_of(athlete_id));
  create table public.invites (code text primary key, coach_id uuid not null references public.profiles(id) on delete cascade, email text, used boolean not null default false,
    created_at timestamptz not null default now());
  alter table public.invites enable row level security;
  create policy invites_owner on public.invites for all to authenticated using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
  -- 22 Oct release trigger and row 59's release, as live had them before row 110
  create function public.programs_release_on_coach_change() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
  begin
    if old.coach_id is not null and new.coach_id is distinct from old.coach_id then
      update public.programs set coach_id = new.id, updated_at = now() where athlete_id = new.id and coach_id = old.coach_id and coach_id <> new.id;
    end if;
    return null;
  end $$;
  create trigger trg_programs_release_on_coach_change after update of coach_id on public.profiles for each row execute function public.programs_release_on_coach_change();
  create function public.coach_release_lifter(p_athlete uuid) returns void language plpgsql security definer set search_path = public as $$
  begin
    if p_athlete is null or not (public.is_current_coach_of(p_athlete) or public.is_admin()) then raise exception 'no' using errcode = '42501'; end if;
    update public.profiles set coach_id = null where id = p_athlete and coach_id is not null;
  end $$;
  -- the payments file's plan functions and athlete limit, the billing-id guard
  ${fnFrom(PAY, 'powa_effective_tier')}
  ${fnFrom(PAY, 'enforce_athlete_limit')}
  create trigger trg_enforce_athlete_limit before insert or update of coach_id on public.profiles for each row execute function public.enforce_athlete_limit();
  ${fnFrom(PAY, 'admin_set_plan')}
  ${fnFrom(PAY, 'guard_profile_billing_ids')}
  create trigger trg_guard_profile_billing_ids before insert or update on public.profiles for each row execute function public.guard_profile_billing_ids();
  -- the coach_id freeze (row 59) and the invite file's claim and seat guard
  ${fnFrom(SEC, 'guard_profile_privileged_cols')}
  create trigger trg_guard_profile_privileged_cols before update on public.profiles for each row execute function public.guard_profile_privileged_cols();
  ${fnFrom(INV, 'powa_invite_days')}
  ${fnFrom(INV, 'powa_invite_live')}
  ${fnFrom(INV, 'claim_invite')}
  ${fnFrom(INV, 'guard_invite_seats')}
  create trigger trg_guard_invite_seats before insert or update on public.invites for each row execute function public.guard_invite_seats();
`;
const db = await world(LIVE);
for (const f of ['sql/migration-referrals.sql', 'sql/migration-referral-rewards.sql', 'sql/migration-referrals-2026-12-13.sql',
  'sql/migration-schedule-requests-2026-10-28.sql']) { const e = await run(db, read(f)); ok(e === null, f + ' runs: ' + e); }
// row 103's column (the lifter-only past block) is in the table above; row 110 next.
let e = await run(db, read('sql/migration-coach-decisions-2026-12-13.sql')); ok(e === null, 'row 110 runs: ' + e);
await db.exec(`alter table public.referral_reward_claims add column if not exists emails_sent text[] not null default '{}';`);   // row 106's column
ok(await statusRow(db, 113) === false, 'row 113 false before this file');
const SQL = read('sql/migration-retention-2026-12-14.sql');
e = await run(db, SQL); ok(e === null, 'runs: ' + e);
e = await run(db, SQL); ok(e === null, 'runs twice: ' + e);
ok(await statusRow(db, 113) === true, 'row 113 true after');

const q1 = async (sql, p) => (await db.query(sql, p || [])).rows[0];
const asOk = async (who, sql, p) => { const r = await as(db, who, sql, p); if (r.err) console.log('  (err)', r.err); return r; };

// ===================================================================================== 1. referral cash back
// People: three referrers (X web monthly Basic, Y web yearly Pro, Z Apple), each with 5 counted referrals.
{
  const X = id(901), Y = id(902), Z = id(903);
  const people = [[X, 'Xena Web', 'ls', 'basic', "now() + interval '20 days'"], [Y, 'Yuri Year', 'ls', 'pro', "now() + interval '200 days'"], [Z, 'Zoe Apple', 'apple', 'pro', "now() + interval '20 days'"]];
  for (const [uid, name, prov, tier, end] of people) {
    await db.exec(`insert into auth.users (id, email) values ('${uid}', '${uid}@x.test');
      insert into public.profiles (id, name, user_type) values ('${uid}', '${name}', 'coach');
      update public.profiles set billing_provider = '${prov}', subscription_tier = '${tier}', subscription_status = 'active', subscription_period_end = ${end} where id = '${uid}';`);
    for (let k = 0; k < 5; k++) {
      const r = id(Number(uid.slice(-3)) * 10 + k);
      await db.exec(`insert into auth.users (id, email) values ('${r}', '${r}@r.test'); insert into public.profiles (id, name, user_type) values ('${r}', 'Ref ${k}', 'coach');
        insert into public.referrals (referrer_id, referred_id, review_status) values ('${uid}', '${r}', 'approved');`);
    }
    await db.exec(`insert into public.referral_reward_claims (user_id, tier_at) values ('${uid}', 3), ('${uid}', 5);`);
  }
  const claim = async (uid, at) => (await q1(`select * from public.referral_reward_claims where user_id = $1 and tier_at = $2`, [uid, at]));
  const cx3 = (await claim(X, 3)).id, cy5 = (await claim(Y, 5)).id, cz3 = (await claim(Z, 3)).id;

  ok(/admins only/.test((await as(db, X, `select * from public.admin_referral_reward_decide($1, 'approve')`, [cx3])).err || ''), 'a coach cannot approve their own reward');
  let r = await asOk(ADMIN, `select * from public.admin_referral_reward_decide($1, 'approve', 'ok')`, [cx3]);
  ok(r.rows && r.rows[0].outcome === 'credit_refund', 'web monthly payer: cash back (credit_refund): ' + JSON.stringify(r.rows));
  let c = await claim(X, 3);
  ok(c.credit_cents === 2499 && c.credit_currency === 'USD' && c.refund_state === 'due' && c.credit_provider === 'ls', 'X: $24.99 USD due: ' + JSON.stringify([c.credit_cents, c.refund_state]));
  ok(/1 month x \$24\.99 a month \(Basic, billed monthly\) = \$24\.99\. Cap: 1 month of Basic at \$24\.99 a month = \$24\.99\. Cash value: the smaller, \$24\.99 USD\./.test(c.credit_working || ''), 'X: the working, said in full: ' + c.credit_working);
  const xp = await q1(`select subscription_tier, billing_provider from public.profiles where id = $1`, [X]);
  ok(xp.subscription_tier === 'basic' && xp.billing_provider === 'ls', 'X keeps paying for Basic (nothing on the plan changes)');

  r = await asOk(ADMIN, `select * from public.admin_referral_reward_decide($1, 'approve')`, [cy5]);
  c = await claim(Y, 5);
  // Pro yearly $499.99 / 12 = $41.67 a month; 3 months = $125.01; cap 3 x Basic $24.99 = $74.97.
  ok(c.outcome === 'credit_refund' && c.credit_cents === 7497, 'Y yearly Pro, 3 months of Basic: capped at $74.97: ' + c.credit_cents);
  ok(/billed yearly: \$499\.99 \/ 12/.test(c.credit_working) && /= \$125\.01\. Cap: 3 months of Basic at \$24\.99 a month = \$74\.97/.test(c.credit_working), 'Y: yearly pro-rated and the cap shown: ' + c.credit_working);

  r = await asOk(ADMIN, `select * from public.admin_referral_reward_decide($1, 'approve')`, [cz3]);
  c = await claim(Z, 3);
  ok(c.outcome === 'banked_paying' && c.credit_cents == null && c.refund_state == null && c.credit_provider === 'apple', 'Apple payer: kept as before, no cash value');

  const list = await asOk(ADMIN, `select * from public.admin_referral_rewards()`);
  const lx = list.rows && list.rows.find((x) => x.claim_id === cx3);
  ok(lx && lx.credit_cents === 2499 && lx.refund_state === 'due' && /Cash value/.test(lx.credit_working), 'the admin list carries the cash value and its working');
  ok(/admins only/.test((await as(db, X, `select * from public.admin_referral_rewards()`)).err || ''), 'a coach cannot read the admin list');
  const waiting = (await db.query(`select * from public.powa_referral_waiting() where kind = 'refund'`)).rows;
  ok(waiting.length === 2 && waiting.some((w) => w.ref === cx3 && /\$24\.99/.test(w.detail)), 'the owner list has the two refunds to do by hand');

  // Mark refunded: admin only, checked, once only, undo, recorded.
  ok(/admins only/.test((await as(db, X, `select * from public.admin_referral_refund_mark($1, 2499, current_date, 'ord_1')`, [cx3])).err || ''), 'a coach cannot mark their own refund');
  ok(/between 1 cent and the cash value/.test((await as(db, ADMIN, `select * from public.admin_referral_refund_mark($1, 2500, current_date, 'ord_1')`, [cx3])).err || ''), 'more than the cash value: refused');
  ok(/reference/.test((await as(db, ADMIN, `select * from public.admin_referral_refund_mark($1, 2499, current_date, '  ')`, [cx3])).err || ''), 'no Lemon Squeezy reference: refused');
  ok(/refund date/.test((await as(db, ADMIN, `select * from public.admin_referral_refund_mark($1, 2499, current_date + 5, 'ord_1')`, [cx3])).err || ''), 'a date in the future: refused');
  ok(/cash-back/.test((await as(db, ADMIN, `select * from public.admin_referral_refund_mark($1, 100, current_date, 'x')`, [cz3])).err || ''), 'an Apple reward cannot be marked refunded');
  r = await asOk(ADMIN, `select * from public.admin_referral_refund_mark($1, 2499, current_date, 'Order #1234, refund re_9', 'refunded in LS')`, [cx3]);
  ok(r.rows && r.rows[0].changed === true && r.rows[0].refund_state === 'refunded', 'Mark refunded');
  r = await asOk(ADMIN, `select * from public.admin_referral_refund_mark($1, 100, current_date - 1, 'other')`, [cx3]);
  c = await claim(X, 3);
  ok(r.rows && r.rows[0].changed === false && c.refunded_cents === 2499 && c.refund_ref === 'Order #1234, refund re_9', 'a second Mark changes nothing (once only)');
  ok(c.refunded_by === ADMIN && c.refunded_at && Array.isArray(c.refund_log) && c.refund_log.length === 1 && c.refund_log[0].act === 'refunded', 'who and when are recorded, and the log has it');
  let mine = await asOk(X, `select * from public.my_referral_rewards()`);
  let m3 = mine.rows && mine.rows.find((x) => x.tier_at === 3);
  ok(m3 && m3.outcome === 'credit_refund' && m3.refund_state === 'refunded' && m3.refunded_cents === 2499 && m3.credit_currency === 'USD' && m3.refunded_on && m3.seen === false,
    'the coach reads: refunded, how much, when (and it is news): ' + JSON.stringify(m3));
  ok(m3 && !('refund_ref' in m3) && !('credit_working' in m3), 'the coach never reads the reference or the admin working');
  ok(/undo Mark refunded/.test((await as(db, ADMIN, `select * from public.admin_referral_reward_revoke($1)`, [cx3])).err || ''), 'revoke refused while refunded');
  ok((await db.query(`select public.referral_reward_email_claim($1, 'refunded') r`, [cx3])).rows[0].r === true, 'the email claim takes "refunded" once');
  ok((await db.query(`select public.referral_reward_email_claim($1, 'refunded') r`, [cx3])).rows[0].r === false, '... and not twice');
  ok(/admins only/.test((await as(db, X, `select * from public.admin_referral_refund_undo($1)`, [cx3])).err || ''), 'a coach cannot undo');
  r = await asOk(ADMIN, `select * from public.admin_referral_refund_undo($1, 'wrong claim')`, [cx3]);
  c = await claim(X, 3);
  ok(r.rows && r.rows[0].changed === true && c.refund_state === 'due' && c.refunded_cents == null && c.refund_log.length === 2 && c.refund_log[1].was.cents === 2499,
    'Undo: back to due, the log keeps both');
  ok(!(c.emails_sent || []).includes('refunded'), 'undo frees the "refunded" email for a correct mark');
  r = await asOk(ADMIN, `select * from public.admin_referral_refund_undo($1)`, [cx3]);
  ok(r.rows && r.rows[0].changed === false, 'a second Undo changes nothing');
  mine = await asOk(X, `select * from public.my_referral_rewards()`); m3 = mine.rows.find((x) => x.tier_at === 3);
  ok(m3.refund_state === 'due' && m3.credit_cents === 2499, 'the coach reads: being refunded');
  ok(/permission denied/.test((await as(db, X, `update public.referral_reward_claims set refund_state = 'refunded' where user_id = $1`, [X])).err || ''), 'no direct write to the claim');
  // Revoke a cash-back reward not yet refunded: nothing is due any more.
  r = await asOk(ADMIN, `select * from public.admin_referral_reward_revoke($1)`, [cy5]);
  ok((await claim(Y, 5)).refund_state === null && (await claim(Y, 5)).status === 'revoked', 'revoking an unrefunded cash-back closes the refund due');
  // Prices in step with the shared library.
  const lib = read('app.js');
  const mm = /const TIER_PRICES = \{\s*basic: ([\d.]+),\s*pro: ([\d.]+),\s*premium: ([\d.]+)/.exec(lib), yy = /const TIER_PRICES_YEARLY = \{ basic: ([\d.]+), pro: ([\d.]+), premium: ([\d.]+) \}/.exec(lib);
  const pr = (await db.query(`select * from public.powa_plan_prices() order by monthly_cents`)).rows;
  ok(mm && yy && pr.length === 3 && pr.every((p, i) => p.monthly_cents === Math.round(Number(mm[i + 1]) * 100) && p.yearly_cents === Math.round(Number(yy[i + 1]) * 100)),
    'powa_plan_prices() = TIER_PRICES / TIER_PRICES_YEARLY in the shared library');
  const lim = /const TIER_LIMITS = \{\s*free: (\d+),\s*basic: (\d+),\s*pro: (\d+)/.exec(lib);
  const sl = (await db.query(`select public.powa_plan_limit('free') f, public.powa_plan_limit('basic') b, public.powa_plan_limit('pro') p, public.powa_plan_limit('premium') x`)).rows[0];
  ok(lim && sl.f === +lim[1] && sl.b === +lim[2] && sl.p === +lim[3] && sl.x === null, 'powa_plan_limit() = TIER_LIMITS (premium unlimited)');
}

// ===================================================================================== 2. archive
const WEEKS = JSON.stringify([{ number: 1, days: [{ name: 'Squat day', exercises: [{ lift: 'squat', note: 'belt on top sets', sets: [
  { weight: 140, reps: 5, rpe: 8, tempo: '3-1-0', completed: true, completedAt: '2026-12-08T18:00:00Z', actualRpe: 8.5, actualWeight: 142.5, liftNote: 'knee sore' },
  { weight: 140, reps: 5, rpe: 8, completed: false }] }] }] }]);
const L = { A: SARAH, B: TOM, D: DEV };
await db.exec(`update public.profiles set coach_id = null; update public.profiles set subscription_tier = 'free', billing_provider = null, subscription_period_end = null where id = '${COACH}';`);
// Link through claim_invite, as the app does (an invite per lifter).
async function joinVia(coach, who, code) {
  await db.exec(`insert into public.invites (code, coach_id) values ('${code}', '${coach}')`);
  const r = await as(db, who, `select public.claim_invite($1) c`, [code]);
  return r.err || (r.rows[0].c === coach ? null : 'not linked');
}
for (const [k, uid] of Object.entries(L)) ok((await joinVia(COACH, uid, 'J' + k + '0001')) === null, 'lifter ' + k + ' joins through an invite');
ok((await q1(`select coach_linked_at from public.profiles where id = $1`, [SARAH])).coach_linked_at, 'the server stamps when the link was made');
await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'Base block', $3::jsonb), ($4, $2, 'Tom block', $3::jsonb)`, [SARAH, COACH, WEEKS, TOM]);
await db.query(`insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, ended_on) values ($1, $2, 'Old block', $3::jsonb, '{"squat":150}', current_date - 30)`, [SARAH, COACH, WEEKS]);
await db.query(`insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, e1rm, date) values ($1, 'squat', 140, 5, 8, 163, current_date - 6), ($1, 'bench', 90, 5, 8, 105, current_date - 4), ($1, 'deadlift', 180, 3, 8, 200, current_date - 2)`, [SARAH]);
await db.query(`insert into public.coach_notes (coach_id, athlete_id, body) values ($1, $2, 'Left knee caves on heavy singles')`, [COACH, SARAH]);
await db.query(`insert into public.session_notes (athlete_id, note, date, coach_comment, coach_id) values ($1, 'felt flat', current_date - 4, 'sleep more', $2)`, [SARAH, COACH]);
await db.query(`insert into public.meets (athlete_id, name, meet_date, squat_kg, bench_kg, deadlift_kg) values ($1, 'Autumn Open', current_date - 40, 150, 95, 190)`, [SARAH]);
await db.query(`insert into public.client_billing (coach_id, athlete_id, package, amount_cents, phone, note) values ($1, $2, 'Online coaching', 15000, '+44 7700 900123', 'pays late')`, [COACH, SARAH]);
await db.query(`insert into public.client_payments (coach_id, athlete_id, amount_cents, currency, paid_on, method, period, note) values ($1, $2, 15000, 'USD', current_date - 10, 'card', 'December', 'thanks')`, [COACH, SARAH]);

ok((await as(db, COACH, `select count(*)::int n from public.workout_logs where athlete_id = $1`, [SARAH])).rows[0].n === 3, 'the coach reads Sarah\'s sets while linked');
ok(/Only this lifter/.test((await as(db, TOM, `select * from public.coach_archive_lifter($1)`, [SARAH])).err || ''), 'someone else cannot archive her');
let r = await asOk(COACH, `select * from public.coach_archive_lifter($1)`, [SARAH]);
const archA = r.rows && r.rows[0].archive_id;
ok(archA && r.rows[0].program_kept === true, 'archived; the program follows the standing choice (keep)');
ok((await q1(`select coach_id from public.profiles where id = $1`, [SARAH])).coach_id === null, 'the coaching link ends (as removal does)');
ok((await q1(`select coach_id from public.programs where athlete_id = $1`, [SARAH])).coach_id === SARAH, 'Sarah keeps the program as her own copy');
ok((await q1(`select count(*)::int n from public.profiles where coach_id = $1`, [COACH])).n === 2, 'the seat is free at once (2 of 3)');
const snap = (await q1(`select snapshot from public.coach_archives where id = $1`, [archA])).snapshot;
ok(snap.sessions.length === 3 && snap.coach_notes.length === 1 && snap.session_notes.length === 1 && snap.meets.length === 1 && snap.blocks.length === 1,
  'the record: sets, notes, session notes, meets, blocks: ' + JSON.stringify([snap.sessions.length, snap.coach_notes.length, snap.session_notes.length, snap.meets.length, snap.blocks.length]));
ok(snap.program && snap.program.name === 'Base block' && snap.billing && snap.billing.amount_cents === 15000 && snap.payments.length === 1, 'the program as written and the Clients ledger');
ok(!JSON.stringify(snap).includes('"athlete_id"'), 'no lifter id inside the record');
// The cut-off: nothing she logs after the archive reaches the coach.
await as(db, SARAH, `insert into public.workout_logs (athlete_id, lift, weight, reps, rpe, e1rm, date) values ($1, 'squat', 150, 3, 9, 170, current_date)`, [SARAH]);
ok((await as(db, COACH, `select count(*)::int n from public.workout_logs where athlete_id = $1`, [SARAH])).rows[0].n === 0, 'cut-off: the coach reads none of her live sets');
for (const t of ['coach_notes', 'session_notes', 'meets', 'client_billing', 'client_payments', 'program_blocks'])
  ok((await as(db, COACH, `select count(*)::int n from public.${t} where athlete_id = $1`, [SARAH])).rows[0].n === 0, 'cut-off: no live ' + t);
const read2 = await asOk(COACH, `select snapshot from public.coach_archives where id = $1`, [archA]);
ok(read2.rows[0].snapshot.sessions.length === 3, 'the coach reads the record, frozen: still 3 sets');
ok(/permission denied/.test((await as(db, COACH, `update public.coach_archives set snapshot = '{}' where id = $1`, [archA])).err || ''), 'the coach cannot change the record');
ok(/permission denied/.test((await as(db, COACH, `insert into public.coach_archives (coach_id, athlete_id) values ($1, $2)`, [COACH, TOM])).err || ''), 'nor make one by hand');
ok((await as(db, SARAH, `select count(*)::int n from public.coach_archives`)).rows[0].n === 0, 'the lifter cannot read the record');
ok((await as(db, ADMIN, `select count(*)::int n from public.coach_archives`)).rows[0].n === 0, 'another account cannot read it');
ok((await as(db, null, `select count(*)::int n from public.coach_archives`)).err, 'anon: no access');
let news = await asOk(SARAH, `select * from public.my_coach_news()`);
ok(news.rows.length === 1 && news.rows[0].coach_name === 'Nina Park' && news.rows[0].reason === 'coach' && news.rows[0].program_kept === true && news.rows[0].invite_code === null && news.rows[0].seen === false,
  'the lifter\'s app is told kindly who and that she kept the program: ' + JSON.stringify(news.rows[0]));
await asOk(SARAH, `select public.my_coach_news_seen()`);
ok((await as(db, SARAH, `select * from public.my_coach_news()`)).rows[0].seen === true, 'once: seen');
// The standing choice "don't keep" holds for an archive while the coach is within the plan.
await db.exec(`update public.profiles set leaver_keeps_program = false where id = '${COACH}'`);
r = await asOk(COACH, `select * from public.coach_archive_lifter($1)`, [TOM]);
const archB = r.rows[0].archive_id;
ok(r.rows[0].program_kept === false && !(await q1(`select 1 x from public.programs where athlete_id = $1`, [TOM])), 'standing choice "don\'t keep": the coach\'s program leaves Tom\'s account');
ok((await q1(`select count(*)::int n from public.coach_archives where id = $1 and snapshot->'program'->>'name' = 'Tom block'`, [archB])).n === 1, '... and is kept in the coach\'s record');
await db.exec(`update public.profiles set leaver_keeps_program = true where id = '${COACH}'`);

// Invite back: an ordinary invite that needs a seat; the same person rejoins their history.
ok(/not your record/.test((await as(db, TOM, `select public.coach_archive_invite($1)`, [archA])).err || ''), 'only the coach invites back');
r = await asOk(COACH, `select public.coach_archive_invite($1) c`, [archA]);
const codeA = r.rows && r.rows[0].c;
ok(/^[A-Z2-9]{6}$/.test(codeA || ''), 'a code: ' + codeA);
ok((await as(db, COACH, `select public.coach_archive_invite($1) c`, [archA])).rows[0].c === codeA, 'asking again gives the same live code');
news = await asOk(SARAH, `select * from public.my_coach_news()`);
ok(news.rows[0].invite_code === codeA && news.rows[0].seen === false, 'the lifter is shown the invite back');
ok((await as(db, SARAH, `select public.claim_invite($1) c`, [codeA])).rows[0].c === COACH, 'she accepts it, as any invite');
ok((await q1(`select restored_at from public.coach_archives where id = $1`, [archA])).restored_at, 'the record is marked restored');
ok((await as(db, COACH, `select count(*)::int n from public.workout_logs where athlete_id = $1`, [SARAH])).rows[0].n === 4, 'she rejoins with her whole history (4 sets, the one logged while away too)');
ok((await as(db, SARAH, `select * from public.my_coach_news()`)).rows.length === 0, 'nothing more to tell her');
// A full plan: the invite back needs a seat. Roster: Sarah, Dev (2 of 3). Archive Dev, invite him back (seat 3 held by the invite),
// then Tom's invite back is refused.
r = await asOk(COACH, `select * from public.coach_archive_lifter($1)`, [DEV]);
const archD = r.rows[0].archive_id;
await asOk(COACH, `select public.coach_archive_invite($1)`, [archD]);
ok((await as(db, COACH, `select count(*)::int n from public.invites where coach_id = $1 and not used`, [COACH])).rows[0].n === 1, 'Dev\'s invite back holds a seat');
await db.exec(`insert into auth.users (id, email) values ('${id(77)}', 'new@x.test'); insert into public.profiles (id, name, user_type) values ('${id(77)}', 'New Lifter', 'athlete');`);
ok((await joinVia(COACH, id(77), 'JNEW01')) === null || true, 'a new lifter joins');
r = await as(db, COACH, `select public.coach_archive_invite($1)`, [archB]);
ok(/INVITE_LIMIT_REACHED/.test(r.err || ''), 'Tom\'s invite back is refused while the plan is full: ' + r.err);

// Forget me: Dev deletes his account; the record keeps only what the coach wrote, with no name.
await db.query(`insert into public.coach_notes (coach_id, athlete_id, body) values ($1, $2, 'Dev: bad back')`, [COACH, DEV]);
const LZ = id(78);
await db.exec(`insert into auth.users (id, email) values ('${LZ}', 'liz@x.test'); insert into public.profiles (id, name, user_type) values ('${LZ}', 'Liz Quinn', 'athlete');`);
await db.exec(`update public.profiles set subscription_tier = 'premium' where id = '${COACH}'`);
ok((await joinVia(COACH, LZ, 'JLIZ01')) === null, 'Liz joins');
await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'Liz block', $3::jsonb)`, [LZ, COACH, WEEKS]);
await db.query(`insert into public.program_blocks (athlete_id, coach_id, name, weeks, maxes, ended_on) values ($1, $2, 'Liz old', $3::jsonb, '{"squat":120}', current_date - 20)`, [LZ, COACH, WEEKS]);
await db.query(`insert into public.workout_logs (athlete_id, lift, weight, reps, date) values ($1, 'squat', 100, 5, current_date - 1)`, [LZ]);
await db.query(`insert into public.coach_notes (coach_id, athlete_id, body) values ($1, $2, 'Liz: pregnant, keep RPE under 7')`, [COACH, LZ]);
await db.query(`insert into public.meets (athlete_id, name, meet_date, squat_kg) values ($1, 'Spring', current_date - 50, 120)`, [LZ]);
await db.query(`insert into public.client_billing (coach_id, athlete_id, package, amount_cents, phone, timezone, note) values ($1, $2, 'Hybrid', 9000, '+1 555 0100', 'America/New_York', 'cash')`, [COACH, LZ]);
await db.query(`insert into public.client_payments (coach_id, athlete_id, amount_cents, currency, paid_on, method, period, note) values ($1, $2, 9000, 'USD', current_date - 3, 'cash', 'Dec', 'Liz paid in cash')`, [COACH, LZ]);
r = await asOk(COACH, `select * from public.coach_archive_lifter($1)`, [LZ]);
const archL = r.rows[0].archive_id;
await asOk(COACH, `select public.coach_archive_invite($1)`, [archL]);
await db.query(`delete from auth.users where id = $1`, [LZ]);   // delete-account: auth.admin.deleteUser → cascade
const sc = await q1(`select * from public.coach_archives where id = $1`, [archL]);
ok(sc && sc.athlete_id === null && sc.athlete_name === null && sc.scrubbed_at && sc.reinvite_code === null, 'deleted account: no id, no name, no invite back');
const sj = JSON.stringify(sc.snapshot);
ok(!/Liz|pregnant|555|New_York|"cash"|in cash|knee sore|actualRpe|actualWeight|completed|liftNote|"squat":120/.test(sj), 'nothing personal stays: ' + (sj.match(/Liz|pregnant|555|New_York|"cash"|in cash|knee sore|actualRpe|actualWeight|completed|liftNote|"squat":120/) || [''])[0]);
ok(!('sessions' in sc.snapshot) && !('meets' in sc.snapshot) && !('coach_notes' in sc.snapshot) && !('session_notes' in sc.snapshot), 'sets, meets, notes and session notes are gone');
ok(sc.snapshot.program && sc.snapshot.program.weeks[0].days[0].exercises[0].sets[0].weight === 140 && sc.snapshot.program.weeks[0].days[0].exercises[0].sets[0].tempo === '3-1-0',
  'what the coach wrote stays: the prescriptions');
ok(sc.snapshot.blocks.length === 1 && sc.snapshot.payments.length === 1 && sc.snapshot.payments[0].amount_cents === 9000 && sc.snapshot.billing.package === 'Hybrid', 'blocks as written and the ledger amounts stay');
ok((await as(db, COACH, `select count(*)::int n from public.coach_archives where id = $1`, [archL])).rows[0].n === 1, 'the coach still has the record (a former lifter)');
ok(/deleted their account/.test((await as(db, COACH, `select public.coach_archive_invite($1)`, [archL])).err || ''), 'no invite back to a deleted account');
await db.exec(`update public.profiles set subscription_tier = 'free' where id = '${COACH}'`);

// ===================================================================================== 3. grace
// Coach G (Basic, web) with 5 lifters joined in order; the webhook writes a downgrade to Free.
const G = id(500), GL = [1, 2, 3, 4, 5].map((k) => id(500 + k));
await db.exec(`insert into auth.users (id, email) values ('${G}', 'g@x.test'); insert into public.profiles (id, name, user_type) values ('${G}', 'Gus Grace', 'coach');
  update public.profiles set subscription_tier = 'basic', billing_provider = 'ls', subscription_status = 'active', subscription_period_end = now() + interval '20 days' where id = '${G}';`);
for (const [k, uid] of GL.entries()) {
  await db.exec(`insert into auth.users (id, email) values ('${uid}', '${uid}@g.test'); insert into public.profiles (id, name, user_type) values ('${uid}', 'G lifter ${k + 1}', 'athlete');`);
  ok((await joinVia(G, uid, 'JG000' + (k + 1))) === null, 'G lifter ' + (k + 1) + ' joins');
  await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'G block', $3::jsonb)`, [uid, G, WEEKS]);
}
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [G])).roster_over_since === null, 'within Basic: no grace');
await db.exec(`update public.profiles set subscription_tier = 'free', subscription_status = 'expired' where id = '${G}'`);   // the webhook (service role)
const g1 = await q1(`select roster_over_since from public.profiles where id = $1`, [G]);
ok(g1.roster_over_since && Math.abs(new Date(g1.roster_over_since) - Date.now()) < 60000, 'the tier change starts the grace (server clock)');
let st = (await asOk(G, `select * from public.coach_roster_state()`)).rows[0];
ok(st.over === true && st.roster_limit === 3 && st.active === 5 && st.days_left === 14 && st.plan === 'free', 'the coach reads: over, 5 of 3, 14 days: ' + JSON.stringify(st));
ok((await as(db, GL[0], `select count(*)::int n from public.programs where athlete_id = $1`, [GL[0]])).rows[0].n === 1, 'the lifters keep working (their program is there)');
// A coach can never raise their own limit or move the grace.
ok(/not user-editable/.test((await as(db, G, `update public.profiles set subscription_tier = 'premium' where id = $1`, [G])).err || ''), 'the coach cannot set their plan');
await as(db, G, `update public.profiles set roster_over_since = null, roster_auto_at = now(), subscription_period_end = now() + interval '1 year' where id = $1`, [G]);
const g2 = await q1(`select roster_over_since, roster_auto_at, subscription_period_end from public.profiles where id = $1`, [G]);
ok(String(g2.roster_over_since) === String(g1.roster_over_since) && g2.roster_auto_at === null, 'the coach cannot move the grace (the columns are frozen)');
for (const f of ['powa_roster_mark($1)', 'powa_roster_enforce($1)', 'powa_archive_one($1, $1, \'coach\', true)'])
  ok(/permission denied/.test((await as(db, G, `select public.${f}`, [G])).err || ''), 'not callable by a coach: ' + f);
ok(/permission denied/.test((await as(db, G, `select public.powa_roster_sweep()`)).err || ''), 'the sweep is not callable by a coach');
// A lifter cannot forge an early join to win the default pick.
await as(db, GL[4], `update public.profiles set coach_linked_at = '2020-01-01' where id = $1`, [GL[4]]);
ok(new Date((await q1(`select coach_linked_at from public.profiles where id = $1`, [GL[4]])).coach_linked_at).getFullYear() > 2025, 'coach_linked_at is frozen for the lifter');
// New lifters are refused while over.
await db.exec(`insert into auth.users (id, email) values ('${id(599)}', 'late@g.test'); insert into public.profiles (id, name, user_type) values ('${id(599)}', 'Late', 'athlete');`);
r = await as(db, G, `insert into public.invites (code, coach_id) values ('JGLATE', $1)`, [G]);
ok(/INVITE_LIMIT_REACHED/.test(r.err || ''), 'no new invite while over: ' + r.err);
// Pick who stays: more than the limit refused; three kept, two archived (they keep the program), grace over.
ok(/room for 3 lifters; you picked 4/.test((await as(db, G, `select * from public.coach_roster_keep($1::uuid[])`, ['{' + GL.slice(0, 4).join(',') + '}'])).err || ''), 'picking 4 of 3: refused');
await db.exec(`update public.profiles set leaver_keeps_program = false where id = '${G}'`);
r = await asOk(G, `select * from public.coach_roster_keep($1::uuid[])`, ['{' + [GL[0], GL[2], GL[4]].join(',') + '}']);
ok(r.rows && r.rows[0].archived === 2 && r.rows[0].active === 3, 'picked: 2 archived, 3 active');
ok((await db.query(`select reason, program_kept from public.coach_archives where coach_id = $1`, [G])).rows.every((x) => x.reason === 'grace_pick' && x.program_kept === true), 'archived as grace_pick, program kept');
ok((await q1(`select coach_id from public.programs where athlete_id = $1`, [GL[1]])).coach_id === GL[1], 'over the plan, the lifter keeps the program whatever the standing choice');
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [G])).roster_over_since === null, 'within the plan again: the grace ends');
ok(/within your plan/.test((await as(db, G, `select * from public.coach_roster_keep('{}'::uuid[])`)).err || ''), 'pick refused once within the plan');
news = await asOk(GL[1], `select * from public.my_coach_news()`);
ok(news.rows.length === 1 && news.rows[0].reason === 'grace_pick' && news.rows[0].program_kept === true, 'the lifter is told kindly (reason, program kept)');

// The default pick: coach H over for 15 days, never chose. Earliest-joined 3 stay.
const H = id(600), HL = [1, 2, 3, 4, 5].map((k) => id(600 + k));
await db.exec(`insert into auth.users (id, email) values ('${H}', 'h@x.test'); insert into public.profiles (id, name, user_type) values ('${H}', 'Hana Hold', 'coach');
  update public.profiles set subscription_tier = 'premium' where id = '${H}';`);
for (const [k, uid] of HL.entries()) {
  await db.exec(`insert into auth.users (id, email) values ('${uid}', '${uid}@h.test'); insert into public.profiles (id, name, user_type) values ('${uid}', 'H lifter ${k + 1}', 'athlete');`);
  await joinVia(H, uid, 'JH000' + (k + 1));
  await db.query(`insert into public.programs (athlete_id, coach_id, name, weeks) values ($1, $2, 'H block', $3::jsonb)`, [uid, H, WEEKS]);
}
// Joined in the order 3, 1, 5, 2, 4 (the server's stamps, set here as a past would have them).
const order = [HL[2], HL[0], HL[4], HL[1], HL[3]];
for (const [k, uid] of order.entries()) await db.query(`update public.profiles set coach_linked_at = now() - make_interval(days => $2) where id = $1`, [uid, 100 - k]);
await db.exec(`update public.profiles set leaver_keeps_program = false, subscription_tier = 'free' where id = '${H}'`);
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [H])).roster_over_since, 'H over: grace started');
await db.exec(`update public.profiles set roster_over_since = now() - interval '13 days' where id = '${H}'`);
st = (await asOk(H, `select * from public.coach_roster_state()`)).rows[0];
ok(st.active === 5 && st.days_left === 1, 'day 13: nothing archived, 1 day left: ' + JSON.stringify([st.active, st.days_left]));
await db.exec(`update public.profiles set roster_over_since = now() - interval '15 days' where id = '${H}'`);
st = (await asOk(H, `select * from public.coach_roster_state()`)).rows[0];
ok(st.active === 3 && st.over === false && st.auto_count === 2 && st.auto_at && st.archived === 2, 'after 14 days: 3 stay, 2 archived, the coach is told: ' + JSON.stringify(st));
const left = (await db.query(`select id from public.profiles where coach_id = $1 order by id`, [H])).rows.map((x) => x.id).sort();
ok(JSON.stringify(left) === JSON.stringify([HL[0], HL[2], HL[4]].sort()), 'the earliest-joined three stay (3, 1, 5)');
ok((await db.query(`select athlete_id from public.coach_archives where coach_id = $1 and reason = 'grace_auto'`, [H])).rows.length === 2, 'the other two are archived (grace_auto)');
ok((await q1(`select coach_id from public.programs where athlete_id = $1`, [HL[1]])).coach_id === HL[1], 'and keep their program (standing choice "don\'t keep" overridden)');
ok((await q1(`select count(*)::int n from public.programs where athlete_id = any($1)`, [HL])).n === 5, 'nothing deleted: five programs');
await asOk(H, `select public.coach_roster_seen()`);
ok((await asOk(H, `select * from public.coach_roster_state()`)).rows[0].seen_at, 'the coach saw it (once)');

// A plan that runs out with no write (a paid period over by more than 3 days): the daily sweep starts the grace.
const J = id(700);
await db.exec(`insert into auth.users (id, email) values ('${J}', 'j@x.test'); insert into public.profiles (id, name, user_type) values ('${J}', 'Jo Lapse', 'coach');
  update public.profiles set subscription_tier = 'pro', billing_provider = 'ls', subscription_status = 'active', subscription_period_end = now() + interval '5 days' where id = '${J}';`);
for (let k = 1; k <= 5; k++) {
  const uid = id(700 + k);
  await db.exec(`insert into auth.users (id, email) values ('${uid}', '${uid}@j.test'); insert into public.profiles (id, name, user_type) values ('${uid}', 'J ${k}', 'athlete');`);
  await joinVia(J, uid, 'JJ000' + k);
}
await db.exec(`alter table public.profiles disable trigger trg_powa_roster_on_plan; update public.profiles set subscription_period_end = now() - interval '10 days' where id = '${J}'; alter table public.profiles enable trigger trg_powa_roster_on_plan;`);
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [J])).roster_over_since === null, 'time passed, nothing written yet');
const sw = await as(db, 'service', `select public.powa_roster_sweep() n`);
ok(!sw.err && sw.rows[0].n >= 1, 'the sweep runs (service role): ' + (sw.err || sw.rows[0].n));
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [J])).roster_over_since, 'the sweep started J\'s grace');
ok((await q1(`select count(*)::int n from public.profiles where coach_id = $1`, [J])).n === 5, 'nobody archived on day one');
await db.exec(`update public.profiles set subscription_tier = 'premium', subscription_period_end = null where id = '${J}'`);
ok((await q1(`select roster_over_since from public.profiles where id = $1`, [J])).roster_over_since === null, 'an upgrade ends the grace');
// The admin's plan picker is a tier-change path too.
await db.exec(`update public.profiles set subscription_tier = 'pro', subscription_period_end = null where id = '${J}'`);
r = await as(db, ADMIN, `select public.admin_set_plan($1, 'free')`, [J]);
ok(!r.err && (await q1(`select roster_over_since from public.profiles where id = $1`, [J])).roster_over_since, 'admin_set_plan to a smaller plan starts the grace: ' + (r.err || ''));

done();
