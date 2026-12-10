-- 0077: the day's times must be in order (owner request 2026-12-10). Shooting cannot start before the general call and cannot end before it starts.
-- Times are "HH:MM" text, so they compare as text. Empty times are not checked. The screen checks the same rules first (checkDayTimes in lib/callsheets.ts).
alter table call_sheet_drafts
  add constraint shoot_start_after_call check (shoot_start = '' or general_call = '' or shoot_start >= general_call),
  add constraint shoot_end_after_start check (shoot_end = '' or (shoot_start <> '' and shoot_end > shoot_start) or (shoot_start = '' and (general_call = '' or shoot_end > general_call)));
