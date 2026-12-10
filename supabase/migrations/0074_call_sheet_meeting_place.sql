-- 0074: WHERE THE CREW MEETS is chosen on the call sheet (owner decision 2026-12-10).
--   One optional location per call sheet draft. Empty means the old rule: the location chosen on the shoot day, else the first scene's place.
--   It becomes the unit base (letter A) on the call sheet. People who edit call sheets can set it without schedule rights.

alter table call_sheet_drafts
  add column base_location_id uuid references locations (id) on delete set null;
