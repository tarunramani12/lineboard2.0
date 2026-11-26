-- 0070: a fourth shot status, 'skipped': a shot that was planned for a day and was not shot. Different from 'dropped' (decided not to shoot it).
-- A new enum value cannot be used in the same transaction, so this is its own migration.
alter type shot_status add value if not exists 'skipped';
