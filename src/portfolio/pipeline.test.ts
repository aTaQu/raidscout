import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import type { Person } from "../ledger/ledger.js";
import type { PipelineEntry } from "./pipeline.js";
import { pipelineSections, renderPipeline } from "./pipeline.js";

const NOW = new Date("2026-11-28T12:00:00.000Z");

function person(over: Partial<Person> & { displayName: string }): Person {
  return {
    id: 1,
    interest: "none",
    stage: "seen",
    followUpAt: null,
    note: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

function entry(over: Partial<PipelineEntry> & { person: Person }): PipelineEntry {
  return { characters: [], lastContact: null, owed: null, trail: [], ...over };
}

const page = (entries: PipelineEntry[]) =>
  renderPipeline(entries, { guild: SUBSTITUTE, generatedAt: NOW });

describe("pipelineSections", () => {
  it("puts what you owe an answer above everything else", () => {
    const sections = pipelineSections([
      entry({ person: person({ displayName: "Live", id: 1, stage: "replied" }) }),
      entry({
        person: person({ displayName: "Late", id: 2, stage: "contacted" }),
        owed: "overdue",
      }),
    ]);
    expect(sections[0]?.title).toBe("Owed an answer");
    expect(sections[0]?.entries.map((e) => e.person.displayName)).toEqual(["Late"]);
  });

  it("groups a trial and a reply together, because both are live", () => {
    const sections = pipelineSections([
      entry({ person: person({ displayName: "Trialling", id: 1, stage: "trial" }) }),
      entry({ person: person({ displayName: "Answered", id: 2, stage: "replied" }) }),
    ]);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.entries).toHaveLength(2);
  });

  it("separates a shortlist nobody has written to from a live conversation", () => {
    const sections = pipelineSections([
      entry({ person: person({ displayName: "Waiting", id: 1, interest: "shortlisted" }) }),
      entry({ person: person({ displayName: "Talking", id: 2, stage: "contacted" }) }),
    ]);
    expect(sections.map((s) => s.title)).toEqual(["In conversation", "Marked, not yet written to"]);
  });

  it("keeps a settled conversation last rather than dropping it", () => {
    const sections = pipelineSections([
      entry({ person: person({ displayName: "Joined", id: 1, stage: "joined" }) }),
      entry({ person: person({ displayName: "Talking", id: 2, stage: "contacted" }) }),
    ]);
    expect(sections.at(-1)?.title).toBe("Settled");
  });

  it("does not chase somebody who already joined", () => {
    const sections = pipelineSections([
      entry({
        person: person({ displayName: "Joined", stage: "joined", followUpAt: "2026-11-01" }),
        owed: "overdue",
      }),
    ]);
    expect(sections.map((s) => s.title)).toEqual(["Settled"]);
  });

  it("omits a section with nobody in it", () => {
    expect(pipelineSections([])).toEqual([]);
  });
});

describe("renderPipeline", () => {
  it("is a standalone document headed with the guild", () => {
    const html = page([entry({ person: person({ displayName: "Someone", stage: "contacted" }) })]);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("Substitute");
    expect(html).toContain("recruiting pipeline");
  });

  it("says when a chase is due", () => {
    const html = page([
      entry({
        person: person({ displayName: "Late", stage: "contacted", followUpAt: "2026-11-20" }),
        owed: "overdue",
      }),
    ]);
    expect(html).toContain("chase due 2026-11-20");
  });

  it("flags a conversation that got no answer", () => {
    const html = page([
      entry({
        person: person({ displayName: "Quiet", stage: "contacted" }),
        owed: "quiet",
        lastContact: { at: new Date("2026-11-10T00:00:00.000Z"), channel: "discord" },
      }),
    ]);
    expect(html).toContain("no answer");
    expect(html).toContain("last written 2026-11-10 via discord");
  });

  it("says plainly when nobody has been written to", () => {
    const html = page([entry({ person: person({ displayName: "New", interest: "shortlisted" }) })]);
    expect(html).toContain("never written to");
  });

  it("lists the characters behind the person", () => {
    const html = page([
      entry({
        person: person({ displayName: "Suricoo", stage: "contacted" }),
        characters: ["Suricoo-Kazzak", "Suricon-Kazzak"],
      }),
    ]);
    expect(html).toContain("Suricon-Kazzak");
  });

  it("shows how the conversation got here", () => {
    const html = page([
      entry({
        person: person({ displayName: "Tracked", stage: "contacted" }),
        trail: [
          {
            at: "2026-11-26T00:00:00.000Z",
            field: "interest",
            from: "none",
            to: "shortlisted",
            why: null,
          },
        ],
      }),
    ]);
    expect(html).toContain("shortlisted 26 Nov");
  });

  it("escapes a hostile note rather than rendering it", () => {
    const html = page([
      entry({ person: person({ displayName: "X", stage: "contacted", note: "<img src=x>" }) }),
    ]);
    expect(html).not.toContain("<img src=x");
  });

  it("renders an empty pipeline without falling over", () => {
    expect(page([])).toContain("Nothing in the pipeline");
  });
});
