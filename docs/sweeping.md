# Running a sweep

One command turns captured venue data into a ranked portfolio, a send queue and a thread-check
list. Capture is manual and operator-initiated by design (ADR-0001); everything after it is code.

```bash
npm run sweep -- --raiderio data/raiderio-search.json --discord data/feed.txt
```

Outputs land in `data/`, which is gitignored because they hold other people's contact details:

| File | What it is |
|---|---|
| `sweep-<date>.html` | The portfolio. Open it, mark accept/pass, copy the line it builds |
| `send-queue-<date>.md` | One draft per ready candidate. **Nothing is sent** |
| `thread-check-<date>.md` | Who still needs their venue inbox checked before any draft goes out |

Then record what you decided:

```bash
npm run decide -- --accept "Thistlebrook" --tentative "Ahildan" --pass "Hypercube"
```

Names are matched against the ledger. A name on two realms is **refused**, not guessed — pass the
full `eu/realm/name` key instead.

| Mark | State | What happens next sweep |
|---|---|---|
| ✓ accept | `shortlisted` | Still listed, and a draft is written |
| ? tentative | `tentative` | Still listed, badged "you marked this tentative", button pre-pressed, **no draft** |
| ✗ pass | `passed` | Gone. Never appears again |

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

| State | Meaning | Still in sweeps? |
|---|---|---|
| `contacted` | We wrote, no answer yet | Yes, badged with channel and date |
| `replied` | They answered | Yes |
| `trial` | Raiding with us on trial | Yes |
| `joined` | In the guild | **No** |
| `declined` | **They** said no | **No** |
| `passed` | **We** said no | **No** |

`declined` and `passed` are kept apart on purpose. Both close the candidate, but someone who
turned you down over timing or a competing offer may be worth asking again next tier, whereas one
you rejected is a judgement that still stands. Collapsing them into a single "no" loses the reason,
and the reason is the only part you will want back in six months.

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

## The order things happen in, and why

1. **Parse** each capture into candidate facts. Sources never judge; they normalise and they are
   honest about what the venue did not say.
2. **Merge** duplicates across venues on `region/realm/name`. Raider.IO is read first so its
   stronger schedule evidence wins over a Discord sighting of the same person.
3. **Enrich** from Raider.IO's public API for class, spec, role, item level and M+ score. Pass
   `--no-enrich` to skip; the portfolio then says so in its caveats.
4. **Record** every sighting in the ledger, so tomorrow's sweep knows who it has already seen.
5. **Rank** into four groups. The groups are differences in kind, not points on a scale — see
   `src/rank/schedule-fit.ts` for why availability is never scored as a number.
6. **Write** the portfolio, the drafts and the thread-check list.
