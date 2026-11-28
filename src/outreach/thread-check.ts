/**
 * The check that stands between a candidate and an offer.
 *
 * The ledger only knows conversations it was told about. Officers message people by hand, and a
 * thread opened yesterday is invisible until someone looks. So before anything is drafted, each
 * candidate gets their venue inbox checked — this builds the one-click list for doing that.
 */

import { parseCandidateKey } from "../identity/identity.js";
import type { Candidate } from "../ledger/ledger.js";

export interface ThreadCheckItem {
  readonly key: string;
  readonly displayName: string;
  /** Where to look, in the order worth looking. */
  readonly links: readonly { readonly label: string; readonly url: string }[];
}

const RAIDERIO_MESSAGES = "https://raiderio.com/messages";

export function threadCheckList(candidates: readonly Candidate[]): ThreadCheckItem[] {
  return candidates.map((candidate) => {
    const { region, realm, name } = parseCandidateKey(candidate.key);
    return {
      key: candidate.key,
      displayName: candidate.displayName,
      links: [
        { label: "Raider.IO messages", url: RAIDERIO_MESSAGES },
        {
          label: "character",
          url: `https://raiderio.com/characters/${region}/${realm}/${encodeURIComponent(name)}`,
        },
      ],
    };
  });
}

export function renderThreadCheck(items: readonly ThreadCheckItem[]): string {
  if (items.length === 0) {
    return "Every candidate has had their venue inbox checked since they were last seen.\n";
  }
  const lines = items.map((item) => {
    const links = item.links.map((l) => `[${l.label}](${l.url})`).join(" · ");
    return `- **${item.displayName}** — ${links}`;
  });
  return [
    `# Thread check — ${items.length} candidate${items.length === 1 ? "" : "s"}`,
    "",
    "Confirm there is no existing conversation, then mark them checked. Nothing is drafted for",
    "anyone on this list until that is done.",
    "",
    ...lines,
    "",
  ].join("\n");
}
