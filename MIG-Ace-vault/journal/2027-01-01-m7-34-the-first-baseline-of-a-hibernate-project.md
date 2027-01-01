---
type: journal
date: 2027-01-01
---

# M7.34 The first baseline of a Hibernate project

By the coder. Specs: [M7.34](../specs/m7-34-mig-make-and-the-first-baseline.md), AC-01 to AC-03, and [M7.35](../specs/m7-35-two-versions-of-a-hibernate-application.md), AC-19. **The four are built, and the test of AC-03 found a defect that no finding had named.**

## AC-01 `mig baseline` reads the simple checks

The generated rows of a baseline are made by the function with which `mig make` makes a test row pass (`passing` in `cli/src/make/passing-rows.ts`, called by `insertGeneratedRows` in `cli/src/baseline-rows.ts`): a row that a check refuses gets the value that is read from the check, a member of a list, a number of a range, a constant that the comparison lets through. So the table that Hibernate writes for `@Enumerated(EnumType.STRING)` gets its row.

## AC-02 A row that cannot be made does not end the command

Where no value can be read (`code = upper(code)`, a comparison of two columns), the row is left out and noted, and so is a row of a table that refers to a table without a row, and a reference of a ring that the database refuses at the end. The baseline is written with the rows that could be made. The command says on the error stream, once, which tables lack rows and why, and how to add them, and ends with the code 0:

```text
mig baseline: rows could not be made for 3 tables. The baseline is written with the other rows.
  room: the check room_code_check, ((code)::text = upper((code)::text)), refuses a generated value of code
  seat: the table room has no row for the column room_id
  span: the check ck_span, (low < high), refuses the generated values of low, high
Give these rows in a file, in the form of the entries of testdata, and make the baseline again: mig baseline 1.0.0 --replace --rows <file>
```

**`--rows <file>`** (provisional). The file has the key `testdata` with entries as a snippet has them. It is read as the test data of a snippet, by the parser and the checks of MigQL (`rowsOfFile`), so `as`, `fill`, `row` and a reference to a named row work as they do there, and a mistake has its line and column in the file. Its rows are inserted before the generated ones: a generated row of another table then finds a row to refer to. A table for which the file has a row is not named as missing. A row of the file that the database refuses ends the command with the code 1, with the line of the entry, and writes nothing.

**The exit code 0** is a choice: the baseline is written and usable, and the proof of `mig test` asks for the rows of a table when a snippet touches it. A build that wants to stop there reads the error stream.

Two older tests said the opposite and follow: a check `stars > 3` gets its row now, and a self-reference that a check refuses is named in place of ending the command.

## AC-03 and M7.35-AC-19 The tests, and what they found

`cli/test/first-baseline.slow.test.ts` makes the first baseline of the one table of the finding, lets `mig make` go on from it, and makes the first baseline from `cli/test/fixtures/hibernate-first-hour/101-generated.sql`: the schema of the tester's first hour, written as Hibernate 6 writes it, committed as text. It has enums in three mappings (a text with a check, a number with a check, a type of the database), an embedded address, a collection of elements, inheritance in its three forms, a version, a mandatory `@Lob`, a key of two columns, a join table, sequences and an identity, and a table and columns whose names need quotes. Twelve tables, twenty rows.

**The generator has a value for `oid`**, a number: a `@Lob` of Hibernate is a column of that type, and nothing in the database checks that the large object exists.

**The defect: a check of an enum reads differently after a dump.** With the baseline made, `mig test` failed: "A and B differ", for the check of every enum that is stored as a text. PostgreSQL stores `place in ('HALL','CELLAR')` on a `varchar` as `ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[])`. A dump writes that text, and the database that reads the dump stores `ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text])`: the cast of the list has become a cast of each value. A schema built from `schema/` has the first form and a baseline the second. So the first proof of a Hibernate project with one enum failed, and `mig make` wrote a part that dropped the check and added it again, which changed nothing.

The reader writes the first form as the second now (`arrayCastsAsReloaded` in `databases/postgresql/src/array-casts.ts`), for the checks of tables and of domains. The second form is the one that stays: a dump of it reads back the same. The bookshop has no such check, which is why no test had met it; its fingerprints and release files are unchanged.

**`mig make` reads the second form too.** It writes a check with a list as `format IN ('PAPER', 'EBOOK')`, from the text that PostgreSQL stores, and knew the form of an install alone. With the reader giving the form of a load, the part of a new check came out as native SQL; the slow stage found it in the bookshop's test of a new column with a list. `checkForms` in `cli/src/make/parts.ts` reads both.

**This is the finding of M7.29-AC-18 and AC-19, met from the other side.** The review had it from the tester for a check, the condition of a partial index and a view, and asks there for the general way: the build sends each expression through its database until the text stays. What was built here first is the one form that Hibernate writes for an enum, rewritten as a text, because the first baseline of a Hibernate project could not be proven without it. The same day the general way followed, see [The description of a schema, from the model](2027-01-01-m7-29-the-description-from-the-model.md): an expression of a table gets its forms from its database, and the rewriting stays for the check of a domain alone. The tests of this note hold both.

**Not covered.** The expression of an index column and of a computed column can hold such a list too; they are read as before. Hibernate writes neither. The condition of a partial index is covered by the general way. And the two casts that Hibernate writes beside a type of the database for an enum (`create cast (varchar as cover) with inout as implicit`) are not in the fixture: they belong to M7.35-AC-18.

## The pages

*Getting started* names the first baseline in the project layout, with `--rows`. *The proof loop* has the section "Rows that `mig baseline` cannot make" with the message and the file. *Commands* has the option. `tools/website/rows-of-a-baseline.test.ts` holds the lines of the section against the words of the command.

## Breaks

`tools/break-series/breaks/m7-34-the-first-baseline.json`.
