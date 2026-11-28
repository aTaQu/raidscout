import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import type { Interest } from "../ledger/ledger.js";
import type { CandidateFacts } from "../sources/types.js";
import {
  collapseByPerson,
  compareRanked,
  draftable,
  partitionDecided,
  qualityScore,
  rankCandidates,
} from "./rank.js";

const NOW = new Date("2026-11-28T12:00:00.000Z");

function candidate(over: Partial<CandidateFacts> & { name: string }): CandidateFacts {
  return {
    identity: { region: "eu", realm: "Kazzak", name: over.name },
    displayName: over.name,
    venue: "raiderio",
    sourceRef: `test:${over.name}`,
    seenAt: NOW,
    className: null,
    spec: null,
    role: null,
    itemLevel: null,
    mythicPlusScore: null,
    raidProgress: null,
    mythicKills: null,
    parsePercentile: null,
    heroicParse: null,
    mythicParse: null,
    schedule: { kind: "venue-filtered", venue: "raiderio" },
    contacts: [],
    aliases: [],
    bio: null,
    listedAt: null,
    ...over,
  };
}

const opts = { guild: SUBSTITUTE, now: NOW };

describe("qualityScore", () => {
  it("is zero when nothing is known", () => {
    expect(qualityScore(candidate({ name: "Blank" }))).toBe(0);
  });

  it("rewards a strong parse", () => {
    const strong = qualityScore(candidate({ name: "A", parsePercentile: 97 }));
    const weak = qualityScore(candidate({ name: "B", parsePercentile: 27 }));
    expect(strong).toBeGreaterThan(weak);
  });

  it("never exceeds 100 on an outlier score", () => {
    expect(qualityScore(candidate({ name: "C", mythicPlusScore: 99999 }))).toBeLessThanOrEqual(100);
  });
});

describe("grouping", () => {
  it("puts a schedule-matched healer in 'ready'", () => {
    const [top] = rankCandidates(
      [candidate({ name: "Healer", className: "Priest", role: "healer" })],
      opts,
    );
    expect(top?.group).toBe("ready");
  });

  it("puts a needed class with unknown availability in 'ask-availability'", () => {
    const [top] = rankCandidates(
      [
        candidate({
          name: "Lock",
          className: "Warlock",
          role: "dps",
          schedule: { kind: "unknown" },
        }),
      ],
      opts,
    );
    expect(top?.group).toBe("ask-availability");
  });

  it("puts a tank in 'no-need' even with a perfect schedule", () => {
    const [top] = rankCandidates(
      [candidate({ name: "Tank", className: "Warrior", role: "tank" })],
      opts,
    );
    expect(top?.group).toBe("no-need");
  });

  it("treats an unnamed DPS class as 'no-need', since that need is priority 3", () => {
    const [top] = rankCandidates(
      [candidate({ name: "Hunter", className: "Hunter", role: "dps" })],
      opts,
    );
    expect(top?.group).toBe("no-need");
  });

  it("puts an evening raider in 'wrong-schedule' however good they are", () => {
    const [top] = rankCandidates(
      [
        candidate({
          name: "Evening",
          className: "Priest",
          role: "healer",
          parsePercentile: 99,
          schedule: { kind: "declared", days: ["wed", "thu"], startMinute: 1140, endMinute: 1380 },
        }),
      ],
      opts,
    );
    expect(top?.group).toBe("wrong-schedule");
  });
});

describe("ordering", () => {
  it("ranks a needed role above a better player who fills no gap", () => {
    const ranked = rankCandidates(
      [
        candidate({ name: "Star", className: "Hunter", role: "dps", parsePercentile: 99 }),
        candidate({ name: "Healer", className: "Priest", role: "healer", parsePercentile: 40 }),
      ],
      opts,
    );
    expect(ranked.map((r) => r.facts.displayName)).toEqual(["Healer", "Star"]);
  });

  it("ranks a confirmed match above an unknown one of the same need", () => {
    const ranked = rankCandidates(
      [
        candidate({
          name: "Maybe",
          className: "Mage",
          role: "dps",
          parsePercentile: 95,
          schedule: { kind: "unknown" },
        }),
        candidate({ name: "Sure", className: "Mage", role: "dps", parsePercentile: 50 }),
      ],
      opts,
    );
    expect(ranked.map((r) => r.facts.displayName)).toEqual(["Sure", "Maybe"]);
  });

  it("breaks ties inside a group on quality", () => {
    const ranked = rankCandidates(
      [
        candidate({ name: "Lower", className: "Rogue", role: "dps", parsePercentile: 40 }),
        candidate({ name: "Higher", className: "Rogue", role: "dps", parsePercentile: 90 }),
      ],
      opts,
    );
    expect(ranked.map((r) => r.facts.displayName)).toEqual(["Higher", "Lower"]);
  });
});

