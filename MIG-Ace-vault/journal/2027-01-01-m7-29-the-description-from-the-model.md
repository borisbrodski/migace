---
type: journal
date: 2027-01-01
---

# M7.29 The description of a schema, from the model

By the coder. Spec: [M7.29](../specs/m7-29-the-schema-a-database-should-have.md). The note before this one: [What a schema gives back](2026-12-31-m7-29-what-a-schema-gives-back.md), with the measurement and the format that the review accepted. **This is the first step of the build: the description as a value, made from the model in `core/`. Nothing uses it yet.**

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

## Next

The forms of an expression by way of the database of the build (AC-18 and AC-19, where the rewriting of [M7.34](2027-01-01-m7-34-the-first-baseline-of-a-hibernate-project.md) for a list of values is the one case that is built); then the procedure of PostgreSQL (AC-05, AC-06, AC-20), the description in the script (AC-04), and the two checks of a run.

## Tests

`core/test/description.test.ts`: eight tests, with the bookshop of the tests of `core/` and the odd types.
