# A candidate is a person, keyed on character identity with handles as aliases

> **Partly superseded by [ADR-0004](0004-a-person-owns-characters.md).** The key stays exactly as
> described here. What moved is everything that belongs to the human — interest, stage, contacts,
> follow-ups — which now hangs off a `person` that owns one or more of these characters.

The same raider shows up as `Fluoroquin-Silvermoon` in a Discord post, as a Raider.IO recruitment
profile whose caption reads `disc: _remien`, and as a Guilds of WoW application under a Battle.net
tag. The ledger has to collapse those into one row, because its entire value is answering "have we
already talked to this person" before we message them a second time.

The candidate key is `region/realm-slug/character-name`, lowercased. Discord handles, Battle.net
tags and Warcraft Logs character ids are stored as *aliases* pointing at that key, never as the key
itself.

Keying on the handle instead is the tempting shortcut and it breaks in both directions. One person
advertises several characters — a main and the two alts they would happily play — and keying on the
handle silently merges three distinct offers into one. Meanwhile handles are not stable or reliably
known: Discord names change, a Raider.IO caption may hold a handle, an in-game name, a typo, or
nothing at all, and plenty of candidates surface with no handle on first contact. A key that is
sometimes absent is not a key.

Character identity has the opposite failure — the same person under two keys when they post on a
main and an alt — and that one is both detectable and cheap. When an alias matches an existing
candidate under a different character key, the pair is flagged as a suspected alt link and surfaced
in the portfolio for the operator to confirm or reject. A false merge would hide a real candidate;
a missed merge costs one duplicate row that a human resolves in a second. We prefer the recoverable
error.

Name collisions across realms are why the realm and region are part of the key rather than a column:
`Mythic-Draenor` and `Mythic-Thunderhorn` are different people, and in a cross-realm recruiting pool
that is a routine case, not an edge one.
