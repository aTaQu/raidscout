# Venue map

What each recruiting venue offers, how we read it, and what its rules allow. Everything here was
checked against the live site or its own docs on 2026-11-28 — re-verify before trusting a detail
that matters.

Guild: **Substitute (Draenor, EU)**. Raid window: **Wed + Thu, 11:30–14:30 CET**.

---

## Raider.IO — outbound, browser-assisted

The recruitment profile's "Search Players" button is a deep link into the generic advanced search:

```
https://raiderio.com/search?type=character&recruitment.guild_raids.$profile[0][eq]=<profileId>
```

Backed by `/api/search-advanced` with the same query plus `timezone`, `sort`, `limit`, `offset`.
Each match carries class/spec/role, `itemLevelEquipped`, per-season `mplus` scores, raid progress,
guild, and a `recruitment.guild_raids.profile` object with `caption`, `published_at`, `expires_at`,
`commitment_days`, `commitment_hours`, `languages` and transfer flags. `published_at` is the
freshness signal that makes "new since yesterday" cheap.

**This endpoint is off limits to automation** — see ADR-0001. Collection is operator-initiated in a
real browser session. The **public** API (`https://raiderio.com/api/v1/...`) is fine and is what we
use for enrichment; it has no recruitment endpoints.

Note on filters: the search matches players whose *stated* availability covers our window, so a
candidate who left availability vague is excluded even when 11:30–14:30 would suit them. Worth a
periodic wider sweep filtered by judgment rather than by the saved profile.

**Messages already sent.** Officers have been contacting matches here by hand, and those threads
are the ledger's blind spot. Raider.IO opens a shared thread per recruitment conversation, visible
to anyone at officer or recruiter rank, so the history is recoverable — but only by reading it.
Backfill it before the first sweep drafts anything, and treat an open thread as contact however it
started (Phase 1 of [plan 0001](../plans/0001-first-sweep.md)).

## Guilds of WoW — inbound automated, outbound browser-assisted

- Recruit pool: `https://guildsofwow.com/recruits` — website only, no API (ADR-0003). Cards show
  ilvl, raid progress, M+ score, a per-day availability grid, a bio, and Battle.net / Discord
  contact buttons plus on-site messaging.
- REST: `https://api.guildsofwow.com/` — `guild/details`, `roster/list` (`&team=<id>`),
  `event/list`, `keystone/list`. Auth via `?apiKey=` or `Authorization: Bearer <key>`.
- Management REST (separate key): `management/members`, `management/recruitment-applications`.
- Keys: generated 2026-11-28 at `https://guildsofwow.com/manage/api` — a **public** key and a
  separate **management** key, both shown unmasked on that page on every visit (not one-time).
  They belong in `.env` as `GOW_GUILD_API_KEY` and `GOW_MANAGEMENT_API_KEY`.
- Every response uses the same envelope:
  `{ errorCode: number, success: boolean, resultMessage: string, data: {...} }`.
- `management/recruitment-applications` returns `data.recruits` plus a `data.classes` lookup of
  `{ value, detail, icon }`. **As of 2026-11-28 `recruits` is empty** — nobody has ever applied to
  Substitute through Guilds of WoW. That is why the inbound parser is still unbuilt: there is no
  recruit object to derive a schema from, and inventing one would break the rule that schemas come
  from recorded payloads. Re-test when the first application arrives.
- Undocumented but present on the management page: `management/attendances`.
- Rate limits by guild tier: T1 6/min, T2 30/min, T3 60/min, T4 120/min, T5 600/min.
  Substitute is on the **free** tier.
- MCP server: `https://mcp.guildsofwow.com`, streamable HTTP, Battle.net OAuth, **read-only**.
  Add with `claude mcp add --transport http gow https://mcp.guildsofwow.com`, then `/mcp` → `gow`
  → Authenticate. 100 shared credits/month on free; `getRecruitmentApplications` costs 3.
- Unverified, worth a look: the Manage → **Webhooks** section may be able to push recruitment
  events to Discord for free, which would give us a push signal without the paid alert tier.

## Discord — "Recruitment & Community [EU]" — outbound, browser-assisted

Server `551426383411281933`. Players advertise themselves in the *Looking for Guild* category,
segmented by progression: `#ce-va-raiders-only`, `#cutting-edge-raiders-only`,
`#aspiring-ce-raiders-only`, `#mythic-raiders-only`, `#aotc-raiders-only`, `#heroic-raiders-only`,
`#normal-and-social-players-only`, `#package-deals-only`.

Posts follow an enforced format that parses cleanly:

```
<Name> - <Realm> [<Faction initial>]
Language(s): English
Class/Spec: Disc priest/Resto Druid
Faction: Alliance
Cleared: MN1 7/9M
Contact: DM on Discord
Link: https://raider.io/characters/eu/<realm>/<name>
Logs: https://www.warcraftlogs.com/character/eu/<realm>/<name>
Availability: wednesday, thursday, friday and saturday
Additional Information: ...
```

**To get posting rights**, in `#assign-roles` react to: FACTION ROLES → our faction; RECRUITER ROLES
→ the Retail Recruitment emoji; the **AOTC** message → the Midnight Season 1 / Venomous Abyss emoji.
Optionally RECRUITMENT FEED, which is an automatic post feed the server itself calls "spamtastic".
A bot grants the roles; if it doesn't fire, ask in `#help`.

House rules that bind us: recruiters post **once per 7 days** per team, one post at a time, format
per the channel pin, English, and **no Discord invite links** (auto-deleted). Guild progress must be
visible on Substitute's **Raider.IO or Warcraft Logs guild page** — member progress doesn't count.
A muted recruiter cannot be substituted by a guildmate; doing so extends the mute. There is a
`#bot_dm_spam_reports` channel, so automated DMs are actively policed.

## Warcraft Logs — outbound, free, live

`https://www.warcraftlogs.com/recruitment/guild-looking-for-players` runs a guild-side search for
players who have published a recruitment profile.

**Substitute's listing is already complete and recruiting** (all classes, priority High, multiple
spots). The page defaults to whichever guild the account last used and was showing the dead
**Swapblasters**, which is where the "not recruiting" warning came from — see
[`wcl-recruitment-listing.md`](wcl-recruitment-listing.md) for the full current state.

Searching returns ~11 matching players, a pool separate from Raider.IO's, each with contact
details and a best-historical-percent figure. Most entries are one to two months old, so freshness
matters more than rank here.

**Discord Webhook (not yet set).** The listing can push new matching players to a Discord webhook.
Free, first-party, and the only push signal found across any venue — it beats paying for Guilds of
WoW alerts, and it turns this venue into an ingestible feed.

The v2 GraphQL API covers reports, characters, guilds and rankings. **Unverified:** whether it
exposes recruitment profiles — assume not until checked against the schema explorer.
