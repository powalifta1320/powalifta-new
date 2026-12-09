// sql/migration-content-filter-names-2026-12-09.sql in PGlite (STATUS-check row 70, audit TRUTH-05), on the real
// migration-content-filter.sql: profile names, bios and handles and club display names refuse the blocked words the
// Terms name (the audit's "kys now", "kys"); swearing is starred in club posts, club text and bios as the app stars it
// (first letter kept, stretched spellings and number swaps too), never in names; an old value doesn't block saving
// another column; the SQL patterns are generated from app.js's lists (checked here). Runs twice.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/content-filter-sql.test.mjs
import { world, run, as, statusRow, counter, read, U, CLUB_TABLES } from './sql-world.mjs';
const { ok, done } = counter('content-filter-sql');
const FILE = read('sql/migration-content-filter-names-2026-12-09.sql');
const APP = read('app.js');

// ---- the SQL patterns match app.js (FILTER_MASKED → the mask; FILTER_BLOCKED + FILTER_PHRASES → powa_text_blocked)
const list = (name) => JSON.parse('[' + new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];').exec(APP)[1].replace(/'/g, '"') + ']');
const word = (w) => w.replace(/\*$/, '').split('').map((c) => c + '+').join('') + (/\*$/.test(w) ? '[a-z]*' : '');
ok(FILE.includes("'\\m(?:" + list('FILTER_MASKED').map(word).join('|') + ")\\M'"), 'the mask pattern is app.js FILTER_MASKED');
const BASE = read('sql/migration-content-filter.sql');
ok(BASE.includes('(?:' + list('FILTER_BLOCKED').map(word).join('|') + ')'), 'the block pattern (migration-content-filter.sql) is still app.js FILTER_BLOCKED');

const db = await world(CLUB_TABLES);
const CLUB = '00000c1b-0000-4000-8000-000000000001';
await db.exec(`insert into public.clubs (id, name) values ('${CLUB}', 'Iron Temple');`);
ok(!(await run(db, BASE)), 'migration-content-filter.sql loads');
await db.query(`update public.profiles set name = 'kys now' where id = $1`, [U.D]);   // an old value from before
ok(await statusRow(db, 70) === false, 'row 70 false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 70) === true, 'row 70 true after');

// ---- names and handles: refused
const refused = async (who, q, p, m) => { const r = await as(db, who, q, p); ok(r.err && /content_blocked/.test(r.err), m + ': ' + (r.err || 'accepted')); };
await refused(U.A, `update public.profiles set name = 'kys now' where id = $1`, [U.A], 'the audit\'s profile name "kys now"');
await refused(U.A, `update public.profiles set instagram = 'kys' where id = $1`, [U.A], 'the audit\'s Instagram handle "kys"');
await refused(U.A, `update public.profiles set tiktok = 'r4pist' where id = $1`, [U.A], 'a number-swapped slur in a TikTok handle');
await refused(U.A, `update public.profiles set bio = 'Coach. kill yourself if you skip' where id = $1`, [U.A], 'a threat in a bio');
await refused(U.A, `insert into public.club_members (club_id, user_id, display_name) values ($1, $2, 'kys')`, [CLUB, U.A], 'the audit\'s club display name "kys"');
const okName = await as(db, U.A, `update public.profiles set name = 'Dick Smith', instagram = 'scunthorpe_lifts' where id = $1 returning name, instagram`, [U.A]);
ok(!okName.err && okName.rows[0].name === 'Dick Smith', 'a name is never starred, and "Scunthorpe" passes: ' + (okName.err || JSON.stringify(okName.rows[0])));
const join = await as(db, U.A, `insert into public.club_members (club_id, user_id, display_name, instagram) values ($1, $2, 'Sarah K', 'sarah.lifts') returning display_name`, [CLUB, U.A]);
ok(!join.err, 'a clean club name joins: ' + (join.err || 'ok'));
const oldOk = await as(db, U.D, `update public.profiles set bio = 'Squats daily' where id = $1 returning name`, [U.D]);
ok(!oldOk.err, 'an old name from before doesn\'t stop saving another column: ' + (oldOk.err || 'ok'));

// ---- swearing: starred where the app stars it
const bio = await as(db, U.A, `update public.profiles set bio = 'No bullshit coaching. Fuuuck yes.' where id = $1 returning bio`, [U.A]);
ok(bio.rows && bio.rows[0].bio === 'No b******* coaching. F***** yes.', 'a bio is starred, stretched spellings too: ' + (bio.err || bio.rows[0].bio));
const post = await as(db, U.A, `insert into public.club_posts (club_id, user_id, kind, caption) values ($1, $2, 'note', 'what the fuck a lift') returning caption`, [CLUB, U.A]);
ok(post.rows && post.rows[0].caption === 'what the f*** a lift', 'the audit\'s API post is stored starred: ' + (post.err || post.rows[0].caption));
const club = await as(db, U.A, `update public.clubs set description = 'Sh1t gets heavy here', city = 'Leeds' where id = $1 returning description, city`, [CLUB]);
ok(club.rows && club.rows[0].description === 'S*** gets heavy here' && club.rows[0].city === 'Leeds', 'club text is starred (number swaps too): ' + (club.err || JSON.stringify(club.rows[0])));
const clean = await as(db, U.A, `insert into public.club_posts (club_id, user_id, kind, caption) values ($1, $2, 'note', 'Class grape Cocktail, dickens') returning caption`, [CLUB, U.A]);
ok(clean.rows && clean.rows[0].caption === 'Class grape Cocktail, dickens', 'whole words only: ' + (clean.err || clean.rows[0].caption));
const slur = await as(db, U.A, `insert into public.club_posts (club_id, user_id, kind, caption) values ($1, $2, 'note', 'you retard') returning caption`, [CLUB, U.A]);
ok(slur.err && /content_blocked/.test(slur.err), 'blocked words in a post are still refused');
done();
