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

export function classIcon(className: string | null): string | null {
  if (className === null) return null;
  return CLASS_ICON[className.trim().toLowerCase()] ?? null;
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
  classNames: Iterable<string | null>,
  outDir: string,
): Promise<Record<string, string>> {
  const { mkdir, readFile, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");

  const wanted = new Map<string, string>();
  for (const name of classNames) {
    const icon = classIcon(name);
    if (icon !== null && name !== null) wanted.set(name, icon);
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
