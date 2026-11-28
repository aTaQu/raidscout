import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import { scheduleFit } from "./schedule-fit.js";

const RAID = SUBSTITUTE.raid;

describe("scheduleFit", () => {
  it("trusts a venue that filtered on our schedule", () => {
    const fit = scheduleFit({ kind: "venue-filtered", venue: "raiderio" }, RAID);
    expect(fit.verdict).toBe("matches");
    expect(fit.reason).toContain("raiderio");
  });

  it("reports an unasked candidate as unknown, not as a weak match", () => {
    expect(scheduleFit({ kind: "unknown" }, RAID).verdict).toBe("unknown");
  });

  it("accepts declared availability that covers both days and the whole window", () => {
    const fit = scheduleFit(
      { kind: "declared", days: ["wed", "thu", "fri"], startMinute: 600, endMinute: 1200 },
      RAID,
    );
    expect(fit.verdict).toBe("matches");
  });

  it("rejects a candidate missing one of the raid days", () => {
    const fit = scheduleFit(
      { kind: "declared", days: ["wed", "fri"], startMinute: 600, endMinute: 1200 },
      RAID,
    );
    expect(fit.verdict).toBe("mismatch");
    expect(fit.reason).toContain("thu");
  });

  it("rejects an evening raider whose days line up", () => {
    // The common case: free Wed and Thu, but from 19:00. Days alone would have passed them.
    const fit = scheduleFit(
      { kind: "declared", days: ["wed", "thu"], startMinute: 19 * 60, endMinute: 23 * 60 },
      RAID,
    );
    expect(fit.verdict).toBe("mismatch");
  });

  it("rejects availability that starts in time but finishes early", () => {
    const fit = scheduleFit(
      { kind: "declared", days: ["wed", "thu"], startMinute: 11 * 60, endMinute: 13 * 60 },
      RAID,
    );
    expect(fit.verdict).toBe("mismatch");
  });

  it("asks rather than guesses when days fit but no hours are given", () => {
    const fit = scheduleFit(
      { kind: "declared", days: ["wed", "thu"], startMinute: null, endMinute: null },
      RAID,
    );
    expect(fit.verdict).toBe("unknown");
  });
});