describe("reasons", () => {
  it("names the gap a candidate fills", () => {
    const [top] = rankCandidates(
      [candidate({ name: "H", className: "Priest", role: "healer" })],
      opts,
    );
    expect(top?.reasons.join(" | ")).toContain("fills a gap you named");
  });

  it("calls out matching progression", () => {
    const [top] = rankCandidates(
      [candidate({ name: "H", className: "Priest", role: "healer", raidProgress: "4/8 M" })],
      opts,
    );
    expect(top?.reasons.join(" | ")).toContain("same progression as you");
  });

  it("flags a candidate with no way to contact them", () => {
    const [top] = rankCandidates(
      [candidate({ name: "H", className: "Priest", role: "healer" })],
      opts,
    );
    expect(top?.reasons.join(" | ")).toContain("no contact details");
  });

  it("reports freshness from the listing date", () => {
    const [top] = rankCandidates(
      [
        candidate({
          name: "H",
          className: "Priest",
          role: "healer",
          listedAt: new Date("2026-11-24T12:00:00.000Z"),
        }),
      ],
      opts,
    );
    expect(top?.reasons.join(" | ")).toContain("listed 4 days ago");
  });

  it("surfaces a previous contact from the ledger", () => {
    const [top] = rankCandidates([candidate({ name: "H", className: "Priest", role: "healer" })], {
      ...opts,
      lastContactedAt: () => new Date("2026-10-25T22:49:29.000Z"),
    });
    expect(top?.reasons.join(" | ")).toContain("already contacted 2026-10-25");
  });
});

describe("partitionDecided", () => {
  it("hides a candidate who was passed on", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Zaloo", className: "Priest", role: "healer" })],
      { ...opts, personOf: () => ({ interest: "passed", stage: "seen" }) },
    );
    const { visible, hidden } = partitionDecided(ranked);

    expect(visible).toEqual([]);
    expect(hidden.map((h) => h.facts.displayName)).toEqual(["Zaloo"]);
  });

  it("hides someone who already joined", () => {
    const ranked = rankCandidates([candidate({ name: "Member", role: "healer" })], {
      ...opts,
      personOf: () => ({ interest: "none", stage: "joined" }),
    });
    expect(partitionDecided(ranked).visible).toEqual([]);
  });

  it("keeps someone mid-conversation, since that is not a closed answer", () => {
    for (const stage of ["contacted", "replied", "trial", "seen"] as const) {
      const ranked = rankCandidates([candidate({ name: "Open", role: "healer" })], {
        ...opts,
        personOf: () => ({ interest: "none", stage }),
      });
      expect(partitionDecided(ranked).visible, `stage ${stage}`).toHaveLength(1);
    }
    for (const interest of ["shortlisted", "tentative", "none"] as const) {
      const ranked = rankCandidates([candidate({ name: "Open", role: "healer" })], {
        ...opts,
        personOf: () => ({ interest, stage: "seen" }),
      });
      expect(partitionDecided(ranked).visible, `interest ${interest}`).toHaveLength(1);
    }
  });

  it("keeps a candidate the ledger has never seen", () => {
    const ranked = rankCandidates([candidate({ name: "New", role: "healer" })], opts);
    expect(partitionDecided(ranked).visible).toHaveLength(1);
  });
});

