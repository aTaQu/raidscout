# Running a sweep

One command turns captured venue data into a ranked portfolio, a send queue and a thread-check
list. Capture is manual and operator-initiated by design (ADR-0001); everything after it is code.

```bash
npm run sweep -- --raiderio data/raiderio-search.json --discord data/feed.txt
```

Outputs land in `data/`, which is gitignored because they hold other people's contact details:

| File | What it is |
|---|---|
| `sweep-<date>.html` | The portfolio. **Open it in a browser**, mark accept/pass, copy the line it builds |
| `send-queue-<date>.md` | One draft per ready candidate. **Nothing is sent** |
| `thread-check-<date>.md` | Who still needs their venue inbox checked before any draft goes out |

Two flags matter when a venue is unavailable rather than when you are experimenting:

| Flag | What it skips | When |
|---|---|---|
| `--no-parses` | Warcraft Logs only | Its rate limit is per IP and shared with every other tool on the machine. The rest of the sweep is still worth running |
| `--no-enrich` | Raider.IO's public API *and* Warcraft Logs | Offline, or replaying a capture. Class and spec still come from the venue; item level and M+ score do not |

Either way the portfolio says in its caveats what it could not fetch, so a thin page is never
mistaken for a weak field.

```powershell
Start-Process .\data\sweep-2026-11-28.html
```

The marking buttons need JavaScript, so a viewer that only renders a snapshot of the file — a chat
side panel, a Markdown preview, most IDE previews — shows the page correctly and swallows every
click. The page says so itself in a `<noscript>` banner when that happens. Read it anywhere; mark
in a browser.

Nothing is lost if you would rather not: the page is a report, and `npm run decide` takes the names
directly. The buttons only save you typing them.

Then record what you decided:

```bash
npm run decide -- --accept "Thistlebrook" --tentative "Ahildan" --pass "Hypercube"
```

Names are matched against the ledger. A name on two realms is **refused**, not guessed — pass the
full `eu/realm/name` key instead.

| Mark | Interest | What happens next sweep |
|---|---|---|
| ✓ accept | `shortlisted` | Still listed, and a draft is written |
| ? tentative | `tentative` | Still listed, badged "you marked this tentative", button pre-pressed, **no draft** |
| ✗ pass | `passed` | Gone. Never appears again |

These three set **interest** — our verdict. What has happened between us is a separate axis,
**stage**, and the two never overwrite each other: logging a message to someone you shortlisted
leaves them shortlisted (ADR-0005). The card shows both.

Tentative is the one worth explaining. It is in the no-draft list for the opposite reason to the
others: not because the answer is settled but because it explicitly is not. A maybe that gets
auto-drafted stops being a maybe. The candidate keeps surfacing with the mark you left on them
until you resolve it either way.

## Following a conversation through

Once you have actually written to someone, record it — the channel as well as the fact:

```bash
npm run decide -- --contacted "Maidson" --via discord --note "asked about midday"
```

`--via` is required, and it shows on the card afterwards as *contacted via discord · 2026-11-28*.
A date alone does not tell you whether they can have seen it: a Discord DM has certainly arrived,
an in-game mail may be sitting unread. Channels: `discord`, `battlenet`, `guildsofwow`,
`raiderio`, `in-game`.

Then as the conversation moves:

```bash
npm run decide -- --replied "Maidson"
npm run decide -- --trial "Maidson"
npm run decide -- --joined "Maidson"
npm run decide -- --declined "Kriskoxd"
```

| Value | Axis | Meaning | Still in sweeps? |
|---|---|---|---|
| `contacted` | stage | We wrote, no answer yet | Yes, badged with channel and date |
| `replied` | stage | They answered | Yes |
| `trial` | stage | Raiding with us on trial | Yes |
| `joined` | stage | In the guild | **No** |
| `declined` | stage | **They** said no | **No** |
| `passed` | interest | **We** said no | **No** |

`declined` and `passed` are kept apart on purpose. Both close the candidate, but someone who
turned you down over timing or a competing offer may be worth asking again next tier, whereas one
you rejected is a judgement that still stands. Collapsing them into a single "no" loses the reason,
and the reason is the only part you will want back in six months.

## Chasing: the pipeline page

The sweep answers "who is new today". This answers "who am I talking to, and what do I owe them":

```bash
npm run pipeline
```

It reads the ledger and nothing else — no captures, no network — and writes
`data/pipeline-<date>.html`: conversations owed an answer first (a chase date that has passed, or
silence with nothing booked), then the live ones, then shortlists nobody has written to, then what
has settled. Book a chase with:

```bash
npm run decide -- --chase "Maidson" --follow-up 2026-12-05
```

Nothing books a chase date for you (ADR-0006): `due()` holds only dates you chose, which is what
makes "owed an answer" worth opening. Silence is caught separately — any unsettled conversation
last written to over a week ago with nothing booked is flagged **no answer**, whether it is an
unanswered first message, a reply you never came back to, or a trial nobody followed up on.

