import { describe, expect, it } from "vitest";
import { classColour, classIcon, iconFileFor, parseBand } from "./wow.js";

describe("classColour", () => {
  it("uses Blizzard's own colours", () => {
    expect(classColour("Warlock")).toBe("#8788EE");
    expect(classColour("Warrior")).toBe("#C69B6D");
  });

  it("is case and spacing tolerant, since venues spell classes differently", () => {
    expect(classColour("death knight")).toBe("#C41E3A");
    expect(classColour("  Death Knight ")).toBe("#C41E3A");
  });

  it("returns null for an unknown or missing class", () => {
    expect(classColour("Tinker")).toBeNull();
    expect(classColour(null)).toBeNull();
  });
});

describe("classIcon", () => {
  it("maps to the icon filenames the CDN actually serves", () => {
    expect(classIcon("Death Knight")).toBe("classicon_deathknight");
    expect(classIcon("Demon Hunter")).toBe("classicon_demonhunter");
    expect(classIcon("Mage")).toBe("classicon_mage");
  });

  it("returns null rather than guessing a filename", () => {
    expect(classIcon("Tinker")).toBeNull();
  });
});

describe("parseBand", () => {
  it("matches the Warcraft Logs bands a raider already reads", () => {
    expect(parseBand(10)?.colour).toBe("#666666");
    expect(parseBand(30)?.colour).toBe("#1EFF00");
    expect(parseBand(60)?.colour).toBe("#0070FF");
    expect(parseBand(80)?.colour).toBe("#A335EE");
    expect(parseBand(96)?.colour).toBe("#FF8000");
    expect(parseBand(99)?.colour).toBe("#E268A8");
    expect(parseBand(100)?.colour).toBe("#E5CC80");
  });

  it("puts each boundary in the higher band", () => {
    expect(parseBand(25)?.label).toBe("25-49");
    expect(parseBand(75)?.label).toBe("75-94");
    expect(parseBand(95)?.label).toBe("95-98");
  });

  it("floors a fractional percentile, so 99.6 is not a 100 parse", () => {
    expect(parseBand(99.6)?.label).toBe("99");
    expect(parseBand(94.9)?.label).toBe("75-94");
  });

  it("returns null when there is no parse at all", () => {
    expect(parseBand(null)).toBeNull();
  });
});

describe("iconFileFor", () => {
  it("picks the spec icon when the spec is known", () => {
    expect(iconFileFor("Mage", "Frost")).toBe("spell_frost_frostbolt02");
    expect(iconFileFor("Priest", "Holy")).toBe("spell_holy_guardianspirit");
  });

  it("separates specs of the same class", () => {
    expect(iconFileFor("Paladin", "Holy")).not.toBe(iconFileFor("Paladin", "Retribution"));
    expect(iconFileFor("Druid", "Guardian")).not.toBe(iconFileFor("Druid", "Restoration"));
  });

  it("falls back to the class icon for a spec it does not know", () => {
    // Midnight adds specs the feed may name in ways this map has never seen.
    expect(iconFileFor("Demon Hunter", "Devourer")).toBe("classicon_demonhunter");
    expect(iconFileFor("Mage", null)).toBe("classicon_mage");
  });

  it("returns null when even the class is unknown", () => {
    expect(iconFileFor("Tinker", "Gadget")).toBeNull();
    expect(iconFileFor(null, null)).toBeNull();
  });
});