describe("draftable", () => {
  it("never drafts for someone a human passed on", () => {
    // Regression: grouping is computed from facts alone, so a blacklisted player still ranks as
    // "ready" — they are still a schedule-matched healer. A real sweep wrote Zaloo a draft after
    // Zaloo had been explicitly blacklisted.
    const ranked = rankCandidates(
      [candidate({ name: "Zaloo", className: "Priest", role: "healer" })],
      {
        ...opts,
        personOf: () => ({ interest: "passed", stage: "seen" }),
      },
    );

    expect(ranked[0]?.group).toBe("ready");
    expect(draftable(ranked)).toEqual([]);
  });

  it("never drafts for someone already in a conversation", () => {
    for (const stage of ["contacted", "replied", "trial", "joined", "declined"] as const) {
      const ranked = rankCandidates(
        [candidate({ name: "Known", className: "Priest", role: "healer" })],
        { ...opts, personOf: () => ({ interest: "none", stage }) },
      );
      expect(draftable(ranked), `stage ${stage}`).toEqual([]);
    }
  });

  it("still drafts for someone shortlisted but not yet written to", () => {
    // The whole point of two axes: being shortlisted and being mid-conversation are different
    // facts, and a shortlist mark must not look like a conversation that has already started.
    const ranked = rankCandidates(
      [candidate({ name: "Picked", className: "Priest", role: "healer" })],
      { ...opts, personOf: () => ({ interest: "shortlisted", stage: "seen" }) },
    );
    expect(draftable(ranked)).toHaveLength(1);
  });

  it("never drafts for a tentative candidate, because a maybe is not a yes", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Maybe", className: "Priest", role: "healer" })],
      { ...opts, personOf: () => ({ interest: "tentative", stage: "seen" }) },
    );
    expect(draftable(ranked)).toEqual([]);
  });

  it("still drafts for a shortlisted candidate, which is a yes rather than a decision to stop", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Picked", className: "Priest", role: "healer" })],
      { ...opts, personOf: () => ({ interest: "shortlisted", stage: "seen" }) },
    );
    expect(draftable(ranked)).toHaveLength(1);
  });

  it("offers only ready candidates nobody has written to", () => {
    const ranked = rankCandidates(
      [
        candidate({ name: "Fresh", className: "Priest", role: "healer" }),
        candidate({ name: "Talked", className: "Mage", role: "dps" }),
        candidate({
          name: "Unknown",
          className: "Rogue",
          role: "dps",
          schedule: { kind: "unknown" },
        }),
      ],
      { ...opts, lastContactedAt: (f) => (f.displayName === "Talked" ? NOW : null) },
    );
    expect(draftable(ranked).map((r) => r.facts.displayName)).toEqual(["Fresh"]);
  });
});

describe("collapseByPerson", () => {
  const three = [
    candidate({ name: "Suricoo", className: "Mage", mythicParse: 61 }),
    candidate({ name: "Suricon", className: "Priest", mythicParse: 94 }),
    candidate({ name: "Suricox", className: "Rogue", mythicParse: null }),
  ];

  /** All three are one person; everyone else is their own. */
  const samePerson = (facts: CandidateFacts) => (facts.displayName.startsWith("Surico") ? 7 : null);

  it("shows one card for three characters of one player", () => {
    const collapsed = collapseByPerson(rankCandidates(three, opts), samePerson);
    expect(collapsed).toHaveLength(1);
  });

  it("leads with the character carrying the best parse", () => {
    const [first] = collapseByPerson(rankCandidates(three, opts), samePerson);
    expect(first?.facts.displayName).toBe("Suricon");
  });

  it("lists the other characters with what they play", () => {
    const [first] = collapseByPerson(rankCandidates(three, opts), samePerson);
    expect(first?.alsoPlays).toEqual(["Suricoo (Mage)", "Suricox (Rogue)"]);
  });

  it("leaves a candidate the ledger has never seen on its own", () => {
    const collapsed = collapseByPerson(rankCandidates(three, opts), () => null);
    expect(collapsed).toHaveLength(3);
    expect(collapsed.every((c) => c.alsoPlays.length === 0)).toBe(true);
  });

  it("keeps the order rankCandidates put them in", () => {
    const list = [
      candidate({ name: "Needed", className: "Warlock", role: "dps" }),
      candidate({ name: "Spare", className: "Druid", role: "dps" }),
    ];
    const ranked = rankCandidates(list, opts);
    const collapsed = collapseByPerson(ranked, () => null);
    expect(collapsed.map((c) => c.facts.displayName)).toEqual(
      ranked.map((c) => c.facts.displayName),
    );
  });

  it("prefers a character we can actually raid with over a better-parsing one we cannot", () => {
    const pair = [
      candidate({ name: "Fits", className: "Mage", role: "dps", mythicParse: 40 }),
      candidate({
        name: "Clashes",
        className: "Mage",
        role: "dps",
        mythicParse: 99,
        schedule: { kind: "declared", days: ["fri"], startMinute: 20 * 60, endMinute: 23 * 60 },
      }),
    ];
    const [first] = collapseByPerson(rankCandidates(pair, opts), () => 4);
    expect(first?.facts.displayName).toBe("Fits");
    expect(first?.alsoPlays).toEqual(["Clashes (Mage)"]);
  });
});

