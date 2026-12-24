-- A database as version 0.1.0 (phase 1) left it. Everything in it is made up.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
) STRICT;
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
INSERT INTO settings VALUES ('theme', '"dark"');
INSERT INTO settings VALUES ('layout', '"beside"');
INSERT INTO vault_keys VALUES ('os', X'777261707065643a382f6ff04fb184173140a106e8e4079676cc4649620eeefb12b1a30f24ab3e1f', NULL);
INSERT INTO secrets VALUES ('3e4a24b7-c777-4cdc-b958-d06f0ada8a26', X'07ccb8bf9b3ccf99da850b089e68dc2d2b34efa6f222bf131ed67f705dfa1333556f0d07a32e22517dc78ba344c810a80a42c2d38f60158b6d5b7e79e92ee16eac543e112167202d7f5a10a008fef8371b3642cda76509a4904da456df8d842cef41194f307014dcbd3f9bff16a6ffd43367f8b8bdf77103f98662cf210da0c1002f483340f05bec8dd5cd896067d9285c07eaee6a06140dcca6af460d4902721596b207e0b621797445a8ab0318169248dcf35d0f9d797d4ab0184077297873b99ada8234b971aa0dd635c76949a88bb9d9d483d70b0e87dead8706dc1be4ca1a2f9e6e4db758b3c51c4d3bee362a639d6adaa4572422fdc74eb1ba67adf2cf5187454c3126b3b5fe1d0d3f23af702589107707b033368723282f1108745fe6be777b0a36d1525c2ddb691924f310dd7b356d25f8c005dbdc599263fcb21cdc3f', X'457aae3c94d0e547915ec17c', X'2b4708a6c1af7a8eb7b087ef26b8bd2f', 1798103812123, 1798103812123);
INSERT INTO secrets VALUES ('de109762-35d7-44d6-9e4b-e7416595230d', X'8f041e88a468f723d79e45ae04b3c116cf4635f0', X'b9f8f30c55c145edd427d3c3', X'e62a725bb0ba00ac89f412bd1d32c8a3', 1798103812124, 1798103812124);
INSERT INTO secrets VALUES ('10dca4c6-a3a3-4778-b96d-abcea910003d', X'e09266bf327537bf86abd81d3838c6e85025be6886f67d3e5c2e82f21c2491fa5bbf245ec29f94179d1b9ea90e08999c46c73afcda90188018993bc84f784042a59c60bb208a55e7cf0f4713ae8b886dbce9cae36bdaa27173d49a2930fb0a576c498d521c68baa3f7f5c5d57498beb37f787877669a89552f64b60a9c6aa9a3250b8ad7919d733255f8ee80fbfefd4ecf9231c5d038f06bafd120e9702dace59d1742dcbd01935c251f1e003908432ef0bd4bb0e241fc1007b6bfc89ed4bead0cefc2b19e0e0a92934750f3d7b4959b626f5b9e17dac0ef0fc372baf3f9becf8a3b2aac8b2ca44c6d3cd1ea0ebb3c75bf73c3d26898e5e5a3ae1e3b9b13176e32a9cf8c0b6c6a892676755a06504901676676697bb4ee889466b00f2ec7af174258560a2c9bc919ba4a6f957672c9e128a31774a0367c7e2de16b0ac31041c932', X'9da95c5d550d55b484083b51', X'fb6080d80a53f7d7c113b0564e00dcc8', 1798103812124, 1798103812124);
INSERT INTO secrets VALUES ('7a27d3f1-15f1-4319-8497-2c03a814a332', X'73f72e74ecd90643c2a61f3ed6ea1e9b5589471c', X'aad6f72b15b9c26cdce609cb', X'cde18b66bc5904373b617dc967d82440', 1798103812125, 1798103812125);
INSERT INTO cookies VALUES ('x.test', '/', 'a', X'81c8e056934f01fab2003acbf549e30bd2ac3a897a5feab378da6cd5f7156ad3a96a707b52b47587da29', NULL, 0, 1, NULL, 1);
INSERT INTO file_grants VALUES ('/example/file.txt', 1798103812127);
INSERT INTO tabs VALUES ('tab-1', 1, 1, '{"version":1,"request":{"method":"POST","url":"https://x.test/orders?api_key=&page=2","query":[{"id":"dcda999c-22fe-45f8-a982-96692600b038","key":"api_key","value":"","enabled":true},{"id":"861de585-2a13-46ff-8e04-db8769a23748","key":"page","value":"2","enabled":true}],"pathVariables":[],"headers":[{"id":"d24c02ec-8dde-4545-b26e-fbc935011ce8","key":"Authorization","value":{"$secret":"de109762-35d7-44d6-9e4b-e7416595230d"},"enabled":true}],"body":{"mode":"raw","language":"json","text":""},"settings":{"timeoutMs":0,"followRedirects":true,"maxRedirects":10,"verifySsl":true}},"sealed":{"$secret":"3e4a24b7-c777-4cdc-b958-d06f0ada8a26"},"secretIds":["3e4a24b7-c777-4cdc-b958-d06f0ada8a26","de109762-35d7-44d6-9e4b-e7416595230d"],"incomplete":false}');
INSERT INTO tabs VALUES ('tab-2', 0, 0, '{"version":1,"request":{"method":"GET","url":"https://x.test/second","query":[],"pathVariables":[],"headers":[],"body":{"mode":"none"},"settings":{"timeoutMs":0,"followRedirects":true,"maxRedirects":10,"verifySsl":true}},"secretIds":[],"incomplete":false}');
INSERT INTO history VALUES ('67de7095-10d7-4873-96b8-1dbb97ca79cc', 1760000000000, 'POST', 'https://x.test/orders?api_key=••••••&page=2', '{"version":1,"request":{"method":"POST","url":"https://x.test/orders?api_key=&page=2","query":[{"id":"dcda999c-22fe-45f8-a982-96692600b038","key":"api_key","value":"","enabled":true},{"id":"861de585-2a13-46ff-8e04-db8769a23748","key":"page","value":"2","enabled":true}],"pathVariables":[],"headers":[{"id":"d24c02ec-8dde-4545-b26e-fbc935011ce8","key":"Authorization","value":{"$secret":"7a27d3f1-15f1-4319-8497-2c03a814a332"},"enabled":true}],"body":{"mode":"raw","language":"json","text":""},"settings":{"timeoutMs":0,"followRedirects":true,"maxRedirects":10,"verifySsl":true}},"sealed":{"$secret":"10dca4c6-a3a3-4778-b96d-abcea910003d"},"secretIds":["10dca4c6-a3a3-4778-b96d-abcea910003d","7a27d3f1-15f1-4319-8497-2c03a814a332"],"incomplete":false}', 201, 12.5, '{"total":12.5}', 2, '[["Content-Type","text/plain"]]', X'f3c4b82ab5487c9c0f3094c65b01416b03d5eed89fcc1e1252b3df595e28', 'stored', NULL);
CREATE INDEX history_by_time ON history (sent_at DESC, id DESC);
PRAGMA user_version = 1;