## One card per player, not per character

A player advertising three characters used to produce three cards and invite the same decision
three times. Now characters are grouped onto the person who plays them, and the card leads with
the one that argues best for them — raidable first, then the strongest parse — and names the rest
as *also plays*.

Grouping only happens where the ledger holds a merge, and a merge only comes from a declaration:
a Raider.IO profile naming its `main_character`, which is the player's own word (ADR-0004). A
shared Discord handle merely suspects an alt and waits for you. Capture declarations by passing a
captures file:

```bash
npm run sweep -- --raiderio data/raiderio-search.json --captures data/captures.json
```

```json
[
  {
    "region": "eu",
    "realm": "antonidas",
    "name": "gypsum",
    "battletag": "Gyp#21433",
    "discord": "gypsum",
    "characterCustomizations": { "main_character": "Dawoop" }
  }
]
```

Everything in a capture is optional except region, realm and name. A bare `main_character` means
the alt's own realm; `Name-Realm` names another, and the realm may be spelled either way —
`Marrowpriest-twisting-nether` and `Marrowpriest-Twisting Nether` resolve to the same character.
Captures are also where battletags and Discord handles come from, since the public API carries
neither. `fixtures/raiderio/captures-sample.json` is a worked example with invented names.

A declaration the sweep cannot act on is reported rather than ignored: unreadable entries and ones
naming a character this sweep never saw both land in the caveats, because silence there looks
exactly like "this player has no alts".

**There is no recorded snippet for producing this file yet.** The fields come off the Raider.IO
character page rather than the search results, and the console recipe for that endpoint has not
been written down — so today the file is assembled by hand for the handful of candidates worth it.
Writing that recipe is the next useful thing here.

## Capturing Raider.IO

Open your recruitment profile, press **Search Players**, then run this in the browser console on
the results page. Replace the profile id with your own — it is in the page URL.

```js
const r = await fetch('/api/search-advanced?type=character&recruitment.guild_raids.$profile[0][eq]=363431&timezone=UTC&limit=100&offset=0');
const a = document.createElement('a');
a.href = URL.createObjectURL(new Blob([JSON.stringify(await r.json())], {type:'application/json'}));
a.download = 'raiderio-search.json';
a.click();
```

Move the download to `data/raiderio-search.json`.

Results from this search are **already filtered against the guild's saved schedule**, which is why
they arrive marked as availability-matched. Do not widen that filter to grow the pool: a candidate
who cannot raid at midday is not a candidate.

## Capturing the Discord feeds

Open `#alliance-recruitment-feed` (and `#horde-recruitment-feed` — the ad accepts cross-faction),
scroll back as far as you want to go, select the messages and copy them into `data/feed.txt`.
Plain text is enough; the parser reads the bot's card format.

The feeds are **not** schedule-filtered. They forward every Looking-for-Guild post regardless of
raid times, so candidates from here land in "Ask about availability first" and their draft opens
with that question. That split is the single most important thing the portfolio tells you.

## What the sweep does not cover

- **Guilds of WoW's recruit pool.** No API (ADR-0003), and the site's default view is global and
  unfiltered — the first page is usually a different region on evening times. It needs region,
  schedule and progression filters configured in the UI before it is worth reading.
- **Guilds of WoW inbound applications.** The REST endpoint exists but the guild API keys have not
  been generated, and no response has been recorded, so there is no schema to parse against yet.
- **The Warcraft Logs webhook.** The listing can push new matching players to a Discord webhook.
  Nothing is set, so there is nothing to ingest. This is the only push signal across any venue and
  is worth turning on.
- **A capture recipe for character profiles.** `--captures` reads the file; nothing yet produces
  it. Until that recipe exists, battletags, Discord handles and declared mains only arrive for
  candidates somebody typed in by hand.

## The order things happen in, and why

1. **Parse** each capture into candidate facts. Sources never judge; they normalise and they are
   honest about what the venue did not say.
2. **Merge** duplicates across venues on `region/realm/name`. Raider.IO is read first so its
   stronger schedule evidence wins over a Discord sighting of the same person.
3. **Enrich** from Raider.IO's public API for class, spec, role, item level and M+ score. Pass
   `--no-enrich` to skip; the portfolio then says so in its caveats.
4. **Record** every sighting in the ledger, so tomorrow's sweep knows who it has already seen.
5. **Merge** declared alts onto their main. Only declarations, never a hunch (ADR-0004).
6. **Rank** into four groups. The groups are differences in kind, not points on a scale — see
   `src/rank/schedule-fit.ts` for why availability is never scored as a number.
7. **Collapse** each player's characters onto one card.
8. **Write** the portfolio, the drafts and the thread-check list.
