/**
 * One-off import of captured Raider.IO threads into the ledger.
 *
 *   npm run backfill:raiderio -- data/raiderio-threads.json --us ataq,charcains
 *
 * The capture step is manual and deliberate - see docs/backfill-raiderio.md. This script only
 * reads a file; it never touches the network.
 */

import { readFileSync } from "node:fs";
import { Ledger } from "../ledger/ledger.js";
import { backfillThreads } from "../sources/raiderio/threads.js";
import { applyRaiderioBackfill } from "./raiderio.js";

function arg(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

async function main(): Promise<void> {
  const file = process.argv[2];
  if (file === undefined || file.startsWith("--")) {
    console.error("usage: import-cli <captured.json> [--us name,name] [--ledger path]");
    process.exitCode = 1;
    return;
  }

  const ourAuthors = (arg("--us") ?? "").split(",").filter((name) => name !== "");
  if (ourAuthors.length === 0) {
    console.error(
      "refusing to run without --us: without the officer names every thread reads as a reply",
    );
    process.exitCode = 1;
    return;
  }

  const payloads: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(payloads)) {
    console.error(`${file}: expected an array of captured thread payloads`);
    process.exitCode = 1;
    return;
  }

  const { threads, skipped } = backfillThreads(payloads, ourAuthors);
  const ledger = await Ledger.open(arg("--ledger") ?? "data/ledger.sqlite");

  try {
    const summary = applyRaiderioBackfill(ledger, threads);
    console.log(
      `imported ${summary.imported} threads: ${summary.created} new candidates, ` +
        `${summary.replied} who replied`,
    );

    const inbound = threads.filter((thread) => !thread.initiatedByUs);
    if (inbound.length > 0) {
      console.log(`\n${inbound.length} thread(s) not opened by a recognised officer:`);
      for (const thread of inbound) console.log(`  ${thread.key}  (thread ${thread.threadId})`);
    }

    if (skipped.length > 0) {
      console.log(`\n${skipped.length} thread(s) could NOT be keyed to a character:`);
      for (const skip of skipped) {
        console.log(`  ${skip.counterpartName ?? "(unknown)"}  thread ${skip.threadId}`);
      }
      console.log("  These people have been contacted but are not in the ledger. Check by hand.");
    }
  } finally {
    ledger.close();
  }
}

await main();
