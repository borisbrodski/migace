---
type: finding
date: 2027-01-02
commit: 6dca18f0 (with the correction dc83d951)
spec: T10, a retry with more around it
severity: misleads
status: corrected
---

# A trigger that a run takes away for a part: it is gone after a stop, the host's switch on it is lost, and the dry run says that the run would stop

## What I did

Since dc83d951 a run takes a trigger of `schema/` that names a column away before the part that changes the column, and creates it again at its end. That works ([the finding](2027-01-02-column-that-a-trigger-names-cannot-go-and-no-way-is-left.md) is right now). I played what can happen around it. `keep_price`, `after update of price`, writes the history of a price, and the release makes `price` a `bigint`. No rolling upgrades, PostgreSQL 18, the runner.

## What I saw

**1. The dry run and `status` say the opposite of what the run does.** Every time:

```text
A run would stop: 20280101-0900-change, part wider: would stop: the trigger keep_price of the table book names the column book.price, and
PostgreSQL does not let a column go or change its type while it does. Take it away for the upgrade and bring it back afterwards, or change it
so that it names the column no more.
```

The run then does not stop, and does it all by itself. A host who follows the advice drops a trigger of the product by hand, for nothing. For a trigger of the host's own the same words are right, and the run does stop there.

**2. After a stop the trigger is gone, and nothing says so.** A later part of the same release fails at the rows of this customer:

| | |
|---|---|
| The run says before | "It goes for a time, and the one of schema/ is created again **at the end of the run**" |
| The run says at the stop | the failed part, and "Nothing after the failed part was run". Nothing about the trigger |
| Triggers on `book` | none |
| A new price | goes, and **writes no history** |
| `check` of 1.0.0 | 1 |
| After the repair and a second run | the trigger is back, and the history goes on |

`check` keeps a Java application with MIG-Ace from starting. Anything else that writes, such as an import, a colleague with `psql`, or an application without the check, writes without the trigger. A view that is away makes an error that everybody sees; a trigger that is away makes none. Where the trigger keeps a rule or a history, the gap is found much later.

**3. What the host set on the trigger is lost without a word.**

| Before the run | After it |
|---|---|
| `alter table book disable trigger keep_price` | on, and writes history again |
| `enable always trigger keep_price` | ordinary: it no longer fires for rows that arrive by replication |
| `comment on trigger …` | no comment |

## What I expected, and why

1. The dry run says what the run does: "the trigger keep_price would go for a time and come back".
2. One line at the stop: "the trigger keep_price on book is away until a run ends well". Or the trigger comes back with the part that needed it away, where the definition in `schema/` still fits.
3. The state in `pg_trigger.tgenabled` is put back, or the run names what it did not put back. For a view the log keeps the owner, the comment and the permissions.

## How often

Every time, one play each.

## What is left for a host

For the second: after a stop, repair the rows and run again soon, and let nobody write until then. For the third: look at `select tgname, tgenabled from pg_trigger where not tgisinternal` before and after an upgrade.

## The scenario as data

`MIG= RUNNER= node tests/field/make/trigger-goes-and-comes-back.mjs`

**Tried again on 34be1366, 2027-01-02:** right in all three points.

1. The dry run says that the trigger "would go for a time, and the one of schema/ would be created again at the end of the run". For a trigger of the host's own it still says "would stop", and the run does.
2. A run that stops says at its end: "Away until a run ends well: the trigger keep_price on book … Until then nothing fires in its place", by the runner and by `psql`.
3. Off, always and for a replica alone are as the host had them, 15 of 15: a run that goes, one stop, two stops, a stop by `psql`, and a release that changes the trigger as well. The product of before, 9e1d2102, lost all 15. A comment of the host is lost as before; the journal says that it is what `schema/` says, as for every object.

Two small rests. **A second run that stops at the same part no longer says that the trigger is away,** though it is; `status` has "trigger keep_price on book: would be created". And a trigger that is replaced without being taken away loses what the host set: [a finding of its own](2027-01-02-trigger-that-a-release-replaces-comes-back-switched-on.md).
