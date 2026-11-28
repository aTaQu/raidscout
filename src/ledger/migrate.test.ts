import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrateToPeople, STATE_SPLIT } from "./migrate.js";

/** The schema as it was before people existed, so the migration is tested against the real shape. */
function legacy(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE candidate (
    key TEXT PRIMARY KEY, region TEXT NOT NULL, realm TEXT NOT NULL, name TEXT NOT NULL,
    display_name TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'seen',
    first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, threads_checked_at TEXT
  ) STRICT`);
  db.exec(`CREATE TABLE contact (
    id INTEGER PRIMARY KEY, candidate_key TEXT NOT NULL, channel TEXT NOT NULL,
    sent_at TEXT NOT NULL, note TEXT
  ) STRICT`);
  return db;
}

function addCandidate(db: DatabaseSync, key: string, state: string, name = key): void {
  db.prepare(
    `INSERT INTO candidate (key, region, realm, name, display_name, state, first_seen_at, last_seen_at)
     VALUES (?, 'eu', 'kazzak', ?, ?, ?, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
  ).run(key, name, name, state);
}

describe("STATE_SPLIT", () => {
  it("puts our verdict on interest and their move on stage", () => {
    expect(STATE_SPLIT.passed).toEqual({ interest: "passed", stage: "seen" });
    expect(STATE_SPLIT.declined).toEqual({ interest: "none", stage: "declined" });
  });

  it("keeps a shortlist as a shortlist rather than a conversation", () => {
    expect(STATE_SPLIT.shortlisted).toEqual({ interest: "shortlisted", stage: "seen" });
  });

  it("treats a trial or a join as implying we wanted them", () => {
    expect(STATE_SPLIT.trial?.interest).toBe("shortlisted");
    expect(STATE_SPLIT.joined?.interest).toBe("shortlisted");
  });

  it("covers every state the old ledger could hold", () => {
    for (const state of [
      "seen",
      "shortlisted",
      "tentative",
      "contacted",
      "replied",
      "trial",
      "joined",
      "passed",
      "declined",
    ]) {
      expect(STATE_SPLIT[state], state).toBeDefined();
    }
  });
});

describe("migrateToPeople", () => {
  it("does nothing to an already-migrated database", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE person (id INTEGER PRIMARY KEY) STRICT");
    expect(migrateToPeople(db).ran).toBe(false);
    db.close();
  });

  it("gives every character a person of its own", () => {
    const db = legacy();
    addCandidate(db, "eu/kazzak/one", "seen");
    addCandidate(db, "eu/kazzak/two", "contacted");

    const report = migrateToPeople(db);

    expect(report).toMatchObject({ ran: true, people: 2 });
    const people = db.prepare("SELECT COUNT(*) n FROM person").get() as { n: number };
    expect(people.n).toBe(2);
    db.close();
  });

  it("splits the old state across both axes", () => {
    const db = legacy();
    addCandidate(db, "eu/kazzak/picked", "shortlisted");
    migrateToPeople(db);

    const row = db
      .prepare(
        "SELECT p.interest, p.stage FROM person p JOIN candidate c ON c.person_id = p.id WHERE c.key = ?",
      )
      .get("eu/kazzak/picked") as { interest: string; stage: string };

    expect(row).toEqual({ interest: "shortlisted", stage: "seen" });
    db.close();
  });

  it("carries contacts across and loses none", () => {
    const db = legacy();
    addCandidate(db, "eu/kazzak/talked", "contacted");
    db.prepare(
      "INSERT INTO contact (candidate_key, channel, sent_at, note) VALUES (?, 'discord', '2026-11-02T00:00:00.000Z', 'hello')",
    ).run("eu/kazzak/talked");

    const report = migrateToPeople(db);

    expect(report.contacts).toBe(1);
    const kept = db.prepare("SELECT person_id, note FROM contact").get() as {
      person_id: number;
      note: string;
    };
    expect(kept.note).toBe("hello");
    const owner = db
      .prepare("SELECT person_id FROM candidate WHERE key = ?")
      .get("eu/kazzak/talked") as { person_id: number };
    expect(kept.person_id).toBe(owner.person_id);
    db.close();
  });

  it("drops the old state column so the two axes cannot diverge from it", () => {
    const db = legacy();
    addCandidate(db, "eu/kazzak/one", "seen");
    migrateToPeople(db);

    const cols = (db.prepare("PRAGMA table_info(candidate)").all() as { name: string }[]).map(
      (c) => c.name,
    );
    expect(cols).not.toContain("state");
    expect(cols).toContain("person_id");
    db.close();
  });

  it("is safe to run twice", () => {
    const db = legacy();
    addCandidate(db, "eu/kazzak/one", "seen");

    expect(migrateToPeople(db).ran).toBe(true);
    expect(migrateToPeople(db).ran).toBe(false);
    const people = db.prepare("SELECT COUNT(*) n FROM person").get() as { n: number };
    expect(people.n).toBe(1);
    db.close();
  });
});
