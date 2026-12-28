CREATE TABLE IF NOT EXISTS open_meteo_slots (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 9000),
  reserved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oldest_reservation ON open_meteo_slots(reserved_at);
