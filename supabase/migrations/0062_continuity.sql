-- Continuity, step 2 of 2 (run 0061 first). Continuity pictures: one or more pictures linked to scenes and tagged with a department.
-- Who may do what, enforced here:
--   * Every team reads Continuity by default and edits it (edit level), so heads of department and people with Read, Write add entries.
--   * An entry is tagged with one department (team_id). It is changed or deleted by the editors of that department, and by the owner and admins.
--   * An entry has one or more pictures, a list of scenes (or All scenes), an optional title and notes.
--   * Pictures count toward the project's picture limit.

create table continuity_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  team_id uuid not null references teams (id),
  title text not null default '' check (length(title) <= 120),
  notes text not null default '' check (length(notes) <= 3000),
  all_scenes boolean not null default false,
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on continuity_entries (project_id);

create table continuity_entry_scenes (
  entry_id uuid not null references continuity_entries (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (entry_id, scene_id)
);
create index on continuity_entry_scenes (project_id);
create index on continuity_entry_scenes (scene_id);

create table continuity_images (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references continuity_entries (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  path text not null,
  bytes integer not null default 0 check (bytes >= 0),
  caption text not null default '' check (length(caption) <= 200),
  position integer not null default 0,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on continuity_images (entry_id, position);
create index on continuity_images (project_id);

-- ---- helpers
create function continuity_entry_team(eid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select team_id from continuity_entries where id = eid $$;
create function continuity_entry_project(eid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from continuity_entries where id = eid $$;
revoke execute on function continuity_entry_team(uuid), continuity_entry_project(uuid) from public, anon;
grant execute on function continuity_entry_team(uuid), continuity_entry_project(uuid) to authenticated;

-- ---- row level security
alter table continuity_entries enable row level security;
alter table continuity_entry_scenes enable row level security;
alter table continuity_images enable row level security;
revoke all on continuity_entries, continuity_entry_scenes, continuity_images from anon, authenticated;
grant select, insert, update, delete on continuity_entries, continuity_entry_scenes, continuity_images to authenticated;

create policy ce_read on continuity_entries for select to authenticated using (can_view_section(project_id, 'continuity'));
create policy ce_insert on continuity_entries for insert to authenticated
  with check (can_edit_section(project_id, 'continuity', team_id) and team_project(team_id) = project_id);
create policy ce_update on continuity_entries for update to authenticated
  using (can_edit_section(project_id, 'continuity', team_id))
  with check (can_edit_section(project_id, 'continuity', team_id) and team_project(team_id) = project_id);
create policy ce_delete on continuity_entries for delete to authenticated using (can_edit_section(project_id, 'continuity', team_id));

create policy ces_read on continuity_entry_scenes for select to authenticated using (can_view_section(project_id, 'continuity'));
create policy ces_insert on continuity_entry_scenes for insert to authenticated
  with check (project_id = continuity_entry_project(entry_id) and can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)));
create policy ces_delete on continuity_entry_scenes for delete to authenticated
  using (can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)));

create policy cei_read on continuity_images for select to authenticated using (can_view_section(project_id, 'continuity'));
create policy cei_insert on continuity_images for insert to authenticated
  with check (project_id = continuity_entry_project(entry_id) and can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)));
create policy cei_update on continuity_images for update to authenticated
  using (can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)))
  with check (can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)));
create policy cei_delete on continuity_images for delete to authenticated
  using (can_edit_section(project_id, 'continuity', continuity_entry_team(entry_id)));

