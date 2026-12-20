// sql/migration-pay-links-2026-12-19.sql in PGlite (STATUS-check row 114; "Get paid", beta).
// On the real clients file (client_billing / client_payments and their coach-only policies): the coach's link (https
// only), the lifter's own due card (their row's fields only, never another lifter's, never the coach's note), "I've
// paid" (idempotent, only when due), and the coach's one-tap confirm (the claim's coach only, never the lifter; the
// payment written, next_due one period on, once). Plus powa_next_due against clients.js nextDueAfter, two-factor, the
// file run twice, and row 114.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/pay-links-sql.test.mjs
import { world, run, as, statusRow, counter, read, U } from './sql-world.mjs';
const { ok, done } = counter('pay-links-sql');

const COACH = U.C, SARAH = U.A, TOM = U.B, DEV = U.D, OTHER = U.ADMIN;
const SQL = read('sql/migration-pay-links-2026-12-19.sql');
const db = await world(`
  create function public.is_current_coach_of(p_athlete uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_athlete and p.coach_id is not null and p.coach_id = auth.uid()) $$;
  update public.profiles set coach_id = '${COACH}' where id in ('${SARAH}', '${TOM}');
  update public.profiles set coach_id = '${OTHER}' where id = '${DEV}';
`);
ok((await run(db, read('sql/migration-clients-2026-10-27.sql'))) === null, 'the clients file runs');
ok(await statusRow(db, 114) === false, 'row 114 false before the file runs');
const first = await run(db, SQL);
ok(first === null, 'the file runs: ' + first);
const again = await run(db, SQL);
ok(again === null, 'the file runs a second time: ' + again);
ok(await statusRow(db, 114) === true, 'row 114 true after');

const day = (n) => (n >= 0 ? `current_date + ${n}` : `current_date - ${-n}`);
await db.exec(`
  insert into public.client_billing (coach_id, athlete_id, package, amount_cents, currency, cadence, next_due, due_day, note, phone)
  values ('${COACH}', '${SARAH}', 'Meet prep', 22000, 'USD', 'monthly', ${day(2)}, null, 'PRIVATE: slow payer', '+1 555 0100'),
         ('${COACH}', '${TOM}', 'Online coaching', 15000, 'GBP', 'weekly', ${day(20)}, null, 'PRIVATE tom', null),
         ('${OTHER}', '${DEV}', 'Hybrid', 9000, 'EUR', 'monthly', ${day(-1)}, null, 'PRIVATE dev', null);
`);

// ---- the coach's link: https only
{
  const good = await as(db, COACH, `select public.coach_save_pay_link(null, 'https://pay.example.com/coach-nina', 'Bank: 12-34-56 / 12345678')`);
  ok(!good.err && good.rows[0].coach_save_pay_link, 'the coach saves an https link: ' + good.err);
  for (const bad of ['http://pay.example.com/x', 'javascript:alert(1)', 'https://evil@pay.example.com/', 'https://pay.example.com/a b',
    'https://pay.example.com/"><script>', 'data:text/html,hi', 'ftp://pay.example.com', 'https://']) {
    const r = await as(db, COACH, `select public.coach_save_pay_link(null, $1, null)`, [bad]);
    ok(!!r.err, 'refused: ' + bad);
  }
  const direct = await as(db, COACH, `insert into public.coach_pay_links (coach_id, url) values ('${COACH}', 'http://x.example.com')`);
  ok(!!direct.err, 'no direct insert (even an http link): the function only');
  const raw = await run(db, `insert into public.coach_pay_links (coach_id, athlete_id, url) values ('${COACH}', '${TOM}', 'http://pay.example.com/plain')`);
  ok(raw && /coach_pay_links_url_https/.test(raw), 'the table itself refuses a non-https link (as the owner): ' + raw);
  const lifterLink = await as(db, COACH, `select public.coach_save_pay_link('${SARAH}', 'https://paypal.example.com/nina/220', null)`);
  ok(!lifterLink.err, 'a link for one lifter');
  const notMine = await as(db, COACH, `select public.coach_save_pay_link('${DEV}', 'https://pay.example.com/x', null)`);
  ok(!!notMine.err, 'no link for another coach\u2019s lifter');
  const lifterSaves = await as(db, SARAH, `select public.coach_save_pay_link(null, 'https://pay.example.com/me', null)`);
  ok(!!lifterSaves.err, 'a lifter can\u2019t save a pay link');
  const n = await as(db, COACH, `select count(*)::int n from public.coach_pay_links`);
  ok(n.rows[0].n === 2, 'the coach reads their two rows: ' + JSON.stringify(n));
  const sarahReads = await as(db, SARAH, `select count(*)::int n from public.coach_pay_links`);
  ok(sarahReads.err || sarahReads.rows[0].n === 0, 'a lifter reads no link row directly');
}

