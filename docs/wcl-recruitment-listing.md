# Warcraft Logs recruitment listing — current state

**Substitute's listing was already live and complete.** The earlier read of this page was wrong in
a way worth recording: the recruitment page defaults to whichever guild the account last used, and
it was showing **Swapblasters** (dead). The "not recruiting / four required tiles unset" warnings
all belonged to Swapblasters. Switching the guild selector to Substitute revealed a fully
configured, already-published listing.

Checked 2026-11-28 at `https://www.warcraftlogs.com/recruitment/guild-looking-for-players`.

## What is set

| Tile | Value |
|---|---|
| Guild | Substitute (Draenor - EU) |
| Profile | Full "About Us / Raid Schedule / What We're Looking For / What We Offer" text |
| Contact Information | `discord-charliechun` |
| Language | English |
| Activities | Any |
| Zones | The Venomous Abyss — players from **8/10 Heroic up to 4/10 Mythic** |
| Schedule | Wed 11:30 +3h, Thu 11:30 +3h — 2 sessions, 6 hours, CET |
| Recruitment | **Recruiting.** Spot 1: all classes, priority High, multiple spots |

The only change made was pointing the selector at Substitute. No listing content was edited, and
the drafted description from the earlier plan was **not** published — the guild's own text is
better suited to its audience and was left alone.

## The one real gap: Discord Webhook

> Set a webhook URL to be automatically notified when new players match your criteria.
>
> No webhook URL is currently set.

This is free, first-party, and sanctioned — a push feed of new matching players straight into a
Discord channel. It is a better answer to "tell me when someone new appears" than the paid Guilds
of WoW alert tier, and it is the one push signal available anywhere across the venues surveyed.

To set it up: create a webhook on a private channel in the guild's Discord (Channel → Edit →
Integrations → Webhooks → New Webhook), copy the URL, and paste it into the Edit box on this tile.
Worth pointing it at a channel only officers can see, since it carries candidate contact details.

Once it is live it becomes an ingestible source for the pipeline: a machine-readable feed that
arrives without anyone opening a browser.

## Search results

Running the search returned **11 players** matching the schedule and progress filters — a pool
entirely separate from the 11 on Raider.IO. Contact details and a best-historical-percent figure
are shown per player.

Freshness is the thing to watch: most results were last updated one to two months ago, so a good
share will already have found guilds. The list is sorted "recently updated (15 days), then
progress, then metric", which puts the live ones first.
