import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { candidatesFromSearch } from "./search.js";

const PAYLOAD: unknown = JSON.parse(
  readFileSync(new URL("../../../fixtures/raiderio/search-sample.json", import.meta.url), "utf8"),
);
const SEEN = new Date("2026-11-28T09:00:00.000Z");

describe("candidatesFromSearch", () => {
  it("reads every match", () => {
    expect(candidatesFromSearch(PAYLOAD, SEEN).map((c) => c.displayName)).toEqual([
      "Thistlebrook",
      "Brackenfel",
    ]);
  });

  it("carries class, spec, role and a rounded item level", () => {
    const [first] = candidatesFromSearch(PAYLOAD, SEEN);
    expect(first).toMatchObject({
      className: "Shaman",
      spec: "Restoration",
      role: "healer",
      itemLevel: 335,
    });
  });

  it("takes the current season's Mythic+ score", () => {
    const [first] = candidatesFromSearch(PAYLOAD, SEEN);
    expect(first?.mythicPlusScore).toBe(4252);
  });

  it("treats a result as availability-matched, because the search filtered on our schedule", () => {
    for (const candidate of candidatesFromSearch(PAYLOAD, SEEN)) {
      expect(candidate.schedule).toEqual({ kind: "venue-filtered", venue: "raiderio" });
    }
  });

  it("lifts a Discord handle out of the caption and puts it first", () => {
    const [first] = candidatesFromSearch(PAYLOAD, SEEN);
    expect(first?.contacts[0]).toEqual({ kind: "discord", value: "thistle5617" });
  });

  it("always offers Raider.IO's own messaging, which is how the venue is contacted", () => {
    // Every conversation in the backfill was a Raider.IO message thread. A candidate from this
    // venue is never unreachable, even with an empty caption.
    for (const candidate of candidatesFromSearch(PAYLOAD, SEEN)) {
      const site = candidate.contacts.find((c) => c.kind === "raiderio");
      expect(site?.value).toContain("raiderio.com/characters/eu/");
    }
  });

  it("still reaches a candidate whose caption holds no handle", () => {
    const second = candidatesFromSearch(PAYLOAD, SEEN)[1];
    expect(second?.contacts).toEqual([
      { kind: "raiderio", value: "https://raiderio.com/characters/eu/kazzak/Brackenfel" },
    ]);
    expect(second?.bio).toBe("Old warrior, multiple CE since Shadowlands");
  });

  it("records when the advert was published, for freshness", () => {
    const [first] = candidatesFromSearch(PAYLOAD, SEEN);
    expect(first?.listedAt?.toISOString()).toBe("2026-11-19T17:56:51.000Z");
  });

  it("references the recruitment profile so the source can be found again", () => {
    const [first] = candidatesFromSearch(PAYLOAD, SEEN);
    expect(first?.sourceRef).toBe("profile:359640");
  });

  it("rejects a payload that is not a search response", () => {
    expect(() => candidatesFromSearch({ nope: true }, SEEN)).toThrow();
  });
});
