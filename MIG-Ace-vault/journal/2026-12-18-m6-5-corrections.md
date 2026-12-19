---
type: journal
date: 2026-12-18
milestones: [M6.5]
---

# M6.5 Corrections after the review of M5.5 to M6.4

The spec [M6.5](../specs/m6-5-corrections.md) corrects the four findings of the [review of 18 December](2026-12-18-review-of-m5-5-to-m6-4.md) and builds the owner's [answer to question 90](../decisions/answers-after-m6-4.md). This note grows until the full mutation run is done.

**State:** everything is built except the full mutation run with the command package (AC-08 to AC-11). It takes a day or two and was started after the first push.

## The lists of built-in functions (AC-01 to AC-07)

Built. `migql/generators/postgresql/built-in-functions.ts` has a list for each of PostgreSQL 15, 16, 17 and 18, and `WRITTEN_FROM`, the exact version of the server that each list was written from. A project is checked against the list of its `postgresql.version`, and the message names that version.

| Version | Server the list was written from | Names |
|---|---|---|
| 15 | 15.20 (Ubuntu 15.20-1.pgdg22.04+1) | 2,647 |
| 16 | 16.16 (Ubuntu 16.16-1.pgdg22.04+1) | 2,695 |
| 17 | 17.12 (Ubuntu 17.12-1.pgdg22.04+1) | 2,720 |
| 18 | 18.7 (Ubuntu 18.7-1.pgdg22.04+5) | 2,788 |

The four servers are the packages of the apt repository of the PostgreSQL project (PGDG), unpacked without installing them, their SHA-256 checked against the list of packages of the repository.

The functions of AC-06: `any_value` comes with 16, `to_bin` with 17, `uuidv7` with 18. From 16 to 17 twelve names also leave the catalogue.

### The finding of the review had another cause **(deviation from AC-02)**

The review found `binary_upgrade_set_next_attribute_versions` in the list of 15, not on its PostgreSQL 16.15 and not in the source of PostgreSQL, and concluded that the list of 15 came from a build of a distributor. That is not so:

- The committed lists of 15 and 18 were written from the packages of the PostgreSQL project in M4.8. Written again now from 15.20 and 18.7, both come out the same, name for name.
- The name is in all four servers of the PostgreSQL project: 15.20, 16.16, 17.12 and 18.7. It is in the PGlite of MIG-Ace too, whose list is the list of 18.
- The review's server was 16.15, one minor release older than 16.16. The function came with a minor release.

So AC-02, "the name is in no list", cannot hold: every list has it, and a test says so. No name left a list. What was built in its place, as the least surprising choice, and asked as [question 94 (first written as 91)](../questions/open-questions.md):

- A list is right for the minor release it was written from, and it says which one.
- The server test (`migql/test/server/built-in-functions-on-server.test.ts`) fails when the server has a name that the list lacks. It fails too when the list has a name that a server of the same or a newer minor release lacks; the message then says that the server may be a build of a distributor and gives its `version()`. A server of an older minor release may lack names of the list: the review's 16.15 passes.
- The job `postgresql-functions` of the workflow installs 15 to 18 from the PGDG repository every night, writes the lists again, fails when the file changes, and runs the server test on each version. When a new minor release brings a function, the job fails once, and the lists are written again with `tools/postgresql-functions.mjs`.

What it means for a project: a project on an older minor release can call, in native SQL, a function that only a newer minor release has. The script then fails on that server with the message of PostgreSQL. Such functions are rare; this one is an internal function of `pg_upgrade`.

A version above the highest list takes the highest list, and the message still names the version of the project (`which PostgreSQL 19 does not have`). A version below 15 was an error of the setting before.

## The time of the tests (AC-12 to AC-18)

### Where the time went

Measured with one timer around each step:

- **Every `mig` command started a database only to ask for its version.** `projectOf` calls `describe()` of the database provider, which started a PGlite instance, 0.9 seconds, also for `mig config`. The 44 tests of the settings took 55 seconds for that reason. The answer is now kept for the process.
- **A new PGlite instance takes 0.87 seconds, a copy of one 0.18.** Most of the start is the creation of a new cluster. `PGLITE.create()` now keeps the files of the first, unused cluster and starts every later database from a copy. The first database of a process costs 0.06 seconds more; every later one is five times as fast. This is product code: `mig test`, which starts several databases, went from 4.4 to 1.35 seconds on the bookshop, `mig compile` from 2.0 to 0.35.
- **In a round trip, installing a schema by the script took 60 % of the time.** Of 158 seconds for the 182 cases: 96 for the two installs of each case (0.29 seconds each), 18 for dropping the schema, 23 for the run of the generated snippets, 6 for compiling them. Most cases start from the same schema, and each schema *after* is reached by three cases. The harness (`cli/test/make/round-trip.ts`) now installs each schema once: it keeps the model of a schema *after*, and a schema *before* as a dump with its rows and its ledger, which every case loads into the emptied database. A kept model is frozen, so no case can change it for the next. The 182 cases take 61 seconds instead of 158. The parsed services of MigQL were not shared: compiling was 4 % of the time.
- **A finding on the way:** after `pg_dump` of PGlite the session is left in a read-only transaction. The harness ends it with `rollback`. `mig baseline` closes its database after the dump, so the product is not affected.