-- ---- the picture limit also counts these pictures (the 0060 version plus continuity_images)
create or replace function project_media_used(pid uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce((select sum(bytes) from storyboard_frames where project_id = pid), 0)
       + coalesce((select sum(bytes) from moodboard_items where project_id = pid), 0)
       + coalesce((select sum(bytes) from location_photos where project_id = pid), 0)
       + coalesce((select sum(bytes) from mood_board_images where project_id = pid), 0)
       + coalesce((select sum(size) from project_files where project_id = pid), 0)
       + coalesce((select sum(picture_bytes) from cast_crew_rows where project_id = pid), 0)
       + coalesce((select sum(bytes) from makeup_hair_pictures where project_id = pid), 0)
       + coalesce((select sum(bytes) from continuity_images where project_id = pid), 0);
end $$;
revoke execute on function project_media_used(uuid) from public, anon;

-- ---- guards
create function guard_continuity_entry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
    new.created_at := now();
  elsif new.id <> old.id or new.project_id <> old.project_id then
    raise exception 'An entry stays in its project.';
  end if;
  if exists (select 1 from profiles where id = auth.uid()) then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_continuity_entry before insert or update on continuity_entries for each row execute function guard_continuity_entry();

create function guard_continuity_scene() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if scene_project(new.scene_id) is distinct from new.project_id then raise exception 'That scene is not in this project.'; end if;
  return new;
end $$;
create trigger guard_continuity_scene before insert on continuity_entry_scenes for each row execute function guard_continuity_scene();

-- a picture's file lives under <project>/<entry>/
create function guard_continuity_image() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap bigint;
begin
  if tg_op = 'UPDATE' and (new.entry_id <> old.entry_id or new.project_id <> old.project_id or new.path <> old.path) then
    raise exception 'A picture stays with its entry.';
  end if;
  if new.path not like new.project_id::text || '/' || new.entry_id::text || '/%' then raise exception 'bad_frame'; end if;
  if tg_op = 'INSERT' or new.bytes > old.bytes then
    select image_cap_mb::bigint * 1048576 into cap from projects where id = new.project_id;
    if project_media_used(new.project_id) - (case when tg_op = 'UPDATE' then old.bytes else 0 end) + new.bytes > cap then
      raise exception 'image_cap_reached';
    end if;
  end if;
  if tg_op = 'INSERT' and exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
  return new;
end $$;
create trigger guard_continuity_image before insert or update on continuity_images for each row execute function guard_continuity_image();

-- ---- the private picture bucket: <project id>/<entry id>/<file>
-- Anyone who can view the section reads; anyone with edit level on it may upload (the table rules decide whose entry it is).
create function can_edit_continuity_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[];
begin
  parts := string_to_array(file_name, '/');
  if array_length(parts, 1) < 3 then return false; end if;
  return can_edit_section(parts[1]::uuid, 'continuity', null);
exception when others then
  return false;
end $$;
create function can_view_continuity_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[];
begin
  parts := string_to_array(file_name, '/');
  if array_length(parts, 1) < 3 then return false; end if;
  return can_view_section(parts[1]::uuid, 'continuity');
exception when others then
  return false;
end $$;
revoke execute on function can_edit_continuity_path(text), can_view_continuity_path(text) from public, anon;
grant execute on function can_edit_continuity_path(text), can_view_continuity_path(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('continuity', 'continuity', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
create policy continuity_files_read on storage.objects for select to authenticated
  using (bucket_id = 'continuity' and can_view_continuity_path(name));
create policy continuity_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'continuity' and can_edit_continuity_path(name));
create policy continuity_files_update on storage.objects for update to authenticated
  using (bucket_id = 'continuity' and can_edit_continuity_path(name))
  with check (bucket_id = 'continuity' and can_edit_continuity_path(name));
create policy continuity_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'continuity' and can_edit_continuity_path(name));

revoke execute on function guard_continuity_entry(), guard_continuity_scene(), guard_continuity_image() from public, anon, authenticated;

-- ---- access defaults: every team reads, and edits (heads and Read, Write people add); the 0060 function plus continuity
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
    when sec = 'makeup_hair' and dept = 'Makeup and hair' then 'edit'::access_level
    when sec = 'makeup_hair' and dept in ('Direction', 'Production') then 'view'::access_level
    when sec = 'continuity' then 'edit'::access_level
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
insert into team_section_access (team_id, section, level)
  select t.id, 'continuity'::section_key, default_access_level(t.name, 'continuity'::section_key) from teams t
  on conflict (team_id, section) do nothing;
