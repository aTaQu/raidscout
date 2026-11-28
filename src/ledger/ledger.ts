import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SQLOutputValue } from "node:sqlite";
import { DatabaseSync } from "node:sqlite";
import type { Alias, CandidateKey, CharacterIdentity, Region } from "../identity/identity.js";
import { candidateKey, parseCandidateKey } from "../identity/identity.js";

export const CANDIDATE_STATES = [
  "seen",
  "shortlisted",
  /** A maybe. Keeps appearing in sweeps, but never gets a draft written until it is resolved. */
  "tentative",
  "contacted",
  "replied",
  "trial",
  "joined",
  /** We said no. */
  "passed",
  /**
   * They said no. Distinct from `passed` on purpose: a candidate who turned us down over timing
   * or a competing offer may be worth asking again next tier, whereas one we rejected is a
   * judgement that still stands. Collapsing the two loses the reason.
   */
  "declined",
] as const;
export type CandidateState = (typeof CANDIDATE_STATES)[number];

export type Venue = "raiderio" | "guildsofwow" | "discord" | "warcraftlogs";
export type ContactChannel = "discord" | "battlenet" | "guildsofwow" | "raiderio" | "in-game";

export interface Candidate {
  readonly key: CandidateKey;
  readonly region: Region;
  readonly realm: string;
  readonly name: string;
  readonly displayName: string;
  readonly state: CandidateState;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  /** When the venues' own inboxes were last checked for an existing thread. */
  readonly threadsCheckedAt: string | null;
}

export interface Sighting {
  readonly identity: CharacterIdentity;
  /** How the venue spelled the name, accents and capitals intact. Defaults to `identity.name`. */
  readonly displayName?: string;
  readonly venue: Venue;
  /** A post id, profile id or URL - enough to find the source again. */
  readonly sourceRef?: string;
  readonly aliases?: readonly Alias[];
  readonly at: Date;
}

export interface ContactRecord {
  readonly channel: ContactChannel;
  readonly at: Date;
  readonly note?: string;
}

/** One alias pointing at several candidates - probably the same person on an alt (ADR-0002). */
export interface AltLink {
  readonly alias: Alias;
  readonly candidates: readonly CandidateKey[];
}

type Row = Record<string, SQLOutputValue>;

const SCHEMA_URL = new URL("./schema.sql", import.meta.url);

/** Read a text column, failing loudly rather than letting a null reach the rest of the code. */
function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`ledger: column "${column}" is not text`);
  return value;
}

function toCandidate(row: Row): Candidate {
  return {
    key: text(row, "key") as CandidateKey,
    region: text(row, "region") as Region,
    realm: text(row, "realm"),
    name: text(row, "name"),
    displayName: text(row, "display_name"),
    state: text(row, "state") as CandidateState,
    firstSeenAt: text(row, "first_seen_at"),
    lastSeenAt: text(row, "last_seen_at"),
    threadsCheckedAt: typeof row.threads_checked_at === "string" ? row.threads_checked_at : null,
  };
}

export class Ledger {
  readonly #db: DatabaseSync;

  private constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /**
   * `path` defaults to an in-memory database, which is what the tests use.
   * A file path gets its directory created: the ledger lives under gitignored `data/`, which is
   * therefore absent on a fresh clone.
   */
  static async open(path = ":memory:"): Promise<Ledger> {
    if (path !== ":memory:") {
      await mkdir(dirname(path), { recursive: true });
    }
    const db = new DatabaseSync(path);
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(await readFile(SCHEMA_URL, "utf8"));
    return new Ledger(db);
  }

  close(): void {
    this.#db.close();
  }

