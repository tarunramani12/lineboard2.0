-- Camera and Lighting and grip, step 1 of 2: the two new section keys. Run 0064 as a separate step afterwards (a new enum value cannot be
-- used in the same transaction that adds it).
alter type section_key add value if not exists 'camera';
alter type section_key add value if not exists 'lighting';