### The two stages

| Stage | Command | What |
|---|---|---|
| Fast | `npm test` | every test file that is not named `*.slow.test.ts`, the tests of `tools/`, the acceptance tests |
| Slow | `npm run test:slow` | `cli/test/make/round-trip.slow.test.ts`, `make-bookshop`, `make-llm`, `llm-baseline`, `testdata-examples` |
| Both | `npm run test:all` | |

A slow file is slow by its name; `tools/stages/stages.test.ts` reads the configurations of the test runner and fails when a file is in no stage or in both, when one of the five slow files is missing, or when the round-trip file has fewer than its 47 cases. No test was removed: 2,961 tests of the packages run in the coverage run, 23 more than before M6.5.

The workflow runs `npm run test:coverage`, which runs both stages once, then `npm run test:tools` and `npm run test:acceptance`, the two other parts of `npm test`. It no longer runs `npm test` before the coverage run.

### Times

On the computer of the implementation session, 20 threads:

| | Before | After |
|---|---|---|
| `npm test` | 4 min 11 s; the command package alone 3 min 11 s | 1 min 26 s; the command package 46 s |
| `npm run test:slow` | part of the above | 1 min 19 s |
| `npm run test:coverage` | about 4 min | 2 min 21 s |
| CPU time of the tests of the command package | 2,024 s | 762 s before the split |

On the workflow, for `af06f20`, the run started by hand:

| System | Job before | Job after | Coverage run with both stages, after | Tools | Acceptance |
|---|---|---|---|---|---|
| Linux | 24 min | 7 min | 4 min 36 s | 1 s | 19 s |
| macOS | 38 min | 14 min | 8 min 28 s | 4 s | 34 s |
| Windows | 42 min | 16 min | 7 min 34 s | 3 s | 31 s |

Before (run of `e0badd9`), on Linux: `npm test` 10 min, then the coverage run 12 min. AC-18 is met: the slowest system takes 16 minutes, the limit is 25. For AC-13 the workflow no longer runs `npm test` alone, so its time on the Linux runner is not measured there; it is a part of the 4 min 36 s that both stages take together with the measuring of the coverage, and on the session's computer the fast stage is 60 % of the time of the coverage run. That gives about 2 min 45 s; a measurement of its own is still to do.

**One job hung.** In the run of the push, the coverage step of the macOS job did not end and was stopped after 50 minutes; its log was gone. The same commit passed on macOS in the run started by hand, and again when the job was repeated (15 minutes). The cause is not known. The macOS runner has the least memory, and a database now starts from a copy of 40 MB that the process keeps, so memory is the first suspect if it happens again. The job has a time limit of 40 minutes now, so that a hang fails early and keeps its log.

## Deliberate breaks (AC-19 to AC-22)

- **The rule** is in [Coding rules](../engineering/coding-rules.md) and in `CLAUDE.md`: a series runs in a copy, never in the working copy; a session ends with a clean `git status` or says what is not committed.
- **The tool** is `node tools/break-series.mjs <file of breaks>`. A file of breaks is JSON: a test command, and breaks with a name, a file, a text and its replacement; a break may name a narrower test command of its own. The tool refuses a text that occurs more than once or not at all, before any test runs. `tools/break-the-script.mjs` uses the same series.
- **Beyond the spec: the tests run once without a break first.** A test command that fails on whole code, or that finds no test file, would count every break as noticed. This is not a theory: when the slow tests got their own configuration, the old commands of two series found no test any more. The series now stops with `The tests fail without any break`.
- **The breaks of the earlier milestones** are committed in `tools/break-series/breaks/`: 150 breaks in four files, taken from the scripts of the sessions that ran them. Twenty-three breaks of those scripts are not in the files: their text is no longer in the code, mostly because a later correction removed the line.

| File | Breaks |
|---|---|
| `review-of-mig-make.json` | 50 |
| `m6-3-llm-test-data.json` | 22 |
| `m6-4-check-values.json` | 35 |
| `m6-4-rings.json` | 43 |

