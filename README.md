# raidscout

A daily recruiting portfolio for **Substitute** (Draenor, EU) — a guild that raids
**Wednesday and Thursday, 11:30–14:30 CET**.

It collects candidate raiders from the venues where they advertise themselves, resolves them to one
identity across those venues, enriches them from official APIs, ranks them against the roster's
gaps, and emits a self-contained HTML page per sweep. You mark accept/pass in bulk; it writes a
personalised draft message per accepted candidate, which **you** send.

Two loops:

- **Inbound** — applications sent to the guild on Guilds of WoW. Fully automated.
- **Outbound** — prospecting on Raider.IO, Guilds of WoW and Discord. Collection is started by you,
  in your browser, and every message is sent by hand. That is a deliberate constraint, not a
  temporary one — see [ADR-0001](docs/adr/0001-sourcing-is-human-triggered.md).

The ledger is the heart of it: *have we already talked to this person, when, and what happened.*
It holds other people's contact details, so it is gitignored and never leaves the machine.

## Getting started

```bash
npm install
cp .env.example .env   # then fill it in
npm test
```

## Running a sweep

```bash
npm run sweep -- --raiderio data/raiderio-search.json --discord data/feed.txt
npm run decide -- --accept "Name, Name" --pass "Name"
```

Capture steps, output files and what the sweep deliberately does not cover are in
[docs/sweeping.md](docs/sweeping.md).

## Verify

| | |
|---|---|
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Tests | `npm test` |

## Docs

- [Running a sweep](docs/sweeping.md) — capture, run, decide
- [Venue map](docs/venues.md) — what each site offers, how we read it, what its rules allow
- [Backfilling Raider.IO threads](docs/backfill-raiderio.md)
- [Decision records](docs/adr/)
- [Warcraft Logs listing](docs/wcl-recruitment-listing.md)

Sister project: [`raidlog`](../raidlog) analyses the raid nights this one staffs.
