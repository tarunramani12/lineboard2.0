-- 0049: a timer that sends the email queue every minute (and so keeps the free Supabase project awake).
-- NOT run by tests. Run it once in the Supabase SQL Editor after replacing PASTE_ANON_KEY with the project's public anon key
-- (Project Settings, API Keys, "anon" legacy key; it is the same public key the app uses). Never commit the real key.
-- Stop it later with: select cron.unschedule('send-email-queue');
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
select vault.create_secret('PASTE_ANON_KEY', 'cron_anon_key', 'Public anon key used by the email timer')
  where not exists (select 1 from vault.secrets where name = 'cron_anon_key');
select cron.schedule('send-email-queue', '* * * * *', $$
  select net.http_post(
    url := 'https://ylqsylcdshljdhmdlxjb.supabase.co/functions/v1/send-email',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_anon_key')),
    body := '{}'::jsonb, timeout_milliseconds := 20000);
$$);