  /**
   * Record that a candidate was seen on a venue. Idempotent on the candidate: a second sighting
   * updates `last_seen_at` and adds aliases without resetting state or `first_seen_at`.
   */
  recordSighting(sighting: Sighting): { key: CandidateKey; created: boolean } {
    const key = candidateKey(sighting.identity);
    const { realm, name } = parseCandidateKey(key);
    const seenAt = sighting.at.toISOString();
    const created = this.get(key) === null;

    if (created) {
      this.#db
        .prepare(
          `INSERT INTO candidate
             (key, region, realm, name, display_name, state, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, 'seen', ?, ?)`,
        )
        .run(
          key,
          sighting.identity.region,
          realm,
          name,
          sighting.displayName ?? sighting.identity.name,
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

  get(key: CandidateKey): Candidate | null {
    const row = this.#db.prepare("SELECT * FROM candidate WHERE key = ?").get(key) as
      | Row
      | undefined;
    return row === undefined ? null : toCandidate(row);
  }

  /**
   * Find candidates by character name alone. Returns every match, because the same name on two
   * realms is two people — the caller has to deal with more than one rather than take the first.
   */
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

  setState(key: CandidateKey, state: CandidateState): void {
    const { changes } = this.#db
      .prepare("UPDATE candidate SET state = ? WHERE key = ?")
      .run(state, key);
    if (changes === 0) throw new Error(`setState: no candidate "${key}"`);
  }

  recordContact(key: CandidateKey, contact: ContactRecord): void {
    if (this.get(key) === null) throw new Error(`recordContact: no candidate "${key}"`);
    this.#db
      .prepare("INSERT INTO contact (candidate_key, channel, sent_at, note) VALUES (?, ?, ?, ?)")
      .run(key, contact.channel, contact.at.toISOString(), contact.note ?? null);
    this.#db
      .prepare(
        `UPDATE candidate SET state = 'contacted'
          WHERE key = ? AND state IN ('seen', 'shortlisted')`,
      )
      .run(key);
  }

  /**
   * Record a conversation that already exists on a venue and was not started by this tool -
   * an officer's hand-written Raider.IO message, a Discord DM sent months ago. Backfilling these
   * is what stops the first sweep from offering a place to someone already mid-conversation.
   */
  recordExistingThread(key: CandidateKey, found: ContactRecord): void {
    this.recordContact(key, {
      ...found,
      note: found.note ?? "existing thread found on venue",
    });
  }

  /**
   * Note that the venue's own inbox was checked for this candidate and holds no thread.
   * Required before outreach: see `readyForOutreach`.
   */
  markThreadsChecked(key: CandidateKey, at: Date): void {
    const { changes } = this.#db
      .prepare("UPDATE candidate SET threads_checked_at = ? WHERE key = ?")
      .run(at.toISOString(), key);
    if (changes === 0) throw new Error(`markThreadsChecked: no candidate "${key}"`);
  }

  /** The question the whole ledger exists to answer. `null` means never contacted. */
  lastContactedAt(key: CandidateKey): Date | null {
    return this.lastContact(key)?.at ?? null;
  }

  /**
   * The most recent contact in full: when, through what, and any note.
   *
   * The channel matters as much as the date. "Written to three weeks ago" reads very differently
   * depending on whether that was a Discord DM they have certainly seen or an in-game mail that
   * may still be sitting unread.
   */
  lastContact(
    key: CandidateKey,
  ): { at: Date; channel: ContactChannel; note: string | null } | null {
    const row = this.#db
      .prepare(
        "SELECT sent_at, channel, note FROM contact WHERE candidate_key = ? ORDER BY sent_at DESC LIMIT 1",
      )
      .get(key) as Row | undefined;
    if (row === undefined) return null;
    return {
      at: new Date(text(row, "sent_at")),
      channel: text(row, "channel") as ContactChannel,
      note: typeof row.note === "string" ? row.note : null,
    };
  }

  /**
   * Candidates who still need their venue inbox checked before anyone drafts them a message.
   * A candidate re-enters this list whenever they are sighted again after the last check, because
   * a thread may have opened in between.
   */
  awaitingThreadCheck(): Candidate[] {
    return this.#live(
      `AND (c.threads_checked_at IS NULL OR c.threads_checked_at < c.last_seen_at)`,
    );
  }

  /**
   * Candidates cleared for an offer: never contacted, not passed on, and confirmed to have no
   * open thread on any venue since they were last seen. Draft from this list and no other.
   */
  readyForOutreach(): Candidate[] {
    return this.#live(
      `AND c.threads_checked_at IS NOT NULL AND c.threads_checked_at >= c.last_seen_at`,
    );
  }

  /** Uncontacted, still in play, newest sighting first - plus whatever the caller filters on. */
  #live(extraWhere: string): Candidate[] {
    const rows = this.#db
      .prepare(
        `SELECT c.* FROM candidate c
          WHERE NOT EXISTS (SELECT 1 FROM contact k WHERE k.candidate_key = c.key)
            AND c.state NOT IN ('passed', 'joined', 'declined')
            ${extraWhere}
          ORDER BY c.last_seen_at DESC`,
      )
      .all() as Row[];
    return rows.map(toCandidate);
  }

  suspectedAltLinks(): AltLink[] {
    const rows = this.#db
      .prepare(
        `SELECT kind, value, COUNT(*) AS n FROM alias
          GROUP BY kind, value HAVING n > 1 ORDER BY kind, value`,
      )
      .all() as Row[];
    return rows.map((row) => {
      const alias = { kind: text(row, "kind"), value: text(row, "value") } as Alias;
      return { alias, candidates: this.candidatesForAlias(alias) };
    });
  }
}
