-- Script, props, gear and the Direction sheets (owner decisions 2026-11-17).
--   * One script per project (title, writer, version, registration). Scenes belong to it.
--   * Props are a project-wide table owned by Art; only Art, Direction, the owner and admins see it.
--   * Gear (schedule_items of kind equipment) gets a description and an All scenes tick. Locations and people get All scenes too.
--   * Retrieve from block copies a block's gear (with its scenes) into another block, without duplicates.
--   * The breakdown is one table with a row per scene, owned by Direction: automatic columns are read from other tables in the app,
--     the rest are plain text columns. Everyone in the crew reads it, cast read the rows of their own scenes, only Direction edits.
--   * The call sheet is linked to its block (schedule_id). Only Direction edits call sheets.
--   * Special effects becomes its own department (next to VFX).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- A member of the Direction (AD) team who holds Read, Write there (head, or given by the head), the owner or an admin.
create function is_direction_editor(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or exists (
    select 1 from member_teams mt join members m on m.id = mt.member_id join teams t on t.id = mt.team_id
    where m.project_id = pid and m.account_id = auth.uid() and t.is_ad_team and (mt.is_hod or mt.can_edit))
$$;
-- A member of the Direction (AD) team, the owner or an admin.
create function is_direction_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or exists (
    select 1 from member_teams mt join members m on m.id = mt.member_id join teams t on t.id = mt.team_id
    where m.project_id = pid and m.account_id = auth.uid() and t.is_ad_team)
$$;
-- Crew: in a department that is not Acting (owner and admins too).
create function is_crew(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or exists (
    select 1 from member_teams mt join members m on m.id = mt.member_id join teams t on t.id = mt.team_id
    where m.project_id = pid and m.account_id = auth.uid() and t.role_tag is distinct from 'acting')
$$;
revoke execute on function is_direction_editor(uuid), is_direction_member(uuid), is_crew(uuid) from public, anon;
grant execute on function is_direction_editor(uuid), is_direction_member(uuid), is_crew(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Special effects department
-- ---------------------------------------------------------------------------
insert into department_templates (name, hod_role, role_tag, is_ad_team, sort_order) values ('Special effects', 'Special effects supervisor', null, false, 95);
insert into department_template_roles (template_id, name, sort_order)
select d.id, r.role, r.n from (values ('Special effects supervisor', 1), ('Special effects technician', 2)) as r (role, n)
join department_templates d on d.name = 'Special effects';

-- Default access: who edits and who sees what (this replaces the 0043 version)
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
    when sec = 'cast_crew' and dept in ('Direction', 'Production') then 'view'::access_level
    else 'none'::access_level end
$$;

-- existing projects: the new department, and the access levels above
do $$
declare p record;
begin
  for p in select id from projects where not exists (select 1 from teams t where t.project_id = projects.id and lower(t.name) = 'special effects') loop
    perform add_department(p.id, 'Special effects', null, 'Special effects supervisor');
    perform seed_team_roles(p.id);
  end loop;
end $$;
update team_section_access a set level = 'edit' from teams t where t.id = a.team_id and a.section = 'breakdown' and t.is_ad_team;
update team_section_access a set level = 'view' from teams t where t.id = a.team_id and a.section = 'breakdown' and not t.is_ad_team;
update team_section_access a set level = 'edit' from teams t where t.id = a.team_id and a.section = 'props' and t.role_tag = 'art';
update team_section_access a set level = 'view' from teams t where t.id = a.team_id and a.section = 'props' and t.is_ad_team;
update team_section_access a set level = 'none' from teams t where t.id = a.team_id and a.section = 'props' and t.role_tag is distinct from 'art' and not t.is_ad_team;
update team_section_access a set level = 'view' from teams t where t.id = a.team_id and a.section = 'call_sheets' and t.role_tag = 'production' and a.level = 'edit';

-- new projects: the 0044 version with Special effects among the departments
create or replace function create_project(project_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; mid uuid; tid uuid; sid uuid; dept text; sec section_key; restricted boolean; pc project_creators;
  depts text[] := array['Direction', 'Production', 'Camera', 'Lighting and grip', 'Sound',
    'Art', 'Costume', 'Makeup and hair', 'VFX', 'Special effects', 'Post', 'Acting'];
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select project_creation_restricted into restricted from app_settings where id;
  if coalesce(restricted, false) then
    select * into pc from project_creators where email = my_verified_email() for update;
    if not found then raise exception 'not_invited'; end if;
    if not pc.unlimited and pc.created >= pc.allowed then raise exception 'projects_used'; end if;
    update project_creators set created = created + 1 where email = pc.email;
  end if;
  insert into projects (name, owner_id) values (trim(project_name), auth.uid()) returning id into pid;
  insert into members (project_id, account_id, role) values (pid, auth.uid(), 'owner') returning id into mid;
  perform set_config('lineboard.aspect', 'on', true);   -- this function sets the owner teams below
  foreach dept in array depts loop
    insert into teams (project_id, name, is_ad_team, role_tag) values (pid, dept, dept = 'Direction',
      case dept when 'Direction' then 'direction' when 'Production' then 'production' when 'Camera' then 'camera' when 'Sound' then 'sound'
        when 'Art' then 'art' when 'VFX' then 'vfx' when 'Acting' then 'acting' else null end)
      returning id into tid;
    if dept = 'Camera' then update projects set bible_format_team = tid where id = pid; end if;
    if dept = 'Direction' then update projects set bible_mood_team = tid where id = pid; end if;
    foreach sec in array enum_range(null::section_key) loop
      insert into team_section_access (team_id, section, level) values (tid, sec, default_access_level(dept, sec));
    end loop;
  end loop;
  perform seed_team_roles(pid);
  insert into schedules (project_id, name) values (pid, 'Block 01') returning id into sid;
  update schedules set locked = true where id = sid;
  insert into scene_access (member_id, mode) values (mid, 'all');
  insert into script_versions (project_id, version_no, note) values (pid, 1, 'First draft');
  return pid;
end $$;
revoke execute on function create_project(text) from public, anon;
grant execute on function create_project(text) to authenticated;

-- ---------------------------------------------------------------------------
-- The script: one row per project; scenes belong to it
-- ---------------------------------------------------------------------------
create table scripts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references projects (id) on delete cascade,
  title text not null default '' check (length(title) <= 200),
  written_by text not null default '' check (length(written_by) <= 300),
  owner_name text not null default '' check (length(owner_name) <= 200),
  version text not null default '' check (length(version) <= 60),
  registry text not null default '' check (registry in ('', 'WGA', 'Copyright Office', 'Other')),
  registration_no text not null default '' check (length(registration_no) <= 100),
  copyright_holder text not null default '' check (length(copyright_holder) <= 200),
  contact text not null default '' check (length(contact) <= 300),
  notes text not null default '' check (length(notes) <= 2000),
  updated_by uuid references profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table scripts enable row level security;
revoke all on scripts from anon, authenticated;
grant select, update on scripts to authenticated;
create policy scripts_read on scripts for select to authenticated using (is_member(project_id));
create policy scripts_update on scripts for update to authenticated
  using (is_direction_editor(project_id)) with check (is_direction_editor(project_id));

create function guard_script() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.project_id <> old.project_id or new.id <> old.id then raise exception 'A script stays with its project.'; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger guard_script before update on scripts for each row execute function guard_script();

create function project_script() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into scripts (project_id, title) values (new.id, left(new.name, 200)) on conflict do nothing;
  return new;
end $$;
create trigger project_script after insert on projects for each row execute function project_script();
insert into scripts (project_id, title) select id, left(name, 200) from projects on conflict do nothing;

alter table scenes add column script_id uuid references scripts (id) on delete cascade;
update scenes s set script_id = sc.id from scripts sc where sc.project_id = s.project_id;
create function scene_script() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.script_id is null then select id into new.script_id from scripts where project_id = new.project_id; end if;
  return new;
end $$;
create trigger scene_script before insert on scenes for each row execute function scene_script();
alter table scenes alter column script_id set not null;

-- ---------------------------------------------------------------------------
-- All scenes, and a description on gear
-- ---------------------------------------------------------------------------
alter table schedule_items add column description text not null default '' check (length(description) <= 500);
alter table schedule_items add column all_scenes boolean not null default false;
alter table locations add column all_scenes boolean not null default false;
alter table cast_crew_rows add column all_scenes boolean not null default false;

-- ---------------------------------------------------------------------------
-- Props: one table for the whole film, owned by Art
-- ---------------------------------------------------------------------------
create table props (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  team_id uuid not null references teams (id),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  quantity integer not null default 1 check (quantity between 1 and 9999),
  all_scenes boolean not null default false,
  notes text not null default '' check (length(notes) <= 500),
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on props (project_id);
create table prop_scenes (
  prop_id uuid not null references props (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (prop_id, scene_id)
);
create index on prop_scenes (project_id);
alter table props enable row level security;
alter table prop_scenes enable row level security;
revoke all on props, prop_scenes from anon, authenticated;
grant select, insert, update, delete on props, prop_scenes to authenticated;

create function prop_team_of(prid uuid) returns uuid
language sql stable security definer set search_path = public as $$ select team_id from props where id = prid $$;
revoke execute on function prop_team_of(uuid) from public, anon;
grant execute on function prop_team_of(uuid) to authenticated;

-- seen by Art, Direction, the owner and admins; changed by the editors of the owning department
create policy props_read on props for select to authenticated
  using (is_member(project_id) and (is_direction_member(project_id) or in_team(team_id)));
create policy props_insert on props for insert to authenticated
  with check (can_edit_section(project_id, 'props', team_id) and team_project(team_id) = project_id);
create policy props_update on props for update to authenticated
  using (can_edit_section(project_id, 'props', team_id))
  with check (can_edit_section(project_id, 'props', team_id) and team_project(team_id) = project_id);
create policy props_delete on props for delete to authenticated using (can_edit_section(project_id, 'props', team_id));
create policy propscn_read on prop_scenes for select to authenticated
  using (exists (select 1 from props p where p.id = prop_id));
create policy propscn_insert on prop_scenes for insert to authenticated
  with check (can_edit_section(project_id, 'props', prop_team_of(prop_id)) and project_id = scene_project(scene_id));
create policy propscn_delete on prop_scenes for delete to authenticated
  using (can_edit_section(project_id, 'props', prop_team_of(prop_id)));

create function guard_prop() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
  elsif new.project_id <> old.project_id then raise exception 'A prop stays in its project.'; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger guard_prop before insert or update on props for each row execute function guard_prop();

-- ---------------------------------------------------------------------------
-- The breakdown: one row per scene, plain text columns, owned by Direction
-- ---------------------------------------------------------------------------
alter table breakdown_scenes add column day_night text not null default '' check (length(day_night) <= 40);
alter table breakdown_scenes add column extras text not null default '' check (length(extras) <= 3000);
alter table breakdown_scenes add column props_text text not null default '' check (length(props_text) <= 3000);
alter table breakdown_scenes add column wardrobe text not null default '' check (length(wardrobe) <= 3000);
alter table breakdown_scenes add column hair_makeup text not null default '' check (length(hair_makeup) <= 3000);
alter table breakdown_scenes add column sound text not null default '' check (length(sound) <= 3000);
alter table breakdown_scenes add column special_effects text not null default '' check (length(special_effects) <= 3000);
alter table breakdown_scenes add column vfx text not null default '' check (length(vfx) <= 3000);

insert into breakdown_scenes (scene_id, project_id) select s.id, s.project_id from scenes s where not exists (select 1 from breakdown_scenes b where b.scene_id = s.id);
create function scene_breakdown_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into breakdown_scenes (scene_id, project_id) values (new.id, new.project_id) on conflict do nothing;
  return new;
end $$;
create trigger scene_breakdown_row after insert on scenes for each row execute function scene_breakdown_row();

-- may the caller read this scene's breakdown row? Crew all rows; cast only the scenes of their own person row
create function can_read_breakdown_scene(pid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_crew(pid) or exists (
    select 1 from cast_crew_rows r
    where r.project_id = pid and r.account_id = auth.uid()
      and (r.all_scenes or exists (select 1 from person_scenes ps where ps.person_id = r.id and ps.scene_id = sid)))
$$;
revoke execute on function can_read_breakdown_scene(uuid, uuid) from public, anon;
grant execute on function can_read_breakdown_scene(uuid, uuid) to authenticated;

drop policy bscenes_read on breakdown_scenes;
drop policy bscenes_insert on breakdown_scenes;
drop policy bscenes_update on breakdown_scenes;
create policy bscenes_read on breakdown_scenes for select to authenticated using (can_read_breakdown_scene(project_id, scene_id));
create policy bscenes_insert on breakdown_scenes for insert to authenticated
  with check (is_direction_editor(project_id) and project_id = scene_project(scene_id));
create policy bscenes_update on breakdown_scenes for update to authenticated
  using (is_direction_editor(project_id)) with check (is_direction_editor(project_id));

-- ---------------------------------------------------------------------------
-- Move the old data across
-- ---------------------------------------------------------------------------
-- 1. schedule props become Props (merged by project and lower-case name)
create temp table _p (project_id uuid, name text, qty integer, descr text, scene_id uuid) on commit drop;
insert into _p
select i.project_id, i.name, i.quantity, i.notes, s.scene_id
from schedule_items i left join schedule_item_scenes s on s.item_id = i.id where i.kind = 'prop';
insert into props (project_id, team_id, name, description, quantity)
select x.project_id,
       coalesce((select t.id from teams t where t.project_id = x.project_id and t.role_tag = 'art' limit 1),
                (select t.id from teams t where t.project_id = x.project_id and t.is_ad_team limit 1)),
       min(x.name), coalesce(max(nullif(x.descr, '')), ''), greatest(1, max(x.qty))
from _p x group by x.project_id, lower(x.name);
insert into prop_scenes (prop_id, scene_id, project_id)
select distinct p.id, x.scene_id, x.project_id
from _p x join props p on p.project_id = x.project_id and lower(p.name) = lower(x.name)
where x.scene_id is not null on conflict do nothing;
delete from schedule_items where kind = 'prop';

-- 2. breakdown elements become text in the scene's row
update breakdown_scenes b set
  props_text = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'props'), ''),
  extras = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'extras'), ''),
  wardrobe = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'wardrobe'), ''),
  hair_makeup = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'hair_makeup'), ''),
  sound = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'sound'), ''),
  special_effects = coalesce((select string_agg(i.name || case when i.quantity > 1 then ' x' || i.quantity else '' end, ', ' order by i.name) from breakdown_items i where i.scene_id = b.scene_id and i.category = 'special_effects'), '');

