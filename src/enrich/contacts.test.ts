import { describe, expect, it } from "vitest";
import { candidateKey } from "../identity/identity.js";
import type { CandidateFacts, ContactPoint } from "../sources/types.js";
import {
  applyCapturedContacts,
  ensureContactRoute,
  inGameAddress,
  sortContacts,
} from "./contacts.js";

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    identity: { region: "eu", realm: "Tarren Mill", name: "Thistlebrook" },
    displayName: "Thistlebrook",
    venue: "discord",
    sourceRef: "t",
    seenAt: new Date("2026-11-28T00:00:00.000Z"),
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
    schedule: { kind: "unknown" },
    contacts: [],
    aliases: [],
    bio: null,
    listedAt: null,
    ...over,
  };
}

describe("inGameAddress", () => {
  it("strips spaces so it can be typed into a whisper", () => {
    expect(inGameAddress("Thistlebrook", "Tarren Mill")).toBe("Thistlebrook-TarrenMill");
  });

  it("strips apostrophes too", () => {
    expect(inGameAddress("Someone", "Al'Akir")).toBe("Someone-AlAkir");
  });
});

describe("ensureContactRoute", () => {
  it("gives a candidate with nothing an in-game route rather than no route", () => {
    expect(ensureContactRoute(facts()).contacts).toEqual([
      { kind: "in-game", value: "Thistlebrook-TarrenMill" },
    ]);
  });

  it("keeps a real handle ahead of the in-game fallback", () => {
    const result = ensureContactRoute(facts({ contacts: [{ kind: "discord", value: "thistle" }] }));
    expect(result.contacts.map((c) => c.kind)).toEqual(["discord", "in-game"]);
  });

  it("orders Discord above Battle.net above site messaging", () => {
    const messy: ContactPoint[] = [
      { kind: "raiderio", value: "https://raiderio.com/x" },
      { kind: "battlenet", value: "someone#2543" },
      { kind: "discord", value: "someone" },
    ];
    expect(sortContacts(messy).map((c) => c.kind)).toEqual(["discord", "battlenet", "raiderio"]);
  });

  it("collapses the same handle seen on two surfaces", () => {
    const result = ensureContactRoute(
      facts({
        contacts: [
          { kind: "discord", value: "thistle" },
          { kind: "discord", value: "Thistle" },
        ],
      }),
    );
    expect(result.contacts.filter((c) => c.kind === "discord")).toHaveLength(1);
  });

  it("does not add a second in-game route if the venue already gave one", () => {
    const result = ensureContactRoute(facts({ contacts: [{ kind: "in-game", value: "mail me" }] }));
    expect(result.contacts).toHaveLength(1);
  });
});

describe("applyCapturedContacts", () => {
  const keyOf = (f: CandidateFacts) => candidateKey(f.identity);

  it("folds a captured battletag in for a candidate who had nothing", () => {
    const [merged] = applyCapturedContacts(
      [facts()],
      [{ key: "eu/tarren-mill/thistlebrook", battletag: "someone#2543" }],
      keyOf,
    );
    expect(merged?.contacts.map((c) => c.kind)).toEqual(["battlenet", "in-game"]);
  });

  it("leaves the venue's own handle in front of a captured one", () => {
    const [merged] = applyCapturedContacts(
      [facts({ contacts: [{ kind: "discord", value: "fromtheadvert" }] })],
      [{ key: "eu/tarren-mill/thistlebrook", battletag: "someone#2543" }],
      keyOf,
    );
    expect(merged?.contacts[0]).toEqual({ kind: "discord", value: "fromtheadvert" });
  });

  it("still guarantees a route for candidates no capture covered", () => {
    const [merged] = applyCapturedContacts([facts()], [], keyOf);
    expect(merged?.contacts).toEqual([{ kind: "in-game", value: "Thistlebrook-TarrenMill" }]);
  });
});
