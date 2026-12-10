-- cron-secret-vault-2026-12-09.sql — POWALIFTA. The hourly job's secret moves out of the job's text into Supabase
-- Vault (audit 9 Dec, PROD-24: cron.job 'powa-weekly-digest' held CRON_SECRET as plain text, so anyone who can read
-- cron.job could read it).
--
-- NOT a migration (cron and Vault are Supabase-only): run it once in the SQL Editor, after the job exists
-- (sql/cron-weekly-digest.sql). It:
--   1. reads the secret out of the job's own command (never shown, selected or logged),
--   2. stores it in Vault as 'powa_cron_secret' (kept if it's already there),
--   3. rewrites the job's command to read it from vault.decrypted_secrets at run time.
-- The schedule, the URL and the body are unchanged; the edge function's CRON_SECRET stays as it is (same value).
-- Safe to run twice: a job that already reads Vault is left alone. No job: it stops and changes nothing.
-- What changes for real users: none (the hourly run works as before).
-- Check afterwards (never select the command of an old copy; this one holds no secret):
--   select jobname, schedule, active, position('vault.decrypted_secrets' in command) > 0 as reads_vault
--     from cron.job where jobname = 'powa-weekly-digest';                         → reads_vault = true
-- Tested in PGlite with stand-ins for cron and Vault: test/cron-vault-sql.test.mjs.
--
-- SAFETY (review 10 Dec, REV-S09):
--   * It refuses to go on when a 'powa_cron_secret' is already in Vault with ANOTHER value (an earlier try, a rotated
--     secret): the job would send the wrong token and the hourly digest, coach reports and owner alerts would all stop
--     with 401, silently. Same value: kept, and it goes on. If you put the right secret in Vault yourself on purpose,
--     set v_use_vault := true below. Check first (read only):  select name from vault.secrets where name = 'powa_cron_secret';
--   * It refuses to go on when the live job's URL or body differ from sql/cron-weekly-digest.sql's (it would replace
--     them silently): nothing is changed, and the message says which.
--   * This does NOT make the old secret unreadable: pg_cron keeps the text of every past run in
--     cron.job_run_details.command, readable to whoever could read cron.job. To reach the goal, ROTATE AFTERWARDS:
--       1. make a new secret:                     select encode(gen_random_bytes(32), 'hex');
--       2. put it in Vault:                       select vault.update_secret((select id from vault.secrets where name = 'powa_cron_secret'), '<new>');
--       3. set the edge function's CRON_SECRET to the same value at once (Supabase dashboard, Edge Functions, Secrets,
--          or the CLI: supabase secrets set CRON_SECRET=<new>); until both match, the hourly run gets 401;
--       4. delete the old run history that holds the old secret:
--          delete from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'powa-weekly-digest');
--       5. the next hour, check the run worked: select status, return_message from cron.job_run_details order by start_time desc limit 1;
do $$
declare
  v_use_vault boolean := false;   -- true ONLY when you put the current CRON_SECRET in Vault as powa_cron_secret yourself
  v_id     bigint;
  v_cmd    text;
  v_secret text;
  v_vault  text;
  v_new    text;
begin
  select j.jobid, j.command into v_id, v_cmd from cron.job j where j.jobname = 'powa-weekly-digest';
  if v_id is null then
    raise exception 'No cron job named powa-weekly-digest: schedule it with sql/cron-weekly-digest.sql first. Nothing was changed.';
  end if;
  if position('vault.decrypted_secrets' in v_cmd) > 0 then
    raise notice 'powa-weekly-digest already reads its secret from Vault. Nothing to do.';
    return;
  end if;
  v_secret := (regexp_match(v_cmd, $re$'Bearer '\s*\|\|\s*'([^']+)'$re$))[1];
  if v_secret is null then
    v_secret := (regexp_match(v_cmd, $re$'Bearer ([^']+)'$re$))[1];
  end if;
  if v_secret is null or v_secret = '<CRON_SECRET>' or char_length(v_secret) < 16 then
    raise exception 'Could not find the secret in the job''s command. Nothing was changed.';
  end if;
  -- The live job must call what sql/cron-weekly-digest.sql schedules, or this would silently replace it.
  if position('''https://cxnotrikxvzncupswvio.functions.supabase.co/send-weekly-digest''' in v_cmd) = 0 then
    raise exception 'The live job calls another URL than https://cxnotrikxvzncupswvio.functions.supabase.co/send-weekly-digest. Nothing was changed: update this file''s URL first.';
  end if;
  if v_cmd !~ $re$body\s*:=\s*'\{\}'::jsonb$re$ then
    raise exception 'The live job sends another body than ''{}''::jsonb. Nothing was changed: update this file''s body first.';
  end if;
  select ds.decrypted_secret into v_vault from vault.decrypted_secrets ds where ds.name = 'powa_cron_secret' limit 1;
  if v_vault is null then
    perform vault.create_secret(v_secret, 'powa_cron_secret', 'CRON_SECRET for send-weekly-digest (cron job powa-weekly-digest)');
  elsif v_vault is distinct from v_secret and not v_use_vault then
    v_vault := null; v_secret := null;
    raise exception 'A powa_cron_secret is already in Vault with another value than the job''s. Nothing was changed. Delete it (if it is an old try) or set v_use_vault := true (if you put the current CRON_SECRET there yourself).';
  end if;
  v_vault := null;
  v_new := $cmd$
    select net.http_post(
      url     := 'https://cxnotrikxvzncupswvio.functions.supabase.co/send-weekly-digest',
      headers := jsonb_build_object(
                   'Content-Type', 'application/json',
                   'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'powa_cron_secret' limit 1)
                 ),
      body    := '{}'::jsonb
    );
  $cmd$;
  perform cron.alter_job(v_id, command := v_new);
  v_secret := null;
  raise notice 'powa-weekly-digest now reads its secret from Vault (powa_cron_secret).';
end $$;
select jobname, schedule, active, position('vault.decrypted_secrets' in command) > 0 as reads_vault
  from cron.job where jobname = 'powa-weekly-digest';
