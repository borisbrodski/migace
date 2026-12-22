---
type: journal
date: 2026-12-22
milestones: [M7.9]
---

# M7.9 The proof of rolling upgrades

The spec [M7.9](../specs/m7-9-proof-of-rolling-upgrades.md) is built, with its corrections C1 to C3, which came while the proof was built and have a section of their own at the end: for every release that can be running when an upgrade starts, `mig test` proves that the phase `start` takes nothing from it, and that the phase `finish` then leaves exactly `schema/`. A project without `ha.enabled` is not touched by any of it.

## Where the code is

| Part | Place |
|---|---|
| The comparison `old <= now`, with its rules | `core/src/schema/still-works.ts` |
| The range of releases, and the snippets up to a release | `migql/src/releases/ha-range.ts` |
| The keys `ha-relevant` and `definitions` of a release file | `migql/src/releases/release-file.ts` |
| The triggers of `schema/`, and the comment `-- @migace phase finish` above another statement | `migql/generators/postgresql/plan.ts`, `schema-folder.ts` |
| A run of one phase that stops after every part | `runPhase` in `databases/postgresql/src/proof.ts` |
| The settings `ha.baseline`, `ha.max-releases`, `ha.triggers.*`; groups of settings at any depth | `cli/src/settings.ts` |
| What the release files say for a command: the range, the compatible list, the checks | `cli/src/ha.ts` |
| `mig ha-baseline` | `cli/src/ha-baseline-command.ts` |
| `--ha-relevant`, `--not-ha-relevant`, the digests | `cli/src/release-command.ts` |
| The walks | `cli/src/ha-proof.ts`, called from `cli/src/test-command.ts` |

## How it works

- **The range** is the releases with `ha-relevant: true` from the HA baseline on: the HA baseline and every release that builds on it, directly or through others. A release of another line is not in it. The order is that of `based-on`, and where that leaves it open, that of the characters.
- **Nothing is assumed.** With `ha.enabled`, each of these stops every command that builds the script, with the command that repairs it: a relevant release and no `ha.baseline`; an `ha.baseline` that names no release file, or one that is not relevant; a release from the HA baseline on whose file does not say `ha-relevant`; a release of the range without a fingerprint. A project at a git revision is history: there nothing stops, and what is not known is left out.
- **The compatible list** of the script is the fingerprints of the range, each once. The option `--compatible` of M7.8 is gone.
- **A walk**, for a release R and a baseline of the dumps:
  1. The baseline is loaded. The script of a plan with only the snippets that R has runs on it, without a phase. Of the views and functions of `schema/` this plan has those that R's release file records with the same digest. Then the state of the upgrade in the meta table is made `finished` at the fingerprint of R's release file: the script that brought the database here is not the one of R, which nobody kept.
  2. The schema is read and kept.
  3. The script of the working tree runs with the phase `start`. The runner calls back whenever it leaves the statements of a part and the ledger has a new record. There the schema is read and compared: `kept <= now`. A finding is reported with the part after which it first appeared.
  4. The views and functions that R's release file records are compared with those of the plan, by their digests.
  5. The script runs with the phase `finish`. The schema is compared with `schema/` by `==`.
- **A walk is made once.** Two releases with the same snippets and the same views and functions in their state give the same walk; the second one gets the result of the first.
- **`ha.baseline` in the project file.** `mig ha-baseline` changes one value with the YAML library and keeps the rest of the file, with its comments. A release such as `1.10` is written in quotes; without them YAML reads the number 1.1, so a number is refused when the file is read.
- **`mig release <version> --ha-relevant` on an existing release** changes one line of the file, or adds it before `based-on`.
- **Triggers.** With `ha.enabled` and `ha.triggers.track`, the compile step reports every trigger of `schema/` that is not on `ha.triggers.allowed`: as a warning, as an error, or not at all. The message points to the website, `docs/zero-downtime#triggers`, which has the whole text of the design. A name on the list that no trigger has is a warning of the command, with the place of the list.

## What differs from the spec, and what is open

Each of these is a question for the owner, [110 to 115](../questions/open-questions.md):

