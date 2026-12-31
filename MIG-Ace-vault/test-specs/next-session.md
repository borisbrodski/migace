---
type: guide
---

# The next session

Written by the review on 31 December 2026, for the tester that takes over. The first tester left twenty-one findings that hold, scripts under `tests/field/` and tables of what it played under `test-findings/`; read its tables for T2, T4 and T6 before you play anything, and use its ground (`tests/field/ground/`) and its load program as they are or make them better. You have what it lacked: a pooler, a scaled PostgreSQL and a cluster.

The coder works at the same time, on another computer. It ignores your folders; you change nothing of the product. Pull often: what it corrects, you try again.

## The order

Work through these in order. Each is a spec; this note only says where to begin and what matters most.

1. **[T6](t6-poolers-and-proxies.md), the heart of it.** The owner asked whether two migrations can ever change a database at the same time. With PgBouncer in transaction mode, pools of 1, 2 and 20, quiet and under load: two runs and five runs at once, a hundred tries each. For every try the ledger and `pg_locks` of the server itself, not what the runs said. Then the same in session mode, where everything has to work. Then the rest of T6: a run that is killed behind a pooler and the lock it leaves, a proxy that spreads statements, a failover in the middle of a run. The guards of the script are built (M7.22); a check in the runner that refuses a pooler outright is on the coder's list (M7.30), so write down what happens today and try again when it is there.
2. **[T3](t3-rolling-upgrades-under-load.md):** rolling upgrades of the sample application in the cluster under load, in the three ways to run `start`. The numbers of a quiet system are in `test-findings/t1-quiet-system.md`; measure your own on your computers first, they are the measure for everything after.
3. **[T8](t8-searching-not-walking.md), its first two sections:** the scenario as data with its player, and the properties as code. Do this before T7, so that T7 is played through it from the start.
4. **[T7](t7-a-tree-of-releases.md):** the tree of releases, the mock application of a release, the thirty installations. This is the largest piece of work here; build the tree first and keep every release's artifacts.
5. **T8, the rest:** the search, the map of what was reached, the shrinking.
6. **[T9](t9-the-loop.md):** the loop, without an end.

T2, T4 and T5 are not finished either; their open scenarios are dimensions and values for T8, and the editor part of T5 comes back when the coder has built the plugins for IntelliJ IDEA, Eclipse and Neovim and the rules for a switched branch and for several projects (M8.3, M8.4, M8.6, M8.7). Then: every editor on the tree of T7, with a branch switched while snippets are open.

## What is with the coder, and what is corrected

- **Corrected, try again once:** a large schema's baseline, `npx migace`, the kinds of `todo` on the page, the dead session that is now named.
- **With the coder, do not test yet** (the specs M7.28 and M7.31): a repaired part of several steps that goes on at a step of its old text; an index build that gives up at a lock after five seconds; `status` that says nothing is left on an unfinished database; an administrator's view that a part takes away without a word before; test rows for a primary key that is a foreign key; the order of snippets in a split; a part left out by its `when` (the owner decided: a script decides once for a database, and an option decides again); an older script that takes a newer database back; the check on a replica that is behind; partitioned tables; the rows of a failed check; "Getting started".
- **Coming, and yours to break when it is there:** a check of the schema itself before and after every migration, against a description as JSON, with an ignore list and `migace-runner verify` (M7.29). It will be property P1 of T8 from MIG-Ace's own mouth; until then your comparison of the catalog is P1.

## Three things about findings

- One file for one cause, with the head of the template and one of the five words for its weight.
- The smallest scenario that shows it, as a file that plays, and how many of how many tries failed.
- Say what you expected and why: a page, a decision of the vault, a criterion. The best findings so far named a rule of the project that the tool broke.
