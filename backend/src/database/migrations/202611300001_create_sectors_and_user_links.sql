BEGIN;

CREATE TABLE auth.sectors (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> ''),
  is_active BOOLEAN NOT NULL DEFAULT true,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE auth.users
  ADD COLUMN sector_id BIGINT REFERENCES auth.sectors(id) ON DELETE RESTRICT;

CREATE INDEX auth_users_sector_id ON auth.users (sector_id) WHERE sector_id IS NOT NULL;

-- Preserva o vínculo das contas de QA que já tinham valor no campo anterior.
INSERT INTO auth.sectors (code, name)
SELECT 'LEGADO-' || min(id), btrim(sector)
  FROM auth.users
 WHERE NULLIF(btrim(sector), '') IS NOT NULL
 GROUP BY btrim(sector)
 ORDER BY min(id);

UPDATE auth.users u
   SET sector_id = s.id
  FROM auth.sectors s
 WHERE s.name = btrim(u.sector);

COMMIT;
