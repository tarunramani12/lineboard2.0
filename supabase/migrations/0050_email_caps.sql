-- 0050: the daily email limits live in app_settings so they can be raised without code.
-- Resend free plan: 100 emails a day and 3,000 a month, shared with the sign-in emails Supabase sends through Resend.
-- So the defaults leave room: 80 a project and 90 in all per UTC day for queued mail (join requests, invites, call sheets).
-- After upgrading Resend (Pro: 50,000 a month) raise them, e.g.:
--   update app_settings set email_cap_project = 2000, email_cap_total = 5000;
--   update email_outbox set next_try_at = now() where status = 'queued';   -- releases mail the old cap held back until tomorrow
alter table app_settings add column email_cap_project integer not null default 80 check (email_cap_project > 0);
alter table app_settings add column email_cap_total integer not null default 90 check (email_cap_total > 0);

create or replace function claim_outbox(batch integer default 10) returns setof email_outbox
language plpgsql security definer set search_path = public as $$
declare r email_outbox; per_project integer; app_wide integer; used_all integer; used_p integer; got integer := 0;
begin
  select email_cap_project, email_cap_total into per_project, app_wide from app_settings where id;
  -- a row stuck in 'sending' for 10 minutes (function died) goes back in the queue
  update email_outbox set status = 'queued' where status = 'sending' and next_try_at < now() - interval '10 minutes';
  select count(*) into used_all from email_outbox where status in ('sent', 'sending') and coalesce(sent_at, next_try_at) >= date_trunc('day', now());
  for r in select * from email_outbox where status = 'queued' and next_try_at <= now() order by created_at limit greatest(batch, 1) * 5 for update skip locked
  loop
    exit when got >= batch or used_all >= app_wide;
    select count(*) into used_p from email_outbox
      where project_id is not distinct from r.project_id and status in ('sent', 'sending') and coalesce(sent_at, next_try_at) >= date_trunc('day', now());
    if used_p >= per_project or exists (select 1 from projects where id = r.project_id and email_paused) then
      update email_outbox set next_try_at = date_trunc('day', now()) + interval '1 day' where id = r.id;   -- try again tomorrow
      continue;
    end if;
    update email_outbox set status = 'sending', attempts = attempts + 1, next_try_at = now() where id = r.id returning * into r;
    used_all := used_all + 1; got := got + 1;
    return next r;
  end loop;
end $$;

grant execute on function claim_outbox(integer) to service_role;
