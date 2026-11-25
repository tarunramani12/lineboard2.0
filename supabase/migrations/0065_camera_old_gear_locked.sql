-- The Camera team has its own gear checklist (0064), so it no longer sees or edits the old Gear page. The owner and admins still see
-- everything. Lighting and grip keeps the old Gear page for now. Over time the old shared gear tables will go away, department by department.
-- Safe to run once on top of 0064 (a second run changes nothing).

-- existing Camera teams
update team_section_access set level = 'none'
  where section = 'equipment' and team_id in (select id from teams where role_tag = 'camera');

-- new projects: the same default (the 0064 function plus one line)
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
    when sec = 'equipment' and dept = 'Camera' then 'none'::access_level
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
