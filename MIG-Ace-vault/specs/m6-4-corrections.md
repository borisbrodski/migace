---
type: spec
status: open
milestone: M6.4
---

# M6.4 Corrections after the review of M6.1 to M6.3

## Goal

The three answers of the owner to the [review of `mig make`](../journal/2026-12-17-review-of-mig-make.md) are built:

- MigQL knows the date and the time of now.
- Test rows for a column with a check constraint pass the check.
- Tables whose foreign keys form a ring are handled without the author noticing.

## Non-goals

- More functions for MigQL than the two values of this spec. The list grows when a migration needs one, see [Functions](../migql/functions.md).
- Understanding every check constraint. A check that MIG-Ace cannot read is answered by the LLM or by the author.
- A ring of mandatory foreign keys that are not deferrable. No row can be the first; it stays an error that names the tables.

## Builds on

- [Answers after M6.2](../decisions/answers-after-m6-2.md), questions 84 to 86. **[decided]**
- [M6.1](m6-1-mig-make.md) and [M6.3](m6-3-llm-test-data.md): the snippets, their test data entries and the values of the LLM.
- [M5.3](m5-3-test-data.md): test data, generated values, the order of the rows, AC-38.
- [Names and case](../migql/names-and-case.md) and [Keywords](../migql/keywords.md).

## Choices of this spec

Each is **[direction]**.

1. **`current_date` and `current_timestamp` are values, written without parentheses.** They are key words that cannot be a name without quotes. PostgreSQL gets the same words. `now()` is not added: it is one database's spelling of `current_timestamp`.
2. **A value for a check is read from the check where its form is simple:** a list of values, a comparison with a constant, a range, a minimum length. Every candidate is tried in the database before it is written.
3. **A ring is a set of tables that reach each other over foreign keys,** a table that points to itself included. A ring is handled where at least one of its foreign keys may be empty or is deferrable.
4. **Tables of a ring that change together share one snippet.** This replaces "one snippet per table" of M6.1-AC-25 for these tables.

## Acceptance criteria

### The date and the time of now in MigQL

- **M6.4-AC-01** `current_date` and `current_timestamp` are expressions of MigQL, in any case of letters. They stand wherever a value can stand: in `set`, in `where`, in `values`, in a default of a column, in a condition.
- **M6.4-AC-02** The PostgreSQL generator writes `current_date` and `current_timestamp`. Each has a construct test with the expected SQL.
- **M6.4-AC-03** A column named `current_date` is written `"current_date"` in a statement. Without quotes the word is the value. The table of key words has both words with their reason.
- **M6.4-AC-04** `mig make` writes a default `CURRENT_DATE` or `CURRENT_TIMESTAMP` of the schema as MigQL. A default `now()` stays a native part. The round-trip test has a case for each.
- **M6.4-AC-05** The answer to "value for the rows that exist" may be `current_date` or `current_timestamp`.
- **M6.4-AC-06** The page of the language reference and [Functions](../migql/functions.md) list both values.

### Test rows that pass a check

- **M6.4-AC-07** For a plain column with a check constraint of one column, `mig make` reads a value from the check: the first value of `c in (…)`, of `c = …`; a value inside `c between … and …`; a value above or below the bound of `c > …`, `c >= …`, `c < …`, `c <= …`; a text of the needed length for `length(c) >= …`. Checks joined with `and` are read together where they are of these forms.
- **M6.4-AC-08** The value is written into every test data entry of the snippet that fills the column and whose generated value the check refuses. An entry whose generated value passes stays without a value.
- **M6.4-AC-09** With an LLM, the values of M6.3 come first. A value of the LLM that the check refuses is replaced by the value of AC-07, not by the generated one.
- **M6.4-AC-10** Where no value was found and a row is refused by a check, `mig make` asks in the terminal: the table, the column, the text of the check, and a value. The answer is a literal of MigQL. It is tried in the database, and the question is asked again while the row is refused.
- **M6.4-AC-11** Without a terminal, or with `--batch`, the command fails in that case, writes no file, and names the table, the column and the check. The exit code is the one of a usage error.
- **M6.4-AC-12** After `mig make` on a copy of the bookshop with a new column `book.format` and the check `format in ('PAPER', 'EBOOK')`, `mig test` passes, without an LLM and without a question.
- **M6.4-AC-13** A check over several columns is not read. Its rows go the way of AC-09 to AC-11, and the question names all columns of the check.

### Rings of foreign keys

- **M6.4-AC-14** One function finds the rings of a model. `mig make`, `mig baseline` and the test data of the proof use it.
- **M6.4-AC-15** Test rows of a ring whose foreign key may be empty: the row is inserted with the reference empty, and the reference is set by an update after the row it points to exists. A full row of such a table has the reference filled at the end. This replaces "stays empty" of M5.3-AC-38.
- **M6.4-AC-16** Test rows of a ring whose foreign keys are mandatory and deferrable: the rows are inserted in one transaction with the constraints deferred.
- **M6.4-AC-17** Rows of a ring are removed in the reverse way: a reference that may be empty is set to null before the row it points to is deleted. This holds wherever MIG-Ace deletes rows that it inserted.
- **M6.4-AC-18** A ring that neither AC-15 nor AC-16 handles is an error that names the tables and the foreign keys, in `mig baseline`, `mig make` and `mig test` alike.
- **M6.4-AC-19** `mig make` writes one snippet for the tables of a ring that change together, named after the first table. The round-trip test has a ring of two tables, a ring of three, and a table that points to itself, each created, changed and dropped.
- **M6.4-AC-20** Dropping the tables of a ring: the foreign keys of the ring are dropped first, then the tables.

### The website

- **M6.4-AC-21** The pages Generated snippets and Test data say how a check and a ring are handled. The status page says what is built.
