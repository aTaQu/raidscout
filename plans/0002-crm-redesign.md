# Plan 0002 — from candidate list to recruiting CRM

Goal: the ledger stops being a list of characters with a status and becomes a record of people you
are in conversation with — who wants what, where each conversation got to, what you owe them next,
and what happened last time.

Plan 0001 built discovery: sweep the venues, rank, draft, decide. That works. What it cannot do is
hold a conversation, and the strain is already visible in the schema.

---

## Why, with evidence

**One `state` column answers three different questions.** Our verdict (`shortlisted`, `tentative`,
`passed`), the conversation's position (`seen`, `contacted`, `replied`, `trial`, `joined`), and
their verdict (`declined`) all compete for one slot.

That is not a tidiness complaint. `recordContact` runs
`SET state='contacted' WHERE state IN ('seen','shortlisted')` — so **logging a contact erases the
shortlist mark**. Of the ten candidates accepted on 2026-11-28, every one actually written to stops
looking accepted. `declined` exists only because a second kind of "no" was squeezed into an enum
that already had one.

**Alts are invisible.** The ledger holds 119 candidates and detects **2** alias-shared links, while
two real groups are known by inspection: Miraix/Miraixx, and the Suricoo/Suriko/Saricu trio with
byte-identical bios. Write to one character and the others do not know. Raider.IO now hands us
`characterCustomizations.main_character` outright, so this is resolvable rather than guesswork.

**Nothing chases.** Roams was contacted on 25 October and nobody noticed for 34 days. 34 of 119 sit
in `contacted` with no notion of "gone quiet" or "chase on the 5th". That loop is the main thing a
CRM is *for*.

**No history.** `setState` overwrites. There is no way to see that Shecraim was shortlisted before
the 6.6 Mythic parse came back. The `contact` table keeps a trail; state does not.

---

## Phase 1 — two axes, and a reason to come back

Cheapest work, fixes live data loss. Mostly sequential: every criterion touches `candidate`.

- [x] **Split state into `interest` and `stage`.** `interest`: none / shortlisted / tentative /
      passed. `stage`: seen / contacted / replied / trial / joined / declined. Migrate the existing
      119 rows rather than wiping: each current state maps to one axis and leaves the other at its
      default. Contacting a shortlisted candidate must leave them shortlisted.
      `Scope: in src/ledger/**`
- [x] **Update every caller.** `draftable`, `partitionDecided` and the portfolio badges all read
      `state` today and must read whichever axis they actually meant. Closed = `joined`,
      `declined`, or interest `passed`.
      `Scope: in src/rank/** src/portfolio/** src/cli/**`
- [x] **Follow-up dates.** `follow_up_at` on the candidate, set by `decide`, defaulted when a
      contact is logged. A `due()` query, and a section at the top of the portfolio for anything
      overdue or gone quiet.
      `Scope: in src/ledger/** src/portfolio/**`
      *Built differently in two places, both deliberate:*
      - **No default chase date on contact.** An automatic date is the tool inventing a commitment
        nobody made, and then nagging about it. Instead `goneQuiet(asOf, days)` finds conversations
        written to over a week ago with nothing booked — the same safety net without the fiction,
        and it covers `replied` and `trial` too, not just an unanswered first message. The two
        could be made to coexist by marking a date's provenance (auto versus operator-set), so
        this is a design call rather than an impossibility. **Worth a second opinion.**
      - **Overdue lives on the pipeline page, not the sweep.** Phase 4 argues for a separate page
        and that argument won; the sweep stays "who is new today".

**Needs an ADR:** the two-axis split is exactly the kind of thing a later session would "simplify"
back into one column. Record why it is two.

## Phase 2 — people, not characters

The real redesign. Supersedes ADR-0002, which keys a candidate on `region/realm/name` — correct for
deduping sightings, wrong for tracking a person.

### Wave 1 (parallel)

- [x] **Capture declared mains.** Read `characterCustomizations.main_character` during the profile
      capture and record it as an authoritative alt link, distinct from the alias heuristic that
      merely suspects one.
      `Scope: in src/sources/raiderio/** src/enrich/**`
- [x] **`person` table and migration.** A person owns one or more characters. Interest, stage,
      contacts and follow-ups move to the person; sightings stay on the character. Existing rows
      each become a person of one character; declared mains then merge them.
      `Scope: in src/ledger/**`

### Wave 2 (sequential, after both)

- [x] **Merge and unmerge.** Merging is a judgement with consequences — a wrong merge hides a real
      candidate — so it must be reversible and must never happen automatically from a heuristic.
      Declared mains merge; shared handles still only suggest.
      `Scope: in src/ledger/**`
- [x] **Portfolio shows the person.** One card per person, their characters listed, the best parse
      across them. Three Suricoo rows become one.
      `Scope: in src/portfolio/**`

## Phase 3 — history

- [x] **`state_change` audit table.** Append-only: candidate, at, field, from, to, why. Deliberately
      *not* event sourcing — for ~120 people a full event log buys elegance you will not feel and
      complicates every read.
      `Scope: in src/ledger/**`
- [x] **Show the trail on a card.** "shortlisted 28 Nov, contacted 29 Nov, replied 1 Dec."
      `Scope: in src/portfolio/**`

## Phase 4 — the pipeline view

- [x] **A second page.** The sweep answers "who is new today". This answers "who am I talking to
      and what do I owe them": grouped by stage, overdue first, quiet conversations flagged.
      Same data, different question, so a different page rather than more sections on the sweep.
      `Scope: in src/portfolio/**`

---

## The argument against doing this

You recruit for one guild with perhaps a dozen live conversations at a time. A spreadsheet handles
that, and Phase 2 in particular is a real migration for a real benefit that only shows up if alts
keep appearing.

What justifies it is the half you cannot do by hand: automated discovery across four venues, parse
enrichment, and a ledger that stops you writing to someone twice. If sweeps become weekly, the CRM
half earns its keep. If this stays a once-a-tier push, do **Phase 1 and stop** — the data-loss bug
is worth fixing either way, and the rest is not.

## Not in this plan

Attendance, loot, trial scheduling, roster planning, a second raid team, anything that writes to a
venue, and any form of automated sending. ADR-0001 still holds: sourcing is operator-initiated and
outreach is human-sent, and none of this changes that.
