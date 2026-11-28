/**
 * Everything about the guild that the pipeline reasons from.
 *
 * This is configuration, not knowledge: when the roster changes, this file changes and the
 * ranking follows. Nothing downstream hardcodes a class or a raid time.
 */

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type Role = "tank" | "healer" | "dps";

export interface RaidWindow {
  readonly days: readonly Weekday[];
  /** Minutes from midnight, in `timezone`. */
  readonly startMinute: number;
  readonly endMinute: number;
  readonly timezone: string;
}

export interface RosterNeed {
  readonly role: Role;
  /** Empty means any class in this role. */
  readonly classes: readonly string[];
  /** 1 = what we are short of, 2 = would take, 3 = only if exceptional. */
  readonly priority: 1 | 2 | 3;
  readonly note: string;
}

export interface GuildConfig {
  readonly name: string;
  readonly realm: string;
  readonly region: "eu" | "us" | "kr" | "tw" | "cn";
  readonly raid: RaidWindow;
  readonly progression: string;
  /** Lowest raid progress worth a message, as a mythic kill count. */
  readonly minMythicKills: number;
  readonly needs: readonly RosterNeed[];
}

export const SUBSTITUTE: GuildConfig = {
  name: "Substitute",
  realm: "Draenor",
  region: "eu",
  raid: {
    days: ["wed", "thu"],
    startMinute: 11 * 60 + 30,
    endMinute: 14 * 60 + 30,
    timezone: "CET",
  },
  progression: "4/8 M",
  minMythicKills: 0,
  // `note` is written to read naturally after "we're short of ...", because it ends up verbatim
  // in both the portfolio reasons and the outreach drafts.
  needs: [
    { role: "healer", classes: [], priority: 1, note: "a healer of any spec" },
    {
      role: "dps",
      classes: ["Warrior", "Rogue"],
      priority: 1,
      note: "a Warrior or Rogue in melee",
    },
    { role: "dps", classes: ["Warlock", "Mage"], priority: 1, note: "a Warlock or Mage at range" },
    { role: "dps", classes: [], priority: 3, note: "other strong DPS" },
  ],
};

export function raidWindowLabel(raid: RaidWindow): string {
  const time = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const days = raid.days.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(" & ");
  return `${days} ${time(raid.startMinute)}-${time(raid.endMinute)} ${raid.timezone}`;
}

/** The best need a candidate's class and role satisfy, or null if they fill no gap at all. */
export function matchNeed(
  guild: GuildConfig,
  className: string | null,
  role: Role | null,
): RosterNeed | null {
  if (role === null) return null;
  const forRole = guild.needs.filter((need) => need.role === role);
  const named = forRole.find(
    (need) =>
      className !== null && need.classes.some((c) => c.toLowerCase() === className.toLowerCase()),
  );
  if (named !== undefined) return named;
  return forRole.find((need) => need.classes.length === 0) ?? null;
}