-- 3. breakdown equipment becomes gear of its department in the project's first block, scenes kept
create temp table _g (project_id uuid, team_id uuid, name text, qty integer, descr text, scene_id uuid) on commit drop;
insert into _g select b.project_id, b.team_id, b.name, b.quantity, b.notes, b.scene_id from breakdown_items b where b.category = 'equipment';
do $$
declare x record; sid uuid; nid uuid;
begin
  for x in select project_id, team_id, min(name) as name, greatest(1, max(qty)) as qty, coalesce(max(nullif(descr, '')), '') as descr
           from _g group by project_id, team_id, lower(name) loop
    select id into sid from schedules where project_id = x.project_id order by created_at limit 1;
    if sid is null then continue; end if;
    select id into nid from schedule_items where schedule_id = sid and kind = 'equipment' and team_id = x.team_id and lower(name) = lower(x.name);
    if nid is null then
      insert into schedule_items (project_id, schedule_id, kind, team_id, name, quantity, description)
        values (x.project_id, sid, 'equipment', x.team_id, x.name, x.qty, x.descr) returning id into nid;
    end if;
    insert into schedule_item_scenes (item_id, scene_id, project_id)
      select nid, g.scene_id, g.project_id from _g g where g.project_id = x.project_id and g.team_id = x.team_id and lower(g.name) = lower(x.name)
      on conflict do nothing;
  end loop;
