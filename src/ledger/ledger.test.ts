import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Alias, CandidateKey, CharacterIdentity } from "../identity/identity.js";
import { candidateKey, normaliseAlias } from "../identity/identity.js";
import { Ledger } from "./ledger.js";

const FLUOROQUIN: CharacterIdentity = { region: "eu", realm: "Silvermoon", name: "Fluoroquin" };
const ROAMS: CharacterIdentity = { region: "eu", realm: "Draenor", name: "Roams" };

const DAY_ONE = new Date("2026-11-20T10:00:00.000Z");
const DAY_TWO = new Date("2026-11-21T10:00:00.000Z");

function discord(handle: string): Alias {
  const alias = normaliseAlias("discord", handle);
  if (alias === null) throw new Error(`test setup: "${handle}" is not a usable handle`);
  return alias;
}

let ledger: Ledger;

beforeEach(async () => {
  ledger = await Ledger.open();
});

afterEach(() => {
  ledger.close();
});

describe("recordSighting", () => {
  it("creates a candidate the first time and reports it as new", () => {
    const { key, created } = ledger.recordSighting({
      identity: FLUOROQUIN,
      venue: "discord",
      at: DAY_ONE,
    });

    expect(created).toBe(true);
    expect(key).toBe("eu/silvermoon/fluoroquin");
    expect(ledger.personFor(key)?.stage).toBe("seen");
  });

  it("does not duplicate a candidate seen again on another venue", () => {
    ledger.recordSighting({ identity: FLUOROQUIN, venue: "discord", at: DAY_ONE });
    const second = ledger.recordSighting({ identity: FLUOROQUIN, venue: "raiderio", at: DAY_TWO });

    expect(second.created).toBe(false);
    const candidate = ledger.get(second.key);
    expect(candidate?.firstSeenAt).toBe(DAY_ONE.toISOString());
    expect(candidate?.lastSeenAt).toBe(DAY_TWO.toISOString());
  });

  it("keeps the venue's spelling of the name while keying on the normalised form", () => {
    const { key } = ledger.recordSighting({
      identity: { region: "eu", realm: "Silvermoon", name: "Saürfang" },
      displayName: "Saürfang",
      venue: "raiderio",
      at: DAY_ONE,
    });

    expect(key).toBe("eu/silvermoon/saürfang");
    expect(ledger.get(key)?.displayName).toBe("Saürfang");
  });

  it("does not disturb interest or stage when sighted again", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setInterest(key, "shortlisted");
    ledger.setStage(key, "replied");

    ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_TWO });

    expect(ledger.personFor(key)?.interest).toBe("shortlisted");
    expect(ledger.personFor(key)?.stage).toBe("replied");
  });

  it("attaches aliases given with the sighting", () => {
    const handle = discord("_remien");
    const { key } = ledger.recordSighting({
      identity: ROAMS,
      venue: "raiderio",
      aliases: [handle],
      at: DAY_ONE,
    });

    expect(ledger.candidatesForAlias(handle)).toEqual([key]);
  });
});

describe("contact history", () => {
  it("reports never-contacted candidates as null", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    expect(ledger.lastContactedAt(key)).toBeNull();
  });

  it("records a contact and moves the candidate to 'contacted'", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_TWO, note: "daytime pitch" });

    expect(ledger.lastContactedAt(key)?.toISOString()).toBe(DAY_TWO.toISOString());
    expect(ledger.personFor(key)?.stage).toBe("contacted");
  });

  it("returns the most recent of several contacts", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_ONE });
    ledger.recordContact(key, { channel: "battlenet", at: DAY_TWO });

    expect(ledger.lastContactedAt(key)?.toISOString()).toBe(DAY_TWO.toISOString());
  });

  it("does not downgrade a candidate who already replied", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.setStage(key, "replied");
    ledger.recordContact(key, { channel: "discord", at: DAY_TWO });

    expect(ledger.personFor(key)?.stage).toBe("replied");
  });

  it("refuses to record contact against an unknown candidate", () => {
    const stranger = candidateKey({ region: "eu", realm: "Kazzak", name: "Nobody" });
    expect(() => ledger.recordContact(stranger, { channel: "discord", at: DAY_ONE })).toThrow(
      /no candidate/,
    );
  });
});

