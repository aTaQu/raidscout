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
      const days = evidence.days;
      if (days !== null) {
        const missing = raid.days.filter((day) => !days.includes(day));
        if (missing.length > 0) {
          return { verdict: "mismatch", reason: `not available ${missing.join(" or ")}` };
        }
      }

      if (evidence.startMinute === null || evidence.endMinute === null) {
        return { verdict: "unknown", reason: "raid days work, but no times given — ask" };
      }

      // An evening window like 20:30-02:00 wraps past midnight, so it covers [start, 24:00) plus
      // [00:00, end]. Comparing the raw numbers would read 20:30 > 02:00 as a backwards range and
      // wave the candidate through.
      const { startMinute: start, endMinute: end } = evidence;
      const covers =
        end > start
          ? start <= raid.startMinute && end >= raid.endMinute
          : raid.startMinute >= start || raid.endMinute <= end;

      if (!covers) {
        return {
          verdict: "mismatch",
          reason:
            days === null
              ? "stated hours do not cover the raid window"
              : "available on the right days, but not at the right hours",
        };
      }

      return {
        verdict: "matches",
        reason:
          days === null
            ? "stated hours cover the raid window, though they did not say which days"
            : "stated availability covers the full raid window",
      };
    }
  }
}
