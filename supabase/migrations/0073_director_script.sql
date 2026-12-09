-- The Direction team owns the script. Whatever the team's Script level says:
--   * every member of the Direction team can read the whole script;
--   * the head of Direction (the director) and anyone the head gave Read, Write
--     (member_teams.can_edit) can edit it.
-- The director decides who in the team reads or writes through the department access card.

create or replace function is_direction_member(pid uuid, write_only boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members m
    join member_teams mt on mt.member_id = m.id
    join teams t on t.id = mt.team_id
    where m.project_id = pid and m.account_id = auth.uid() and t.role_tag = 'direction'
      and (not write_only or mt.is_hod or mt.can_edit))
$$;
grant execute on function is_direction_member(uuid, boolean) to authenticated;

create or replace function can_view_section(pid uuid, sec section_key) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid)
    or (sec = 'script' and is_direction_member(pid))
    or exists (
    select 1 from members m
    join member_teams mt on mt.member_id = m.id
    join team_section_access a on a.team_id = mt.team_id and a.section = sec
    where m.project_id = pid and m.account_id = auth.uid() and a.level in ('view', 'edit'))
$$;

create or replace function can_edit_section(pid uuid, sec section_key, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_owner_or_admin(pid)
    or (sec = 'script' and is_direction_member(pid, true)
        and (tid is null or exists (select 1 from teams t where t.id = tid and t.role_tag = 'direction')))
    or exists (
    select 1 from members m
    join member_teams mt on mt.member_id = m.id
    join team_section_access a on a.team_id = mt.team_id and a.section = sec
    where m.project_id = pid and m.account_id = auth.uid()
      and a.level = 'edit' and (mt.is_hod or mt.can_edit)
      and (tid is null or mt.team_id = tid))
$$;

create or replace function can_read_scene_text(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from scenes s where s.id = sid and (
    is_owner_or_admin(s.project_id)
    or is_direction_member(s.project_id)
    or exists (
      select 1 from members m join scene_access sa on sa.member_id = m.id
      where m.project_id = s.project_id and m.account_id = auth.uid()
        and (sa.mode = 'all'
          or (sa.mode = 'selected' and exists (
            select 1 from scene_access_scenes x where x.member_id = m.id and x.scene_id = sid))))))
$$;
