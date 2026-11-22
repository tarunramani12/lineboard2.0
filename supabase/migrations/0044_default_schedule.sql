-- A first schedule for every project (owner request 2026-11-17).
--   * A new project gets a schedule called Block 01 with no dates and no shoot days, so the props and equipment teams can start
--     their lists at once (each schedule has its own prop list and equipment list).
--   * A schedule may now have no dates (both empty, or both set). Dates and days are added later in Schedule.
--   * It is created locked: the people who are not allowed to see draft schedules (0031) can then see it, and locking does not
--     stop prop and equipment lists. An editor unlocks it to give it dates and plan days.
--   * Projects that have no schedule yet get one now.

alter table schedules alter column start_date drop not null;
alter table schedules alter column end_date drop not null;
alter table schedules add constraint schedules_dates_together check ((start_date is null) = (end_date is null));

do $$
declare p record; sid uuid;
begin
  for p in select id from projects where not exists (select 1 from schedules s where s.project_id = projects.id) loop
    insert into schedules (project_id, name) values (p.id, 'Block 01') returning id into sid;
    update schedules set locked = true where id = sid;
  end loop;
end $$;

-- New projects: the 0043 version plus the first schedule.
create or replace function create_project(project_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid; mid uuid; tid uuid; sid uuid; dept text; sec section_key; restricted boolean; pc project_creators;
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
  -- One schedule to start with, so the props and equipment teams can work at once. It has no dates and no days. It is locked
  -- because ordinary teams see only locked schedules; an editor unlocks it to plan days (see 0031).
  insert into schedules (project_id, name) values (pid, 'Block 01') returning id into sid;
  update schedules set locked = true where id = sid;
  insert into scene_access (member_id, mode) values (mid, 'all');
  insert into script_versions (project_id, version_no, note) values (pid, 1, 'First draft');
  return pid;
end $$;

revoke execute on function create_project(text) from public, anon;
grant execute on function create_project(text) to authenticated;
