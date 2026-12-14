// sql/migration-coach-page-2026-12-14.sql in PGlite (STATUS-check row 112): a coach's public page at /@handle.
// Proves: it runs twice; row 112 false before, true after; anon reads no page table, no lifter row, no held handle and
// can't check handles; an unpublished page, an unknown handle and a hidden coach all answer null; a published page
// gives only public fields (no email anywhere); handles: lower case, reserved words, the word filter (whole words,
// real names pass), unique, held 30 days for their coach (the old link opens the page), at most 3 held; results only
// for lifters who turned it on, not hidden by the coach, finished, inside the coached time; testimonials only the
// lifter's words, shown only once the coach picks them, hidden again when edited or withdrawn; the coach can't write
// the lifter's words or choices, and can't start a row; counts only from 5 lifters; applications off is off in the
// database; services capped and filtered; two-factor policies on every new table.
// Run: node test/coach-page-sql.test.mjs   (PGlite is found by need.mjs; PGLITE=… also works)
import { world, run, as, statusRow, counter, read, U, CLUB_TABLES } from './sql-world.mjs';
const { ok, done } = counter('coach-page-sql');
const FILE = read('sql/migration-coach-page-2026-12-14.sql');

const E = '0000000e-0000-4000-8000-000000000006';   // another coach
const L = [1, 2, 3, 4, 5, 6].map((i) => '00000010-0000-4000-8000-00000000000' + i);   // more lifters for the counts
const db = await world(CLUB_TABLES + `
  alter table public.profiles add column directory_hidden boolean not null default false, add column country_code text,
    add column created_at timestamptz not null default now(), add column brand_color text, add column brand_name text, add column brand_logo_url text;
  insert into auth.users values ('${E}', 'eve@example.com');
  insert into public.profiles (id, name, user_type, bio) values ('${E}', 'Eve Coach', 'coach', 'Raw coach.');
  update public.profiles set bio = 'Strength coach for first meets.', brand_color = '#2266aa', brand_name = 'Park Barbell' where id = '${U.C}';
  update public.profiles set coach_id = '${U.C}' where id in ('${U.A}', '${U.B}');
  create table public.meets (id uuid primary key default gen_random_uuid(), athlete_id uuid not null references public.profiles(id) on delete cascade,
    name text not null default 'Meet', meet_date date not null, federation text not null default '', weight_class text not null default '',
    bodyweight_kg numeric, squat_kg numeric, bench_kg numeric, deadlift_kg numeric, notes text not null default '', status text not null default 'done');
  alter table public.meets enable row level security;
  create policy meets_own on public.meets for all to authenticated using (athlete_id = (select auth.uid())) with check (athlete_id = (select auth.uid()));
  create table public.program_blocks (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, coach_id uuid, started_on date, created_at timestamptz not null default now());
  create table public.coach_applications (id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id), name text not null);
  alter table public.coach_applications enable row level security;
  create function public.coach_applications_open(p_coach uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles p where p.id = p_coach and p.user_type = 'coach' and coalesce(p.directory_hidden, false) = false) $$;
  revoke all on function public.coach_applications_open(uuid) from public, anon, authenticated;
  create function public.powa_mfa_ok() returns boolean language sql stable as $$ select true $$;
`);
// The real word filter (rows 15 and 70), as production has it.
ok(!(await run(db, read('sql/migration-content-filter.sql'))), 'migration-content-filter.sql loads');
ok(!(await run(db, read('sql/migration-content-filter-names-2026-12-09.sql'))), 'migration-content-filter-names loads');

ok(await statusRow(db, 112) === false, 'row 112 false before');
const r1 = await run(db, FILE), r2 = await run(db, FILE);
ok(!r1 && !r2, 'it runs twice: ' + (r1 || r2 || 'ok'));
ok(await statusRow(db, 112) === true, 'row 112 true after');

// ---- anon reads nothing directly
for (const t of ['coach_pages', 'coach_page_lifters', 'coach_handle_holds']) {
  const r = await as(db, null, `select * from public.${t}`);
  ok(r.err && /permission denied/.test(r.err), 'anon can\'t read ' + t + ': ' + (r.err || 'read ' + r.rows.length));
}
const holdsAuth = await as(db, U.A, 'select * from public.coach_handle_holds');
ok(holdsAuth.err, 'a signed-in user can\'t read held handles either');
const anonCheck = await as(db, null, `select public.coach_handle_available('nina')`);
ok(anonCheck.err, 'anon can\'t check a handle: ' + (anonCheck.err || 'answered'));
const lifterCheck = await as(db, U.A, `select public.coach_handle_available('nina')`);
ok(lifterCheck.err, 'a lifter can\'t check a handle');

