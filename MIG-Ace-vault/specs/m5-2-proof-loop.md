---
type: spec
status: open
milestone: M5.2
---

# M5.2 The proof loop

## Goal

`mig test` proves the migrations of a project. It builds the schema that the application expects, migrates every baseline, compares, runs the script a second time, and installs on an empty database. The bookshop passes, and three broken copies of the bookshop fail with the messages a developer needs.

This is the central test of MIG-Ace, see [The proof loop](../architecture/proof-loop.md). The pieces exist since M4.6 and are joined in tests. This spec makes them one command with one report. Every database of the proof is a PGlite instance in memory.

## Non-goals

- **Test data.** The rows of `testdata` and `testdata-before` and the coverage rule are [M5.3](m5-3-test-data.md). In this spec a baseline has the rows that its dump brings.
- **`mig baseline`**, the command that makes a baseline. It is M5.3, because it needs generated rows.
- **Baselines that are built from a release.** They need release files, M7.
- **A cache of loaded baselines.**
- **The comparison of rows**, `reference-tables`.
- **Upgrade paths, phases, the lost-hotfix check.**
- **A database outside the process.**
- **Dumps with `COPY … FROM stdin`** and dumps in the custom format of `pg_dump`.
- **The hint to run `mig make`.** The command does not exist yet.

## Builds on

- [The proof loop](../architecture/proof-loop.md): the six steps **[decided]**.
- [Answers after M4.7](../decisions/answers-after-m4-7.md): a baseline is a dump with its ledger (question 75); PGlite in memory (question 76). **[decided]**
- [M5.1](m5-1-mig-command-and-project-file.md): the command, the settings, the databases of a command, `mig compile`.
- [M4.6](m4-6-install-and-replaceable-objects.md): the install on an empty schema.
- [M2](m2-schema-model.md): the model, the comparison and its text.
- The page [The proof loop](../../website/src/pages/docs/proof-loop.md) of the website.

## Choices of this spec

Each is **[direction]**.

1. **A baseline is a folder of SQL files.** Every folder directly in `baselines` is one baseline, and the name of the folder is its name. Its files are loaded in the order of their names into an empty PGlite database. Usually it holds one dump.
2. **A dump has `insert` statements.** `pgDump` of PGlite writes them. A dump of a server is written with `pg_dump --inserts --no-owner --no-privileges`. A file with `COPY … FROM stdin` is an error with this hint.
3. **Every role has its own database:** the expected schema, each baseline, the install. All use the schema `postgresql.schema`. A dump names its schema, so nothing must be renamed.
4. **A project with snippets and without a baseline fails.** Its migrations are not proven. A project without snippets needs no baseline.
5. **`--dump <folder>` keeps the result.** The databases live in memory and end with the command. Who wants to look at one gets it as a dump in that folder.

## Order of work

1. The steps as functions on the interface of the databases, with models and scripts given by the test: compare, second run, install.
2. Baselines: finding, loading, the ledger.
3. The report and the exit code.
4. `mig test`.
5. The bookshop: its baseline as a dump with ledger and rows, the three broken copies.
6. A second baseline with a ledger that holds some snippets.

## Acceptance criteria

### Before any database

- **M5.2-AC-01** `mig test` first reads the project as `mig compile` does. A problem of a snippet ends it with exit code 1 before a database is made.
- **M5.2-AC-02** A project with snippets and without a baseline ends with exit code 1. The message says where a baseline belongs, what it is, and that `mig baseline` will make one.

### The expected schema

- **M5.2-AC-03** The database of the expected schema is built as in M5.1-AC-29. Its model is A. A failure ends the proof with exit code 1; no baseline is tried.
- **M5.2-AC-04** The script that is proven is the script that `mig compile` writes, byte for byte. `mig test` writes it to the same file.

### Baselines

- **M5.2-AC-05** Every folder directly in `baselines` is a baseline. They run in the order of their names, by characters. A file that is not in a folder, and a folder without an `.sql` file, are errors with exit code 2.
- **M5.2-AC-06** The `.sql` files of a baseline are loaded in the order of their names, by characters, into an empty database.
- **M5.2-AC-07** A dump that `pgDump` wrote loads without a change. So does a dump of a PostgreSQL server written with `pg_dump --inserts --no-owner --no-privileges`; a test loads one that is committed as a fixture.
- **M5.2-AC-08** A file with `COPY … FROM stdin` is not loaded. The proof of this baseline fails with the file, the line, and the hint `pg_dump --inserts --no-owner --no-privileges`.
- **M5.2-AC-09** A file that fails ends the proof of this baseline. The report has the file, the line and the message of PostgreSQL. When the message says that a role does not exist, the report adds the same hint.
- **M5.2-AC-10** After loading, the loop looks for the ledger in `postgresql.schema`, with the prefix `ledger.prefix`. Without one the proof of this baseline fails: the message says that a baseline must have its ledger, and that `mig baseline` makes one.
- **M5.2-AC-11** A ledger of an older format is brought to the current format by the script, as on a real database.
- **M5.2-AC-12** The loop does not create the schema of a baseline. A baseline in a schema other than `public` creates it in its files, as a dump does.

