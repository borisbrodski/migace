---
layout: ../../layouts/Doc.astro
title: How MIG-Ace is tested
description: Test counts, code coverage and mutation testing of MIG-Ace, with the limits that every build enforces.
lead: A tool that changes production databases has to be tested harder than the applications that use it. This page says how MIG-Ace is tested, how much of its code the tests reach, and how we check that the tests would notice a mistake.
audience: both
---

> MIG-Ace is in early development. The tests and the coverage on this page are from 18 December 2026, the mutation scores from the full run of 8 December 2026. They cover the parts that exist: the language, the PostgreSQL generation, the migration script with its ledger, the Java runner, and the `mig` command.

## The numbers

| | Measured | Enforced in every build |
|---|---|---|
| **Tests, TypeScript** | 3,037 | all pass |
| **Tests, Java runner and start check** | 224 | all pass |
| **Tests on a real PostgreSQL server** | 66, on versions 15 and 18 | all pass |
| **Line coverage, TypeScript** | 99.2 % | at least 99 % |
| **Branch coverage, TypeScript** | 95.4 % | at least 94 % |
| **Function coverage, TypeScript** | 99.4 % | at least 99 % |
| **Line coverage, Java runner** | 96 % | at least 95 % |
| **Branch coverage, Java runner** | 95 % | at least 94 % |
| **Mutation score, Java runner** | 98 % (216 of 221) | reported |
| **Tests, Gradle plugin** | 88 unit tests and 20 builds of a small project | all pass |
| **Line coverage, Gradle plugin** | 98 % | at least 98 % |
| **Branch coverage, Gradle plugin** | 95 % | at least 94 % |
| **Mutation score, Gradle plugin** | 89 % (183 of 206) | at least 85 % |
| **Mutation score, schema model and comparison** | 95 % (313 of 328) | reported |
| **Mutation score, PostgreSQL: script, runner, reader** | 93 % (1,471 of 1,588) | reported |
| **Mutation score, MigQL: language, checks, editor and generation** | 87 % (4,123 of 4,717) | reported |

A build fails when the coverage falls below a limit. The limits are the levels that are reached today. They are raised when the coverage rises. The branch limit of the TypeScript code went from 95 % to 93 % on 28 November without a change of the code: the new version of the test tool counts branches in another way. It went up to 94 % on 29 November, with the tests of M4.6.

## Coverage is not enough

Coverage says which lines the tests run. It does not say whether a test would fail if a line were wrong. So we also break the code on purpose.

**Mutation testing** changes the code in one small way at a time: a `<` becomes `<=`, a condition becomes `false`, a call is removed. Then the tests run. If they still pass, nobody would have noticed that mistake. The mutation score is the share of changes that a test noticed.

- The first run on the Java runner found 16 changes that no test noticed, a score of 85 %. Tests were added for them. Today four remain: three in the three lines that start the program, and one change that does not alter the behaviour.
- The four that remain in the Java runner are listed in the repository, with the reason for each.

**Breaking the migration script.** Most logic of a migration is SQL inside the generated script, where a mutation tool sees only text. So a small program breaks it, one rule at a time, and runs the tests. It breaks 47 rules today, for example:

| What was broken | Noticed by |
|---|---|
| The lock that allows one run at a time is never taken | a test of two runs |
| A waiting run keeps its transaction open | a test on a real server: the two runs block each other |
| A step that was interrupted is not marked as abandoned | a test of a killed run |
| A failed snippet is stored as done | a test of the ledger |
| The time limit for locks is not set | a test on a real server with a locked table |
| A run looks for its ledger in every schema of the search path | a test with the bookshop in two schemas |
| The end of a run does not release its lock | a test that checks the session after every run |
| A part counts as run when only its first step is done | **nothing**, at first |

The last one was a real gap when the series started with eleven rules. A test for it was added. All 47 are noticed now.

The series once fooled itself: after an update of the test tool, one of its commands ran fewer tests than it named, and it reported every break as noticed by the slower tests alone. Its output showed this, and it was corrected.

## What the tests are

