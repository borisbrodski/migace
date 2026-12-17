---
type: journal
date: 2026-12-17
milestones: [M6.1, M6.2, M6.3]
---

# Review of `mig make` (M6.1, M6.2, and the start of M6.3)

The owner asked for a review of the last specs: programming of a high standard, robust tests, ready for the next specs. The review found that `mig make` wrote snippets that failed or left differences for many ordinary changes. The tests had not seen it. This note says why, what was found, and what changed.

## Why the tests had not seen it

- **The models of the unit tests were written by hand.** They did not always match what the reader gives. The check of a domain was `CHECK ((VALUE > 0))` in the test and is `(VALUE > 0)` from the reader, so `create domain` was written without the word `check`.
- **Only eight changes ran on a database**, those of the page Generated snippets. Every other kind was only compiled, never run.

## The round-trip test

`cli/test/make/round-trip.ts` does what `mig make` and `mig test` do, on real schemas, in about 100 ms per case:

1. It installs the schema *after* with the script and reads A.
2. It installs the schema *before* with the script, gives every table the rows of a new baseline, and reads B.
3. It writes the snippets for the changes, compiles them, and runs their script on B with their test data.
4. It compares the result with A, and reports what the coverage rule misses.

`cli/test/make/round-trip.test.ts` has 47 cases on a small bookshop. Each runs with one snippet per table and with one snippet for all. Each runs again with nobody to answer: then the snippets must load, and only their `todo` parts may stop the script. A new kind of change gets a case there first.

## What was found and corrected

| Change in `schema/` | What `mig make` wrote before | Now |
|---|---|---|
| A column of a new enum or domain, a default from a new sequence | The column before its type or sequence | Types and sequences come first, and go last |
| A removed column with an index or a constraint | `drop column`, then a drop of the index that was gone already | Constraints and indexes go first, then the column |
| A removed column that another table references | `drop column` before the foreign key was gone | After the foreign keys to its table |
| A renamed table | The rename alone; its constraints kept their old names | The constraints and indexes are renamed |
| A renamed column with a new default or comment | The rename alone | The default and the comment are parts of their own |
| A renamed column with an index or a foreign key | The index and the key were dropped and built again | Nothing: they follow the rename |
| A table that is no rename | The new table took index names that the old one still had | The old table goes first when it holds a name |
| A comment on a new table or a new column | Nothing | A part for each comment |
| A check on a list of values, `format in ('A', 'B')` | A text that PostgreSQL stores differently | `format IN ('A', 'B')`, as an action where MigQL reads it |
| A name that is a key word: `"left"`, `"where"`, `"like"` | Without quotes; the snippet did not load | In quotes, also in actions and test data |
| A default `now()` or `current_date` | A MigQL statement that did not compile, or that read the word as a column | Native |
| An index with `desc`, on an expression, partial, or `using hash` | `"price_cents DESC"` as a name; or `concurrently` inside a transaction | Native, without `concurrently` |
| A foreign key to a unique column, or over two columns | A reference to the primary key; a list in a flow map, which MigQL refuses | `referenced-columns`; the action in block form |
| An identity column, a generated column | The column without it | Native, with `generated … as identity` or `generated always as (…) stored` |
| A changed domain that a column uses | `drop domain`, which fails | `alter domain` for the default, `not null` and the checks; another type is a `todo` |
| A new materialized view, and one that changed | Before the tables it reads, or dropped after them | It goes before the tables and comes after them |
| A table named like a snippet that exists, `order_status` | A second snippet `order-status`; the project did not compile | `order-status-2` |
| `mig make order-status` when that snippet exists | The same | A usage error that names the file |
| A column that may be empty now | No test data entry; `mig test` failed on the coverage rule | The entries of the table |
| A new table that points to itself or to a later table | Test rows in an order that cannot be inserted | The minimal row first, the full row last |

Outside `mig make`:

- **The model did not know a generated column.** Its expression was read as a default, so the comparison could not tell `gross integer generated always as (net * 2) stored` from `gross integer default …`. `Column` now has `generated`, and the reader gives the expression there and no default.
- **The coverage rule asked for an empty value where there can be none**: in a generated column, and in a column whose domain is `not null`.
- **The row writer** treats a column of a `not null` domain as mandatory, and fills an array of an enum.
- **`mig make` printed `Run "mig test"`** after it had found a defect of its own.
- **`--single-snippet` with an LLM** took the snippet name of the answer without a check.

## How the code changed

- **A rename is decided first.** `changesBetween(a, b, isRename)` asks about each candidate, then reads B as renamed (`withRenamedTable`, `withRenamedColumn`) and compares once. A rename that nobody decides is written as a rename with a `todo`; a "no" leaves an add and a drop. The parts no longer ask.
- **The parser of MigQL decides** whether a statement stands under `do` or is native: `statementProblem` in `migql/src/expression-check.ts`. A default that MigQL has no word for goes native without asking, because MigQL would read `CURRENT_DATE` as a name.
- **Names are quoted in one place.** `writtenName` in `migql/src/written-name.ts` knows the key words of the grammar and the reserved words of PostgreSQL. The list in `cli` is gone.
- **Every part says what it gives and needs**, with the keys in `KEY` of `cli/src/make/parts.ts`: a table, a column, a type, a sequence, a key that a foreign key can point to, a name that is free, a table without foreign keys to it. Two markers order the materialized views around the tables. The LLM of M6.2 groups by the same keys, so its snippets are ordered as safely.
- **One snippet per table.** `snippetsOf` orders the tables by what they need. Tables that need each other are one snippet, named after the first.
- **The test data entries** come from `testEntries` in `cli/src/make/files.ts`; M6.3 puts its values there.
- One place each for the slug rule (`isSlug`), for the first JSON of an answer (`firstJson`), for the context of a command (`contextBuilder`), and for the line that describes a column to an LLM (`columnLine`).

## Deviations from the specs

- **M6.1-AC-25.** Tables whose foreign keys form a ring are one snippet, not one per table. The test rows of a table are inserted after its snippet. A full row of each table must point to a row of the other, and only one snippet makes that possible. This is question 85.
- **The `-2` snippets are gone.** The first M6.1 split a table into `orders` and `orders-2` around the snippet of another table. The rows of `orders` were then inserted before its foreign key existed, with a value that the key refused later. The spec never asked for the split. See the [M6.1 note](2026-12-06-m6-1-mig-make.md), which described it.

## What `mig make` still leaves to the author

- **Test rows for a column with a check that no generated value fulfils**, such as a list of values. `mig test` names the check and asks for a value in the entry. M6.3 lets an LLM give the value. This is question 86.
- **Another expression for a generated column**, **another type for a domain in use**, **other labels of an enum than new ones at the end**: a `todo` each, because PostgreSQL cannot do them in place.
- **A check with a list that also has another cast** stays native: `(state IN ('NEW'::character varying)) OR (lower((state)::text) = 'x'::text)`.
- **A native index** is built inside the transaction of its part, which blocks writes. MigQL builds an index concurrently only on plain columns.

## Findings for MigQL

- **`current_date` and `current_timestamp` are names in MigQL.** `update orders set ship_by = current_date` compiles and sets the column to a column `"current_date"`, which fails in the database. An author who types `current_date` as the value for existing rows gets a part that fails on the baseline. This is question 84.
- **MigQL passes the name of a type on.** `kind customer_kind` and `small smallint` are MigQL; an array is not.

## Proof of the new tests

Most tests of this review were written after their code. Fifty-seven deliberate breaks of the new code ran against the fast tests. Fifty-six made a test fail. One did not: a table rename that nobody answered was treated as declined, and no test saw it. The test "is a missing and an unexpected table with the same columns" in `changes.test.ts` now checks the undecided rename, and the same break makes it fail. A mutation run of `cli/` was not done: the command tests cover most lines and take minutes each.

## M6.3

The context of the LLM is built and used by `mig baseline` and by the naming question (AC-01 to AC-08, without AC-04). The values for the test data entries (AC-09 to AC-17) are open. `testEntries` and the round-trip harness are the places to build on.