### Migrate and compare

- **M5.2-AC-13** The script runs on the baseline through the reference runner, with the parameter `schema` and the default limits.
- **M5.2-AC-14** A part that fails ends the proof of this baseline. The report has the baseline, the snippet, the part, the statement and the message of PostgreSQL.
- **M5.2-AC-15** After a run without a failure the model B is read and compared with A. The tables of the ledger are not part of B. Any difference fails this baseline. The report lists the differences with the text of the comparison, and says which side is `schema/` and which is the migrated baseline.
- **M5.2-AC-16** What the run reports about objects is in the report: objects that it left alone, and views of others that it dropped.
- **M5.2-AC-17** A failed baseline does not stop the others. Every baseline is tried and reported.

### The second run

- **M5.2-AC-18** After a comparison without a difference the script runs a second time on the same database. It must run no step and replace no object, and the model must be the same as before. Otherwise this baseline fails, and the report lists what the second run did.

### Install

- **M5.2-AC-19** The script runs on an empty database with the schema `postgresql.schema`. The model of the result is compared with A. Any difference fails the proof.
- **M5.2-AC-20** A second run on the installed database must do nothing, as in M5.2-AC-18.
- **M5.2-AC-21** The install is proven also when a baseline failed, and also for a project without snippets.

### The report, the options and the end

- **M5.2-AC-22** The report has one line per step with its result, in the order in which the steps ran: the expected schema, then for every baseline load, migrate, compare and second run, then the install with its comparison and its second run. The details of a failed step follow its line. The last line says whether the proof passed, with the number of baselines.
- **M5.2-AC-23** The exit code is 0 when every step passed, and 1 otherwise.
- **M5.2-AC-24** `--from <name>` proves this one baseline, and the expected schema and the install. A name that no baseline has ends with exit code 2 and lists the names.
- **M5.2-AC-25** `--dump <folder>` writes every database of the proof, as it is at the end, as a dump into the folder: `expected.sql`, `<baseline>.sql`, `install.sql`. A dump loads into PGlite and into a PostgreSQL server.
- **M5.2-AC-26** No test of the proof depends on how long a step takes.

### The bookshop

- **M5.2-AC-27** The baseline `1.0.0` of the bookshop becomes one dump with its ledger. At 1.0.0 no snippet existed, so the ledger is empty. The dump has rows: customers, books, orders with their items, and the orders have the untidy status values that the website shows, `'shipped '` and `'Paid'` among them. A program in `tools/` makes the dump from the schema files of 1.0.0, an empty ledger and the rows, so that it can be made again. `mig test` in a copy of the bookshop passes.
- **M5.2-AC-28** Three broken copies of the bookshop fail, each with exit code 1 and the report that the page The proof loop describes:
  1. A part makes a column mandatory and gives the rows that exist no value: the part fails on the rows of the baseline.
  2. A snippet writes `varchar(10)` where `schema/` has `varchar(20)`: one difference, with both values.
  3. `schema/` has a column that no snippet adds: one difference, the column is missing in the migrated baseline.
- **M5.2-AC-29** A baseline with a ledger that holds snippets. A test migrates the baseline `1.0.0` with the first snippets of the bookshop only, writes the result with `pgDump`, and uses the dump as a second baseline of the whole bookshop. The run applies only the snippets that the dump is missing, and the proof passes.
- **M5.2-AC-30** A copy of the bookshop with `postgresql.schema: Shop One` passes. Its baseline creates the schema.
- **M5.2-AC-31** The tests of the earlier milestones that migrate the bookshop, install it and compare the two use the functions of the proof and the new baseline. There is one implementation of each step.
- **M5.2-AC-32** The acceptance tests of `mig test` run with `npm test` and in the workflow on Linux, Windows and macOS. The journal has the time that `mig test` takes for the bookshop on each.
- **M5.2-AC-33** The README of the bookshop describes its baseline and how it is made. The status page of the website says that the proof loop runs, and without test data. The journal lists where the report differs from the examples of the page The proof loop.

## Open points

- Whether a failed step should print the log of the ledger. The first version prints the statement and the message.
- A loader for dumps with `COPY … FROM stdin`. PGlite can read `COPY` from a blob, so a later version could take the data out of the dump and give it to PGlite that way.
