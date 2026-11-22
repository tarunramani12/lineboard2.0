-- 0056 (owner decision 2026-11-18): no duplicated fields. A shot no longer has Cast needed, Crew needed, VFX required, Sound effects
-- required or Special effects. The shot's tabs read the scene's people, locations, props, gear, mood boards and breakdown live.
--   * Cast needed and Crew needed text is discarded (the People tab replaces them).
--   * VFX, sound and special effects text already typed on shots moves into the scene's breakdown boxes (VFX, Sound, Special effects),
--     one line per shot: "Shot 2: ...". Nothing the crew wrote is lost.
-- The app stopped using these columns before this runs.

update breakdown_scenes b set
  vfx = case when s.vfx is null then b.vfx else left(trim(both E'\n' from b.vfx || E'\n' || s.vfx), 3000) end,
  sound = case when s.snd is null then b.sound else left(trim(both E'\n' from b.sound || E'\n' || s.snd), 3000) end,
  special_effects = case when s.fx is null then b.special_effects else left(trim(both E'\n' from b.special_effects || E'\n' || s.fx), 3000) end
from (
  select scene_id,
    string_agg('Shot ' || n || ': ' || trim(vfx_required), E'\n' order by n) filter (where trim(vfx_required) <> '') as vfx,
    string_agg('Shot ' || n || ': ' || trim(sound_required), E'\n' order by n) filter (where trim(sound_required) <> '') as snd,
    string_agg('Shot ' || n || ': ' || trim(special_effects), E'\n' order by n) filter (where trim(special_effects) <> '') as fx
  from (select sh.*, row_number() over (partition by sh.scene_id order by sh.position, sh.created_at) as n from shots sh) x
  group by scene_id
) s
where b.scene_id = s.scene_id and (s.vfx is not null or s.snd is not null or s.fx is not null);

create or replace function guard_shot_update() returns trigger
language plpgsql set search_path = public as $$
declare owner_team boolean;
begin
  if new.id <> old.id or new.project_id <> old.project_id or new.scene_id <> old.scene_id
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at then
    raise exception 'A shot''s scene and project never change.';
  end if;
  owner_team := can_edit_section(old.project_id, 'shots', old.team_id);
  if new.team_id <> old.team_id then
    if not (owner_team and can_edit_section(old.project_id, 'shots', new.team_id) and team_project(new.team_id) = old.project_id) then
      raise exception 'Only the owning team can hand a shot to another team you can edit for.';
    end if;
  end if;
  if new.status <> old.status and not can_change_shot_status(old.project_id) then
    raise exception 'Only the AD team can change a shot''s status.';
  end if;
  if (new.position, new.description, new.size, new.shot_type, new.lens, new.movement, new.action, new.silent, new.notes)
     is distinct from
     (old.position, old.description, old.size, old.shot_type, old.lens, old.movement, old.action, old.silent, old.notes)
     and not owner_team then
    raise exception 'Only the owning team can change this shot.';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

alter table shots drop column cast_needed, drop column crew_needed, drop column vfx_required, drop column sound_required, drop column special_effects;