// ---- the lifter's own card
{
  const s = await as(db, SARAH, `select * from public.my_payment_due()`);
  ok(!s.err && s.rows.length === 1, 'Sarah sees her card: ' + (s.err || s.rows.length));
  const r = s.rows[0] || {};
  ok(r.coach_name === 'Nina Park' && r.package === 'Meet prep' && r.amount_cents === 22000 && r.currency === 'USD', 'her coach, package, amount, currency');
  ok(r.pay_url === 'https://paypal.example.com/nina/220', 'her own link over the coach\u2019s usual one');
  ok(r.how_to === null, 'her own row has no text');
  ok(!JSON.stringify(s.rows).includes('PRIVATE') && !JSON.stringify(s.rows).includes('555'), 'never the coach\u2019s note or her phone');
  ok(Object.keys(r).sort().join(',') === 'amount_cents,claimed_at,coach_name,currency,how_to,next_due,package,pay_url', 'only the card\u2019s fields: ' + Object.keys(r));
  const t = await as(db, TOM, `select * from public.my_payment_due()`);
  ok(!t.err && t.rows.length === 0, 'Tom (due in 20 days) sees nothing yet');
  const sarahTable = await as(db, SARAH, `select count(*)::int n from public.client_billing`);
  ok(sarahTable.err || sarahTable.rows[0].n === 0, 'a lifter can\u2019t read client_billing (theirs or anyone\u2019s)');
  const other = await as(db, SARAH, `select count(*)::int n from public.client_billing where athlete_id = '${TOM}'`);
  ok(other.err || other.rows[0].n === 0, 'a lifter can\u2019t see another lifter\u2019s billing');
  const anon = await as(db, null, `select * from public.my_payment_due()`);
  ok(!!anon.err, 'anon can\u2019t call my_payment_due');
  await db.exec(`update public.client_billing set next_due = ${day(1)} where athlete_id = '${TOM}'`);
  const t2 = await as(db, TOM, `select * from public.my_payment_due()`);
  ok(t2.rows.length === 1 && t2.rows[0].package === 'Online coaching' && t2.rows[0].pay_url === 'https://pay.example.com/coach-nina' && /12-34-56/.test(t2.rows[0].how_to),
    'Tom (now due tomorrow) sees only his own card, with the coach\u2019s usual link and text');
  const d = await as(db, DEV, `select * from public.my_payment_due()`);
  ok(d.rows.length === 1 && d.rows[0].pay_url === null && d.rows[0].coach_name === 'The Owner', 'Dev: his coach, no link (theirs has none)');
  await db.exec(`update public.profiles set coach_id = null where id = '${DEV}'`);
  const gone = await as(db, DEV, `select * from public.my_payment_due()`);
  ok(gone.rows.length === 0, 'a lifter who left their coach sees no card');
  await db.exec(`update public.profiles set coach_id = '${OTHER}' where id = '${DEV}'`);
  await db.exec(`update public.client_billing set status = 'paused' where athlete_id = '${DEV}'`);
  ok((await as(db, DEV, `select * from public.my_payment_due()`)).rows.length === 0, 'a paused package shows no card');
}

