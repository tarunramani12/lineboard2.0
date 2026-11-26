-- 0068: a call sheet has ONE state, no working copy and no revisions (owner decision 2026-11-26).
--   Unlocked = being edited. Locked = ready to be published. Published = locked and visible to the crew.
--   Publishing keeps a single stored copy (the page the crew reads), replacing any earlier one.
--   Unlocking a published sheet takes it back to editing and un-publishes it: the crew cannot see it until it is locked and published again.
--   The block's call sheets are SENT (emailed) only when every one of them is published.

--   Every shoot day has its call sheet from the moment the day exists, unlocked (being edited). Nobody has to start one.

--   When EVERY call sheet of a block is locked, the block (the schedule) is locked too, automatically. Unlocking a sheet later does not unlock the block.
create or replace function auto_lock_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.locked and not exists (select 1 from call_sheets c where c.schedule_id = new.schedule_id and not c.locked) then
    update schedules set locked = true where id = new.schedule_id and not locked;
  end if;
  return null;
end $$;
create trigger auto_lock_block after update of locked on call_sheets for each row execute function auto_lock_block();
revoke execute on function auto_lock_block() from public, anon, authenticated;

-- A call sheet is made for every new shoot day, and for the days that have none yet.
create or replace function create_day_call_sheet() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  insert into call_sheets (project_id, day_id) values (new.project_id, new.id) on conflict (day_id) do nothing returning id into sid;
  if sid is not null then insert into call_sheet_drafts (sheet_id, project_id) values (sid, new.project_id); end if;
  return new;
end $$;
create trigger create_day_call_sheet after insert on shoot_days for each row execute function create_day_call_sheet();
revoke execute on function create_day_call_sheet() from public, anon, authenticated;
insert into call_sheets (project_id, day_id) select d.project_id, d.id from shoot_days d where not exists (select 1 from call_sheets c where c.day_id = d.id);
insert into call_sheet_drafts (sheet_id, project_id) select c.id, c.project_id from call_sheets c where not exists (select 1 from call_sheet_drafts x where x.sheet_id = c.id);

-- Existing data: a published sheet is locked, and only its latest copy is kept (as number 1).
update call_sheets set locked = true, locked_at = coalesce(locked_at, now()) where rev_no > 0 and not locked;
delete from call_sheet_revisions r where r.rev_no < (select c.rev_no from call_sheets c where c.id = r.sheet_id);
update call_sheet_revisions set rev_no = 1;
update call_sheets set rev_no = 1 where rev_no > 0;

