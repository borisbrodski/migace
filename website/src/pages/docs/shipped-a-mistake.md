---
layout: ../../layouts/Doc.astro
title: A release shipped a mistake
description: A part of a release fails on the rows of some installations. How to repair it so that every installation gets the right upgrade, and how the proof shows it before the repair ships.
lead: A release went out, and at one customer its upgrade stopped at a part. The proof had passed, because no row that the proof knew made the part fail. This page shows the repair from the first message to the release that carries it.
audience: developer
---

[Fixing mistakes](/docs/fixing-mistakes/) is about a part that ran everywhere and did the wrong thing. This page is about a part that **failed** somewhere.

## The mistake

Release 1.5.0 of the bookshop tells for every book how many copies 100.00 buy:

<!-- scenario divide-by-zero: the mistake -->
```yaml
migration: 20261201-0900-book-copies
uid: 01JM0000000000000000000010
doc: Every book says how many copies of it 100.00 buy.

parts:
  - add-copies:
      do: alter table book add column copies_for_100 integer
  - fill-copies:
      do: update book set copies_for_100 = 10000 / price_cents

testdata:
  - table: book
    fill: all
  - table: book
    fill: required
```

`mig test` passed. No book of the baseline costs 0, and no test row does.

Harbour Books gives away a leaflet. Its price is 0. There the upgrade to 1.5.0 stopped at `fill-copies` with `division by zero`.

## Three kinds of installation

From now on there are three kinds of database, and the repair must be right for each:

| Installation | What it is | What it gets from the release with the repair |
|---|---|---|
| **never there** | It is at a release before 1.5.0. | The corrected parts. Its upgrade is like any other. |
| **lucky** | It was upgraded to 1.5.0, and the part did not fail on its rows. | Nothing of the part: it ran, and a part that ran is never run again. |
| **broken** | The upgrade to 1.5.0 failed at the part. The parts before it ran. The application of the release before still serves. | With the application stopped, one run of the script goes on at the part that failed, with the corrected text. |

A broken installation is not upgraded while the application runs. In a project with [rolling upgrades](/docs/zero-downtime/), the first phase of the next upgrade is refused there, with a message that says what to do. The host's side of this is [An upgrade failed](/docs/host/upgrade-failed/).

## The repair

Correct the part, say why, and add a row that shows the mistake:

<!-- scenario divide-by-zero: the repair -->
```yaml
migration: 20261201-0900-book-copies
uid: 01JM0000000000000000000010
doc: Every book says how many copies of it 100.00 buy.
changed: A book with the price 0 stopped the part; such a book gets no number.

parts:
  - add-copies:
      do: alter table book add column copies_for_100 integer
  - fill-copies:
      do: update book set copies_for_100 = 10000 / price_cents where price_cents > 0

testdata-before:
  - table: book
    fill: all
    row: { title: 'A free leaflet', price_cents: 0 }

testdata:
  - table: book
    fill: all
  - table: book
    fill: required
```

- **`changed`** is required for an edit of a released part. Its text is for the people who run the script: they read it in the output.
- **The row with the price 0** is the mistake as a test. From now on the proof has such a book before the snippet runs.

## What the proof does with it

`mig test` sees that a released part has another text now. It then upgrades one more database, without being asked: a database on which the release failed at that part.

<!-- scenario divide-by-zero: the proof of the repair -->
```text
broken     broken at 20261201-0900-book-copies, part fill-… ok
  broken at 20261201-0900-book-copies, part fill-copies: the release 1.5.0 on baseline 1.0.0
broken     migrated: 1 snippet, 1 part                      ok
broken     test data: no rows                               ok
broken     compared: A = B                                  ok
broken     run again: nothing left to do                    ok
```

How that database is made:

