-- Camera and Lighting and grip, step 2 of 2 (run 0063 first).
-- Camera section: a gear checklist, the camera report (a header per roll, one row per take) and camera tests (one row per test, clips inside).
-- Lighting and grip section: its own gear list and lighting diagrams (one or more per scene, with a drawing, a fixture key and practicals).
-- Who may do what, enforced here:
--   * Camera: the Camera team edits (heads and people with Read, Write); Direction and Production read. Lighting and grip: the Lighting and
--     grip team edits; Direction, Production and Camera read. The owner and admins can change this per team in Team and access.
--   * Anyone who edits the section edits every row in it (the section belongs to one department, so rows carry no team).
--   * The gear lists belong to a schedule block like Props and Gear do, and link to scenes (or All scenes).
--   * No costs anywhere.

-- ---------------------------------------------------------------------------
-- Gear lists (Camera and Lighting and grip share one table; the `section` column says which list a row is in)
-- ---------------------------------------------------------------------------
create table dept_gear_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  schedule_id uuid not null references schedules (id) on delete cascade,
  section section_key not null check (section in ('camera', 'lighting')),
  name text not null check (length(trim(name)) between 1 and 120),
  quantity integer not null default 1 check (quantity between 1 and 9999),
  category text not null default '' check (length(category) <= 60),
  size_rating text not null default '' check (length(size_rating) <= 60),
  serial_no text not null default '' check (length(serial_no) <= 80),
  supplier text not null default '' check (length(supplier) <= 120),
  prep_date date,
  return_date date,
  out_done boolean not null default false,
  in_done boolean not null default false,
  all_scenes boolean not null default false,
  notes text not null default '' check (length(notes) <= 500),
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on dept_gear_items (project_id, section);
create index on dept_gear_items (schedule_id);

