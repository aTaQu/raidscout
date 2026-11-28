/**
 * Run a sweep over captured venue data and produce the portfolio.
 *
 *   npm run sweep -- --raiderio data/raiderio-search.json --discord data/feed.txt
 *
 * Capture is manual and operator-initiated (ADR-0001); this reads files and the public Raider.IO
 * API, nothing else. Output lands in `data/`, which is gitignored because it holds other people's
 * contact details.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SUBSTITUTE } from "../config/guild.js";
import { ensureContactRoute } from "../enrich/contacts.js";
import { enrichAll } from "../enrich/raiderio.js";
import { enrichWithParses, fetchToken } from "../enrich/warcraftlogs.js";
import { candidateKey } from "../identity/identity.js";
import { Ledger } from "../ledger/ledger.js";
import { draftAll, renderQueue } from "../outreach/draft.js";
import { renderThreadCheck, threadCheckList } from "../outreach/thread-check.js";
import { renderPortfolio } from "../portfolio/render.js";
import { collectClassIcons } from "../portfolio/wow.js";
import { draftable, partitionDecided, rankCandidates } from "../rank/rank.js";
import { candidatesFromFeed } from "../sources/discord/feed.js";
import { candidatesFromSearch } from "../sources/raiderio/search.js";
import type { CandidateFacts } from "../sources/types.js";

const CURRENT_TIER = "The Venomous Abyss";

function flag(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? null);
}

function write(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body, "utf8");
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env is fine: the sweep still runs, and says in its caveats what it could not fetch.
  }

  const raiderioFile = flag("raiderio");
  const discordFile = flag("discord");
  const outDir = flag("out") ?? "data";
  const ledgerPath = flag("ledger") ?? "data/ledger.sqlite";
  const skipEnrich = process.argv.includes("--no-enrich");
  const now = new Date();

  if (raiderioFile === null && discordFile === null) {
    console.error("usage: sweep --raiderio <search.json> --discord <feed.txt> [--no-enrich]");
    console.error("at least one source is required; see docs/sweeping.md for capture steps");
    process.exitCode = 1;
    return;
  }

  const caveats: string[] = [];
  let found: CandidateFacts[] = [];

  if (raiderioFile !== null) {
    const payload: unknown = JSON.parse(readFileSync(raiderioFile, "utf8"));
    const fromSearch = candidatesFromSearch(payload, now);
    console.log(`raider.io: ${fromSearch.length} candidates`);
    found = found.concat(fromSearch);
  } else {
    caveats.push("Raider.IO was not swept — no search capture supplied.");
  }

  if (discordFile !== null) {
    const fromFeed = candidatesFromFeed(readFileSync(discordFile, "utf8"), {
      currentTier: CURRENT_TIER,
      seenAt: now,
    });
    console.log(`discord:   ${fromFeed.length} candidates`);
    found = found.concat(fromFeed);
  } else {
    caveats.push("The Discord feeds were not swept — no capture supplied.");
  }

  caveats.push(
    "Guilds of WoW is not swept: its recruit pool has no API, and the site's default view is unfiltered (ADR-0003).",
  );

  // Same person on two venues: keep the first sighting, which carries the stronger schedule
  // evidence because Raider.IO is read before Discord.
  const byKey = new Map<string, CandidateFacts>();
  for (const facts of found) {
    const key = candidateKey(facts.identity);
    if (!byKey.has(key)) byKey.set(key, facts);
  }
  const unique = [...byKey.values()];
  if (unique.length !== found.length) {
    console.log(`merged:    ${found.length - unique.length} duplicate sighting(s) across venues`);
  }

  let candidates = unique;
  if (!skipEnrich) {
    console.log(`enriching ${candidates.length} via the Raider.IO public API...`);
    const result = await enrichAll(candidates);
    candidates = result.enriched;
    if (result.failed.length > 0) {
      caveats.push(
        `Could not enrich ${result.failed.length}: ${result.failed.map((f) => `${f.name} (${f.reason})`).join(", ")}.`,
      );
    }
    const wclId = process.env.WCL_CLIENT_ID;
    const wclSecret = process.env.WCL_CLIENT_SECRET;
    if (wclId === undefined || wclSecret === undefined || wclId === "" || wclSecret === "") {
      caveats.push("No Warcraft Logs credentials in .env, so nobody has parse percentiles.");
    } else {
      const cachePath = join(outDir, "parse-cache.json");
      const cache = new Map<string, { heroic: number | null; mythic: number | null }>(
        existsSync(cachePath)
          ? Object.entries(
              JSON.parse(readFileSync(cachePath, "utf8")) as Record<
                string,
                { heroic: number | null; mythic: number | null }
              >,
            )
          : [],
      );
      const before = cache.size;
      console.log(`parses: ${candidates.length} candidates, ${before} already cached`);

      const token = await fetchToken(wclId, wclSecret);
      const parsed = await enrichWithParses(candidates, {
        token,
        cache,
        keyOf: (f) => candidateKey(f.identity),
      });
      if (cache.size !== before) {
        write(cachePath, JSON.stringify(Object.fromEntries(cache), null, 2));
      }
      candidates = parsed.enriched;
      const unlogged = parsed.failed.filter((f) => f.reason === "no logs for this tier");
      if (unlogged.length > 0) {
        caveats.push(
          `${unlogged.length} candidate(s) have no logged kills this tier, so no parse to judge them on.`,
        );
      }
      const broken = parsed.failed.filter((f) => f.reason !== "no logs for this tier");
      if (broken.length > 0) {
        caveats.push(
          `Parse lookup failed for ${broken.length}: ${broken.map((f) => `${f.name} (${f.reason})`).join(", ")}.`,
        );
      }
    }
  } else {
    caveats.push("Enrichment skipped, so class, item level and parses are the venue's own.");
  }

  // Nobody leaves the pipeline unreachable: a character and realm is itself a route.
  candidates = candidates.map(ensureContactRoute);

  const ledger = await Ledger.open(ledgerPath);
  try {
    let created = 0;
    for (const facts of candidates) {
      const { created: isNew } = ledger.recordSighting({
        identity: facts.identity,
        displayName: facts.displayName,
        venue: facts.venue,
        sourceRef: facts.sourceRef,
        aliases: facts.aliases,
        at: facts.seenAt,
      });
      if (isNew) created += 1;
    }
    console.log(`ledger:    ${created} new, ${candidates.length - created} seen before`);

    const ranked = rankCandidates(candidates, {
      guild: SUBSTITUTE,
      now,
      lastContactedAt: (facts) => ledger.lastContactedAt(candidateKey(facts.identity)),
      personOf: (facts) => {
        const person = ledger.personFor(candidateKey(facts.identity));
        return person === null ? null : { interest: person.interest, stage: person.stage };
      },
      contactVia: (facts) => ledger.lastContact(candidateKey(facts.identity))?.channel ?? null,
    });

    const { visible, hidden } = partitionDecided(ranked);
    if (hidden.length > 0) {
      const names = hidden.map((h) => h.facts.displayName).join(", ");
      console.log(`hidden:    ${hidden.length} already decided (${names})`);
      caveats.push(
        `${hidden.length} candidate(s) hidden because you already decided on them: ${names}.`,
      );
    }

    const date = now.toISOString().slice(0, 10);
    const portfolioPath = join(outDir, `sweep-${date}.html`);
    const icons = await collectClassIcons(
      visible.map((r) => ({ className: r.facts.className, spec: r.facts.spec })),
      outDir,
    );
    write(
      portfolioPath,
      renderPortfolio(visible, { guild: SUBSTITUTE, generatedAt: now, caveats, icons }),
    );

    const toDraft = draftable(visible);
    const queuePath = join(outDir, `send-queue-${date}.md`);
    write(queuePath, renderQueue(draftAll(toDraft, SUBSTITUTE), SUBSTITUTE));

    const checkPath = join(outDir, `thread-check-${date}.md`);
    write(checkPath, renderThreadCheck(threadCheckList(ledger.awaitingThreadCheck())));

    console.log(`\nportfolio:   ${portfolioPath}`);
    console.log(`send queue:  ${queuePath}  (${toDraft.length} draft(s), nothing sent)`);
    console.log(`thread check:${checkPath}`);
    for (const caveat of caveats) console.log(`  caveat: ${caveat}`);
  } finally {
    ledger.close();
  }
}

await main();
