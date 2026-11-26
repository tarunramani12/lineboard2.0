-- 0072: PICKUPS and EXTRA SHOTS (owner decisions 2026-11-26). Shots that belong to ONE shoot day only.
--   A pickup copies a shot (every field but its number) and adds a required text to the number, for example 12A-hand insert.
--   An extra shot is a shot from any scene of the script, added to today, with a typed number (or a copy of an existing shot, which is a pickup).
--   They live in their own table, so the Shots list, the storyboard, shot numbers, scene counts and the schedule never see them.
--   They show on that day's call sheet, in the progress report and in the camera report's Shot dropdown.
--   Edited by the people who change shot status. A wrapped day is locked: nothing is added, changed or deleted on it.

create table day_shots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  day_id uuid not null references shoot_days (id) on delete cascade,
  scene_id uuid not null references scenes (id) on delete cascade,
  parent_shot_id uuid references shots (id) on delete cascade,   -- hidden: the shot this is a pickup of (null for an extra shot with a typed number)
  kind text not null check (kind in ('pickup', 'extra')),
  label text not null check (length(btrim(label)) between 1 and 40),   -- pickup: the text after the hyphen. extra: the whole shot number
  position integer not null default 0,
  status shot_status not null default 'planned',
  description text not null default '' check (length(description) <= 2000),
  size text not null default '', shot_type text not null default '', lens text not null default '', movement text not null default '',
  action text not null default '' check (length(action) <= 2000),
  silent boolean not null default false,
  notes text not null default '' check (length(notes) <= 2000),
  minutes integer check (minutes is null or (minutes >= 0 and minutes <= 1440)),
  ok_take text not null default '' check (length(ok_take) <= 60),
  report_comment text not null default '' check (length(report_comment) <= 1000),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'pickup') = (parent_shot_id is not null))
);
create index on day_shots (project_id);
create index on day_shots (day_id);
create index on day_shots (parent_shot_id);

alter table day_shots enable row level security;
revoke all on day_shots from anon, authenticated;
grant select, insert, update, delete on day_shots to authenticated;
create policy ds_read on day_shots for select to authenticated using (can_view_section(project_id, 'call_sheets'));
create policy ds_insert on day_shots for insert to authenticated with check (can_change_shot_status(project_id));
create policy ds_update on day_shots for update to authenticated using (can_change_shot_status(project_id)) with check (can_change_shot_status(project_id));
create policy ds_delete on day_shots for delete to authenticated using (can_change_shot_status(project_id));

-- checks on every change: same project, a wrapped day is locked, ids never move
create function guard_day_shot() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid uuid; did uuid;
begin
  if tg_op = 'DELETE' then pid := old.project_id; did := old.day_id; else pid := new.project_id; did := new.day_id; end if;
  -- a delete that comes from a cascade (the shot, scene or day is deleted) is not blocked; only a direct change is
  if not (tg_op = 'DELETE' and pg_trigger_depth() > 1) and coalesce(current_setting('lineboard.wrap', true), '') <> 'on' and exists (select 1 from progress_reports r where r.day_id = did) then
    raise exception 'day_wrapped';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if not exists (select 1 from shoot_days d where d.id = new.day_id and d.project_id = new.project_id) then raise exception 'That day is not in this project.'; end if;
  if not exists (select 1 from scenes s where s.id = new.scene_id and s.project_id = new.project_id) then raise exception 'That scene is not in this project.'; end if;
  if new.parent_shot_id is not null and not exists (select 1 from shots s where s.id = new.parent_shot_id and s.project_id = new.project_id and s.scene_id = new.scene_id) then
    raise exception 'That shot is not in this scene.';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    if new.project_id <> old.project_id or new.day_id <> old.day_id or new.scene_id <> old.scene_id or new.parent_shot_id is distinct from old.parent_shot_id or new.kind <> old.kind then
      raise exception 'A pickup keeps its day, scene and shot.';
    end if;
  end if;
  return new;
end $$;
create trigger guard_day_shot before insert or update or delete on day_shots for each row execute function guard_day_shot();

-- camera report takes can name a pickup or extra shot; shot_label keeps the number as text, so the log still reads right after the shot is deleted
alter table camera_report_takes add column day_shot_id uuid references day_shots (id) on delete set null;
alter table camera_report_takes add column shot_label text not null default '' check (length(shot_label) <= 80);
create index on camera_report_takes (day_shot_id);
create or replace function guard_take_shot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.shot_id is not null and not exists (select 1 from shots s where s.id = new.shot_id and s.project_id = new.project_id) then
    raise exception 'That shot is not in this project.';
  end if;
  if new.day_shot_id is not null and not exists (select 1 from day_shots s where s.id = new.day_shot_id and s.project_id = new.project_id) then
    raise exception 'That shot is not in this project.';
  end if;
  return new;
end $$;
drop trigger guard_take_shot on camera_report_takes;
create trigger guard_take_shot before insert or update of shot_id, day_shot_id on camera_report_takes for each row execute function guard_take_shot();

-- the progress report line of a pickup or extra shot
alter table progress_report_shots add column day_shot_id uuid references day_shots (id) on delete set null;
alter table progress_report_shots add column is_pickup boolean not null default false;