// ---- handles
const page = (who, sql, p) => as(db, who, sql, p);
let w = await page(U.C, `insert into public.coach_pages (coach_id, handle, headline) values ($1, '@Nina.Lifts', 'Raw meet prep, online') returning handle`, [U.C]);
ok(!w.err && w.rows[0].handle === 'nina.lifts', 'a handle is stored lower case without the @: ' + (w.err || w.rows[0].handle));
const refusedHandle = async (h, re, m) => { const r = await page(U.C, 'update public.coach_pages set handle = $2 where coach_id = $1', [U.C, h]); ok(r.err && re.test(r.err), m + ': ' + (r.err || 'accepted')); };
await refusedHandle('admin', /handle_reserved/, 'a reserved word ("admin")');
await refusedHandle('powalifta', /handle_reserved/, 'a brand word');
await refusedHandle('ab', /handle_invalid|check/, 'two characters');
await refusedHandle('a'.repeat(31), /handle_invalid|check/, '31 characters');
await refusedHandle('nina..lifts', /handle_invalid|check/, 'two dots in a row');
await refusedHandle('nina-lifts', /handle_invalid|check/, 'a hyphen');
await refusedHandle('.nina', /handle_invalid|check/, 'a leading dot');
await refusedHandle('big_kys', /content_blocked/, 'a blocked word between underscores');
await refusedHandle('r4pist.coach', /content_blocked/, 'a number-swapped slur');
const realName = await page(U.C, `select public.coach_handle_available('dick.smith') as s, public.coach_handle_available('scunthorpe_lifts') as t`);
ok(!realName.err && realName.rows[0].s === 'ok' && realName.rows[0].t === 'ok', 'real names pass the handle filter (whole words): ' + JSON.stringify(realName.rows || realName.err));
const still = await page(U.C, 'select handle from public.coach_pages where coach_id = $1', [U.C]);
ok(still.rows[0].handle === 'nina.lifts', 'a refused handle changes nothing');

const avail = async (who, h) => (await as(db, who, 'select public.coach_handle_available($1) as s', [h])).rows?.[0]?.s;
ok(await avail(E, 'Nina.Lifts') === 'taken', 'another coach sees it taken (any case)');
ok(await avail(U.C, 'nina.lifts') === 'yours', 'the coach sees it as theirs');
ok(await avail(E, 'admin') === 'reserved', 'reserved');
ok(await avail(E, 'x') === 'invalid', 'invalid');
ok(await avail(E, 'eve.coach') === 'ok', 'a free one');
w = await page(E, `insert into public.coach_pages (coach_id, handle) values ($1, 'NINA.LIFTS')`, [E]);
ok(w.err && /unique|duplicate/i.test(w.err), 'another coach can\'t take it in another case: ' + (w.err || 'taken'));
w = await page(E, `insert into public.coach_pages (coach_id, handle) values ($1, 'eve.coach')`, [E]);
ok(!w.err, 'Eve takes her own');
w = await page(E, `update public.coach_pages set headline = 'mine now', published = true where coach_id = $1`, [U.C]);
ok(!w.err && w.n === 0, 'Eve can\'t change Nina\'s page');
w = await page(E, `select * from public.coach_pages where coach_id = $1`, [U.C]);
ok(!w.err && w.rows.length === 0, 'or read it');
w = await page(U.A, `insert into public.coach_pages (coach_id, handle) values ($1, 'sarah.k')`, [U.A]);
ok(w.err, 'a lifter can\'t have a page: ' + (w.err || 'made one'));

