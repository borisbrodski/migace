---
type: spec
status: open
milestone: M5.2
---

# M5.2 The proof loop

## Goal

`mig test` proves the migrations of a project. It builds the schema that the application expects, migrates every baseline, compares, runs the script a second time, and installs on an empty database. The bookshop passes, and three broken copies of the bookshop fail with the messages a developer needs.

This is the central test of MIG-Ace, see [The proof loop](../architecture/proof-loop.md). The pieces exist since M4.6 and are joined in tests. This spec makes them one command with one report.

## Non-goals

- **Test data.** The rows of `testdata` and `testdata-before` and the coverage rule are [M5.3](m5-3-test-data.md). In this spec a baseline has the rows that its files bring.
- **Baselines that are built from a release.** They need release files, M7. A baseline is a folder of files.
- **A cache of loaded baselines.**
- **Several baselines at the same time.** They run one after the other.
- **The comparison of rows**, `reference-tables`.
- **Upgrade paths, phases, the lost-hotfix check.**
- **A scratch database on a server that already runs**, `postgresql.server`.
- **Dumps in the custom format of `pg_dump`.**
- **The hint to run `mig make`.** The command does not exist yet.

## Builds on

- [The proof loop](../architecture/proof-loop.md): the six steps **[decided]**, the baselines **[direction]**.
- [M5.1](m5-1-mig-command-and-project-file.md): the command, the settings, the scratch database, `mig compile`.
- [M4.6](m4-6-install-and-replaceable-objects.md): the install on an empty schema, and that a schema with objects and without a ledger is not taken over.
- [M2](m2-schema-model.md): the model, the comparison and its text.
- [M4.2](m4-2-real-postgresql.md): the temporary server and the reference runner.
- The page [The proof loop](../../website/src/pages/docs/proof-loop.md) of the website.

## Choices of this spec

Each is **[direction]**. Question 75 asks the owner about the first three.

1. **A baseline is a folder of SQL files.** Every folder directly in `baselines` is one baseline, and the name of the folder is its name. The files run in the order of their names on an empty database.
2. **The files are loaded with `psql` of the installation.** So a dump that `pg_dump` wrote in the plain format loads as it is, with its `COPY` data. A file written by hand loads too. The files of a baseline are code of the project: `psql` runs what they say.
3. **A baseline without a ledger is a database from before the first snippet.** The loop gives it an empty ledger, and the script then runs every snippet. A baseline with a ledger keeps it, and the script runs what that ledger is missing. The report says which of the two a baseline is. This exists in the proof only: the migration script still refuses a schema with objects and without a ledger.
4. **Every role has its own database** on the one temporary server: the expected schema, each baseline, the install. All use the schema `postgresql.schema`. A dump names its schema, so nothing must be renamed.
5. **A project with snippets and without a baseline fails.** Its migrations are not proven. A project without snippets needs no baseline.
6. **`--keep` waits.** After the report the databases stay, the command prints how to connect to each, and it removes them when it is ended with Ctrl+C. No server is left behind.

## Order of work

1. The steps as functions on the interface of the scratch database, with models and scripts given by the test: compare, second run, install. On PGlite.
2. Baselines: finding them, the ledger or none. On PGlite with plain SQL.
3. The report and the exit code.
4. `mig test` on a temporary server, loading with `psql`.
5. The bookshop: rows for the baseline, the three broken copies.
6. A baseline that is a dump with a ledger.

## Acceptance criteria

### Before any database

- **M5.2-AC-01** `mig test` first reads the project as `mig compile` does. A problem of a snippet ends it with exit code 1 before a server starts.
- **M5.2-AC-02** A project with snippets and without a baseline ends with exit code 1. The message says where a baseline belongs and what it is.
- **M5.2-AC-03** The proof uses the temporary server only. No setting and no option lets `mig test` connect to another server.

### The expected schema

- **M5.2-AC-04** The database of the expected schema is built as in M5.1-AC-29. Its model is A. A failure ends the proof with exit code 1; no baseline is tried.
- **M5.2-AC-05** The script that is proven is the script that `mig compile` writes, byte for byte. `mig test` writes it to the same file.

### Baselines

- **M5.2-AC-06** Every folder directly in `baselines` is a baseline. They run in the order of their names, by characters. A file that is not in a folder, and a folder without an `.sql` file, are errors with exit code 2.
- **M5.2-AC-07** The `.sql` files of a baseline are loaded in the order of their names, by characters, into an empty database, with the search path set to `postgresql.schema`. On a temporary server they are loaded with `psql` of the same installation, which stops at the first error and reads no settings file of the user.
- **M5.2-AC-08** A dump that `pg_dump` of the same installation wrote in the plain format, with `--no-owner` and `--no-privileges`, loads without a change.
- **M5.2-AC-09** A file that fails ends the proof of this baseline. The report has the file, the line and the message of PostgreSQL. When the message says that a role does not exist, the report adds: write the dump with `--no-owner --no-privileges`.
- **M5.2-AC-10** After loading, the loop looks for the ledger in `postgresql.schema`, with the prefix `ledger.prefix`. Without one it creates an empty ledger of the current format. The report says for every baseline: "with its ledger" or "no ledger: taken as a database before the first snippet".
- **M5.2-AC-11** The loop does not create the schema of a baseline. A baseline in a schema other than `public` creates it in its files, as a dump does.

