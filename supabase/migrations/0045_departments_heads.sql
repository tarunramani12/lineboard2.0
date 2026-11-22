-- Departments, heads and per-department access (owner decisions 2026-11-17).
--   * A master list of departments (department_templates) with each department's roles and the role of its head. New projects copy it.
--   * A person can be in many departments and head of some. Access is per department: Read or Read, Write (member_teams.access).
--   * No person can be added to a department that has no head (the Cast department, Acting, has no head and is exempt).
--   * Heads join only by email invite; everyone else joins with a code and the head chooses Read or Read, Write.
--   * Access is requested per department (department_requests). Per-page personal grants and page access requests are removed.
--   * The last head of a department cannot be removed while other people are in it.

-- ---------------------------------------------------------------------------
-- The master list
-- ---------------------------------------------------------------------------
create table department_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 60),
  hod_role text check (hod_role is null or length(trim(hod_role)) between 1 and 120),   -- the head's role; null = the department has no head
  role_tag text,
  is_ad_team boolean not null default false,
  sort_order integer not null default 100
);
create table department_template_roles (
  template_id uuid not null references department_templates (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  sort_order integer not null default 100,
  primary key (template_id, name)
);
alter table department_templates enable row level security;
alter table department_template_roles enable row level security;
revoke all on department_templates, department_template_roles from anon, authenticated;
grant select on department_templates, department_template_roles to authenticated;
create policy dt_read on department_templates for select to authenticated using (true);
create policy dtr_read on department_template_roles for select to authenticated using (true);

insert into department_templates (name, hod_role, role_tag, is_ad_team, sort_order) values
  ('Direction', 'Director', 'direction', true, 10),
  ('Production', 'Producer', 'production', false, 20),
  ('Camera', 'Director of photography', 'camera', false, 30),
  ('Lighting and grip', 'Gaffer', null, false, 40),
  ('Sound', 'Sound recordist', 'sound', false, 50),
  ('Art', 'Art director', 'art', false, 60),
  ('Costume', 'Costume designer', null, false, 70),
  ('Makeup and hair', 'Make-up artist', null, false, 80),
  ('VFX', 'VFX supervisor', 'vfx', false, 90),
  ('Post', 'Editor', null, false, 100),
  ('Acting', null, 'acting', false, 110);

insert into department_template_roles (template_id, name, sort_order)
select d.id, r.role, r.n from (values
  ('Direction', 'Director', 1), ('Direction', 'First assistant director', 2), ('Direction', 'Second assistant director', 3), ('Direction', 'Script supervisor', 4),
  ('Production', 'Producer', 1), ('Production', 'Production manager', 2), ('Production', 'Production coordinator', 3), ('Production', 'Location manager', 4), ('Production', 'Runner', 5),
  ('Camera', 'Director of photography', 1), ('Camera', 'Camera operator', 2), ('Camera', 'First assistant camera', 3),
  ('Lighting and grip', 'Gaffer', 1), ('Lighting and grip', 'Key grip', 2),
  ('Sound', 'Sound recordist', 1), ('Sound', 'Boom operator', 2),
  ('Art', 'Art director', 1), ('Art', 'Production designer', 2), ('Art', 'Props master', 3),
  ('Costume', 'Costume designer', 1),
  ('Makeup and hair', 'Make-up artist', 1), ('Makeup and hair', 'Hair stylist', 2),
  ('VFX', 'VFX supervisor', 1),
  ('Post', 'Editor', 1),
  ('Acting', 'Actor', 1), ('Acting', 'Background actor', 2), ('Acting', 'Stand-in', 3), ('Acting', 'Stunt performer', 4), ('Acting', 'Voice actor', 5)
) as r (dept, role, n) join department_templates d on d.name = r.dept;

-- ---------------------------------------------------------------------------
-- A project's departments know their template and the role of their head
-- ---------------------------------------------------------------------------
alter table teams add column template_id uuid references department_templates (id) on delete set null;
alter table teams add column hod_role_id uuid references team_roles (id) on delete set null;

create function team_template_default() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.template_id is null then
    select id into new.template_id from department_templates where lower(name) = lower(new.name);
  end if;
  return new;
end $$;
create trigger team_template_default before insert on teams for each row execute function team_template_default();

-- When the head's role is created for a department, remember it.
create function team_role_is_head_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update teams t set hod_role_id = new.id
    from department_templates d
    where t.id = new.team_id and t.hod_role_id is null and d.id = t.template_id and lower(d.hod_role) = lower(new.name);
  return new;
end $$;
create trigger team_role_is_head_role after insert on team_roles for each row execute function team_role_is_head_role();

-- New projects copy the master list's roles (create_project calls this).
create or replace function seed_team_roles(pid uuid) returns void
language sql security definer set search_path = public as $$
  insert into team_roles (project_id, team_id, name)
  select pid, t.id, r.name
  from teams t
  join department_template_roles r on r.template_id = t.template_id
  where t.project_id = pid
  order by r.sort_order
  on conflict do nothing
$$;

-- Existing projects: tag their departments, make sure each has its head's role, remember it.
update teams t set template_id = d.id from department_templates d where lower(d.name) = lower(t.name) and t.template_id is null;
insert into team_roles (project_id, team_id, name)
select t.project_id, t.id, d.hod_role from teams t join department_templates d on d.id = t.template_id where d.hod_role is not null
on conflict do nothing;
update teams t set hod_role_id = r.id
  from department_templates d, team_roles r
  where d.id = t.template_id and r.team_id = t.id and lower(r.name) = lower(d.hod_role) and t.hod_role_id is null;

-- ---------------------------------------------------------------------------
-- Membership: a role in the department, and Read or Read, Write
-- ---------------------------------------------------------------------------
alter table member_teams add column role_id uuid references team_roles (id) on delete set null;
-- Read, Write = head, or edit access given by the head. (can_edit stays the stored switch so every rule that reads it keeps working.)
alter table member_teams add column access text generated always as (case when is_hod or can_edit then 'write' else 'read' end) stored;
update member_teams mt set role_id = t.hod_role_id from teams t where t.id = mt.team_id and mt.is_hod and mt.role_id is null;

create function enforce_department_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare tid uuid; t teams;
begin
  tid := case when tg_op = 'DELETE' then old.team_id else new.team_id end;
  select * into t from teams where id = tid;
  if tg_op = 'DELETE' then
    -- Deleting the department or the whole project removes its people with it.
    if not found or not exists (select 1 from projects where id = t.project_id) then return old; end if;
    if old.is_hod and auth.uid() is not null and t.role_tag is distinct from 'acting'
       and not exists (select 1 from member_teams h where h.team_id = old.team_id and h.is_hod and h.member_id <> old.member_id)
       and exists (select 1 from member_teams m where m.team_id = old.team_id and m.member_id <> old.member_id) then
      raise exception 'A department needs a head while other people are in it. Name another head first.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.is_hod and not new.is_hod and auth.uid() is not null and t.role_tag is distinct from 'acting'
     and not exists (select 1 from member_teams h where h.team_id = new.team_id and h.is_hod and h.member_id <> new.member_id)
     and exists (select 1 from member_teams m where m.team_id = new.team_id and m.member_id <> new.member_id) then
    raise exception 'A department needs a head while other people are in it. Name another head first.';
  end if;
  if tg_op = 'INSERT' and auth.uid() is not null and not new.is_hod and t.role_tag is distinct from 'acting'
     and not exists (select 1 from member_teams h where h.team_id = new.team_id and h.is_hod) then
    raise exception 'This department has no head yet. A head must be added first.';
  end if;
  if t.role_tag = 'acting' then
    if new.is_hod then raise exception 'The Cast department has no head.'; end if;
    new.can_edit := false;   -- cast only ever read (and only what the department can see)
  end if;
  if new.is_hod and new.role_id is null then new.role_id := t.hod_role_id; end if;
  return new;
end $$;
create trigger enforce_department_rules before insert or update or delete on member_teams for each row execute function enforce_department_rules();

-- ---------------------------------------------------------------------------
-- Personal page grants and page access requests are gone: access is per department now
-- ---------------------------------------------------------------------------
drop function request_access(uuid, section_key, access_level);
drop function withdraw_access_request(uuid);
drop function decide_access_request(uuid, boolean, access_level);
drop table access_requests;
drop table member_section_grants;
drop function can_decide_access_for(uuid, section_key);
drop function my_section_level(uuid, section_key);

create or replace function can_view_section(pid uuid, sec section_key) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or exists (
    select 1 from members m
    join member_teams mt on mt.member_id = m.id
    join team_section_access a on a.team_id = mt.team_id and a.section = sec
    where m.project_id = pid and m.account_id = auth.uid() and a.level in ('view', 'edit'))
$$;

create or replace function can_edit_section(pid uuid, sec section_key, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid) or exists (
    select 1 from members m
    join member_teams mt on mt.member_id = m.id
    join team_section_access a on a.team_id = mt.team_id and a.section = sec
    where m.project_id = pid and m.account_id = auth.uid()
      and a.level = 'edit' and (mt.is_hod or mt.can_edit)
      and (tid is null or mt.team_id = tid))
$$;

-- ---------------------------------------------------------------------------
-- Requests for a department
-- ---------------------------------------------------------------------------
create table department_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  member_id uuid not null references members (id) on delete cascade,
  team_id uuid not null references teams (id) on delete cascade,
  asked text not null default 'read' check (asked in ('read', 'write')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_by uuid references profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index department_requests_one_open on department_requests (member_id, team_id) where status = 'pending';
create index on department_requests (project_id, status);
alter table department_requests enable row level security;
revoke all on department_requests from anon, authenticated;
grant select on department_requests to authenticated;
create policy dr_read on department_requests for select to authenticated
  using (exists (select 1 from members m where m.id = member_id and m.account_id = auth.uid()) or is_owner_or_admin(project_id) or is_hod_of(team_id));

create function request_department_access(tid uuid, ask text default 'read') returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid; mid uuid; t teams; l member_teams; rid uuid;
begin
  if ask not in ('read', 'write') then raise exception 'bad_level'; end if;
  select * into t from teams where id = tid;
  if not found then raise exception 'That department does not exist.'; end if;
  pid := t.project_id;
  select id into mid from members where project_id = pid and account_id = auth.uid();
  if mid is null then raise exception 'You are not on this project.'; end if;
  if is_owner_or_admin(pid) then raise exception 'Owners and admins already see everything.'; end if;
  if t.role_tag = 'acting' then raise exception 'The Cast department cannot be requested.'; end if;
  if not exists (select 1 from member_teams h where h.team_id = tid and h.is_hod) then raise exception 'no_head'; end if;
  select * into l from member_teams where member_id = mid and team_id = tid;
  if found and (ask = 'read' or l.is_hod or l.can_edit) then raise exception 'already_has_access'; end if;
  insert into department_requests (project_id, member_id, team_id, asked) values (pid, mid, tid, ask) returning id into rid;
  return rid;
exception when unique_violation then
  update department_requests set asked = ask, created_at = now()
    where member_id = mid and team_id = tid and status = 'pending' returning id into rid;
  return rid;
end $$;

create function withdraw_department_request(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update department_requests r set status = 'withdrawn', decided_at = now()
    where r.id = rid and r.status = 'pending' and exists (select 1 from members m where m.id = r.member_id and m.account_id = auth.uid());
  if not found then raise exception 'That request is not open.'; end if;
end $$;

create function decide_department_request(rid uuid, approve boolean, give text default 'read') returns void
language plpgsql security definer set search_path = public as $$
declare r department_requests;
begin
  select * into r from department_requests where id = rid and status = 'pending' for update;
  if not found then raise exception 'That request is not open.'; end if;
  if give not in ('read', 'write') then raise exception 'bad_level'; end if;
  if not (is_owner_or_admin(r.project_id) or is_hod_of(r.team_id)) then raise exception 'Only a head of this department, the owner or an admin can decide this.'; end if;
  if approve then
    insert into member_teams (member_id, team_id, can_edit) values (r.member_id, r.team_id, give = 'write')
      on conflict (member_id, team_id) do update set can_edit = member_teams.can_edit or excluded.can_edit;
  end if;
  update department_requests set status = case when approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now() where id = rid;
end $$;

-- Every department of a project, who heads it, what the caller holds in it and any request the caller has open.
create function list_departments(pid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'is_acting', t.role_tag = 'acting', 'hod_role', hr.name,
    'heads', (select coalesce(jsonb_agg(coalesce(nullif(trim(p.display_name), ''), 'No name') order by p.display_name), '[]'::jsonb)
              from member_teams h join members hm on hm.id = h.member_id left join profiles p on p.id = hm.account_id
              where h.team_id = t.id and h.is_hod),
    'mine', (select jsonb_build_object('is_hod', l.is_hod, 'access', l.access)
             from member_teams l join members me on me.id = l.member_id where l.team_id = t.id and me.account_id = auth.uid()),
    'request', (select jsonb_build_object('id', r.id, 'asked', r.asked)
                from department_requests r join members me on me.id = r.member_id
                where r.team_id = t.id and me.account_id = auth.uid() and r.status = 'pending')
  ) order by t.name), '[]'::jsonb)
  from teams t left join team_roles hr on hr.id = t.hod_role_id
  where t.project_id = pid and is_member(pid)
$$;

-- Requests waiting for the caller to decide: heads see their own departments, the owner and admins see all.
create function list_department_requests(pid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'team_id', r.team_id, 'team_name', t.name, 'member_id', r.member_id, 'asked', r.asked, 'created_at', r.created_at,
    'name', coalesce(nullif(trim(p.display_name), ''), 'No name'),
    'has', (select l.access from member_teams l where l.member_id = r.member_id and l.team_id = r.team_id)) order by r.created_at), '[]'::jsonb)
  from department_requests r
  join teams t on t.id = r.team_id join members m on m.id = r.member_id left join profiles p on p.id = m.account_id
  where r.project_id = pid and r.status = 'pending' and (is_owner_or_admin(pid) or is_hod_of(r.team_id))
