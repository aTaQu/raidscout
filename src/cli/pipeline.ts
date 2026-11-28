/**
 * Write the pipeline page: who you are talking to, and what you owe them.
 *
 *   npm run pipeline
 *
 * Reads the ledger and nothing else — no sources, no network, no captures. That is the point of
 * it being its own command: the question "who am I mid-conversation with" has an answer on a day
 * when there is nothing new to sweep.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SUBSTITUTE } from "../config/guild.js";
import { inGameAddress } from "../enrich/contacts.js";
import { Ledger } from "../ledger/ledger.js";
import type { PipelineEntry } from "../portfolio/pipeline.js";
import { QUIET_DAYS, renderPipeline } from "../portfolio/pipeline.js";

function flag(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

async function main(): Promise<void> {
  const ledgerPath = flag("ledger") ?? "data/ledger.sqlite";
  const outDir = flag("out") ?? "data";
  const asked = Number(flag("quiet"));
  const quietDays = Number.isFinite(asked) && asked > 0 ? asked : QUIET_DAYS;
  const now = new Date();

  const ledger = await Ledger.open(ledgerPath);
  try {
    // Both rules live in the ledger so the page and the CLI cannot disagree about who is waiting.
    const overdue = new Set(ledger.due(now).map((p) => p.id));
    const quiet = new Set(ledger.goneQuiet(now, quietDays).map((p) => p.id));

    const entries: PipelineEntry[] = ledger.inFlight().map((person) => {
      const characters = ledger.charactersOf(person.id);
      // Contacts hang off the person, so any one of their characters answers for all of them.
      const first = characters[0];

      return {
        person,
        characters: characters.map((c) => inGameAddress(c.displayName, c.realm)),
        lastContact: first === undefined ? null : (ledger.lastContact(first.key) ?? null),
        owed: overdue.has(person.id) ? "overdue" : quiet.has(person.id) ? "quiet" : null,
        trail: ledger.history(person.id),
      };
    });

    const path = join(outDir, `pipeline-${now.toISOString().slice(0, 10)}.html`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, renderPipeline(entries, { guild: SUBSTITUTE, generatedAt: now }), "utf8");

    const owed = entries.filter((e) => e.owed !== null).length;
    console.log(`pipeline: ${entries.length} open, ${owed} owed an answer`);
    console.log(path);
  } finally {
    ledger.close();
  }
}

await main();
