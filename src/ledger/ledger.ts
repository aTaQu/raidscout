import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SQLOutputValue } from "node:sqlite";
import { DatabaseSync } from "node:sqlite";
import type { Alias, CandidateKey, CharacterIdentity, Region } from "../identity/identity.js";
import { candidateKey, parseCandidateKey } from "../identity/identity.js";
import type { Interest, Stage } from "./migrate.js";
import { migrateToPeople } from "./migrate.js";

export type { Interest, Stage } from "./migrate.js";

/** What we think of them. Ours alone; nothing they do changes it. */
export const INTERESTS = ["none", "shortlisted", "tentative", "passed"] as const;

/** Where the conversation got to. Theirs as much as ours. */
export const STAGES = ["seen", "contacted", "replied", "trial", "joined", "declined"] as const;

/**
 * Two axes rather than one.
 *
 * The first ledger had a single `state`, and it answered three different questions: our verdict,
 * the conversation's position, and their verdict. They competed for one slot, so logging a contact
 * overwrote a shortlist mark, and "they turned us down" had to be squeezed into the same enum as
 * "we like them". Splitting it makes "we want them, they have not answered" expressible, which is
 * the ordinary case (ADR-0005).
 */
export type Venue = "raiderio" | "guildsofwow" | "discord" | "warcraftlogs";
export type ContactChannel = "discord" | "battlenet" | "guildsofwow" | "raiderio" | "in-game";

export interface Person {
  readonly id: number;
  readonly displayName: string;
  readonly interest: Interest;
  readonly stage: Stage;
  readonly followUpAt: string | null;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface Candidate {
  readonly key: CandidateKey;
  readonly personId: number;
  readonly region: Region;
  readonly realm: string;
  readonly name: string;
  readonly displayName: string;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly threadsCheckedAt: string | null;
}

export interface Sighting {
  readonly identity: CharacterIdentity;
  readonly displayName?: string;
  readonly venue: Venue;
  readonly sourceRef?: string;
  readonly aliases?: readonly Alias[];
  readonly at: Date;
}

export interface ContactRecord {
  readonly channel: ContactChannel;
  readonly at: Date;
  readonly note?: string;
}

export interface StateChange {
  readonly at: string;
  readonly field: "interest" | "stage";
  readonly from: string | null;
  readonly to: string;
  readonly why: string | null;
}

/** One alias pointing at several candidates - probably the same person on an alt (ADR-0002). */
export interface AltLink {
  readonly alias: Alias;
  readonly candidates: readonly CandidateKey[];
}

type Row = Record<string, SQLOutputValue>;

const SCHEMA_URL = new URL("./schema.sql", import.meta.url);

function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`ledger: column "${column}" is not text`);
  return value;
}

function maybeText(row: Row, column: string): string | null {
  return typeof row[column] === "string" ? (row[column] as string) : null;
}

function toCandidate(row: Row): Candidate {
  return {
    key: text(row, "key") as CandidateKey,
    personId: Number(row.person_id),
    region: text(row, "region") as Region,
    realm: text(row, "realm"),
    name: text(row, "name"),
    displayName: text(row, "display_name"),
    firstSeenAt: text(row, "first_seen_at"),
    lastSeenAt: text(row, "last_seen_at"),
    threadsCheckedAt: maybeText(row, "threads_checked_at"),
  };
}

function toPerson(row: Row): Person {
  return {
    id: Number(row.id),
    displayName: text(row, "display_name"),
    interest: text(row, "interest") as Interest,
    stage: text(row, "stage") as Stage,
    followUpAt: maybeText(row, "follow_up_at"),
    note: maybeText(row, "note"),
    createdAt: text(row, "created_at"),
  };
}

export class Ledger {
  readonly #db: DatabaseSync;

  private constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /**
   * `path` defaults to an in-memory database, which is what the tests use.
   * An existing file is migrated to the person-centred schema before the schema file runs.
   */
  static async open(path = ":memory:"): Promise<Ledger> {
    if (path !== ":memory:") {
      await mkdir(dirname(path), { recursive: true });
    }
    const db = new DatabaseSync(path);
    migrateToPeople(db);
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(await readFile(SCHEMA_URL, "utf8"));
    return new Ledger(db);
  }

  close(): void {
    this.#db.close();
  }

  // ---------------------------------------------------------------- sightings

