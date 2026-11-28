# Plan 0001 — from scaffold to a first usable sweep

Goal: one command produces a portfolio of today's candidates, with no candidate on it that anyone
has already spoken to, and a draft message per accepted pick that David sends by hand.

**Status: the goal is met.** `npm run sweep` does all of it; see [`docs/sweeping.md`](../docs/sweeping.md).
Three items remain, and every one of them is blocked on something outside the code.

---

## Phase 1 — stop double-messaging

- [x] **Backfill prior Raider.IO threads.** Done 2026-11-28: 38 threads captured, 35 imported,
      1 replier, 3 unkeyable (named in the import output for manual check).
      See [`docs/backfill-raiderio.md`](../docs/backfill-raiderio.md).
- [x] **Thread-check pass.** `src/outreach/thread-check.ts` emits a per-candidate list of venue
      inbox links; the sweep writes it to `data/thread-check-<date>.md`.
- [ ] **Ingest the Warcraft Logs webhook.** *Blocked:* no webhook URL is set on the WCL listing,
      so there is no payload to parse. Still the only push signal across any venue.
      `Scope: in src/sources/warcraftlogs/**`

## Phase 2 — candidates in

- [x] **Discord feed parser.** `src/sources/discord/feed.ts`. Reads the recruitment-feed bot cards
      rather than the eight tier channels — one stream, one format, already normalised. Every
      candidate lands with `schedule: unknown`, which is the honest answer for a feed that does not
      filter on raid times.
- [x] **Raider.IO capture.** `src/sources/raiderio/search.ts`. Lifts the Discord handle out of the
      caption and marks results availability-matched, because the search filtered on our schedule.
- [ ] **GoW inbound applications.** *Blocked:* the guild API keys have not been generated at
      `/manage/api`, and no response has ever been recorded — writing a zod schema for a payload
      nobody has seen would be inventing it. Generate the keys, capture one response, then build.
      `Scope: in src/sources/guildsofwow/**`

## Phase 3 — judgment

- [x] **Enrichment.** `src/enrich/raiderio.ts` over the public v1 API. Network in one function;
      parsing and merging pure either side of it. A character the API refuses is kept and named,
      never silently dropped.
- [x] **Schedule fit.** `src/rank/schedule-fit.ts`. Three verdicts — matches, mismatch, unknown —
      deliberately not a score.
- [x] **Ranking.** `src/rank/rank.ts`. Four groups, ordered by need priority then a crude quality
      composite, with the reasons attached to every candidate.

## Phase 4 — out

- [x] **Portfolio page.** `src/portfolio/render.ts`. Self-contained HTML, works from `file://`,
      escapes everything a candidate wrote.
- [x] **Decision import.** `npm run decide`. Refuses an ambiguous name rather than marking the
      wrong person.
- [x] **Draft messages.** `src/outreach/draft.ts`. Leads with the daytime slot, cites the
      candidate's own numbers, opens with the availability question when it is unknown.
      Written to a queue. **Nothing sends** (ADR-0001).

---

## What is left, and what it needs from a human

| Item | Needs |
|---|---|
| WCL webhook ingest | A webhook URL set on the Warcraft Logs recruitment listing |
| GoW inbound applications | API keys generated at `guildsofwow.com/manage/api`, plus one recorded response to build a schema from |
| GoW recruit pool | Region, schedule and progression filters configured in the GoW UI — then it is worth reading at all |

## Not in this plan

Attendance, loot, trial scheduling, roster planning, a second raid team, anything that writes to a
venue. If one of these starts to feel necessary, it earns its own plan and probably its own ADR.
