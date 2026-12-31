---
type: guide
---

# The next session

Written by the review on 31 December 2026, for the tester that took over, and added to at noon after its first round. The first tester left twenty-one findings that hold, scripts under `tests/field/` and tables of what it played under `test-findings/`; read its tables for T2, T4 and T6 before you play anything, and use its ground (`tests/field/ground/`) and its load program as they are or make them better. You have what it lacked: a pooler, a scaled PostgreSQL and a cluster.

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

## After your first round

Written by the review at noon of 31 December; the [journal](../journal/2026-12-31-the-third-test-round.md) says where each of your twenty-eight findings went. Every one that the review could check holds as written, and the two it played again gave your numbers. Go on as you did. Five things:

- **A sixth word for the weight:** *stops a developer*, for a finding like the first baseline at an enum.
- **The first baseline at an enum is the model of a kind to look for:** the first hour of a new user with a real Hibernate project. Play it with entities as people write them: enums, `@Embedded`, `@ElementCollection`, inheritance in its three forms, `@Version`, `@Lob`, a composite key, `@ManyToMany`, sequences and identity columns, names that need quotes, a schema that is not `public`. From `generateSchema` to the first release and the first upgrade, by the pages alone.
- **T7 in the cluster is still open,** and so is the mock application of a release that is generated from its `schema/`: until now the tree was played with hosts and the load of T3. The clients of the old and of the new release on the very columns that change, at the same time, are the heart of T7.
- **Where a decision of the vault stands behind what you see,** say so in the finding, as you did; the longer `varchar` is such a case (question 113), and it went back to the owner with your argument.
- **What the review cannot check is yours alone:** everything behind a pooler and in the cluster. For those findings the smallest scenario and the numbers matter most, because the coder builds its test from them.

## After the early afternoon of 31 December

Your fifteen findings of the early afternoon are in the specs M7.35, M7.32 and M7.29; the [journal](../journal/2026-12-31-the-fourth-batch-and-the-format.md) says where each went. Two of them changed what the review itself had written: the way for a changed type that M7.34 was to print loses values, as you showed, and the text of a check after a dump is now part of the format of M7.29. The split is the first play in which a written value was lost. More of that kind is worth more than anything else you can find: **a part of an author, proven by `mig test`, after which a value that one of the two versions wrote is not where the other one looks.** Play every construct and every page that moves or converts values with both versions writing between the phases, and count afterwards.

## What is with the coder, and what is corrected

- **Corrected, try again once, from the scenario of the finding:** an older script on a newer database, and the check on a replica (M7.31); a repaired part of several steps, an index build at a lock, `status` on an unfinished database (M7.28, part one, which you tried already); an administrator's view that a part takes away, test rows for a key that is a foreign key, a split and a join with `mig make`, and a part left out by its `when` (M7.28, parts two to four). The last two are new since your round.
- **With the coder, do not test again until the status says `corrected`:** every finding of your round (the specs M7.32, M7.33 and M7.34), and of before: partitioned tables, the rows of a failed check, "Getting started", the dropped index, the trigger of the bookshop, the interruptions through the relay.
- **With the owner:** how long a try for a table and its pause last (175; your cluster play is the measurement), Decided on the evening of 31 December: a changed type is a rename with a conversion in both directions (177, spec M7.36), and a change that lets a database hold more, such as a longer `varchar`, has three ways, at once, after `finish`, after the HA baseline, with a guard of MIG-Ace and a call for the application (176, spec M7.37); both are yours to break when they are built. Decided before: the runner refuses a pooler by the sign, for `status` and a dry run too (173).
- **Coming, and yours to break when it is there:** a check of the schema itself before and after every migration, against a description as JSON, with an ignore list and `migace-runner verify` (M7.29). It will be property P1 of T8 from MIG-Ace's own mouth; until then your comparison of the catalog is P1. And the plugins for IntelliJ IDEA, Eclipse and Neovim with the rules for a switched branch and several projects (M8.3, M8.4, M8.6, M8.7): then every editor on the tree of T7.

## Three things about findings

- One file for one cause, with the head of the template and one of the five words for its weight.
- The smallest scenario that shows it, as a file that plays, and how many of how many tries failed.
- Say what you expected and why: a page, a decision of the vault, a criterion. The best findings so far named a rule of the project that the tool broke.
