-- People and departments (owner request 2026-11-17).
--   * Cast and crew is one list of people. A person has a name, a department, a role, scenes and (privately) phone and email.
--   * A department is a team. The ready-made teams are the departments and each has its roles (team_roles). The Acting team (role tag
--     'acting') is the cast: everyone in Acting is cast, everyone else is crew. There is no "kind" any more.
--   * Choosing a role gives the person that role's department (trigger). Characters are kept in "character" for people in Acting.
--   * A person has a list of scenes (person_scenes). Detect cast fills them for the people it adds.
--   * Call times leave the person and live on the call sheet draft, per person (call_sheet_drafts.call_times).
--   * A person who joins is attached to an existing person with the same verified email (0014 already does that), else added.
-- Existing data is moved: cast rows go to the Acting team (character = old role, role = Actor), the free-text department becomes
-- a team, roles in use become team roles, call times move to the call sheet drafts.

-- ---------------------------------------------------------------------------
-- Acting is a tagged team
-- ---------------------------------------------------------------------------
alter table teams drop constraint if exists teams_role_tag_check;
alter table teams add constraint teams_role_tag_check
  check (role_tag in ('production', 'camera', 'direction', 'art', 'vfx', 'sound', 'acting'));

-- The access a new team gets for each section (the defaults of create_project, in one place).
create function default_access_level(dept text, sec section_key) returns access_level
language sql immutable set search_path = public as $$
  select case
    when sec = 'script' and dept = 'Direction' then 'edit'::access_level
    when sec = 'bible' and dept in ('Direction', 'Camera') then 'edit'::access_level
    when sec = 'bible' then 'view'::access_level
    when sec = 'equipment' then 'edit'::access_level
    when sec = 'locations' and dept in ('Direction', 'Production') then 'edit'::access_level
    when sec = 'locations' then 'view'::access_level
    when sec in ('schedule', 'call_sheets') and dept in ('Direction', 'Production') then 'edit'::access_level
    when sec in ('schedule', 'call_sheets') then 'view'::access_level
    when sec = 'cast_crew' and dept in ('Direction', 'Production') then 'view'::access_level
    else 'none'::access_level end
$$;