-- Publish: only a locked sheet; replaces the stored copy.
create or replace function publish_call_sheet(sid uuid, snap jsonb, note_in text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare c call_sheets;
begin
  select * into c from call_sheets where id = sid for update;
  if not found then raise exception 'sheet_not_found'; end if;
  if not can_edit_section(c.project_id, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if not c.locked then raise exception 'sheet_not_locked'; end if;
  if snap is null or jsonb_typeof(snap) <> 'object' or pg_column_size(snap) > 300000 then raise exception 'bad_snapshot'; end if;
  delete from call_sheet_revisions where sheet_id = sid;
  insert into call_sheet_revisions (sheet_id, project_id, rev_no, snapshot, note, published_by)
    values (sid, c.project_id, 1, snap, '', auth.uid());
  update call_sheets set rev_no = 1, published_at = now(), published_by = auth.uid() where id = sid;
  return 1;
end $$;

-- Unlocking takes a sheet back to editing and un-publishes it.
create or replace function set_call_sheet_locked(sheet uuid, lock_it boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare c call_sheets;
begin
  select * into c from call_sheets where id = sheet for update;
  if not found then raise exception 'sheet_not_found'; end if;
  if not can_edit_section(c.project_id, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if not lock_it then delete from call_sheet_revisions where sheet_id = sheet; end if;
  update call_sheets set locked = lock_it,
    locked_at = case when lock_it then now() else null end, locked_by = case when lock_it then auth.uid() else null end,
    rev_no = case when lock_it then rev_no else 0 end,
    published_at = case when lock_it then published_at else null end, published_by = case when lock_it then published_by else null end
    where id = sheet;
  return lock_it;
end $$;

create or replace function set_block_sheets_locked(sid uuid, lock_it boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare pid uuid; n integer;
begin
  select project_id into pid from schedules where id = sid;
  if pid is null then raise exception 'block_not_found'; end if;
  if not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if not lock_it then delete from call_sheet_revisions where sheet_id in (select id from call_sheets where schedule_id = sid and locked); end if;
  update call_sheets set locked = lock_it,
    locked_at = case when lock_it then now() else null end, locked_by = case when lock_it then auth.uid() else null end,
    rev_no = case when lock_it then rev_no else 0 end,
    published_at = case when lock_it then published_at else null end, published_by = case when lock_it then published_by else null end
    where schedule_id = sid and locked is distinct from lock_it;
  get diagnostics n = row_count;
  return n;
end $$;

-- Send: only when EVERY call sheet of the block is published, all at once. `anyway` is kept for older app versions and ignored.
create or replace function send_call_sheets(sid uuid, batch uuid, files jsonb, anyway boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare pid uuid; bname text; pname text; sender text; f jsonb; c call_sheets; list jsonb := '[]'; n integer := 0; who text; d shoot_days; dn integer; total integer;
begin
  select s.project_id, s.name into pid, bname from schedules s where s.id = sid;
  if pid is null then raise exception 'block_not_found'; end if;
  if not can_edit_section(pid, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  select count(*) into total from call_sheets where schedule_id = sid;
  if total = 0 or files is null or jsonb_typeof(files) <> 'array' or jsonb_array_length(files) = 0 then raise exception 'no_sheets'; end if;
  if exists (select 1 from call_sheets where schedule_id = sid and rev_no < 1) then raise exception 'sheets_not_published'; end if;
  if jsonb_array_length(files) <> total then raise exception 'bad_sheet'; end if;
  if exists (select 1 from email_outbox where kind = 'call_sheet' and payload->>'batch' = batch::text) then raise exception 'already_sent'; end if;
  for f in select * from jsonb_array_elements(files) loop
    select * into c from call_sheets where id = (f->>'sheet_id')::uuid and schedule_id = sid;
    if not found or c.rev_no < 1 then raise exception 'bad_sheet'; end if;
    if (f->>'path') not like pid::text || '/' || batch::text || '/%.pdf' then raise exception 'bad_path'; end if;
    select * into d from shoot_days where id = c.day_id;
    select count(*) into dn from shoot_days x where x.schedule_id = d.schedule_id and (x.day_date, x.id) <= (d.day_date, d.id);
    list := list || jsonb_build_array(jsonb_build_object('path', f->>'path', 'day', dn, 'date', d.day_date, 'rev', 1, 'locked', true));
  end loop;
  select name into pname from projects where id = pid;
  select coalesce(nullif(display_name, ''), 'Someone') into sender from profiles where id = auth.uid();
  for who in select * from call_sheet_recipients(pid) loop
    perform queue_email(pid, 'call_sheet', who, jsonb_build_object('batch', batch, 'schedule_id', sid, 'project', pname, 'block', bname,
      'sender', sender, 'files', list, 'unlocked', 0));
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function publish_call_sheet(uuid, jsonb, text), set_call_sheet_locked(uuid, boolean), set_block_sheets_locked(uuid, boolean), send_call_sheets(uuid, uuid, jsonb, boolean) from public, anon;
grant execute on function publish_call_sheet(uuid, jsonb, text), set_call_sheet_locked(uuid, boolean), set_block_sheets_locked(uuid, boolean), send_call_sheets(uuid, uuid, jsonb, boolean) to authenticated;
