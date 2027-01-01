---
type: journal
date: 2027-01-01
---

# M7.29 The description of a schema, from the model

By the coder. Spec: [M7.29](../specs/m7-29-the-schema-a-database-should-have.md). The note before this one: [What a schema gives back](2026-12-31-m7-29-what-a-schema-gives-back.md), with the measurement and the format that the review accepted. **These are the first two steps of the build: the description as a value, made from the model in `core/`, which nothing uses yet; and the forms of an expression, which the proof uses.**

## What is built

`describeSchema(model)` in `core/src/schema/description.ts` gives the description of the proposal, and `descriptionText` writes it as the text that a script will carry: JSON with two spaces, the same text for the same schema whatever the order in which the model has its tables, columns and constraints.

- **A thing with a name is a key**, in the order of the names: tables, columns, unique constraints (`unique`), foreign keys, checks, indexes, sequences, enums, domains. The primary key is `primary-key` with its name and its columns.
- **A type is the type of the model with its numbers as numbers**: `length` for a text and a bit string, `precision` and `scale` for a number, `precision` for a time, and `array` with the number of dimensions for a list, whose brackets leave the name of the type.
- **What is plain is left out**: no default, no identity, not computed, not deferrable, no condition. `mandatory`, `unique` and `method` are always there.
- **A column of an index** is `{ "column": … }` where the text of the model is a column of the table, with `descending`, `nulls` and `operator-class` where the text has them, and `{ "expression": … }` otherwise.
- **An expression is a list** (AC-18): every form that its database gives the text, the last one the form that stays. The model has one text for an expression today, so every list has one entry. The forms come with the next step, which sends an expression through the database of the build.
- **White space** in an expression is one space outside its texts and its quoted names (AC-21, `oneSpaceOutsideTexts`).
- **A sequence** has its type, increment, smallest and largest value, cache and whether it cycles; not its start value (AC-23).
- **`covers`** names the kinds that the description holds (AC-22): tables, sequences, enums, domains.

## What the model does not have yet

Each of these needs the reader of the database first, and is not in the description until then:

- the columns of a view with their types, and the arguments and the result of a function as parts of their own (AC-03): the model has the text of a view and the argument list of a routine as one text;
- the increment of the sequence of an identity (AC-23);
- the forms of an expression (AC-18);
- `match full` and the columns of `set null (…)` of a foreign key, the included columns of an index, and a collation of an index column: the model has the definition of an index column as one text, and a collation is read as part of an expression there.

## The forms of an expression, by way of the database (AC-18, AC-19)

Built the same day, as the second step. `readModel` of the proof sends every check, every condition of an index and every default of a table through its database until the text stays (`withStayingExpressions` in `databases/postgresql/src/expression-forms.ts`):

- a table of the session with the columns of the real one (`create temp table … (like …)`) gets the expression, as a check, as the condition of an index on its first column, or as the default of its column;
- the catalog is asked what the text has become, the expression is taken off again, and the new text goes the same way, four times at most, until a text comes back that was there before;
- the model has the last text, and every text on the way is kept.

The real table is not touched, and the table of the session is dropped. An expression that the database refuses to read back keeps its text. What was found is remembered for the process by the columns of the table, the kind and the text, so a schema is asked once for each expression and not at every read: a walk of `mig test` reads the model after every part.

**What this gives.** A check with a list of values, and the condition of a partial index with one, read the same in a schema that was installed and in one that was loaded from a dump: the play of AC-19 passes, and `mig make` writes no snippet for such a pair. The text rewriting of M7.34 for a list is no longer used for a table; it stays for the check of a domain, which has no table to be tried on.

**What it does not cover.** The expression of an index column and of a computed column, which the model holds inside a longer text; the text of a view, which AC-03 leaves out of the description; and the procedure, which reads a database in a session that only reads and may create nothing: it holds the text of the database against the list of forms, which the description gets from here in the next step.

**The cost.** One table of the session for each table that has an expression which is not known yet, once in a process. The stages took no longer by a time that can be measured.

## Next

The forms in the description, which has one entry for each expression until then; then the procedure of PostgreSQL (AC-05, AC-06, AC-20), the description in the script (AC-04), and the two checks of a run.

## Tests

`core/test/description.test.ts`: eight tests, with the bookshop of the tests of `core/` and the odd types. `databases/postgresql/test/proof.test.ts`, "The model of a schema has an expression in the form in which its text stays": five tests. The breaks are in `tools/break-series/breaks/m7-34-the-first-baseline.json`, beside those of the rewriting that they replace.

## The query of a view in the form in which its text stays

Found by the tester on 1 January ([finding](../test-findings/2027-01-01-view-with-a-list-of-values-is-never-proven.md), question 183 (a)): a view with `status in ('OPEN', 'PAID')` on a `varchar` column read differently in `schema/` and in a baseline, so the first baseline of such a project could never be proven, and `mig make` said that nothing was to generate. It is the defect of AC-19 one object further.

`withStayingExpressions` sends the query of every view and every materialized view through a view of the session until its text comes back unchanged, as it does for the expressions of a table. The forms are kept by the text of the query and the columns of all tables, because what a query becomes depends on the types that it reads. A query that cannot be read alone there, such as one that names a table outside the search path, keeps its text.

Not covered yet: a computed column, the expressions of an index that is built on one, and a trigger with a condition, which the finding also names.

Tests: three in `databases/postgresql/test/proof.test.ts`. Breaks: `tools/break-series/breaks/m7-29-the-query-of-a-view.json`, three, all noticed; a fourth, that a query is read back once only, was taken out: no case is known in which the second reading gives another text, and the loop of four is a safeguard.

## A computed column and an index on an expression

The two places that the view change had left. The expression of a computed column is tried on a column of its type beside it in the table of the session, which has the computed column as a plain one. The list of an index that has an expression is read back as a whole, from an index of the same method on that table, and cut into its columns as the reader cuts a definition (`indexColumns` of the reader). An index of plain columns is not tried: nothing in it can be read another way.

Still not read so: a trigger with a condition.

Tests: four more in `databases/postgresql/test/proof.test.ts`. Breaks: two more entries in `tools/break-series/breaks/m7-29-the-query-of-a-view.json`, both noticed. A third, that the column which tries a computed expression stays in the table of the session, cannot be noticed: the next trip then fails, and the table of the session is made anew; the entry was taken out, and a test with two computed columns of one table stays.
