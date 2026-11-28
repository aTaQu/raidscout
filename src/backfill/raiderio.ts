/**
 * Load conversations that happened before the ledger existed.
 *
 * Officers were messaging Raider.IO matches by hand for weeks. Until those threads are in the
 * ledger, `readyForOutreach()` will happily offer a place to someone who is already mid-reply.
 * This is the one-off import that closes that gap; it is safe to re-run.
 */

import { parseCandidateKey } from "../identity/identity.js";
import type { Ledger } from "../ledger/ledger.js";
import type { BackfilledThread } from "../sources/raiderio/threads.js";

export interface BackfillSummary {
  /** Threads written to the ledger. */
  readonly imported: number;
  /** Candidates that did not exist in the ledger before this run. */
  readonly created: number;
  /** Threads where the candidate wrote back. */
  readonly replied: number;
}

export function applyRaiderioBackfill(
  ledger: Ledger,
  threads: readonly BackfilledThread[],
): BackfillSummary {
  let created = 0;
  let replied = 0;

  for (const thread of threads) {
    const { created: isNew } = ledger.recordSighting({
      identity: parseCandidateKey(thread.key),
      displayName: thread.displayName,
      venue: "raiderio",
      sourceRef: `thread:${thread.threadId}`,
      aliases: thread.aliases,
      at: thread.contactedAt,
    });
    if (isNew) created += 1;

    ledger.recordExistingThread(thread.key, {
      channel: "raiderio",
      at: thread.contactedAt,
      note: `backfilled Raider.IO thread ${thread.threadId}${thread.closed ? " (closed)" : ""}`,
    });

    // Order matters: recordExistingThread moves 'seen' to 'contacted', so promote afterwards.
    if (thread.theyReplied) {
      ledger.setStage(thread.key, "replied", "they wrote back in the backfilled thread");
      replied += 1;
    }
  }

  return { imported: threads.length, created, replied };
}
