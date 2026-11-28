/**
 * Discord recruitment-feed posts -> candidate facts.
 *
 * The "Recruitment & Community [EU]" server runs a bot that forwards every Looking-for-Guild post
 * into `#alliance-recruitment-feed` / `#horde-recruitment-feed` as a structured card. Parsing the
 * card beats parsing the eight tier channels: one stream, one format, and the bot has already
 * normalised what the player typed by hand.
 *
 * Text is captured by the operator from their own Discord session (ADR-0001). Nothing here fetches.
 *
 * The important thing this source CANNOT tell us is availability. The feed forwards every post
 * regardless of raid times, so every candidate here lands with `schedule: unknown` and has to be
 * asked. Raider.IO and Warcraft Logs filter on schedule server-side; this one does not.
 */

import type { Role } from "../../config/guild.js";
import type { Alias, Region } from "../../identity/identity.js";
import { battletagFromText, discordHandleFromCaption, isRegion } from "../../identity/identity.js";
import { availabilityFromText } from "../availability.js";
import type { CandidateFacts, ContactPoint } from "../types.js";

/** The two classes whose names are two words; every other class is a single trailing word. */
const TWO_WORD_CLASSES = ["demon hunter", "death knight"];

const HEALER_SPECS = ["restoration", "holy", "discipline", "mistweaver", "preservation"];
const TANK_SPECS = ["protection", "blood", "guardian", "brewmaster", "vengeance"];

/** `Wésty - Ravencrest (EU) | Holy Priest | 335 ilvl` */
const HEADER = /^(.+?) - (.+?) \(([A-Z]{2})\) \| (.+?) \| (\d+) ilvl$/;
/** `The Venomous Abyss: 6/8 M` */
const PROGRESS = /^(.+?): (\d+)\/(\d+) ([HMN])$/;

export interface FeedParseOptions {
  /** Raid whose progress counts as "current", e.g. "The Venomous Abyss". */
  readonly currentTier: string;
  readonly seenAt: Date;
}

/**
 * Split "Holy Priest" into spec and class. The class is the last word; everything before it is
 * the spec, which handles two-word specs like "Beast Mastery Hunter".
 */
export function splitSpecAndClass(label: string): {
  spec: string | null;
  className: string | null;
} {
  const words = label
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "");
  if (words.length === 0) return { spec: null, className: null };
  if (words.length === 1) return { spec: null, className: words[0] as string };

  // Two classes are themselves two words. Taking only the last turns "Havoc Demon Hunter" into a
  // Hunter and "Blood Death Knight" into a Knight: wrong colour, wrong icon, and wrong answer
  // when matching against the roster's needs.
  const lastTwo = words.slice(-2).join(" ");
  if (TWO_WORD_CLASSES.includes(lastTwo.toLowerCase())) {
    const spec = words.slice(0, -2).join(" ");
    return { spec: spec === "" ? null : spec, className: lastTwo };
  }

  return {
    spec: words.slice(0, -1).join(" "),
    className: words[words.length - 1] as string,
  };
}

export function roleFromSpec(spec: string | null): Role | null {
  if (spec === null) return null;
  const first = spec.trim().toLowerCase().split(/\s+/)[0] ?? "";
  if (HEALER_SPECS.includes(first)) return "healer";
  if (TANK_SPECS.includes(first)) return "tank";
  return "dps";
}

/**
 * Parse a block of copied feed text. Cards that do not carry a parseable header are skipped
 * rather than guessed at — the feed interleaves bot reminders and ordinary chatter.
 */
export function candidatesFromFeed(text: string, options: FeedParseOptions): CandidateFacts[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: CandidateFacts[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i += 1) {
    const header = HEADER.exec(lines[i] as string);
    if (header === null) continue;

    const [, name, realm, regionRaw, specClass, ilvl] = header as unknown as string[];
    const region = (regionRaw as string).toLowerCase();
    if (!isRegion(region)) continue;

    const { spec, className } = splitSpecAndClass(specClass as string);

    let raidProgress: string | null = null;
    let mythicKills: number | null = null;
    let bio: string | null = null;

    // Walk forward until the next card's header or the end of the block.
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j] as string;
      if (HEADER.test(line)) break;

      const prog = PROGRESS.exec(line);
      if (prog !== null && prog[1] === options.currentTier) {
        raidProgress = `${prog[2]}/${prog[3]} ${prog[4]}`;
        mythicKills = prog[4] === "M" ? Number(prog[2]) : 0;
        continue;
      }
      // The bio runs to "External Sites", not to the end of one line. Players routinely put the
      // handle on its own line under an account name ("Acc: Someone#2258" / "Discord: someone"),
      // so reading only the first line silently loses the contact.
      if (line === "Bio:") {
        const body: string[] = [];
        for (let k = j + 1; k < lines.length; k += 1) {
          const next = lines[k] as string;
          if (next === "External Sites" || HEADER.test(next)) break;
          body.push(next);
        }
        bio = body.join(" ").trim() || null;
      }
    }

    const aliases: Alias[] = [];
    const contacts: ContactPoint[] = [];
    if (bio !== null) {
      const handle = discordHandleFromCaption(bio);
      if (handle !== null) {
        aliases.push(handle);
        contacts.push({ kind: "discord", value: handle.value });
      }
      // Plenty of players give a Battle.net tag and never mention Discord at all.
      const tag = battletagFromText(bio);
      if (tag !== null) {
        aliases.push(tag);
        contacts.push({ kind: "battlenet", value: tag.value });
      }
    }

    const key = `${region}/${realm}/${name}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      identity: { region: region as Region, realm: realm as string, name: name as string },
      displayName: name as string,
      venue: "discord",
      sourceRef: `feed:${key}`,
      seenAt: options.seenAt,
      className,
      spec,
      role: roleFromSpec(spec),
      itemLevel: Number(ilvl),
      mythicPlusScore: null,
      raidProgress,
      mythicKills,
      parsePercentile: null,
      heroicParse: null,
      mythicParse: null,
      // The feed itself never filters on schedule, but players often write their raid times into
      // the bio. Reading them turns an "ask them" into a decision for free.
      schedule: availabilityFromText(bio),
      contacts,
      aliases,
      bio,
      listedAt: null,
    });
  }

  return out;
}
