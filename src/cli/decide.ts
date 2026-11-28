/**
 * Record what happened with a candidate.
 *
 *   npm run decide -- --accept "Thistlebrook" --tentative "Ahildan" --pass "Hypercube"
 *   npm run decide -- --contacted "Maidson" --via discord --note "asked about midday"
 *   npm run decide -- --replied "Maidson" --joined "Wésty" --declined "Kriskoxd"
 *
 * Accepts character names as the portfolio shows them, or full `region/realm/name` keys. A name
 * that matches two candidates on different realms is refused rather than guessed at — picking one
 * would silently mark the wrong person (ADR-0002).
 *
 * The two kinds of "no" are deliberately separate. `--pass` is our judgement; `--declined` is
 * theirs. Both close the candidate, but a player who turned us down over timing may be worth
 * asking again next tier, while one we rejected is a decision that still stands.
 */

import type { CandidateKey } from "../identity/identity.js";
import type { ContactChannel, Interest, Stage } from "../ledger/ledger.js";
import { Ledger } from "../ledger/ledger.js";

const CHANNELS: readonly ContactChannel[] = [
  "discord",
  "battlenet",
  "guildsofwow",
  "raiderio",
  "in-game",
];

function flag(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

function names(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n !== "");
}

type Resolution =
  | { ok: true; key: CandidateKey; label: string }
  | { ok: false; label: string; problem: string };

function resolve(ledger: Ledger, input: string): Resolution {
  if (input.includes("/")) {
    const key = input.toLowerCase() as CandidateKey;
    return ledger.get(key) === null
      ? { ok: false, label: input, problem: "no such candidate" }
      : { ok: true, key, label: input };
  }

  const matches = ledger.findByName(input);
  const [only] = matches;
  if (matches.length === 0) {
    return { ok: false, label: input, problem: "not in the ledger — run a sweep first" };
  }
  if (matches.length > 1 || only === undefined) {
    return {
      ok: false,
      label: input,
      problem: `ambiguous, matches ${matches.map((m) => m.key).join(" and ")} — use the full key`,
    };
  }
  return { ok: true, key: only.key, label: input };
}

async function main(): Promise<void> {
  // Which axis each flag moves. Marking somebody shortlisted no longer disturbs where the
  // conversation got to, and logging that they replied no longer erases the shortlist.
  const interests: [string, Interest][] = [
    ["accept", "shortlisted"],
    ["tentative", "tentative"],
    ["pass", "passed"],
  ];
  const stages: [string, Stage][] = [
    ["contacted-stage", "contacted"],
    ["replied", "replied"],
    ["trial", "trial"],
    ["joined", "joined"],
    ["declined", "declined"],
  ];

  const contacted = names(flag("contacted"));
  const via = flag("via");
  const note = flag("note");
  const ledgerPath = flag("ledger") ?? "data/ledger.sqlite";

  const followUp = flag("follow-up");
  const any =
    contacted.length > 0 ||
    followUp !== null ||
    [...interests, ...stages].some(([f]) => names(flag(f)).length > 0);
  if (!any) {
    console.error('usage: decide --accept|--tentative|--pass "Name"   (what we think)');
    console.error('       decide --replied|--trial|--joined|--declined "Name"   (where it got to)');
    console.error('       decide --contacted "Name" --via discord [--note "..."]');
    console.error('       decide --chase "Name" --follow-up 2026-12-05');
    process.exitCode = 1;
    return;
  }

  if (contacted.length > 0 && (via === null || !CHANNELS.includes(via as ContactChannel))) {
    // Without the channel the entry is far less useful later: "written to three weeks ago" reads
    // differently for a Discord DM than for an in-game mail that may never have been opened.
    console.error(`--contacted needs --via, one of: ${CHANNELS.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const ledger = await Ledger.open(ledgerPath);
  const problems: string[] = [];

  try {
    for (const [flagName, interest] of interests) {
      for (const input of names(flag(flagName))) {
        const found = resolve(ledger, input);
        if (!found.ok) {
          problems.push(`${found.label}: ${found.problem}`);
          continue;
        }
        ledger.setInterest(found.key, interest, flag("why") ?? undefined);
        console.log(`interest ${interest.padEnd(12)} ${found.key}`);
      }
    }

    for (const [flagName, stage] of stages) {
      for (const input of names(flag(flagName))) {
        const found = resolve(ledger, input);
        if (!found.ok) {
          problems.push(`${found.label}: ${found.problem}`);
          continue;
        }
        ledger.setStage(found.key, stage, flag("why") ?? undefined);
        console.log(`stage    ${stage.padEnd(12)} ${found.key}`);
      }
    }

    for (const input of names(followUp === null ? null : flag("chase"))) {
      const found = resolve(ledger, input);
      if (!found.ok) {
        problems.push(`${found.label}: ${found.problem}`);
        continue;
      }
      ledger.setFollowUp(found.key, new Date(followUp as string));
      console.log(`chase on ${followUp}   ${found.key}`);
    }

    for (const input of contacted) {
      const found = resolve(ledger, input);
      if (!found.ok) {
        problems.push(`${found.label}: ${found.problem}`);
        continue;
      }
      ledger.recordContact(found.key, {
        channel: via as ContactChannel,
        at: new Date(),
        note: note ?? undefined,
      });
      console.log(`contacted    ${found.key}  via ${via}`);
    }

    if (problems.length > 0) {
      console.error(`\n${problems.length} not recorded:`);
      for (const problem of problems) console.error(`  ${problem}`);
      process.exitCode = 1;
    }
  } finally {
    ledger.close();
  }
}

await main();
