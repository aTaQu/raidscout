/**
 * What a source hands downstream: one candidate as a venue described them.
 *
 * Sources never judge. They normalise, and they are honest about what the venue did not say —
 * every optional field here is genuinely absent on some venue, and `null` has to survive all the
 * way to the portfolio rather than being quietly defaulted.
 */

import type { Role, Weekday } from "../config/guild.js";
import type { Alias, CharacterIdentity } from "../identity/identity.js";
import type { Venue } from "../ledger/ledger.js";

/**
 * How much the venue tells us about whether this person can make our raid window.
 *
 * `venue-filtered` is the strong case and it is not a guess: Raider.IO and Warcraft Logs both run
 * the guild's own saved schedule as a server-side filter, so anything they return has already
 * declared matching availability. The Discord feeds forward every post regardless, which is what
 * `unknown` means — right class, unasked question.
 */
export type ScheduleEvidence =
  | { readonly kind: "venue-filtered"; readonly venue: Venue }
  | {
      readonly kind: "declared";
      /** `null` when the text gave times but never said which days. */
      readonly days: readonly Weekday[] | null;
      readonly startMinute: number | null;
      readonly endMinute: number | null;
    }
  | { readonly kind: "unknown" };

export interface ContactPoint {
  /**
   * `raiderio` means the venue's own message thread rather than a handle. It is always available
   * for a candidate found through Raider.IO, and it is how every conversation in the backfill was
   * started — so a Raider.IO candidate is never unreachable, even with an empty caption.
   */
  readonly kind: "discord" | "battlenet" | "email" | "in-game" | "raiderio" | "other";
  readonly value: string;
}

export interface CandidateFacts {
  readonly identity: CharacterIdentity;
  readonly displayName: string;
  readonly venue: Venue;
  readonly sourceRef: string;
  readonly seenAt: Date;
  /**
   * The realm slug exactly as the venue spells it, where the venue gave one.
   *
   * Not the same as the key's slug. Candidate keys strip accents so a realm written
   * "Confrerie du Thorium" on Discord and sent as a slug by Raider.IO resolve to one candidate.
   * Raider.IO's own slug keeps the accent, so re-deriving it for an API call produces a realm
   * that does not exist. Use this for lookups and the key's slug for identity.
   */
  readonly venueRealmSlug?: string | null;

  readonly className: string | null;
  readonly spec: string | null;
  readonly role: Role | null;
  readonly itemLevel: number | null;
  readonly mythicPlusScore: number | null;
  /** Free text as the venue phrased it, e.g. "4/8 M" or "8/8 Heroic". */
  readonly raidProgress: string | null;
  /** Mythic bosses killed in the current tier, where the venue gave a number. */
  readonly mythicKills: number | null;
  /** Best historical parse percentile — the strongest of the two below, or a venue's own figure. */
  readonly parsePercentile: number | null;
  /** Best Heroic parse percentile for the current tier, from Warcraft Logs. */
  readonly heroicParse: number | null;
  /** Best Mythic parse percentile for the current tier. The one that actually counts. */
  readonly mythicParse: number | null;

  readonly schedule: ScheduleEvidence;
  readonly contacts: readonly ContactPoint[];
  readonly aliases: readonly Alias[];
  readonly bio: string | null;
  /** When the candidate last refreshed their advert, if the venue says. */
  readonly listedAt: Date | null;
}

export function roleFromString(value: string | null | undefined): Role | null {
  switch ((value ?? "").toLowerCase()) {
    case "healer":
    case "healing":
      return "healer";
    case "tank":
      return "tank";
    case "dps":
      return "dps";
    default:
      return null;
  }
}
