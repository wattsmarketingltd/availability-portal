-- Who may sign in. A row is access: removing the row removes access.
CREATE TABLE app_users (
  email TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL DEFAULT 'provider' CHECK (role IN ('admin', 'provider')),
  password_hash TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Only SHA-256 hashes of tokens are stored; the token itself is in the cookie or the link.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL REFERENCES app_users (email) ON DELETE CASCADE ON UPDATE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_email ON sessions (email);

CREATE TABLE setup_links (
  token_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL REFERENCES app_users (email) ON DELETE CASCADE ON UPDATE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX setup_links_email ON setup_links (email);

-- Postcode routing. Rows sync from the staff list of the diary system; admins own active and
-- postcode_areas (a JSON array: whole areas "M" and districts "ST4").
CREATE TABLE sales_reps (
  staff_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  postcode_areas TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(postcode_areas)),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