### Migrate and compare

- **M5.2-AC-12** The script runs on the baseline through the reference runner, with the parameter `schema` and the default limits.
- **M5.2-AC-13** A part that fails ends the proof of this baseline. The report has the baseline, the snippet, the part, the statement and the message of PostgreSQL.
- **M5.2-AC-14** After a run without a failure the model B is read and compared with A. The tables of the ledger are not part of B. Any difference fails this baseline. The report lists the differences with the text of the comparison, and says which side is `schema/` and which is the migrated baseline.
- **M5.2-AC-15** What the run reports about objects is in the report: objects that it left alone, and views of others that it dropped.
- **M5.2-AC-16** A failed baseline does not stop the others. Every baseline is tried and reported.

### The second run

- **M5.2-AC-17** After a comparison without a difference the script runs a second time on the same database. It must run no step and replace no object, and the model must be the same as before. Otherwise this baseline fails, and the report lists what the second run did.

### Install

- **M5.2-AC-18** The script runs on an empty database with the schema `postgresql.schema`. The model of the result is compared with A. Any difference fails the proof.
- **M5.2-AC-19** A second run on the installed database must do nothing, as in M5.2-AC-17.
- **M5.2-AC-20** The install is proven also when a baseline failed, and also for a project without snippets.

### The report, the options and the end

- **M5.2-AC-21** The report has one line per step with its result, in the order in which the steps ran: the expected schema, then for every baseline load, migrate, compare and second run, then the install with its comparison and its second run. The details of a failed step follow its line. The last line says whether the proof passed, with the number of baselines.
- **M5.2-AC-22** The exit code is 0 when every step passed, and 1 otherwise.
- **M5.2-AC-23** `--from <name>` proves this one baseline, and the expected schema and the install. A name that no baseline has ends with exit code 2 and lists the names.
- **M5.2-AC-24** `--keep` works as in choice 6. For every database it prints a line that `psql` accepts.
- **M5.2-AC-25** Without `--keep` the server is stopped and its folder removed when the command ends, also after a failure and after Ctrl+C, as in M5.1-AC-26.
- **M5.2-AC-26** No test of the proof depends on how long a step takes.

### The bookshop

- **M5.2-AC-27** The baseline `1.0.0` of the bookshop gets rows, in a file of its own: customers, books, orders with their items. The orders have the untidy status values that the website shows, `'shipped '` and `'Paid'` among them. `mig test` in a copy of the bookshop passes.
- **M5.2-AC-28** Three broken copies of the bookshop fail, each with exit code 1 and the report that the page The proof loop describes:
  1. A part makes a column mandatory and gives the rows that exist no value: the part fails on the rows of the baseline.
  2. A snippet writes `varchar(10)` where `schema/` has `varchar(20)`: one difference, with both values.
  3. `schema/` has a column that no snippet adds: one difference, the column is missing in the migrated baseline.
- **M5.2-AC-29** A baseline with a ledger. A test on a real server migrates the baseline `1.0.0` with the first snippets of the bookshop only, writes a dump of the result with `pg_dump`, and uses the dump as a second baseline of the whole bookshop. The report says "with its ledger", the run applies only the snippets that the dump is missing, and the proof passes.
- **M5.2-AC-30** A copy of the bookshop with `postgresql.schema: Shop One` passes. Its baseline creates the schema.
- **M5.2-AC-31** The tests of the earlier milestones that migrate the bookshop, install it and compare the two use the functions of the proof. There is one implementation of each step.
- **M5.2-AC-32** The acceptance tests of `mig test` run in the workflow on Linux, Windows and macOS. The journal has the time that `mig test` takes for the bookshop on each.
- **M5.2-AC-33** The README of the bookshop describes its baseline. The status page of the website says that the proof loop runs, and without test data. The journal lists where the report differs from the examples of the page The proof loop.

## Open points

- Question 75: the form of a baseline, and what a baseline without a ledger means.
- A view that a baseline without a ledger has and that `schema/` no longer has stays, because no ledger knows it. The proof then reports it as a difference. On a real database this cannot happen: it is created by the script, which records its objects. The way out today is to take the view out of the files of the baseline.
- Whether a failed step should print the log of the ledger. The first version prints the statement and the message.
