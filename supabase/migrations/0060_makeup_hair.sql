-- Makeup and hair, step 2 of 2 (run 0059 first). A table of looks, each with pictures, associated cast and associated scenes.
-- Who may do what, enforced here:
--   * Reading follows the section (view access to Makeup and hair). Defaults: Makeup and hair edits; Direction and Production view;
--     every other team has no access.
--   * Editing needs edit level on the section plus being head of department or holding Read, Write (or the owner and admins), for the
--     look's owning team, like Props.
--   * A look has any number of associated cast (people of the project) and associated scenes, or All scenes.
--   * Pictures are reference pictures of a look and count toward the project's picture limit.

create table makeup_hair_looks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  team_id uuid not null references teams (id),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 1500),
  notes text not null default '' check (length(notes) <= 3000),
  minutes integer check (minutes between 0 and 600),
  all_scenes boolean not null default false,
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on makeup_hair_looks (project_id);

create table makeup_hair_look_people (
  look_id uuid not null references makeup_hair_looks (id) on delete cascade,
  person_id uuid not null references cast_crew_rows (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (look_id, person_id)
);
create index on makeup_hair_look_people (project_id);
create index on makeup_hair_look_people (person_id);

create table makeup_hair_look_scenes (
  look_id uuid not null references makeup_hair_looks (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (look_id, scene_id)
);
create index on makeup_hair_look_scenes (project_id);
create index on makeup_hair_look_scenes (scene_id);

create table makeup_hair_pictures (
  id uuid primary key default gen_random_uuid(),
  look_id uuid not null references makeup_hair_looks (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  path text not null,
  bytes integer not null default 0 check (bytes >= 0),
  caption text not null default '' check (length(caption) <= 200),
  position integer not null default 0,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on makeup_hair_pictures (look_id, position);
create index on makeup_hair_pictures (project_id);

-- ---- helpers
create function makeup_hair_look_team(lid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select team_id from makeup_hair_looks where id = lid $$;
create function makeup_hair_look_project(lid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from makeup_hair_looks where id = lid $$;
revoke execute on function makeup_hair_look_team(uuid), makeup_hair_look_project(uuid) from public, anon;
grant execute on function makeup_hair_look_team(uuid), makeup_hair_look_project(uuid) to authenticated;

-- ---- row level security
alter table makeup_hair_looks enable row level security;
alter table makeup_hair_look_people enable row level security;
alter table makeup_hair_look_scenes enable row level security;
alter table makeup_hair_pictures enable row level security;
revoke all on makeup_hair_looks, makeup_hair_look_people, makeup_hair_look_scenes, makeup_hair_pictures from anon, authenticated;
grant select, insert, update, delete on makeup_hair_looks, makeup_hair_look_people, makeup_hair_look_scenes, makeup_hair_pictures to authenticated;

create policy mhl_read on makeup_hair_looks for select to authenticated using (can_view_section(project_id, 'makeup_hair'));
create policy mhl_insert on makeup_hair_looks for insert to authenticated
  with check (can_edit_section(project_id, 'makeup_hair', team_id) and team_project(team_id) = project_id);
create policy mhl_update on makeup_hair_looks for update to authenticated
  using (can_edit_section(project_id, 'makeup_hair', team_id))
  with check (can_edit_section(project_id, 'makeup_hair', team_id) and team_project(team_id) = project_id);
create policy mhl_delete on makeup_hair_looks for delete to authenticated using (can_edit_section(project_id, 'makeup_hair', team_id));

create policy mhp_read on makeup_hair_look_people for select to authenticated using (can_view_section(project_id, 'makeup_hair'));
create policy mhp_insert on makeup_hair_look_people for insert to authenticated
  with check (project_id = makeup_hair_look_project(look_id) and can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));
create policy mhp_delete on makeup_hair_look_people for delete to authenticated
  using (can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));

create policy mhs_read on makeup_hair_look_scenes for select to authenticated using (can_view_section(project_id, 'makeup_hair'));
create policy mhs_insert on makeup_hair_look_scenes for insert to authenticated
  with check (project_id = makeup_hair_look_project(look_id) and can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));
create policy mhs_delete on makeup_hair_look_scenes for delete to authenticated
  using (can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));

create policy mhc_read on makeup_hair_pictures for select to authenticated using (can_view_section(project_id, 'makeup_hair'));
create policy mhc_insert on makeup_hair_pictures for insert to authenticated
  with check (project_id = makeup_hair_look_project(look_id) and can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));
create policy mhc_update on makeup_hair_pictures for update to authenticated
  using (can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)))
  with check (can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));
create policy mhc_delete on makeup_hair_pictures for delete to authenticated
  using (can_edit_section(project_id, 'makeup_hair', makeup_hair_look_team(look_id)));