- **The times are in the report only** (110). The file of `--output` is the script, which cannot carry a time.
- **The first release** (111). The commands stop for a missing HA baseline only once a release is relevant; `mig compile` stops for a release file without the key too.
- **A release is not compatible with itself** (112). Without this, a build at the released commit would give another script than the release file records.
- **The rules** (113). Five are stricter than the table of the design. A wider type fails, which the website said was safe; the page says now what is built.
- **The new version between the phases** (114) is not checked. The design says that it is.
- **What a walk lacks** (115): the test data of the snippets, the older text of a changed snippet, the older views and functions. And the comparison is made after every part, not after every snippet.

Other things to know:

- **The setting `compatible-with`** of the website is gone from the page and from the list of settings that are "not built yet": `ha.baseline` is what it became.
- **The editor** does not report triggers. The language server does not read `schema/`.
- **The simple checks of statements** (a drop, a rename, `not null`, a narrower type, as warnings and as a help for `mig make`) are not in the criteria and not built.
- **One line has no test:** a failure on the way from the baseline to a release, in step 1 of a walk. The same snippets have just run in the proof without phases, from the same baseline, so no project that I could write fails there and not before.

## How long the walks take

Measured on this computer with the bookshop, PGlite, every release marked as relevant:

| | Time |
|---|---|
| `mig test` of the bookshop without `ha.enabled`, before and after M7.9 | 5.1 to 5.7 s before, 5.4 to 5.5 s after: the same within the noise (M7.9-AC-18) |
| One walk that passes | 0.8 to 1.2 s |
| `mig test` with the HA baseline 1.1.0, four walks, two of which stop at the first pass | 7.1 to 9.8 s |

A walk costs about as much as the proof of one baseline. With the default limit of 7 releases, the walks add less than 10 s to the proof of the bookshop.

**The bookshop as a rolling project.** Its snippets were written without phases. With every release relevant and the HA baseline 1.1.0, the walks from 1.1.0 and 1.1.1 fail, and they name four parts of the release 1.2.0: the foreign key and the mandatory column of `order-status`, the check constraint of `book-price-check`, and the wider type of `order-total-bigint`. From 1.2.0 and 1.2.1 the walks pass when the rename of `customer-email` is of the phase `finish`. The bookshop itself stays a project without `ha.enabled`.

## Tests

- **The rules**, 22 tests in `core/test/still-works.test.ts`, written before the code: one per rule, and the changes that are allowed.
- **The range and the release file**: `migql/test/releases/ha-range.test.ts`, 8 tests; 8 more in `release-file.test.ts`.
- **Triggers and the comment**: `migql/test/plan/ha-triggers.test.ts`, 5 tests; one more in `schema-folder.test.ts`.
- **The commands**: `cli/test/ha.test.ts`, 38 tests: the compatible list, the HA baseline, `mig ha-baseline`, the limit, `mig baseline`, triggers. Seven more in `release-command.test.ts`, ten in `settings.test.ts`.
- **The walks**: `cli/test/ha-proof.test.ts`, 19 tests on a small project whose state at a release is built once per file.
- **The bookshop**, slow stage: `cli/test/ha-bookshop.slow.test.ts`, 14 tests, one for each rule of M7.9-AC-08, and the walks from every release. `mig baseline --at` with an HA baseline is in `revisions.slow.test.ts`.
- **Deliberate breaks**, in a copy: `tools/break-series/breaks/m7-9-rules-and-range.json`, 40 breaks, and `m7-9-commands-and-walks.json`, 72 breaks. Of 116 breaks 110 were noticed at first. The six others:
  - Three showed code that was not needed, and it is gone: the snippets that a release lists as changed in "the snippets up to a release" (a release before it lists each as new); a line that put an empty list of definitions on one line, which the YAML library does anyway; and the fingerprint in the meta table of a walk, where the state of the upgrade alone decides.
  - Three showed a missing test. One was the walks from two baselines of the dumps. Two were the views of a release in its state: the first test of them could not tell whether the views were there, because the baseline had them anyway. The test now has a view that comes with a later release, and a part that needs it.
  - The older break files `m7-4-fingerprint.json` and `m7-8-phases.json` were brought up to date; the two breaks of `--compatible` went with the option.

