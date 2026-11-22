-- Two owner requests (2026-11-17, night):
--   1. Every owner and admin of every project is on the Cast and crew list under the department Admin with the role Admin,
--      next to whatever rows they already have. A head's row gets the head's role from the department tables if it has none.
--   2. An email invitation names the email address, the department AND the role, all required. The role is kept on the
--      invitation and becomes the person's role in the department (and on the Cast and crew list) when they sign in.

-- ---------------------------------------------------------------------------
-- 1. Admins are on the Cast and crew list: department Admin, role Admin (owner decision)
--    Every owner and admin of every project gets a row in a department called Admin with the role Admin, in addition to
--    whatever rows they already have. A head's row also gets the head's role from the department tables when its role is empty.
-- ---------------------------------------------------------------------------
alter table teams drop constraint if exists teams_role_tag_check;
alter table teams add constraint teams_role_tag_check
  check (role_tag in ('production', 'camera', 'direction', 'art', 'vfx', 'sound', 'acting', 'admin'));

insert into department_templates (name, hod_role, role_tag, is_ad_team, sort_order) values ('Admin', null, 'admin', false, 5);
insert into department_template_roles (template_id, name, sort_order)
select d.id, 'Admin', 1 from department_templates d where d.name = 'Admin';

-- the Admin department exists in every project (a department already called Admin is kept and tagged)
do $$
declare p record; tid uuid;
begin
  for p in select id from projects loop
    select id into tid from teams where project_id = p.id and lower(name) = 'admin';
    if tid is null then perform add_department(p.id, 'Admin', 'admin', null);
    else update teams set role_tag = 'admin' where id = tid and role_tag is null; end if;
    perform seed_team_roles(p.id);
  end loop;
end $$;

-- A person who administers a project is listed under Admin with the role Admin.
create function ensure_admin_row(mid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members; tid uuid; mail text; nm text; rid uuid;
begin
  select * into m from members where id = mid;
  if not found or m.account_id is null or m.role not in ('owner', 'admin') then return; end if;
  select id into tid from teams where project_id = m.project_id and role_tag = 'admin';
  if tid is null then return; end if;
  if exists (select 1 from cast_crew_rows where project_id = m.project_id and account_id = m.account_id and team_id = tid) then return; end if;
  select lower(email) into mail from auth.users where id = m.account_id;
  select coalesce(nullif(trim(display_name), ''), split_part(coalesce(mail, ''), '@', 1)) into nm from profiles where id = m.account_id;
  perform set_config('lineboard.system', 'on', true);
  insert into cast_crew_rows (project_id, team_id, name, role, account_id, from_account, created_by, updated_by)
    values (m.project_id, tid, coalesce(nm, ''), 'Admin', m.account_id, true, auth.uid(), auth.uid()) returning id into rid;
  if mail is not null and mail ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into cast_crew_contacts (row_id, project_id, email) values (rid, m.project_id, mail);
  end if;
  perform set_config('lineboard.system', 'off', true);
end $$;

create function member_admin_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('owner', 'admin') then
    perform ensure_admin_row(new.id);
  elsif tg_op = 'UPDATE' and old.role in ('owner', 'admin') and new.account_id is not null then
    -- no longer an admin: the Admin row goes, every other row stays
    perform set_config('lineboard.system', 'on', true);
    delete from cast_crew_rows r using teams t where t.id = r.team_id and t.role_tag = 'admin' and r.project_id = new.project_id and r.account_id = new.account_id;
    perform set_config('lineboard.system', 'off', true);
  end if;
  return new;
end $$;
create trigger member_admin_row after insert or update of role on members for each row execute function member_admin_row();

-- every owner and admin that exists now
do $$
declare x record;
begin
  for x in select id from members where role in ('owner', 'admin') and account_id is not null loop perform ensure_admin_row(x.id); end loop;
end $$;

-- A department member's row: a row in any department other than Admin counts (an admin who also heads Camera has both).
create or replace function add_member_to_cast_crew(mid uuid, tid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members; mail text; nm text; rid uuid; rname text;
begin
  select * into m from members where id = mid;
  if not found or m.account_id is null then return; end if;
  if exists (select 1 from cast_crew_rows r join teams t on t.id = r.team_id
             where r.project_id = m.project_id and r.account_id = m.account_id and t.role_tag is distinct from 'admin') then return; end if;
  if exists (select 1 from teams where id = tid and role_tag = 'admin') then return; end if;
  select lower(email) into mail from auth.users where id = m.account_id;
  select coalesce(nullif(trim(display_name), ''), split_part(coalesce(mail, ''), '@', 1)) into nm from profiles where id = m.account_id;
  select r.name into rname from member_teams mt join team_roles r on r.id = mt.role_id where mt.member_id = mid and mt.team_id = tid;
  perform set_config('lineboard.system', 'on', true);
  insert into cast_crew_rows (project_id, team_id, name, role, account_id, from_account, created_by, updated_by)
    values (m.project_id, tid, coalesce(nm, ''), coalesce(rname, ''), m.account_id, true, auth.uid(), auth.uid())
    returning id into rid;
  if mail is not null and mail ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into cast_crew_contacts (row_id, project_id, email) values (rid, m.project_id, mail);
  end if;
  perform set_config('lineboard.system', 'off', true);
end $$;

-- A head's row carries the head's role from the department tables when it has no role yet (a role already there stays).
create function fill_head_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare acct uuid; pid uuid; rname text;
begin
  if not new.is_hod then return new; end if;
  select m.account_id, m.project_id into acct, pid from members m where m.id = new.member_id;
  if acct is null then return new; end if;
  select r.name into rname from team_roles r where r.id = coalesce(new.role_id, (select hod_role_id from teams where id = new.team_id));
  if rname is null then return new; end if;
  perform set_config('lineboard.system', 'on', true);
  update cast_crew_rows set role = rname where project_id = pid and account_id = acct and team_id = new.team_id and role = '';
  perform set_config('lineboard.system', 'off', true);
  return new;
end $$;
create trigger fill_head_role after insert or update of is_hod, role_id on member_teams for each row execute function fill_head_role();

-- people who already head a department: fill an empty role (nothing that already has a role changes)
do $$
declare x record;
begin
  perform set_config('lineboard.system', 'on', true);
  for x in select m.project_id, m.account_id, mt.team_id, r.name as rname
           from member_teams mt join members m on m.id = mt.member_id join team_roles r on r.id = coalesce(mt.role_id, (select hod_role_id from teams where id = mt.team_id))
           where mt.is_hod and m.account_id is not null loop
    update cast_crew_rows set role = x.rname where project_id = x.project_id and account_id = x.account_id and team_id = x.team_id and role = '';
  end loop;
  perform set_config('lineboard.system', 'off', true);
end $$;

-- The Admin department is not a place to join, ask for or head.
create or replace function list_departments(pid uuid) returns jsonb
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
  where t.project_id = pid and is_member(pid) and t.role_tag is distinct from 'admin'
$$;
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
              from teams t where t.project_id = pid and t.role_tag is distinct from 'admin'),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('team_id', r.team_id, 'name', r.name) order by r.name), '[]'::jsonb) from team_roles r where r.project_id = pid));