| Kind | What it checks |
|---|---|
| **Language tests** | Every statement of the language: what is accepted, what is refused and with which message, what a name refers to, what the editor offers. |
| **Generation tests** | The SQL for every statement is stored in the repository and compared. The stored SQL is also run on a database, and its effect is compared with what is expected. |
| **Random input** | Thousands of damaged snippets. The parser and the checks must never crash. |
| **Script tests** | The migration script on a database: first run, second run, failures, retries, conditions, checks, the ledger. |
| **Hard cases on a real server** | Two runs at once. A connection that is closed after any single statement of the script. A session that the server ends. Locks held by another session. An interrupted `create index concurrently`. |
| **Contract cases** | 52 cases as data files say what a runner must do. The reference runner and the Java runner both pass every case. A runner in another language can use the same files. |

No test needs Docker. The tests on a real server start the PostgreSQL that is installed on the computer, in a folder of their own, and remove it afterwards. MIG-Ace brings no PostgreSQL of its own; the build servers install it from the sources that the PostgreSQL project names.

Every push is built and tested on **Linux, Windows and macOS**: all tests, the coverage limits, and the tests on a real PostgreSQL 18. PostgreSQL 15, the oldest supported version, runs every night on Linux. Every night, too, the lists of the functions that come with PostgreSQL 15, 16, 17 and 18 are written again from the packages of the PostgreSQL project and compared with the committed ones.

The tests are in two stages. The fast stage, `npm test`, needs no database server, no JDK and no network. The slow stage, `npm run test:slow`, has the round trips of `mig make` and the tests that run whole commands on the example project many times. A test of the tools fails when a test file is in no stage or in both, so no test can drop out unnoticed. The build runs both stages in one run on every push, together with the coverage limits.

Before a commit a developer runs `npm run test:change`: the lint and the small set of tests that the change picks, by a table in the repository. Everything else runs in the build after the push. The build counts the tests of each of its parts, and fails when a part ran fewer tests than a committed file says: a test that is deleted, skipped or no longer found shows.

## Run it yourself

```sh
npm test               # the fast stage of the tests of the TypeScript code; no JDK and no network needed
npm run test:slow      # the slow stage: the round trips of mig make, whole commands on the example project
npm run test:java      # the tests of the Java runner
npm run test:gradle    # the npm package, then the tests of the Gradle plugin
npm run test:coverage  # both stages in one run, with the coverage limits
npm run test:server    # the tests on a real PostgreSQL
npm run test:mutation  # mutation testing of the TypeScript code; takes long
```

For the Java runner, in `clients/java`, and for the Gradle plugin, in `clients/gradle`:

```sh
./gradlew check        # tests and coverage limits
./gradlew pitest       # mutation testing
```

## The size of a schema

The commands work in a PostgreSQL in memory. What was tried there:

| Size | What happens |
|---|---|
| 1,000 tables, each with a primary key, an index and rows | A test of every build: the baseline is dumped and loaded again in under five seconds. |
| 4,000 such tables, without rows | A test of every build. |
| 10,000 | Tried by hand on 30 December 2026: dumped in 15 seconds and loaded in 11, with 2.2 GB of memory for the two databases. |
| 20,000 | Tried the same day: dumped in 34 seconds and loaded in 25, with 3.7 GB of memory. |
| One table with 1,000 columns whose names have 63 characters | A test of every build. |
| 200 tables with names of 63 characters, in a schema with such a name | A test of every build. |
| Three tables with 400 foreign keys, 400 indexes and 400 triggers | A test of every build. |
| More | Not tried. What ends first is the memory of the computer. |

The load of a baseline is one transaction, and PostgreSQL holds a lock for every table and index that a transaction touches. With the room for locks that PostgreSQL has by itself, a schema of 3,500 tables with a key and an index each ended with `out of shared memory`. MIG-Ace starts its PostgreSQL in memory with sixteen times that room (`max_locks_per_transaction = 1024`), which costs about 50 MB of memory for each database and no time at the start. The limit was one of the tool, not of a project, and it is gone for every size below.

The editor is measured apart, on the bookshop grown to 200 tables.

## What is not covered yet

- Mutation testing is not part of every build: a full run takes many hours. The `mig` command has no mutation score yet: its first full run is under way. Its newest tests were proven by deliberate breaks, one at a time, in a copy of the code; the 150 breaks are kept with the code and can run again.
- The parts of MIG-Ace that are not built yet have no tests.