describe("outreach guard", () => {
  it("holds a new candidate back until their venue inbox has been checked", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });

    expect(ledger.awaitingThreadCheck().map((c) => c.key)).toEqual([key]);
    expect(ledger.readyForOutreach()).toEqual([]);
  });

  it("clears a candidate for outreach once checked", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.markThreadsChecked(key, DAY_ONE);

    expect(ledger.awaitingThreadCheck()).toEqual([]);
    expect(ledger.readyForOutreach().map((c) => c.key)).toEqual([key]);
  });

  it("re-queues a cleared candidate when they are sighted again", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.markThreadsChecked(key, DAY_ONE);
    ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_TWO });

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck().map((c) => c.key)).toEqual([key]);
  });

  it("never offers a candidate we are already talking to, however that thread started", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.recordExistingThread(key, { channel: "raiderio", at: DAY_ONE });
    ledger.markThreadsChecked(key, DAY_TWO);

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck()).toEqual([]);
    expect(ledger.personFor(key)?.stage).toBe("contacted");
  });

  it("notes why a backfilled thread is on the record", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.recordExistingThread(key, { channel: "raiderio", at: DAY_ONE });

    expect(ledger.lastContactedAt(key)?.toISOString()).toBe(DAY_ONE.toISOString());
  });

  it("orders the ready list newest sighting first", () => {
    const a = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    const b = ledger.recordSighting({ identity: FLUOROQUIN, venue: "discord", at: DAY_TWO });
    ledger.markThreadsChecked(a.key, DAY_TWO);
    ledger.markThreadsChecked(b.key, DAY_TWO);

    expect(ledger.readyForOutreach().map((c) => c.key)).toEqual([b.key, a.key]);
  });

  it("excludes candidates already passed on", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.markThreadsChecked(key, DAY_ONE);
    ledger.setInterest(key, "passed");

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck()).toEqual([]);
  });
});

describe("suspectedAltLinks", () => {
  it("flags one handle appearing on two characters", () => {
    const handle = discord("_remien");
    const main = ledger.recordSighting({
      identity: ROAMS,
      venue: "raiderio",
      aliases: [handle],
      at: DAY_ONE,
    });
    const alt = ledger.recordSighting({
      identity: FLUOROQUIN,
      venue: "discord",
      aliases: [handle],
      at: DAY_TWO,
    });

    const links = ledger.suspectedAltLinks();
    expect(links).toHaveLength(1);
    expect(links[0]?.alias.value).toBe("_remien");
    expect(links[0]?.candidates).toEqual([main.key, alt.key].sort());
  });

  it("does not flag a handle seen twice on the same character", () => {
    const handle = discord("_remien");
    ledger.recordSighting({ identity: ROAMS, venue: "raiderio", aliases: [handle], at: DAY_ONE });
    ledger.recordSighting({ identity: ROAMS, venue: "discord", aliases: [handle], at: DAY_TWO });

    expect(ledger.suspectedAltLinks()).toEqual([]);
  });

  it("keeps same-named characters on different realms apart", () => {
    ledger.recordSighting({
      identity: { region: "eu", realm: "Draenor", name: "Mythic" },
      venue: "discord",
      at: DAY_ONE,
    });
    ledger.recordSighting({
      identity: { region: "us", realm: "Thunderhorn", name: "Mythic" },
      venue: "discord",
      at: DAY_ONE,
    });

    expect(ledger.awaitingThreadCheck()).toHaveLength(2);
    expect(ledger.suspectedAltLinks()).toEqual([]);
  });
});

describe("lastContact", () => {
  it("records which channel the message went out on", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.recordContact(key, { channel: "battlenet", at: DAY_TWO, note: "daytime pitch" });

    expect(ledger.lastContact(key)).toEqual({
      at: DAY_TWO,
      channel: "battlenet",
      note: "daytime pitch",
    });
  });

  it("returns the most recent channel when there were several", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.recordContact(key, { channel: "raiderio", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_TWO });

    expect(ledger.lastContact(key)?.channel).toBe("discord");
  });

  it("is null for someone never contacted", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    expect(ledger.lastContact(key)).toBeNull();
  });
});

describe("declined", () => {
  it("is a separate answer from passed", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.setStage(key, "declined");
    expect(ledger.personFor(key)?.stage).toBe("declined");
  });

  it("closes the candidate like passed does", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "discord", at: DAY_ONE });
    ledger.markThreadsChecked(key, DAY_ONE);
    ledger.setStage(key, "declined");

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck()).toEqual([]);
  });
});

describe("merging characters into one person", () => {
  const MAIN: CharacterIdentity = { region: "eu", realm: "Tarren Mill", name: "Miraixx" };
  const ALT: CharacterIdentity = { region: "eu", realm: "Tarren Mill", name: "Miraix" };

  function pair() {
    const main = ledger.recordSighting({ identity: MAIN, venue: "raiderio", at: DAY_ONE });
    const alt = ledger.recordSighting({ identity: ALT, venue: "raiderio", at: DAY_ONE });
    return { main: main.key, alt: alt.key };
  }

  it("puts both characters under one person", () => {
    const { main, alt } = pair();
    const { personId } = ledger.mergeCharacters(main, alt);

    expect(
      ledger
        .charactersOf(personId)
        .map((c) => c.key)
        .sort(),
    ).toEqual([alt, main].sort());
    expect(ledger.personFor(alt)?.id).toBe(personId);
  });

  it("keeps the further-along stage, so a merge never loses a conversation", () => {
    const { main, alt } = pair();
    ledger.setStage(alt, "replied");

    const { personId } = ledger.mergeCharacters(main, alt);
    expect(ledger.getPerson(personId)?.stage).toBe("replied");
  });

  it("keeps a shortlist held on either side", () => {
    const { main, alt } = pair();
    ledger.setInterest(alt, "shortlisted");

    const { personId } = ledger.mergeCharacters(main, alt);
    expect(ledger.getPerson(personId)?.interest).toBe("shortlisted");
  });

  it("carries the alt's contacts over, so writing to one is writing to them", () => {
    const { main, alt } = pair();
    ledger.recordContact(alt, { channel: "discord", at: DAY_TWO });

    ledger.mergeCharacters(main, alt);
    expect(ledger.lastContactedAt(main)?.toISOString()).toBe(DAY_TWO.toISOString());
  });

  it("is a no-op when they are already the same person", () => {
    const { main, alt } = pair();
    const first = ledger.mergeCharacters(main, alt);
    expect(ledger.mergeCharacters(main, alt).personId).toBe(first.personId);
  });

  it("refuses an unknown character rather than inventing one", () => {
    const { main } = pair();
    expect(() => ledger.mergeCharacters(main, "eu/kazzak/nobody" as never)).toThrow(/no candidate/);
  });
});

