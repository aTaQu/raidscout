# Outbound sourcing is human-triggered, and outreach is human-sent

Candidate collection from Raider.IO, Discord and the Guilds of WoW recruit pool runs only when the
operator starts it, in the operator's own browser session. No scheduled job scrapes those venues,
and nothing in this codebase sends an outreach message. This is a constraint on the design, not a
stage we are expected to grow out of.

The obvious build is the one we are not doing. Raider.IO's "Search Players" button is a deep link
into its generic advanced search, and the page is backed by an unauthenticated-looking internal
endpoint that takes `limit` and `offset` and returns everything worth having — class, spec, item
level, Mythic+ score, raid progression, schedule, commitment, and a free-text `caption` that very
often contains the player's Discord handle. A cron job over that endpoint would be perhaps forty
lines. Raider.IO's Terms of Use forbid all three halves of it:

> you will not access the Site through automated or non-human means, whether through a bot, script,
> or otherwise, except in the case of our public facing API

> Systematically retrieve data or other content from the Site to create or compile, directly or
> indirectly, a collection, compilation, database, or directory without written permission from us.

> Engage in any automated use of the system, such as using scripts to send comments or messages, or
> using any data mining, robots, or similar data gathering and extraction tools, except via our
> publicly available API.

The public API carve-out is real but narrow: its documented surface is characters, guilds, Mythic+
and raiding. It exposes no recruitment data at all, so it serves enrichment and never sourcing.

The other venues close the same door from different sides. Automating a Discord user account is a
self-bot and risks the account; unsolicited bulk DMs are spam under the Community Guidelines; the
recruitment server we use runs a `#bot_dm_spam_reports` channel and mutes guilds whose recruiters
break its rules, with the mute extending if someone else posts on their behalf. Blizzard's terms
rule out automating in-game whispers. Guilds of WoW is the one venue that sanctions programmatic
access, and its API and MCP tools are entirely guild-scoped — `getRecruitmentSpots` returns *our*
open spots and `getRecruitmentApplications` returns people who applied *to us*. There is no open-pool
read to automate (ADR-0003).

Against that, note what the rules cost us: very little. The daytime pool is on the order of a dozen
live candidates at a time. The bottleneck was never throughput, it was that nobody checks five
venues every day and nobody reads fourteen logs pages before deciding who deserves a message. Both
of those are fully automatable and neither is forbidden. We automate the judgment and the
record-keeping, and leave the two touches — collection and sending — to a human who is present.

A further point in favour: the players we contact have posted asking to be contacted. A hand-written
message that cites their logs is the thing that makes that welcome. A generated one sent by a script
at 3am is how a guild earns a reputation, and in a pool this small reputation is most of the asset.
