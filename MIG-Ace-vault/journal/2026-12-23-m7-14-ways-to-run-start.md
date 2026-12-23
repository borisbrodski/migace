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

**The chart has three ways to run the phase start** (AC-01, AC-02 for the chart, AC-04, AC-08, AC-12, AC-14 without the cluster). The value `migace.start`:

- `init-container`, the default: the helper `migace.initContainers` gives every pod of the application an init container `migace-start` with the runner and `--phase start`. The pod runs with the service account of the chart (`migace.serviceAccountName`), so the check of the setup at `start` asks the cluster from inside a pod of the application and finds its own workload, also on a first install. No Job of `start`.
- `manual`: an init container `migace-wait` that runs `--wait` with the access `migace.wait` (a user that may read the meta table). No Job and no CronJob: no object of the chart names the user that migrates or its Secret.
- `job`: the Job of M7.10, and no init container.
- `migace.rolling: false` is for a project without rolling upgrades: the script runs whole, and there is no phase finish.
- `migace.install` is `auto` (the default: `--install` on `helm install`, not on `helm upgrade`), `always` or `never`.
- The application of the example has an access of its own (`database.user`, `database.passwordSecret`).
- The example has `values-automated.yaml` and `values-manual.yaml`.
- The plain YAML is that of the default way: `rbac.yaml`, `finish-cronjob.yaml`, `deployment.yaml` with the init container.

**A long part shows its progress while it runs** (AC-03, the runner). The Java runner passed the notices of a statement on when the statement had ended: a copy in portions said nothing for an hour and then everything at once. Now it reads the notices of the running statement once a second. The driver of PostgreSQL hands them over when they arrive: a test of the server stage measures it.

**A phase that fails in the middle** (AC-07, and AC-09 in the server stage), with the Java runner and its check on a real server: after a failed `start` the release before starts and the new one is refused with the snippet and the part; after the cause is removed, `start` goes on at the part that failed. After a failed `finish` the new release starts and the one before does not. Two messages of the start check were wrong and are corrected:

- After a failed `finish` the release before was told "The phase start … failed: …, part finish-2 … run the phase start". Now: "The schema "public" is being finished at s1:…: the phase finish of that migration script has begun, and it failed: 20260302-0900-book-indexes, part finish-2. This build has s1:…. A release that is older than the one that is being finished does not start any more: the phase finish may already have removed what it needs."
- On a database that a script without phases left, a failed first `start` gave the new release only the two fingerprints. Now it gets the snippet and the part there too.

## Still to do

- The guide for `manual` (AC-03), and the website pages for the three ways, `--install` and `--wait`.
- The cluster: the three ways, a failed `start`, a failed `finish` (AC-05, AC-06, AC-09), and the report for the owner from real runs (AC-15 to AC-17).
- The break series for all of it.
