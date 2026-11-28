/**
 * Parse percentiles from Warcraft Logs v2.
 *
 * What a candidate actually does on a boss, rather than what gear they are wearing. Item level
 * and Mythic+ score say how much they play; a parse says how well.
 *
 * Both difficulties are fetched in one request per character, because Heroic and Mythic answer
 * different questions. A Mythic parse is the real signal. A Heroic one still tells you something
 * about someone who has not raided Mythic this tier — and nothing at all about someone who has,
 * since they stopped running Heroic months ago.
 *
 * Network lives in `fetchToken` and `fetchParses`; parsing and merging either side are pure.
 * Every payload crosses a zod schema: `zoneRankings` is declared as an untyped `JSON` scalar, so
 * the GraphQL types describe the envelope and promise nothing about the contents.
 */

import { z } from "zod";
import type { CharacterIdentity } from "../identity/identity.js";
import { realmSlug } from "../identity/identity.js";
import type { CandidateFacts } from "../sources/types.js";

const TOKEN_URL = "https://www.warcraftlogs.com/oauth/token";
const API_URL = "https://www.warcraftlogs.com/api/v2/client";

/** The Venomous Abyss. Difficulty 4 is Heroic, 5 is Mythic. */
export const CURRENT_ZONE = 53;
export const HEROIC = 4;
export const MYTHIC = 5;

const tokenSchema = z.object({ access_token: z.string() });

/** `zoneRankings` is a JSON scalar; only the one field we use is modelled. */
const rankingsSchema = z
  .object({ bestPerformanceAverage: z.number().nullable().optional() })
  .nullable();

const responseSchema = z.object({
  data: z
    .object({
      characterData: z
        .object({
          character: z
            .object({ heroic: rankingsSchema, mythic: rankingsSchema })
            .nullable()
            .optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

export interface Parses {
  readonly heroic: number | null;
  readonly mythic: number | null;
}

// The metric enum on zoneRankings is CharacterPageRankingMetricType, which is a different type
// from the CharacterRankingMetricType used by encounter rankings. The schema rejects the wrong one.
export const QUERY = `query($name:String!,$realm:String!,$region:String!,$zone:Int!,$metric:CharacterPageRankingMetricType!){
  characterData{
    character(name:$name, serverSlug:$realm, serverRegion:$region){
      heroic: zoneRankings(zoneID:$zone, difficulty:${HEROIC}, metric:$metric)
      mythic: zoneRankings(zoneID:$zone, difficulty:${MYTHIC}, metric:$metric)
    }
  }
}`;

/** Healers are ranked on healing; everyone else on damage. */
export function metricFor(facts: CandidateFacts): "hps" | "dps" {
  return facts.role === "healer" ? "hps" : "dps";
}

export function variablesFor(identity: CharacterIdentity, metric: string) {
  return {
    name: identity.name,
    realm: realmSlug(identity.realm),
    region: identity.region.toUpperCase(),
    zone: CURRENT_ZONE,
    metric,
  };
}

/** Pull the two percentiles out of a response, rounded to one decimal. */
export function parsesFromResponse(payload: unknown): Parses {
  const parsed = responseSchema.parse(payload);
  if (parsed.errors !== undefined && parsed.errors.length > 0) {
    throw new Error(parsed.errors.map((e) => e.message).join("; "));
  }
  const character = parsed.data?.characterData?.character ?? null;
  const round = (v: number | null | undefined) =>
    typeof v === "number" ? Math.round(v * 10) / 10 : null;
  return {
    heroic: round(character?.heroic?.bestPerformanceAverage),
    mythic: round(character?.mythic?.bestPerformanceAverage),
  };
}

export function applyParses(facts: CandidateFacts, parses: Parses): CandidateFacts {
  return {
    ...facts,
    heroicParse: parses.heroic,
    mythicParse: parses.mythic,
    // Keep the single headline number pointing at the stronger evidence.
    parsePercentile: parses.mythic ?? parses.heroic ?? facts.parsePercentile,
  };
}

export async function fetchToken(
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error(`token request failed: HTTP ${response.status}`);
  return tokenSchema.parse(await response.json()).access_token;
}

export interface ParseEnrichResult {
  readonly enriched: CandidateFacts[];
  readonly failed: { readonly name: string; readonly reason: string }[];
}

/**
 * Look up every candidate's parses. A character Warcraft Logs cannot find comes back with nulls
 * and is named in `failed` rather than dropped — plenty of real candidates have simply never been
 * logged, and that is information, not an error to hide.
 */
export async function enrichWithParses(
  candidates: readonly CandidateFacts[],
  options: {
    token: string;
    fetchImpl?: typeof fetch;
    delayMs?: number;
    /**
     * Previously fetched parses, keyed however the caller keys candidates. A hit skips the
     * request entirely.
     *
     * Parses move when someone raids, which is at most twice a week — refetching all of them on
     * every sweep is what earns a 429, and re-running a sweep to tweak the page layout should
     * not cost anybody's rate limit.
     */
    cache?: Map<string, Parses>;
    keyOf?: (facts: CandidateFacts) => string;
  },
): Promise<ParseEnrichResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const delay = options.delayMs ?? 250;
  const cache = options.cache;
  const keyOf = options.keyOf ?? ((f: CandidateFacts) => f.displayName);
  const enriched: CandidateFacts[] = [];
  const failed: { name: string; reason: string }[] = [];

  for (const facts of candidates) {
    const cached = cache?.get(keyOf(facts));
    if (cached !== undefined) {
      enriched.push(applyParses(facts, cached));
      continue;
    }
    try {
      const response = await doFetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: QUERY,
          variables: variablesFor(facts.identity, metricFor(facts)),
        }),
      });
      if (!response.ok) {
        failed.push({ name: facts.displayName, reason: `HTTP ${response.status}` });
        enriched.push(facts);
      } else {
        const parses = parsesFromResponse(await response.json());
        if (parses.heroic === null && parses.mythic === null) {
          failed.push({ name: facts.displayName, reason: "no logs for this tier" });
        }
        cache?.set(keyOf(facts), parses);
        enriched.push(applyParses(facts, parses));
      }
    } catch (error) {
      failed.push({ name: facts.displayName, reason: (error as Error).message });
      enriched.push(facts);
    }
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  }

  return { enriched, failed };
}
