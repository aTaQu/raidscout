/**
 * Draft outreach messages.
 *
 * Drafts only. Nothing here sends, and nothing downstream may (ADR-0001) — these are written to a
 * queue for a human to read, adjust and send by hand.
 *
 * The daytime slot leads every message, because it is the one thing this guild offers that a
 * better-progressed guild usually cannot. Everything else in the note exists to prove we actually
 * looked at the person rather than pasting a template at them, which in a pool this small is the
 * difference between a reply and a reputation.
 */

import type { GuildConfig } from "../config/guild.js";
import { raidWindowLabel } from "../config/guild.js";
import type { RankedCandidate } from "../rank/rank.js";
import type { ContactPoint } from "../sources/types.js";

export interface Draft {
  readonly to: string;
  /** How to reach them, or null when the advert gave nothing. */
  readonly via: string | null;
  readonly body: string;
}

function opener(candidate: RankedCandidate): string {
  const f = candidate.facts;
  const name = f.displayName;
  const what = f.spec === null ? (f.className ?? "your character") : `${f.spec} ${f.className}`;
  return `Hi ${name} — saw your ${what} advert on ${f.venue}.`;
}

function hook(candidate: RankedCandidate): string | null {
  const f = candidate.facts;
  if (f.parsePercentile !== null && f.parsePercentile >= 80) {
    return `Your parses stood out (${ordinal(Math.round(f.parsePercentile))} percentile), which is why I'm writing rather than mass-messaging.`;
  }
  if (f.raidProgress !== null) {
    return `${f.raidProgress} is right where we are, so you'd step straight into progression rather than catching up.`;
  }
  if (f.mythicPlusScore !== null && f.mythicPlusScore >= 3500) {
    return `${Math.round(f.mythicPlusScore)} M+ says you play a lot more than two nights a week.`;
  }
  return null;
}

/**
 * "91st", not "91th". These go to real people who raid at a high level, and a tool that cannot
 * spell a percentile reads as a mass-mailer — which is the one thing the message claims not to be.
 */
export function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function ask(candidate: RankedCandidate): string {
  return candidate.fit.verdict === "unknown"
    ? "Before anything else though — does a midday raid actually work for you? It's the one thing that rules most people out, so I'd rather ask first than waste your time."
    : "If that sounds like it fits, I'm happy to talk whenever suits.";
}

export function draftMessage(candidate: RankedCandidate, guild: GuildConfig): Draft {
  const need = candidate.need;
  const lines = [
    opener(candidate),
    "",
    `We're ${guild.name} on ${guild.realm} — ${guild.progression}, raiding ${raidWindowLabel(guild.raid)}. Two days, six hours, and all of it in the daytime.`,
  ];

  const h = hook(candidate);
  if (h !== null) lines.push("", h);

  if (need !== null && need.priority === 1) {
    lines.push(
      "",
      `We're specifically short of ${need.note}, so you'd be walking into a spot rather than a queue.`,
    );
  }

  lines.push("", ask(candidate));

  const contact = candidate.facts.contacts[0] ?? null;

  return {
    to: candidate.facts.displayName,
    via: contact === null ? null : contactLabel(contact),
    body: lines.join("\n"),
  };
}

function contactLabel(contact: ContactPoint): string {
  switch (contact.kind) {
    case "raiderio":
      return `Raider.IO message — ${contact.value}`;
    case "discord":
      return `Discord: ${contact.value}`;
    case "battlenet":
      return `Battle.net: ${contact.value}`;
    case "email":
      return `email: ${contact.value}`;
    case "in-game":
      return `in-game mail: ${contact.value}`;
    default:
      return contact.value;
  }
}

export function draftAll(candidates: readonly RankedCandidate[], guild: GuildConfig): Draft[] {
  return candidates.map((c) => draftMessage(c, guild));
}

/** The send queue, as a file a human reads top to bottom. */
export function renderQueue(drafts: readonly Draft[], guild: GuildConfig): string {
  if (drafts.length === 0) return `# Send queue — ${guild.name}\n\nNothing to send.\n`;

  const blocks = drafts.map((d) => {
    const via =
      d.via === null
        ? "**No handle on their advert — open their post in the source channel and DM them there.**"
        : `Send via **${d.via}**`;
    return `## ${d.to}\n\n${via}\n\n\`\`\`\n${d.body}\n\`\`\`\n`;
  });

  return [
    `# Send queue — ${guild.name}`,
    "",
    `${drafts.length} draft${drafts.length === 1 ? "" : "s"}. Nothing has been sent: read each one, change what you want, send it yourself.`,
    "",
    ...blocks,
  ].join("\n");
}
