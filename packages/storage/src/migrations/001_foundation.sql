CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
) STRICT;

-- The data key, wrapped once for each way of unlocking it.
CREATE TABLE vault_keys (
  kind TEXT PRIMARY KEY CHECK (kind IN ('os', 'passphrase')),
  wrapped_key BLOB NOT NULL,
  kdf_json TEXT
) STRICT;

CREATE TABLE secrets (
  id TEXT PRIMARY KEY,
  ciphertext BLOB NOT NULL,
  nonce BLOB NOT NULL,
  tag BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE cookies (
  domain TEXT NOT NULL,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  value_enc BLOB NOT NULL,
  expires_at INTEGER,
  secure INTEGER NOT NULL,
  http_only INTEGER NOT NULL,
  same_site TEXT CHECK (same_site IN ('strict', 'lax', 'none')),
  host_only INTEGER NOT NULL,
  PRIMARY KEY (domain, path, name)
) STRICT;

CREATE TABLE file_grants (
  path TEXT PRIMARY KEY,
  granted_at INTEGER NOT NULL
) STRICT;

CREATE TABLE tabs (
  id TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  is_active INTEGER NOT NULL,
  draft_json TEXT NOT NULL
) STRICT;

CREATE TABLE history (
  id TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL,
  method TEXT NOT NULL,
  url TEXT NOT NULL,
  request_json TEXT NOT NULL,
  status INTEGER,
  duration_ms REAL NOT NULL,
  timings_json TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  response_headers_json TEXT NOT NULL,
  response_body_enc BLOB,
  body_state TEXT NOT NULL,
  error_json TEXT
) STRICT;

CREATE INDEX history_by_time ON history (sent_at DESC, id DESC);
