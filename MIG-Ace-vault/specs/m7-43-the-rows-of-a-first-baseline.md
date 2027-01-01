---
type: spec
status: open
---

# M7.43 The rows of a first baseline

Decided by the owner on 1 January 2027, as the answer to question 192. The tester had played an ordinary upgrade of Hibernate: the new version writes a check for every enum, a row that `mig baseline` had made up does not pass it, `mig test` stops, and the author is led to a data part for a row that no customer has ([finding](../test-findings/2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline.md)). The review asked whether `mig make` may repair the committed baseline. The owner's answer is another one, and it moves the question:

> Moving baseline should require to invent values. They should be enforced by each new snippet. This problem arise only for projects, that doesn't start from scratch. In this case, we need some process to fill up values.

(The first sentence means: should *not* require. It is so today: a baseline that moves takes its rows from the baseline before it and from the test data of the snippets that run, M7.2.)

So rows are made up in one place only, the first baseline of a project whose schema exists already, and that place gets a process that ends with rows a customer could have. Then a later check that refuses a row of the baseline is a true finding, and a data part is the right answer to it. **`mig make` never changes a baseline.**

The owner's five ways, which can follow each other: start from an empty database or from rows of the user; take away what is not needed and leave two or three rows; fill what is missing with an LLM or a generator; an interview in the terminal that solves what is left; and the state loaded into a database of the user, who fills it with a tool of their own while MIG-Ace lists what is missing and checks again. Two additions of the review, to which the owner agreed: rows of a production database are still data of customers when only three of them are left; and the process can be opened again for a baseline that exists.

Every name of an option here is provisional.

## Builds on

[M5.3](m5-3-test-data.md) (the coverage rule, `mig baseline`), [M5.4](m5-4-llm-rows.md), [M7.34](m7-34-mig-make-and-the-first-baseline.md) (AC-01 to AC-03: generated rows that pass the checks, `--rows`), [M7.41](m7-41-what-the-model-does-not-know.md)-AC-15 (the coverage rule in its new words).

## What is there today

A first baseline is the schema of `schema/` with rows that a generator or an LLM makes, and `--rows <file>` for the tables whose rows cannot be generated. Nothing takes the rows of a database that exists, nothing says what a baseline still lacks before `mig test` fails, and a baseline can only be made again as a whole (`--replace`).

## Criteria

### What is missing

- **M7.43-AC-01 The list.** `mig baseline <name> --check` says what the rows of a baseline lack, and changes nothing: a table without a row; a column that no row has filled, or that no row has empty, by the coverage rule of M7.41-AC-15; and, for a baseline that is being made, a row that a constraint of `schema/` refuses. One line for each, with the table, the column and the kind of row, in an order that a person can work off, and the code of a failure while the list is not empty. Every other criterion here uses this list and no second one.

### From the rows of the user

- **M7.43-AC-02 A first baseline from a dump.** `mig baseline <name> --from-dump <file>` takes a dump in the plain format of `pg_dump`, of one schema. It is loaded into the database in memory; its schema is held against `schema/` by the comparison of the proof, and where they differ the command names every difference and writes nothing. Only the schema of the project is taken: a statement that names another schema stops the command (one schema is decided), and owners and rights of the dump are left out. A dump in the custom format is refused with the command of `pg_restore` that makes a plain one; a dump over the size of M7.42-AC-14 with that message. This is also the step that the page of M7.35-AC-22 lacks for a database that was in production before MIG-Ace.
- **M7.43-AC-03 Two or three rows.** The command keeps a few rows of each table, three unless `--keep-rows <number>` says another number. It chooses rows that cover the list of AC-01 where the dump has such rows, a row with the optional columns empty before a third filled one, and then every row that a kept row refers to, so a referenced table can keep more. Tables whose foreign keys form a ring are handled as M6.4 does. The report says for each table how many rows the dump had and how many stay.
- **M7.43-AC-04 The rows of customers.** A baseline is committed with the project. After rows of a dump were kept, the command says so, names the columns of text that it kept, and offers to write other values into the plain columns (those of M5.4-AC-07: no key, no foreign key, not computed), by the LLM or the generator, each value tried in the database, so that a check, a unique rule and the list of AC-01 still hold, and an empty column stays empty. Without a terminal the command writes a baseline from a dump only with `--replace-values` or with `--keep-values`, one of the two: nobody commits rows of customers by leaving an option out. The page says both, in the first paragraph of the step.
- **M7.43-AC-05 What the dump does not have** is filled as before, by the LLM or the generator: a table without a row, and a row for each line of the list that is left.

### Filled by hand, in a database of the user

- **M7.43-AC-06 Loaded into a database.** `mig baseline <name> --edit` with a connection loads the baseline, its tables with their rows, into a schema of a PostgreSQL that the user names. The schema has to be empty, or the command stops; nothing outside it is read or written. The password comes from the places that the runner takes (M9.6) and never from an argument. The command prints the list of AC-01 and how to go on.
- **M7.43-AC-07 Checked again until it is done.** `--recheck` reads the rows of that schema, holds its tables against `schema/`, and prints the list again. The user fills rows with any tool, DBeaver, `psql`, a script, and repeats. When the list is empty, or with `--take` while it is not, the command writes the baseline with the rows that it read, and asks before it drops the schema that it made; without a terminal it leaves the schema and says so. A table that was changed there, and not only its rows, stops the command with the difference.
- The coder looks first whether the npm package has a client for a PostgreSQL server; where this would be a new dependency of the package, it is a question before it is built.

### Opened again

- **M7.43-AC-08 A baseline that exists.** AC-01 and AC-05 to AC-07 work on a baseline that exists, also one that has moved: its schema, its ledger and its name stay, and only rows change. This is the way out of the tester's play, and the message of M7.41-AC-14 names the command.
- **M7.43-AC-09 Where the rows of a table come from.** A baseline notes for each table where its rows come from: made up by the generator, written by an LLM, from a file of rows, from a dump with the values kept or replaced, or filled by hand, with the day. `mig test` uses the note where a part fails at a row of a baseline: "a row that MIG-Ace made up" is another sentence than "a row from your dump", and only the first one leads to AC-08 in place of a data part.

### The page and the tests

- **M7.43-AC-10** The page of the first baseline shows the steps in their order with the bookshop, and an acceptance test follows it as the page of moving columns is followed: a dump of the bookshop with some hundred rows, trimmed, its values replaced, a table filled by the LLM of the tests, and a column filled by hand in a PostgreSQL of the tests (that part in the tests on a server).
- **M7.43-AC-11 The tester's play, both ways.** With the schema of `cli/test/fixtures/hibernate-first-hour/`: a first baseline by this process, then the release that adds the check of the enum. With rows of the process the proof passes. With a row of a dump whose value the check does refuse, the proof fails, names the row as one of the dump, and says that customers can have such a row.

## Not in this spec

The interview in the terminal, the owner's fourth way, is after the prototype ([list](../after-the-prototype.md)): it is the largest piece, and AC-06 and AC-07 serve the same need with the tools that a developer has.