// ---- unpublished: null for everyone but the coach
const pub = async (who, h, id) => (await as(db, who, 'select public.coach_page_public($1, $2) as j', [h, id || null])).rows?.[0]?.j;
ok(await pub(null, 'nina.lifts') === null, 'unpublished: anon gets null by handle');
ok(await pub(null, null, U.C) === null, 'unpublished: anon gets null by id');
ok(await pub(null, 'nobody.here') === null, 'an unknown handle: the same null');
ok(await pub(U.B, 'nina.lifts') === null, 'unpublished: her own lifter gets null too');
const own = await pub(U.C, 'nina.lifts');
ok(own && own.page.published === false && own.coach.name === 'Nina Park', 'the coach previews her own unpublished page');
w = await page(U.C, `update public.coach_pages set published = true, handle = null where coach_id = $1`, [U.C]);
ok(w.err && /handle_needed|published_needs_handle/.test(w.err), 'published needs a handle: ' + (w.err || 'published'));

// ---- services
w = await page(U.C, `update public.coach_pages set services = $2::jsonb where coach_id = $1`, [U.C, JSON.stringify([1, 2, 3, 4, 5].map((i) => ({ name: 'S' + i })))]);
ok(w.err, 'five services are refused: ' + (w.err || 'saved'));
w = await page(U.C, `update public.coach_pages set services = $2::jsonb where coach_id = $1`, [U.C, JSON.stringify([{ name: 'Meet prep kys', text: '' }])]);
ok(w.err && /content_blocked/.test(w.err), 'a blocked word in a service is refused');
w = await page(U.C, `update public.coach_pages set services = $2::jsonb where coach_id = $1`, [U.C, JSON.stringify([{ name: 'x'.repeat(61) }])]);
ok(w.err && /service_too_long/.test(w.err), 'a 61-character service name is refused');
const svc = [{ name: 'Online coaching', text: 'A program every week, written from what you log. <script>alert(1)</script>', price: 'from £120 a month', extra: 'dropped' },
  { name: '', text: 'no name: dropped' }, { name: 'Meet day', text: 'I handle your attempts on the day, shit or shine.', price: '' }];
w = await page(U.C, `update public.coach_pages set services = $2::jsonb, published = true where coach_id = $1 returning services`, [U.C, JSON.stringify(svc)]);
ok(!w.err && w.rows[0].services.length === 2 && !('extra' in w.rows[0].services[0]), 'services: nameless dropped, unknown keys dropped: ' + (w.err || JSON.stringify(w.rows[0].services)));
ok(w.rows && w.rows[0].services[0].text.includes('<script>'), 'markup is kept as text (the page escapes it)');
ok(w.rows && /s\*\*\*/.test(w.rows[0].services[1].text), 'everyday swearing is starred, as in a bio');

// ---- published: public fields only
let j = await pub(null, 'NINA.LIFTS');
ok(j && j.coach.name === 'Nina Park' && j.page.handle === 'nina.lifts' && j.page.headline === 'Raw meet prep, online', 'published: anon reads the page (any case)');
ok(j && !JSON.stringify(j).includes('@example.com') && !('email' in j.coach), 'no email anywhere in what anon reads');
ok(j && j.coach.brand_color === null, 'branding only on Pro / Premium (powa_effective_tier absent here: none)');
ok(JSON.stringify(await pub(null, null, U.C)) === JSON.stringify(j), 'the ?id= read gives the same page');
ok(j && j.results.length === 0 && j.testimonials.length === 0 && j.counts === null, 'nothing about any lifter yet; no counts under 5');

// ---- results: only with the lifter's consent
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
await db.exec(`
  insert into public.program_blocks (athlete_id, coach_id, started_on) values ('${U.A}', '${U.C}', '${daysAgo(400)}');
  insert into public.meets (athlete_id, name, meet_date, squat_kg, bench_kg, deadlift_kg, weight_class) values
    ('${U.A}', 'Before Nina', '${daysAgo(500)}', 120, 70, 150, '63'),
    ('${U.A}', 'Spring Open', '${daysAgo(200)}', 130, 72.5, 160, '63'),
    ('${U.A}', 'Autumn Open', '${daysAgo(30)}', 140, 75, 170, '63'),
    ('${U.B}', 'Tom''s meet', '${daysAgo(40)}', 200, 140, 250, '93');
  insert into public.meets (athlete_id, name, meet_date, squat_kg, status) values ('${U.A}', 'Planned', '${daysAgo(-20)}', 150, 'planned'),
    ('${U.A}', 'Not done', '${daysAgo(5)}', 150, 'planned');
`);
ok((await pub(null, 'nina.lifts')).results.length === 0, 'meets exist, but no lifter said yes: none shown');
w = await as(db, U.A, `insert into public.coach_page_lifters (athlete_id, coach_id, display_name, coached_from, coach_shows_testimonial)
  values ($1, $2, 'Sarah K.', '2000-01-01', true) returning coached_from, show_results, coach_shows_testimonial`, [U.A, U.C]);
