// sql/migration-referrals-2026-12-13.sql (D11) in PGlite, on top of the two referral files and the payments file's two
// plan functions: the facts and the "qualified" rule, the same-person flags, who reads what (a referrer: first names and
// states only, never another referrer's; anon nothing; direct reads gone), admin-only verdicts and decisions, a reward
// approved once only, the plan given through admin_set_plan with its end date, a paying coach left untouched (banked),
// added-on rewards (extended), revoke restoring exactly the prior plan (and leaving a changed plan alone), the old claim
// gated on counted referrals, the owner-alert list, STATUS row 108, the ladder in step with the shared library.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/referrals-sql.test.mjs
import { world, as, read, U, run, statusRow, counter } from './sql-world.mjs';
const { ok, done } = counter('referrals-sql');

const PAY = read('sql/migration-payments-2026-10-22.sql');
const fn = (name) => { const a = PAY.indexOf('create or replace function public.' + name); const b = PAY.indexOf('$$;', PAY.indexOf('as $$', a)) >= 0 ? PAY.indexOf('$$', PAY.indexOf('$$', a) + 2) : -1; return PAY.slice(a, PAY.indexOf(';', b) + 1); };
const SET_PLAN = (() => { const a = PAY.indexOf('create or replace function public.admin_set_plan'); const b = PAY.indexOf('end $$;', a); return PAY.slice(a, b + 7); })();

const X1 = '00000001-0000-4000-8000-0000000000x1'.replace('x', 'a'), X2 = '00000002-0000-4000-8000-0000000000a2', X3 = '00000003-0000-4000-8000-0000000000a3';
const L1 = '00000011-0000-4000-8000-0000000000b1', L2 = '00000012-0000-4000-8000-0000000000b2', L3 = '00000013-0000-4000-8000-0000000000b3';
const extra = `
  alter table auth.users add column email_confirmed_at timestamptz, add column last_sign_in_at timestamptz;
  alter table public.profiles add column email text, add column created_at timestamptz not null default now(),
    add column subscription_status text, add column billing_provider text, add column ls_customer_id text,
    add column apple_original_transaction_id text, add column subscription_updated_at timestamptz;
  create table public.push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid, endpoint text, platform text default 'web');
  ${fn('powa_effective_tier')}
  ${SET_PLAN}
`;
const db = await world(extra);
ok(await statusRow(db, 108) === false, 'row 108 false before anything');
for (const f of ['sql/migration-referrals.sql', 'sql/migration-referral-rewards.sql', 'sql/migration-owner-alerts-2026-12-09.sql']) {
  const e = await run(db, read(f)); ok(e === null, f + ' runs: ' + e);
}
// Supabase's default grants gave signed-in users the tables; the referral files rely on RLS. As production.
await db.exec(`grant select on public.referrals, public.referral_reward_claims to authenticated;`);
const SQL = read('sql/migration-referrals-2026-12-13.sql');
ok(await statusRow(db, 108) === false, 'row 108 false before this file');
let e = await run(db, SQL); ok(e === null, 'runs: ' + e);
e = await run(db, SQL); ok(e === null, 'runs twice: ' + e);
ok(await statusRow(db, 108) === true, 'row 108 true after');

