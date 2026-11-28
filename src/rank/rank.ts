/**
 * Order candidates, and say why.
 *
 * The ordering is the cheap part. The reasons are the product: a raid leader deciding who to
 * spend a message on needs to see the argument, not a number they would have to trust blindly.
 * Every ranked candidate therefore carries the sentences that put it where it is.
 */

import type { GuildConfig, RosterNeed } from "../config/guild.js";
import { matchNeed } from "../config/guild.js";
import type { CandidateState } from "../ledger/ledger.js";
import type { CandidateFacts } from "../sources/types.js";
import type { ScheduleFit } from "./schedule-fit.js";
import { scheduleFit } from "./schedule-fit.js";

/**
 * Which pile a candidate lands in. These are groups rather than one continuous score because the
 * differences between them are differences in kind: "can play at midday and fills our gap" and
 * "might be able to play at midday" are not two points on a scale.
 */
export type Group = "ready" | "ask-availability" | "no-need" | "wrong-schedule";

export const GROUP_ORDER: readonly Group[] = [
  "ready",
  "ask-availability",
  "no-need",
  "wrong-schedule",
];

export interface RankedCandidate {
  readonly facts: CandidateFacts;
  readonly fit: ScheduleFit;
  readonly need: RosterNeed | null;
  readonly group: Group;
  /** Already contacted, with the date, where the ledger knows. */
  readonly contactedAt: Date | null;
  /** What the ledger says about them, if anything. `passed` here means a human said no. */
  readonly state: CandidateState | null;
  /** The channel the last message went out on, where the ledger recorded one. */
  readonly contactVia: string | null;
  readonly reasons: readonly string[];
  readonly quality: number;
}

export interface RankOptions {
  readonly guild: GuildConfig;
  /** Lookup into the ledger. Returns null for someone never contacted. */
  readonly lastContactedAt?: (facts: CandidateFacts) => Date | null;
  /** Lookup into the ledger. Returns null for someone the ledger has never seen. */
  readonly stateOf?: (facts: CandidateFacts) => CandidateState | null;
  /** How we last reached them. A date alone does not say whether they can have seen it. */
  readonly contactVia?: (facts: CandidateFacts) => string | null;
  readonly now?: Date;
}

/**
 * A rough 0-100 composite used only to break ties inside a group.
 *
 * Deliberately crude. Parse percentile is the most honest signal of the three because it is
 * already normalised against other players of the same spec; Mythic+ score and kill count are
 * supporting evidence. None of this decides a group — it only orders within one.
 */
export function qualityScore(facts: CandidateFacts): number {
  const parts: number[] = [];
  if (facts.parsePercentile !== null) parts.push(Math.min(100, facts.parsePercentile));
  if (facts.mythicPlusScore !== null)
    parts.push(Math.min(100, (facts.mythicPlusScore / 4500) * 100));
  if (facts.mythicKills !== null) parts.push(Math.min(100, (facts.mythicKills / 8) * 100));
  if (parts.length === 0) return 0;
  return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
}

function daysAgo(from: Date, now: Date): number {
  return Math.floor((now.getTime() - from.getTime()) / 86_400_000);
}

function buildReasons(
  facts: CandidateFacts,
  fit: ScheduleFit,
  need: RosterNeed | null,
  guild: GuildConfig,
  contactedAt: Date | null,
  via: string | null,
  now: Date,
): string[] {
  const reasons: string[] = [];

  if (need !== null) {
    reasons.push(
      need.priority === 1
        ? `fills a gap you named — you want ${need.note}`
        : `possible fit — ${need.note}`,
    );
  } else if (facts.role !== null) {
    reasons.push(`${facts.role} — not a role you asked for`);
  }

  reasons.push(fit.reason);

  if (facts.parsePercentile !== null) {
    reasons.push(`${facts.parsePercentile.toFixed(1)} best historical parse percentile`);
  }
  if (facts.raidProgress !== null) {
    const same = facts.raidProgress.replace(/\s+/g, " ") === guild.progression;
    reasons.push(same ? `${facts.raidProgress} — same progression as you` : facts.raidProgress);
  }
  if (facts.mythicPlusScore !== null) {
    reasons.push(`M+ ${Math.round(facts.mythicPlusScore)}`);
  }
  if (facts.listedAt !== null) {
    const age = daysAgo(facts.listedAt, now);
    reasons.push(age <= 0 ? "listed today" : `listed ${age} day${age === 1 ? "" : "s"} ago`);
  }
  if (facts.contacts.length === 0) {
    reasons.push("no contact details on the advert");
  }
  if (contactedAt !== null) {
    const when = contactedAt.toISOString().slice(0, 10);
    reasons.push(
      via === null ? `already contacted ${when}` : `already contacted via ${via}, ${when}`,
    );
  }

  return reasons;
}

