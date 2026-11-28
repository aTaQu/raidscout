import { describe, expect, it } from "vitest";
import {
  battletagFromText,
  candidateKey,
  discordHandleFromCaption,
  normaliseAlias,
  parseCandidateKey,
  realmSlug,
  venueRealmSlug,
} from "./identity.js";

describe("realmSlug", () => {
  it("lowercases and hyphenates multi-word realms", () => {
    expect(realmSlug("Tarren Mill")).toBe("tarren-mill");
    expect(realmSlug("Twisting Nether")).toBe("twisting-nether");
  });

  it("drops apostrophes, straight and curly", () => {
    expect(realmSlug("Al'Akir")).toBe("alakir");
    expect(realmSlug("Zul’jin")).toBe("zuljin");
  });
});

describe("candidateKey", () => {
  it("builds region/realm/name", () => {
    expect(candidateKey({ region: "eu", realm: "Silvermoon", name: "Fluoroquin" })).toBe(
      "eu/silvermoon/fluoroquin",
    );
  });

  it("keeps same-named characters on different realms apart", () => {
    const draenor = candidateKey({ region: "eu", realm: "Draenor", name: "Mythic" });
    const thunderhorn = candidateKey({ region: "us", realm: "Thunderhorn", name: "Mythic" });
    expect(draenor).not.toBe(thunderhorn);
  });

  it("preserves accented characters in names", () => {
    expect(candidateKey({ region: "eu", realm: "Silvermoon", name: "Saürfang" })).toBe(
      "eu/silvermoon/saürfang",
    );
  });

  it("rejects an empty name or realm", () => {
    expect(() => candidateKey({ region: "eu", realm: "Draenor", name: "  " })).toThrow(/name/);
    expect(() => candidateKey({ region: "eu", realm: "", name: "Roams" })).toThrow(/realm/);
  });

  it("round-trips through parseCandidateKey", () => {
    const key = candidateKey({ region: "eu", realm: "Tarren Mill", name: "Miraix" });
    expect(parseCandidateKey(key)).toEqual({
      region: "eu",
      realm: "tarren-mill",
      name: "miraix",
    });
  });
});

describe("parseCandidateKey", () => {
  it("rejects malformed keys", () => {
    expect(() => parseCandidateKey("eu/silvermoon")).toThrow(/malformed/);
    expect(() => parseCandidateKey("eu//roams")).toThrow(/malformed/);
  });

  it("rejects an unknown region", () => {
    expect(() => parseCandidateKey("xx/silvermoon/roams")).toThrow(/region/);
  });
});

describe("normaliseAlias", () => {
  it("strips a leading @ and lowercases Discord handles", () => {
    expect(normaliseAlias("discord", "@_Remien")).toEqual({ kind: "discord", value: "_remien" });
  });

  it("accepts well-formed battletags only", () => {
    expect(normaliseAlias("battletag", "Ape#2145")).toEqual({
      kind: "battletag",
      value: "ape#2145",
    });
    expect(normaliseAlias("battletag", "Ape")).toBeNull();
  });

  it("accepts numeric Warcraft Logs ids only", () => {
    expect(normaliseAlias("wcl", "12345")).toEqual({ kind: "wcl", value: "12345" });
    expect(normaliseAlias("wcl", "fluoroquine-46")).toBeNull();
  });

  it("returns null for blank input", () => {
    expect(normaliseAlias("discord", "   ")).toBeNull();
  });
});

describe("discordHandleFromCaption", () => {
  it("reads the real-world 'disc:' form", () => {
    expect(discordHandleFromCaption("disc: _remien")).toEqual({
      kind: "discord",
      value: "_remien",
    });
  });

  it("handles other labels and separators", () => {
    expect(discordHandleFromCaption("Discord - Foo.Bar")?.value).toBe("foo.bar");
    expect(discordHandleFromCaption("dc = someone")?.value).toBe("someone");
  });

  it("finds a handle mid-caption", () => {
    const caption = "Old warrior, multiple CE since Shadowlands. discord: warr_guy thanks!";
    expect(discordHandleFromCaption(caption)?.value).toBe("warr_guy");
  });

  it("returns null rather than guessing when there is no label", () => {
    expect(discordHandleFromCaption("Multiple CE since Shadowlands")).toBeNull();
    expect(discordHandleFromCaption("")).toBeNull();
  });

  it("returns null when the label is there but no handle follows", () => {
    expect(discordHandleFromCaption("disc:  ")).toBeNull();
  });

  it("reads the reverse order, which is just as common", () => {
    // Real bio: "7/8 MM actuellement <logs link> Gwaketan on Discord"
    expect(discordHandleFromCaption("7/8 MM actuellement Gwaketan on Discord")?.value).toBe(
      "gwaketan",
    );
    expect(discordHandleFromCaption("reach me @ discord: ferix")?.value).toBe("ferix");
  });
});

describe("battletagFromText", () => {
  it("finds a tag written with no label at all", () => {
    // Real bio opened with the bare tag and never mentioned Discord.
    expect(battletagFromText("tchitchi#2543 Strong experience of modern WoW")).toEqual({
      kind: "battletag",
      value: "tchitchi#2543",
    });
  });

  it("finds a tag buried mid-sentence", () => {
    expect(battletagFromText("add me, Someone#21317, happy to chat")?.value).toBe("someone#21317");
  });

  it("accepts non-ASCII names", () => {
    expect(battletagFromText("Saürfang#1234")?.value).toBe("saürfang#1234");
  });

  it("is not fooled by a keystone level or a raid count", () => {
    expect(battletagFromText("pushing +20 keys, 7/8 M")).toBeNull();
    expect(battletagFromText("no tag here")).toBeNull();
  });
});

describe("venueRealmSlug", () => {
  it("keeps accents, unlike the key slug", () => {
    expect(venueRealmSlug("Confrérie du Thorium")).toBe("confrérie-du-thorium");
    expect(realmSlug("Confrérie du Thorium")).toBe("confrerie-du-thorium");
  });

  it("lowercases and dashes the display name a Discord post gives", () => {
    expect(venueRealmSlug("Tarren Mill")).toBe("tarren-mill");
  });

  it("drops apostrophes, which no venue slug carries", () => {
    expect(venueRealmSlug("Zul'jin")).toBe("zuljin");
  });

  it("collapses repeated spaces rather than leaving an empty segment", () => {
    expect(venueRealmSlug("  Twisting   Nether ")).toBe("twisting-nether");
  });
});
