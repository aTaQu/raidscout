# Backfilling Raider.IO threads

The ledger cannot see conversations that happened before it existed. Officers had been messaging
Raider.IO matches by hand for weeks, so without this import the first sweep would cheerfully offer
a place to people already mid-conversation. Run it once; it is safe to re-run.

## 1. Capture (manual, in your own browser)

Collection is operator-initiated by design — see [ADR-0001](adr/0001-sourcing-is-human-triggered.md).
Sign in at raiderio.com, open **Messages**, then paste this into the browser console. It reads the
thread index, pulls each recruitment thread's detail, keeps only the fields the importer needs, and
downloads the result.

```js
const list = await (await fetch('/api/messages/list')).json();
const ids = list.threads.filter(t => t.type === 'recruitment').map(t => t.id);
const out = [];
for (const id of ids) {
  const d = await (await fetch('/api/threads/list?id=' + id)).json();
  const cp = d.participantProfiles?.character_profile ?? null;
  out.push({
    thread: { id: d.thread.id, subject: d.thread.subject, type: d.thread.type, closed_at: d.thread.closed_at ?? null },
    recipients: (d.recipients ?? []).map(r => ({ entityType: r.entityType, id: r.id, name: r.name, yourself: r.yourself === true })),
    posts: (d.posts ?? []).map(p => ({ author: p.author, published_at: p.published_at, deleted_at: p.deleted_at ?? null })),
    participantProfiles: { character_profile: cp ? { name: cp.name, realm: { slug: cp.realm.slug, name: cp.realm.name }, region: { slug: cp.region.slug } } : null },
  });
  await new Promise(r => setTimeout(r, 80));
}
const a = document.createElement('a');
a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
a.download = 'raiderio-threads.json';
a.click();
```

Move the download to `data/raiderio-threads.json`. That directory is gitignored: the capture holds
other people's names and realms and must not be committed.

Message content is deliberately **not** captured. The importer never needs it, and leaving it out
keeps the file to the minimum personal data that does the job.

## 2. Import

```bash
npm run backfill:raiderio -- data/raiderio-threads.json --us ataq,charcains
```

`--us` is the list of **officer** post-author names, and it is required rather than inferred. Get
it wrong in one direction and your own outreach reads as a reply; get it wrong in the other and a
genuine reply is missed. The command refuses to run without it.

### Finding the officer names

Raider.IO lets people post under a **Vanity Alias**, so a post author does not have to match the
account name on the thread. The reliable tell is volume across threads: an author who appears in
many different conversations and never matches the thread's counterpart is an officer. This finds
them:

```js
// after the capture above, with `out` still in scope
const tally = {};
for (const t of out) {
  const other = t.recipients.find(r => r.entityType === 'user' && !r.yourself);
  for (const p of t.posts) {
    tally[p.author] ??= { posts: 0, isCounterpart: 0 };
    tally[p.author].posts++;
    if (other && p.author.toLowerCase() === other.name.toLowerCase()) tally[p.author].isCounterpart++;
  }
}
console.table(tally);
```

## 3. Read the output

The import prints two lists that need a human:

- **Not opened by a recognised officer.** Either someone applied to the guild and the thread reads
  as inbound, or an officer posted under an alias not in `--us`. Worth a glance: an unanswered
  inbound application is a candidate nobody followed up.
- **Could not be keyed to a character.** The thread has no character profile attached — usually the
  recruitment profile expired. These people *have* been contacted but cannot be stored, because a
  candidate without a character has no key (ADR-0002). They are named so you can check them by
  hand. This is the import's known gap, and the thread-check gate is what covers it: nothing is
  drafted until a human has looked at the venue inbox anyway.

## What it writes

For each keyable thread: a sighting on `raiderio`, an existing-thread contact dated from the
thread's first post, the counterpart's Raider.IO account id as an alias, and state `replied` where
anyone outside `--us` posted. Every imported candidate is therefore excluded from both
`readyForOutreach()` and `awaitingThreadCheck()`.
