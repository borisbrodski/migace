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

Look first, in the documentation of today, at what picks tests by a change: what Vitest has for it (the tests related to files, and to what changed since a commit), what tools for a workspace of several packages do, what Gradle has for the two Java builds, and tools that record which test ran which code and pick from that record. The owner remembers such a tool that keeps its record in an SQLite database; the review did not recognise its name. Write a page to the journal with what each can do here and what it misses, then choose. The choice is the coder's unless it needs a new dependency that runs at every commit; then ask.

## Choices of this spec

Each is **[direction]**.

1. **One command,** `npm run test:change`, picks and runs the tests of the working tree against the last commit, and `npm run test:change -- <revision>` against another one.
2. **What follows from a file that is no code** is written down in one place, a small table in `tools/`: an expected SQL file and its construct, a `scenario.yaml` and its runner, a file of `schema/` of the bookshop and the tests that read the bookshop, the grammar and the whole language package.
3. **No split into more packages now.** First measure how well the choice by the change works with the packages as they are.

## Acceptance criteria

- **M7.20-AC-01** The page of the journal and the choice, before code.
- **M7.20-AC-02** `npm run test:change` runs the type check and the lint of the packages that changed and the tests that the change picks, from both stages. It prints which tests it picked and why, in one line each, and how long it took. With nothing changed it runs nothing and says so.
- **M7.20-AC-03** A change of a package runs the picked tests of the packages that use it too, by the dependencies of the workspace. A change that the tool cannot place, such as a file that no rule and no import knows, runs the fast stage of that package and names the file, so that the table of choice 2 grows.
- **M7.20-AC-04** For the two Java builds: the unit tests of the changed build, without the tests that need a database or a cluster.
- **M7.20-AC-05** On twenty real commits of the history, taken from different milestones, the command is run as it would have been before each: the journal has, for each, the tests picked, the seconds, and whether a test that failed in the workflow at that commit was among them. The aim is under a minute for a usual change on the coder's computer; the journal says what it is.
- **M7.20-AC-06** The workflow runs everything as today on every push. A job at its end writes a short result that `node tools/workflow-result.mjs` prints for the newest pushes: green, or the jobs and tests that failed, with the commit.
- **M7.20-AC-07** The limit of the fast stage counts what does not depend on the computer: the number of tests of the fast stage that start a database or a whole command, for each part, with the number of today as the limit. The seconds are printed and fail nothing. The limits in seconds go.
- **M7.20-AC-08** `CLAUDE.md` and the coding rules say the new way: before a commit `npm run test:change`; push; go on; look at the workflow with `node tools/workflow-result.mjs` before the next push and at the end of every milestone; a red run is repaired before new work is pushed on top of it; a milestone is done only when the workflow of its last commit is green on the three systems. The review has put a first form of the rule into `CLAUDE.md`; make it exact.
- **M7.20-AC-09** After two weeks of work with it, a note in the journal: how often the workflow found what the small set missed, in which part of the code, and whether a split into more packages, or another structure of the tests, would have caught it. That note is what the owner decides the question of more modules from.

## What to write down

Every time the small set missed a failure, one line: the change, the test, and why the choice did not see it.