describe("splitting a merge back apart", () => {
  it("gives the character its own person again", () => {
    const main = ledger.recordSighting({
      identity: { region: "eu", realm: "Tarren Mill", name: "Miraixx" },
      venue: "raiderio",
      at: DAY_ONE,
    });
    const alt = ledger.recordSighting({
      identity: { region: "eu", realm: "Tarren Mill", name: "Miraix" },
      venue: "raiderio",
      at: DAY_ONE,
    });
    ledger.mergeCharacters(main.key, alt.key);

    const { personId } = ledger.splitCharacter(alt.key);

    expect(personId).not.toBe(ledger.personFor(main.key)?.id);
    expect(ledger.charactersOf(personId).map((c) => c.key)).toEqual([alt.key]);
  });

  it("does nothing to a character that was never merged", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    const before = ledger.personFor(key)?.id;
    expect(ledger.splitCharacter(key).personId).toBe(before);
  });
});

describe("history", () => {
  it("records every move on both axes with its reason", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setInterest(key, "shortlisted", "strong parse");
    ledger.setStage(key, "contacted", "wrote on discord");

    const person = ledger.personFor(key);
    const trail = ledger.history(person?.id ?? 0);

    expect(trail.map((h) => [h.field, h.from, h.to, h.why])).toEqual([
      ["interest", "none", "shortlisted", "strong parse"],
      ["stage", "seen", "contacted", "wrote on discord"],
    ]);
  });

  it("does not record a move that changed nothing", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setInterest(key, "none");
    expect(ledger.history(ledger.personFor(key)?.id ?? 0)).toEqual([]);
  });
});

describe("follow-ups", () => {
  it("lists people whose chase date has arrived", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setFollowUp(key, DAY_TWO);

    expect(ledger.due(new Date("2026-11-21T12:00:00.000Z")).map((p) => p.displayName)).toEqual([
      "Roams",
    ]);
  });

  it("does not chase someone whose date has not come", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setFollowUp(key, new Date("2026-12-25T00:00:00.000Z"));
    expect(ledger.due(DAY_TWO)).toEqual([]);
  });

  it.each([
    ["they declined", (key: CandidateKey) => ledger.setStage(key, "declined")],
    ["they joined", (key: CandidateKey) => ledger.setStage(key, "joined")],
    ["we passed", (key: CandidateKey) => ledger.setInterest(key, "passed")],
  ])("stops chasing once it is settled: %s", (_label, settle) => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.setFollowUp(key, DAY_TWO);
    settle(key);
    expect(ledger.due(new Date("2026-12-01T00:00:00.000Z"))).toEqual([]);
  });

  it.each(["replied", "trial"] as const)(
    "flags a %s conversation that went quiet too, not just an unanswered one",
    (stage) => {
      const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
      ledger.recordContact(key, { channel: "discord", at: DAY_ONE });
      ledger.setStage(key, stage);

      const quiet = ledger.goneQuiet(new Date("2026-12-05T00:00:00.000Z"), 7);
      expect(quiet.map((p) => p.displayName)).toEqual(["Roams"]);
    },
  );

  it("does not flag a conversation that has settled", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_ONE });
    ledger.setStage(key, "joined");
    expect(ledger.goneQuiet(new Date("2026-12-05T00:00:00.000Z"), 7)).toEqual([]);
  });

  it("flags a conversation that has gone quiet with nothing scheduled", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_ONE });

    const quiet = ledger.goneQuiet(new Date("2026-12-05T00:00:00.000Z"), 7);
    expect(quiet.map((p) => p.displayName)).toEqual(["Roams"]);
  });

  it("does not flag one that has a chase booked", () => {
    const { key } = ledger.recordSighting({ identity: ROAMS, venue: "raiderio", at: DAY_ONE });
    ledger.recordContact(key, { channel: "discord", at: DAY_ONE });
    ledger.setFollowUp(key, new Date("2026-12-10T00:00:00.000Z"));

    expect(ledger.goneQuiet(new Date("2026-12-05T00:00:00.000Z"), 7)).toEqual([]);
  });
});