## The corrections C1 to C3

From the owner's answers of 22 December, see [Answers after M7.5](../decisions/answers-after-m7-5.md).

**C1: the start check sets no savepoint.** `MigAceCheck` sends two statements that only read. The first asks the catalog, the second reads the meta table and is sent only when the first says that the table is there and may be read.

- With a schema, the question reads `pg_namespace` and `pg_class` by the names as texts, and asks `has_schema_privilege` and `has_table_privilege` with the oids it found. No part of it fails for a schema or a table that is not there. `to_regclass` with a schema in the name was not taken for this case: it fails with "permission denied" for a schema that the user may not use.
- Without a schema, the table is looked up as the connection finds one: `to_regclass` of the quoted name, along the search path, which leaves out a schema that the user may not use.
- The answers: `there`; `no ledger`, which is a `SchemaOutOfDateException` with the text of before; `no usage` and `no select`, each a `SchemaCheckException` that names the missing right. Before, a missing right was the error of the database, and it ended a transaction of the caller.
- The savepoint of M9.2 and the way of M7.8-AC-17 are gone from the code. The connection that the Java tests play throws on every savepoint call, for every test.
- On a real server: `migql/test/server/CheckInATransaction.java`, a program that the server stage starts as a source file with the JAR of the runner. It opens a transaction, writes a row, runs the check on a connection that throws on every savepoint call, writes a second row and commits. The test runs it for a database without the table, for a schema that is not there, for a user without `select`, for a user without `usage`, and for a schema that is up to date and one that is behind. Both rows are there each time.
- **Savepoints elsewhere.** The Java runner, the reference runner, the launcher (`mig`), the Gradle plugin and the samples set none. Two things were found and stay, each on a database that MIG-Ace owns, never in a transaction of an application:
  - The writer of the test rows of the proof, `databases/postgresql/src/test-rows.ts`, sets `savepoint migace_row` before a row that PostgreSQL may refuse, while it holds the rows of tables whose foreign keys form a ring in one transaction (M6.4). It runs on the temporary database of `mig test`, `mig baseline` and `mig make`.
  - The migration script has ten PL/pgSQL blocks with an `exception` part, in `migace_begin`, `migace_blockers`, `migace_step`, `migace_object` and `migace_objects_end`. Such a block is a subtransaction inside the server. They are how a run records a part that failed and goes on to its end (M4.4), waits for a lock and tries again, and drops and creates objects that depend on each other. A run of the script is a session of its own.

**C2 and C3: the checksum of Node in the Gradle plugin.** `migace { nodeChecksum = "<sha256>" }`.

- When it is set, the archive must have it, for every version and every address, also for the version of the plugin. No list of checksums is fetched then. Capital letters are taken; anything that is not 64 hexadecimal digits stops the build before a download.
- `nodeDistUrl` with a `nodeVersion` that is not the one of the plugin, and without `nodeChecksum`, stops the build before any download and names the setting and the archive. The version of the plugin from a mirror is checked against the checksums of the plugin, as before. Another version from the Node project itself still takes the list of the Node project.
- The check comes after the two that need no download: a Node that is unpacked already is used, and offline the build says that Node is not downloaded.
- One checksum names one archive, the one of the system the build runs on. A build for several systems sets it per system; the website says so.

**The criteria tool** reads a correction as a criterion now: `M7.9-AC-C1`. M7.8-AC-17 is in its list by hand, as replaced.

**Tests of the corrections.** Java: 161 tests, lines 97 %, branches 95 %, mutation score 98 % (242 of 248), no surviving mutation in the check. The plugin: five more unit tests and one more build with TestKit; two builds changed. Deliberate breaks: `m7-9-corrections.json`, 14 breaks, all noticed; two of them prove the builds with TestKit, which run in the task `functionalTest`. `m7-9-check-on-a-server.json`, one break for the test on a real server, noticed. This computer has PostgreSQL 14 only, and the server stage needs 15 or newer, so that break ran with the same test and a configuration without the check of the version; the workflow runs the test on PostgreSQL 18.