ok(!w.err && w.rows[0].show_results === false, 'a lifter starts their row: results off by default: ' + (w.err || JSON.stringify(w.rows[0])));
ok(w.rows && String(w.rows[0].coached_from).slice(0, 10) !== '2000-01-01' && w.rows[0].coach_shows_testimonial === false, 'the lifter can\'t set when the coaching started, nor pick their own words for the page');
ok((await pub(null, 'nina.lifts')).results.length === 0, 'row there, switch off: none shown');
w = await as(db, U.A, `insert into public.coach_page_lifters (athlete_id, coach_id, display_name) values ($1, $2, 'Sarah')`, [U.A, E]);
ok(w.err, 'a lifter can\'t start a row for a coach who isn\'t theirs: ' + (w.err || 'made'));
w = await as(db, U.C, `insert into public.coach_page_lifters (athlete_id, coach_id, display_name, show_results) values ($1, $2, 'Tom B.', true)`, [U.B, U.C]);
ok(w.err, 'the coach can\'t start a row for a lifter (consent is the lifter\'s): ' + (w.err || 'made'));
w = await as(db, U.A, `update public.coach_page_lifters set show_results = true where athlete_id = $1`, [U.A]);
ok(!w.err && w.n === 1, 'the lifter turns it on');
j = await pub(null, 'nina.lifts');
const names = j.results.map((r) => r.meet);
ok(JSON.stringify(names) === JSON.stringify(['Autumn Open', 'Spring Open']), 'shown: only her finished meets inside her time with Nina, newest first: ' + JSON.stringify(names));
ok(j.results.every((r) => r.name === 'Sarah K.'), 'under the name she chose');
ok(j.results[0].total === 385 && j.results[0].best_total === true && j.results[1].best_total === true, 'totals, and "best total yet" against her own earlier meets: ' + JSON.stringify(j.results.map((r) => [r.total, r.best_total])));
ok(!j.results.some((r) => /Tom/.test(r.meet)), 'Tom never said yes: none of his');
ok(!JSON.stringify(j.results).includes('bodyweight') && !JSON.stringify(j).includes(U.A), 'no bodyweight and no lifter id in what anon reads');
w = await as(db, U.A, `update public.coach_page_lifters set display_name = 'kys' where athlete_id = $1`, [U.A]);
ok(w.err && /content_blocked/.test(w.err), 'a blocked shown name is refused');

// The coach hides her meets; can't touch her choices.
w = await as(db, U.C, `update public.coach_page_lifters set coach_hides_results = true, show_results = false, display_name = 'Coach wrote this', testimonial = 'Best coach' where athlete_id = $1 returning show_results, display_name, testimonial`, [U.A]);
ok(!w.err && w.rows[0].show_results === true && w.rows[0].display_name === 'Sarah K.' && w.rows[0].testimonial === null, 'the coach changes only what shows, never the lifter\'s words or choices: ' + (w.err || JSON.stringify(w.rows[0])));
ok((await pub(null, 'nina.lifts')).results.length === 0, 'hidden by the coach: none shown');
await as(db, U.C, `update public.coach_page_lifters set coach_hides_results = false where athlete_id = $1`, [U.A]);
w = await as(db, U.A, `update public.coach_page_lifters set coach_hides_results = true where athlete_id = $1 returning coach_hides_results`, [U.A]);
ok(!w.err && w.rows[0].coach_hides_results === false, 'and the lifter can\'t change the coach\'s pick');
w = await as(db, U.C, `delete from public.coach_page_lifters where athlete_id = $1`, [U.A]);
ok(!w.err && w.n === 0, 'the coach can\'t delete a lifter\'s row');

