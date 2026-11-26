-- 0067: a call sheet can be published only while it is LOCKED (owner decision 2026-11-26).
-- Before: a locked sheet could be neither edited nor published. Now: a locked sheet cannot be edited (the draft is frozen) but it can be published,
-- and an unlocked sheet cannot be published. To change a published sheet: unlock, edit, lock, publish the next revision.
create or replace function publish_call_sheet(sid uuid, snap jsonb, note_in text default '') returns integer
language plpgsql security definer set search_path = public as $$
declare c call_sheets; n integer;
begin
  select * into c from call_sheets where id = sid for update;
  if not found then raise exception 'sheet_not_found'; end if;
  if not can_edit_section(c.project_id, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  if not c.locked then raise exception 'sheet_not_locked'; end if;
  if snap is null or jsonb_typeof(snap) <> 'object' or pg_column_size(snap) > 300000 then raise exception 'bad_snapshot'; end if;
  n := c.rev_no + 1;
  insert into call_sheet_revisions (sheet_id, project_id, rev_no, snapshot, note, published_by)
    values (sid, c.project_id, n, snap, left(coalesce(note_in, ''), 200), auth.uid());
  update call_sheets set rev_no = n, published_at = now(), published_by = auth.uid() where id = sid;
  return n;
end $$;
revoke execute on function publish_call_sheet(uuid, jsonb, text) from public, anon;
grant execute on function publish_call_sheet(uuid, jsonb, text) to authenticated;