end $$;

-- 4. breakdown cast items add the scene to the matching person; the rest become Acting people
do $$
declare x record; rid uuid; act uuid;
begin
  perform set_config('lineboard.system', 'on', true);
  for x in select distinct b.project_id, b.name, b.scene_id from breakdown_items b where b.category = 'cast' loop
    select id into rid from cast_crew_rows r where r.project_id = x.project_id and (lower(r.name) = lower(x.name) or lower(r.character) = lower(x.name)) limit 1;
    if rid is null then
      select id into act from teams where project_id = x.project_id and role_tag = 'acting';
      if act is null then continue; end if;
      insert into cast_crew_rows (project_id, team_id, name, role, character) values (x.project_id, act, x.name, 'Actor', x.name) returning id into rid;
    end if;
    insert into person_scenes (person_id, scene_id, project_id) values (rid, x.scene_id, x.project_id) on conflict do nothing;
  end loop;
  perform set_config('lineboard.system', 'off', true);
  raise notice 'breakdown crew items dropped: %', (select count(*) from breakdown_items where category = 'crew');
end $$;
-- The old breakdown elements stay readable for one release and can no longer be changed
revoke insert, update, delete on breakdown_items from authenticated;

-- ---------------------------------------------------------------------------
-- Call sheets know their block
-- ---------------------------------------------------------------------------
alter table call_sheets add column schedule_id uuid references schedules (id) on delete cascade;
update call_sheets c set schedule_id = d.schedule_id from shoot_days d where d.id = c.day_id;
create function call_sheet_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select schedule_id into new.schedule_id from shoot_days where id = new.day_id;
  return new;
