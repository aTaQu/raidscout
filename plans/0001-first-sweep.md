# Plan 0001 — from scaffold to a first usable sweep

Goal: one command produces a portfolio of today's candidates, with no candidate on it that anyone
has already spoken to, and a draft message per accepted pick that David sends by hand.

The spine (identity + ledger) is built and green. Everything below hangs off it.

---

## Phase 1 — stop double-messaging

The ledger is blind to every conversation that happened before it existed, and David has been
messaging Raider.IO matches by hand. Until this phase lands, nothing should draft anything.

### Wave 1 (parallel)

- [x] **Backfill prior Raider.IO threads.** Done 2026-11-28: 38 threads captured, 35 imported,
      2 repliers, 3 unkeyable (no character profile — named in the import output for manual check).
      See [`docs/backfill-raiderio.md`](../docs/backfill-raiderio.md).
      `Scope: in src/backfill/** src/sources/raiderio/** fixtures/raiderio/**`
- [ ] **Ingest the Warcraft Logs webhook.** Once the Discord webhook is set on the WCL listing it
      pushes new matching players automatically — the only push signal across any venue. Parse the
      webhook payload into sightings.
      `Scope: in src/sources/warcraftlogs/**`
- [ ] **Thread-check pass.** For each candidate in `awaitingThreadCheck()`, surface the venue inbox
      link so the operator can confirm "no thread" in one click, then `markThreadsChecked`.
      `Scope: in src/outreach/** src/outreach/*.test.ts`

## Phase 2 — candidates in

### Wave 2 (parallel)

- [ ] **Discord LFG parser.** Parse the enforced post format from the tier channels into sightings,
      including the Raider.IO and Warcraft Logs links. Pure function over pasted text; fixtures only.
      `Scope: in src/sources/discord/**`
- [ ] **GoW inbound applications.** Poll `management/recruitment-applications` on the REST key,
      zod-parse, record sightings. This is the one fully automated source (ADR-0003).
      `Scope: in src/sources/guildsofwow/**`
- [ ] **Raider.IO capture.** Normalise an operator-captured advanced-search payload into sightings,
      lifting the Discord handle out of `caption` where there is one. No fetching here (ADR-0001).
      `Scope: in src/sources/raiderio/**`

## Phase 3 — judgment

- [ ] **Enrichment.** Raider.IO public API + WCL v2 for real parse quality. Network at the edge,
      pure analysis behind it, fixtures in tests.
- [ ] **Schedule fit.** Score a candidate's stated availability against Wed/Thu 11:30–14:30 CET.
      The one filter that matters most and the cheapest to get wrong.
- [ ] **Ranking.** Combine fit, progression, parse quality and roster need into an ordering, with a
      written reason per candidate — the reason is the product, not the number.

## Phase 4 — out

- [ ] **Portfolio page.** Self-contained HTML per sweep: ranked cards, reasons, logs excerpts,
      accept/pass checkboxes, suspected alt links to confirm.
- [ ] **Decision import.** Read the page's exported decisions back into ledger states.
- [ ] **Draft messages.** One personalised draft per accepted candidate, drawing on their logs and
      leading with the daytime angle. Written to a send queue. **Nothing sends** (ADR-0001).

---

## Not in this plan

Attendance, loot, trial scheduling, roster planning, a second raid team, anything that writes to a
venue. If one of these starts to feel necessary, it earns its own plan and probably its own ADR.
