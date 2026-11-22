-- 0055 (owner requests 2026-11-18): Files page, Mood board page, a picture for each person, Cast and crew readable by everyone.
--   * Files: any file up to 25 MB, kept per project. Everyone with view access reads and downloads. Heads of department, people with
--     Read, Write, the owner and admins add and delete (edit level for every team by default; a plain member is read only).
--   * Mood board: its own section, owned by Direction (edit for Direction, view for the others). A board has a title, notes, one or more
--     pictures and the scenes it belongs to (or All scenes). The old Bible mood board cards become boards.
--   * Cast and crew: every team views by default. Phone and email stay private (their own rules are untouched).
--   * A person has one picture (circular in the app). Files, mood board pictures and person pictures count toward the project's
--     picture limit with the storyboard and location photos.

create or replace function default_access_level(dept text, sec section_key) returns access_level
language sql immutable set search_path = public as $$
  select case
    when sec = 'script' and dept = 'Direction' then 'edit'::access_level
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
    when sec = 'cast_crew' then 'view'::access_level
    when sec = 'files' then 'edit'::access_level
    when sec = 'moodboard' and dept = 'Direction' then 'edit'::access_level
    when sec = 'moodboard' then 'view'::access_level
    else 'none'::access_level end
$$;

-- existing teams: the new sections, and everyone views Cast and crew
insert into team_section_access (team_id, section, level)
  select t.id, s, default_access_level(t.name, s) from teams t cross join unnest(array['files', 'moodboard']::section_key[]) s
  on conflict (team_id, section) do nothing;
update team_section_access set level = 'view' where section = 'cast_crew' and level = 'none';

-- the picture limit counts everything with pictures and files
create function project_media_used(pid uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce((select sum(bytes) from storyboard_frames where project_id = pid), 0)
       + coalesce((select sum(bytes) from moodboard_items where project_id = pid), 0)
       + coalesce((select sum(bytes) from location_photos where project_id = pid), 0)
       + coalesce((select sum(bytes) from mood_board_images where project_id = pid), 0)
       + coalesce((select sum(size) from project_files where project_id = pid), 0)
       + coalesce((select sum(picture_bytes) from cast_crew_rows where project_id = pid), 0);
end $$;
revoke execute on function project_media_used(uuid) from public, anon;

-- ---- Files
create table project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  folder text not null default '' check (length(folder) <= 60 and folder !~ '[/\\]'),
  name text not null check (length(trim(name)) between 1 and 200),
  path text not null check (length(path) <= 400),
  size bigint not null check (size >= 0 and size <= 26214400),
  mime text not null default '' check (length(mime) <= 120),
  uploaded_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on project_files (project_id, folder, created_at desc);
alter table project_files enable row level security;
revoke all on project_files from anon, authenticated;
grant select, insert, update, delete on project_files to authenticated;
create policy files_read on project_files for select to authenticated using (can_view_section(project_id, 'files'));
create policy files_insert on project_files for insert to authenticated with check (can_edit_section(project_id, 'files', null));
create policy files_update on project_files for update to authenticated
  using (can_edit_section(project_id, 'files', null)) with check (can_edit_section(project_id, 'files', null));
create policy files_delete on project_files for delete to authenticated using (can_edit_section(project_id, 'files', null));

create function guard_project_file() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap bigint;
begin
  if tg_op = 'UPDATE' then
    if new.project_id <> old.project_id or new.path <> old.path or new.size <> old.size then raise exception 'A file keeps its project and its content.'; end if;
  else
    if new.path not like new.project_id::text || '/%' then raise exception 'bad_path'; end if;
    select image_cap_mb::bigint * 1048576 into cap from projects where id = new.project_id;
    if project_media_used(new.project_id) + new.size > cap then raise exception 'image_cap_reached'; end if;
    if exists (select 1 from profiles where id = auth.uid()) then new.uploaded_by := auth.uid(); end if;
    new.created_at := now();
  end if;
  return new;
end $$;
create trigger guard_project_file before insert or update on project_files for each row execute function guard_project_file();

create function project_of_path(p text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(p, '/', 1)::uuid;
exception when others then
  return null;
end $$;
grant execute on function project_of_path(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
  values ('project-files', 'project-files', false, 26214400) on conflict (id) do nothing;
create policy pfiles_read on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and project_of_path(name) is not null and can_view_section(project_of_path(name), 'files'));
create policy pfiles_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'files', null));
create policy pfiles_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'files', null));

