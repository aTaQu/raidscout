import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import { scheduleFit } from "../rank/schedule-fit.js";
import { availabilityFromText, parseDays, parseTimeRange } from "./availability.js";

const RAID = SUBSTITUTE.raid;
const verdict = (text: string) => scheduleFit(availabilityFromText(text), RAID).verdict;

describe("parseDays", () => {
  it("reads a comma list", () => {
    expect(parseDays("wednesday, thursday and saturday")).toEqual(["wed", "thu", "sat"]);
  });

  it("reads short forms", () => {
    expect(parseDays("weds and thurs")).toEqual(["wed", "thu"]);
  });

  it("expands a range", () => {
    expect(parseDays("Mon-Thu 19:00-23:00")).toEqual(["mon", "tue", "wed", "thu"]);
  });

  it("expands a range that wraps the week", () => {
    expect(parseDays("fri-mon")).toEqual(["fri", "sat", "sun", "mon"]);
  });

  it("understands 'every day' and 'weekdays'", () => {
    expect(parseDays("available every day")).toHaveLength(7);
    expect(parseDays("weekdays only")).toEqual(["mon", "tue", "wed", "thu", "fri"]);
  });

  it("returns null when no day is named", () => {
    expect(parseDays("raid between 20:30-02 servertime")).toBeNull();
  });
});

describe("parseTimeRange", () => {
  it("reads 24-hour ranges", () => {
    expect(parseTimeRange("19:00-23:00")).toEqual({ start: 1140, end: 1380 });
  });

  it("reads bare hours", () => {
    expect(parseTimeRange("raid between 20:30-02 servertime")).toEqual({ start: 1230, end: 120 });
  });

  it("reads am/pm", () => {
    expect(parseTimeRange("available 10am to 3pm")).toEqual({ start: 600, end: 900 });
  });

  it("handles 12am and 12pm correctly", () => {
    expect(parseTimeRange("12am-12pm")).toEqual({ start: 0, end: 720 });
  });

  it("returns null when there is no range", () => {
    expect(parseTimeRange("I like raiding")).toBeNull();
    expect(parseTimeRange("few CE, HoF titles. lf s3 raid")).toBeNull();
  });

  it("rejects impossible clock values", () => {
    expect(parseTimeRange("25:00-99:00")).toBeNull();
  });
});

describe("availabilityFromText", () => {
  it("says unknown for a bio with no times", () => {
    expect(availabilityFromText("few CE, HoF titles. lf s3 raid")).toEqual({ kind: "unknown" });
  });

  it("says unknown for empty or missing text", () => {
    expect(availabilityFromText(null)).toEqual({ kind: "unknown" });
    expect(availabilityFromText("   ")).toEqual({ kind: "unknown" });
  });

  it("refuses to read times quoted in a timezone it cannot convert", () => {
    // "5pm pst" is a real pattern and silently treating it as CET would be an 8-hour error.
    expect(availabilityFromText("raid 5pm-10pm PST")).toEqual({ kind: "unknown" });
  });

  it("accepts server time, which is the zone the raid window uses", () => {
    const result = availabilityFromText("raid between 20:30-02 servertime");
    expect(result.kind).toBe("declared");
  });
});

describe("the verdicts these produce", () => {
  it("rules out the evening raider the daytime slot exists to filter", () => {
    expect(verdict("Raid between 20:30-02 servertime")).toBe("mismatch");
  });

  it("rules out a Mon-Thu evening raider even though the days fit", () => {
    expect(verdict("Mon-Thu 19:00-23:00 servertime")).toBe("mismatch");
  });

  it("accepts someone free across the whole midday window", () => {
    expect(verdict("free wednesday and thursday 10:00-16:00")).toBe("matches");
  });

  it("rules out someone free on the wrong days", () => {
    expect(verdict("only fri and sat, 11:00-15:00")).toBe("mismatch");
  });

  it("falls back to unknown rather than guessing from a vague bio", () => {
    expect(verdict("flexible, happy to raid whenever")).toBe("unknown");
  });

  it("judges on hours alone when no days are named", () => {
    expect(verdict("I can play 09:00-17:00 servertime")).toBe("matches");
  });
});
