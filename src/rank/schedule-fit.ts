/**
 * Does this candidate's stated availability cover our raid window?
 *
 * The daytime slot is the whole proposition, so this is the one judgement that must never be
 * fudged. A candidate who cannot make Wednesday and Thursday 11:30-14:30 is not a weaker
 * candidate, they are not a candidate — and someone we simply have not asked is neither.
 * Those are three different answers and this returns three different answers.
 */

import type { RaidWindow } from "../config/guild.js";
import type { ScheduleEvidence } from "../sources/types.js";

export type ScheduleVerdict = "matches" | "mismatch" | "unknown";

export interface ScheduleFit {
  readonly verdict: ScheduleVerdict;
  /** One line fit for a portfolio card. */
  readonly reason: string;
}

/**
 * Note what this deliberately does NOT do: turn "unknown" into a number so it can be averaged
 * into a score. Ranking treats the three verdicts as separate groups instead, because a halfway
 * score would let a strong unknown outrank a confirmed match, which is exactly backwards for a
 * guild whose scarce resource is people who can play at midday.
 */
export function scheduleFit(evidence: ScheduleEvidence, raid: RaidWindow): ScheduleFit {
  switch (evidence.kind) {
    case "venue-filtered":
      return {
        verdict: "matches",
        reason: `availability already matches — ${evidence.venue} filtered on our schedule`,
      };

    case "unknown":
      return { verdict: "unknown", reason: "availability not stated — ask before anything else" };

    case "declared": {
      const coversDays = raid.days.every((day) => evidence.days.includes(day));
      if (!coversDays) {
        const missing = raid.days.filter((day) => !evidence.days.includes(day));
        return { verdict: "mismatch", reason: `not available ${missing.join(" or ")}` };
      }

      if (evidence.startMinute === null || evidence.endMinute === null) {
        return { verdict: "unknown", reason: "raid days work, but no times given — ask" };
      }

      const coversWindow =
        evidence.startMinute <= raid.startMinute && evidence.endMinute >= raid.endMinute;
      return coversWindow
        ? { verdict: "matches", reason: "stated availability covers the full raid window" }
        : { verdict: "mismatch", reason: "stated hours do not cover the raid window" };
    }
  }
}