// ---- "I've paid" and the coach's confirm
{
  const c1 = await as(db, SARAH, `select public.lifter_claim_payment() at`);
  ok(!c1.err && c1.rows[0].at, 'Sarah says she paid: ' + c1.err);
  const c2 = await as(db, SARAH, `select public.lifter_claim_payment() at`);
  ok(!c2.err && String(c2.rows[0].at) === String(c1.rows[0].at), 'a second tap changes nothing');
  const shown = await as(db, SARAH, `select claimed_at from public.my_payment_due()`);
  ok(shown.rows[0] && shown.rows[0].claimed_at, 'her card says she told her coach');
  const devClaim = await as(db, DEV, `select public.lifter_claim_payment()`);
  ok(!!devClaim.err, 'no claim without a payment due (paused)');
  const sarahReadsClaims = await as(db, SARAH, `select count(*)::int n from public.client_payment_claims`);
  ok(sarahReadsClaims.err || sarahReadsClaims.rows[0].n === 0, 'the lifter reads no claim rows');
  const fake = await as(db, SARAH, `insert into public.client_payment_claims (coach_id, athlete_id, due_on, amount_cents, currency) values ('${COACH}', '${SARAH}', current_date, 1, 'USD')`);
  ok(!!fake.err, 'no direct claim insert');
  const claim = (await as(db, COACH, `select id, amount_cents, currency, due_on from public.client_payment_claims where athlete_id = '${SARAH}'`)).rows[0];
  ok(claim && claim.amount_cents === 22000 && claim.currency === 'USD', 'the coach sees the claim with the ledger\u2019s amount');
  const self = await as(db, SARAH, `select * from public.coach_confirm_payment_claim($1, 'bank')`, [claim.id]);
  ok(!!self.err, 'a lifter can\u2019t confirm their own payment: ' + self.err);
  const selfPay = await as(db, SARAH, `insert into public.client_payments (coach_id, athlete_id, amount_cents, currency, paid_on) values ('${COACH}', '${SARAH}', 22000, 'USD', current_date)`);
  ok(!!selfPay.err, 'nor write the ledger directly');
  const stranger = await as(db, OTHER, `select * from public.coach_confirm_payment_claim($1, 'bank')`, [claim.id]);
  ok(!!stranger.err, 'another coach can\u2019t confirm it');
  const before = (await db.query(`select next_due::text d from public.client_billing where athlete_id = '${SARAH}'`)).rows[0].d;
  const conf = await as(db, COACH, `select payment_id, next_due::text next_due, due_day from public.coach_confirm_payment_claim($1, 'paypal')`, [claim.id]);
  ok(!conf.err && conf.rows[0].payment_id, 'the coach confirms: ' + conf.err);
  const want = (await db.query(`select (date_trunc('month', $1::date) + interval '1 month')::date + (least(extract(day from $1::date)::int,
    extract(day from (date_trunc('month', $1::date) + interval '2 month' - interval '1 day'))::int) - 1) d`, [before])).rows[0].d;
  const after = (await db.query(`select next_due::text d, due_day from public.client_billing where athlete_id = '${SARAH}'`)).rows[0];
  ok(after.d === conf.rows[0].next_due && after.d === new Date(want).toISOString().slice(0, 10), 'next due one month on: ' + before + ' -> ' + after.d);
  ok(after.due_day === Number(before.slice(8, 10)), 'the day of the month is kept: ' + after.due_day);
  const pay = (await db.query(`select amount_cents, currency, method, paid_on::text from public.client_payments where athlete_id = '${SARAH}'`)).rows;
  ok(pay.length === 1 && pay[0].amount_cents === 22000 && pay[0].method === 'paypal', 'one ledger payment written: ' + JSON.stringify(pay));
  ok((await db.query(`select count(*)::int n from public.client_payment_claims`)).rows[0].n === 0, 'the claim is gone');
  const twice = await as(db, COACH, `select * from public.coach_confirm_payment_claim($1, 'paypal')`, [claim.id]);
  ok(!!twice.err && (await db.query(`select count(*)::int n from public.client_payments`)).rows[0].n === 1, 'confirming twice writes nothing more');
  ok((await as(db, SARAH, `select * from public.my_payment_due()`)).rows.length === 0, 'Sarah\u2019s card goes (next due a month away)');
  // Not yet: the coach clears Tom's claim; Tom can say so again.
  await as(db, TOM, `select public.lifter_claim_payment()`);
  const del = await as(db, COACH, `delete from public.client_payment_claims where athlete_id = '${TOM}'`);
  ok(!del.err && del.n === 1, 'the coach clears a claim (Not yet)');
  const tomDel = await as(db, TOM, `delete from public.client_payment_claims`);
  ok(tomDel.err || tomDel.n === 0, 'a lifter deletes nothing');
}

// ---- powa_next_due = clients.js nextDueAfter
{
  const cases = [['2026-01-31', 'monthly', 31, '2026-02-28'], ['2026-02-28', 'monthly', 31, '2026-03-31'], ['2026-03-10', 'weekly', null, '2026-03-17'],
    ['2026-03-10', 'fortnightly', null, '2026-03-24'], ['2026-03-10', '4-weekly', null, '2026-04-07'], ['2026-11-30', 'quarterly', 30, '2027-02-28'],
    ['2024-02-29', 'yearly', 29, '2025-02-28'], ['2026-05-05', 'one-off', null, null]];
  for (const [d, c, dd, want] of cases) {
    const r = (await db.query(`select public.powa_next_due($1::date, $2, $3::smallint)::text v`, [d, c, dd])).rows[0].v;
    ok(r === want, `powa_next_due(${d}, ${c}, ${dd}) = ${want}: ${r}`);
  }
}

// ---- two-factor: with row 60 in, an aal1 session of an account with a factor is refused by every function
{
  await db.exec(`create function public.powa_mfa_ok() returns boolean language sql stable as $$
    select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2' or (select auth.uid()) <> '${TOM}'::uuid $$;`);
  ok((await run(db, SQL)) === null, 'the file runs again with row 60 in');
  const pol = (await db.query(`select count(*)::int n from pg_policies where policyname = 'powa_mfa_aal2' and tablename in ('coach_pay_links', 'client_payment_claims')`)).rows[0].n;
  ok(pol === 2, 'each new table gets powa_mfa_aal2');
  const r = await as(db, { id: TOM, aal: 'aal1' }, `select * from public.my_payment_due()`);
  ok(r.err && /aal2/.test(r.err), 'aal1 refused for an account with a factor');
  const r2 = await as(db, { id: TOM, aal: 'aal2' }, `select * from public.my_payment_due()`);
  ok(!r2.err, 'aal2 passes');
}
done();
