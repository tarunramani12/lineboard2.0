-- 0076: START and END time of the shoot day on the call sheet (owner request 2026-12-10). Two optional times typed by call sheet editors, like the general call.
alter table call_sheet_drafts
  add column shoot_start text not null default '' check (length(shoot_start) <= 5),
  add column shoot_end text not null default '' check (length(shoot_end) <= 5);
