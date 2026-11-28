/**
 * Bring an existing ledger up to the person-centred schema.
 *
 * The first ledger keyed everything on a character and kept one `state` column that answered
 * three different questions. This moves conversations onto a person and splits that column into
 * `interest` and `stage`.
 *
 * It runs against a file holding real recruiting history, so it copies rather than recreates and
 * is idempotent: an already-migrated database is left alone. What it cannot recover is detail the
 * old shape never held — a candidate recorded as `contacted` may also have been shortlisted
 * first, and that is simply gone.
 */

import type { DatabaseSync } from "node:sqlite";

export type Interest = "none" | "shortlisted" | "tentative" | "passed";
export type Stage = "seen" | "contacted" | "replied" | "trial" | "joined" | "declined";

/**
 * How each old single state lands on the two axes.
 *
 * `passed` sets interest and leaves the conversation where it was, because rejecting somebody is
 * our opinion rather than a thing that happened between us. `declined` is the mirror: it is a
 * stage, because it is something they did.
 */
export const STATE_SPLIT: Record<string, { interest: Interest; stage: Stage }> = {
  seen: { interest: "none", stage: "seen" },
  shortlisted: { interest: "shortlisted", stage: "seen" },
  tentative: { interest: "tentative", stage: "seen" },
  contacted: { interest: "none", stage: "contacted" },
  replied: { interest: "none", stage: "replied" },
  trial: { interest: "shortlisted", stage: "trial" },
  joined: { interest: "shortlisted", stage: "joined" },
  passed: { interest: "passed", stage: "seen" },
  declined: { interest: "none", stage: "declined" },
};

function hasTable(db: DatabaseSync, name: string): boolean {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name) !==
    undefined
  );
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((r) => r.name === column);
}

export interface MigrationReport {
  readonly ran: boolean;
  readonly people: number;
  readonly contacts: number;
}

/**
 * Migrate in place if needed. Call before the schema file runs, so the legacy tables are still
 * the shape this expects.
 */
export function migrateToPeople(db: DatabaseSync): MigrationReport {
  const legacy = hasTable(db, "candidate") && hasColumn(db, "candidate", "state");
  if (!legacy) return { ran: false, people: 0, contacts: 0 };

  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS person (
      id INTEGER PRIMARY KEY,
      display_name TEXT NOT NULL,
      interest TEXT NOT NULL DEFAULT 'none',
      stage TEXT NOT NULL DEFAULT 'seen',
      follow_up_at TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    ) STRICT`);

    // One person per existing character. Declared mains merge them later; guessing here would
    // bake a heuristic into history that nobody can audit afterwards.
    const rows = db
      .prepare("SELECT key, display_name, state, first_seen_at FROM candidate ORDER BY key")
      .all() as { key: string; display_name: string; state: string; first_seen_at: string }[];

    const insertPerson = db.prepare(
      "INSERT INTO person (display_name, interest, stage, created_at) VALUES (?, ?, ?, ?)",
    );
    const personIdFor = new Map<string, number>();
    for (const row of rows) {
      const split = STATE_SPLIT[row.state] ?? { interest: "none", stage: "seen" };
      const result = insertPerson.run(
        row.display_name,
        split.interest,
        split.stage,
        row.first_seen_at,
      );
      personIdFor.set(row.key, Number(result.lastInsertRowid));
    }

    if (!hasColumn(db, "candidate", "person_id")) {
      db.exec("ALTER TABLE candidate ADD COLUMN person_id INTEGER");
    }
    const setPerson = db.prepare("UPDATE candidate SET person_id = ? WHERE key = ?");
    for (const [key, id] of personIdFor) setPerson.run(id, key);

    // contact moves from candidate_key to person_id, which needs a rebuild rather than an ALTER.
    let contacts = 0;
    if (hasTable(db, "contact") && hasColumn(db, "contact", "candidate_key")) {
      db.exec(`CREATE TABLE contact_new (
        id INTEGER PRIMARY KEY,
        person_id INTEGER NOT NULL,
        channel TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        note TEXT
      ) STRICT`);
      const old = db
        .prepare("SELECT candidate_key, channel, sent_at, note FROM contact ORDER BY id")
        .all() as {
        candidate_key: string;
        channel: string;
        sent_at: string;
        note: string | null;
      }[];
      const insertContact = db.prepare(
        "INSERT INTO contact_new (person_id, channel, sent_at, note) VALUES (?, ?, ?, ?)",
      );
      for (const c of old) {
        const id = personIdFor.get(c.candidate_key);
        if (id === undefined) continue;
        insertContact.run(id, c.channel, c.sent_at, c.note);
        contacts += 1;
      }
      db.exec("DROP TABLE contact");
      db.exec("ALTER TABLE contact_new RENAME TO contact");
    }

    // The old single state is now derived from two columns; keeping it invites divergence.
    db.exec("ALTER TABLE candidate DROP COLUMN state");

    db.exec("COMMIT");
    return { ran: true, people: personIdFor.size, contacts };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}
