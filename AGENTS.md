# raidscout

> **This is the per-project config for the agentic workflow.** `CLAUDE.md` imports it, so Claude
> Code loads it automatically. The **Workflow** and **Rules** sections are the template's engine —
> leave them unless you mean to change how the loop behaves.

## Project

`raidscout` assembles a daily recruiting portfolio for one guild. It collects candidate raiders
from the venues where they advertise themselves, resolves them to a single identity across those
venues, enriches them from official APIs, ranks them against the roster's gaps, and emits a
self-contained HTML page per sweep. You mark accept/pass in bulk; it emits a personalised draft
message per accepted candidate, which **you** send.

It exists because the guild raids **Wednesday and Thursday, 11:30–14:30 CET** — a daytime slot. The
pool of players who can raid then is small enough that missing one candidate is expensive and
double-messaging one is embarrassing, and large enough that nobody checks five venues by hand every
day. The ledger is the point: *have we already talked to this person, and when, and what happened.*

The sister project [`raidlog`](../raidlog) analyses raid nights. This one fills the roster. They
share a stack and a house style but no code — keep it that way until something real is duplicated.

**Two loops, deliberately different:**

- **Inbound** — applications sent *to* the guild. Fully automated, official APIs, no human in the
  path until the portfolio is read.
- **Outbound** — prospecting for players who have not applied. **Human-triggered collection, human
  sent outreach.** This is not an implementation detail that can be optimised away later; see
  ADR-0001.

v1 is narrow: **one guild** (Substitute, Draenor-EU), **one reader** (the raid leader), **one
raid team**. No applicant tracking beyond the ledger states, no trial scheduling, no roster planning.

Stack: TypeScript 5 (ESM, `strict`), Node 24, npm, vitest, Biome, zod at every boundary, `node:sqlite`
for the ledger (built in — no native build step on Windows).

## Verify

- Typecheck: `npm run typecheck`
- Lint: `npm run lint`
- Tests: `npm test`

## Review rules

Project-specific dimensions `diff-review` checks, **in addition to** the generic ones it always
applies (ADR drift, scope adherence, test coverage, security, codebase-map drift).

- **No code automates a venue that forbids it.** No scripted access to Raider.IO's site or its
  internal endpoints, no scripted Discord account actions, no automated sending of any outreach
  message. Collection from those venues is browser-assisted and operator-initiated (ADR-0001).
- **Every external payload is parsed through a zod schema before use.** No direct property access
  on an API response.
- **Analysis and ranking code never touches the network.** It takes already-fetched data as an
  argument; its tests run entirely against `fixtures/`.
- **Candidate identity goes through `src/identity`.** Never key a candidate on a bare character
  name, and never on a Discord handle alone (ADR-0002). `realmSlug` strips accents and is for
  keys; `venueRealmSlug` keeps them and is for lookup URLs. Never make the two agree.
- **Characters merge onto a person only from a declaration, never a heuristic.** A Raider.IO
  profile naming its `main_character` merges; a shared handle goes to `suspectedAltLinks` for a
  human. A merge is separable with `splitCharacter`, which does not restore the history it pooled
  (ADR-0004).
- **Interest and stage never overwrite each other.** Our verdict and what has happened between us
  are two columns, and recording a message leaves a shortlist intact (ADR-0005).
- **Nothing books a follow-up on the operator's behalf.** `follow_up_at` holds dates a human
  chose; silence is caught by `goneQuiet` instead. No defaulting a chase date on contact
  (ADR-0006).
- **Nothing drafts an offer for a candidate who is not in `ledger.readyForOutreach()`.** Officers
  have been messaging people by hand since before this tool existed, so "the ledger has no contact"
  is not the same as "nobody has spoken to them". A candidate is cleared only once their venue
  inbox has been checked *since their last sighting*. Any new source of candidates must route
  through that gate, not around it.
- **The ledger is personal data.** It holds other people's contact details. It is gitignored, it is
  never committed, and it never leaves the machine. Fixtures use invented names and handles only.
- **Secrets live in `.env` only.**

## Workflow

A design-grill → plan → implement (test-first) → review loop. Decisions are recorded one-file-per-ADR
in [`docs/adr/`](docs/adr/).

Author plans with **`/plan`** — it slices a goal into vertical tracer-bullet criteria and groups the
independent ones into parallel `### Wave N (parallel)` blocks, writing `plans/NNNN-*.md`. Then drive
them with the two modes below:

### Sequential loop — the *control* path (one task per session)

- `/next` — pick the next unchecked criterion from `plans/`, write `docs/current-task.md`, stop. Run in a throwaway session.
- `/start` — implement what's in `docs/current-task.md`. Run in a fresh session. **For non-trivial behavior, run `/tdd`** (red → green → refactor).
- `/task-done` — run **Verify**, delegate a `diff-review`, mark the criterion, update the codebase map, commit, add an ADR if one was flagged, then chain to `/next`.
- `/phase-done` — when every criterion in the phase is checked: full review, update the codebase map, commit docs, output a handoff.
- `/review [path]` — standalone `diff-review` without committing.

### Parallel orchestrator — the *speed* path (a wave of independent tasks)

- `/orchestrate` — pull the next `### Wave N (parallel)` from the active plan, validate the declared
  Scopes don't overlap, fan out one git worktree + agent per task (each runs `/tdd` + the per-task
  **Verify** gate), integrate the wave into one squash PR, then **stop at the review gate**.

## Rules

- **Design first.** Resolve design branches with `/grill-with-docs` (or `/grill-me`) *before* building.
- **Record decisions as ADRs.** A non-obvious, hard-to-reverse, genuinely-traded-off choice → one
  new file in `docs/adr/` (`NNNN-slug.md`). Don't reopen settled ADRs silently.
- **One task = one acceptance criterion** by default. Never batch multiple tasks into one commit;
  never commit without `/task-done`.
- **Stay in scope.** Touch only what the task declares. Surface unrelated issues; don't fix them inline.
- **Context budget.** When a session fills up, `/handoff` to compact it for a fresh session.
- **Security.** No secrets in code or fixtures. No raw user input in queries.

## Working principles

Behavioral discipline for every task — adapted from Andrej Karpathy's coding guidelines
([multica-ai/andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills)). Bias
toward caution over speed; for trivial tasks, use judgment.

1. **Think before coding.** State assumptions explicitly; if uncertain, ask. When multiple
   interpretations exist, surface them — don't silently pick one.
2. **Simplicity first.** The minimum code that solves the problem, nothing speculative.
3. **Surgical changes.** Touch only what the task needs. Match the existing style.
4. **Goal-driven execution.** Turn the task into a verifiable goal and loop until it's met.
5. **Verify before you hand it over.** Resolve routes, commands, CLI flags, config keys, and env
   vars from source — never invent them from naming patterns.
