---
type: spec
status: open
---

# M7.33 What a run says

Seventeen findings of the tester's round of 31 December in which MIG-Ace does the right thing, or nearly, and says the wrong one; see the [journal](../journal/2026-12-31-the-third-test-round.md). A host acts on these words: ends a session that is in nobody's way, calls the developers about a build that is right, or reads success where an upgrade stays open.

## The second line of an error

PostgreSQL names the row or the object in the detail of an error: `Key (email)=(ada@example.org) is duplicated`, `policy own_policy on table book depends on column author`. The script keeps the detail in the ledger and prints the message alone. For a statement outside a transaction it is the other way round: the runner prints it, and the ledger lacks it.

- **M7.33-AC-01** A failed part prints the detail and the hint of PostgreSQL below its message, except where they can hold the values of rows: for an error of the classes 22 (a value that does not fit) and 23 (a constraint that a row breaks) the run prints a line that says that PostgreSQL named the row, and the query that shows it from the ledger. The run parameter `show_rows` (`--show-rows`; provisional) prints them. The reason is the one of the answer to question 61, which keeps the statement of a blocking session out of the ledger: the output of a run goes to logs of builds and of pods, where data of persons does not belong; the ledger is in the database, where the data is. `status` on a database whose last run failed shows the same lines.
- **M7.33-AC-02** A runner tells the script the detail and the hint of an error with its code and message (`tellTheError`, a rule of the client contract), so that the ledger has them for a statement outside a transaction too.

## What stops `finish` is found at `start`

A policy, a generated column, a rule or a trigger `update of` of an administrator uses a column that a release renames or drops. `start` ends well. `finish` fails, when the new version already runs, and names nothing.

- **M7.33-AC-03** Before the phase `start` changes anything, and in a run without phases before its first part, the script asks the catalog what depends on each column and table that the run will take away, beyond what M7.28 takes away and brings back by itself. Where something does, the run is refused with the names, the kind of each, and the two ways: take it away for the upgrade and bring it back afterwards, or, for an object that the project should own, put it into `schema/`. A dry run and `status` say the same. The page `views-functions-triggers.md` says what is found before and what PostgreSQL refuses in the middle.

## Who is in the way

- **M7.33-AC-04 Only a statement that waits for everybody says so.** The sentence "waits for every transaction of this database that began before it" stands at a statement that PostgreSQL lets wait in that way, such as `create index concurrently`, and not at one that merely runs outside a transaction, such as the copy of a rename; a step of the plan says which kind it is.
- **M7.33-AC-05 A run that waits names the sessions that hold it up and no other.** `migace_blockers` names today every session with a lock on any table of the schema, read after the try has ended, so that the statements of the application that queued behind the run are named as holders: 55 entries in a cluster, of which one was the report to end. It names the sessions that hold a lock in a mode that conflicts with what the step asks, on the tables that the step names (`PlanStep.tables`, and the table of a portion), whose transaction began before the try. A test with a report on `book` and four sessions that read other tables: the report alone is named. Where the list is long, the oldest five and a count.

## Refusals that say what is the case