-- ---- Mood board
create table mood_boards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  notes text not null default '' check (length(notes) <= 8000),
  all_scenes boolean not null default false,
  position integer not null default 0,
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on mood_boards (project_id, position);
create table mood_board_scenes (
  board_id uuid not null references mood_boards (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (board_id, scene_id)
);
create index on mood_board_scenes (project_id);
create table mood_board_images (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references mood_boards (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  image_path text not null,
  caption text not null default '' check (length(caption) <= 200),
  position integer not null default 0,
  bytes integer not null default 0 check (bytes >= 0),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on mood_board_images (board_id, position);
create index on mood_board_images (project_id);
alter table mood_boards enable row level security;
alter table mood_board_scenes enable row level security;
alter table mood_board_images enable row level security;
revoke all on mood_boards, mood_board_scenes, mood_board_images from anon, authenticated;
grant select, insert, update, delete on mood_boards, mood_board_scenes, mood_board_images to authenticated;
create policy mb_read on mood_boards for select to authenticated using (can_view_section(project_id, 'moodboard'));
create policy mb_insert on mood_boards for insert to authenticated with check (can_edit_section(project_id, 'moodboard', null));
create policy mb_update on mood_boards for update to authenticated
  using (can_edit_section(project_id, 'moodboard', null)) with check (can_edit_section(project_id, 'moodboard', null));
create policy mb_delete on mood_boards for delete to authenticated using (can_edit_section(project_id, 'moodboard', null));
create policy mbs_read on mood_board_scenes for select to authenticated using (can_view_section(project_id, 'moodboard'));
create policy mbs_insert on mood_board_scenes for insert to authenticated with check (can_edit_section(project_id, 'moodboard', null));
create policy mbs_delete on mood_board_scenes for delete to authenticated using (can_edit_section(project_id, 'moodboard', null));
create policy mbi_read on mood_board_images for select to authenticated using (can_view_section(project_id, 'moodboard'));
create policy mbi_insert on mood_board_images for insert to authenticated with check (can_edit_section(project_id, 'moodboard', null));
create policy mbi_update on mood_board_images for update to authenticated
  using (can_edit_section(project_id, 'moodboard', null)) with check (can_edit_section(project_id, 'moodboard', null));
create policy mbi_delete on mood_board_images for delete to authenticated using (can_edit_section(project_id, 'moodboard', null));

create function guard_mood_board() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.project_id <> old.project_id then raise exception 'A board keeps its project.'; end if;
  if exists (select 1 from profiles where id = auth.uid()) then
    if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
    new.updated_by := auth.uid();
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_mood_board before insert or update on mood_boards for each row execute function guard_mood_board();

create function guard_mood_board_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'mood_board_scenes' then
    if not exists (select 1 from mood_boards b where b.id = new.board_id and b.project_id = new.project_id)
       or not exists (select 1 from scenes s where s.id = new.scene_id and s.project_id = new.project_id) then raise exception 'That board or scene is not in this project.'; end if;
  else
    declare cap bigint;
    begin
      if not exists (select 1 from mood_boards b where b.id = new.board_id and b.project_id = new.project_id) then raise exception 'That board is not in this project.'; end if;
      if new.image_path not like new.project_id::text || '/%' then raise exception 'bad_frame'; end if;
      if tg_op = 'INSERT' then
        select image_cap_mb::bigint * 1048576 into cap from projects where id = new.project_id;
        if project_media_used(new.project_id) + new.bytes > cap then raise exception 'image_cap_reached'; end if;
        if exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
      elsif new.image_path <> old.image_path or new.board_id <> old.board_id then raise exception 'A picture stays on its board.';
      end if;
    end;
  end if;
  return new;
end $$;
create trigger guard_mood_board_scene before insert on mood_board_scenes for each row execute function guard_mood_board_link();
create trigger guard_mood_board_image before insert or update on mood_board_images for each row execute function guard_mood_board_link();

-- mood board pictures live in the 'moodboard' bucket: read and write now follow the Mood board section
create function can_view_mood_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return can_view_section(split_part(file_name, '/', 1)::uuid, 'moodboard');
exception when others then return false;
end $$;
create function can_edit_mood_path(file_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return can_edit_section(split_part(file_name, '/', 1)::uuid, 'moodboard', null);
exception when others then return false;
end $$;
revoke execute on function can_view_mood_path(text), can_edit_mood_path(text) from public, anon;
grant execute on function can_view_mood_path(text), can_edit_mood_path(text) to authenticated;
drop policy moodboard_files_read on storage.objects;
drop policy moodboard_files_insert on storage.objects;
drop policy moodboard_files_update on storage.objects;
drop policy moodboard_files_delete on storage.objects;
create policy moodboard_files_read on storage.objects for select to authenticated using (bucket_id = 'moodboard' and can_view_mood_path(name));
create policy moodboard_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'moodboard' and can_edit_mood_path(name));
create policy moodboard_files_update on storage.objects for update to authenticated
  using (bucket_id = 'moodboard' and can_edit_mood_path(name)) with check (bucket_id = 'moodboard' and can_edit_mood_path(name));
create policy moodboard_files_delete on storage.objects for delete to authenticated using (bucket_id = 'moodboard' and can_edit_mood_path(name));

-- ---- a picture for each person
alter table cast_crew_rows add column picture_path text check (picture_path is null or length(picture_path) <= 400);
alter table cast_crew_rows add column picture_bytes integer not null default 0 check (picture_bytes >= 0);
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('people', 'people', false, 1048576, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy people_read on storage.objects for select to authenticated
  using (bucket_id = 'people' and project_of_path(name) is not null and can_view_section(project_of_path(name), 'cast_crew'));
create policy people_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'people' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'cast_crew', null));
create policy people_update on storage.objects for update to authenticated
  using (bucket_id = 'people' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'cast_crew', null))
  with check (bucket_id = 'people' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'cast_crew', null));
