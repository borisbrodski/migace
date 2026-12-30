---
layout: ../../layouts/Doc.astro
title: What exists today
description: The implementation status of MIG-Ace - which features are built and tested, which are specified and next, and which are designed but not started.
lead: This site describes MIG-Ace as it will work. This page says how much of it exists. State of 22 December 2026.
audience: both
---

## In one paragraph

The language, the generation of SQL for PostgreSQL, the migration script with its ledger, the install of a new database, the replacement of views, functions and triggers, data parts in portions with an expected number of rows, and the Java runner are built and tested on Linux, Windows and macOS. `mig compile`, `mig config`, `mig test`, the proof loop with test data, `mig baseline`, `mig make`, and `mig release` with the guard of released snippets, and `mig archive` work in a project; `mig ls` is designed and not built yet. Nothing is released yet. The npm package `migace` is built and tested from the repository; on npm, version 0.0.1 only reserves the name, and the first version with the command will be 0.1.0. The [Gradle plugin](/docs/gradle-plugin/) is built and tested from the repository and not published yet.

| Status | Meaning |
|---|---|
| **Built** | The code exists and its tests pass in every build. |
| **Specified** | Decided and written down with acceptance criteria. It is built next. |
| **Designed** | Described on this site and in the design notes. Not started. |

## The language

