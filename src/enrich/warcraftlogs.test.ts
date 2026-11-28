import { describe, expect, it } from "vitest";
import type { CandidateFacts } from "../sources/types.js";
import {
  applyParses,
  enrichWithParses,
  HEROIC,
  MYTHIC,
  metricFor,
  parsesFromResponse,
  QUERY,
  variablesFor,
} from "./warcraftlogs.js";

const BASE: CandidateFacts = {
  identity: { region: "eu", realm: "Tarren Mill", name: "Thistlebrook" },
  displayName: "Thistlebrook",
  venue: "discord",
  sourceRef: "t",
  seenAt: new Date("2026-11-28T09:00:00.000Z"),
  className: "Priest",
  spec: "Holy",
  role: "healer",
  itemLevel: 335,
  mythicPlusScore: null,
  raidProgress: null,
  mythicKills: null,
  parsePercentile: null,
  heroicParse: null,
  mythicParse: null,
  schedule: { kind: "unknown" },
  contacts: [],
  aliases: [],
  bio: null,
  listedAt: null,
};

const ok = (heroic: number | null, mythic: number | null) => ({
  data: {
    characterData: {
      character: {
        heroic: heroic === null ? null : { bestPerformanceAverage: heroic },
        mythic: mythic === null ? null : { bestPerformanceAverage: mythic },
      },
    },
  },
});

describe("the query", () => {
  it("asks both difficulties in one request", () => {
    expect(QUERY).toContain(`difficulty:${HEROIC}`);
    expect(QUERY).toContain(`difficulty:${MYTHIC}`);
  });

  it("uses the metric enum zoneRankings actually declares", () => {
    // The schema rejects CharacterRankingMetricType here; that one belongs to encounter rankings.
    expect(QUERY).toContain("CharacterPageRankingMetricType");
  });
});

describe("metricFor", () => {
  it("ranks healers on healing and everyone else on damage", () => {
    expect(metricFor(BASE)).toBe("hps");
    expect(metricFor({ ...BASE, role: "dps" })).toBe("dps");
    expect(metricFor({ ...BASE, role: "tank" })).toBe("dps");
  });
});

describe("variablesFor", () => {
  it("slugs the realm and upper-cases the region", () => {
    expect(variablesFor(BASE.identity, "hps")).toMatchObject({
      name: "Thistlebrook",
      realm: "tarren-mill",
      region: "EU",
    });
  });
});

describe("parsesFromResponse", () => {
  it("reads both percentiles", () => {
    expect(parsesFromResponse(ok(97.5, 84.44))).toEqual({ heroic: 97.5, mythic: 84.4 });
  });

  it("returns nulls for a character with no ranking at a difficulty", () => {
    expect(parsesFromResponse(ok(91, null))).toEqual({ heroic: 91, mythic: null });
  });

  it("returns nulls for a character Warcraft Logs does not know", () => {
    expect(parsesFromResponse({ data: { characterData: { character: null } } })).toEqual({
      heroic: null,
      mythic: null,
    });
  });

  it("throws on a GraphQL error rather than reporting zero parses", () => {
    expect(() => parsesFromResponse({ errors: [{ message: "bad metric" }] })).toThrow(/bad metric/);
  });
});

describe("applyParses", () => {
  it("prefers the Mythic parse as the headline number", () => {
    const merged = applyParses(BASE, { heroic: 99, mythic: 95 });
    expect(merged).toMatchObject({ heroicParse: 99, mythicParse: 95, parsePercentile: 95 });
  });

  it("falls back to Heroic when there is no Mythic parse", () => {
    expect(applyParses(BASE, { heroic: 91, mythic: null }).parsePercentile).toBe(91);
  });

  it("keeps a venue's own figure when Warcraft Logs has nothing", () => {
    const withVenue = { ...BASE, parsePercentile: 67.2 };
    expect(applyParses(withVenue, { heroic: null, mythic: null }).parsePercentile).toBe(67.2);
  });
});

describe("enrichWithParses", () => {
  it("merges parses for each candidate", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(ok(99, 95)), { status: 200 })) as unknown as typeof fetch;

    const result = await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0 });
    expect(result.enriched[0]?.mythicParse).toBe(95);
    expect(result.failed).toEqual([]);
  });

  it("names an unlogged candidate instead of dropping them", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(ok(null, null)), { status: 200 })) as unknown as typeof fetch;

    const result = await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0 });
    expect(result.enriched).toHaveLength(1);
    expect(result.failed[0]?.reason).toBe("no logs for this tier");
  });

  it("survives an HTTP failure without losing the candidate", async () => {
    const fetchImpl = (async () => new Response("", { status: 429 })) as unknown as typeof fetch;

    const result = await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0 });
    expect(result.enriched).toHaveLength(1);
    expect(result.failed[0]?.reason).toBe("HTTP 429");
  });
});

describe("the parse cache", () => {
  it("skips the request entirely for a cached candidate", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(JSON.stringify(ok(50, 40)), { status: 200 });
    }) as unknown as typeof fetch;

    const cache = new Map([["Thistlebrook", { heroic: 99, mythic: 95 }]]);
    const result = await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0, cache });

    expect(calls).toBe(0);
    expect(result.enriched[0]?.mythicParse).toBe(95);
  });

  it("fills the cache on a miss so the next sweep is free", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(ok(99, 95)), { status: 200 })) as unknown as typeof fetch;

    const cache = new Map<string, { heroic: number | null; mythic: number | null }>();
    await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0, cache });

    expect(cache.get("Thistlebrook")).toEqual({ heroic: 99, mythic: 95 });
  });

  it("does not cache a failed lookup, so a rate limit is retried later", async () => {
    const fetchImpl = (async () => new Response("", { status: 429 })) as unknown as typeof fetch;
    const cache = new Map<string, { heroic: number | null; mythic: number | null }>();

    await enrichWithParses([BASE], { token: "t", fetchImpl, delayMs: 0, cache });
    expect(cache.size).toBe(0);
  });
});
