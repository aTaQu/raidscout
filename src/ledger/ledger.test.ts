import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Alias, CharacterIdentity } from "../identity/identity.js";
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
