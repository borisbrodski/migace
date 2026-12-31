---
type: journal
date: 2026-12-31
---

# M7.32 The proof of a new reference

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-19 to AC-22. The note before this one: [A rename in two phases keeps what hangs on the column](2026-12-31-m7-32-what-hangs-on-a-renamed-column.md). **AC-19 to AC-22 are built.**

## AC-19 A constraint that the older release cannot break is no finding

The rule `new-constraint` of the proof of a rolling upgrade looked at the table and not at the columns. It looks at the columns now (`breaksIt` in `core/src/schema/still-works.ts`).

**"Never written" has one meaning:** every column of the constraint is one that the older release does not have, that may be empty, and that gets no value from the database: no default, no identity, not computed. The rows of the older release have such columns empty. Then:

- **A foreign key passes.**
- **A unique constraint or a unique index passes,** unless it treats empty values as equal (`nulls not distinct`), where the second row of the older release would break it; the finding then says so. A partial unique index and an index on an expression keep the finding: what they compute from is not known in the comparison.
- **A check passes when it holds for a row in which these columns are empty.** Only the database knows the value of an expression, so the proof asks it: `checksToAsk` names the checks that qualify, and `checksThatHoldWhenEmpty` in `databases/postgresql/src/proof.ts` asks, for each, whether the expression is anything but false for a row of empty values, which is how PostgreSQL lets a row in. Where it does not hold, the finding stays, with that reason.

A column with a default keeps the finding, as the spec says. The other side of the comparison, the new version on the database between the phases, is as before.

**Two facts that the model of a schema did not have, and the reader gives now:** the columns that a check names (`CheckConstraint.columns`), and whether a unique constraint or index treats empty values as equal (`nullsNotDistinct`). PostgreSQL knows the second since version 15; the reader asks for it by its name in the row of the catalog, so that an older server gets the same question.

**The scenario of the finding** is a test of the slow stage: a new table, a new column of `book` that may be empty, the foreign key and an index, as four parts of the phase `start`, with test rows for both tables. The walk from the release before passes without an edit.

**What followed from the new fact of a check:** `mig make` compares a check of before with one of after, and a renamed column has another name in the columns of its check. Eleven round trips of `mig make` with a renamed column failed until the rename of the model renamed it there too, in `mig make` and in the comparison of a rolling upgrade.

Tests: nine in `core/test/still-works.test.ts`, one in the reader, two for the question to the database, three in `cli/test/ha-bookshop.slow.test.ts`. Deliberate breaks: `tools/break-series/breaks/m7-32-a-constraint-that-cannot-be-broken.json`, fifteen, all noticed; one needed a test more, a column that the older release has and that may be empty.

## AC-22 The scenario, which came first

`cli/test/new-reference.slow.test.ts` is the life of one table in a copy of the bookshop with rolling upgrades: `book.supplier_id` with a new table `supplier`, as `mig make` writes it; a release; a rename of a column of `book`; a release, and one more that changes nothing; then a second reference, `book.publisher_id`. After each change `mig test` must pass without an edit, with the walks from every release before.

It was written before AC-20 and showed where the proof stood: the first reference and the rename were proven, and at the second reference three of four walks failed, each in the test row of a snippet that was released and that nobody may touch: `The table publisher has no row for the column publisher_id of book. Add a row for it first.` That is the finding of the tester, played.

With AC-20 it passes. The release that changes nothing has the script of the one before, so one walk is the walk from both.

## AC-20 A generated row keeps the rules of `schema/`

Between the two phases a walk writes the test rows of the later snippets as the new version writes them. Three things changed there (`rowWriter` in `databases/postgresql/src/test-rows.ts`, with `schema/` as its fourth argument; `writtenByTheNewVersion` in `cli/src/ha-proof.ts`):

- **A foreign key of `schema/` counts from the start,** also where the database gets it in the phase `finish`: a generated value for its column is a row of the referenced table, not a number that the key would refuse later.
- **A referenced table without a row gets one first,** the smallest row that it takes. A ring of such tables has an end: a table that is being made for is not made for again.
- **`fill: all` means the columns of the snippet.** A column that a later snippet adds is left empty in the row of an earlier snippet where it may be empty, as a row was that the application wrote before that snippet. The run with test data reads the schema after every snippet anyway, so it says which columns each snippet had (`TestDataResult.columns`), and the proof keeps that from its first upgrade. A column that takes no empty value gets a value in every row; that is the case of a column with a new name.

**Only a walk does this.** A row of the author's own snippet, in the upgrade of a baseline, is written as before: a table without a row to refer to is refused, with the words that tell the author to add one. There the author can.

## AC-21 The message of a row that the proof made

A statement of a walk that adds a rule can fail at a test row, and PostgreSQL names neither the row nor where it came from. The proof knows every row it wrote: the entry, the snippet, the table, and the columns whose values no entry gave (`WrittenRow`; `generatedIn` of the writer). Below a part of a walk that failed in a table into which the walk wrote rows, the report says (`testRowsBehind` in `cli/src/test-rows-behind.ts`):

```text
This proof wrote test rows into book and supplier, and the statement failed at a row of them: it is about a test row, not about the rows of an installation.
  20261206-0906-book, the test row at migrations/20261206-0906-book.migql.yaml:20; generated by MIG-Ace: id, title, supplier_id
20261206-0906-book, part add-key is where the database noticed it, not what caused it. Look at the values of these rows first.
```

The first five rows are named and the rest counted. A table counts where the statement or the message names it as a word.

**What is not played as a whole command:** since AC-20 a walk no longer makes a row that a later rule refuses, and a row whose given value breaks a rule is refused where the baseline is upgraded, with the entry named. So no project at hand fails a walk at its own test row. The words are tested as a function, with the failure and the rows as a walk has them, and the rows by the test of the writer.

**The finding of the tester itself is a second test of the same file:** the foreign key as a part of the phase `finish`, and the test rows of the snippet. A walk wrote the row of `book` between the phases with a made-up number, and the phase `finish` failed at it. Now the row refers to a row of `supplier`, and the walk passes. A break showed that the scenario of three changes alone did not need `schema/` in the walk any more, once a later column is left empty; this test does.

Tests: four of the writer of rows, three of the run with test data, four of the columns of a walk's row, four of the words, and the two scenarios. Deliberate breaks: `tools/break-series/breaks/m7-32-the-rows-of-a-walk.json`, seventeen, all noticed; two needed a test more, and one condition that no test could reach was taken out: a key of `schema/` whose column the table lacks is never asked for.