// The people. Nina (U.C) is the referrer, a coach. Tom (U.B) is another referrer. X1 a real coach with two active
// lifters, 20 days old; X2 a coach whose email isn't confirmed and whose email root is Nina's; X3 a lifter.
await db.exec(`
  update auth.users set email_confirmed_at = now() - interval '30 days', last_sign_in_at = now() - interval '1 day';
  update public.profiles set email = (select email from auth.users u where u.id = profiles.id);
  update public.profiles set user_type = 'coach' where id = '${U.B}';
  insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values
    ('${X1}', 'maria.lopez@strong.test', now() - interval '20 days', now() - interval '2 hours'),
    ('${X2}', 'nina+second@example.com', null, null),
    ('${X3}', 'sam@lift.test', now(), now()),
    ('${L1}', 'l1@x.test', now(), now()), ('${L2}', 'l2@x.test', now(), now()), ('${L3}', 'l3@x.test', now(), now());
  insert into public.profiles (id, name, user_type, email, created_at) values
    ('${X1}', 'Maria Lopez', 'coach', 'maria.lopez@strong.test', now() - interval '20 days'),
    ('${X2}', 'Nina Park', 'coach', 'nina+second@example.com', now() - interval '40 days'),
    ('${X3}', 'Sam Lee', 'athlete', 'sam@lift.test', now() - interval '60 days'),
    ('${L1}', 'Lifter One', 'athlete', 'l1@x.test', now()), ('${L2}', 'Lifter Two', 'athlete', 'l2@x.test', now()), ('${L3}', 'Lifter Three', 'athlete', 'l3@x.test', now());
  update public.profiles set coach_id = '${X1}' where id in ('${L1}', '${L2}', '${L3}');
  insert into public.workout_logs (athlete_id, weight, reps, date) values ('${L1}', 100, 5, current_date - 3), ('${L2}', 80, 5, current_date - 10), ('${L3}', 60, 5, current_date - 45);
  insert into public.push_subscriptions (user_id, endpoint) values ('${U.C}', 'https://push.test/dev-1'), ('${X2}', 'https://push.test/dev-1');
  update public.profiles set referred_by_code = (select referral_code from public.profiles where id = '${U.C}') where id in ('${X1}', '${X2}', '${X3}');
`);
ok((await db.query(`select count(*)::int n from public.referrals where referrer_id = '${U.C}'`)).rows[0].n === 3, 'three referrals for Nina');

// ---- the admin's view
const adm = await as(db, U.ADMIN, 'select * from public.admin_referrals() order by referred_name');
ok(adm.rows && adm.rows.length === 3, 'the admin reads all three: ' + (adm.err || ''));
const by = Object.fromEntries((adm.rows || []).map((r) => [r.referred_id, r]));
const m = by[X1], n2 = by[X2], s3 = by[X3];
ok(m && m.qualified === true && m.lifters_linked === 3 && m.lifters_active === 2 && m.account_days === 20 && m.email_confirmed === true, 'Maria qualifies: ' + JSON.stringify(m && [m.qualified, m.lifters_linked, m.lifters_active, m.account_days]));
ok(m && m.plan_in_force === 'free' && m.real_payment === false && m.comped === false && m.flags.length === 0, 'Maria: free, no payment, no flags');
ok(n2 && n2.qualified === false && n2.email_confirmed === false, 'Nina Park (2): email not confirmed, not qualified');
ok(n2 && ['same_email_root', 'same_name', 'same_push_device'].every((f) => n2.flags.includes(f)), 'Nina Park (2): flags ' + JSON.stringify(n2 && n2.flags));
ok(s3 && s3.qualified === false && s3.user_type === 'athlete', 'a lifter does not qualify under the default rule');
ok((await as(db, U.ADMIN, 'select public.powa_referral_rule() r')).rows[0].r.min_active_lifters === 2, 'the rule reads back');

