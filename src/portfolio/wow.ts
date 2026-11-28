/**
 * WoW presentation: class colours, class icons, and Warcraft Logs parse bands.
 *
 * The icon handling follows the pattern `raidlog` already uses for spell icons (see its
 * `collectIcons`): fetch once into a folder beside the artifact and reference it relatively, so
 * the page still renders on a laptop with no connection. Hotlinking would break the moment the
 * file is opened offline, and an icon is decoration — a failed download must never fail a sweep.
 *
 * The colour work has no precedent in raidlog, which renders no class colours at all.
 */

/** Blizzard's own class colours. */
const CLASS_COLOUR: Record<string, string> = {
  "death knight": "#C41E3A",
  "demon hunter": "#A330C9",
  druid: "#FF7C0A",
  evoker: "#33937F",
  hunter: "#AAD372",
  mage: "#3FC7EB",
  monk: "#00FF98",
  paladin: "#F48CBA",
  priest: "#FFFFFF",
  rogue: "#FFF468",
  shaman: "#0070DD",
  warlock: "#8788EE",
  warrior: "#C69B6D",
};

const CLASS_ICON: Record<string, string> = {
  "death knight": "classicon_deathknight",
  "demon hunter": "classicon_demonhunter",
  druid: "classicon_druid",
  evoker: "classicon_evoker",
  hunter: "classicon_hunter",
  mage: "classicon_mage",
  monk: "classicon_monk",
  paladin: "classicon_paladin",
  priest: "classicon_priest",
  rogue: "classicon_rogue",
  shaman: "classicon_shaman",
  warlock: "classicon_warlock",
  warrior: "classicon_warrior",
};

export function classColour(className: string | null): string | null {
  if (className === null) return null;
  return CLASS_COLOUR[className.trim().toLowerCase()] ?? null;
}

/**
 * Spec icons, keyed `class|spec`. Every filename here was checked against the CDN rather than
 * recalled — the naming is wildly inconsistent (`ability_stealth` for Subtlety, but
 * `spell_monk_windwalker_spec` for Windwalker), so guessing produces broken images.
 */
const SPEC_ICON: Record<string, string> = {
  "death knight|blood": "spell_deathknight_bloodpresence",
  "death knight|frost": "spell_deathknight_frostpresence",
  "death knight|unholy": "spell_deathknight_unholypresence",
  "demon hunter|havoc": "ability_demonhunter_specdps",
  "demon hunter|vengeance": "ability_demonhunter_spectank",
  "druid|balance": "spell_nature_starfall",
  "druid|feral": "ability_druid_catform",
  "druid|guardian": "ability_racial_bearform",
  "druid|restoration": "spell_nature_healingtouch",
  "evoker|devastation": "classicon_evoker_devastation",
  "evoker|preservation": "classicon_evoker_preservation",
  "evoker|augmentation": "classicon_evoker_augmentation",
  "hunter|beast mastery": "ability_hunter_bestialdiscipline",
  "hunter|marksmanship": "ability_hunter_focusedaim",
  "hunter|survival": "ability_hunter_camouflage",
  "mage|arcane": "spell_holy_magicalsentry",
  "mage|fire": "spell_fire_firebolt02",
  "mage|frost": "spell_frost_frostbolt02",
  "monk|brewmaster": "spell_monk_brewmaster_spec",
  "monk|mistweaver": "spell_monk_mistweaver_spec",
  "monk|windwalker": "spell_monk_windwalker_spec",
  "paladin|holy": "spell_holy_holybolt",
  "paladin|protection": "ability_paladin_shieldofthetemplar",
  "paladin|retribution": "spell_holy_auraoflight",
  "priest|discipline": "spell_holy_powerwordshield",
  "priest|holy": "spell_holy_guardianspirit",
  "priest|shadow": "spell_shadow_shadowwordpain",
  "rogue|assassination": "ability_rogue_eviscerate",
  "rogue|outlaw": "ability_rogue_waylay",
  "rogue|subtlety": "ability_stealth",
  "shaman|elemental": "spell_nature_lightning",
  "shaman|enhancement": "spell_shaman_improvedstormstrike",
  "shaman|restoration": "spell_nature_magicimmunity",
  "warlock|affliction": "spell_shadow_deathcoil",
  "warlock|demonology": "spell_shadow_metamorphosis",
  "warlock|destruction": "spell_shadow_rainoffire",
  "warrior|arms": "ability_warrior_savageblow",
  "warrior|fury": "ability_warrior_innerrage",
  "warrior|protection": "ability_warrior_defensivestance",
};

