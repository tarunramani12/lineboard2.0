-- 0071: the PROGRESS REPORT (owner decisions 2026-11-26). One row per wrapped shoot day.
--   Wrapping a day (wrap_day) turns every shot of that day still 'planned' into 'skipped', records the day's progress and LOCKS it.
--   Reopening (reopen_day) puts those skipped shots back to 'planned' and deletes the row; wrapping again skips them again.
--   Only people who change shot status (Direction by default) may wrap and reopen. Everyone who may view Call sheets reads the report.
--   While a day is wrapped nobody changes the status, OK take or report comment of its shots.

alter table shots add column report_comment text not null default '' check (length(report_comment) <= 1000);

-- the shoot day a shot is scheduled on: its own day if it has one, else its scene's day
create function shot_day(sid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select ss.day_id from schedule_shots ss where ss.shot_id = sid limit 1),
    (select sc.day_id from schedule_scenes sc join shots s on s.scene_id = sc.scene_id where s.id = sid limit 1))
$$;

-- a camera report take can belong to a shot
alter table camera_report_takes add column shot_id uuid references shots (id) on delete set null;
create index on camera_report_takes (shot_id);
create function guard_take_shot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.shot_id is not null and not exists (select 1 from shots s where s.id = new.shot_id and s.project_id = new.project_id) then
    raise exception 'That shot is not in this project.';
  end if;
  return new;
end $$;
create trigger guard_take_shot before insert or update of shot_id on camera_report_takes for each row execute function guard_take_shot();

create table progress_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects (id) on delete cascade,
  schedule_id uuid not null references schedules (id) on delete cascade,
  day_id uuid not null unique references shoot_days (id) on delete cascade,
  report_date date not null,
  general_call text not null default '',
  wrap_time text not null default '' check (wrap_time = '' or wrap_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  notes text not null default '' check (length(notes) <= 2000),
  wrapped_at timestamptz not null default now(),
  wrapped_by uuid references profiles (id) on delete set null
);
create index on progress_reports (project_id);
create index on progress_reports (schedule_id);

create table progress_report_shots (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references progress_reports (id) on delete cascade,
  project_id uuid not null references projects (id) on delete cascade,
  shot_id uuid references shots (id) on delete set null,
  scene_id uuid references scenes (id) on delete set null,
  position integer not null default 0,
  label text not null default '',
  scene_label text not null default '',
  outcome shot_status not null,
  description text not null default '',
  size text not null default '',
  ok_take text not null default '',
  comment text not null default '',
  takes jsonb not null default '[]'::jsonb
);
create index on progress_report_shots (report_id);
create index on progress_report_shots (project_id);

alter table progress_reports enable row level security;
alter table progress_report_shots enable row level security;
revoke all on progress_reports, progress_report_shots from anon, authenticated;
grant select on progress_reports, progress_report_shots to authenticated;
create policy pr_read on progress_reports for select to authenticated using (can_view_section(project_id, 'call_sheets'));
create policy prs_read on progress_report_shots for select to authenticated using (can_view_section(project_id, 'call_sheets'));

-- a wrapped day is locked: the status, OK take and report comment of its shots do not change (wrap_day and reopen_day set lineboard.wrap)
create function guard_shot_wrapped() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.status is distinct from old.status or new.ok_take is distinct from old.ok_take or new.report_comment is distinct from old.report_comment)
     and coalesce(current_setting('lineboard.wrap', true), '') <> 'on'
     and exists (select 1 from progress_reports r where r.day_id = shot_day(old.id)) then
    raise exception 'day_wrapped';
  end if;
  return new;
end $$;
create trigger guard_shot_wrapped before update on shots for each row execute function guard_shot_wrapped();

-- Wrap a day. labels = {shot id: "3-1"} and scene_labels = {scene id: "3"}, written by the screen (the numbering lives there).
create function wrap_day(day uuid, wrap_time_in text, notes_in text, labels jsonb default '{}'::jsonb, scene_labels jsonb default '{}'::jsonb) returns uuid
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
  perform set_config('lineboard.wrap', 'off', true);
  return rid;
end $$;

-- Reopen a wrapped day: its skipped shots go back to planned, the report row goes away.
create function reopen_day(day uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r progress_reports;
begin
  select * into r from progress_reports where day_id = day;
  if not found then raise exception 'not_wrapped'; end if;
  if not can_change_shot_status(r.project_id) then raise exception 'not_allowed'; end if;
  perform set_config('lineboard.wrap', 'on', true);
  update shots set status = 'planned' where status = 'skipped' and id in (select shot_id from progress_report_shots where report_id = r.id and outcome = 'skipped' and shot_id is not null);
  delete from progress_reports where id = r.id;
  perform set_config('lineboard.wrap', 'off', true);
end $$;

revoke execute on function shot_day(uuid), guard_take_shot(), guard_shot_wrapped(), wrap_day(uuid, text, text, jsonb, jsonb), reopen_day(uuid) from public, anon;
grant execute on function wrap_day(uuid, text, text, jsonb, jsonb), reopen_day(uuid) to authenticated;
revoke execute on function shot_day(uuid), guard_take_shot(), guard_shot_wrapped() from authenticated;

-- The progress report file for Files: one zip per project (a PDF and a CSV). Readable by whoever may view Files, written by the people who wrap days.
insert into storage.buckets (id, name, public, file_size_limit) values ('progress-reports', 'progress-reports', false, 26214400) on conflict (id) do nothing;
create policy pr_files_read on storage.objects for select to authenticated
  using (bucket_id = 'progress-reports' and project_of_path(name) is not null and can_view_section(project_of_path(name), 'files'));
create policy pr_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'progress-reports' and project_of_path(name) is not null and can_change_shot_status(project_of_path(name)));
create policy pr_files_update on storage.objects for update to authenticated
  using (bucket_id = 'progress-reports' and project_of_path(name) is not null and can_change_shot_status(project_of_path(name)));