// ---- who else reads what
const nina = await as(db, U.C, 'select * from public.my_referral_status() order by first_name');
ok(nina.rows && nina.rows.length === 3, 'Nina reads her three: ' + (nina.err || ''));
ok(nina.rows && JSON.stringify(nina.rows.map((r) => [r.first_name, r.status])) === JSON.stringify([['Maria', 'qualified'], ['Nina', 'joined'], ['Sam', 'joined']]), 'first names + states only: ' + JSON.stringify(nina.rows));
ok(nina.rows && Object.keys(nina.rows[0]).sort().join() === 'first_name,joined_at,status', 'no email, payment or activity columns');
ok((await as(db, U.B, 'select * from public.my_referral_status()')).rows.length === 0, 'Tom reads none of Nina\'s');
ok(/permission denied/.test((await as(db, U.C, 'select * from public.referrals')).err || ''), 'direct read of referrals: denied');
ok(/permission denied/.test((await as(db, U.C, 'select * from public.referral_reward_claims')).err || ''), 'direct read of claims: denied');
ok(/permission denied/.test((await as(db, null, 'select * from public.my_referral_status()')).err || ''), 'anon: denied');
ok(/permission denied/.test((await as(db, U.C, 'select * from public.powa_referral_facts()')).err || ''), 'the facts function: denied to signed-in users');
ok(/admins only/.test((await as(db, U.C, 'select * from public.admin_referrals()')).err || ''), 'a coach calling admin_referrals: admins only');
const x1ref = (await db.query(`select id from public.referrals where referred_id = '${X1}'`)).rows[0].id;
const self = await as(db, U.C, `select * from public.admin_referral_review('${x1ref}', 'approved', null)`);
ok(/admins only/.test(self.err || ''), 'a coach cannot count their own referral: ' + JSON.stringify(self));
ok(/permission denied/.test((await as(db, U.C, `insert into public.referral_reward_claims (user_id, tier_at, status) values ('${U.C}', 3, 'approved')`)).err || ''), 'a coach cannot write a claim');
ok(/permission denied/.test((await as(db, U.C, `update public.referrals set review_status = 'approved'`)).err || ''), 'a coach cannot write a verdict');
ok(/not reached/.test((await as(db, U.C, 'select * from public.claim_referral_reward(1)')).err || ''), 'the old claim needs counted referrals (0 counted)');

// ---- counting referrals opens reward requests
const rid = async (who) => (await db.query(`select id from public.referrals where referred_id = '${who}'`)).rows[0].id;
let r = await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(X1)}', 'approved', 'Coaches two active lifters')`);
ok(r.rows && r.rows[0].approved_count === 1 && JSON.stringify(r.rows[0].opened_rewards) === '[1]', 'count Maria: 1 counted, step 1 opens: ' + JSON.stringify(r.rows || r.err));
r = await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(X2)}', 'declined', 'Same person as the referrer')`);
ok(r.rows && r.rows[0].approved_count === 1, 'decline Nina (2): still 1');
ok((await as(db, U.C, 'select status from public.my_referral_status() order by first_name')).rows.map((x) => x.status).join() === 'approved,not_counted,joined', 'Nina sees counted / not counted');
r = await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(X3)}', 'approved', null)`);
r = await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(X2)}', 'approved', 'Checked: a colleague')`);
ok(r.rows && r.rows[0].approved_count === 3 && JSON.stringify(r.rows[0].opened_rewards) === '[3]', 'three counted: step 3 opens: ' + JSON.stringify(r.rows || r.err));
const claim = async (tier, who) => (await db.query(`select id from public.referral_reward_claims where user_id = '${who || U.C}' and tier_at = ${tier}`)).rows[0].id;

// ---- the reward: approve once, the plan through admin_set_plan with an end date
ok(/admins only/.test((await as(db, U.C, `select * from public.admin_referral_reward_decide('${await claim(3)}', 'approve', null)`)).err || ''), 'a coach cannot approve their own reward');
const plan = async (who) => (await db.query(`select subscription_tier t, subscription_status s, billing_provider p, subscription_period_end e from public.profiles where id = '${who || U.C}'`)).rows[0];
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(3)}', 'approve', 'Three real coaches')`);
ok(r.rows && r.rows[0].status === 'approved' && r.rows[0].outcome === 'granted' && r.rows[0].changed === true, 'approved, granted: ' + JSON.stringify(r.rows || r.err));
let p = await plan();
const until1 = p.e;
ok(p.t === 'basic' && p.s === 'active' && p.p === null && p.e && Math.abs(new Date(p.e) - (Date.now() + 30.4 * 864e5)) < 3 * 864e5, '1 month of Basic, nobody billing: ' + JSON.stringify(p));
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(3)}', 'approve', null)`);
ok(r.rows && r.rows[0].changed === false, 'a second Approve changes nothing');
ok(String((await plan()).e) === String(until1), 'the end date did not move');
const prior = (await db.query(`select prior_plan, decided_by from public.referral_reward_claims where id = '${await claim(3)}'`)).rows[0];
ok(prior.prior_plan.tier === 'free' && prior.decided_by === U.ADMIN, 'the prior plan and who decided are recorded');
const mine = await as(db, U.C, 'select * from public.my_referral_rewards()');
ok(mine.rows && mine.rows.find((x) => x.tier_at === 3).status === 'approved' && mine.rows.find((x) => x.tier_at === 3).seen === false, 'Nina sees it approved, as news');
ok(mine.rows && !Object.keys(mine.rows[0]).includes('note'), 'no admin note in her view');
await as(db, U.C, 'select public.my_referral_rewards_seen()');
ok((await as(db, U.C, 'select * from public.my_referral_rewards()')).rows.find((x) => x.tier_at === 3).seen === true, 'seen once she has seen it');