- **The hook** `tools/git-hooks/pre-commit` refuses a commit while `.break-series-running` exists in the working copy. The tool writes that file into its copy only; who breaks code by hand creates it first. Git ignores the file.

### The four committed files, run again

| File | Breaks | Noticed |
|---|---|---|
| `m6-3-llm-test-data.json` | 22 | 22 |
| `m6-4-check-values.json` | 35 | 35, one of them by the time limit |
| `m6-4-rings.json` | 43 | 43 |
| `review-of-mig-make.json` | 50 | 50 |

### A break that never ends

The first run of the four files stood still for three hours. The break `passing-rows 2` of `m6-4-check-values.json` removes the guard `!read.has(only)` and turns a loop into an endless one. The loop does not wait for anything, so the time limit of vitest cannot stop it, and the series waited for a test command that never ended.

The series now gives every test command a time limit, 15 minutes or `--limit <minutes>`. A command that does not end in its time is stopped with all its children, and the break counts as noticed, with the note `(the tests did not end and were stopped)`. `tools/break-the-script.mjs` uses the same limit. With `--limit 2` the break above is reported after two minutes.

## The `doc` of a generated part (AC-23 to AC-26)

- **`make.doc`** is a machine setting with `short`, the default, and `full`; the option is `mig make --doc`. `short` writes the sentence of the change, and what is still to decide; `full` adds the text for administrators of the construct, as before.
- **The script adds the text.** The plan has, for each part, the text for administrators of the construct of its statement (`constructOf` in `migql/src/constructs/construct-of.ts`). The script writes it after the `doc` in the comment of the part and in the description that the notice of a failed part repeats. A `doc` that holds the text already, line breaks aside, stands alone. No checksum changes and the format of the script stays 1: only comments and the last argument of `migace_begin` differ.
- **No text** for native SQL, for a part that stops, for a retired part, and for an `insert` of several rows: the text of `insert-values` says "inserts one row", and a wrong sentence for an administrator is worse than none.
- **The bookshop:** 16 parts lost the sentences that repeated what their statement does in general, and kept the ones for their case. The index on the lower-case title is native SQL and keeps its sentence about the lock, because the script has no text for it.
- **Earlier tests changed with the rule:** the notice of a failed MigQL part now always has `About this part:`, with the text of its construct, also without a `doc`. A native part without `doc` has the message alone, as before.

## Proof of the tests

Most tests of this milestone were written before their code and seen to fail. Written together with their code: the tests of `make.doc` in the settings and in `partsOf`. The four files of breaks ran again on the code of M6.5; the result is added below.

## The full mutation run, state of 19 December, 10:00

The run of commit `af06f20` has finished 5 of its 23 steps in 13.5 hours: the core and the first six files of the PostgreSQL generator. Other work ran on the same machine, so the times say little. These numbers are not final and are not on the website yet.

| File | Detected | Of | Score |
| --- | ---: | ---: | ---: |
| `core/src/schema/canonical.ts` | 18 | 18 | 100.0 % |
| `core/src/schema/compare.ts` | 189 | 203 | 93.1 % |
| `core/src/schema/objects.ts` | 117 | 119 | 98.3 % |
| `core/src/schema/rings.ts` | 130 | 136 | 95.6 % |
| `migql/generators/postgresql/actions.ts` | 146 | 160 | 91.2 % |
| `migql/generators/postgresql/calls.ts` | 179 | 203 | 88.2 % |
| `migql/generators/postgresql/check-values.ts` | 245 | 296 | 82.8 % |
| `migql/generators/postgresql/conditions.ts` | 57 | 62 | 91.9 % |
| `migql/generators/postgresql/expressions.ts` | 181 | 195 | 92.8 % |
| `migql/generators/postgresql/index.ts` | 125 | 129 | 96.9 % |
| `migql/generators/postgresql/names.ts` | 10 | 10 | 100.0 % |
| `migql/generators/postgresql/native-statements.ts` | 153 | 157 | 97.5 % |
| `migql/generators/postgresql/plan.ts` | 253 | 287 | 88.2 % |
| `migql/generators/postgresql/schema-folder.ts` | 299 | 331 | 90.3 % |

Together: the core 454 of 476 (95.4 %), these generator files 1,648 of 1,830 (90.1 %). The survivors are not looked through yet; `check-values.ts` has the most (47, and 4 that no test reaches).

## Not done yet

- AC-08 to AC-11: the full mutation run with the command package, its survivors, the score on the website and in the README.
- AC-13 and AC-18: the times of the workflow after M6.5.
- The criteria of M6.5 that no test can name are added to `tools/criteria/criteria.mjs` when the spec is done; the tool accepts them only for a done spec.
