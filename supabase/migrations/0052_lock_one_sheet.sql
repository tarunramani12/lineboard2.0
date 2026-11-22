-- 0052: lock or unlock ONE call sheet (the green Locked / red Unlocked button on each sheet). 0051 does a whole block at once.
create function set_call_sheet_locked(sheet uuid, lock_it boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare c call_sheets;
begin
  select * into c from call_sheets where id = sheet for update;
  if not found then raise exception 'sheet_not_found'; end if;
  if not can_edit_section(c.project_id, 'call_sheets', null) then raise exception 'not_allowed'; end if;
  update call_sheets set locked = lock_it,
    locked_at = case when lock_it then now() else null end, locked_by = case when lock_it then auth.uid() else null end
    where id = sheet;
  return lock_it;
end $$;
revoke execute on function set_call_sheet_locked(uuid, boolean) from public, anon;
grant execute on function set_call_sheet_locked(uuid, boolean) to authenticated;