- **M7.33-AC-06 The phase `start` on a database that another release has started.** "The upgrade to 1.1.0 (s1:…) is started and not finished. Run the phase finish of its script first, then the phase start of this one." Nothing about fingerprints that the database does not hold, and nothing about another script.
- **M7.33-AC-07 The phase `start` on a database behind the compatible releases.** The message names the release of the database with its fingerprint, which the meta table has; says that it is older than the releases from which this one can be reached without downtime; names those; and says the two ways: go to one of them first, with its script, which `status` judges; or upgrade with the application stopped. The sentence about "another script: one that was built before a release" stays for a database whose fingerprint and release no release file knows, and only there.
- **M7.33-AC-08 "Install an older version first" names a release that takes the database.** The message names the release at which the baseline stands. An installation of another line has snippets that this release lacks, so the named release refuses it too, and the host is sent in a circle. The script knows for each snippet the first release of its line that has it; the message names the oldest release that still has every snippet the database lacks and has every snippet that the ledger records, and says that it does when there is none. `mig archive` and `mig baseline` warn when a release file of the project has a snippet that the new baseline release lacks: the installations at these releases will need the way through that later release, named.
- **M7.33-AC-09 An old script on a database in the middle of an upgrade.** The runner sends nothing when the database holds the fingerprint of its script, and says "The database is up to date", with the code 0: for the script of a release without phases while a later release is started, because its query behind `-- @migace stored-fingerprint` does not read the key `phase`; and for any script after a `start` of a later release that failed. The query of every script reads the state of an upgrade and of the last run, and a runner sends the script whenever the database is not at rest at this script, so that the script gives the refusal that M7.31 built. `psql` says the right thing already; a test holds the runner, `psql` and the library against each other for `start`, `finish` and a full run in both cases.
- **M7.33-AC-10 The pages of a refusal are held by the tests of M7.32-AC-02:** *A database that is too old for a release* and the page of the messages show the texts of AC-06 to AC-08 as blocks that a test compares.

## A run that ends without its own word

- **M7.33-AC-11 The session of a run is ended by the server.** The runner prints "This connection has been closed.", a sentence of the driver about a call after the end: in `send()` of `MigAce.java` the reading of the notices in `finally` throws a second exception that takes the place of the first. The first one is kept. The runner says: what the server said (`terminating connection due to administrator command`, or that the connection was lost), which part was in work, that the database is between two releases and well, and that the same command goes on from there. The same for the library, as the cause of its exception.
- **M7.33-AC-12 A run that died with nothing to do.** It stays `running` in the table of runs until the next release, because every later run finds the fingerprint of its script and sends nothing. A runner that finds a database up to date asks in its one query whether a run is recorded as going on, and whether the lock of a run is free; where both, it sends the statement of the script that marks such runs as `interrupted`. `status` names a run that is recorded as going on, and says whether one is.

## Behind a pooler

- **M7.33-AC-13** The page *Which address a migration takes* lists the errors of a run through a pooler in transaction mode by their kind and not one by one: an error that names `pg_temp`, a function or a setting `migace…`, an empty name (`""`), or an empty number. The two messages about `migace.parameters` end with a sentence for this case: where the parameters were given as the page says, the run goes through a pooler. The script never tries to write an empty state into the meta table.
- **M7.33-AC-14** A run that was refused or failed behind a pooler, and every message that says "start the same run again with the right address", says what the page says further down: if the next run waits, a session of the pooler still holds the lock of this run; the line of the waiting run names its process number; end it. A run that waits names a holder that is idle and came through another address as "a session that a pooler kept". The page says that behind some poolers this has to be done more than once, with the reason.

## What the log brings back

- **M7.33-AC-15** The statements in the log that bring a view or a routine of an administrator back also bring: its triggers (`instead of`), its rules, the option `with grant option` of a right, a `revoke` from its own owner, the rights and comments on single columns, and the defaults of the columns of a view. What they cannot bring back, a right that another role passed on, the log names in a line of its own, so that nothing is missing without a word. A test on a server for each row of this list, on the oldest and the newest PostgreSQL.

## Pages and the library

- **M7.33-AC-16 The query of the page.** The block "You can query them like any table" of `running-migrations.md` names columns that the table does not have. It is corrected, with the detail of the error among its columns, and a test runs every block of SQL of the website that reads the ledger against the ledger of a real run. A block that is an example and not a query is marked so.
- **M7.33-AC-17 The library and an open transaction.** `MigAce.forSchema(connection, …)` on a connection with a transaction of the caller commits it, by `setAutoCommit(true)`, also when there is nothing to migrate and when the run is refused. The library refuses such a connection before its first statement, with a message that says why: a migration commits each statement on its own, and would commit what the caller has not. The page and the README of the client say it beside the example with the `EntityManager`, which is changed so that it works.