export function classIcon(className: string | null): string | null {
  if (className === null) return null;
  return CLASS_ICON[className.trim().toLowerCase()] ?? null;
}

/**
 * The best icon available: the spec's own, else the class's, else nothing.
 *
 * The fallback matters more than it sounds. Midnight added specs the feed names in ways this map
 * will not have ("Devourer Demon Hunter"), and a player with no spec recorded still has a class —
 * so an unknown spec degrades to a class icon rather than a blank square.
 */
export function iconFileFor(className: string | null, spec: string | null): string | null {
  if (className !== null && spec !== null) {
    const hit = SPEC_ICON[`${className.trim().toLowerCase()}|${spec.trim().toLowerCase()}`];
    if (hit !== undefined) return hit;
  }
  return classIcon(className);
}

export interface ParseBand {
  readonly colour: string;
  readonly label: string;
}

/**
 * Warcraft Logs' own percentile bands, which every raider already reads at a glance. Boundaries
 * are inclusive of the lower number, so 95 is the first orange and 75 the first purple.
 */
export function parseBand(value: number | null): ParseBand | null {
  if (value === null) return null;
  const floored = Math.floor(value);
  if (floored >= 100) return { colour: "#E5CC80", label: "100" };
  if (floored >= 99) return { colour: "#E268A8", label: "99" };
  if (floored >= 95) return { colour: "#FF8000", label: "95-98" };
  if (floored >= 75) return { colour: "#A335EE", label: "75-94" };
  if (floored >= 50) return { colour: "#0070FF", label: "50-74" };
  if (floored >= 25) return { colour: "#1EFF00", label: "25-49" };
  return { colour: "#666666", label: "0-24" };
}

/**
 * Fetch the class icons a sweep mentions and return a class-to-data-URI map.
 *
 * `raidlog` keeps its spell icons as files beside the deck, which suits a Slidev deck served from
 * a folder. A sweep portfolio is a single file that gets mailed, dropped in a chat, or previewed
 * somewhere that never receives the sibling folder — so the bytes are inlined instead. The jpgs
 * are still cached under `<outDir>/icons/` so repeat sweeps do not refetch.
 *
 * A class whose icon will not download is left out and renders as a colour swatch: an icon is
 * decoration and must never fail a sweep.
 */
export async function collectClassIcons(
  specs: Iterable<{ className: string | null; spec: string | null }>,
  outDir: string,
): Promise<Record<string, string>> {
  const { mkdir, readFile, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");

  // Keyed by filename, so eleven Arcane Mages cost one download and one embed.
  const wanted = new Map<string, string>();
  for (const { className, spec } of specs) {
    const icon = iconFileFor(className, spec);
    if (icon !== null) wanted.set(icon, icon);
  }
  if (wanted.size === 0) return {};

  const dir = join(outDir, "icons");
  await mkdir(dir, { recursive: true });

  const icons: Record<string, string> = {};
  for (const [name, icon] of wanted) {
    const file = join(dir, `${icon}.jpg`);
    let bytes: Buffer | null = null;

    try {
      bytes = await readFile(file);
    } catch {
      try {
        const response = await fetch(`https://wow.zamimg.com/images/wow/icons/medium/${icon}.jpg`, {
          headers: { "User-Agent": "raidscout/1.0" },
        });
        if (response.ok) {
          bytes = Buffer.from(await response.arrayBuffer());
          await writeFile(file, bytes);
        }
      } catch {
        bytes = null;
      }
    }

    if (bytes !== null) icons[name] = `data:image/jpeg;base64,${bytes.toString("base64")}`;
  }

  return icons;
}
