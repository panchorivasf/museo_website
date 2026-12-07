-- Calls the send-reminders Edge Function every 10 minutes.
--
-- BEFORE running this, store the two values the job needs in Vault (SQL Editor),
-- with your project ref and the same CRON_SECRET you set on the functions:
--
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<the CRON_SECRET value>', 'cron_secret');
--
-- Safe to run again: it replaces the job.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('talleres-send-reminders')
where exists (select 1 from cron.job where jobname = 'talleres-send-reminders');

select cron.schedule(
  'talleres-send-reminders',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
