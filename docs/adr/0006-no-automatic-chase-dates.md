# Nothing books a follow-up on the operator's behalf

`plans/0002-crm-redesign.md` asked for `follow_up_at` to be defaulted whenever a contact is
logged: write to someone, get a chase date a week out, free. It was not built that way.

A chase date is a commitment to do something. One the tool invented is a commitment nobody made,
and the page then nags about it in exactly the same voice as the dates the raid leader actually
set — so the list of things you owe people fills up with things you never agreed to, and the
signal that made the page worth opening is gone. Fifteen auto-booked chases and one real one reads
the same as sixteen real ones, which is to say it reads as noise.

What the criterion was really asking for is that silence gets noticed, and that does not need a
fabricated date. `goneQuiet(asOf, days)` finds any unsettled conversation last written to more
than `days` ago with nothing booked — the same safety net, derived from what happened rather than
from a promise nobody made. `due(asOf)` then holds only dates a human chose, which is what makes
"owed an answer" worth looking at.

## What this gives up

The two are not mutually exclusive, and an earlier draft of this record wrongly said they were.
Marking a date's provenance — auto versus operator-set — would let both run, with `goneQuiet`
ignoring the auto ones. That is a real option and it was declined on the design argument above,
not on impossibility. If it is ever wanted, provenance is the way in, not a bare default.

The cost of this choice is that `follow_up_at` stays null for most conversations, so the quiet
threshold (seven days, `QUIET_DAYS`) is doing the work a per-person date would do more precisely.
A week is a guess. It is one guess in one place, rather than a guess written into every row as if
it were a decision.