  /**
   * Record that a candidate was seen on a venue. Idempotent: a second sighting updates
   * `last_seen_at` and adds aliases without disturbing interest, stage or `first_seen_at`.
   * A character nobody has seen before gets a person of its own.
   */
  recordSighting(sighting: Sighting): { key: CandidateKey; created: boolean } {
    const key = candidateKey(sighting.identity);
    const { realm, name } = parseCandidateKey(key);
    const seenAt = sighting.at.toISOString();
    const created = this.get(key) === null;

    if (created) {
      const displayName = sighting.displayName ?? sighting.identity.name;
      const person = this.#db
        .prepare("INSERT INTO person (display_name, created_at) VALUES (?, ?)")
        .run(displayName, seenAt);
      this.#db
        .prepare(
          `INSERT INTO candidate
             (key, person_id, region, realm, name, display_name, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          key,
          Number(person.lastInsertRowid),
          sighting.identity.region,
          realm,
          name,
          displayName,
          seenAt,
          seenAt,
        );
    } else {
      this.#db
        .prepare("UPDATE candidate SET last_seen_at = ? WHERE key = ? AND last_seen_at < ?")
        .run(seenAt, key, seenAt);
    }

    this.#db
      .prepare(
        "INSERT INTO sighting (candidate_key, venue, source_ref, seen_at) VALUES (?, ?, ?, ?)",
      )
      .run(key, sighting.venue, sighting.sourceRef ?? null, seenAt);

    for (const alias of sighting.aliases ?? []) this.linkAlias(key, alias);

    return { key, created };
  }

  linkAlias(key: CandidateKey, alias: Alias): void {
    this.#db
      .prepare("INSERT OR IGNORE INTO alias (kind, value, candidate_key) VALUES (?, ?, ?)")
      .run(alias.kind, alias.value, key);
  }

  // ------------------------------------------------------------------ reading

  get(key: CandidateKey): Candidate | null {
    const row = this.#db.prepare("SELECT * FROM candidate WHERE key = ?").get(key) as
      | Row
      | undefined;
    return row === undefined ? null : toCandidate(row);
  }

  getPerson(id: number): Person | null {
    const row = this.#db.prepare("SELECT * FROM person WHERE id = ?").get(id) as Row | undefined;
    return row === undefined ? null : toPerson(row);
  }

  /** The person behind a character. */
  personFor(key: CandidateKey): Person | null {
    const row = this.#db
      .prepare("SELECT p.* FROM person p JOIN candidate c ON c.person_id = p.id WHERE c.key = ?")
      .get(key) as Row | undefined;
    return row === undefined ? null : toPerson(row);
  }

  /** Every character this person plays, in key order. */
  charactersOf(personId: number): Candidate[] {
    const rows = this.#db
      .prepare("SELECT * FROM candidate WHERE person_id = ? ORDER BY key")
      .all(personId) as Row[];
    return rows.map(toCandidate);
  }

  findByName(name: string): Candidate[] {
    const rows = this.#db
      .prepare("SELECT * FROM candidate WHERE name = ? ORDER BY key")
      .all(name.trim().toLowerCase()) as Row[];
    return rows.map(toCandidate);
  }

  candidatesForAlias(alias: Alias): CandidateKey[] {
    const rows = this.#db
      .prepare(
        "SELECT candidate_key FROM alias WHERE kind = ? AND value = ? ORDER BY candidate_key",
      )
      .all(alias.kind, alias.value) as Row[];
    return rows.map((row) => text(row, "candidate_key") as CandidateKey);
  }

  // ------------------------------------------------------------- the two axes

  #personIdOrThrow(key: CandidateKey, what: string): number {
    const person = this.personFor(key);
    if (person === null) throw new Error(`${what}: no candidate "${key}"`);
    return person.id;
  }

  #change(personId: number, field: "interest" | "stage", to: string, why: string | null): void {
    const current = this.getPerson(personId);
    if (current === null) throw new Error(`no person ${personId}`);
    const from = field === "interest" ? current.interest : current.stage;
    if (from === to) return;

    this.#db.prepare(`UPDATE person SET ${field} = ? WHERE id = ?`).run(to, personId);
    this.#db
      .prepare(
        "INSERT INTO state_change (person_id, at, field, from_value, to_value, why) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(personId, new Date().toISOString(), field, from, to, why);
  }

  setInterest(key: CandidateKey, interest: Interest, why?: string): void {
    this.#change(this.#personIdOrThrow(key, "setInterest"), "interest", interest, why ?? null);
  }

  setStage(key: CandidateKey, stage: Stage, why?: string): void {
    this.#change(this.#personIdOrThrow(key, "setStage"), "stage", stage, why ?? null);
  }

  /** Every recorded move on both axes, oldest first. */
  history(personId: number): StateChange[] {
    const rows = this.#db
      .prepare("SELECT * FROM state_change WHERE person_id = ? ORDER BY at, id")
      .all(personId) as Row[];
    return rows.map((row) => ({
      at: text(row, "at"),
      field: text(row, "field") as "interest" | "stage",
      from: maybeText(row, "from_value"),
      to: text(row, "to_value"),
      why: maybeText(row, "why"),
    }));
  }

  // ----------------------------------------------------------------- contacts

  /**
   * Log a message sent. Moves the conversation on but never touches interest — the whole point of
   * two axes is that writing to someone you shortlisted leaves them shortlisted.
   */
  recordContact(key: CandidateKey, contact: ContactRecord): void {
    const personId = this.#personIdOrThrow(key, "recordContact");
    this.#db
      .prepare("INSERT INTO contact (person_id, channel, sent_at, note) VALUES (?, ?, ?, ?)")
      .run(personId, contact.channel, contact.at.toISOString(), contact.note ?? null);

    const person = this.getPerson(personId);
    if (person?.stage === "seen") {
      this.#change(personId, "stage", "contacted", contact.note ?? null);
    }
  }

  recordExistingThread(key: CandidateKey, found: ContactRecord): void {
    this.recordContact(key, { ...found, note: found.note ?? "existing thread found on venue" });
  }

  lastContactedAt(key: CandidateKey): Date | null {
    return this.lastContact(key)?.at ?? null;
  }

  /**
   * The most recent contact in full: when, through what, and any note.
   *
   * The channel matters as much as the date. "Written to three weeks ago" reads very differently
   * for a Discord DM they have certainly seen than for in-game mail that may sit unread.
   */
  lastContact(
    key: CandidateKey,
  ): { at: Date; channel: ContactChannel; note: string | null } | null {
    const row = this.#db
      .prepare(
        `SELECT k.sent_at, k.channel, k.note FROM contact k
           JOIN candidate c ON c.person_id = k.person_id
          WHERE c.key = ? ORDER BY k.sent_at DESC LIMIT 1`,
      )
      .get(key) as Row | undefined;
    if (row === undefined) return null;
    return {
      at: new Date(text(row, "sent_at")),
      channel: text(row, "channel") as ContactChannel,
      note: maybeText(row, "note"),
    };
  }

  // -------------------------------------------------------------- follow-ups

  setFollowUp(key: CandidateKey, at: Date | null): void {
    const personId = this.#personIdOrThrow(key, "setFollowUp");
    this.#db
      .prepare("UPDATE person SET follow_up_at = ? WHERE id = ?")
      .run(at === null ? null : at.toISOString(), personId);
  }

  /**
   * People owed a chase. The loop a CRM exists for: without it a contacted candidate just sits,
   * which is how somebody went unanswered for a month and nobody noticed.
   */
  due(asOf: Date): Person[] {
    const rows = this.#db
      .prepare(
        `SELECT * FROM person
          WHERE follow_up_at IS NOT NULL AND follow_up_at <= ?
            AND stage NOT IN ('joined', 'declined') AND interest != 'passed'
          ORDER BY follow_up_at`,
      )
      .all(asOf.toISOString()) as Row[];
    return rows.map(toPerson);
  }

  /**
   * Conversations that have gone quiet with nothing scheduled, oldest first.
   *
   * Any stage that is not settled counts, not just `contacted`. A trial nobody has followed up on
   * and a reply nobody answered are the same silent drop one step further along, and they are the
   * ones most expensive to lose — someone who answered is someone who was interested.
   *
   * This is the safety net for the deliberate absence of an automatic chase date: nothing books a
   * follow-up on your behalf (ADR-0006), so something has to notice when none was booked.
   */
  goneQuiet(asOf: Date, days: number): Person[] {
    const cutoff = new Date(asOf.getTime() - days * 86_400_000).toISOString();
    const rows = this.#db
      .prepare(
        `SELECT p.*, MAX(k.sent_at) AS last_sent FROM person p
           JOIN contact k ON k.person_id = p.id
          WHERE p.stage NOT IN ('joined', 'declined')
            AND p.follow_up_at IS NULL AND p.interest != 'passed'
          GROUP BY p.id HAVING last_sent < ?
          ORDER BY last_sent`,
      )
      .all(cutoff) as Row[];
    return rows.map(toPerson);
  }

  // ------------------------------------------------------------ outreach gate

  markThreadsChecked(key: CandidateKey, at: Date): void {
    const { changes } = this.#db
      .prepare("UPDATE candidate SET threads_checked_at = ? WHERE key = ?")
      .run(at.toISOString(), key);
    if (changes === 0) throw new Error(`markThreadsChecked: no candidate "${key}"`);
  }

  awaitingThreadCheck(): Candidate[] {
    return this.#live(
      "AND (c.threads_checked_at IS NULL OR c.threads_checked_at < c.last_seen_at)",
    );
  }

  readyForOutreach(): Candidate[] {
    return this.#live(
      "AND c.threads_checked_at IS NOT NULL AND c.threads_checked_at >= c.last_seen_at",
    );
  }

  #live(extraWhere: string): Candidate[] {
    const rows = this.#db
      .prepare(
        `SELECT c.* FROM candidate c JOIN person p ON p.id = c.person_id
          WHERE NOT EXISTS (SELECT 1 FROM contact k WHERE k.person_id = p.id)
            AND p.stage NOT IN ('joined', 'declined')
            AND p.interest != 'passed'
            ${extraWhere}
          ORDER BY c.last_seen_at DESC`,
      )
      .all() as Row[];
    return rows.map(toCandidate);
  }

  // --------------------------------------------------------------- identity

  suspectedAltLinks(): AltLink[] {
    const rows = this.#db
      .prepare(
        `SELECT a.kind, a.value, COUNT(DISTINCT c.person_id) AS people FROM alias a
           JOIN candidate c ON c.key = a.candidate_key
          GROUP BY a.kind, a.value HAVING people > 1 ORDER BY a.kind, a.value`,
      )
      .all() as Row[];
    return rows.map((row) => {
      const alias = { kind: text(row, "kind"), value: text(row, "value") } as Alias;
      return { alias, candidates: this.candidatesForAlias(alias) };
    });
  }

  /**
   * Declare two characters the same person and merge them.
   *
   * `mainKey` keeps its person; the alt's characters move across, as do its contacts and history.
   * Interest and stage take whichever side is further along, because a merge should never lose a
   * decision — if either side was shortlisted or contacted, the merged person is.
   *
   * Only ever called with something authoritative, such as Raider.IO's declared main. A shared
   * handle merely suggests, and suggestions go to `suspectedAltLinks` for a human (ADR-0004).
   */
  mergeCharacters(mainKey: CandidateKey, altKey: CandidateKey): { personId: number } {
    const main = this.personFor(mainKey);
    const alt = this.personFor(altKey);
    if (main === null) throw new Error(`mergeCharacters: no candidate "${mainKey}"`);
    if (alt === null) throw new Error(`mergeCharacters: no candidate "${altKey}"`);
    if (main.id === alt.id) return { personId: main.id };

    const interestRank = (i: Interest) => INTERESTS.indexOf(i);
    const stageRank = (s: Stage) => STAGES.indexOf(s);
    const interest =
      interestRank(alt.interest) > interestRank(main.interest) ? alt.interest : main.interest;
    const stage = stageRank(alt.stage) > stageRank(main.stage) ? alt.stage : main.stage;

    this.#db.prepare("UPDATE candidate SET person_id = ? WHERE person_id = ?").run(main.id, alt.id);
    this.#db.prepare("UPDATE contact SET person_id = ? WHERE person_id = ?").run(main.id, alt.id);
    this.#db
      .prepare("UPDATE state_change SET person_id = ? WHERE person_id = ?")
      .run(main.id, alt.id);
    this.#db.prepare("DELETE FROM person WHERE id = ?").run(alt.id);

    this.#change(main.id, "interest", interest, `merged ${altKey}`);
    this.#change(main.id, "stage", stage, `merged ${altKey}`);
    return { personId: main.id };
  }

  /**
   * Undo a merge for one character, giving it a person of its own again.
   *
   * Merging is a judgement and judgements are sometimes wrong, so it has to be reversible. The
   * new person starts fresh: shared contacts stay with the original, because we cannot know which
   * of them was really about this character.
   */
  splitCharacter(key: CandidateKey): { personId: number } {
    const candidate = this.get(key);
    if (candidate === null) throw new Error(`splitCharacter: no candidate "${key}"`);
    const siblings = this.charactersOf(candidate.personId);
    if (siblings.length <= 1) return { personId: candidate.personId };

    const person = this.#db
      .prepare("INSERT INTO person (display_name, created_at) VALUES (?, ?)")
      .run(candidate.displayName, new Date().toISOString());
    const newId = Number(person.lastInsertRowid);
    this.#db.prepare("UPDATE candidate SET person_id = ? WHERE key = ?").run(newId, key);
    return { personId: newId };
  }

  // --------------------------------------------------------------- pipeline

  /** Everyone whose conversation has started, for the pipeline view. */
  inFlight(): Person[] {
    const rows = this.#db
      .prepare(
        `SELECT * FROM person
          WHERE (stage != 'seen' OR interest IN ('shortlisted', 'tentative'))
            AND interest != 'passed'
          ORDER BY CASE stage
            WHEN 'trial' THEN 0 WHEN 'replied' THEN 1 WHEN 'contacted' THEN 2
            WHEN 'joined' THEN 3 WHEN 'declined' THEN 4 ELSE 5 END, display_name`,
      )
      .all() as Row[];
    return rows.map(toPerson);
  }
}
