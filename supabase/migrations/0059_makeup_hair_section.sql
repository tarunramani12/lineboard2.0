-- Makeup and hair, step 1 of 2: the new section key. Run 0060 as a separate step afterwards (a new enum value cannot be used in the
-- same transaction that adds it).
alter type section_key add value if not exists 'makeup_hair';