export function rankCandidates(
  candidates: readonly CandidateFacts[],
  options: RankOptions,
): RankedCandidate[] {
  const now = options.now ?? new Date();
  const lookup = options.lastContactedAt ?? (() => null);
  const stateLookup = options.stateOf ?? (() => null);
  const viaLookup = options.contactVia ?? (() => null);

  const ranked = candidates.map<RankedCandidate>((facts) => {
    const fit = scheduleFit(facts.schedule, options.guild.raid);
    const need = matchNeed(options.guild, facts.className, facts.role);
    const contactedAt = lookup(facts);
    const state = stateLookup(facts);
    const contactVia = viaLookup(facts);

    const group: Group =
      fit.verdict === "mismatch"
        ? "wrong-schedule"
        : need === null || need.priority === 3
          ? "no-need"
          : fit.verdict === "matches"
            ? "ready"
            : "ask-availability";

    return {
      facts,
      fit,
      need,
      group,
      contactedAt,
      state,
      contactVia,
      quality: qualityScore(facts),
      reasons: buildReasons(facts, fit, need, options.guild, contactedAt, contactVia, now),
    };
  });

  return ranked.sort((a, b) => {
    const byGroup = GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group);
    if (byGroup !== 0) return byGroup;

    const priority = (r: RankedCandidate) => r.need?.priority ?? 9;
    const byNeed = priority(a) - priority(b);
    if (byNeed !== 0) return byNeed;

    if (b.quality !== a.quality) return b.quality - a.quality;
    return a.facts.displayName.localeCompare(b.facts.displayName);
  });
}

/**
 * States that mean no draft should be written.
 *
 * `tentative` is in here for the opposite reason to the rest: not because the answer is settled
 * but because it explicitly is not. A maybe that gets auto-drafted stops being a maybe.
 */
const SETTLED: readonly CandidateState[] = [
  "passed",
  "joined",
  "declined",
  "contacted",
  "replied",
  "trial",
  "tentative",
];

/** States where the answer is final: the candidate should not appear in a sweep again at all. */
const CLOSED: readonly CandidateState[] = ["passed", "joined", "declined"];

/**
 * Split off candidates whose story is over.
 *
 * Someone passed on is not a weak candidate to be ranked low — they are a decision already made,
 * and putting them back on the page invites making it twice. They come out of the list entirely.
 * The count is kept so a sweep can say how many it hid rather than quietly shrinking.
 */
export function partitionDecided(ranked: readonly RankedCandidate[]): {
  visible: RankedCandidate[];
  hidden: RankedCandidate[];
} {
  const visible: RankedCandidate[] = [];
  const hidden: RankedCandidate[] = [];
  for (const candidate of ranked) {
    if (candidate.state !== null && CLOSED.includes(candidate.state)) hidden.push(candidate);
    else visible.push(candidate);
  }
  return { visible, hidden };
}

/**
 * Candidates worth drafting a message to.
 *
 * Three conditions, and the third is the one that bites: schedule-confirmed, never contacted, and
 * **not already settled in the ledger**. Grouping is computed from a candidate's facts alone, so a
 * blacklisted player still ranks as "ready" — they are, after all, still a schedule-matched healer.
 * Without this filter the next sweep writes them a friendly note.
 */
export function draftable(ranked: readonly RankedCandidate[]): RankedCandidate[] {
  return ranked.filter(
    (r) =>
      r.group === "ready" &&
      r.contactedAt === null &&
      (r.state === null || !SETTLED.includes(r.state)),
  );
}
