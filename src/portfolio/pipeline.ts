/**
 * The pipeline page: who you are talking to, and what you owe them.
 *
 * The sweep answers "who is new today" and is thrown away the next day. This answers a question
 * that outlives any one sweep, so it is a page of its own rather than more sections on that one.
 *
 * It renders what it is given and decides nothing. Whether a conversation is overdue or has gone
 * quiet is the ledger's rule (`due`, `goneQuiet`), asked once there rather than re-derived here —
 * two copies of that rule would eventually disagree about who is waiting on an answer.
 */

import type { GuildConfig } from "../config/guild.js";
import { raidWindowLabel } from "../config/guild.js";
import type { Person, StateChange } from "../ledger/ledger.js";
import { escapeHtml, PAGE_CSS, trailLine } from "./render.js";

/** Silence for this long with nothing booked is a conversation that needs a nudge. */
export const QUIET_DAYS = 7;

/** Why this conversation is on top: a chase date that has passed, or silence with nothing booked. */
export type Owed = "overdue" | "quiet" | null;

export interface PipelineEntry {
  readonly person: Person;
  /** Every character this person plays, in ledger key order, as you would whisper them. */
  readonly characters: readonly string[];
  readonly lastContact: { readonly at: Date; readonly channel: string } | null;
  readonly owed: Owed;
  readonly trail: readonly StateChange[];
}

export interface PipelineSection {
  readonly title: string;
  readonly blurb: string;
  readonly entries: readonly PipelineEntry[];
}

const SETTLED = new Set(["joined", "declined"]);

/**
 * Bucket conversations by what they ask of you.
 *
 * Deliberately not one section per stage. "Replied" and "trial" are different stages but the same
 * demand — they are live and they are yours to move — while an overdue chase is a different kind
 * of thing entirely and belongs at the top whatever stage it sits in.
 */
export function pipelineSections(entries: readonly PipelineEntry[]): PipelineSection[] {
  const owed = entries.filter((e) => e.owed !== null && !SETTLED.has(e.person.stage));
  const rest = entries.filter((e) => !owed.includes(e));

  const live = rest.filter((e) => e.person.stage !== "seen" && !SETTLED.has(e.person.stage));
  const waiting = rest.filter((e) => e.person.stage === "seen");
  const settled = rest.filter((e) => SETTLED.has(e.person.stage));

  return [
    {
      title: "Owed an answer",
      blurb: "A chase date has passed, or they were written to and nothing came back.",
      entries: owed,
    },
    { title: "In conversation", blurb: "Live, and yours to move on.", entries: live },
    {
      title: "Marked, not yet written to",
      blurb: "You put a verdict on these and nobody has told them. Tentative ones are still open.",
      entries: waiting,
    },
    {
      title: "Settled",
      blurb: "Joined or declined. Kept so the same name is not swept up again.",
      entries: settled,
    },
  ].filter((section) => section.entries.length > 0);
}

function day(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function row(entry: PipelineEntry): string {
  const p = entry.person;

  const flag =
    entry.owed === "overdue"
      ? `<span class="warn">chase due ${escapeHtml(day(p.followUpAt ?? ""))}</span>`
      : entry.owed === "quiet"
        ? `<span class="warn">no answer</span>`
        : "";

  const tags = [
    p.interest === "shortlisted" ? `<span class="tag short">shortlisted</span>` : "",
    p.interest === "tentative" ? `<span class="tag tent">tentative</span>` : "",
    `<span class="tag">${escapeHtml(p.stage)}</span>`,
    flag,
  ].join("");

  const contact =
    entry.lastContact === null
      ? "never written to"
      : `last written ${escapeHtml(day(entry.lastContact.at))} via ${escapeHtml(entry.lastContact.channel)}`;

  const chase = p.followUpAt === null ? "" : ` &middot; chase ${escapeHtml(day(p.followUpAt))}`;

  const characters =
    entry.characters.length === 0
      ? ""
      : `<p class="alts">${entry.characters.map((c) => escapeHtml(c)).join(", ")}</p>`;

  return `<article class="card">
<header><h3>${escapeHtml(p.displayName)}</h3>${tags}</header>
${characters}
<p class="meta">${contact}${chase}</p>
${p.note === null ? "" : `<blockquote>${escapeHtml(p.note)}</blockquote>`}
${trailLine(entry.trail)}
</article>`;
}

export interface PipelineOptions {
  readonly guild: GuildConfig;
  readonly generatedAt: Date;
}

export function renderPipeline(
  entries: readonly PipelineEntry[],
  options: PipelineOptions,
): string {
  const sections = pipelineSections(entries);

  const body =
    sections.length === 0
      ? `<p class="meta">Nothing in the pipeline: no shortlists, no open conversations.</p>`
      : sections
          .map(
            (section) => `<section>
<h2>${escapeHtml(section.title)} <span class="count">${section.entries.length}</span></h2>
<p class="blurb">${escapeHtml(section.blurb)}</p>
${section.entries.map(row).join("\n")}
</section>`,
          )
          .join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(options.guild.name)} - recruiting pipeline</title>
<style>${PAGE_CSS}</style></head>
<body>
<h1>${escapeHtml(options.guild.name)} - recruiting pipeline</h1>
<p class="meta">${escapeHtml(raidWindowLabel(options.guild.raid))} &middot; ${escapeHtml(options.guild.progression)} &middot; as of ${escapeHtml(day(options.generatedAt))}</p>
${body}
</body></html>`;
}
