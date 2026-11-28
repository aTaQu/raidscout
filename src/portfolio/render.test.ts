import { describe, expect, it } from "vitest";
import { SUBSTITUTE } from "../config/guild.js";
import { rankCandidates } from "../rank/rank.js";
import type { CandidateFacts } from "../sources/types.js";
import { escapeHtml, renderPortfolio } from "./render.js";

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

function page(list: CandidateFacts[], caveats?: string[]) {
  const ranked = rankCandidates(list, { guild: SUBSTITUTE, now: NOW });
  return renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW, caveats });
}

describe("escapeHtml", () => {
  it("neutralises markup from a candidate bio", () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });
});

describe("renderPortfolio", () => {
  it("is a standalone document", () => {
    const html = page([facts({ name: "Thistlebrook" })]);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).not.toContain("<script src");
  });

  it("heads the page with the guild, window and progression", () => {
    const html = page([facts({ name: "Thistlebrook" })]);
    expect(html).toContain("Substitute");
    expect(html).toContain("Wed &amp; Thu 11:30-14:30 CET");
    expect(html).toContain("4/8 M");
  });

  it("separates confirmed availability from unasked", () => {
    const html = page([
      facts({ name: "Sure" }),
      facts({ name: "Maybe", schedule: { kind: "unknown" } }),
    ]);
    expect(html).toContain("Ready to contact");
    expect(html).toContain("Ask about availability first");
  });

  it("omits a group with nobody in it", () => {
    const html = page([facts({ name: "Sure" })]);
    expect(html).not.toContain("Cannot make the raid window");
  });

  it("shows the reasons a candidate was placed", () => {
    const html = page([facts({ name: "Thistlebrook" })]);
    expect(html).toContain("fills a gap you named");
  });

  it("marks someone already contacted", () => {
    const ranked = rankCandidates([facts({ name: "Known" })], {
      guild: SUBSTITUTE,
      now: NOW,
      lastContactedAt: () => new Date("2026-10-25T00:00:00.000Z"),
    });
    const html = renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW });
    expect(html).toContain("already contacted 2026-10-25");
  });

  it("says when a candidate left no way to reach them", () => {
    const html = page([facts({ name: "Silent", contacts: [] })]);
    expect(html).toContain("no contact details given");
  });

  it("escapes a hostile bio rather than rendering it", () => {
    const html = page([facts({ name: "Tricky", bio: "<img src=x onerror=alert(1)>" })]);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });

  it("escapes a hostile character name in the button labels too", () => {
    const html = page([facts({ name: 'Bad"Name' })]);
    expect(html).not.toContain('aria-label="Accept Bad"Name"');
    expect(html).toContain("Bad&quot;Name");
  });

  it("offers a tick, a maybe and a cross per candidate", () => {
    const html = page([facts({ name: "Pickme" })]);
    expect(html).toContain('data-v="accept"');
    expect(html).toContain('data-v="tentative"');
    expect(html).toContain('data-v="pass"');
  });

  it("remembers a tentative mark from last time, pre-pressed and labelled", () => {
    const ranked = rankCandidates([facts({ name: "Maybe" })], {
      guild: SUBSTITUTE,
      now: NOW,
      personOf: () => ({ interest: "tentative", stage: "seen" }),
    });
    const html = renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW });

    expect(html).toContain("you marked this tentative");
    expect(html).toContain('data-v="tentative" data-on="1"');
  });

  it("keeps a tentative candidate in the results rather than hiding them", () => {
    const ranked = rankCandidates([facts({ name: "Maybe" })], {
      guild: SUBSTITUTE,
      now: NOW,
      personOf: () => ({ interest: "tentative", stage: "seen" }),
    });
    expect(renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW })).toContain("Maybe");
  });

  it("is dark, because class colours and parse bands are drawn for a dark background", () => {
    expect(page([facts({ name: "A" })])).toContain("color-scheme:dark");
  });

  it("inlines the icon so the file travels on its own", () => {
    const html = renderPortfolio(
      rankCandidates([facts({ name: "Iconic", className: "Mage", spec: "Arcane" })], {
        guild: SUBSTITUTE,
        now: NOW,
      }),
      {
        guild: SUBSTITUTE,
        generatedAt: NOW,
        icons: { spell_holy_magicalsentry: "data:image/jpeg;base64,AAAA" },
      },
    );
    expect(html).toContain("url(data:image/jpeg;base64,AAAA)");
    expect(html).not.toContain("./icons/");
  });

  it("uses the spec's icon, not the class's, when the spec is known", () => {
    const html = renderPortfolio(
      rankCandidates([facts({ name: "Frosty", className: "Mage", spec: "Frost" })], {
        guild: SUBSTITUTE,
        now: NOW,
      }),
      {
        guild: SUBSTITUTE,
        generatedAt: NOW,
        icons: { spell_frost_frostbolt02: "data:image/jpeg;base64,BBBB" },
      },
    );
    expect(html).toContain("i-spell_frost_frostbolt02");
  });

  it("embeds a shared icon once however many candidates use it", () => {
    const html = renderPortfolio(
      rankCandidates(
        [
          facts({ name: "One", className: "Mage", spec: "Arcane" }),
          facts({ name: "Two", className: "Mage", spec: "Arcane" }),
          facts({ name: "Three", className: "Mage", spec: "Arcane" }),
        ],
        { guild: SUBSTITUTE, now: NOW },
      ),
      {
        guild: SUBSTITUTE,
        generatedAt: NOW,
        icons: { spell_holy_magicalsentry: "data:image/jpeg;base64,AAAA" },
      },
    );
    expect(html.split("data:image/jpeg;base64,AAAA").length - 1).toBe(1);
  });

  it("falls back to a class-coloured swatch when no icon was fetched", () => {
    const html = page([facts({ name: "Plain", className: "Warlock" })]);
    expect(html).toContain("#8788EE");
    expect(html).not.toContain('<img class="swatch"');
  });

  it("names a player's other characters on the one card", () => {
    const ranked = rankCandidates([facts({ name: "Suricon" })], { guild: SUBSTITUTE, now: NOW });
    const withAlts = ranked.map((r) => ({
      ...r,
      alsoPlays: ["Suricoo (Mage)", "Suricox (Rogue)"],
    }));
    const html = renderPortfolio(withAlts, { guild: SUBSTITUTE, generatedAt: NOW });

    expect(html).toContain("also plays");
    expect(html).toContain("Suricoo (Mage)");
    expect(html).toContain("Suricox (Rogue)");
  });

  it("says nothing about other characters when there are none", () => {
    expect(page([facts({ name: "Only" })])).not.toContain("also plays");
  });

  it("tells the story of how a person got here", () => {
    const ranked = rankCandidates([facts({ name: "Tracked" })], {
      guild: SUBSTITUTE,
      now: NOW,
      historyOf: () => [
        {
          at: "2026-11-28T10:00:00.000Z",
          field: "interest",
          from: "none",
          to: "shortlisted",
          why: null,
        },
        {
          at: "2026-11-29T10:00:00.000Z",
          field: "stage",
          from: "seen",
          to: "contacted",
          why: null,
        },
      ],
    });
    const html = renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW });

    expect(html).toContain("shortlisted 28 Nov");
    expect(html).toContain("contacted 29 Nov");
  });

  it("calls a cleared shortlist unmarked rather than none", () => {
    const ranked = rankCandidates([facts({ name: "Undone" })], {
      guild: SUBSTITUTE,
      now: NOW,
      historyOf: () => [
        {
          at: "2026-11-28T10:00:00.000Z",
          field: "interest",
          from: "shortlisted",
          to: "none",
          why: null,
        },
      ],
    });
    expect(renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW })).toContain(
      "unmarked 28 Nov",
    );
  });

  it("says nothing where nothing has happened yet", () => {
    expect(page([facts({ name: "Fresh" })])).not.toContain('class="trail"');
  });

  it("shows caveats so the gaps are not invisible", () => {
    const html = page([facts({ name: "A" })], ["Guilds of WoW not covered"]);
    expect(html).toContain("Gaps in this sweep");
    expect(html).toContain("Guilds of WoW not covered");
  });

  it("renders an empty sweep without falling over", () => {
    expect(page([])).toContain("0 candidates");
  });
});

