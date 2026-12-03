BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
SET LOCAL search_path TO pg_catalog, public, extensions;

CREATE INDEX fleet_vehicles_type_trgm
  ON fleet.vehicles USING gin (vehicle_type gin_trgm_ops);

COMMIT;
