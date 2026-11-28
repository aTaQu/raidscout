/**
 * Record accept/pass decisions against the ledger.
 *
 *   npm run decide -- --accept "Thistlebrook" --tentative "Ahildan" --pass "Hypercube"
 *
 * `tentative` is a maybe that survives to the next sweep: the candidate keeps appearing, carries a
 * badge saying you marked them, and never has a draft written for them until you resolve it.
 *
 * Accepts character names as the portfolio shows them, or full `region/realm/name` keys. A name
 * that matches two candidates on different realms is refused rather than guessed at — picking one
 * would silently mark the wrong person (ADR-0002).
 */

import type { CandidateKey } from "../identity/identity.js";
import type { CandidateState } from "../ledger/ledger.js";
import { Ledger } from "../ledger/ledger.js";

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
  if (matches.length === 0) {
    return { ok: false, label: input, problem: "not in the ledger — run a sweep first" };
  }
  const [only] = matches;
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
  const accept = names(flag("accept"));
  const tentative = names(flag("tentative"));
  const pass = names(flag("pass"));
  const ledgerPath = flag("ledger") ?? "data/ledger.sqlite";

  if (accept.length === 0 && tentative.length === 0 && pass.length === 0) {
    console.error('usage: decide --accept "Name, Name" --tentative "Name" --pass "Name"');
    process.exitCode = 1;
    return;
  }

  const ledger = await Ledger.open(ledgerPath);
  const problems: string[] = [];

  try {
    const apply = (inputs: string[], state: CandidateState) => {
      for (const input of inputs) {
        const found = resolve(ledger, input);
        if (!found.ok) {
          problems.push(`${found.label}: ${found.problem}`);
          continue;
        }
        ledger.setState(found.key, state);
        console.log(`${state.padEnd(11)} ${found.key}`);
      }
    };

    apply(accept, "shortlisted");
    apply(tentative, "tentative");
    apply(pass, "passed");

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
