-- 0054: two new sections, Files and Mood board (a new enum value cannot be used in the same step: 0055 does the rest).
alter type section_key add value if not exists 'files';
alter type section_key add value if not exists 'moodboard';
