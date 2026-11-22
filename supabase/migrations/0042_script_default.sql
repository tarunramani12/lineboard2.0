-- create_project: the 0040 version plus one default: in a new project the Direction team can edit the Script.
-- With the owner and admins this makes the director (head of the Direction team) the only other person who can change the script.
-- Other teams stay at none. Existing projects are not changed.
create or replace function create_project(project_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; mid uuid; tid uuid; dept text; sec section_key; restricted boolean; pc project_creators;
  depts text[] := array['Direction', 'Production', 'Camera', 'Lighting and grip', 'Sound',
    'Art', 'Costume', 'Makeup and hair', 'VFX', 'Post'];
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
      case dept when 'Direction' then 'direction' when 'Production' then 'production' when 'Camera' then 'camera' when 'Sound' then 'sound' when 'Art' then 'art' when 'VFX' then 'vfx' else null end)
      returning id into tid;
    if dept = 'Camera' then update projects set bible_format_team = tid where id = pid; end if;
    if dept = 'Direction' then update projects set bible_mood_team = tid where id = pid; end if;
    foreach sec in array enum_range(null::section_key) loop
      insert into team_section_access (team_id, section, level) values (tid, sec,
        case when sec = 'script' and dept = 'Direction' then 'edit'::access_level
             when sec = 'bible' and dept in ('Direction', 'Camera') then 'edit'::access_level
             when sec = 'bible' then 'view'::access_level
             when sec = 'equipment' then 'edit'::access_level
             when sec = 'locations' and dept in ('Direction', 'Production') then 'edit'::access_level
             when sec = 'locations' then 'view'::access_level
             when sec in ('schedule', 'call_sheets') and dept in ('Direction', 'Production') then 'edit'::access_level
             when sec in ('schedule', 'call_sheets') then 'view'::access_level
             when sec = 'cast_crew' and dept in ('Direction', 'Production') then 'view'::access_level
             else 'none'::access_level end);
    end loop;
  end loop;
  insert into scene_access (member_id, mode) values (mid, 'all');
  insert into script_versions (project_id, version_no, note) values (pid, 1, 'First draft');
  return pid;
end $$;
revoke execute on function create_project(text) from public, anon;
grant execute on function create_project(text) to authenticated;