-- Add a department (a team with its section access). Returns the existing one when the name is already there.
create function add_department(pid uuid, dept_name text, tag text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; sec section_key; nm text := left(trim(coalesce(dept_name, '')), 60);
begin
  if auth.uid() is not null and not is_owner_or_admin(pid) then raise exception 'Only the owner or an admin can add a department.'; end if;
  if nm = '' then raise exception 'Give the department a name.'; end if;
  select id into tid from teams where project_id = pid and lower(name) = lower(nm);
  if tid is not null then return tid; end if;
  insert into teams (project_id, name, role_tag) values (pid, nm, tag) returning id into tid;
  foreach sec in array enum_range(null::section_key) loop
    insert into team_section_access (team_id, section, level) values (tid, sec, default_access_level(nm, sec));
  end loop;
  return tid;
end $$;

-- Every project gets an Acting team (an existing team of that name is tagged).
do $$
declare p record; tid uuid;
begin
  for p in select id from projects loop
    select id into tid from teams where project_id = p.id and lower(name) = 'acting';
    if tid is null then perform add_department(p.id, 'Acting', 'acting');
    else update teams set role_tag = 'acting' where id = tid and role_tag is null; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Roles of a department
-- ---------------------------------------------------------------------------
create table team_roles (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  team_id uuid not null references teams (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create unique index team_roles_unique on team_roles (project_id, lower(name));
create index on team_roles (team_id);

alter table team_roles enable row level security;
revoke all on team_roles from anon, authenticated;
grant select, insert, update, delete on team_roles to authenticated;
create policy team_roles_read on team_roles for select to authenticated using (is_member(project_id));
create policy team_roles_insert on team_roles for insert to authenticated
  with check (team_project(team_id) = project_id and (is_owner_or_admin(project_id) or can_edit_section(project_id, 'cast_crew', team_id)));
create policy team_roles_update on team_roles for update to authenticated
  using (is_owner_or_admin(project_id) or can_edit_section(project_id, 'cast_crew', team_id))
  with check (team_project(team_id) = project_id and (is_owner_or_admin(project_id) or can_edit_section(project_id, 'cast_crew', team_id)));
create policy team_roles_delete on team_roles for delete to authenticated
  using (is_owner_or_admin(project_id) or can_edit_section(project_id, 'cast_crew', team_id));

-- The ready-made roles of the ready-made departments.
create function seed_team_roles(pid uuid) returns void
language sql security definer set search_path = public as $$
  insert into team_roles (project_id, team_id, name)
  select pid, t.id, r.role
  from (values
    ('Direction', 'Director'), ('Direction', 'First assistant director'), ('Direction', 'Second assistant director'), ('Direction', 'Script supervisor'),
    ('Production', 'Producer'), ('Production', 'Production manager'), ('Production', 'Production coordinator'), ('Production', 'Location manager'), ('Production', 'Runner'),
    ('Camera', 'Director of photography'), ('Camera', 'Camera operator'), ('Camera', 'First assistant camera'),
    ('Lighting and grip', 'Gaffer'), ('Lighting and grip', 'Key grip'),
    ('Sound', 'Sound recordist'), ('Sound', 'Boom operator'),
    ('Art', 'Production designer'), ('Art', 'Art director'), ('Art', 'Props master'),
    ('Costume', 'Costume designer'),
    ('Makeup and hair', 'Make-up artist'), ('Makeup and hair', 'Hair stylist'),
    ('VFX', 'VFX supervisor'),
    ('Post', 'Editor'),
    ('Acting', 'Actor'), ('Acting', 'Background actor'), ('Acting', 'Stand-in'), ('Acting', 'Stunt performer'), ('Acting', 'Voice actor')
  ) as r (dept, role)
  join teams t on t.project_id = pid and lower(t.name) = lower(r.dept)
  on conflict do nothing
$$;
select seed_team_roles(id) from projects;

-- ---------------------------------------------------------------------------
-- The person table: character, scenes, no kind, no free-text department, no call times
-- ---------------------------------------------------------------------------
alter table cast_crew_rows add column character text not null default '' check (length(character) <= 120);
select set_config('lineboard.system', 'on', false);

-- Cast rows go to the Acting team: the old role (the character) becomes the character, the role is Actor.
update cast_crew_rows r set
  team_id = (select t.id from teams t where t.project_id = r.project_id and t.role_tag = 'acting'),
  character = r.role, role = 'Actor'
where r.kind = 'cast';

-- A crew row's free-text department becomes its team (a team is created for a name no team has).
do $$
declare x record; tid uuid;
begin
  for x in select distinct project_id, department from cast_crew_rows where kind = 'crew' and trim(department) <> '' loop
    tid := add_department(x.project_id, x.department);
    update cast_crew_rows set team_id = tid where project_id = x.project_id and kind = 'crew' and department = x.department;
  end loop;
end $$;

-- Roles already used on crew rows become roles of the row's department; rows with a role follow that role's department.
insert into team_roles (project_id, team_id, name)
select distinct on (r.project_id, lower(r.role)) r.project_id, r.team_id, r.role
from cast_crew_rows r join teams t on t.id = r.team_id and t.role_tag is distinct from 'acting'
where trim(r.role) <> ''
order by r.project_id, lower(r.role), r.created_at
on conflict do nothing;
update cast_crew_rows r set team_id = tr.team_id, role = tr.name
from team_roles tr
where tr.project_id = r.project_id and lower(tr.name) = lower(r.role) and (r.team_id <> tr.team_id or r.role <> tr.name);

-- Call times move to the call sheet drafts (person id to call and make-up time).
alter table call_sheet_drafts add column call_times jsonb not null default '{}';
update call_sheet_drafts d set call_times = coalesce((
  select jsonb_object_agg(r.id::text, jsonb_build_object('call', r.call_time, 'makeup', r.makeup_time))
  from cast_crew_rows r where r.project_id = d.project_id and (r.call_time <> '' or r.makeup_time <> '')), '{}'::jsonb);

select set_config('lineboard.system', 'off', false);

-- Functions that still read the old columns (detect_cast, add_member_to_cast_crew) are replaced below. Then the old columns go.
alter table cast_crew_rows drop column kind;
alter table cast_crew_rows drop column department;
alter table cast_crew_rows drop column call_time;
alter table cast_crew_rows drop column makeup_time;
drop type crew_kind;

-- ---------------------------------------------------------------------------
-- A role gives its department
-- ---------------------------------------------------------------------------
create function sync_person_department() returns trigger
language plpgsql security definer set search_path = public as $$
declare tid uuid; rn text;
begin
  if trim(new.role) <> '' then
    select tr.team_id, tr.name into tid, rn from team_roles tr
      where tr.project_id = new.project_id and lower(tr.name) = lower(trim(new.role));
    if tid is not null then new.team_id := tid; new.role := rn; end if;
  end if;
  return new;
end $$;
create trigger sync_person_department before insert or update of role, team_id on cast_crew_rows
  for each row execute function sync_person_department();

-- A person moves to another department when the caller may edit that department (it used to be the owner and admins only).
create or replace function guard_cast_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if system_switch_on() then if tg_op = 'DELETE' then return old; end if; return new; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    if new.auto then raise exception 'Use Detect cast to add cast from the script.'; end if;
  else
    if new.id <> old.id or new.project_id <> old.project_id or new.created_by is distinct from old.created_by
       or new.created_at <> old.created_at or new.auto <> old.auto then
      raise exception 'A row''s project never changes.';
    end if;
    if new.team_id <> old.team_id and not can_edit_section(old.project_id, 'cast_crew', new.team_id) then
      raise exception 'You cannot move a person to a department you do not edit.';
    end if;
  end if;
  if new.account_id is not null then
    if not exists (select 1 from members where project_id = new.project_id and account_id = new.account_id) then
      raise exception 'That person is not on this project.';
    end if;
    new.from_account := true;
  end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;

-- A role in use cannot be removed. Renaming or moving a role takes the people who hold it along.
create function guard_team_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    -- Deleting the department or the whole project takes its roles with it.
    if not exists (select 1 from teams where id = old.team_id) or not exists (select 1 from projects where id = old.project_id) then return old; end if;
    if exists (select 1 from cast_crew_rows where project_id = old.project_id and lower(role) = lower(old.name)) then
      raise exception 'People still have this role. Change their role first.';
    end if;
    return old;
  end if;
  if new.project_id <> old.project_id then raise exception 'A role stays in its project.'; end if;
  if new.name <> old.name or new.team_id <> old.team_id then
    perform set_config('lineboard.system', 'on', true);
    update cast_crew_rows set role = new.name, team_id = new.team_id
      where project_id = old.project_id and lower(role) = lower(old.name);
    perform set_config('lineboard.system', 'off', true);
  end if;
  return new;
end $$;
create trigger guard_team_role before update or delete on team_roles for each row execute function guard_team_role();

-- ---------------------------------------------------------------------------
-- Scenes of a person
-- ---------------------------------------------------------------------------
create function cast_row_project(rid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select project_id from cast_crew_rows where id = rid
$$;

create table person_scenes (
  person_id uuid not null references cast_crew_rows (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  primary key (person_id, scene_id)
);
create index on person_scenes (project_id);
create index on person_scenes (scene_id);

alter table person_scenes enable row level security;
revoke all on person_scenes from anon, authenticated;
grant select, insert, delete on person_scenes to authenticated;
create policy person_scenes_read on person_scenes for select to authenticated
  using (can_view_section(project_id, 'cast_crew')
    or exists (select 1 from cast_crew_rows r where r.id = person_scenes.person_id and r.account_id = auth.uid()));
create policy person_scenes_insert on person_scenes for insert to authenticated
  with check (cast_row_project(person_id) = project_id and scene_project(scene_id) = project_id
    and can_edit_section(project_id, 'cast_crew', cast_row_team(person_id)));
create policy person_scenes_delete on person_scenes for delete to authenticated
  using (can_edit_section(project_id, 'cast_crew', cast_row_team(person_id)));

-- The name on a character cue: no "(V.O.)", single spaces, tidy capitals.
create function cue_name(t text) returns text
language sql immutable set search_path = public as $$
  select initcap(lower(btrim(regexp_replace(regexp_replace(coalesce(t, ''), '\(.*?\)', '', 'g'), '\s+', ' ', 'g'))))
$$;

drop function detect_cast(uuid, uuid);
-- Detect cast: add a person in Acting for every speaking character in the active scenes that has none yet, with the scenes
-- the character speaks in. People who already exist keep their scenes as they are.
create function detect_cast(pid uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare cnt integer; acting uuid;
begin
  select id into acting from teams where project_id = pid and role_tag = 'acting';
  if acting is null or not can_edit_section(pid, 'cast_crew', acting) then
    raise exception 'You cannot add to Cast and crew for that team.';
  end if;
  perform set_config('lineboard.system', 'on', true);
  with cues as (
    select s.id as scene_id, cue_name(e ->> 'text') as nm
    from scenes s join scene_text t on t.scene_id = s.id
    cross join lateral jsonb_array_elements(t.elements) e
    where s.project_id = pid and s.status = 'active' and e ->> 'kind' = 'character' and cue_name(e ->> 'text') <> ''
  ), made as (
    insert into cast_crew_rows (project_id, team_id, role, character, auto, created_by, updated_by)
    select pid, acting, 'Actor', d.nm, true, auth.uid(), auth.uid() from (select distinct nm from cues) d
    where not exists (select 1 from cast_crew_rows r where r.project_id = pid and r.team_id = acting and lower(r.character) = lower(d.nm))
    returning id, character
  ), linked as (
    insert into person_scenes (person_id, scene_id, project_id)
    select m.id, c.scene_id, pid from made m join cues c on lower(c.nm) = lower(m.character)
    on conflict do nothing returning 1
  ) select count(*) into cnt from made;
  perform set_config('lineboard.system', 'off', true);
  return cnt;
end $$;

-- Add the scenes a character speaks in to a person (the "Fill from the script" button). Returns how many were added.
create function person_scenes_from_script(person uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare r cast_crew_rows; cnt integer;
begin
  select * into r from cast_crew_rows where id = person;
  if not found or not can_edit_section(r.project_id, 'cast_crew', r.team_id) then
    raise exception 'You cannot change this person.';
  end if;
  if trim(r.character) = '' then return 0; end if;
  with ins as (
    insert into person_scenes (person_id, scene_id, project_id)
    select r.id, s.id, r.project_id
    from scenes s join scene_text t on t.scene_id = s.id
    cross join lateral jsonb_array_elements(t.elements) e
    where s.project_id = r.project_id and s.status = 'active' and e ->> 'kind' = 'character'
      and lower(cue_name(e ->> 'text')) = lower(trim(r.character))
    group by s.id
    on conflict do nothing returning 1
  ) select count(*) into cnt from ins;
  return cnt;
end $$;

-- ---------------------------------------------------------------------------
-- Joining: the person is added (or the existing one with the same email is attached by 0014's triggers)
-- ---------------------------------------------------------------------------
create or replace function add_member_to_cast_crew(mid uuid, tid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members; mail text; nm text; rid uuid;
begin
  select * into m from members where id = mid;
  if not found or m.account_id is null or m.role = 'owner' then return; end if;
  if exists (select 1 from cast_crew_rows where project_id = m.project_id and account_id = m.account_id) then return; end if;
  select lower(email) into mail from auth.users where id = m.account_id;
  select coalesce(nullif(trim(display_name), ''), split_part(coalesce(mail, ''), '@', 1)) into nm from profiles where id = m.account_id;
  perform set_config('lineboard.system', 'on', true);
  insert into cast_crew_rows (project_id, team_id, name, account_id, from_account, created_by, updated_by)
    values (m.project_id, tid, coalesce(nm, ''), m.account_id, true, auth.uid(), auth.uid())
    returning id into rid;
  if mail is not null and mail ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into cast_crew_contacts (row_id, project_id, email) values (rid, m.project_id, mail);
  end if;
  perform set_config('lineboard.system', 'off', true);
end $$;

-- What a person sees after entering a code: the project, the departments to choose from and each department's roles.
create or replace function lookup_join_code(join_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c join_codes; pid uuid;
begin
  c := check_join_code(join_code);
  pid := team_project(c.team_id);
  return jsonb_build_object(
    'project_name', (select name from projects where id = pid),
    'team_id', c.team_id,
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name), '[]'::jsonb) from teams t where t.project_id = pid),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('team_id', r.team_id, 'name', r.name) order by r.name), '[]'::jsonb) from team_roles r where r.project_id = pid));
end $$;

-- ---------------------------------------------------------------------------
-- New projects: the 0042 version plus the Acting team and the ready-made roles
-- ---------------------------------------------------------------------------
create or replace function create_project(project_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; mid uuid; tid uuid; dept text; sec section_key; restricted boolean; pc project_creators;
  depts text[] := array['Direction', 'Production', 'Camera', 'Lighting and grip', 'Sound',
    'Art', 'Costume', 'Makeup and hair', 'VFX', 'Post', 'Acting'];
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
  insert into scene_access (member_id, mode) values (mid, 'all');
  insert into script_versions (project_id, version_no, note) values (pid, 1, 'First draft');
  return pid;
end $$;

revoke execute on function create_project(text) from public, anon;
grant execute on function create_project(text) to authenticated;
revoke execute on function default_access_level(text, section_key), seed_team_roles(uuid), sync_person_department(), guard_team_role(),
  cast_row_project(uuid), cue_name(text) from public, anon, authenticated;
revoke execute on function add_department(uuid, text, text), detect_cast(uuid), person_scenes_from_script(uuid) from public, anon;
grant execute on function add_department(uuid, text, text), detect_cast(uuid), person_scenes_from_script(uuid) to authenticated;
-- Policies call these helpers as the signed-in user.
grant execute on function cast_row_project(uuid) to authenticated;
