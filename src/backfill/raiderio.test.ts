import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger } from "../ledger/ledger.js";
import type { BackfilledThread } from "../sources/raiderio/threads.js";
import { backfilledThread } from "../sources/raiderio/threads.js";
import { applyRaiderioBackfill } from "./raiderio.js";

const OURS = ["testofficer"];

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../fixtures/raiderio/${name}.json`, import.meta.url), "utf8"),
  );
}

const noReply = (): BackfilledThread => backfilledThread(fixture("thread-no-reply"), OURS);
const replied = (): BackfilledThread => backfilledThread(fixture("thread-replied"), OURS);

let ledger: Ledger;

beforeEach(async () => {
  ledger = await Ledger.open();
});

afterEach(() => {
  ledger.close();
});

describe("applyRaiderioBackfill", () => {
  it("creates candidates and marks them contacted", () => {
    const summary = applyRaiderioBackfill(ledger, [noReply()]);

    expect(summary).toEqual({ imported: 1, created: 1, replied: 0 });
    const candidate = ledger.personFor(noReply().key);
    expect(candidate?.stage).toBe("contacted");
    expect(candidate?.displayName).toBe("Tinwright");
  });

  it("promotes a candidate who wrote back to 'replied'", () => {
    applyRaiderioBackfill(ledger, [replied()]);
    expect(ledger.personFor(replied().key)?.stage).toBe("replied");
  });

  it("keeps backfilled people out of the outreach queue entirely", () => {
    applyRaiderioBackfill(ledger, [noReply(), replied()]);

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck()).toEqual([]);
  });

  it("still hides a backfilled candidate who resurfaces in a later search", () => {
    applyRaiderioBackfill(ledger, [noReply()]);

    // The same person turns up again in tomorrow's Raider.IO sweep.
    const key = noReply().key;
    ledger.recordSighting({
      identity: { region: "eu", realm: "Kazzak", name: "Tinwright" },
      venue: "raiderio",
      at: new Date("2026-11-27T10:00:00.000Z"),
    });

    expect(ledger.readyForOutreach()).toEqual([]);
    expect(ledger.awaitingThreadCheck()).toEqual([]);
    expect(ledger.lastContactedAt(key)).not.toBeNull();
  });

  it("is safe to run twice", () => {
    applyRaiderioBackfill(ledger, [noReply()]);
    const second = applyRaiderioBackfill(ledger, [noReply()]);

    expect(second.created).toBe(0);
    expect(ledger.readyForOutreach()).toEqual([]);
  });

  it("records the account alias so an alt can be spotted later", () => {
    applyRaiderioBackfill(ledger, [noReply()]);

    expect(ledger.candidatesForAlias({ kind: "raiderio", value: "51001" })).toEqual([
      noReply().key,
    ]);
  });
});