| Feature | Status |
|---|---|
| Snippet files, parts, and the statements `create table`, `alter table`, `create index`, `update`, `delete`, `insert`, `upsert` | Built |
| [Exact names](/docs/statements/#names): the case you write is the case you get | Built |
| [Actions](/docs/actions/): the five of the first catalogue | Built |
| [Conditions](/docs/conditions/) on the schema, on data and on the history, and names under `let` | Built |
| `verify-before`, `verify-after`, `stop`, [native SQL](/docs/native-sql/) | Built |
| A JSON Schema for every YAML and JSON file of MIG-Ace, as files of the project: [`mig schemas`](/docs/commands/#mig-schemas) writes them into `.migace/schemas/`, and `mig make`, `mig release` and `mig compile` put a reference to them into the files they write, for editors without the MIG-Ace extension and without a network | Built; every file of the bookshop and of the samples is validated against them with a plain validator |
| Conditions on parts only, `retired` on a single part | Built |
| [Types](/docs/statements/#types) with names of several words, and their short names | Built |
| What happens to a deleted row: `on delete` of a foreign key | Built |
| `former-names` for a renamed part or snippet | Built |
| Conditions that name a release: `ran … from 1.2.0` | Designed |
| `batch` and `expect-rows` with named bounds for large [data migrations](/docs/data-migrations/) | Built |
| The [questions about the schema](/docs/conditions/#what-you-can-test): constraints, sequences, whether a column may be empty, its type, whether a table has rows | Built |
| A [native part](/docs/native-sql/#the-functions-a-native-part-may-call) calls only the functions that come with PostgreSQL, also in a `do` block | Built; checked against the functions of the version of the project, 15 to 18 |
| A native part does not [change a view, a function, a procedure or a trigger](/docs/native-sql/#what-a-native-part-may-not-change), nor use `cascade` | Built |
| A [description](/docs/snippets/#descriptions-for-the-administrator) for every snippet and part, as comments in the script and in the log of a failed part | Built |
| A text for administrators for every construct: lock, rewrite, what a failure leaves behind | Built; the script adds it to the description of every part, and `mig make --doc full` writes it into the snippet |

## From snippets to SQL

| Feature | Status |
|---|---|
| SQL for PostgreSQL from every statement and every action | Built |
| Reading a PostgreSQL schema into a model, comparing two models, the [fingerprint](/docs/desired-schema/) | Built |
| Materialized views with their columns, query and indexes in the model and the comparison | Built |
| A note for every kind of object that the comparison does not read, such as composite types | Built |
| A finding when two names differ only in case | Built |
| Other databases | Designed |

## The migration script and the ledger

| Feature | Status |
|---|---|
| One [migration script](/docs/running-migrations/) from all snippets, with the ledger tables | Built |
| A failure is recorded in full, nothing after it runs, the next run continues at the statement that failed | Built |
| Tested on PostgreSQL 15 and 18: two runs at once, a connection lost after any statement, waiting for locks | Built |
| [One schema](/docs/running-migrations/#one-schema-and-nothing-else) per run, and a session that is left as it was | Built |
| Every attempt in the ledger, also one that never ended; [limits](/docs/running-migrations/#limits) as parameters | Built |
| [Views, functions and triggers](/docs/views-functions-triggers/) replaced by a run, only where they changed | Built |
| [Installing](/docs/first-run/) on an empty database | Built |
| Adopting a database that existed before | Designed, after the first version |
| [Release files](/docs/releases-and-branches/): `mig release <version>` writes one per release, `--dry-run` checks without writing | Built |
| A release file [keeps what the release shipped](/docs/releases-and-branches/#what-a-release-keeps): the snippets as their files had them, and the views, functions, procedures and triggers; a copy that was edited stops every command; `mig release <version> --at <revision>` completes a file from before | Built |
| Protection of released snippets: an edit is a warning while you work and an error in `mig test` and `mig release`; [`changed: <reason>`](/docs/fixing-mistakes/) allows it | Built |
| [A release that shipped a part which fails somewhere](/docs/shipped-a-mistake/): `mig test` upgrades a database on which the release stopped at a repaired part; the script says why an edited part is not run again; a rolling upgrade is [refused on a database where an upgrade failed](/docs/host/upgrade-failed/), and one run with the application stopped brings it to the new release | Built. Nine scenarios play it on a real PostgreSQL: each with a database that was never at the release, one where the part ran, one where it failed, one that an administrator repaired, and one that skips the release |
| A release fails when a snippet of an older release is gone | Built for the release files in the tree; a release on a branch that was never merged is not found yet |
| The order of snippets by release line, and the proof of every upgrade path between releases | Designed |
| The phases `start` and `finish` for [upgrades without downtime](/docs/zero-downtime/): `phase: finish` on a part, `--phase`, `migrateStart()` and `migrateFinish()`, the state of an upgrade in the database, and the start-up check of both versions during it | Built for a project with `ha.enabled` |
| The proof of a rolling upgrade: for every release that can be running, `mig test` runs the start phase and checks after every part that the release still works, then the finish phase, which must give `schema/`; views and functions of a release must stay as they were; `mig ha-baseline`, `mig release --ha-relevant`, and the settings for triggers | Built. The proof does not check that the new version works between the two phases, and the walks run without the test data of the snippets |
| [`mig ha enable`](/docs/commands/#mig-ha-enable): switches rolling upgrades on in a project that exists, with the status of every release, the HA baseline and the proof, tried in a copy of the project first | Built. Switching off stays [by hand](/docs/switching-rolling-upgrades/#switching-off) |
| [`column-rename`](/docs/zero-downtime/#renaming-a-column) and [`drop column`](/docs/zero-downtime/#dropping-a-column) split over the two phases by MigQL, with a trigger of MIG-Ace that keeps both names of a column equal | Built for a project with `ha.enabled`; a list of cases proves the trigger on a real PostgreSQL |
| In a rolling upgrade, indexes are built without blocking writes: the indexes and unique constraints of a renamed column, read from `schema/`, and every `create index` and unique constraint of a start part; the editor and `mig compile` say [where the result differs from the part](/docs/zero-downtime/#what-mig-ace-generates-instead) | Built for a project with `ha.enabled`. Measured on a table of a million rows: a write waits 0.1 s at most during a rename, for a portion of the copy. Not built this way: the index of a primary key, `unique` in `add column`, an index in native SQL |
| The proof of the new version before the finish phase: `schema/` must find what it needs after the start phase, and the test rows of the later snippets must be accepted | Built |
| `phase: finish` written by `mig make`, and a change of a type as an action over the two phases | Designed |
| [Rolling upgrades in Kubernetes](/docs/host/kubernetes/): in a cluster the runner asks the API before `finish` goes on, and stops while a pod of the setup carries another fingerprint; `start` looks at the setup; an application proves the marks of its own pod; `--namespaces`, `--no-cluster-check`, `--strict-setup` | Built; tested with recorded answers of the API, and on a real cluster |
| The Helm chart with three ways to run `start` (an init container in every pod, a host by hand while the pods wait, a Job), the CronJob of `finish`, the rights in the namespace and the helpers for a pod template, and the default way as plain YAML; under the level `restricted` of pod security | Built. Tested as Helm renders it, and on Kubernetes 1.34 (k3s in Docker, `npm run test:cluster:docker`): in each way a first install, a rolling upgrade of the Spring Boot sample with three replicas under a client that reads and writes, a `start` and a `finish` that fail in the middle and go on after the repair, every refusal of `finish`, and the removal. Not tested on [OpenShift](/docs/host/openshift/) itself |
| An install into an empty database only when the caller allows it: `install=yes`, `--install`, `installIfEmpty()`; the chart allows it on `helm install` | Built; tested on PGlite, on real servers, with the samples and on a cluster |
| The runner waits for the database (`--wait`, `--wait-timeout`), and prints the progress of a long part while it runs | Built; tested with a scripted database and on a real server |

## Running it

| Feature | Status |
|---|---|
| The contract that every runner follows, as test cases that a runner in any language can use | Built |
| The Java runner, as a library and as a program | Built, not published |
| The option `--phase` | Built |
| The options `--adopt` and `--maintenance` | Designed |
| A [Spring Boot sample](/docs/spring-boot/) and a plain Java sample that use MIG-Ace by coordinates and version from a staging folder; their JARs are started against a real PostgreSQL in a test: install, upgrade with rows, refusal of a schema that is behind | Built |
| The [Gradle plugin](/docs/gradle-plugin/): the commands as tasks, `check` proves the migrations, the script and its fingerprint file in the JAR; Node from the computer or downloaded with a checksum, npm or pnpm, offline mode; tested on Gradle 8.5 and 9.8 on Linux, Windows and macOS | Built, not published |

## The tool for developers

| Feature | Status |
|---|---|
| The language server, `mig ls --stdio`: explanations on hover with the text for administrators, completion, go to the snippet and the part of a `ran` condition, the warning at an edited released part, every finding of `mig compile` for the text that is typed, hints for a `start` part with rolling upgrades | Built |
| Quick fixes: `changed:` with the cursor behind it, a `uid` for a snippet without one, `former-names` for a part that got another name, `phase: finish` for a hint of rolling upgrades, a `todo`, a literal block, the action in place of a statement | Built |
| The extension for VS Code: one language server for each project, in the version that the project has installed or else the one of the extension; the commands `compile`, `test` and `make` in the palette; release files and archived snippets read-only; a mistake in `migace.yaml` shown in the file | Built; tested in a real VS Code on Linux, Windows and macOS, and as a packed `.vsix` file with a sample project. Not published in the marketplace |
| [The names of tables and columns](/docs/editor-support/#errors-while-you-type) in a snippet, as they are when a run reaches each part: a wrong name is an error with the names that are close, in MigQL and in native SQL, and tables and columns are completed with their types. The state before a snippet is built in a PostgreSQL in memory and kept in `.migace/state/`; the phases of a rolling upgrade count; a switch and two limits | Built; an edit on a schema of 200 tables gives checked names in under a second, measured in a test. Completion inside native SQL, and of constraints, indexes and sequences, is designed |
| Completion and hover in `migace.yaml` without a YAML extension | Designed |
| [The proof loop](/docs/proof-loop/) and `mig test`: baselines, migration, test data, comparison, second run, install | Built |
| [`mig make`](/docs/generated-snippets/): snippets written from the difference, one per table, with questions or `todo`, checked after writing | Built; with an LLM configured, it groups, names and describes the snippets and parts, and gives their test data realistic values |
| Test rows that pass a check constraint, with a value that `mig make` reads from the check, takes from an LLM or asks for | Built |
| [Tables that point to each other](/docs/test-data/): their rows in the proof and in a baseline, and their snippets | Built |
| [Test data](/docs/test-data/) in the proof, generated values and the coverage rule; `mig baseline` makes the first baseline | Built |
| Realistic rows from an [LLM](/docs/configuration/) in a new baseline; only the schema is sent to it | Built |
| `mig compile` and `mig config`, the project file `migace.yaml` and the sources of the [settings](/docs/configuration/) | Built |
| The [npm package](/docs/getting-started/#without-gradle-the-npm-package) `migace` with the command `mig`: one package with exact versions of its dependencies, installed and run in a test on Linux, Windows and macOS | Built; not published yet |
| `mig release` | Built |
| The [fingerprint](/docs/desired-schema/#the-fingerprint) as the digest of the migration script: in the script, in the fingerprint file of `mig compile`, in the release file, and stored by a run | Built |
| [The first check](/docs/running-migrations/#the-first-check) of the runner: a database that holds the fingerprint of the script gets no statement; `--always` | Built |
| The fingerprint of the script in the row of every run | Built |
| The [check at the start of an application](/docs/running-migrations/#the-check-at-application-start): `MigAceCheck.forSchema(dataSource, "public").verify()` in a small library of its own, and `MigAce.forSchema(…).migrateIfRequired()` in the runner; the script writes the state of its run into the meta table | Built, not published |
| A released snippet whose file is gone stops every command that builds the script | Built |
| The check that a [baseline is a settled state](/docs/proof-loop/#a-baseline-is-a-settled-state), in `mig baseline --release`, `mig baseline --at` and `mig archive`, with `--accept-unsettled` | Built |
| Other names of functions in [statements](/docs/statements/#values-and-expressions): `len`, `char_length`, `substr`, `nvl`, `ifnull`, `ucase`, `lcase`; `mig make` writes the spelling that the project uses most | Built |
| The name of a released snippet in the release file; a released snippet with another name is [reported like an edit](/docs/fixing-mistakes/#moving-a-snippet) | Built |
| A baseline stands at a release: `mig baseline --at` refuses a revision with a snippet that no release lists | Built |
| [Moving the baseline](/docs/proof-loop/#moving-the-baseline) with `mig baseline --release <release>`, and [a concrete upgrade path](/docs/proof-loop/#a-concrete-upgrade-path) with `mig test --path`, both from the release files without git; `mig baseline --at <revision>` and a git revision in a path read the project from git | Built |
| [`mig archive`](/docs/releases-and-branches/#archiving-old-snippets): the snippets that the baseline records move to `archive/<year>/`, and the script leaves them out | Built |
| The other [commands](/docs/commands/): `mig ls` | Designed |

## Known defects in what is built

A review of the code found three defects, corrected since 28 November 2026. A test on the workflow found a fourth, corrected on 29 November 2026. A fifth was found while `mig baseline` was built and corrected on 5 December 2026. A sixth was found by the first round of an independent tester and corrected on 29 December 2026. Each has a test that shows the defect on the code before:

| Defect | Corrected |
|---|---|
| A run did not look for its ledger in its own schema only | A run finds its ledger, its lock and its objects in its own schema only. |
| A run that failed at a statement outside a transaction kept its lock | The end of every run gives the session back as it was: no lock, no function, the search path and limits it had. |
| Two column names that differ only in case, and that are also keywords, got the same checksum | A name counts with its characters, wherever it stands. |
| A step that waited for a lock could name a session of another database on the same server as the one that held it | The run looks at the locks of its own database only. |
| After a character outside ASCII, such as the á of "Pedro Páramo", a SQL file was split into statements at the wrong places | A file of `schema/` and a baseline are split where PostgreSQL's parser says, counted in characters. |
| `mig baseline` did not return for a schema for which the dump sends a statement of more than 8 KiB, such as the list of about 600 tables or the columns of a very wide table, and said nothing | Found by the first test round, corrected on 29 December 2026: the dump of the PostgreSQL in memory gets a long statement as one message. The defect is in the dump tool of PGlite and known to its makers (issue 1340 of `electric-sql/pglite`); MIG-Ace works around it until a version with the correction is taken. See [the sizes that were tried](/docs/quality/#the-size-of-a-schema). |

## How it is checked

Every build runs the tests on Linux, Windows and macOS. [How MIG-Ace is tested](/docs/quality/) has the numbers.

## Follow the work

The code and the design notes are public:

- [The repository](https://github.com/borisbrodski/migace)
- [The design notes](https://github.com/borisbrodski/migace/tree/main/MIG-Ace-vault), with every decision and its reasons
- [The roadmap](https://github.com/borisbrodski/migace/blob/main/MIG-Ace-vault/roadmap.md)