$$;

-- ---------------------------------------------------------------------------
-- Joining: heads by email, everyone else by code (the head chooses Read or Read, Write)
-- ---------------------------------------------------------------------------
create or replace function guard_invite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' or new.is_hod is distinct from old.is_hod) and not new.is_hod then
    raise exception 'Only heads of department are invited by email. Everyone else joins with a code.';
  end if;
  if new.is_hod and (tg_op = 'INSERT' or new.is_hod is distinct from old.is_hod) and not is_owner_or_admin(new.project_id) then
    raise exception 'Only an admin can invite someone as head of department.';
  end if;
  if exists (select 1 from teams where id = new.team_id and role_tag = 'acting') then
    raise exception 'The Cast department has no head.';
  end if;
  return new;
end $$;
-- Invitations for plain members that were still open can no longer be used.
update invites set expires_at = now() where accepted_at is null and not is_hod;

-- Make someone head of a department. A person already on the project becomes head at once (nothing to accept);
-- anyone else is invited by email and becomes head when they sign in with that address.
create function appoint_head(pid uuid, email_in text, tid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare mail text := lower(trim(coalesce(email_in, ''))); mid uuid;
begin
  if not is_owner_or_admin(pid) then raise exception 'Only an admin can appoint a head of department.'; end if;
  if team_project(tid) is distinct from pid then raise exception 'That department is not on this project.'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if exists (select 1 from teams where id = tid and role_tag = 'acting') then raise exception 'The Cast department has no head.'; end if;
  select m.id into mid from members m join auth.users u on u.id = m.account_id
    where m.project_id = pid and lower(u.email) = mail and u.email_confirmed_at is not null;
  if mid is not null then
    insert into member_teams (member_id, team_id, is_hod) values (mid, tid, true)
      on conflict (member_id, team_id) do update set is_hod = true;
    return 'added';
  end if;
  insert into invites (project_id, team_id, email, invited_by, is_hod) values (pid, tid, mail, auth.uid(), true)
    on conflict (team_id, email) where accepted_at is null do nothing;
  return 'invited';
end $$;

-- A department made by hand names the role of its head (except Acting).
drop function add_department(uuid, text, text);
create function add_department(pid uuid, dept_name text, tag text default null, hod_role_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; sec section_key; rid uuid; nm text := left(trim(coalesce(dept_name, '')), 60); hr text := left(trim(coalesce(hod_role_name, '')), 120);
begin
  if auth.uid() is not null and not is_owner_or_admin(pid) then raise exception 'Only the owner or an admin can add a department.'; end if;
  if nm = '' then raise exception 'Give the department a name.'; end if;
  select id into tid from teams where project_id = pid and lower(name) = lower(nm);
  if tid is not null then return tid; end if;
  if tag is distinct from 'acting' and hr = '' and not exists (select 1 from department_templates where lower(name) = lower(nm)) then
    raise exception 'Give the role of the head of this department.';
  end if;
  insert into teams (project_id, name, role_tag) values (pid, nm, tag) returning id into tid;
  foreach sec in array enum_range(null::section_key) loop
    insert into team_section_access (team_id, section, level) values (tid, sec, default_access_level(nm, sec));
  end loop;
  if hr <> '' then
    select id into rid from team_roles where project_id = pid and lower(name) = lower(hr);
    if rid is null then insert into team_roles (project_id, team_id, name) values (pid, tid, hr) returning id into rid;
    elsif (select team_id from team_roles where id = rid) <> tid then raise exception 'That role already belongs to another department.'; end if;
    update teams set hod_role_id = rid where id = tid;
  else
    perform seed_team_roles(pid);
  end if;
  return tid;
end $$;

-- The code lookup also says which departments have a head (people can only ask to join those).
create or replace function lookup_join_code(join_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c join_codes; pid uuid;
begin
  c := check_join_code(join_code);
  pid := team_project(c.team_id);
  return jsonb_build_object(
    'project_name', (select name from projects where id = pid),
    'team_id', c.team_id,
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
                'has_head', t.role_tag = 'acting' or exists (select 1 from member_teams h where h.team_id = t.id and h.is_hod)) order by t.name), '[]'::jsonb)
              from teams t where t.project_id = pid),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('team_id', r.team_id, 'name', r.name) order by r.name), '[]'::jsonb) from team_roles r where r.project_id = pid));
