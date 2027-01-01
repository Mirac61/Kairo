-- Bisher von Hand angelegte Lernblöcke („Modul: …“) gehören zum Lernplan, damit er sie neu verteilen kann.
UPDATE calendar_events
SET external_uid = CASE WHEN title LIKE '%: Wiederholen%' THEN 'lernplan:review:' ELSE 'lernplan:' END || id
WHERE external_uid IS NULL AND recurrence_rule IS NULL AND deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.kind = 'MODULE' AND title LIKE p.name || ': %');
