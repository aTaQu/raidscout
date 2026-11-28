/**
 * Read a raid schedule out of free text.
 *
 * Players write their availability into the bio of a Looking-for-Guild post in whatever shape
 * they like: "Raid between 20:30-02 servertime", "Mon-Thu 19:00-23:00", "available any day after
 * 6pm". Catching the clear cases is worth real money for a daytime guild, because an evening
 * raider can be ruled out before anyone writes to them.
 *
 * The rule throughout is: be sure or say nothing. A wrong "matches" puts a midday offer in front
 * of someone who works at midday; a wrong "mismatch" quietly drops a good candidate. `unknown` is
 * the correct answer far more often than either, and it costs only a question.
 *
 * Times are read as the realm's server time, which for EU realms is the same CET the raid window
 * is quoted in. A bio quoting some other timezone will be misread, so anything carrying an
 * explicit zone we do not recognise is returned as unknown rather than assumed.
 */

import type { Weekday } from "../config/guild.js";
import type { ScheduleEvidence } from "./types.js";

const DAY_WORDS: Record<string, Weekday> = {
  sun: "sun",
  sunday: "sun",
  mon: "mon",
  monday: "mon",
  tue: "tue",
  tues: "tue",
  tuesday: "tue",
  wed: "wed",
  weds: "wed",
  wednesday: "wed",
  thu: "thu",
  thur: "thu",
  thurs: "thu",
  thursday: "thu",
  fri: "fri",
  friday: "fri",
  sat: "sat",
  saturday: "sat",
};

const ORDER: readonly Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAYS_ONLY: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri"];

/** Timezones we can read. Anything else means we cannot trust the numbers. */
const KNOWN_ZONE = /\b(server\s*time|servertime|st|cet|cest|eu\s*time)\b/i;
const FOREIGN_ZONE = /\b(pst|pdt|est|edt|cst|cdt|utc|gmt|aest|kst|jst)\b/i;

const DAY_RANGE = new RegExp(
  `\\b(${Object.keys(DAY_WORDS).join("|")})\\s*(?:-|–|to|until)\\s*(${Object.keys(DAY_WORDS).join("|")})\\b`,
  "i",
);
const DAY_TOKEN = new RegExp(`\\b(${Object.keys(DAY_WORDS).join("|")})\\b`, "gi");

const TIME_RANGE =
  /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i;

function toMinutes(hour: number, minute: number, meridiem: string | undefined): number | null {
  let h = hour;
  if (meridiem !== undefined) {
    const lower = meridiem.toLowerCase();
    if (h > 12) return null;
    if (lower === "pm" && h !== 12) h += 12;
    if (lower === "am" && h === 12) h = 0;
  }
  if (h > 24 || minute > 59) return null;
  return (h % 24) * 60 + minute;
}

export function parseDays(text: string): Weekday[] | null {
  const range = DAY_RANGE.exec(text);
  if (range !== null) {
    const from = DAY_WORDS[(range[1] as string).toLowerCase()];
    const to = DAY_WORDS[(range[2] as string).toLowerCase()];
    if (from !== undefined && to !== undefined) {
      const start = ORDER.indexOf(from);
      const end = ORDER.indexOf(to);
      const out: Weekday[] = [];
      for (let i = 0; i < 7; i += 1) {
        const day = ORDER[(start + i) % 7] as Weekday;
        out.push(day);
        if (day === to) break;
      }
      return end === start ? [from] : out;
    }
  }

  if (/\b(every\s*day|any\s*day|all\s*days?|daily|7\s*days)\b/i.test(text)) return [...ORDER];
  if (/\bweekdays?\b/i.test(text)) return [...WEEKDAYS_ONLY];

  const found = new Set<Weekday>();
  for (const match of text.matchAll(DAY_TOKEN)) {
    const day = DAY_WORDS[(match[1] as string).toLowerCase()];
    if (day !== undefined) found.add(day);
  }
  return found.size === 0 ? null : ORDER.filter((d) => found.has(d));
}

export function parseTimeRange(text: string): { start: number; end: number } | null {
  const match = TIME_RANGE.exec(text);
  if (match === null) return null;

  const start = toMinutes(Number(match[1]), Number(match[2] ?? 0), match[3]);
  const end = toMinutes(Number(match[4]), Number(match[5] ?? 0), match[6]);
  if (start === null || end === null) return null;
  if (start === end) return null;
  return { start, end };
}

/**
 * Best-effort schedule evidence from a bio.
 *
 * Returns `unknown` whenever the text does not clearly carry times — including when it names a
 * timezone we cannot convert from, since the numbers would then be meaningless.
 */
export function availabilityFromText(text: string | null): ScheduleEvidence {
  if (text === null || text.trim() === "") return { kind: "unknown" };
  if (FOREIGN_ZONE.test(text) && !KNOWN_ZONE.test(text)) return { kind: "unknown" };

  const times = parseTimeRange(text);
  if (times === null) return { kind: "unknown" };

  return {
    kind: "declared",
    days: parseDays(text),
    startMinute: times.start,
    endMinute: times.end,
  };
}
