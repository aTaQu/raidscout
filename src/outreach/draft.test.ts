import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import { rankCandidates } from "../rank/rank.js";
import type { CandidateFacts } from "../sources/types.js";
import { draftAll, draftMessage, ordinal, renderQueue } from "./draft.js";

const NOW = new Date("2026-11-28T12:00:00.000Z");

function facts(over: Partial<CandidateFacts> & { name: string }): CandidateFacts {
  return {
    identity: { region: "eu", realm: "Kazzak", name: over.name },
    displayName: over.name,
    venue: "raiderio",
    sourceRef: "t",
    seenAt: NOW,
    className: "Priest",
    spec: "Holy",
    role: "healer",
    itemLevel: 335,
    mythicPlusScore: null,
    raidProgress: null,
    mythicKills: null,
    parsePercentile: null,
    heroicParse: null,
    mythicParse: null,
    schedule: { kind: "venue-filtered", venue: "raiderio" },
    contacts: [{ kind: "discord", value: "someone" }],
    aliases: [],
    bio: null,
    listedAt: null,
    ...over,
  };
}

function rank(f: CandidateFacts) {
  const [first] = rankCandidates([f], { guild: SUBSTITUTE, now: NOW });
  if (first === undefined) throw new Error("test setup: ranking returned nothing");
  return first;
}

describe("draftMessage", () => {
  it("leads with the raid window", () => {
    const d = draftMessage(rank(facts({ name: "Thistlebrook" })), SUBSTITUTE);
    expect(d.body).toContain("Wed & Thu 11:30-14:30 CET");
    expect(d.body).toContain("daytime");
  });

  it("addresses them by name and names their spec", () => {
    const d = draftMessage(rank(facts({ name: "Thistlebrook" })), SUBSTITUTE);
    expect(d.body).toContain("Hi Thistlebrook");
    expect(d.body).toContain("Holy Priest");
  });

  it("cites a strong parse when there is one", () => {
    const d = draftMessage(rank(facts({ name: "Ace", parsePercentile: 97.6 })), SUBSTITUTE);
    expect(d.body).toContain("98th percentile");
  });

  it("mentions matching progression when parses are unknown", () => {
    const d = draftMessage(rank(facts({ name: "Peer", raidProgress: "4/8 M" })), SUBSTITUTE);
    expect(d.body).toContain("4/8 M");
  });

  it("names the gap for a priority-one need, phrased to read in a sentence", () => {
    const d = draftMessage(rank(facts({ name: "Healer" })), SUBSTITUTE);
    expect(d.body).toContain("short of a healer of any spec, so you'd be walking into a spot");
  });

  it("names the class gap without repeating the class twice", () => {
    const d = draftMessage(
      rank(facts({ name: "Warlocky", className: "Warlock", spec: "Affliction", role: "dps" })),
      SUBSTITUTE,
    );
    expect(d.body).toContain("short of a Warlock or Mage at range");
  });

  it("asks about availability first when the venue did not confirm it", () => {
    const d = draftMessage(
      rank(facts({ name: "Maybe", schedule: { kind: "unknown" } })),
      SUBSTITUTE,
    );
    expect(d.body).toContain("does a midday raid actually work for you");
  });

  it("does not ask about availability when the venue already filtered on it", () => {
    const d = draftMessage(rank(facts({ name: "Sure" })), SUBSTITUTE);
    expect(d.body).not.toContain("does a midday raid actually work");
  });

  it("carries the contact route", () => {
    const d = draftMessage(rank(facts({ name: "Thistlebrook" })), SUBSTITUTE);
    expect(d.via).toBe("Discord: someone");
  });

  it("reports no route rather than inventing one", () => {
    const d = draftMessage(rank(facts({ name: "Silent", contacts: [] })), SUBSTITUTE);
    expect(d.via).toBeNull();
  });
});

describe("renderQueue", () => {
  it("says plainly that nothing has been sent", () => {
    const queue = renderQueue(draftAll([rank(facts({ name: "A" }))], SUBSTITUTE), SUBSTITUTE);
    expect(queue).toContain("Nothing has been sent");
  });

  it("tells you where to look when the advert carried no handle", () => {
    const queue = renderQueue(
      draftAll([rank(facts({ name: "Silent", contacts: [] }))], SUBSTITUTE),
      SUBSTITUTE,
    );
    expect(queue).toContain("open their post in the source channel");
  });

  it("names Raider.IO messaging as the route when that is all there is", () => {
    const queue = renderQueue(
      draftAll(
        [
          rank(
            facts({
              name: "Quiet",
              contacts: [
                { kind: "raiderio", value: "https://raiderio.com/characters/eu/kazzak/Quiet" },
              ],
            }),
          ),
        ],
        SUBSTITUTE,
      ),
      SUBSTITUTE,
    );
    expect(queue).toContain("Raider.IO message — https://raiderio.com/characters/eu/kazzak/Quiet");
  });

  it("handles an empty queue", () => {
    expect(renderQueue([], SUBSTITUTE)).toContain("Nothing to send");
  });
});

describe("ordinal", () => {
  it("spells the common percentiles correctly", () => {
    expect([1, 2, 3, 4, 21, 42, 83, 91, 99, 100].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "21st",
      "42nd",
      "83rd",
      "91st",
      "99th",
      "100th",
    ]);
  });

  it("gets the teens right, where the simple rule fails", () => {
    expect([11, 12, 13, 111, 112, 113].map(ordinal)).toEqual([
      "11th",
      "12th",
      "13th",
      "111th",
      "112th",
      "113th",
    ]);
  });
});