// ---- testimonials
w = await as(db, U.A, `update public.coach_page_lifters set testimonial = 'Nina got me to my first meet and a 385 total. Every week made sense.' where athlete_id = $1 returning testimonial_at`, [U.A]);
ok(!w.err && w.rows[0].testimonial_at, 'the lifter writes a testimonial');
ok((await pub(null, 'nina.lifts')).testimonials.length === 0, 'not shown until the coach picks it');
w = await as(db, U.A, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1 returning coach_shows_testimonial`, [U.A]);
ok(w.rows[0].coach_shows_testimonial === false, 'the lifter can\'t pick it for the page themselves');
await as(db, U.C, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1`, [U.A]);
j = await pub(null, 'nina.lifts');
ok(j.testimonials.length === 1 && j.testimonials[0].name === 'Sarah K.' && j.testimonials[0].current === true, 'the coach picks it: shown, with her name and "coached now"');
await as(db, U.A, `update public.coach_page_lifters set testimonial = 'Nina got me to my first meet. Changed a word.' where athlete_id = $1`, [U.A]);
ok((await pub(null, 'nina.lifts')).testimonials.length === 0, 'edited words wait for the coach again');
await as(db, U.C, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1`, [U.A]);
w = await as(db, U.A, `update public.coach_page_lifters set testimonial = 'Coach is a f*** legend, shit hot programming' where athlete_id = $1 returning testimonial`, [U.A]);
ok(!w.err && /s\*\*\* hot/.test(w.rows[0].testimonial), 'swearing in a testimonial is starred');
w = await as(db, U.A, `update public.coach_page_lifters set testimonial = 'kill yourself' where athlete_id = $1`, [U.A]);
ok(w.err && /content_blocked/.test(w.err), 'a threat is refused');
await as(db, U.C, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1`, [U.A]);
ok((await pub(null, 'nina.lifts')).testimonials.length === 1, 'picked again: shown');
await as(db, U.A, `update public.coach_page_lifters set testimonial = null where athlete_id = $1`, [U.A]);
ok((await pub(null, 'nina.lifts')).testimonials.length === 0, 'the lifter withdraws it: gone');
w = await as(db, U.C, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1 returning coach_shows_testimonial`, [U.A]);
ok(w.rows[0].coach_shows_testimonial === false, 'the coach can\'t show words that aren\'t there');
await as(db, U.A, `update public.coach_page_lifters set testimonial = 'Back again: great coach.' where athlete_id = $1`, [U.A]);
await as(db, U.C, `update public.coach_page_lifters set coach_shows_testimonial = true where athlete_id = $1`, [U.A]);

// ---- leaving: the time closes, the words stay as a past lifter's
await as(db, U.A, `update public.profiles set coach_id = null where id = $1`, [U.A]);
await db.exec(`insert into public.meets (athlete_id, name, meet_date, squat_kg, bench_kg, deadlift_kg) values ('${U.A}', 'After leaving', '${today}', 150, 80, 180)`);
j = await pub(null, 'nina.lifts');
ok(!j.results.some((r) => r.meet === 'After leaving') && j.results.length === 2, 'a meet after she left is not Nina\'s result: ' + JSON.stringify(j.results.map((r) => r.meet)));
ok(j.testimonials.length === 1 && j.testimonials[0].current === false, 'her words stay, as a past lifter\'s');
w = await as(db, U.A, `delete from public.coach_page_lifters where athlete_id = $1 and coach_id = $2`, [U.A, U.C]);
ok(!w.err && w.n === 1, 'and she can withdraw everything after leaving');
j = await pub(null, 'nina.lifts');
ok(j.results.length === 0 && j.testimonials.length === 0, 'withdrawn: nothing of hers');
await as(db, U.A, `update public.profiles set coach_id = $2 where id = $1`, [U.A, U.C]);

// ---- counts only from 5
ok((await pub(null, 'nina.lifts')).counts === null, 'two lifters: no count');
await db.exec(`insert into auth.users values ${L.map((id) => `('${id}', 'l${id.slice(-1)}@example.com')`).join(',')};
  insert into public.profiles (id, name, user_type, coach_id) values ${L.slice(0, 2).map((id, i) => `('${id}', 'Lifter ${i}', 'athlete', '${U.C}')`).join(',')};`);
ok((await pub(null, 'nina.lifts')).counts === null, 'four lifters: still no count');
await db.exec(`insert into public.profiles (id, name, user_type) values ('${L[2]}', 'Past lifter', 'athlete');
  insert into public.program_blocks (athlete_id, coach_id) values ('${L[2]}', '${U.C}');`);
j = await pub(null, 'nina.lifts');
ok(j.counts && j.counts.lifters === 5, 'five (a past lifter with a block counts): shown: ' + JSON.stringify(j.counts));
await as(db, U.C, `update public.coach_pages set show_counts = false where coach_id = $1`, [U.C]);
ok((await pub(null, 'nina.lifts')).counts === null, 'the coach can leave the count off');

// ---- handle change: held 30 days, the old link opens the page
w = await page(U.C, `update public.coach_pages set handle = 'nina.strength' where coach_id = $1`, [U.C]);
ok(!w.err, 'she changes her handle');
j = await pub(null, 'nina.lifts');
ok(j && j.page.moved === true && j.page.handle === 'nina.strength', 'the old address still opens her page, saying where it moved: ' + JSON.stringify(j && j.page));
ok(await avail(E, 'nina.lifts') === 'taken', 'nobody else can take the old one for 30 days');
w = await page(E, `update public.coach_pages set handle = 'nina.lifts' where coach_id = $1`, [E]);
ok(w.err && /handle_taken/.test(w.err), 'Eve is refused it: ' + (w.err || 'took it'));
ok(await avail(U.C, 'nina.lifts') === 'yours', 'it is still Nina\'s');
await db.exec(`update public.coach_handle_holds set until = now() - interval '1 minute' where handle = 'nina.lifts'`);
ok(await pub(null, 'nina.lifts') === null, 'after 30 days the old address is gone');
ok(await avail(E, 'nina.lifts') === 'ok', 'and free for anyone');
for (const h of ['nina.a', 'nina.b', 'nina.c']) await page(U.C, `update public.coach_pages set handle = $2 where coach_id = $1`, [U.C, h]);
w = await page(U.C, `update public.coach_pages set handle = 'nina.d' where coach_id = $1`, [U.C]);
ok(w.err && /handle_changes/.test(w.err), 'a fourth change inside 30 days is refused: ' + (w.err || 'changed'));
w = await page(U.C, `update public.coach_pages set handle = 'nina.strength' where coach_id = $1 returning handle`, [U.C]);
ok(!w.err && w.rows[0].handle === 'nina.strength', 'taking back an old one of her own works');

// ---- hidden coach (the admin's switch): null
await db.exec(`update public.profiles set directory_hidden = true where id = '${U.C}'`);
ok(await pub(null, 'nina.strength') === null, 'a hidden coach: null');
await db.exec(`update public.profiles set directory_hidden = false where id = '${U.C}'`);
await as(db, U.C, `update public.coach_pages set published = false where coach_id = $1`, [U.C]);
ok(await pub(null, 'nina.strength') === null, 'unpublished again: null');
await as(db, U.C, `update public.coach_pages set published = true where coach_id = $1`, [U.C]);

// ---- applications off is off
const open = async () => (await as(db, 'service', 'select public.coach_applications_open($1) as o', [U.C])).rows[0].o;
ok(await open() === true, 'applications open by default');
await as(db, U.C, `update public.coach_pages set applications_open = false where coach_id = $1`, [U.C]);
ok(await open() === false, 'off: coach_applications_open says false');
w = await as(db, 'service', `insert into public.coach_applications (coach_id, name) values ($1, 'Kai')`, [U.C]);
ok(w.err && /isn't taking applications/.test(w.err), 'off: a new application is refused in the database: ' + (w.err || 'stored'));
ok((await pub(null, 'nina.strength')).page.applications_open === false, 'the page says applications are off');
const g = await db.query(`select has_function_privilege('anon', 'public.coach_applications_open(uuid)', 'execute') as a`);
ok(g.rows[0].a === false, 'coach_applications_open stays service-role only');

// ---- grants and two-factor
const pol = await db.query(`select tablename from pg_policies where policyname = 'powa_mfa_aal2' and tablename in ('coach_pages', 'coach_page_lifters', 'coach_handle_holds') order by 1`);
ok(pol.rows.length === 3, 'each new table has its two-factor policy (row 60 is in here): ' + pol.rows.map((r) => r.tablename));
const fn = await db.query(`select has_function_privilege('anon', 'public.coach_page_public(text, uuid)', 'execute') as p,
  has_function_privilege('authenticated', 'public.coach_handle_available(text)', 'execute') as h`);
ok(fn.rows[0].p && fn.rows[0].h, 'anon reads pages; signed in checks handles');
done();
