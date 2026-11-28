# Interest and stage are two axes, not one state

The first ledger kept one `state` column: `seen`, `shortlisted`, `tentative`, `contacted`,
`replied`, `trial`, `joined`, `passed`, `declined`. It reads like a pipeline and it is not one,
because those values answer three unrelated questions — what we think of them, what has happened
between us, and who ended it.

The consequence was data loss in ordinary use. Shortlisting someone set `state='shortlisted'`;
logging the message we then sent them set `state='contacted'` and erased the shortlist. The two
facts were both true and the column could hold only one, so the useful one went. Worse, it went
silently: nothing in the ledger said a decision had been overwritten.

So the single column splits in two:

- **interest** — our verdict: `none`, `shortlisted`, `tentative`, `passed`. Ours to set, and it
  changes only when we change our mind.
- **stage** — what has happened: `seen`, `contacted`, `replied`, `trial`, `joined`, `declined`.
  It moves when something happens, and `recordContact` moves it without touching interest.

`passed` and `declined` land on different axes deliberately, though both mean "not happening".
Passing is our opinion, so it is an interest; declining is something they did, so it is a stage.
The distinction matters next tier, when the people who turned *us* down over timing are worth
asking again and the ones we rejected are not — and a single "no" column loses exactly that.

Today nothing displays the difference: `inFlight()` drops `interest = 'passed'` outright, so the
pipeline page shows only the people who declined. The column is kept because the answer is
unrecoverable once merged, not because anything reads it yet.

## Why not event sourcing

The honest version of this is an append-only event log with state derived from it, and for perhaps
120 people and a dozen live conversations that buys elegance nobody will feel while complicating
every read. Instead the two columns are the state, and `state_change` records every move
(`field`, `from`, `to`, `why`) alongside them. It is an audit trail, not a source of truth: if the
two ever disagree, the columns win.
