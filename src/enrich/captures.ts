/**
 * Operator-captured Raider.IO character profiles.
 *
 * The public API carries no contact fields and no alt links, and the terms allow nothing but the
 * public API on a schedule (ADR-0001) — so these arrive as a file the operator captured while
 * browsing, and this module only parses it.
 *
 * The payload matters because of one field. A Raider.IO profile can declare which character is
 * the player's main, and that is the player's own word about themselves: authoritative in a way
 * that a shared Discord handle never is. A declaration merges two characters into one person; a
 * shared handle only lands in `suspectedAltLinks` for a human to judge (ADR-0004).
 */

import { z } from "zod";
import type { CandidateKey } from "../identity/identity.js";
import { candidateKey, parseCandidateKey, REGIONS } from "../identity/identity.js";
import type { CapturedContact } from "./contacts.js";

/** Raider.IO's own payload, narrowed to the fields a capture is worth making for. */
export const profileCaptureSchema = z.object({
  region: z.enum(REGIONS),
  realm: z.string().min(1),
  name: z.string().min(1),
  battletag: z.string().nullish(),
  discord: z.string().nullish(),
  characterCustomizations: z.object({ main_character: z.string().nullish() }).nullish(),
});

export const capturesFileSchema = z.array(profileCaptureSchema);

/** Blank is not a declaration: Raider.IO sends "" for a profile that simply never set one. */
function present(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

/** Parse a captures file into the shape `applyCapturedContacts` already folds into a sweep. */
export function capturedFromProfiles(payload: unknown): CapturedContact[] {
  return capturesFileSchema.parse(payload).map((profile) => ({
    key: candidateKey({ region: profile.region, realm: profile.realm, name: profile.name }),
    battletag: present(profile.battletag),
    discord: present(profile.discord),
    mainCharacter: present(profile.characterCustomizations?.main_character),
  }));
}

/** One character declared an alt of another, by the player who plays both. */
export interface DeclaredMain {
  readonly altKey: CandidateKey;
  readonly mainKey: CandidateKey;
}

/**
 * Resolve each declaration into a pair of candidate keys.
 *
 * A declaration is usually a bare name, which means the alt's own realm. Raider.IO declares
 * within a region, so the region is always the alt's.
 *
 * The split is on the FIRST dash, not the last: a character name cannot contain one, while realm
 * slugs routinely do. `Dawoop-tarren-mill` is Dawoop of Tarren Mill, and splitting it from the
 * right would look for a character called `dawoop-tarren` on a realm called `mill`.
 *
 * A declaration that resolves to nothing is dropped rather than thrown, because this runs
 * mid-sweep over a hand-assembled file and one junk entry must not cost an entire run. The sweep
 * reports the count it could not use.
 */
export function declaredMains(captured: readonly CapturedContact[]): DeclaredMain[] {
  const links: DeclaredMain[] = [];

  for (const capture of captured) {
    const declared = present(capture.mainCharacter);
    if (declared === undefined) continue;

    const alt = parseCandidateKey(capture.key);
    const dash = declared.indexOf("-");
    const name = dash === -1 ? declared : declared.slice(0, dash);
    const realm = dash === -1 ? alt.realm : declared.slice(dash + 1);
    if (name.trim() === "" || realm.trim() === "") continue;

    const mainKey = candidateKey({ region: alt.region, realm, name });
    if (mainKey === capture.key) continue;
    links.push({ altKey: capture.key as CandidateKey, mainKey });
  }

  return links;
}

/** How many captures declared a main at all, so a sweep can say how many it could not resolve. */
export function declarationCount(captured: readonly CapturedContact[]): number {
  return captured.filter((c) => present(c.mainCharacter) !== undefined).length;
}