// ---- decline, once decided stays decided
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(1)}', 'decline', 'Badge later')`);
ok(r.rows && r.rows[0].status === 'declined', 'decline step 1');
ok(/already decided/.test((await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(1)}', 'approve', null)`)).err || ''), 'a declined reward cannot be approved');

// ---- revoke puts the plan back exactly
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_revoke('${await claim(3)}', 'Two of the three left')`);
ok(r.rows && r.rows[0].plan_restored === true, 'revoked, plan restored');
p = await plan();
ok(p.t === 'free' && p.s === null && p.p === null && p.e === null, 'back to exactly what it was: ' + JSON.stringify(p));
ok((await as(db, U.ADMIN, `select * from public.admin_referral_reward_revoke('${await claim(3)}', null)`)).rows[0].status === 'revoked', 'revoke twice: no-op');
ok(/already decided/.test((await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(3)}', 'approve', null)`)).err || ''), 'a revoked reward cannot be approved again');

// ---- a paying coach keeps the paid plan; the reward is banked, applied later
await db.exec(`update public.profiles set subscription_tier = 'pro', subscription_status = 'active', billing_provider = 'ls', subscription_period_end = now() + interval '20 days', ls_customer_id = 'cus-9' where id = '${U.B}';`);
for (const who of [X1]) await db.exec(`insert into public.referrals (referrer_id, referred_id, referred_name) values ('${U.B}', '${L1}', 'Lifter One'), ('${U.B}', '${L2}', 'Lifter Two'), ('${U.B}', '${L3}', 'Lifter Three')`);
for (const l of [L1, L2, L3]) await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(l)}', 'approved', null)`);
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(3, U.B)}', 'approve', null)`);
ok(r.rows && r.rows[0].outcome === 'banked_paying', 'Tom pays: banked: ' + JSON.stringify(r.rows || r.err));
p = await plan(U.B);
ok(p.t === 'pro' && p.p === 'ls', 'his paid plan is untouched');
ok(/still pays/.test((await as(db, U.ADMIN, `select * from public.admin_referral_reward_apply('${await claim(3, U.B)}')`)).err || ''), 'Apply while still paying: refused');
await db.exec(`update public.profiles set subscription_tier = 'free', subscription_status = 'expired', subscription_period_end = now() - interval '10 days' where id = '${U.B}'`);
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_apply('${await claim(3, U.B)}')`);
ok(r.rows && r.rows[0].outcome === 'granted', 'applied once he stopped paying');
p = await plan(U.B);
ok(p.t === 'basic' && p.p === null, 'Basic, nobody billing');

// ---- a later reward adds on; revoking the earlier one leaves the plan alone
await db.exec(`insert into public.referrals (referrer_id, referred_id, referred_name) select '${U.B}', id, name from public.profiles where id in ('${X1}', '${X3}') on conflict do nothing`);
// (X1 and X3 are already Nina's referrals; a person is referred once: make two fresh accounts for Tom.)
const F1 = '00000021-0000-4000-8000-0000000000c1', F2 = '00000022-0000-4000-8000-0000000000c2';
await db.exec(`insert into auth.users (id, email) values ('${F1}', 'f1@x.test'), ('${F2}', 'f2@x.test');
  insert into public.profiles (id, name, user_type, email) values ('${F1}', 'Fay One', 'coach', 'f1@x.test'), ('${F2}', 'Finn Two', 'coach', 'f2@x.test');
  insert into public.referrals (referrer_id, referred_id, referred_name) values ('${U.B}', '${F1}', 'Fay One'), ('${U.B}', '${F2}', 'Finn Two');`);
for (const f of [F1, F2]) r = await as(db, U.ADMIN, `select * from public.admin_referral_review('${await rid(f)}', 'approved', null)`);
ok(r.rows && r.rows[0].approved_count === 5 && r.rows[0].opened_rewards.includes(5), 'five counted: step 5 opens');
const untilB3 = (await plan(U.B)).e;
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(5, U.B)}', 'approve', null)`);
ok(r.rows && r.rows[0].outcome === 'extended', 'step 5 adds on: ' + JSON.stringify(r.rows || r.err));
const untilB5 = (await plan(U.B)).e;
ok(Math.abs(new Date(untilB5) - new Date(untilB3) - 91 * 864e5) < 3 * 864e5, '3 months after the first reward ends');
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_revoke('${await claim(3, U.B)}', null)`);
ok(r.rows && r.rows[0].plan_restored === false && String((await plan(U.B)).e) === String(untilB5), 'revoking the earlier one leaves the stacked plan alone');
r = await as(db, U.ADMIN, `select * from public.admin_referral_reward_revoke('${await claim(5, U.B)}', null)`);
ok(r.rows && r.rows[0].plan_restored === true && String((await plan(U.B)).e) === String(untilB3), 'revoking the later one goes back to the first reward\'s end');

// ---- approve needs counted referrals
await db.exec(`update public.referrals set review_status = 'declined' where referrer_id = '${U.B}' and referred_id in ('${F1}', '${F2}')`);
await db.exec(`insert into public.referral_reward_claims (user_id, tier_at) values ('${U.B}', 10)`);
ok(/Count the referrals first/.test((await as(db, U.ADMIN, `select * from public.admin_referral_reward_decide('${await claim(10, U.B)}', 'approve', null)`)).err || ''), 'step 10 with 3 counted: refused');

// ---- a lifetime reward is a comp with no end; the owner-alert list; service role only
await db.exec(`update public.referral_reward_claims set status = 'requested' where id = '${await claim(1)}'`);
const wait = await as(db, 'service', 'select * from public.powa_referral_waiting()');
ok(wait.rows && wait.rows.some((w) => w.kind === 'reward'), 'the owner-alert list shows a reward waiting: ' + JSON.stringify(wait.rows || wait.err));
ok(/permission denied/.test((await as(db, U.ADMIN, 'select * from public.powa_referral_waiting()')).err || ''), 'the alert list is for the service role');
ok((await run(db, `insert into public.owner_alerts_sent (kind, ref) values ('reward', 'x')`)) === null, 'owner_alerts_sent takes the new kind');

// ---- the ladder matches the shared library's REFERRAL_TIERS
const LIB = read(['a', 'pp.js'].join(''));
const block = LIB.slice(LIB.indexOf('const REFERRAL_TIERS = ['), LIB.indexOf('];', LIB.indexOf('const REFERRAL_TIERS = [')));
const libAts = [...block.matchAll(/at:\s*(\d+)/g)].map((x) => Number(x[1]));
const sqlAts = (await db.query('select tier_at from public.powa_referral_tiers() order by 1')).rows.map((x) => x.tier_at);
ok(JSON.stringify(libAts) === JSON.stringify(sqlAts), 'the steps match: ' + JSON.stringify([libAts, sqlAts]));
const labels = (await db.query('select label from public.powa_referral_tiers() order by tier_at')).rows.map((x) => x.label);
ok(labels.every((l) => block.includes("'" + l + "'")), 'each label appears in REFERRAL_TIERS: ' + JSON.stringify(labels));
done();