-- wrap_day and reopen_day now include these shots (labels is {shot id or day shot id: "3-1"})
create or replace function wrap_day(day uuid, wrap_time_in text, notes_in text, labels jsonb default '{}'::jsonb, scene_labels jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare d shoot_days; rid uuid; n integer := 0; s record; gc text;
begin
  select * into d from shoot_days where id = day;
  if not found then raise exception 'day_not_found'; end if;
  if not can_change_shot_status(d.project_id) then raise exception 'not_allowed'; end if;
  if exists (select 1 from progress_reports where day_id = day) then raise exception 'already_wrapped'; end if;
  if coalesce(wrap_time_in, '') <> '' and wrap_time_in !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'bad_time'; end if;
  perform set_config('lineboard.wrap', 'on', true);
  update shots set status = 'skipped' where project_id = d.project_id and status = 'planned' and shot_day(id) = day;
  update day_shots set status = 'skipped' where day_id = day and status = 'planned';
  select x.general_call into gc from call_sheet_drafts x join call_sheets c on c.id = x.sheet_id where c.day_id = day;
  insert into progress_reports (project_id, schedule_id, day_id, report_date, general_call, wrap_time, notes, wrapped_by)
    values (d.project_id, d.schedule_id, day, d.day_date, coalesce(gc, ''), coalesce(wrap_time_in, ''), left(coalesce(notes_in, ''), 2000), auth.uid()) returning id into rid;
  for s in select sh.*, sc.sort_order as scene_order from shots sh join scenes sc on sc.id = sh.scene_id
           where sh.project_id = d.project_id and shot_day(sh.id) = day order by sc.sort_order, sh.position, sh.created_at loop
    n := n + 1;
    insert into progress_report_shots (report_id, project_id, shot_id, scene_id, position, label, scene_label, outcome, description, size, ok_take, comment, takes)
    values (rid, d.project_id, s.id, s.scene_id, n, coalesce(labels->>(s.id::text), ''), coalesce(scene_labels->>(s.scene_id::text), ''), s.status, s.description, s.size, s.ok_take, s.report_comment,
      coalesce((select jsonb_agg(jsonb_build_object('take', t.take, 'slate', t.slate, 'ok', t.circled, 'ng', t.no_good, 'notes', t.notes, 'roll', r.roll, 'camera', r.camera,
                  'lens', t.lens, 't_stop', t.t_stop, 'tc_in', t.tc_in, 'tc_out', t.tc_out, 'sound_roll', t.sound_roll) order by r.report_date nulls last, r.roll, t.position)
                from camera_report_takes t join camera_reports r on r.id = t.report_id where t.shot_id = s.id), '[]'::jsonb));
  end loop;
  for s in select ds.*, sc.sort_order as scene_order from day_shots ds join scenes sc on sc.id = ds.scene_id
           where ds.day_id = day order by sc.sort_order, ds.position, ds.created_at loop
    n := n + 1;
    insert into progress_report_shots (report_id, project_id, day_shot_id, is_pickup, scene_id, position, label, scene_label, outcome, description, size, ok_take, comment, takes)
    values (rid, d.project_id, s.id, true, s.scene_id, n, coalesce(labels->>(s.id::text), s.label), coalesce(scene_labels->>(s.scene_id::text), ''), s.status, s.description, s.size, s.ok_take, s.report_comment,
      coalesce((select jsonb_agg(jsonb_build_object('take', t.take, 'slate', t.slate, 'ok', t.circled, 'ng', t.no_good, 'notes', t.notes, 'roll', r.roll, 'camera', r.camera,
                  'lens', t.lens, 't_stop', t.t_stop, 'tc_in', t.tc_in, 'tc_out', t.tc_out, 'sound_roll', t.sound_roll) order by r.report_date nulls last, r.roll, t.position)
                from camera_report_takes t join camera_reports r on r.id = t.report_id where t.day_shot_id = s.id), '[]'::jsonb));
  end loop;
  perform set_config('lineboard.wrap', 'off', true);
  return rid;
end $$;

create or replace function reopen_day(day uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r progress_reports;
begin
  select * into r from progress_reports where day_id = day;
  if not found then raise exception 'not_wrapped'; end if;
  if not can_change_shot_status(r.project_id) then raise exception 'not_allowed'; end if;
  perform set_config('lineboard.wrap', 'on', true);
  update shots set status = 'planned' where status = 'skipped' and id in (select shot_id from progress_report_shots where report_id = r.id and outcome = 'skipped' and shot_id is not null);
  update day_shots set status = 'planned' where status = 'skipped' and id in (select day_shot_id from progress_report_shots where report_id = r.id and outcome = 'skipped' and day_shot_id is not null);
  delete from progress_reports where id = r.id;
  perform set_config('lineboard.wrap', 'off', true);
end $$;

revoke execute on function guard_day_shot(), guard_take_shot(), wrap_day(uuid, text, text, jsonb, jsonb), reopen_day(uuid) from public, anon;
grant execute on function wrap_day(uuid, text, text, jsonb, jsonb), reopen_day(uuid) to authenticated;
revoke execute on function guard_day_shot(), guard_take_shot() from authenticated;
