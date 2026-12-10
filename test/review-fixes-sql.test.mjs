// sql/migration-review-fixes-2026-12-10.sql in PGlite (STATUS-check row 103; the independent review of 10 Dec,
// ~/powalifta-audit-2026-12-09/review/security.md, REV-S01..S08). Every section first builds the database the way the
// live one is (the 9-10 Dec files as they were at d7960d3, read from git), shows the fault, then runs the new file
// twice and shows it gone; where the original file was corrected too, a fresh database built from the corrected
// files is checked to end the same.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/review-fixes-sql.test.mjs
import { execFileSync } from 'node:child_process';
import { world, run, as, statusRow, counter, read, ROOT, U, CLUB_TABLES } from './sql-world.mjs';
const { ok, done } = counter('review-fixes-sql');
const FILE = read('sql/migration-review-fixes-2026-12-10.sql');
// A file as the live database ran it (before this review's fixes).
const OLD = (rel) => execFileSync('git', ['show', 'd7960d3:' + rel], { cwd: ROOT, encoding: 'utf8' });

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
  const db = await world(CLUB_TABLES);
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
  const db = await world(CLUB_TABLES);
  await db.exec(`insert into public.clubs (id, name) values ('${CLUB}', 'Iron Temple');`);
  ok(!(await run(db, read('sql/migration-content-filter.sql'))) && !(await run(db, read('sql/migration-content-filter-names-2026-12-09.sql'))), 'S03: corrected filter files load');
  await s03(db, 'S03 fresh');
}

done();
