-- 0051: send a block's call sheets by email (owner spec 2026-11-18).
--   * Call sheets can be LOCKED, a whole block at a time, by the people who edit Call sheets (Direction, owner, admins).
--     A locked sheet cannot be edited or published until it is unlocked.
--   * "Send call sheets" for a block: ONE email per person with all the block's published sheets as PDF attachments.
--     Recipients are everyone on the project: every member with an account plus every person on Cast and crew with an email
--     (no duplicates). If some sheets are not locked, the sender must say 'anyway'.
--   * The PDFs are made in the browser and parked in a private bucket until they are sent; the send-email function attaches them.

alter table call_sheets add column locked boolean not null default false;
alter table call_sheets add column locked_at timestamptz;
alter table call_sheets add column locked_by uuid references profiles (id) on delete set null;

-- the guards: a locked sheet's draft and revisions do not change
create function guard_locked_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from call_sheets c where c.id = new.sheet_id and c.locked) then raise exception 'sheet_locked'; end if;
  return new;
end $$;
create trigger guard_locked_draft before insert or update on call_sheet_drafts for each row execute function guard_locked_draft();

create or replace function publish_call_sheet(sid uuid, snap jsonb, note_in text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare c call_sheets; n integer;
begin
  select * into c from call_sheets where id = sid for update;
  if not found then raise exception 'sheet_not_found'; end if;
  if not can_edit_section(c.project_id, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if c.locked then raise exception 'sheet_locked'; end if;
  if snap is null or jsonb_typeof(snap) <> 'object' or pg_column_size(snap) > 300000 then raise exception 'bad_snapshot'; end if;
  n := c.rev_no + 1;
  insert into call_sheet_revisions (sheet_id, project_id, rev_no, snapshot, note, published_by)
    values (sid, c.project_id, n, snap, left(coalesce(note_in, ''), 200), auth.uid());
  update call_sheets set rev_no = n, published_at = now(), published_by = auth.uid() where id = sid;
  return n;
end $$;

-- Lock or unlock every call sheet of a block. Returns how many sheets changed.
create function set_block_sheets_locked(sid uuid, lock_it boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare pid uuid; n integer;
begin
  select project_id into pid from schedules where id = sid;
  if pid is null then raise exception 'block_not_found'; end if;
  if not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  update call_sheets set locked = lock_it,
    locked_at = case when lock_it then now() else null end, locked_by = case when lock_it then auth.uid() else null end
    where schedule_id = sid and locked is distinct from lock_it;
  get diagnostics n = row_count;
  return n;
end $$;

-- Everyone who gets a call sheet: members with an account and people on Cast and crew with an email, once each.
create function call_sheet_recipients(pid uuid) returns setof text
language sql security definer stable set search_path = public as $$
  select distinct e from (
    select lower(u.email) e from members m join auth.users u on u.id = m.account_id where m.project_id = pid
    union all
    select lower(c.email) from cast_crew_contacts c where c.project_id = pid and c.email <> ''
  ) x where e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
$$;

-- What a send would do: how many people, and how many emails are left today.
create function call_sheet_send_preview(sid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid; n integer; cap integer; used integer;
begin
  select project_id into pid from schedules where id = sid;
  if pid is null or not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  select count(*) into n from call_sheet_recipients(pid);
  select email_cap_project into cap from app_settings where id;
  select count(*) into used from email_outbox where project_id = pid and status in ('sent', 'sending') and coalesce(sent_at, next_try_at) >= date_trunc('day', now());
  return jsonb_build_object('recipients', n, 'left_today', greatest(cap - used, 0));
end $$;

-- The private bucket for the PDFs waiting to be sent. Path: <project id>/<batch id>/<file>.pdf. Only Call sheet editors may add files; only the sending function reads them.
create function callsheet_mail_project(p text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(p, '/', 1)::uuid;
exception when others then
  return null;
end $$;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('callsheet-mail', 'callsheet-mail', false, 3145728, array['application/pdf'])
  on conflict (id) do nothing;
create policy callsheet_mail_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'callsheet-mail' and callsheet_mail_project(name) is not null and can_edit_section(callsheet_mail_project(name), 'call_sheets', null));

-- Queue the emails. files = [{sheet_id, path}], the PDFs already uploaded under <project>/<batch>/. One row per person.
create function send_call_sheets(sid uuid, batch uuid, files jsonb, anyway boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare pid uuid; bname text; pname text; sender text; f jsonb; c call_sheets; list jsonb := '[]'; unlocked integer := 0; n integer := 0; who text; d shoot_days; dn integer;
begin
  select s.project_id, s.name into pid, bname from schedules s where s.id = sid;
  if pid is null then raise exception 'block_not_found'; end if;
  if not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if files is null or jsonb_typeof(files) <> 'array' or jsonb_array_length(files) = 0 then raise exception 'no_sheets'; end if;
  if exists (select 1 from email_outbox where kind = 'call_sheet' and payload->>'batch' = batch::text) then raise exception 'already_sent'; end if;
  for f in select * from jsonb_array_elements(files) loop
    select * into c from call_sheets where id = (f->>'sheet_id')::uuid and schedule_id = sid;
    if not found or c.rev_no < 1 then raise exception 'bad_sheet'; end if;
    if (f->>'path') not like pid::text || '/' || batch::text || '/%.pdf' then raise exception 'bad_path'; end if;
    if not c.locked then unlocked := unlocked + 1; end if;
    select * into d from shoot_days where id = c.day_id;
    select count(*) into dn from shoot_days x where x.schedule_id = d.schedule_id and (x.day_date, x.id) <= (d.day_date, d.id);
    list := list || jsonb_build_array(jsonb_build_object('path', f->>'path', 'day', dn, 'date', d.day_date, 'rev', c.rev_no, 'locked', c.locked));
  end loop;
  if unlocked > 0 and not coalesce(anyway, false) then raise exception 'sheets_not_locked'; end if;
  select name into pname from projects where id = pid;
  select coalesce(nullif(display_name, ''), 'Someone') into sender from profiles where id = auth.uid();
  for who in select * from call_sheet_recipients(pid) loop
    perform queue_email(pid, 'call_sheet', who, jsonb_build_object('batch', batch, 'schedule_id', sid, 'project', pname, 'block', bname,
      'sender', sender, 'files', list, 'unlocked', unlocked));
    n := n + 1;
  end loop;
  return n;
end $$;

-- The send log of a block, for the people who send.
create function call_sheet_send_log(sid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  select project_id into pid from schedules where id = sid;
  if pid is null or not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('batch', payload->>'batch', 'at', min(created_at), 'sender', max(payload->>'sender'), 'people', count(*),
      'sent', count(*) filter (where status = 'sent'), 'failed', count(*) filter (where status = 'failed'), 'waiting', count(*) filter (where status in ('queued', 'sending')),
      'unlocked', max((payload->>'unlocked')::int)) x
    from email_outbox where project_id = pid and kind = 'call_sheet' and payload->>'schedule_id' = sid::text
    group by payload->>'batch' order by min(created_at) desc limit 10) q), '[]'::jsonb);
end $$;

revoke execute on function guard_locked_draft(), call_sheet_recipients(uuid) from public, anon, authenticated;
grant execute on function callsheet_mail_project(text) to authenticated;   -- used by the storage policy
revoke execute on function publish_call_sheet(uuid, jsonb, text), set_block_sheets_locked(uuid, boolean), call_sheet_send_preview(uuid),
  send_call_sheets(uuid, uuid, jsonb, boolean), call_sheet_send_log(uuid) from public, anon;
grant execute on function publish_call_sheet(uuid, jsonb, text), set_block_sheets_locked(uuid, boolean), call_sheet_send_preview(uuid),
  send_call_sheets(uuid, uuid, jsonb, boolean), call_sheet_send_log(uuid) to authenticated;
