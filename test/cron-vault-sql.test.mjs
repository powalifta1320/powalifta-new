// sql/cron-secret-vault-2026-12-09.sql in PGlite with stand-ins for pg_cron (cron.job, cron.alter_job) and Vault
// (vault.secrets, vault.create_secret, vault.decrypted_secrets), audit 9 Dec PROD-24: the job's literal secret moves
// into Vault, the job reads it from there, the schedule is untouched, the output never shows it, a second run changes
// nothing, a missing job or a placeholder stops with nothing changed.
// Run: PGLITE=/path/to/@electric-sql/pglite/dist/index.js node test/cron-vault-sql.test.mjs
import { loadPGlite, read, counter } from './sql-world.mjs';
const { ok, done } = counter('cron-vault-sql');
const PGlite = await loadPGlite();
const FILE = read('sql/cron-secret-vault-2026-12-09.sql');
const SECRET = 'f'.repeat(8) + '0123456789abcdef0123456789abcdef';
const STUBS = `
  create schema cron; create schema vault;
  create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text, active boolean default true);
  create function cron.alter_job(job_id bigint, command text default null) returns void language sql as $$ update cron.job set command = coalesce(alter_job.command, cron.job.command) where jobid = job_id $$;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text);
  create function vault.create_secret(s text, n text, d text) returns uuid language sql as $$ insert into vault.secrets (name, secret, description) values (n, s, d) returning id $$;
  create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
`;
const job = (secret) => `insert into cron.job (jobname, schedule, command) values ('powa-weekly-digest', '0 * * * *', $c$
    select net.http_post(
      url     := 'https://cxnotrikxvzncupswvio.functions.supabase.co/send-weekly-digest',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || '${secret}'),
      body    := '{}'::jsonb
    );
  $c$);`;
const runFile = async (db) => { try { const r = await db.exec(FILE); return { out: JSON.stringify(r) }; } catch (e) { return { err: e.message }; } };

let db = new PGlite(); await db.exec(STUBS + job(SECRET));
const a = await runFile(db);
const j = (await db.query(`select schedule, command from cron.job`)).rows[0];
const v = (await db.query(`select secret from vault.secrets where name = 'powa_cron_secret'`)).rows[0];
ok(!a.err && v && v.secret === SECRET, 'the secret is in Vault: ' + (a.err || 'ok'));
ok(!j.command.includes(SECRET) && /vault\.decrypted_secrets where name = 'powa_cron_secret'/.test(j.command) && /send-weekly-digest/.test(j.command), 'the job no longer holds it and reads Vault instead');
ok(j.schedule === '0 * * * *', 'the schedule is untouched');
ok(!a.out.includes(SECRET), 'nothing the file prints shows the secret');
const hdr = (await db.query(`select 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'powa_cron_secret' limit 1) as h`)).rows[0].h;
ok(hdr === 'Bearer ' + SECRET, 'what the job will send is the same header as before');
const b = await runFile(db);
ok(!b.err && (await db.query(`select count(*)::int n from vault.secrets`)).rows[0].n === 1, 'a second run changes nothing: ' + (b.err || 'ok'));

db = new PGlite(); await db.exec(STUBS);
const c = await runFile(db);
ok(c.err && /No cron job named powa-weekly-digest/.test(c.err), 'no job: it stops');
db = new PGlite(); await db.exec(STUBS + job('<CRON_SECRET>'));
const d = await runFile(db);
ok(d.err && /Could not find the secret/.test(d.err) && (await db.query(`select count(*)::int n from vault.secrets`)).rows[0].n === 0, 'a placeholder is not a secret: nothing changed');
done();