end $$;

create or replace function request_to_join(join_code text, team_in uuid, role_in text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare c join_codes; pid uuid; rid uuid;
begin
  c := check_join_code(join_code);
  pid := team_project(c.team_id);
  if team_in is null or team_project(team_in) is distinct from pid then raise exception 'team_not_in_project'; end if;
  if not exists (select 1 from teams where id = team_in and role_tag = 'acting')
     and not exists (select 1 from member_teams h where h.team_id = team_in and h.is_hod) then
    raise exception 'no_head';
  end if;
  role_in := left(trim(coalesce(role_in, '')), 120);
  update join_requests set team_id = team_in, role = role_in, code_id = c.id, created_at = now()
    where project_id = pid and account_id = auth.uid() and status = 'pending' returning id into rid;
  if rid is null then
    insert into join_requests (project_id, team_id, account_id, code_id, role) values (pid, team_in, auth.uid(), c.id, role_in)
      returning id into rid;
  end if;
  return rid;
end $$;

drop function decide_join_request(uuid, boolean);
create function decide_join_request(rid uuid, approve boolean, give text default 'read') returns uuid
language plpgsql security definer set search_path = public as $$
declare r join_requests; mid uuid;
begin
  select * into r from join_requests where id = rid and status = 'pending' for update;
  if not found then raise exception 'request_not_found'; end if;
  if give not in ('read', 'write') then raise exception 'bad_level'; end if;
  if not (is_owner_or_admin(r.project_id) or is_hod_of(r.team_id)) then raise exception 'not_allowed'; end if;
  if approve then
    insert into members (project_id, account_id, role, invited_by) values (r.project_id, r.account_id, 'member', auth.uid())
      on conflict (project_id, account_id) do nothing;
    select id into mid from members where project_id = r.project_id and account_id = r.account_id;
    insert into scene_access (member_id, mode) values (mid, 'none') on conflict do nothing;
    insert into member_teams (member_id, team_id, can_edit) values (mid, r.team_id, give = 'write')
      on conflict (member_id, team_id) do update set can_edit = member_teams.can_edit or excluded.can_edit;
    if r.role <> '' then
      perform set_config('lineboard.system', 'on', true);
      update cast_crew_rows set role = r.role where project_id = r.project_id and account_id = r.account_id and role = '';
      perform set_config('lineboard.system', 'off', true);
    end if;
    update join_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = rid;
  else
    update join_requests set status = 'declined', decided_by = auth.uid(), decided_at = now() where id = rid;
  end if;
  return r.project_id;
end $$;

-- ---------------------------------------------------------------------------
-- Permissions on the new functions
-- ---------------------------------------------------------------------------
revoke execute on function team_template_default(), team_role_is_head_role(), enforce_department_rules(), guard_invite() from public, anon, authenticated;
revoke execute on function seed_team_roles(uuid) from public, anon, authenticated;
revoke execute on function request_department_access(uuid, text), withdraw_department_request(uuid), decide_department_request(uuid, boolean, text),
  list_departments(uuid), list_department_requests(uuid), appoint_head(uuid, text, uuid), add_department(uuid, text, text, text),
  lookup_join_code(text), request_to_join(text, uuid, text), decide_join_request(uuid, boolean, text) from public, anon;
grant execute on function request_department_access(uuid, text), withdraw_department_request(uuid), decide_department_request(uuid, boolean, text),
  list_departments(uuid), list_department_requests(uuid), appoint_head(uuid, text, uuid), add_department(uuid, text, text, text),
  lookup_join_code(text), request_to_join(text, uuid, text), decide_join_request(uuid, boolean, text) to authenticated;
