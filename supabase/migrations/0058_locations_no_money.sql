-- 0058 (owner decision 2026-11-22): Locations is not a place for money. Cost lines and the "agreement signed" tick are removed.
--   * the table location_costs (and its guards and policies) is dropped
--   * locations.agreement_signed is dropped
--   * locking a location no longer needs an agreement or a cost line: Lock location simply freezes it until it is unlocked
-- The permit fields (required, status, number) stay: they are paperwork, not money.

create or replace function guard_location() returns trigger
language plpgsql security definer set search_path = public as $$
declare frozen text[] := array['notes', 'status', 'updated_at', 'updated_by', 'locked_by', 'locked_at'];
begin
  if tg_op = 'INSERT' then
    if new.status = 'locked' then raise exception 'A new location cannot start locked.'; end if;
    new.locked_by := null; new.locked_at := null;
    if exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
    new.created_at := now();
  else
    if new.id <> old.id or new.project_id <> old.project_id then raise exception 'A location stays in its project.'; end if;
    if old.status = 'locked' and (to_jsonb(new) - frozen) is distinct from (to_jsonb(old) - frozen) then
      raise exception 'This location is locked. Unlock it to change it.';
    end if;
    if new.status = 'locked' and old.status <> 'locked' then
      if exists (select 1 from profiles where id = auth.uid()) then new.locked_by := auth.uid(); end if;
      new.locked_at := now();
    elsif new.status <> 'locked' and old.status = 'locked' then
      new.locked_by := null; new.locked_at := null;
    else
      new.locked_by := old.locked_by; new.locked_at := old.locked_at;
    end if;
  end if;
  if exists (select 1 from profiles where id = auth.uid()) then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;

drop table location_costs;
drop function guard_location_cost();
drop function guard_location_cost_delete();
alter table locations drop column agreement_signed;
