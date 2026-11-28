/**
 * Raider.IO recruitment message threads -> backfill records.
 *
 * Pure parsing. Nothing here fetches: the payloads are captured by the operator in their own
 * browser session (ADR-0001) and handed in as JSON. See `docs/backfill-raiderio.md`.
 *
 * The shape is Raider.IO's private messaging payload, so every field is treated as untrusted and
 * crosses a zod schema before use. Fields we do not rely on are deliberately not modelled.
 */

import { z } from "zod";
import type { Alias, CandidateKey } from "../../identity/identity.js";
import { candidateKey, isRegion, normaliseAlias } from "../../identity/identity.js";

/** `/api/messages/list` - the thread index, enough to know which detail payloads to capture. */
export const threadIndexSchema = z.object({
  threads: z.array(
    z.object({
      id: z.number().int(),
      subject: z.string(),
      type: z.string(),
      created_at: z.string(),
      closed_at: z.string().nullable().optional(),
      threadRecipients: z
        .array(
          z.object({
            entityType: z.string(),
            id: z.number().int(),
            relation: z.string(),
            name: z.string(),
          }),
        )
        .default([]),
    }),
  ),
});

/** `/api/threads/list?id=<id>` - carries the counterpart's character, which the index does not. */
export const threadDetailSchema = z.object({
  thread: z.object({
    id: z.number().int(),
    subject: z.string(),
    type: z.string(),
    closed_at: z.union([z.string(), z.null()]).optional(),
  }),
  recipients: z
    .array(
      z.object({
        entityType: z.string(),
        id: z.number().int(),
        name: z.string(),
        yourself: z.boolean().optional(),
      }),
    )
    .default([]),
  posts: z.array(
    z.object({
      author: z.string(),
      published_at: z.string(),
      content: z.string().default(""),
      deleted_at: z.unknown().optional(),
    }),
  ),
  participantProfiles: z.object({
    character_profile: z
      .object({
        name: z.string(),
        realm: z.object({ slug: z.string(), name: z.string() }),
        region: z.object({ slug: z.string() }),
      })
      .nullable()
      .optional(),
  }),
});

export type ThreadIndex = z.infer<typeof threadIndexSchema>;
export type ThreadDetail = z.infer<typeof threadDetailSchema>;

export interface ThreadStub {
  readonly id: number;
  /** The Raider.IO account on the other side, if the thread names one. */
  readonly counterpartUserId: number | null;
  readonly counterpartName: string | null;
}

/** A conversation that already happened, reduced to what the ledger needs. */
export interface BackfilledThread {
  readonly threadId: number;
  readonly key: CandidateKey;
  /** The character's name as Raider.IO spells it. */
  readonly displayName: string;
  readonly aliases: readonly Alias[];
  /** When the conversation started. A thread existing at all is what blocks a second offer. */
  readonly contactedAt: Date;
  /** True when anyone outside `ourAuthors` posted - the difference between silence and a reply. */
  readonly theyReplied: boolean;
  /** False when they opened the thread, or when nobody recognisable as us ever posted. */
  readonly initiatedByUs: boolean;
  readonly closed: boolean;
}

/** A thread that exists but cannot be keyed to a character, so the ledger cannot hold it. */
export interface SkippedThread {
  readonly threadId: number;
  readonly subject: string;
  readonly counterpartName: string | null;
  readonly reason: string;
}

export class ThreadParseError extends Error {}

/** Thread ids worth fetching detail for: recruitment threads only. */
export function recruitmentThreadStubs(payload: unknown): ThreadStub[] {
  const parsed = threadIndexSchema.parse(payload);
  return parsed.threads
    .filter((thread) => thread.type === "recruitment")
    .map((thread) => {
      const other = thread.threadRecipients.find(
        (recipient) => recipient.entityType === "user" && recipient.relation === "recipient",
      );
      return {
        id: thread.id,
        counterpartUserId: other?.id ?? null,
        counterpartName: other?.name ?? null,
      };
    });
}

/**
 * Reduce one captured thread to a backfill record.
 *
 * `ourAuthors` are the post-author names that are us (the officer usernames). A post by anyone
 * else counts as a reply. Getting this list wrong is the one way this misreads a thread, so it is
 * required rather than guessed.
 */
export function backfilledThread(
  payload: unknown,
  ourAuthors: readonly string[],
): BackfilledThread {
  const detail = threadDetailSchema.parse(payload);
  const character = detail.participantProfiles.character_profile;

  if (character === null || character === undefined) {
    throw new ThreadParseError(
      `thread ${detail.thread.id}: no character profile, so it cannot be keyed to a candidate`,
    );
  }

  const region = character.region.slug.toLowerCase();
  if (!isRegion(region)) {
    throw new ThreadParseError(`thread ${detail.thread.id}: unknown region "${region}"`);
  }

  const posts = detail.posts.filter(
    (post) => post.deleted_at === null || post.deleted_at === undefined,
  );
  if (posts.length === 0) {
    throw new ThreadParseError(`thread ${detail.thread.id}: no posts`);
  }

  const ours = new Set(ourAuthors.map((name) => name.toLowerCase()));
  const sorted = [...posts].sort((a, b) => a.published_at.localeCompare(b.published_at));
  const opener = sorted[0] as (typeof sorted)[number];

  // Deliberately not "our first post". Officers post under Raider.IO vanity aliases, so the set of
  // names that are us is never reliably complete - and a thread whose only author we fail to
  // recognise is still a conversation this candidate is in. Dropping it would put them back in the
  // outreach queue, which is the one outcome this whole import exists to prevent.
  const contactedAt = new Date(opener.published_at);

  const aliases: Alias[] = [];
  const counterpart = detail.recipients.find(
    (recipient) => recipient.entityType === "user" && recipient.yourself !== true,
  );
  const accountAlias =
    counterpart === undefined ? null : normaliseAlias("raiderio", String(counterpart.id));
  if (accountAlias !== null) aliases.push(accountAlias);

  return {
    threadId: detail.thread.id,
    key: candidateKey({ region, realm: character.realm.slug, name: character.name }),
    displayName: character.name,
    aliases,
    contactedAt,
    theyReplied: sorted.some((post) => !ours.has(post.author.toLowerCase())),
    initiatedByUs: ours.has(opener.author.toLowerCase()),
    closed: typeof detail.thread.closed_at === "string",
  };
}

/**
 * Parse a captured batch, keeping the unkeyable threads as explicit skips rather than dropping
 * them. A skip is a person we have definitely spoken to and cannot record - the operator needs to
 * see that list, not have it swallowed.
 */
export function backfillThreads(
  payloads: readonly unknown[],
  ourAuthors: readonly string[],
): { threads: BackfilledThread[]; skipped: SkippedThread[] } {
  const threads: BackfilledThread[] = [];
  const skipped: SkippedThread[] = [];

  for (const payload of payloads) {
    try {
      threads.push(backfilledThread(payload, ourAuthors));
    } catch (error) {
      if (!(error instanceof ThreadParseError)) throw error;
      const detail = threadDetailSchema.safeParse(payload);
      const counterpart = detail.success
        ? (detail.data.recipients.find((r) => r.entityType === "user" && r.yourself !== true)
            ?.name ?? null)
        : null;
      skipped.push({
        threadId: detail.success ? detail.data.thread.id : -1,
        subject: detail.success ? detail.data.thread.subject : "(unparseable)",
        counterpartName: counterpart,
        reason: error.message,
      });
    }
  }

  return { threads, skipped };
}
