-- The candidate ledger. Holds other people's contact details: never committed, never synced.
--
-- The unit of conversation is a PERSON, not a character. One person may play several characters,
-- and writing to one of them is writing to all of them (ADR-0004, superseding ADR-0002's claim
-- that a candidate is a character).

CREATE TABLE IF NOT EXISTS person (
  id            INTEGER PRIMARY KEY,
  display_name  TEXT NOT NULL,
  -- What WE think of them: none | shortlisted | tentative | passed.
  interest      TEXT NOT NULL DEFAULT 'none',
  -- Where the CONVERSATION is: seen | contacted | replied | trial | joined | declined.
  -- Two axes rather than one, so "we want them, they have not answered" is expressible and
  -- logging a contact cannot erase a shortlist mark (ADR-0005).
  stage         TEXT NOT NULL DEFAULT 'seen',
  -- When to chase. Null means nothing is owed.
  follow_up_at  TEXT,
  note          TEXT,
  created_at    TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS person_follow_up ON person (follow_up_at);

CREATE TABLE IF NOT EXISTS candidate (
  key            TEXT PRIMARY KEY,
  person_id      INTEGER NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  region         TEXT NOT NULL,
  realm          TEXT NOT NULL,
  name           TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  first_seen_at  TEXT NOT NULL,
  last_seen_at   TEXT NOT NULL,
  -- When the venues' inboxes were last checked for a thread we did not start.
  -- Null, or older than last_seen_at, means this candidate is not cleared for outreach.
  threads_checked_at TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS candidate_person ON candidate (person_id);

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

-- Contacts belong to the person, not the character: writing to an alt is writing to them.
CREATE TABLE IF NOT EXISTS contact (
  id             INTEGER PRIMARY KEY,
  person_id      INTEGER NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  channel        TEXT NOT NULL,
  sent_at        TEXT NOT NULL,
  note           TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS contact_by_person ON contact (person_id, sent_at DESC);

-- Append-only audit of interest and stage. Deliberately a plain trail rather than event sourcing:
-- for a roster of this size the full pattern buys elegance nobody feels and complicates every read.
CREATE TABLE IF NOT EXISTS state_change (
  id          INTEGER PRIMARY KEY,
  person_id   INTEGER NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  at          TEXT NOT NULL,
  field       TEXT NOT NULL,
  from_value  TEXT,
  to_value    TEXT NOT NULL,
  why         TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS state_change_person ON state_change (person_id, at);
