---
type: journal
date: 2026-12-23
milestones: [M7.14]
---

# M7.14 Ways to run `start` in a cluster

The spec [M7.14](../specs/m7-14-ways-to-run-start.md) is **in work**. This note says what is built and what is still to do; it is finished with the milestone.

## Built so far

**An install into an empty database is a decision of the caller** (AC-10, AC-11, AC-13, and AC-12 without the chart).

- The script has the parameter `install`. On a schema without a ledger and without a table, a run without `install=yes` changes nothing and stops: "The schema public of the database shop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty()." A database with a ledger ignores the parameter; an install that failed in the middle goes on without it.
- The Java runner takes `--install`. `MigAce.forSchema(…).installIfEmpty()` allows the install for `migrateIfRequired()` and `migrateStart()`.
- The start check tells an empty schema from one that has tables and no ledger, with one question to the catalog as before, and says how an install is allowed.
- The proof of `mig test` installs as before: every database of the proof is built by the proof (`INSTALLS` in `databases/postgresql/src/proof.ts`).
- The samples say it: the Spring Boot sample installs with `bookshop.database=install`, the plain one with `./migrate.sh … --install`; the tests of the samples start on an empty database with it, and one test of each shows the stop without it. These tests need PostgreSQL 15 and the network and were **not run on this computer**; the workflow runs them.

**The runner can wait** (the runner part of AC-02). `--wait` runs the check of `--check` again and again, every two seconds, until the database suits the script; it prints one line when it starts to wait and one for each change of what it sees, also while the database cannot be reached. `--wait-timeout <seconds>` ends the wait with the exit code 1; without it there is no limit. It sends nothing but the select of the check.

The script of every project changed once more (the parameter), and with it its fingerprint.

## Still to do

- The chart: the value `migace.start` with `init-container`, `manual` and `job` (AC-01, AC-02, AC-04), `--install` on `helm install` (AC-12), the check of the setup in a pod of the application (AC-08), the two sets of values (AC-14).
- The guide for `manual` (AC-03), and the progress of a long part.
- The server stage: a failed `start` and a failed `finish` leave the releases of the range able to start (AC-07, AC-09).
- The cluster: the three ways, a failed `start`, a failed `finish` (AC-05, AC-06, AC-09), and the report for the owner from real runs (AC-15 to AC-17).
- The break series for all of it.