end $$;
create trigger call_sheet_block before insert on call_sheets for each row execute function call_sheet_block();
alter table call_sheets alter column schedule_id set not null;

-- ---------------------------------------------------------------------------
-- Retrieve from block
-- ---------------------------------------------------------------------------
-- Copies the gear of an earlier block into another block, with its scenes. An All scenes tick, notes, status, supplier and
-- cost are not copied. A row the target already has (same department and name) is skipped. Heads copy their own department,
-- the owner and admins copy all. Returns how many were added and how many were skipped as duplicates.
create function retrieve_gear(from_schedule uuid, to_schedule uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid; r schedule_items; nid uuid; added integer := 0; skipped integer := 0;
begin
  select project_id into pid from schedules where id = from_schedule;
  if pid is null or pid is distinct from (select project_id from schedules where id = to_schedule) then raise exception 'Choose two blocks of the same project.'; end if;
  if from_schedule = to_schedule then raise exception 'Choose a different block to retrieve from.'; end if;
  if not is_member(pid) then raise exception 'You are not on this project.'; end if;
  for r in select * from schedule_items where schedule_id = from_schedule and kind = 'equipment'
           and (is_owner_or_admin(pid) or can_edit_section(pid, 'equipment', team_id)) loop
    if exists (select 1 from schedule_items t where t.schedule_id = to_schedule and t.kind = 'equipment' and t.team_id = r.team_id and lower(t.name) = lower(r.name)) then
      skipped := skipped + 1; continue;
    end if;
    insert into schedule_items (project_id, schedule_id, kind, team_id, name, quantity, category, description, created_by, updated_by)
      values (pid, to_schedule, 'equipment', r.team_id, r.name, r.quantity, r.category, r.description, auth.uid(), auth.uid()) returning id into nid;
    insert into schedule_item_scenes (item_id, scene_id, project_id)
      select nid, s.scene_id, s.project_id from schedule_item_scenes s where s.item_id = r.id;
    added := added + 1;
  end loop;
  return jsonb_build_object('added', added, 'skipped', skipped);
end $$;
revoke execute on function retrieve_gear(uuid, uuid) from public, anon;
grant execute on function retrieve_gear(uuid, uuid) to authenticated;
revoke execute on function guard_script(), project_script(), scene_script(), guard_prop(), scene_breakdown_row(), call_sheet_block() from public, anon, authenticated;
