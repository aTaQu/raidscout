import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger } from "../ledger/ledger.js";
import { renderThreadCheck, threadCheckList } from "./thread-check.js";

let ledger: Ledger;

beforeEach(async () => {
  ledger = await Ledger.open();
});

afterEach(() => {
  ledger.close();
});

describe("findByName", () => {
  it("finds a candidate by character name", async () => {
    ledger.recordSighting({
      identity: { region: "eu", realm: "Kazzak", name: "Thistlebrook" },
      venue: "raiderio",
      at: new Date("2026-11-28T00:00:00.000Z"),
    });
    expect(ledger.findByName("Thistlebrook").map((c) => c.key)).toEqual(["eu/kazzak/thistlebrook"]);
  });

  it("is case-insensitive", () => {
    ledger.recordSighting({
      identity: { region: "eu", realm: "Kazzak", name: "Thistlebrook" },
      venue: "raiderio",
      at: new Date(),
    });
    expect(ledger.findByName("THISTLEBROOK")).toHaveLength(1);
  });

  it("returns both when the same name exists on two realms", () => {
    for (const realm of ["Kazzak", "Draenor"]) {
      ledger.recordSighting({
        identity: { region: "eu", realm, name: "Mythic" },
        venue: "raiderio",
        at: new Date(),
      });
    }
    expect(ledger.findByName("Mythic")).toHaveLength(2);
  });

  it("returns nothing for an unknown name", () => {
    expect(ledger.findByName("Nobody")).toEqual([]);
  });
});

describe("threadCheckList", () => {
  it("builds inbox and character links per candidate", () => {
    ledger.recordSighting({
      identity: { region: "eu", realm: "Tarren Mill", name: "Thistlebrook" },
      venue: "raiderio",
      at: new Date(),
    });
    const items = threadCheckList(ledger.awaitingThreadCheck());

    expect(items).toHaveLength(1);
    expect(items[0]?.links.map((l) => l.label)).toEqual(["Raider.IO messages", "character"]);
    expect(items[0]?.links[1]?.url).toContain("/eu/tarren-mill/thistlebrook");
  });

  it("drops a candidate once their inbox has been checked", () => {
    const { key } = ledger.recordSighting({
      identity: { region: "eu", realm: "Kazzak", name: "Checked" },
      venue: "raiderio",
      at: new Date("2026-11-28T00:00:00.000Z"),
    });
    ledger.markThreadsChecked(key, new Date("2026-11-28T01:00:00.000Z"));

    expect(threadCheckList(ledger.awaitingThreadCheck())).toEqual([]);
  });
});

describe("renderThreadCheck", () => {
  it("says so plainly when there is nothing to check", () => {
    expect(renderThreadCheck([])).toContain("has had their venue inbox checked");
  });

  it("lists each candidate with clickable links", () => {
    ledger.recordSighting({
      identity: { region: "eu", realm: "Kazzak", name: "Thistlebrook" },
      venue: "raiderio",
      at: new Date(),
    });
    const text = renderThreadCheck(threadCheckList(ledger.awaitingThreadCheck()));
    expect(text).toContain("**Thistlebrook**");
    expect(text).toContain("[Raider.IO messages](https://raiderio.com/messages)");
  });
});
