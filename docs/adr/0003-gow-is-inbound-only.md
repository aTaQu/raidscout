# Guilds of WoW is the inbound channel, not a prospecting source

Guilds of WoW is the only recruiting venue we use that sanctions programmatic access, which made it
the natural candidate for a fully automated daily sweep. It cannot serve that role: every endpoint
and every assistant tool it offers is scoped to guilds you already manage.

The REST surface is `guild/details`, `roster/list`, `event/list`, `keystone/list`, plus two
management endpoints behind a separate key — `management/members` and
`management/recruitment-applications`. The MCP server at `https://mcp.guildsofwow.com` is read-only,
authenticates with Battle.net OAuth rather than a key, and exposes fourteen tools of which exactly
two touch recruitment: `getRecruitmentSpots` (our own open spots) and `getRecruitmentApplications`
(people who have applied to us). Browsing the open recruit pool at `/recruits` is a website feature
with no programmatic equivalent.

So the split is forced by the platform, and it happens to be a clean one. Inbound applications are
automated end to end and land in the portfolio without anyone looking. The open pool is collected
the same operator-initiated way as every other outbound venue (ADR-0001).

We poll the REST management endpoint rather than the MCP tool for the scheduled job. The MCP server
bills against a monthly credit pool — 100 credits on the free tier, with `getRecruitmentApplications`
costing 3 — so a once-daily poll would consume 90 of 100 and leave no room for anything else. The
REST key has no credit cost and a tier-based rate limit that starts at 6 requests per minute, which
is ample for a job that runs once a day. The MCP server stays connected for ad-hoc questions during
a session, which is what a credit pool suits.
