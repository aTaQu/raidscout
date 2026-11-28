/**
 * Raider.IO advanced-search payload -> candidate facts.
 *
 * Pure parsing over an operator-captured payload. Nothing here fetches (ADR-0001).
 *
 * The payload is Raider.IO's internal search response, so every field crosses a zod schema and
 * anything the search does not promise is modelled as optional.
 */

import { z } from "zod";
import type { Alias, Region } from "../../identity/identity.js";
import { discordHandleFromCaption, isRegion } from "../../identity/identity.js";
import type { CandidateFacts, ContactPoint } from "../types.js";
import { roleFromString } from "../types.js";

const profileSchema = z.object({
  id: z.number().int(),
  caption: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
});

const matchSchema = z.object({
  data: z.object({
    name: z.string(),
    realm: z.object({ slug: z.string(), name: z.string() }),
    region: z.object({ slug: z.string() }),
    itemLevelEquipped: z.number().nullable().optional(),
    role: z.string().nullable().optional(),
    class: z.object({ name: z.string() }).nullable().optional(),
    spec: z.object({ name: z.string() }).nullable().optional(),
    mplus: z.record(z.string(), z.unknown()).nullable().optional(),
    recruitment: z
      .object({
        guild_raids: z.object({ profile: profileSchema }).nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
});

export const searchPayloadSchema = z.object({
  total: z.object({ value: z.number() }).optional(),
  matches: z.array(matchSchema),
});

/** Current-season Mythic+ score, dug out of a shape keyed by season name. */
function currentMplusScore(mplus: Record<string, unknown> | null | undefined): number | null {
  if (mplus === null || mplus === undefined) return null;
  for (const season of Object.values(mplus)) {
    const score = (season as { all?: { score?: unknown } } | null)?.all?.score;
    if (typeof score === "number") return score;
  }
  return null;
}

/**
 * Candidates from a captured search.
 *
 * `seenAt` is passed in rather than read from the clock so a capture can be replayed and still
 * produce the same records.
 */
export function candidatesFromSearch(payload: unknown, seenAt: Date): CandidateFacts[] {
  const parsed = searchPayloadSchema.parse(payload);
  const out: CandidateFacts[] = [];

  for (const match of parsed.matches) {
    const d = match.data;
    const region = d.region.slug.toLowerCase();
    if (!isRegion(region)) continue;

    const profile = d.recruitment?.guild_raids?.profile ?? null;
    const caption = profile?.caption ?? null;

    const aliases: Alias[] = [];
    const contacts: ContactPoint[] = [];

    // A handle in the caption is a bonus, not the route. Raider.IO has its own messaging, reached
    // from the character's page, and that is how every conversation in the backfill was started.
    // Listing the handle first keeps a direct Discord contact ahead of the slower on-site thread.
    if (caption !== null) {
      const handle = discordHandleFromCaption(caption);
      if (handle !== null) {
        aliases.push(handle);
        contacts.push({ kind: "discord", value: handle.value });
      }
    }
    contacts.push({
      kind: "raiderio",
      value: `https://raiderio.com/characters/${region}/${d.realm.slug}/${encodeURIComponent(d.name)}`,
    });

    const published = profile?.published_at ?? null;

    out.push({
      identity: { region: region as Region, realm: d.realm.slug, name: d.name },
      displayName: d.name,
      venue: "raiderio",
      sourceRef: profile === null ? `search:${d.name}` : `profile:${profile.id}`,
      seenAt,
      venueRealmSlug: d.realm.slug,
      className: d.class?.name ?? null,
      spec: d.spec?.name ?? null,
      role: roleFromString(d.role),
      itemLevel: typeof d.itemLevelEquipped === "number" ? Math.round(d.itemLevelEquipped) : null,
      mythicPlusScore: currentMplusScore(d.mplus),
      raidProgress: null,
      mythicKills: null,
      parsePercentile: null,
      heroicParse: null,
      mythicParse: null,
      // The search runs the guild's saved schedule as a server-side filter, so a result is
      // already availability-matched. This is the one venue that hands us that for free.
      schedule: { kind: "venue-filtered", venue: "raiderio" },
      contacts,
      aliases,
      bio: caption === null || caption.trim() === "" ? null : caption.trim(),
      listedAt: published === null ? null : new Date(published),
    });
  }

  return out;
}
