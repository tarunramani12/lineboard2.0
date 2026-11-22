-- 0053: a Camera box on the breakdown sheet (owner request 2026-11-18). Plain text like the other boxes; the existing rules apply.
alter table breakdown_scenes add column camera text not null default '' check (length(camera) <= 3000);