1. The baseline is loaded, and the snippets run as release 1.5.0 shipped them. The release files keep them.
2. The part fails at its first statement, whatever the rows are. The parts before it have run, and the ledger holds the failed try. A part of several steps gets one such database for each step: see [A part of several steps](#a-part-of-several-steps).
3. The script of the working tree runs in full. The result is compared with `schema/`, and the script runs a second time.

A repair that works on a new database and not on a broken one fails here. The usual case: the repair also edits a part **before** the one that failed. On a broken database that part ran with its old text and does not run again, so the corrected part behind it finds something else than it expects.

The proof makes this upgrade for a part with another text, for a part that is retired, for a part whose `expect-rows`, `batch` or checks changed, for the part that follows a part which you added to the snippet, and for every part of the snippet behind one of these.

## What each installation prints

On a lucky installation the script says that the part stays as it ran, and why it was changed:

<!-- scenario divide-by-zero: lucky -->
```text
20261201-0900-book-copies, part fill-copies: already done, in another version than this script has (ran v1:2060bd1b…, now v1:a362900f…), and not run again. Changed: A book with the price 0 stopped the part; such a book gets no number.
```

On the broken installation, a run with the application stopped goes on where the upgrade failed:

<!-- scenario divide-by-zero: broken -->
```text
20261201-0900-book-copies, part add-copies: already done
20261201-0900-book-copies, part fill-copies: done
```

## A part of several steps

Some parts are more than one statement in the database, so that no statement holds a strong lock for long. A foreign key and a check are added without a look at the rows and validated in a second step. `column-set-not-null` has four steps. In a project with rolling upgrades, a unique constraint, a primary key and the rename of a column have several.

Such a part rarely fails at its first step. It fails where it looks at the rows, and its first step is done then: the constraint stands, not validated.

**A step that fails takes away what the steps before it made,** the last one first, and the run says so in one line:

```text
20261201-0900-book-last-review, part last-review-fk: what its steps before had made is taken away again. The part starts at its first step when it runs again.
```

So the database has nothing of the part, and the next run starts it at its first step, with the text of the release or with a repaired one:

<!-- scenario foreign-key-wrong-table: broken -->
```text
20261201-0900-book-last-review, part last-review-fk: done
```

In that scenario the foreign key named the table of the books in place of the table of the reviews. Its first step added the constraint, and its validation failed on a book with a review. The failed run dropped the constraint that was never validated. The repair names the right table; its run adds the constraint and validates it.

This does not hold for a step of the finish phase of a rolling upgrade: the new version of the application already uses what the start phase made, so a step that fails there leaves everything, and the next run goes on at that step.

**Where the things of the first steps are still there, a changed text takes them away first.** That is so in a database in which a version of MIG-Ace before this rule ran the part, where the run said that it could not take something away, such as a new column that a view of somebody reads, and where the session ended in the middle. A run with another text of the part starts it at its first step, takes away what the steps of the old text left, and says so in one line:

```text
20261201-0900-book-last-review, part last-review-fk: starts again at its first step: it stopped before its end in another version than this script has (ran v1:…, now v1:…)
```

What a repair of such a part has to look like:

- **Keep the names.** The run takes away what the old text left by the names that the part has now: the constraint, the index, the new column of a rename. A thing that the old text made under another name stays where it is. If you must change a name, take the old thing away yourself, in a part before, with a `when` that asks whether it is there.
- **A part with the same text goes on where it stopped** in such a database. Only another text starts again there.
- **A lucky installation is not reached.** There the part ran to its end with the old text and is done. If what it built is wrong, a new part makes it right there, behind the edited one, and does nothing where the edited part did the work.
- **A native part is yours.** A part of your own SQL is one statement, and nothing of it is left when it fails. Where you spread a change over several native parts, each of them is a part of its own and goes on as every part does.

The proof plays the installation that is broken at each step, with what the steps before it made still in place, which is the harder case. For the second step, the first one ran with the text of the release:

<!-- scenario foreign-key-wrong-table: the proof of the repair -->
```text
broken     broken at 20261201-0900-book-last-review, part … ok
  broken at 20261201-0900-book-last-review, part last-review-fk, step 2 of 2: the release 1.5.0 on baseline 1.0.0
broken     migrated: 1 snippet, 2 parts                     ok
broken     test data: no rows                               ok
broken     compared: A = B                                  ok
broken     run again: nothing left to do                    ok
```

A repair that leaves something of the old text behind fails there, and the comparison names it, such as `unexpected  check constraint orders.ck_orders_total` for a constraint that the repair gave another name.

What a run takes away when a step fails, and when a part starts again with another text:

| The part | What goes, where the old text had made it |
|---|---|
| `constraint-add-foreign-key`, `constraint-add-check` | the constraint of that name |
| `column-set-not-null` | the check constraint that stands for the rule on the way |
| In a project with rolling upgrades: `alter table … add constraint … unique`, `add column … unique` | the constraint, its index, and the new column |
| In a project with rolling upgrades: a primary key | the key, its index, and the check constraint that stands for it on the way |
| In a project with rolling upgrades: `column-rename` | the trigger and its function, and the new column with everything that was built on it. The values are those of the old column |
| `column-rename` with `new-column`, without rolling upgrades | the column gets its old name again |
| A part with `batch` | nothing: it starts at the first row again |

## Kinds of repair

| The repair | When | What to watch |
|---|---|---|
| **Edit the part,** with `changed`. | The statement was wrong for some rows, and the corrected statement is right for all. | A lucky installation keeps what the old text did. If that is wrong too, repair those rows in a new snippet. |
| **Retire the part and add a new one** that does it right. | The part should not run in its old form anywhere, and the new one needs another name in the records. | Give the new part a `when` that is false where the old part did the work. |
| **A new snippet that repairs the rows first,** then the edited part. | The rows of some installations must change before the part can run. | The new snippet needs a name that sorts before the snippet with the mistake, and a `when` that is true only where the mistake can happen. |
| **Repair it two releases later.** | The mistake was found late, and a release in between knows nothing of it. | Nothing more: the script of the newest release holds every snippet, and the proof starts at the newest release. |

### A condition must be false again after the run

A part under `when` is asked at every run. So a condition that is false at first and true after the snippets ran makes the part run at the **second** run, and the proof says `the second run did something`.

This condition is wrong for a snippet that fills the rows which a mandatory rule failed on:

```yaml
when: column book.price_class exists
```

On a database that was never at the release, the column does not exist when the snippet comes, and exists afterwards. This one is true only between the part that adds the column and the part that makes it mandatory, which is where the mistake happens:

```yaml
when: column book.price_class is nullable
```

## Where the rows go

Rows that show the mistake belong to the repair:

- to `testdata-before` or `testdata` of the snippet whose part you changed, or
- to the test data of the new snippet that repairs the rows.

They do **not** go into the baseline, and not into an older snippet. A database with such rows was never at the release: its upgrade failed. If the baseline has them, the proof cannot build the state of that release any more. It then says so, in one of two ways:

- **You repaired the part that fails.** The walk from that release is not made, a note says why, and the upgrade of the broken database stands in for it.
- **The part is as it was shipped.** The walk fails. The message says that the state of the release cannot be built and where such rows belong.

## From the other side

What the person who runs the database sees, and what they do: [An upgrade failed](/docs/host/upgrade-failed/).
