import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { candidatesFromFeed, roleFromSpec, splitSpecAndClass } from "./feed.js";

const TEXT = readFileSync(
  new URL("../../../fixtures/discord/feed-sample.txt", import.meta.url),
  "utf8",
);
const OPTS = { currentTier: "The Venomous Abyss", seenAt: new Date("2026-11-28T09:00:00.000Z") };

describe("splitSpecAndClass", () => {
  it("takes the last word as the class", () => {
    expect(splitSpecAndClass("Holy Priest")).toEqual({ spec: "Holy", className: "Priest" });
  });

  it("handles two-word specs", () => {
    expect(splitSpecAndClass("Beast Mastery Hunter")).toEqual({
      spec: "Beast Mastery",
      className: "Hunter",
    });
  });

  it("copes with a bare class name", () => {
    expect(splitSpecAndClass("Priest")).toEqual({ spec: null, className: "Priest" });
  });

  it("keeps two-word classes whole", () => {
    // Regression: the last-word rule made these a Hunter and a Knight, which got the wrong
    // colour, the wrong icon, and the wrong answer when matching roster needs.
    expect(splitSpecAndClass("Havoc Demon Hunter")).toEqual({
      spec: "Havoc",
      className: "Demon Hunter",
    });
    expect(splitSpecAndClass("Blood Death Knight")).toEqual({
      spec: "Blood",
      className: "Death Knight",
    });
  });

  it("handles a two-word class with a two-word spec", () => {
    expect(splitSpecAndClass("Devourer Demon Hunter")).toEqual({
      spec: "Devourer",
      className: "Demon Hunter",
    });
  });

  it("handles a two-word class with no spec given", () => {
    expect(splitSpecAndClass("Demon Hunter")).toEqual({ spec: null, className: "Demon Hunter" });
  });

  it("does not mistake a two-word spec for a two-word class", () => {
    expect(splitSpecAndClass("Beast Mastery Hunter")).toEqual({
      spec: "Beast Mastery",
      className: "Hunter",
    });
  });
});

describe("roleFromSpec", () => {
  it("reads healers, tanks and dps from the spec", () => {
    expect(roleFromSpec("Holy")).toBe("healer");
    expect(roleFromSpec("Restoration")).toBe("healer");
    expect(roleFromSpec("Protection")).toBe("tank");
    expect(roleFromSpec("Guardian")).toBe("tank");
    expect(roleFromSpec("Beast Mastery")).toBe("dps");
  });

  it("separates the same class's healer and tank specs", () => {
    // Paladin is the trap: Holy heals, Protection tanks, Retribution neither.
    expect(roleFromSpec("Holy")).toBe("healer");
    expect(roleFromSpec("Protection")).toBe("tank");
    expect(roleFromSpec("Retribution")).toBe("dps");
  });

  it("returns null when the spec is unknown", () => {
    expect(roleFromSpec(null)).toBeNull();
  });
});

describe("candidatesFromFeed", () => {
  it("reads every distinct card and skips bot chatter", () => {
    const found = candidatesFromFeed(TEXT, OPTS);
    expect(found.map((c) => c.displayName)).toEqual([
      "Thistlebrook",
      "Ombrelune",
      "Brackenfel",
      "Duskhollow",
      "Larkspur",
    ]);
  });

  it("does not list the same player twice when they repost", () => {
    const found = candidatesFromFeed(TEXT, OPTS);
    expect(found.filter((c) => c.displayName === "Thistlebrook")).toHaveLength(1);
  });

  it("pulls class, spec, role and item level off the header", () => {
    const [first] = candidatesFromFeed(TEXT, OPTS);
    expect(first).toMatchObject({
      className: "Priest",
      spec: "Holy",
      role: "healer",
      itemLevel: 335,
    });
  });

  it("takes progression from the current tier, not the other raids listed", () => {
    const [first] = candidatesFromFeed(TEXT, OPTS);
    expect(first?.raidProgress).toBe("6/8 M");
    expect(first?.mythicKills).toBe(6);
  });

  it("counts a heroic-only clear as zero mythic kills", () => {
    const warlock = candidatesFromFeed(TEXT, OPTS)[1];
    expect(warlock?.raidProgress).toBe("8/8 H");
    expect(warlock?.mythicKills).toBe(0);
  });

  it("lifts a Discord handle out of the bio", () => {
    const [first] = candidatesFromFeed(TEXT, OPTS);
    expect(first?.contacts).toEqual([{ kind: "discord", value: "thistle5617" }]);
    expect(first?.aliases).toEqual([{ kind: "discord", value: "thistle5617" }]);
  });

  it("reads a bio that runs over several lines", () => {
    // Regression: players routinely put the account name on one line and the handle on the next.
    // Reading only the first line lost the handle and made the candidate look unreachable.
    const larkspur = candidatesFromFeed(TEXT, OPTS).find((c) => c.displayName === "Larkspur");
    expect(larkspur?.bio).toBe("Acc: Larkspur#2258 Discord: larkspur");
    // Both routes, Discord first: a card that gives an account name and a handle gives us two
    // ways to reach them, and the faster one should lead.
    expect(larkspur?.contacts).toEqual([
      { kind: "discord", value: "larkspur" },
      { kind: "battlenet", value: "larkspur#2258" },
    ]);
  });

  it("stops the bio at External Sites rather than swallowing the links", () => {
    const larkspur = candidatesFromFeed(TEXT, OPTS).find((c) => c.displayName === "Larkspur");
    expect(larkspur?.bio).not.toContain("Armory");
  });

  it("leaves contacts empty when the card carries no bio", () => {
    const warlock = candidatesFromFeed(TEXT, OPTS)[1];
    expect(warlock?.bio).toBeNull();
    expect(warlock?.contacts).toEqual([]);
  });

  it("leaves availability unknown when the bio does not state times", () => {
    const thistlebrook = candidatesFromFeed(TEXT, OPTS)[0];
    expect(thistlebrook?.schedule).toEqual({ kind: "unknown" });
  });

  it("reads raid times out of the bio when the player wrote them", () => {
    // The feed never filters on schedule, but players often say so themselves. Catching it turns
    // "ask them" into a decision, which for an evening raider saves the message entirely.
    const dusk = candidatesFromFeed(TEXT, OPTS).find((c) => c.displayName === "Duskhollow");
    expect(dusk?.schedule).toEqual({
      kind: "declared",
      days: null,
      startMinute: 1230,
      endMinute: 120,
    });
  });

  it("keys an accented realm the way Blizzard slugs it", () => {
    const warlock = candidatesFromFeed(TEXT, OPTS)[1];
    expect(warlock?.identity.realm).toBe("Confrérie du Thorium");
    expect(warlock?.sourceRef).toContain("confrérie du thorium");
  });

  it("returns nothing for text with no cards", () => {
    expect(candidatesFromFeed("just some chatter\nand a reminder", OPTS)).toEqual([]);
  });
});
