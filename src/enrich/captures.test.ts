import { describe, expect, it } from "vitest";
import {
  capturedFromProfiles,
  declarationCount,
  declaredMains,
  profileCaptureSchema,
} from "./captures.js";

function profile(over: Record<string, unknown>) {
  return { region: "eu", realm: "Tarren Mill", name: "Alty", ...over };
}

describe("profileCaptureSchema", () => {
  it("accepts a capture that declares nothing but the character", () => {
    expect(profileCaptureSchema.safeParse(profile({})).success).toBe(true);
  });

  it("rejects a capture with no character to attach anything to", () => {
    expect(profileCaptureSchema.safeParse({ battletag: "Who#1234" }).success).toBe(false);
  });

  it("rejects a region Raider.IO does not serve", () => {
    expect(profileCaptureSchema.safeParse(profile({ region: "mars" })).success).toBe(false);
  });
});

describe("capturedFromProfiles", () => {
  it("keys each capture the same way a sighting is keyed", () => {
    const [first] = capturedFromProfiles([profile({})]);
    expect(first?.key).toBe("eu/tarren-mill/alty");
  });

  it("carries the contact fields across", () => {
    const [first] = capturedFromProfiles([profile({ battletag: "Alty#2143", discord: "altyshk" })]);
    expect(first).toMatchObject({ battletag: "Alty#2143", discord: "altyshk" });
  });

  it("reads the declared main out of the customizations block", () => {
    const [first] = capturedFromProfiles([
      profile({ characterCustomizations: { main_character: "Altyshk" } }),
    ]);
    expect(first?.mainCharacter).toBe("Altyshk");
  });

  it("treats an empty declaration as no declaration", () => {
    const [first] = capturedFromProfiles([
      profile({ characterCustomizations: { main_character: "  " } }),
    ]);
    expect(first?.mainCharacter).toBeUndefined();
  });

  it("refuses a payload that is not a list of captures", () => {
    expect(() => capturedFromProfiles({ nope: true })).toThrow();
  });
});

describe("declaredMains", () => {
  it("resolves a bare name on the alt's own realm", () => {
    const links = declaredMains(
      capturedFromProfiles([profile({ characterCustomizations: { main_character: "Altyshk" } })]),
    );
    expect(links).toEqual([{ altKey: "eu/tarren-mill/alty", mainKey: "eu/tarren-mill/altyshk" }]);
  });

  it("follows a declaration that names another realm", () => {
    const links = declaredMains(
      capturedFromProfiles([
        profile({ characterCustomizations: { main_character: "Altyshk-Kazzak" } }),
      ]),
    );
    expect(links[0]?.mainKey).toBe("eu/kazzak/altyshk");
  });

  it("stays in the alt's region, because Raider.IO declares within one", () => {
    const links = declaredMains(
      capturedFromProfiles([
        profile({ region: "us", characterCustomizations: { main_character: "Altyshk" } }),
      ]),
    );
    expect(links[0]?.mainKey).toBe("us/tarren-mill/altyshk");
  });

  it("ignores a character that declares itself its own main", () => {
    expect(
      declaredMains(
        capturedFromProfiles([profile({ characterCustomizations: { main_character: "Alty" } })]),
      ),
    ).toEqual([]);
  });

  it("ignores a capture with no declaration", () => {
    expect(declaredMains(capturedFromProfiles([profile({})]))).toEqual([]);
  });
});

describe("declaredMains, on realms whose slug has dashes", () => {
  const link = (declared: string, realm = "Tarren Mill") =>
    declaredMains(
      capturedFromProfiles([
        {
          region: "eu",
          realm,
          name: "Alty",
          characterCustomizations: { main_character: declared },
        },
      ]),
    );

  it("splits on the first dash, because a realm slug may hold several", () => {
    expect(link("Dawoop-tarren-mill")[0]?.mainKey).toBe("eu/tarren-mill/dawoop");
  });

  it("resolves the spelled-out realm to the same key as its slug", () => {
    expect(link("Dawoop-Tarren Mill")[0]?.mainKey).toBe(link("Dawoop-tarren-mill")[0]?.mainKey);
  });

  it("drops a declaration with no realm rather than killing the sweep", () => {
    expect(link("Dawoop-")).toEqual([]);
  });

  it("drops a declaration with no character name", () => {
    expect(link("-Dawoop")).toEqual([]);
  });
});

describe("declarationCount", () => {
  it("counts the captures that declared anything, resolvable or not", () => {
    const captured = capturedFromProfiles([
      {
        region: "eu",
        realm: "Kazzak",
        name: "A",
        characterCustomizations: { main_character: "B" },
      },
      {
        region: "eu",
        realm: "Kazzak",
        name: "C",
        characterCustomizations: { main_character: "-" },
      },
      { region: "eu", realm: "Kazzak", name: "D" },
    ]);
    expect(declarationCount(captured)).toBe(2);
    expect(declaredMains(captured)).toHaveLength(1);
  });
});
