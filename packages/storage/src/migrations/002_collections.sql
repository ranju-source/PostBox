CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

-- Folders and requests, mixed in one order. A parent is always in the same collection.
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections (id),
  parent_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('folder', 'request')),
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  method TEXT,
  request_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (id, collection_id),
  FOREIGN KEY (parent_id, collection_id) REFERENCES items (id, collection_id),
  CHECK (parent_id <> id),
  CHECK ((kind = 'request') = (request_json IS NOT NULL)),
  CHECK ((kind = 'request') = (method IS NOT NULL))
) STRICT;

CREATE INDEX items_by_parent ON items (collection_id, parent_id, position);
CREATE INDEX items_by_parent_key ON items (parent_id, collection_id);

CREATE TABLE environments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE variables (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('global', 'collection', 'environment')),
  collection_id TEXT REFERENCES collections (id) ON DELETE CASCADE,
  environment_id TEXT REFERENCES environments (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  is_secret INTEGER NOT NULL,
  enabled INTEGER NOT NULL,
  position INTEGER NOT NULL,
  initial_value TEXT,
  current_value TEXT,
  initial_secret_id TEXT REFERENCES secrets (id) ON DELETE SET NULL,
  current_secret_id TEXT REFERENCES secrets (id) ON DELETE SET NULL,
  CHECK ((scope = 'collection') = (collection_id IS NOT NULL)),
  CHECK ((scope = 'environment') = (environment_id IS NOT NULL)),
  -- A value is readable text or a reference to a secret, never both.
  CHECK (is_secret = 0 OR (initial_value IS NULL AND current_value IS NULL)),
  CHECK (is_secret = 1 OR (initial_secret_id IS NULL AND current_secret_id IS NULL))
) STRICT;

CREATE INDEX variables_by_collection ON variables (collection_id);
CREATE INDEX variables_by_environment ON variables (environment_id);
CREATE INDEX variables_by_initial_secret ON variables (initial_secret_id);
CREATE INDEX variables_by_current_secret ON variables (current_secret_id);

ALTER TABLE tabs ADD COLUMN item_id TEXT REFERENCES items (id) ON DELETE SET NULL;
ALTER TABLE history ADD COLUMN item_id TEXT REFERENCES items (id) ON DELETE SET NULL;

CREATE INDEX tabs_by_item ON tabs (item_id);
CREATE INDEX history_by_item ON history (item_id);
