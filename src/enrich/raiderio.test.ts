import { describe, expect, it } from "vitest";
import { candidateKey } from "../identity/identity.js";
import type { CandidateFacts } from "../sources/types.js";
import { applyProfile, enrichAll, parseProfile, profileUrl } from "./raiderio.js";

const BASE: CandidateFacts = {
  identity: { region: "eu", realm: "Tarren Mill", name: "Thistlebrook" },
  displayName: "Thistlebrook",
  venue: "discord",
  sourceRef: "feed:x",
  seenAt: new Date("2026-11-28T09:00:00.000Z"),
  className: null,
  spec: null,
  role: null,
  itemLevel: null,
  mythicPlusScore: null,
  raidProgress: "6/8 M",
  mythicKills: 6,
  parsePercentile: null,
  heroicParse: null,
  mythicParse: null,
  schedule: { kind: "unknown" },
  contacts: [],
  aliases: [],
  bio: null,
  listedAt: null,
};

const PROFILE = {
  name: "Thistlebrook",
  realm: "Tarren Mill",
  class: "Priest",
  active_spec_name: "Holy",
  active_spec_role: "HEALING",
  guild: null,
  gear: { item_level_equipped: 334.6 },
  mythic_plus_scores_by_season: [{ scores: { all: 3511.1 } }],
};

describe("profileUrl", () => {
  it("uses the public v1 endpoint, not the site", () => {
    expect(profileUrl(BASE.identity)).toContain("https://raider.io/api/v1/characters/profile");
  });

  it("slugs the realm and encodes the name", () => {
    const url = profileUrl({ region: "eu", realm: "Tarren Mill", name: "Saürfang" });
    expect(url).toContain("realm=tarren-mill");
    expect(url).toContain("name=Sa%C3%BCrfang");
  });
});

describe("applyProfile", () => {
  it("fills in what the venue did not say", () => {
    const merged = applyProfile(BASE, parseProfile(PROFILE));
    expect(merged).toMatchObject({
      className: "Priest",
      spec: "Holy",
      role: "healer",
      itemLevel: 335,
      mythicPlusScore: 3511.1,
    });
  });

  it("keeps venue-only facts the API does not carry", () => {
    const merged = applyProfile(BASE, parseProfile(PROFILE));
    expect(merged.raidProgress).toBe("6/8 M");
    expect(merged.schedule).toEqual({ kind: "unknown" });
  });

  it("does not wipe a known value when the API omits it", () => {
    const sparse = parseProfile({ name: "x", realm: "y", class: null });
    const merged = applyProfile({ ...BASE, className: "Mage", itemLevel: 320 }, sparse);
    expect(merged.className).toBe("Mage");
    expect(merged.itemLevel).toBe(320);
  });
});

describe("enrichAll", () => {
  it("merges every candidate it can fetch", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(PROFILE), { status: 200 })) as unknown as typeof fetch;

    const result = await enrichAll([BASE], { fetchImpl, delayMs: 0 });
    expect(result.enriched[0]?.className).toBe("Priest");
    expect(result.failed).toEqual([]);
  });

  it("keeps a candidate the API rejects, and names the failure", async () => {
    const fetchImpl = (async () => new Response("", { status: 403 })) as unknown as typeof fetch;

    const result = await enrichAll([BASE], { fetchImpl, delayMs: 0 });
    expect(result.enriched).toHaveLength(1);
    expect(result.enriched[0]?.className).toBeNull();
    expect(result.failed).toEqual([{ name: "Thistlebrook", reason: "HTTP 403" }]);
  });

  it("survives a network error without losing the candidate", async () => {
    const fetchImpl = (async () => {
      throw new Error("socket hang up");
    }) as unknown as typeof fetch;

    const result = await enrichAll([BASE], { fetchImpl, delayMs: 0 });
    expect(result.enriched).toHaveLength(1);
    expect(result.failed[0]?.reason).toBe("socket hang up");
  });
});

describe("the realm slug used for lookups", () => {
  it("prefers the venue's own slug, accents and all", () => {
    // Raider.IO keeps the accent: confrerie-du-thorium is a 422, the accented form is real.
    const url = profileUrl(
      { region: "eu", realm: "Confrérie du Thorium", name: "Goldysham" },
      "confrérie-du-thorium",
    );
    expect(decodeURIComponent(url)).toContain("realm=confrérie-du-thorium");
  });

  it("falls back to deriving one when the venue gave none", () => {
    const url = profileUrl({ region: "eu", realm: "Tarren Mill", name: "X" }, null);
    expect(url).toContain("realm=tarren-mill");
  });

  it("keeps the accent when deriving one, because the stripped form is a 400", () => {
    // A Discord post gives the realm's display name, never a slug. Stripping the accent here is
    // what made Drakedög and Goldysham of Confrérie du Thorium unenrichable.
    const url = profileUrl({ region: "eu", realm: "Confrérie du Thorium", name: "Drakedög" }, null);
    expect(decodeURIComponent(url)).toContain("realm=confrérie-du-thorium");
  });

  it("still keys that realm without the accent, so the two sightings dedupe", () => {
    expect(candidateKey({ region: "eu", realm: "Confrérie du Thorium", name: "Drakedög" })).toBe(
      "eu/confrerie-du-thorium/drakedög",
    );
  });
});
