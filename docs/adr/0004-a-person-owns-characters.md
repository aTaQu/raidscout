# A person owns characters; a character is only a sighting

Supersedes the tracking half of [ADR-0002](0002-identity-across-venues.md). That record keyed a
*candidate* on `region/realm-slug/character-name` and treated handles as aliases pointing at it.
The key is still right and stays — it is what makes two sightings of `Fluoroquin-Silvermoon`
across two venues one row. What was wrong is what hung off it.

Everything that belongs to the human was stored on the character: whether we want them, whether
we have written to them, what they said back. So a player advertising a mage, a priest and a rogue
appeared as three rows with three independent conversations, and writing to "them" meant writing
to one of three names with no record on the other two. In a sweep of 86 characters that produced
three Suricoo cards, each inviting the same decision a third time.

So: a `person` owns one or more `candidate` rows. Interest, stage, contacts, follow-ups and the
audit trail live on the person. Sightings and the venue references stay on the character, because
that is genuinely per-character information — the mage was listed on Raider.IO, the rogue was not.

## Merging is a judgement, so only a declaration performs it

Two characters become one person only when something authoritative says so. Today that is one
thing: a Raider.IO profile declaring `main_character`, which is the player's own word about
themselves.

A shared Discord handle is *not* authoritative, however strong the hunch. Handles are reused,
mistyped, and occasionally shared between friends who raid together, and the cost of the two
mistakes is lopsided: a missed merge shows the same player twice, which is annoying, while a wrong
merge hides a real candidate behind someone else's name and we never find out. So shared handles
go to `suspectedAltLinks` and wait for a human.

`splitCharacter` undoes the grouping but not the history. The character gets a person of its own
again, while contacts and the audit trail stay with the main they were moved onto, and the stage
the merge promoted to is not rolled back. That is deliberate — after a wrong merge we cannot know
which of the pooled messages was really about which character — but it means a split is a
separation, not an undo, and the second one costs you context.

## What this costs

A migration over a file holding real recruiting history, and a rule that merging never happens by
inference. Both are accepted. The alternative — keying the person on a handle — fails exactly
where ADR-0002 said it would: a key that is sometimes absent is not a key.