describe("collapseByPerson pools what reaches the player", () => {
  it("keeps the alt's Discord handle on the main's card", () => {
    const pair = [
      candidate({
        name: "Dawoop",
        className: "Hunter",
        mythicParse: 90,
        contacts: [{ kind: "in-game", value: "Dawoop-Antonidas" }],
      }),
      candidate({
        name: "Gypsum",
        className: "Mage",
        mythicParse: 40,
        contacts: [{ kind: "discord", value: "gypsum" }],
      }),
    ];
    const [first] = collapseByPerson(rankCandidates(pair, opts), () => 9);

    expect(first?.facts.displayName).toBe("Dawoop");
    expect(first?.facts.contacts.map((c) => c.value)).toEqual(["gypsum", "Dawoop-Antonidas"]);
  });

  it("drops the other characters' in-game addresses, which are not routes to the player", () => {
    const pair = [
      candidate({
        name: "Dawoop",
        mythicParse: 90,
        contacts: [{ kind: "in-game", value: "Dawoop-Antonidas" }],
      }),
      candidate({
        name: "Gypsum",
        mythicParse: 40,
        contacts: [{ kind: "in-game", value: "Gypsum-Antonidas" }],
      }),
    ];
    const [first] = collapseByPerson(rankCandidates(pair, opts), () => 9);
    expect(first?.facts.contacts.map((c) => c.value)).toEqual(["Dawoop-Antonidas"]);
  });

  it("does not list the same handle twice when both characters advertised it", () => {
    const pair = [
      candidate({ name: "A", mythicParse: 90, contacts: [{ kind: "discord", value: "same" }] }),
      candidate({ name: "B", mythicParse: 40, contacts: [{ kind: "discord", value: "SAME" }] }),
    ];
    const [first] = collapseByPerson(rankCandidates(pair, opts), () => 9);
    expect(first?.facts.contacts).toHaveLength(1);
  });

  it("orders collapsed cards by the same rule as uncollapsed ones", () => {
    const list = [
      candidate({ name: "Spare", className: "Druid", role: "dps", parsePercentile: 10 }),
      candidate({ name: "Alt", className: "Druid", role: "dps", parsePercentile: 20 }),
      candidate({ name: "Needed", className: "Warlock", role: "dps", parsePercentile: 99 }),
    ];
    const ranked = rankCandidates(list, opts);
    const collapsed = collapseByPerson(ranked, (f) => (f.displayName === "Needed" ? null : 3));
    expect(collapsed).toEqual([...collapsed].sort(compareRanked));
    expect(collapsed[0]?.facts.displayName).toBe("Needed");
  });
});

describe("draftable, once you have ticked someone", () => {
  const unknownSchedule = { kind: "unknown" } as const;

  function marked(over: Partial<CandidateFacts> & { name: string }, interest: Interest) {
    return rankCandidates([candidate(over)], {
      ...opts,
      personOf: () => ({ interest, stage: "seen" }),
    });
  }

  it("drafts for an accepted candidate we never asked about availability", () => {
    const ranked = marked(
      { name: "Asked", className: "Mage", role: "dps", schedule: unknownSchedule },
      "shortlisted",
    );
    expect(ranked[0]?.group).toBe("ask-availability");
    expect(draftable(ranked).map((r) => r.facts.displayName)).toEqual(["Asked"]);
  });

  it("drafts for an accepted candidate who fills no gap we named", () => {
    const ranked = marked({ name: "Spare", className: "Druid", role: "dps" }, "shortlisted");
    expect(ranked[0]?.group).toBe("no-need");
    expect(draftable(ranked)).toHaveLength(1);
  });

  it("still drafts for an obvious fit nobody has marked", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Fits", className: "Mage", role: "dps" })],
      opts,
    );
    expect(draftable(ranked)).toHaveLength(1);
  });

  it("still writes nothing for an unmarked candidate we have not asked about availability", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Unknown", className: "Mage", role: "dps", schedule: unknownSchedule })],
      opts,
    );
    expect(draftable(ranked)).toEqual([]);
  });

  it("still writes nothing for a tentative mark, however good the fit", () => {
    const ranked = marked({ name: "Maybe", className: "Mage", role: "dps" }, "tentative");
    expect(draftable(ranked)).toEqual([]);
  });

  it("still writes nothing for someone we passed on", () => {
    const ranked = marked({ name: "No", className: "Mage", role: "dps" }, "passed");
    expect(draftable(ranked)).toEqual([]);
  });

  it("still writes nothing for an accepted candidate already written to", () => {
    const ranked = rankCandidates(
      [candidate({ name: "Done", className: "Mage", role: "dps", schedule: unknownSchedule })],
      {
        ...opts,
        personOf: () => ({ interest: "shortlisted", stage: "contacted" }),
        lastContactedAt: () => new Date("2026-11-20T00:00:00.000Z"),
      },
    );
    expect(draftable(ranked)).toEqual([]);
  });
});
