BEGIN;

-- O campo anterior volta a representar o vínculo vigente após o rollback.
UPDATE auth.users u
   SET sector = s.name
  FROM auth.sectors s
 WHERE u.sector_id = s.id AND u.sector IS DISTINCT FROM s.name;

UPDATE auth.users SET sector = NULL WHERE sector_id IS NULL AND sector IS NOT NULL;

ALTER TABLE auth.users DROP COLUMN sector_id;
DROP TABLE auth.sectors;

COMMIT;