-- ---- the picture limit also counts these pictures
create or replace function project_media_used(pid uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce((select sum(bytes) from storyboard_frames where project_id = pid), 0)
       + coalesce((select sum(bytes) from moodboard_items where project_id = pid), 0)
       + coalesce((select sum(bytes) from location_photos where project_id = pid), 0)
       + coalesce((select sum(bytes) from mood_board_images where project_id = pid), 0)
       + coalesce((select sum(size) from project_files where project_id = pid), 0)
       + coalesce((select sum(picture_bytes) from cast_crew_rows where project_id = pid), 0)
       + coalesce((select sum(bytes) from makeup_hair_pictures where project_id = pid), 0);
end $$;
revoke execute on function project_media_used(uuid) from public, anon;

-- ---- guards
create function guard_makeup_hair_look() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
    new.created_at := now();
  elsif new.id <> old.id or new.project_id <> old.project_id then
    raise exception 'A look stays in its project.';
  end if;
  if exists (select 1 from profiles where id = auth.uid()) then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_makeup_hair_look before insert or update on makeup_hair_looks for each row execute function guard_makeup_hair_look();

create function guard_makeup_hair_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'makeup_hair_look_people' then
    if cast_row_project(new.person_id) is distinct from new.project_id then raise exception 'That person is not in this project.'; end if;
  else
    if scene_project(new.scene_id) is distinct from new.project_id then raise exception 'That scene is not in this project.'; end if;
  end if;
  return new;
end $$;
create trigger guard_makeup_hair_people before insert on makeup_hair_look_people for each row execute function guard_makeup_hair_link();
create trigger guard_makeup_hair_scenes before insert on makeup_hair_look_scenes for each row execute function guard_makeup_hair_link();

-- a picture's file lives under <project>/<look>/
create function guard_makeup_hair_picture() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap bigint;
begin
  if tg_op = 'UPDATE' and (new.look_id <> old.look_id or new.project_id <> old.project_id or new.path <> old.path) then
    raise exception 'A picture stays with its look.';
  end if;
  if new.path not like new.project_id::text || '/' || new.look_id::text || '/%' then raise exception 'bad_frame'; end if;
  if tg_op = 'INSERT' or new.bytes > old.bytes then
    select image_cap_mb::bigint * 1048576 into cap from projects where id = new.project_id;
    if project_media_used(new.project_id) - (case when tg_op = 'UPDATE' then old.bytes else 0 end) + new.bytes > cap then
      raise exception 'image_cap_reached';
    end if;
  end if;
  if tg_op = 'INSERT' and exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
  return new;
end $$;
create trigger guard_makeup_hair_picture before insert or update on makeup_hair_pictures for each row execute function guard_makeup_hair_picture();

-- ---- the private picture bucket: <project id>/<look id>/<file>
create function can_edit_makeup_hair_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[];
begin
  parts := string_to_array(file_name, '/');
  if array_length(parts, 1) < 3 then return false; end if;
  return can_edit_section(parts[1]::uuid, 'makeup_hair', null);
exception when others then
  return false;
end $$;
create function can_view_makeup_hair_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[];
begin
  parts := string_to_array(file_name, '/');
  if array_length(parts, 1) < 3 then return false; end if;
  return can_view_section(parts[1]::uuid, 'makeup_hair');
exception when others then
  return false;
end $$;
revoke execute on function can_edit_makeup_hair_path(text), can_view_makeup_hair_path(text) from public, anon;
grant execute on function can_edit_makeup_hair_path(text), can_view_makeup_hair_path(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('makeup-hair', 'makeup-hair', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
create policy makeup_hair_files_read on storage.objects for select to authenticated
  using (bucket_id = 'makeup-hair' and can_view_makeup_hair_path(name));
create policy makeup_hair_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'makeup-hair' and can_edit_makeup_hair_path(name));
create policy makeup_hair_files_update on storage.objects for update to authenticated
  using (bucket_id = 'makeup-hair' and can_edit_makeup_hair_path(name))
  with check (bucket_id = 'makeup-hair' and can_edit_makeup_hair_path(name));
create policy makeup_hair_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'makeup-hair' and can_edit_makeup_hair_path(name));

revoke execute on function guard_makeup_hair_look(), guard_makeup_hair_link(), guard_makeup_hair_picture() from public, anon, authenticated;

-- ---- access defaults: Makeup and hair edits; Direction and Production view; others none (the 0057 function plus makeup_hair)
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
  select t.id, 'makeup_hair'::section_key, default_access_level(t.name, 'makeup_hair'::section_key) from teams t
  on conflict (team_id, section) do nothing;
