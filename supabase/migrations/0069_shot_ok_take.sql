-- 0069: the OK take of a shot: which take was good when it was shot (for example "3" or "2, 4"). Empty = not shot yet or not noted.
alter table shots add column ok_take text not null default '' check (length(ok_take) <= 60);
