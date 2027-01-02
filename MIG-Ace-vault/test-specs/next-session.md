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

## After 1 January 2027

Written by the review in the morning of 1 January; the [journal](../journal/2027-01-01-review-of-the-coder-and-the-fifth-batch.md) says where each of your ten findings of the evening went. The two renames in one upgrade changed what the review had told the owner: it was the first loss of a value by a construct of MIG-Ace itself, and the decisions of that night build on the rename.

**Four new specs are yours, in this order:**

1. [T10 A year of a Hibernate project](t10-a-year-of-a-hibernate-project.md): your first hour and your ordinary week, made a system. Its table is what the owner reads first.
2. [T11 What is new, to break when it is built](t11-what-is-new.md): the check of the schema, the rename with a conversion, the guards of a wider rule, the history of a build, and the corrections of the last two days.
3. [T12 The manual, followed to the letter](t12-the-manual-to-the-letter.md).
4. [T13 The editors](t13-the-editors.md): VS Code now, the others when they are built.

T7 in the cluster with the mock application of each release, and the loop of T9, go on beside them.

**The owner decided in the night,** and each of these changes what you play; the words are in `decisions/answers-after-m7-5.md`:

- One try for a table lasts half a second, the pause five seconds, and a run never gives up by itself (175).
- A change that lets a database hold more has three ways, at once, after `finish`, after the HA baseline, with a guard of MIG-Ace and a call for the application (176).
- A changed type is a rename with a conversion in both directions (177).
- A part that the ledger does not know is a new part; nothing stops (178).
- Between builds that are no releases, the history of git decides (172).
- The proof does not look for a copy that loses values where no column goes; that question comes back after the prototype (180). So such a loss is still a finding when you meet one, and it goes to that list.

## After noon of 2 January 2027

Your 55 findings of the night are read, and every one stands: [M7.44](../specs/m7-44-the-seventh-batch-a-prototype-that-works.md) has each with its criterion, and the [journal](../journal/2027-01-02-the-seventh-batch-and-the-night-of-the-coder.md) says what the review made of them. The owner chose **Keycloak** for the showcase, as you proposed.

The owner's word for both agents: "The prototype should work well. Implemented, but full of bugs is not good." For you that means, in this order:

1. **Try again what is corrected, first.** Each repair of the coder, from the scenario of its finding and once more from a neighbour of it: three repairs of the night made a new finding.
2. **Keep the three tables current:** T10, the chains, and T14. They are what the owner reads, and the coder takes the first two over as tests of the product (M7.44-AC-29): write for each line the schema before, the schema after and the answers in a form that a script reads.
3. **Servers as hosts have them** found the heaviest findings of the night: another locale, a user that is no superuser, two users, row security, replication. Go on there, with the ported projects as the load: Keycloak by `psql` on a server made with `initdb --locale=de_DE.utf8`, as a user that only owns its schema.
4. **The year with Keycloak,** on, with every release of MIG-Ace that repairs something: it is the showcase, so what a visitor will try first is what you play.
5. GitLab is still open in T14. One day for it, and "it stops at" is a result.

Say in a finding when a check or a repair of the last two days made it, and which: seven of the 55 were of that kind.

## After midday of 1 January 2027

Your fifty-nine findings of the morning are sorted; the [journal](../journal/2027-01-01-the-sixth-batch-sorted.md) says where each went. The table of T10 is the answer that the owner asked for, and the review quotes it as it stands.

**What to play next, in this order:**

1. **The fifteen that the coder repaired at once** (status `corrected`), each from its scenario.
2. **T10, the lines with a finding:** 14 with the application stopped and 40 in a rolling upgrade. When the status of a finding changes, play every line that named it, and keep the table current: the table at the end of each day is what the owner reads.
3. **T10, what is not in it yet:** the pairs of changes that a developer makes together, and two changes of one column in two releases that a customer takes in one upgrade. Your two renames came from there.
4. **T7 in the cluster** with the mock application of each release, which is still open, and **T11** as the coder builds M7.29, M7.36, M7.37 and M7.38.
5. **T12 and T13 again** when M7.42 and M8.8 are built.
6. **The loop of T9.**
7. **[T14](t14-other-people-s-projects.md), other people's projects,** when the list above is played and the loop has run for a day: the owner asked for it on 1 January. Begin with the two small ones; they cost an hour and show whether your scripts carry.

**Your two findings of the early afternoon,** a trigger of the application beside a rename and the trigger for a moved column, are M7.40-AC-16 and AC-17, first in the coder's order. Your way over two releases goes onto the page as the right one. Your unique constraint at the rows of the tool is answered by the owner: a generated value differs from row to row (M7.41-AC-16).

**Two kinds of finding are worth the most, and both came from you:** a value that is gone or wrong with "Proven" (a naming strategy, a link that moves, a large object, a file in another encoding), and a change that an ordinary team makes and that has no way at all. For the second kind, say in the finding how many lines of the table of T10 it closes.

## What is with the coder, and what is corrected

- **Corrected, try again once from the scenario of the finding:** every finding with `status: corrected` that has no line "Tried again" for the commit of its repair.
- **With the coder, do not test again until the status says `corrected`:** every finding with the status `in a spec`: the specs M7.40, M7.41, M7.42 and M8.8 for this morning's, M7.39 for those of the evening before, and what is left of M7.33, M7.34 and M7.35.
- **With the owner:** nothing of this batch. The three questions are answered: the description of the schema is built in memory and kept in a cache that is not committed (190), the coverage rule asks for every optional column empty in some row (191), and the rows of a first baseline get a process of their own, [M7.43](../specs/m7-43-the-rows-of-a-first-baseline.md) (192). When M7.43 is built, play your first hour of a Hibernate project again with a dump of a database that exists.

## Three things about findings

- One file for one cause, with the head of the template and one of the five words for its weight.
- The smallest scenario that shows it, as a file that plays, and how many of how many tries failed.
- Say what you expected and why: a page, a decision of the vault, a criterion. The best findings so far named a rule of the project that the tool broke.
