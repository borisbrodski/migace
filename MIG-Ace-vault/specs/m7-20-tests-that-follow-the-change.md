---
type: spec
status: open
milestone: M7.20
---

# M7.20 Tests that follow the change

## Goal

Before a commit, the coder runs a very small set of tests that the change itself picks, in about a minute. Everything else runs in the workflow after the push, while the work goes on. A change that breaks something far away is found by the workflow within the hour, and the coder looks.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), sixth round: the row "149, 157 Tests before a commit". **[decided]**
- The two stages of today, `node tools/fast-stage.mjs`, and the workflow `build.yml`.

## How to work

Look first, in the documentation of today, at what picks tests by a change: what Vitest has for it (the tests related to files, and to what changed since a commit), what tools for a workspace of several packages do, what Gradle has for the two Java builds, and tools that record which test ran which code and pick from that record. The tool that the owner had in mind is Blood, the programming language that the makers of OpenCode released on 22 December 2026 (blood-lang.org), which takes the idea from the language Unison; see "What Blood promises" below. Write a page to the journal with what each can do here and what it misses, then choose. The choice is the coder's unless it needs a new dependency that runs at every commit; then ask.

## What Blood promises, and what MIG-Ace can take from it

Looked up by the review on 27 December 2026, from the project's own pages and first reports; Blood is an early pre-alpha, and its numbers are its own.

- Its compiler keeps every definition in a store, under a digest of its content, and remembers the results of its checks. After an edit it checks again only what the change can reach, and `blood test` skips every test whose result cannot have changed. The project says that a change of one line in its own 3.6 million lines is checked in about 0.2 seconds. A report that tried it found: change nothing and nothing runs; change one function and only its test runs.
- Unison did this first: its code lives in an SQLite database as syntax trees under their digests, and a test that always gives the same answer runs again only when something it depends on changed.
- What makes it sound there: a function says which outside services it uses, so a test can be known to depend on its code alone.

MIG-Ace is written in TypeScript, Kotlin and Java, and no compiler here knows the dependencies of a test by definition. What can be taken is the principle, one level coarser: **the result of a test file is kept under a digest of everything it depends on, and a test whose digest is the one of its last green run is not run again.** That is more than picking tests by the difference to the last commit: it does not care where the change came from, it makes the whole stage fast when little changed, and the workflow can use the same store. What it needs is what Blood gets from its services: every input of a test must be known, the code it imports and the files it reads.

## Choices of this spec

Each is **[direction]**.

1. **One command,** `npm run test:change`, runs every test file whose digest of inputs is not the one of its last green run, and no other. The digest covers the test file, everything it imports, the files of choice 2, and the versions of the tools. The results are kept in a folder that is not committed, and the workflow keeps and restores the same store between runs, so that a push runs what changed and the nightly run runs everything. If the look at the tools shows that this cannot be made sound here, the fallback is to pick by the difference to the last commit, and the journal says why.
2. **What follows from a file that is no code** is written down in one place, a small table in `tools/`: an expected SQL file and its construct, a `scenario.yaml` and its runner, a file of `schema/` of the bookshop and the tests that read the bookshop, the grammar and the whole language package.
3. **No split into more packages now.** First measure how well the choice by the change works with the packages as they are.

## Acceptance criteria

- **M7.20-AC-01** The page of the journal and the choice, before code.
- **M7.20-AC-02** `npm run test:change` runs the type check and the lint of the packages that changed and the tests that the change picks, from both stages. It prints which tests it picked and why, in one line each, and how long it took. With nothing changed it runs nothing and says so.
- **M7.20-AC-02a** Soundness is tested, because a test that is wrongly skipped is worse than a slow stage: for a sample of test files, each file that the test imports or reads is changed in turn, and the command must run the test again; a file that it does not depend on is changed, and it must not. A test that reads a file which the digest does not cover is found by running the tests with a watch on the files they open, once, and the list goes into the table of choice 2. A test that does not give the same answer twice is marked and always runs.
- **M7.20-AC-03** A change of a package runs the picked tests of the packages that use it too, by the dependencies of the workspace. A change that the tool cannot place, such as a file that no rule and no import knows, runs the fast stage of that package and names the file, so that the table of choice 2 grows.
- **M7.20-AC-04** For the two Java builds: the unit tests of the changed build, without the tests that need a database or a cluster.
- **M7.20-AC-05** On twenty real commits of the history, taken from different milestones, the command is run as it would have been before each: the journal has, for each, the tests picked, the seconds, and whether a test that failed in the workflow at that commit was among them. The aim is under a minute for a usual change on the coder's computer; the journal says what it is.
- **M7.20-AC-06** The workflow runs everything as today on every push. A job at its end writes a short result that `node tools/workflow-result.mjs` prints for the newest pushes: green, or the jobs and tests that failed, with the commit.
- **M7.20-AC-07** The limit of the fast stage counts what does not depend on the computer: the number of tests of the fast stage that start a database or a whole command, for each part, with the number of today as the limit. The seconds are printed and fail nothing. The limits in seconds go.
- **M7.20-AC-08** `CLAUDE.md` and the coding rules say the new way: before a commit `npm run test:change`; push; go on; look at the workflow with `node tools/workflow-result.mjs` before the next push and at the end of every milestone; a red run is repaired before new work is pushed on top of it; a milestone is done only when the workflow of its last commit is green on the three systems. The review has put a first form of the rule into `CLAUDE.md`; make it exact.
- **M7.20-AC-09** After two weeks of work with it, a note in the journal: how often the workflow found what the small set missed, in which part of the code, and whether a split into more packages, or another structure of the tests, would have caught it. That note is what the owner decides the question of more modules from.

## What to write down

Every time the small set missed a failure, one line: the change, the test, and why the choice did not see it.
