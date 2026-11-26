-- Time to shoot: one number of minutes per shot (set-up and shooting together). Empty means not estimated.
alter table shots add column minutes integer check (minutes is null or (minutes >= 0 and minutes <= 1440));
