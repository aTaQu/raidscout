/**
 * Candidate identity across venues.
 *
 * A candidate is keyed on character identity (`region/realm/name`), never on a contact handle.
 * Handles are stored as aliases pointing at that key. See ADR-0002 for why.
 */

export const REGIONS = ["us", "eu", "kr", "tw", "cn"] as const;
export type Region = (typeof REGIONS)[number];

/** `region/realm-slug/character-name`, all lowercase. Opaque — build it with `candidateKey`. */
export type CandidateKey = string & { readonly __brand: "CandidateKey" };

/**
 * `raiderio` is a Raider.IO *account* id, not a character. Message threads identify the person by
 * account, so it is the only handle a backfilled conversation reliably carries.
 */
export type AliasKind = "discord" | "battletag" | "wcl" | "raiderio";

export interface Alias {
  readonly kind: AliasKind;
  /** Normalised for comparison. The display form belongs in the candidate row, not here. */
  readonly value: string;
}

export interface CharacterIdentity {
  readonly region: Region;
  readonly realm: string;
  readonly name: string;
}

export function isRegion(value: string): value is Region {
  return (REGIONS as readonly string[]).includes(value.toLowerCase());
}

/**
 * Blizzard-style realm slug: lowercase, accents stripped, apostrophes dropped, whitespace to
 * hyphens. "Tarren Mill" -> "tarren-mill", "Al'Akir" -> "alakir".
 *
 * Accents are stripped on realms only, never on character names: Blizzard slugs realms that way,
 * while a character stays spelled as its owner spells it. Without this, a candidate seen on
 * Discord as "Confrerie du Thorium" (accented) and the same candidate seen on Raider.IO, which
 * already sends the slug, would key differently and never dedupe.
 */
export function realmSlug(realm: string): string {
  return realm
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’]/g, "")
    .replace(/\s+/g, "-");
}

export function candidateKey(identity: CharacterIdentity): CandidateKey {
  const name = identity.name.trim().toLowerCase();
  if (name === "") throw new Error("candidateKey: character name is empty");
  const realm = realmSlug(identity.realm);
  if (realm === "") throw new Error("candidateKey: realm is empty");
  return `${identity.region}/${realm}/${name}` as CandidateKey;
}

export function parseCandidateKey(key: string): CharacterIdentity {
  const parts = key.split("/");
  if (parts.length !== 3) throw new Error(`parseCandidateKey: malformed key "${key}"`);
  const [region, realm, name] = parts as [string, string, string];
  if (!isRegion(region)) throw new Error(`parseCandidateKey: unknown region "${region}"`);
  if (realm === "" || name === "") throw new Error(`parseCandidateKey: malformed key "${key}"`);
  return { region: region as Region, realm, name };
}

/**
 * Normalise a contact handle so the same person matches across venues.
 * Discord handles are lowercase by platform rule; battletags we lowercase for comparison only.
 */
export function normaliseAlias(kind: AliasKind, raw: string): Alias | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;

  switch (kind) {
    case "discord": {
      const value = trimmed.replace(/^@+/, "").toLowerCase();
      return value === "" ? null : { kind, value };
    }
    case "battletag": {
      const value = trimmed.toLowerCase();
      return /^[^#]+#\d{4,}$/.test(value) ? { kind, value } : null;
    }
    case "wcl":
    case "raiderio": {
      return /^\d+$/.test(trimmed) ? { kind, value: trimmed } : null;
    }
  }
}

/** Labels seen in the wild ahead of a handle, e.g. "disc: _remien", "Discord - foo". */
const CONTACT_LABEL = /\b(?:disc|discord|dc)\b\s*[:\-=]?\s*/i;

/**
 * Pull a Discord handle out of a free-text recruitment caption.
 *
 * Raider.IO captions are unstructured, so this is best-effort by design: it returns `null` rather
 * than guessing, and a missed handle costs the operator one glance at the profile.
 */
export function discordHandleFromCaption(caption: string): Alias | null {
  const labelled = CONTACT_LABEL.exec(caption);
  if (labelled === null) return null;
  const rest = caption.slice(labelled.index + labelled[0].length);
  const token = /^@?([a-z0-9._]{2,32})/i.exec(rest.trimStart());
  if (token === null) return null;
  return normaliseAlias("discord", token[1] as string);
}
