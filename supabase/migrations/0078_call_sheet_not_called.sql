-- 0078: PEOPLE NOT CALLED on one day (owner request 2026-12-10). The script and the breakdown say an actor is in the scene, but for this
-- shoot day the call sheet can leave them out (a body double is used, or they are not needed). The ids of the people left out are kept on the
-- call sheet draft: cast and crew row ids, or "name:<character>" for a character with no actor yet. They are removed from the published copy only.
alter table call_sheet_drafts add column not_called text[] not null default '{}' check (cardinality(not_called) <= 300);