end $$;
-- nobody is added to the Admin department as a member or head
create or replace function enforce_department_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare tid uuid; t teams;
begin
  tid := case when tg_op = 'DELETE' then old.team_id else new.team_id end;
  select * into t from teams where id = tid;
  if tg_op = 'DELETE' then
    if not found or not exists (select 1 from projects where id = t.project_id) then return old; end if;
    if old.is_hod and auth.uid() is not null and t.role_tag is distinct from 'acting'
       and not exists (select 1 from member_teams h where h.team_id = old.team_id and h.is_hod and h.member_id <> old.member_id)
       and exists (select 1 from member_teams m where m.team_id = old.team_id and m.member_id <> old.member_id) then
      raise exception 'A department needs a head while other people are in it. Name another head first.';
    end if;
    return old;
  end if;
  if t.role_tag = 'admin' then raise exception 'The Admin department lists the project admins. People are not added to it.'; end if;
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
    new.can_edit := false;
  end if;
  if new.is_hod and new.role_id is null then new.role_id := t.hod_role_id; end if;
  return new;
end $$;

-- new projects: the 0046 version with the Admin department, and the owner listed as Admin
create or replace function create_project(project_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; mid uuid; tid uuid; sid uuid; dept text; sec section_key; restricted boolean; pc project_creators;
  depts text[] := array['Admin', 'Direction', 'Production', 'Camera', 'Lighting and grip', 'Sound',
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
  perform set_config('lineboard.aspect', 'on', true);
  foreach dept in array depts loop
    insert into teams (project_id, name, is_ad_team, role_tag) values (pid, dept, dept = 'Direction',
      case dept when 'Admin' then 'admin' when 'Direction' then 'direction' when 'Production' then 'production' when 'Camera' then 'camera' when 'Sound' then 'sound'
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
  -- the owner becomes a member after the departments exist, so the member trigger can list them under Admin
  insert into members (project_id, account_id, role) values (pid, auth.uid(), 'owner') returning id into mid;
  insert into scene_access (member_id, mode) values (mid, 'all');
  insert into script_versions (project_id, version_no, note) values (pid, 1, 'First draft');
  return pid;
end $$;
revoke execute on function create_project(text) from public, anon;
grant execute on function create_project(text) to authenticated;
revoke execute on function ensure_admin_row(uuid), member_admin_row(), fill_head_role(), enforce_department_rules(), add_member_to_cast_crew(uuid, uuid) from public, anon, authenticated;
revoke execute on function list_departments(uuid), lookup_join_code(text) from public, anon;
grant execute on function list_departments(uuid), lookup_join_code(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. An email invitation needs the department and the role
-- ---------------------------------------------------------------------------
alter table invites add column role_id uuid references team_roles (id) on delete set null;

drop function appoint_head(uuid, text, uuid);
create function appoint_head(pid uuid, email_in text, tid uuid, role_in text) returns text
language plpgsql security definer set search_path = public as $$
declare mail text := lower(trim(coalesce(email_in, ''))); rn text := left(trim(coalesce(role_in, '')), 120); mid uuid; rid uuid;
begin
  if not is_owner_or_admin(pid) then raise exception 'Only an admin can invite someone by email.'; end if;
  if mail = '' or tid is null or rn = '' then raise exception 'Give the email address, the department and the role.'; end if;
  if team_project(tid) is distinct from pid then raise exception 'That department is not on this project.'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if exists (select 1 from teams where id = tid and role_tag = 'acting') then raise exception 'The Cast department has no head.'; end if;
  if exists (select 1 from teams where id = tid and role_tag = 'admin') then raise exception 'The Admin department lists the project admins. Choose another department.'; end if;
  -- the role: one of the department's roles, or a new one made here
  select id into rid from team_roles where project_id = pid and lower(name) = lower(rn);
  if rid is null then insert into team_roles (project_id, team_id, name) values (pid, tid, rn) returning id into rid;
  elsif (select team_id from team_roles where id = rid) <> tid then raise exception 'That role already belongs to another department.'; end if;
  select m.id into mid from members m join auth.users u on u.id = m.account_id
    where m.project_id = pid and lower(u.email) = mail and u.email_confirmed_at is not null;
  if mid is not null then
    insert into member_teams (member_id, team_id, is_hod, role_id) values (mid, tid, true, rid)
      on conflict (member_id, team_id) do update set is_hod = true, role_id = excluded.role_id;
    return 'added';
  end if;
  insert into invites (project_id, team_id, email, invited_by, is_hod, role_id) values (pid, tid, mail, auth.uid(), true, rid)
    on conflict (team_id, email) where accepted_at is null do update set role_id = excluded.role_id;
  return 'invited';
end $$;
revoke execute on function appoint_head(uuid, text, uuid, text) from public, anon;
grant execute on function appoint_head(uuid, text, uuid, text) to authenticated;

-- signing in with the invited address: the membership carries the role named on the invitation
create or replace function accept_pending_invites() returns setof uuid
language plpgsql security definer set search_path = public as $$
declare inv invites; mail text; mid uuid;
begin
  select lower(email) into mail from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  if mail is null then return; end if;
  for inv in select * from invites
      where email = mail and accepted_at is null and expires_at > now() loop
    insert into members (project_id, account_id, role, invited_by)
      values (inv.project_id, auth.uid(), 'member', inv.invited_by)
      on conflict (project_id, account_id) do nothing;
    select id into mid from members where project_id = inv.project_id and account_id = auth.uid();
    perform set_config('lineboard.invite', case when inv.is_hod then 'on' else 'off' end, true);
    insert into member_teams (member_id, team_id, is_hod, role_id) values (mid, inv.team_id, inv.is_hod, inv.role_id)
      on conflict (member_id, team_id) do update set is_hod = member_teams.is_hod or excluded.is_hod, role_id = coalesce(excluded.role_id, member_teams.role_id);
    perform set_config('lineboard.invite', 'off', true);
    insert into scene_access (member_id, mode) values (mid, 'none') on conflict do nothing;
    update invites set accepted_at = now() where id = inv.id;
    return next inv.project_id;
  end loop;
end $$;
revoke execute on function accept_pending_invites() from public, anon;
grant execute on function accept_pending_invites() to authenticated;
