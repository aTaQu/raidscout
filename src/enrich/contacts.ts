/**
 * Make sure every candidate has a way to be reached.
 *
 * A sweep that reports "no contact details" is reporting a gap in what we looked at, not a player
 * who cannot be contacted. Three surfaces carry contacts that a venue's list view does not:
 *
 * - the Raider.IO character page, which has a Contact Info panel and a `bnet_battletag` field
 * - the WoWProgress character page, which has a Battletag field and preferred raid days
 * - the original post in a Discord tier channel, where the poster is simply clickable
 *
 * None can be fetched on a schedule: Raider.IO's terms allow only its public API, which carries
 * no contact fields, and WoWProgress sits behind a Cloudflare challenge that refuses non-browser
 * clients. So those are operator-initiated captures, folded in here when they are available.
 *
 * And when all of that comes up empty there is still a route, because a character name and realm
 * is itself a contact: you can whisper or mail them in game. It is the slowest option and the
 * easiest to ignore, which is why it sorts last — but it means the answer is never "nowhere".
 */

import type { CandidateFacts, ContactPoint } from "../sources/types.js";

/** Best first. A Discord DM gets answered in hours; in-game mail might sit for a week. */
const PREFERENCE: readonly ContactPoint["kind"][] = [
  "discord",
  "battlenet",
  "raiderio",
  "email",
  "other",
  "in-game",
];

export function contactRank(kind: ContactPoint["kind"]): number {
  const index = PREFERENCE.indexOf(kind);
  return index === -1 ? PREFERENCE.length : index;
}

/** What you actually type to whisper someone: no spaces or apostrophes in the realm. */
export function inGameAddress(name: string, realm: string): string {
  return `${name}-${realm.replace(/['’\s]/g, "")}`;
}

export function sortContacts(contacts: readonly ContactPoint[]): ContactPoint[] {
  return [...contacts].sort((a, b) => contactRank(a.kind) - contactRank(b.kind));
}

/**
 * Order a candidate's contacts best-first and guarantee a last-resort in-game route.
 *
 * Duplicates are collapsed on kind and value, because the same handle often turns up in both a
 * venue bio and a profile capture.
 */
export function ensureContactRoute(facts: CandidateFacts): CandidateFacts {
  const seen = new Set<string>();
  const merged: ContactPoint[] = [];

  for (const contact of facts.contacts) {
    const key = `${contact.kind}:${contact.value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(contact);
  }

  if (!merged.some((c) => c.kind === "in-game")) {
    merged.push({
      kind: "in-game",
      value: inGameAddress(facts.displayName, facts.identity.realm),
    });
  }

  return { ...facts, contacts: sortContacts(merged) };
}

/** A contact learned from a profile capture, keyed by `region/realm/name`. */
export interface CapturedContact {
  readonly key: string;
  readonly battletag?: string;
  readonly discord?: string;
  /** The character this one is an alt of, where the profile declares it. */
  readonly mainCharacter?: string;
}

/**
 * Fold operator-captured profile contacts into a sweep.
 *
 * Captured values are appended rather than replacing what the venue said: a player who wrote a
 * handle into their advert chose that route deliberately, so it keeps its place at the front.
 */
export function applyCapturedContacts(
  candidates: readonly CandidateFacts[],
  captured: readonly CapturedContact[],
  keyOf: (facts: CandidateFacts) => string,
): CandidateFacts[] {
  const byKey = new Map(captured.map((c) => [c.key.toLowerCase(), c]));

  return candidates.map((facts) => {
    const hit = byKey.get(keyOf(facts).toLowerCase());
    if (hit === undefined) return ensureContactRoute(facts);

    const extra: ContactPoint[] = [];
    if (hit.discord !== undefined) extra.push({ kind: "discord", value: hit.discord });
    if (hit.battletag !== undefined) extra.push({ kind: "battlenet", value: hit.battletag });

    return ensureContactRoute({ ...facts, contacts: [...facts.contacts, ...extra] });
  });
}
