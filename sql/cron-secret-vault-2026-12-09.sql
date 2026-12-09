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
do $$
declare
  v_id     bigint;
  v_cmd    text;
  v_secret text;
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
  if not exists (select 1 from vault.secrets where name = 'powa_cron_secret') then
    perform vault.create_secret(v_secret, 'powa_cron_secret', 'CRON_SECRET for send-weekly-digest (cron job powa-weekly-digest)');
  end if;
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
