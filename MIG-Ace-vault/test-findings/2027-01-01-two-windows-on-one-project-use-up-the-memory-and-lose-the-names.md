---
type: finding
date: 2027-01-01
commit: ca5d9bf
spec: T13
severity: stops a developer
status: in a spec
---

# Work in two windows on one project: a language server grows from 700 MB to over 2 GB and stops checking names until the editor is started again

## What I did

Two language servers, `mig ls --stdio`, on one copy of the bookshop, as two windows of an editor have them, or two editors. In both, in any order: open a snippet, type in it with completion, switch the branch to one with a column more and back. Beside it `mig compile` now and then. 30 ms between two keys and up to half a second between two steps, so this is a busy day in a few minutes.

## What I expected, and why

*Editor support*: "The PostgreSQL in memory needs about 600 MB, whatever the size of the schema."

## What I saw

| | Memory | Names |
|---|---|---|
| Two windows, work in both, three orders of work | one reached about 2,060 MB after 2.2 to 2.8 minutes, in all three | **switched off in all three** |
| Two windows, work in one, the other only open | 1,043 MB and 599 MB at most | fine |
| Two projects with one window each, the same work at the same time | 977 MB and 799 MB at most, about 750 MB most of the time | fine |
| Two windows, work in both, typing and saving and no branch | 1,594 MB after 3.5 minutes | fine until then |

About 110 to 170 steps of work in each play, 395 in the last one. The window says it once:

```text
MIG-Ace does not check the names of tables and columns: the language server uses more than 2048 MB of memory,
the limit of editor.schema-state-memory. Names are not checked until the editor is started again.
```

From then on a wrong column is not found. The message names the limit, so a reader raises it or looks for a schema that is too large. The reason is the second window.

It does not come back by itself: behind the message the memory stayed at 1,740 MB in the play that went on longest.

In one of the plays the other window said, half a minute before:

```text
MIG-Ace could not work out the names of …/20260907-1000-customer-email.migql.yaml:
Error: ENOENT: no such file or directory, stat '…/.migace/state/4d346c47b508f4f2e0342419497e9f6b.state'
```

## How often

Three of three with work in both windows, none of eight plays with one window. A limit of the JavaScript heap (`--max-old-space-size=900`) changes nothing: what grows is outside of it. How long it takes at the pace of a person I do not know; the number of steps counts, it seems, and not the minutes.

## What I think the cause is

Both windows keep their states in `.migace/state/`. One takes away a state file that the other is about to use, which is what the second message says. The other then builds the state again, with a new PostgreSQL in memory, and it looks as if the one before is not given back at once. I have not proven this; the plays show only that it takes two that share the folder.

## The scenario as data

`MIG=<mig.mjs> PROJECT=<examples/bookshop> SHOW=1 MINUTES=3.5 WINDOWS=2 KINDS=branch,command,type,open SEED=1 node tests/field/editors/hour.mjs`, with `SEED` 2 and 3 for the others, `IDLE=1` for the window that is only open, `WINDOWS=1` for one. It needs 4 GB.