describe("the mark buttons", () => {
  it("says so when whatever shows the page will not run the script", () => {
    const html = page([facts({ name: "A" })]);
    expect(html).toContain("<noscript>");
    expect(html).toContain("your clicks will do nothing");
  });

  it("carries the pressed state for a screen reader, not only in colour", () => {
    const ranked = rankCandidates([facts({ name: "Picked" })], {
      guild: SUBSTITUTE,
      now: NOW,
      personOf: () => ({ interest: "shortlisted", stage: "seen" }),
    });
    const html = renderPortfolio(ranked, { guild: SUBSTITUTE, generatedAt: NOW });

    expect(html).toContain('data-v="accept" data-on="1" aria-pressed="true"');
    expect(html).toContain('data-v="pass" aria-pressed="false"');
  });

  it("starts every button unpressed for a candidate with no verdict", () => {
    const html = page([facts({ name: "Fresh" })]);
    expect(html).not.toContain('aria-pressed="true"');
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
  });

  it("rings the pressed button, so a mark is not carried by a dark fill alone", () => {
    expect(page([facts({ name: "A" })])).toContain('.mark[data-on="1"]{box-shadow');
  });

  it("clears aria-pressed alongside data-on when another mark is chosen", () => {
    const html = page([facts({ name: "A" })]);
    expect(html).toContain("o.setAttribute('aria-pressed','false')");
    expect(html).toContain("b.setAttribute('aria-pressed',on?'false':'true')");
  });
});