create table dept_gear_scenes (
  item_id uuid not null references dept_gear_items (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (item_id, scene_id)
);
create index on dept_gear_scenes (project_id);
create index on dept_gear_scenes (scene_id);

-- ---------------------------------------------------------------------------
-- Camera report: a header per roll (card) and one row per take
-- ---------------------------------------------------------------------------
create table camera_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  sheet_no text not null default '' check (length(sheet_no) <= 30),
  report_date date,
  dop text not null default '' check (length(dop) <= 120),
  camera text not null default 'A' check (camera in ('', 'A', 'B', 'C', 'D')),
  roll text not null default '' check (length(roll) <= 60),
  body text not null default '' check (length(body) <= 80),
  codec text not null default '' check (length(codec) <= 80),
  frame_rate text not null default '' check (length(frame_rate) <= 20),
  shutter text not null default '' check (length(shutter) <= 20),
  iso text not null default '' check (length(iso) <= 20),
  white_balance text not null default '' check (length(white_balance) <= 20),
  ac1 text not null default '' check (length(ac1) <= 80),
  ac2 text not null default '' check (length(ac2) <= 80),
  look_lut text not null default '' check (length(look_lut) <= 80),
  notes text not null default '' check (length(notes) <= 2000),
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on camera_reports (project_id);

create table camera_report_takes (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references camera_reports (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  scene_id uuid references scenes (id) on delete set null,
  slate text not null default '' check (length(slate) <= 20),
  take text not null default '' check (length(take) <= 20),
  lens text not null default '' check (length(lens) <= 40),
  t_stop text not null default '' check (length(t_stop) <= 20),
  filter text not null default '' check (length(filter) <= 60),
  nd text not null default '' check (length(nd) <= 20),
  iso text not null default '' check (length(iso) <= 20),
  shutter text not null default '' check (length(shutter) <= 20),
  white_balance text not null default '' check (length(white_balance) <= 20),
  tc_in text not null default '' check (length(tc_in) <= 20),
  tc_out text not null default '' check (length(tc_out) <= 20),
  focus_distance text not null default '' check (length(focus_distance) <= 40),
  sound_roll text not null default '' check (length(sound_roll) <= 40),
  circled boolean not null default false,
  no_good boolean not null default false,
  notes text not null default '' check (length(notes) <= 500),
  position integer not null default 0
);
create index on camera_report_takes (report_id, position);
create index on camera_report_takes (project_id);
create index on camera_report_takes (scene_id);

-- ---------------------------------------------------------------------------
-- Camera tests: one row per test (one camera), the clips inside
-- ---------------------------------------------------------------------------
create table camera_tests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  camera text not null default '' check (length(camera) <= 80),
  body text not null default '' check (length(body) <= 80),
  test_date date,
  venue text not null default '' check (length(venue) <= 120),
  tested_by text not null default '' check (length(tested_by) <= 120),
  test_types text[] not null default '{}' check (cardinality(test_types) <= 20),
  iso text not null default '' check (length(iso) <= 20),
  white_balance text not null default '' check (length(white_balance) <= 20),
  frame_rate text not null default '' check (length(frame_rate) <= 20),
  shutter text not null default '' check (length(shutter) <= 20),
  codec text not null default '' check (length(codec) <= 80),
  result text not null default '' check (result in ('', 'pass', 'fail')),
  notes text not null default '' check (length(notes) <= 2000),
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on camera_tests (project_id);

create table camera_test_clips (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references camera_tests (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  clip text not null default '' check (length(clip) <= 60),
  lens text not null default '' check (length(lens) <= 40),
  t_stop text not null default '' check (length(t_stop) <= 20),
  nd text not null default '' check (length(nd) <= 20),
  subject text not null default '' check (length(subject) <= 200),
  result text not null default '' check (result in ('', 'pass', 'fail')),
  notes text not null default '' check (length(notes) <= 500),
  position integer not null default 0
);
create index on camera_test_clips (test_id, position);
create index on camera_test_clips (project_id);

-- ---------------------------------------------------------------------------
-- Lighting diagrams: one or more per scene; a drawing (shapes as JSON), setup facts, a fixture key and practicals
-- ---------------------------------------------------------------------------
create table lighting_diagrams (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  title text not null default '' check (length(title) <= 120),
  set_room text not null default '' check (length(set_room) <= 120),
  slate text not null default '' check (length(slate) <= 20),
  int_ext text not null default '' check (int_ext in ('', 'int', 'ext')),
  day_night text not null default '' check (day_night in ('', 'day', 'night')),
  story_time text not null default '' check (length(story_time) <= 40),
  colour_temp text not null default '' check (length(colour_temp) <= 20),
  key_stop text not null default '' check (length(key_stop) <= 20),
  contrast_ratio text not null default '' check (length(contrast_ratio) <= 20),
  iso text not null default '' check (length(iso) <= 20),
  scale text not null default '' check (length(scale) <= 40),
  north_deg integer not null default 0 check (north_deg between 0 and 359),
  status text not null default 'draft' check (status in ('draft', 'ready', 'shot')),
  shapes jsonb not null default '[]' check (jsonb_typeof(shapes) = 'array' and pg_column_size(shapes) <= 400000),
  notes text not null default '' check (length(notes) <= 2000),
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on lighting_diagrams (project_id);
create index on lighting_diagrams (scene_id);

create table lighting_fixtures (
  id uuid primary key default gen_random_uuid(),
  diagram_id uuid not null references lighting_diagrams (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  no text not null default '' check (length(no) <= 10),
  fixture_type text not null default '' check (length(fixture_type) <= 80),
  role text not null default '' check (length(role) <= 40),
  power_w text not null default '' check (length(power_w) <= 20),
  place text not null default '' check (length(place) <= 80),
  height text not null default '' check (length(height) <= 30),
  distance text not null default '' check (length(distance) <= 30),
  intensity text not null default '' check (length(intensity) <= 20),
  gel text not null default '' check (length(gel) <= 60),
  diffusion text not null default '' check (length(diffusion) <= 60),
  modifier text not null default '' check (length(modifier) <= 60),
  dimmer_ch text not null default '' check (length(dimmer_ch) <= 20),
  position integer not null default 0
);
create index on lighting_fixtures (diagram_id, position);
create index on lighting_fixtures (project_id);

create table lighting_practicals (
  id uuid primary key default gen_random_uuid(),
  diagram_id uuid not null references lighting_diagrams (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  practical text not null default '' check (length(practical) <= 80),
  bulb text not null default '' check (length(bulb) <= 60),
  dimmed text not null default '' check (length(dimmed) <= 20),
  notes text not null default '' check (length(notes) <= 200),
  position integer not null default 0
);
create index on lighting_practicals (diagram_id, position);
create index on lighting_practicals (project_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function dept_gear_section(iid uuid) returns section_key
language sql stable security definer set search_path = public as $$ select section from dept_gear_items where id = iid $$;
create function dept_gear_project(iid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from dept_gear_items where id = iid $$;
create function camera_report_project(rid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from camera_reports where id = rid $$;
create function camera_test_project(tid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from camera_tests where id = tid $$;
create function lighting_diagram_project(did uuid) returns uuid
language sql stable security definer set search_path = public as $$ select project_id from lighting_diagrams where id = did $$;
revoke execute on function dept_gear_section(uuid), dept_gear_project(uuid), camera_report_project(uuid), camera_test_project(uuid), lighting_diagram_project(uuid) from public, anon;
grant execute on function dept_gear_section(uuid), dept_gear_project(uuid), camera_report_project(uuid), camera_test_project(uuid), lighting_diagram_project(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table dept_gear_items enable row level security;
alter table dept_gear_scenes enable row level security;
alter table camera_reports enable row level security;
alter table camera_report_takes enable row level security;
alter table camera_tests enable row level security;
alter table camera_test_clips enable row level security;
alter table lighting_diagrams enable row level security;
alter table lighting_fixtures enable row level security;
alter table lighting_practicals enable row level security;
revoke all on dept_gear_items, dept_gear_scenes, camera_reports, camera_report_takes, camera_tests, camera_test_clips, lighting_diagrams, lighting_fixtures, lighting_practicals from anon, authenticated;
grant select, insert, update, delete on dept_gear_items, dept_gear_scenes, camera_reports, camera_report_takes, camera_tests, camera_test_clips, lighting_diagrams, lighting_fixtures, lighting_practicals to authenticated;

-- gear lists: the section column picks Camera or Lighting and grip
create policy dg_read on dept_gear_items for select to authenticated using (can_view_section(project_id, section));
create policy dg_insert on dept_gear_items for insert to authenticated with check (can_edit_section(project_id, section, null));
create policy dg_update on dept_gear_items for update to authenticated
  using (can_edit_section(project_id, section, null)) with check (can_edit_section(project_id, section, null));
create policy dg_delete on dept_gear_items for delete to authenticated using (can_edit_section(project_id, section, null));
create policy dgs_read on dept_gear_scenes for select to authenticated using (can_view_section(project_id, dept_gear_section(item_id)));
create policy dgs_insert on dept_gear_scenes for insert to authenticated
  with check (project_id = dept_gear_project(item_id) and can_edit_section(project_id, dept_gear_section(item_id), null));
create policy dgs_delete on dept_gear_scenes for delete to authenticated using (can_edit_section(project_id, dept_gear_section(item_id), null));

-- camera report, camera test
create policy cr_read on camera_reports for select to authenticated using (can_view_section(project_id, 'camera'));
create policy cr_insert on camera_reports for insert to authenticated with check (can_edit_section(project_id, 'camera', null));
create policy cr_update on camera_reports for update to authenticated using (can_edit_section(project_id, 'camera', null)) with check (can_edit_section(project_id, 'camera', null));
create policy cr_delete on camera_reports for delete to authenticated using (can_edit_section(project_id, 'camera', null));
create policy crt_read on camera_report_takes for select to authenticated using (can_view_section(project_id, 'camera'));
create policy crt_insert on camera_report_takes for insert to authenticated
  with check (project_id = camera_report_project(report_id) and can_edit_section(project_id, 'camera', null));
create policy crt_update on camera_report_takes for update to authenticated
  using (can_edit_section(project_id, 'camera', null)) with check (project_id = camera_report_project(report_id) and can_edit_section(project_id, 'camera', null));
create policy crt_delete on camera_report_takes for delete to authenticated using (can_edit_section(project_id, 'camera', null));

create policy ct_read on camera_tests for select to authenticated using (can_view_section(project_id, 'camera'));
create policy ct_insert on camera_tests for insert to authenticated with check (can_edit_section(project_id, 'camera', null));
create policy ct_update on camera_tests for update to authenticated using (can_edit_section(project_id, 'camera', null)) with check (can_edit_section(project_id, 'camera', null));
create policy ct_delete on camera_tests for delete to authenticated using (can_edit_section(project_id, 'camera', null));
create policy ctc_read on camera_test_clips for select to authenticated using (can_view_section(project_id, 'camera'));
create policy ctc_insert on camera_test_clips for insert to authenticated
  with check (project_id = camera_test_project(test_id) and can_edit_section(project_id, 'camera', null));
create policy ctc_update on camera_test_clips for update to authenticated
  using (can_edit_section(project_id, 'camera', null)) with check (project_id = camera_test_project(test_id) and can_edit_section(project_id, 'camera', null));
create policy ctc_delete on camera_test_clips for delete to authenticated using (can_edit_section(project_id, 'camera', null));

-- lighting diagrams
create policy ld_read on lighting_diagrams for select to authenticated using (can_view_section(project_id, 'lighting'));
create policy ld_insert on lighting_diagrams for insert to authenticated with check (can_edit_section(project_id, 'lighting', null));
create policy ld_update on lighting_diagrams for update to authenticated using (can_edit_section(project_id, 'lighting', null)) with check (can_edit_section(project_id, 'lighting', null));
create policy ld_delete on lighting_diagrams for delete to authenticated using (can_edit_section(project_id, 'lighting', null));
create policy lf_read on lighting_fixtures for select to authenticated using (can_view_section(project_id, 'lighting'));
create policy lf_insert on lighting_fixtures for insert to authenticated
  with check (project_id = lighting_diagram_project(diagram_id) and can_edit_section(project_id, 'lighting', null));
create policy lf_update on lighting_fixtures for update to authenticated
  using (can_edit_section(project_id, 'lighting', null)) with check (project_id = lighting_diagram_project(diagram_id) and can_edit_section(project_id, 'lighting', null));
create policy lf_delete on lighting_fixtures for delete to authenticated using (can_edit_section(project_id, 'lighting', null));
create policy lp_read on lighting_practicals for select to authenticated using (can_view_section(project_id, 'lighting'));
create policy lp_insert on lighting_practicals for insert to authenticated
  with check (project_id = lighting_diagram_project(diagram_id) and can_edit_section(project_id, 'lighting', null));
create policy lp_update on lighting_practicals for update to authenticated
  using (can_edit_section(project_id, 'lighting', null)) with check (project_id = lighting_diagram_project(diagram_id) and can_edit_section(project_id, 'lighting', null));
create policy lp_delete on lighting_practicals for delete to authenticated using (can_edit_section(project_id, 'lighting', null));

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
-- the parent tables share their audit columns
create function guard_dept_parent() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from profiles where id = auth.uid()) then new.created_by := auth.uid(); end if;
    new.created_at := now();
  elsif new.id <> old.id or new.project_id <> old.project_id then
    raise exception 'A row stays in its project.';
  end if;
  if exists (select 1 from profiles where id = auth.uid()) then new.updated_by := auth.uid(); end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_dept_gear before insert or update on dept_gear_items for each row execute function guard_dept_parent();
create trigger guard_camera_report before insert or update on camera_reports for each row execute function guard_dept_parent();
create trigger guard_camera_test before insert or update on camera_tests for each row execute function guard_dept_parent();
create trigger guard_lighting_diagram before insert or update on lighting_diagrams for each row execute function guard_dept_parent();

create function guard_dept_gear_links() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from schedules s where s.id = new.schedule_id and s.project_id = new.project_id) then
      raise exception 'That schedule is not in this project.';
    end if;
  elsif new.schedule_id <> old.schedule_id or new.section <> old.section then
    raise exception 'An item stays in its schedule and its list.';
  end if;
  return new;
end $$;
create trigger guard_dept_gear_links before insert or update on dept_gear_items for each row execute function guard_dept_gear_links();

-- a scene named by a row is in the same project
create function guard_dept_scene() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.scene_id is not null and scene_project(new.scene_id) is distinct from new.project_id then raise exception 'That scene is not in this project.'; end if;
  return new;
end $$;
create trigger guard_dept_gear_scene before insert on dept_gear_scenes for each row execute function guard_dept_scene();
create trigger guard_take_scene before insert or update on camera_report_takes for each row execute function guard_dept_scene();
create trigger guard_diagram_scene before insert or update on lighting_diagrams for each row execute function guard_dept_scene();

revoke execute on function guard_dept_parent(), guard_dept_gear_links(), guard_dept_scene() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access defaults (the 0062 function plus camera and lighting) and the existing teams
-- ---------------------------------------------------------------------------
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
    when sec = 'camera' and dept = 'Camera' then 'edit'::access_level
    when sec = 'camera' and dept in ('Direction', 'Production') then 'view'::access_level
    when sec = 'lighting' and dept = 'Lighting and grip' then 'edit'::access_level
    when sec = 'lighting' and dept in ('Direction', 'Production', 'Camera') then 'view'::access_level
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

insert into team_section_access (team_id, section, level)
  select t.id, s.sec, default_access_level(t.name, s.sec) from teams t cross join (values ('camera'::section_key), ('lighting'::section_key)) s(sec)
  on conflict (team_id, section) do nothing;

-- ---------------------------------------------------------------------------
-- Move the Camera team's and the Lighting and grip team's gear out of the shared Gear page into the new lists (with their scenes).
-- The old category "Camera" becomes "Camera bodies". Costs, if any, go with the old rows (nobody reads them in the new lists).
-- ---------------------------------------------------------------------------
insert into dept_gear_items (id, project_id, schedule_id, section, name, quantity, category, supplier, all_scenes, notes, created_by, created_at, updated_at)
  select i.id, i.project_id, i.schedule_id,
         case when t.name = 'Lighting and grip' then 'lighting'::section_key else 'camera'::section_key end,
         i.name, i.quantity, case when i.category = 'Camera' and t.name <> 'Lighting and grip' then 'Camera bodies' else i.category end,
         i.supplier, i.all_scenes, left(trim(both ' ' from i.description || case when i.description <> '' and i.notes <> '' then E'\n' else '' end || i.notes), 500),
         i.created_by, i.created_at, i.updated_at
  from schedule_items i join teams t on t.id = i.team_id
  where i.kind = 'equipment' and (t.role_tag = 'camera' or t.name = 'Lighting and grip');
insert into dept_gear_scenes (item_id, scene_id, project_id)
  select s.item_id, s.scene_id, s.project_id from schedule_item_scenes s where s.item_id in (select id from dept_gear_items);
delete from schedule_items where id in (select id from dept_gear_items);
