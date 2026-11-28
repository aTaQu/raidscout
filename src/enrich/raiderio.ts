/**
 * Enrichment from Raider.IO's PUBLIC API.
 *
 * This is the documented, key-free API at `/api/v1/...`, which the Terms of Use explicitly carve
 * out of their no-automation clause (ADR-0001). It is the one Raider.IO surface this project may
 * call on a schedule. The site's internal endpoints remain off limits.
 *
 * Network lives in `fetchProfile` and nowhere else; the parsing and merging either side of it are
 * pure and tested against fixtures.
 */

import { z } from "zod";
import type { CharacterIdentity } from "../identity/identity.js";
import { venueRealmSlug } from "../identity/identity.js";
import type { CandidateFacts } from "../sources/types.js";
import { roleFromString } from "../sources/types.js";

const BASE = "https://raider.io/api/v1/characters/profile";
const FIELDS = "gear,mythic_plus_scores_by_season:current";

export const profileSchema = z.object({
  name: z.string(),
  realm: z.string(),
  class: z.string().nullable().optional(),
  active_spec_name: z.string().nullable().optional(),
  active_spec_role: z.string().nullable().optional(),
  guild: z.object({ name: z.string() }).nullable().optional(),
  gear: z.object({ item_level_equipped: z.number().nullable().optional() }).nullable().optional(),
  mythic_plus_scores_by_season: z
    .array(z.object({ scores: z.object({ all: z.number().nullable().optional() }) }))
    .nullable()
    .optional(),
});

export type RaiderioProfile = z.infer<typeof profileSchema>;

/**
 * `slug` is the venue's own realm slug when it gave one; otherwise one is derived.
 *
 * Either way the accents stay. Raider.IO's slug for Confrérie du Thorium is
 * `confrérie-du-thorium`, and the stripped form answers 400 "Failed to find realm" — which is
 * why `venueRealmSlug` exists alongside the accent-stripping `realmSlug` used for keys.
 */
export function profileUrl(identity: CharacterIdentity, slug?: string | null): string {
  const params = new URLSearchParams({
    region: identity.region,
    realm: slug ?? venueRealmSlug(identity.realm),
    name: identity.name,
    fields: FIELDS,
  });
  return `${BASE}?${params.toString()}`;
}

export function parseProfile(payload: unknown): RaiderioProfile {
  return profileSchema.parse(payload);
}

/** Merge what the API knows over what the venue said. Venue values win only where the API is silent. */
export function applyProfile(facts: CandidateFacts, profile: RaiderioProfile): CandidateFacts {
  const ilvl = profile.gear?.item_level_equipped;
  const score = profile.mythic_plus_scores_by_season?.[0]?.scores.all;

  return {
    ...facts,
    className: profile.class ?? facts.className,
    spec: profile.active_spec_name ?? facts.spec,
    role: roleFromString(profile.active_spec_role) ?? facts.role,
    itemLevel: typeof ilvl === "number" ? Math.round(ilvl) : facts.itemLevel,
    mythicPlusScore: typeof score === "number" ? score : facts.mythicPlusScore,
  };
}

export interface EnrichResult {
  readonly enriched: CandidateFacts[];
  /** Characters the API would not return, with the reason. Named so they are not silently thinned. */
  readonly failed: { readonly name: string; readonly reason: string }[];
}

/**
 * Look each candidate up and merge. Sequential with a pause between calls: this is somebody
 * else's free API and a recruiting sweep is never in a hurry.
 */
export async function enrichAll(
  candidates: readonly CandidateFacts[],
  options: { fetchImpl?: typeof fetch; delayMs?: number } = {},
): Promise<EnrichResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const delay = options.delayMs ?? 350;
  const enriched: CandidateFacts[] = [];
  const failed: { name: string; reason: string }[] = [];

  for (const facts of candidates) {
    try {
      const response = await doFetch(profileUrl(facts.identity, facts.venueRealmSlug));
      if (!response.ok) {
        failed.push({ name: facts.displayName, reason: `HTTP ${response.status}` });
        enriched.push(facts);
      } else {
        enriched.push(applyProfile(facts, parseProfile(await response.json())));
      }
    } catch (error) {
      failed.push({ name: facts.displayName, reason: (error as Error).message });
      enriched.push(facts);
    }
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  }

  return { enriched, failed };
}
