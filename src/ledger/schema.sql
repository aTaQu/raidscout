-- The candidate ledger. Holds other people's contact details: never committed, never synced.

CREATE TABLE IF NOT EXISTS candidate (
  key            TEXT PRIMARY KEY,
  region         TEXT NOT NULL,
  realm          TEXT NOT NULL,
  name           TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  state          TEXT NOT NULL DEFAULT 'seen',
  first_seen_at  TEXT NOT NULL,
  last_seen_at   TEXT NOT NULL,
  -- When the venues' inboxes were last checked for a thread we did not start.
  -- Null, or older than last_seen_at, means this candidate is not cleared for outreach.
  threads_checked_at TEXT
) STRICT;

-- An alias may point at more than one candidate: that is how we spot alts (ADR-0002).
CREATE TABLE IF NOT EXISTS alias (
  kind           TEXT NOT NULL,
  value          TEXT NOT NULL,
  candidate_key  TEXT NOT NULL REFERENCES candidate(key) ON DELETE CASCADE,
  PRIMARY KEY (kind, value, candidate_key)
) STRICT;

CREATE INDEX IF NOT EXISTS alias_lookup ON alias (kind, value);

CREATE TABLE IF NOT EXISTS sighting (
  id             INTEGER PRIMARY KEY,
  candidate_key  TEXT NOT NULL REFERENCES candidate(key) ON DELETE CASCADE,
  venue          TEXT NOT NULL,
  source_ref     TEXT,
  seen_at        TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS contact (
  id             INTEGER PRIMARY KEY,
  candidate_key  TEXT NOT NULL REFERENCES candidate(key) ON DELETE CASCADE,
  channel        TEXT NOT NULL,
  sent_at        TEXT NOT NULL,
  note           TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS contact_by_candidate ON contact (candidate_key, sent_at DESC);
