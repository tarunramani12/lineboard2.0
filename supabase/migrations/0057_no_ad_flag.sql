-- 0057 (owner decision 2026-11-19): no special "AD team" flag. Every table has an owning section, and the people who edit that section
-- (the team's edit level plus its head or Read, Write people, and the owner and admins) edit all of it. Replaces every rule that
-- looked at teams.is_ad_team (the column stays, unused):
--   * a shot's status: whoever edits Shots (was: Direction people)
--   * Cast and crew phone and email: whoever edits Cast and crew (was: Direction people)
--   * the breakdown rows and the script's own details: whoever edits Breakdown or Script (was: Direction people)
--   * props are read by everyone who can view Props (was: Direction and the owning department)
--   * shots and storyboard pictures: any editor of Shots edits any shot (was: only the shot's owning team)
-- And Shots and the storyboard are visible to every team in read-only mode; Direction edits.

-- who may do what
create or replace function can_change_shot_status(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or can_edit_section(pid, 'shots', null)
$$;
create or replace function can_see_contacts(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or can_edit_section(pid, 'cast_crew', null)
$$;

-- script details and breakdown rows
drop policy scripts_update on scripts;
create policy scripts_update on scripts for update to authenticated
  using (can_edit_section(project_id, 'script', null)) with check (can_edit_section(project_id, 'script', null));
drop policy bscenes_insert on breakdown_scenes;
drop policy bscenes_update on breakdown_scenes;
create policy bscenes_insert on breakdown_scenes for insert to authenticated
  with check (can_edit_section(project_id, 'breakdown', null) and project_id = scene_project(scene_id));
create policy bscenes_update on breakdown_scenes for update to authenticated
  using (can_edit_section(project_id, 'breakdown', null)) with check (can_edit_section(project_id, 'breakdown', null));

-- props are read by everyone who can view Props
drop policy props_read on props;
create policy props_read on props for select to authenticated using (can_view_section(project_id, 'props'));

drop function is_direction_editor(uuid);
drop function is_direction_member(uuid);

-- shots: any editor of the section edits any shot; the row's team is only bookkeeping now
drop policy shots_insert on shots;
drop policy shots_update on shots;
drop policy shots_delete on shots;
create policy shots_insert on shots for insert to authenticated
  with check (can_edit_section(project_id, 'shots', null) and project_id = scene_project(scene_id) and team_project(team_id) = project_id);
create policy shots_update on shots for update to authenticated
  using (can_edit_section(project_id, 'shots', null)) with check (can_view_section(project_id, 'shots'));
create policy shots_delete on shots for delete to authenticated using (can_edit_section(project_id, 'shots', null));

create or replace function guard_shot_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status <> 'planned' and not can_change_shot_status(new.project_id) then
    raise exception 'Only people who edit Shots can change a shot''s status.';
  end if;
  new.created_by := auth.uid();
  new.updated_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

create or replace function guard_shot_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.id <> old.id or new.project_id <> old.project_id or new.scene_id <> old.scene_id
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
    raise exception 'A shot''s scene and project never change.';
  end if;
  if new.team_id <> old.team_id and team_project(new.team_id) <> old.project_id then
    raise exception 'That team is not in this project.';
  end if;
  if new.status <> old.status and not can_change_shot_status(old.project_id) then
    raise exception 'Only people who edit Shots can change a shot''s status.';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

-- storyboard frames follow the same rule
create or replace function can_edit_storyboard_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[]; pid uuid; sid uuid;
begin
  parts := string_to_array(file_name, '/');
  if array_length(parts, 1) < 3 then return false; end if;
  pid := parts[1]::uuid; sid := parts[2]::uuid;
  return shot_project(sid) = pid and can_edit_section(pid, 'shots', null);
exception when others then
  return false;
end $$;
drop policy frames_insert on storyboard_frames;
drop policy frames_update on storyboard_frames;
drop policy frames_delete on storyboard_frames;
create policy frames_insert on storyboard_frames for insert to authenticated
  with check (project_id = shot_project(shot_id) and can_edit_section(project_id, 'shots', null));
create policy frames_update on storyboard_frames for update to authenticated
  using (can_edit_section(project_id, 'shots', null))
  with check (project_id = shot_project(shot_id) and can_edit_section(project_id, 'shots', null));
create policy frames_delete on storyboard_frames for delete to authenticated using (can_edit_section(project_id, 'shots', null));

-- defaults: Shots and the storyboard are seen by every team and edited by Direction; Direction and Production manage Cast and crew
create or replace function default_access_level(dept text, sec section_key) returns access_level
language sql immutable set search_path = public as $$
  select case
    when sec = 'script' and dept = 'Direction' then 'edit'::access_level
    when sec = 'shots' and dept = 'Direction' then 'edit'::access_level
    when sec = 'shots' then 'view'::access_level
    when sec = 'breakdown' and dept = 'Direction' then 'edit'::access_level
    when sec = 'breakdown' then 'view'::access_level
    when sec = 'props' and dept = 'Art' then 'edit'::access_level
    when sec = 'props' and dept = 'Direction' then 'view'::access_level
    when sec = 'bible' and dept in ('Direction', 'Camera') then 'edit'::access_level
    when sec = 'bible' then 'view'::access_level
    when sec = 'equipment' then 'edit'::access_level
    when sec = 'locations' and dept in ('Direction', 'Production') then 'edit'::access_level
    when sec = 'locations' then 'view'::access_level
    when sec = 'schedule' and dept in ('Direction', 'Production') then 'edit'::access_level
    when sec = 'schedule' then 'view'::access_level
    when sec = 'call_sheets' and dept = 'Direction' then 'edit'::access_level
    when sec = 'call_sheets' then 'view'::access_level
    when sec = 'cast_crew' and dept in ('Direction', 'Production') then 'edit'::access_level
    when sec = 'cast_crew' then 'view'::access_level
    when sec = 'files' then 'edit'::access_level
    when sec = 'moodboard' and dept = 'Direction' then 'edit'::access_level
    when sec = 'moodboard' then 'view'::access_level
    else 'none'::access_level end
$$;

-- existing teams
update team_section_access a set level = 'view' where a.section = 'shots' and a.level = 'none';
update team_section_access a set level = 'edit' from teams t where t.id = a.team_id and a.section = 'shots' and t.name = 'Direction';
update team_section_access a set level = 'edit' from teams t where t.id = a.team_id and a.section = 'cast_crew' and t.name in ('Direction', 'Production') and a.level = 'view';