create policy people_delete on storage.objects for delete to authenticated
  using (bucket_id = 'people' and project_of_path(name) is not null and can_edit_section(project_of_path(name), 'cast_crew', null));

create function guard_person_picture() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap bigint; used bigint;
begin
  if new.picture_path is not null and new.picture_path not like new.project_id::text || '/%' then raise exception 'bad_frame'; end if;
  if new.picture_path is null then new.picture_bytes := 0; end if;
  if tg_op = 'INSERT' or new.picture_bytes > old.picture_bytes then
    select image_cap_mb::bigint * 1048576 into cap from projects where id = new.project_id;
    used := project_media_used(new.project_id) + new.picture_bytes;
    if tg_op = 'UPDATE' then used := used - old.picture_bytes; end if;   -- the picture being replaced no longer counts
    if used > cap then raise exception 'image_cap_reached'; end if;
  end if;
  return new;
end $$;
create trigger guard_person_picture before insert or update of picture_path, picture_bytes on cast_crew_rows for each row execute function guard_person_picture();
revoke execute on function guard_project_file(), guard_mood_board(), guard_mood_board_link(), guard_person_picture() from public, anon, authenticated;

-- last, once every column the limit check reads exists: the existing Bible mood board cards become boards
do $$
declare r record; bid uuid;
begin
  for r in select * from moodboard_items order by project_id, position, created_at loop
    insert into mood_boards (project_id, title, notes, position, created_by)
      values (r.project_id, coalesce(nullif(trim(r.caption), ''), case when r.kind = 'image' then 'Picture' else 'Note' end), left(r.description, 8000), r.position, r.created_by)
      returning id into bid;
    if r.kind = 'image' then
      insert into mood_board_images (board_id, project_id, image_path, bytes, created_by) values (bid, r.project_id, r.image_path, r.bytes, r.created_by);
    end if;
  end loop;
end $$;

