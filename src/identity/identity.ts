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

/**
 * The realm slug a venue's API expects, which keeps accents.
 *
 * Sibling of `realmSlug` and deliberately not the same function. Keys strip accents so that
 * "Confrérie du Thorium" from a Discord post and "confrerie-du-thorium" from a Raider.IO payload
 * dedupe to one candidate (ADR-0002). URLs must not: Raider.IO's own slug for that realm is
 * `confrérie-du-thorium`, and the stripped form is a 400 — "Failed to find realm".
 *
 * Use this for a lookup, `realmSlug` for a key. Never make them agree.
 */
export function venueRealmSlug(realm: string): string {
  return realm.trim().toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "-");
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

/** The reverse order, which is just as common: "Gwaketan on Discord". */
const TRAILING_HANDLE = /\b([\p{L}\p{N}._-]{2,32})\s+(?:on|@)\s*(?:disc(?:ord)?|dc)\b/iu;

/** `Someone#2543`. Battle.net tags are a contact in their own right, not a failed Discord handle. */
const BATTLETAG = /\b([\p{L}\p{N}_-]{2,20}#\d{4,5})\b/u;

/**
 * A Battle.net tag written anywhere in free text.
 *
 * Players often open a bio with their tag and never mention Discord at all; reading only
 * Discord-labelled handles threw those away and reported the candidate as unreachable.
 */
export function battletagFromText(text: string): Alias | null {
  const match = BATTLETAG.exec(text);
  return match === null ? null : normaliseAlias("battletag", match[1] as string);
}

/**
 * Pull a Discord handle out of a free-text recruitment caption.
 *
 * Raider.IO captions are unstructured, so this is best-effort by design: it returns `null` rather
 * than guessing, and a missed handle costs the operator one glance at the profile.
 */
export function discordHandleFromCaption(caption: string): Alias | null {
  const labelled = CONTACT_LABEL.exec(caption);
  if (labelled !== null) {
    const rest = caption.slice(labelled.index + labelled[0].length);
    const token = /^@?([a-z0-9._]{2,32})/i.exec(rest.trimStart());
    // A label with nothing usable after it, e.g. "Discord" alone in a sentence, falls through to
    // the trailing form below rather than giving up.
    if (token !== null) return normaliseAlias("discord", token[1] as string);
  }

  const trailing = TRAILING_HANDLE.exec(caption);
  if (trailing !== null) return normaliseAlias("discord", trailing[1] as string);

  return null;
}
