-- 0075: PICKS PER SHOT (owner decision 2026-12-10). A shot can choose, from the lists that already exist, which locations, cast, mood boards,
--   props, gear and makeup looks it needs. Nothing new is created from the shot: it only points at existing rows.
--   A shot with no picks of a kind keeps showing the items linked to its scene, so nothing existing changes.
--   Who picks (the shot's page is read only for everyone else):
--     Direction team (with edit on Shots, head or Read, Write): locations, cast, mood boards.
--     Camera team: gear.  Art team: props.  Also whoever edits the department's own page: props, gear, looks.
--   Owner and admins pick everything.

create table shot_picks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  shot_id uuid not null references shots (id) on delete cascade,
  kind text not null check (kind in ('location', 'cast', 'mood', 'prop', 'gear', 'look')),
  ref_id uuid not null,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (shot_id, kind, ref_id)
);
create index on shot_picks (project_id);

create function can_pick_for_shot(pid uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid)
    or exists (select 1 from teams t
      where t.project_id = pid
        and t.role_tag = case when k in ('location', 'cast', 'mood') then 'direction' when k = 'gear' then 'camera' when k = 'prop' then 'art' end
        and can_edit_section(pid, 'shots', t.id))
    or (k = 'prop' and can_edit_section(pid, 'props', null))
    or (k = 'gear' and can_edit_section(pid, 'equipment', null))
    or (k = 'look' and can_edit_section(pid, 'makeup_hair', null))
$$;

-- the row a pick points at must exist in this project (and be the right sort of row)
create function guard_shot_pick() returns trigger
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if new.project_id <> shot_project(new.shot_id) then raise exception 'That shot is not in this project.'; end if;
  ok := case new.kind
    when 'location' then exists (select 1 from locations x where x.id = new.ref_id and x.project_id = new.project_id)
    when 'cast' then exists (select 1 from cast_crew_rows x where x.id = new.ref_id and x.project_id = new.project_id)
    when 'mood' then exists (select 1 from mood_boards x where x.id = new.ref_id and x.project_id = new.project_id)
    when 'prop' then exists (select 1 from schedule_items x where x.id = new.ref_id and x.project_id = new.project_id and x.kind = 'prop')
    when 'gear' then exists (select 1 from schedule_items x where x.id = new.ref_id and x.project_id = new.project_id and x.kind = 'equipment')
    when 'look' then exists (select 1 from makeup_hair_looks x where x.id = new.ref_id and x.project_id = new.project_id)
  end;
  if not coalesce(ok, false) then raise exception 'That item is not in this project.'; end if;
  new.created_by := auth.uid();
  return new;
end $$;
create trigger guard_shot_pick before insert on shot_picks for each row execute function guard_shot_pick();

alter table shot_picks enable row level security;
revoke all on shot_picks from anon, authenticated;
grant select, insert, delete on shot_picks to authenticated;
create policy picks_read on shot_picks for select to authenticated using (can_view_section(project_id, 'shots'));
create policy picks_insert on shot_picks for insert to authenticated with check (can_pick_for_shot(project_id, kind));
create policy picks_delete on shot_picks for delete to authenticated using (can_pick_for_shot(project_id, kind));

revoke execute on function can_pick_for_shot(uuid, text) from public, anon;
revoke execute on function guard_shot_pick() from public, anon, authenticated;
grant execute on function can_pick_for_shot(uuid, text) to authenticated;
