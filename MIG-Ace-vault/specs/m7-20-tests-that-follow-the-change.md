---
type: spec
status: in work
milestone: M7.20
---

# M7.20 Tests that follow the change

## Goal

Before a commit, the coder runs a small set of tests that the change picks, in about a minute. Everything else runs in the workflow after the push, while the work goes on.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), sixth round: a small set chosen by the change before a commit, the workflow for the rest; use the idea of Blood and a tool that exists, start no project of its own; the review does the research. **[decided]**
- The research: [Tests picked by a change](../journal/2026-12-27-tests-picked-by-a-change.md). Read it first. In short: Vitest can pick tests by imports, and in this repository that picks nearly every test for nearly every file, because the tests of a package all build the whole set of services. So the small set is chosen by folder, with a short table, and Vitest's choice is used where it is narrow.

## What to build

One script, `tools/test-change.mjs`, behind `npm run test:change`. It has no dependency and no store. A day of work is the measure.

1. **The changed files** are those that git reports for the working tree: staged, not staged and new. `npm run test:change -- <revision>` takes the difference to a revision.
2. **Each changed file picks tests by the first rule that fits:**

| Changed file | Tests |
|---|---|
| a test file | itself |
| `<package>/src/<area>/…` where `<package>/test/<area>/` exists | that folder |
| `core/…` | all of `core/` (8 files, 4 s), and in `migql/` what `vitest list --changed --filesOnly` picks |
| a file under `migql/generators/` | what `vitest list --changed --filesOnly` picks in `migql/`, if that is at most 30 files; otherwise `migql/test/generator/` |
| `migql/constructs/<name>/…`, with its expected SQL | the tests of that construct |
| `migql/grammar/…` | `migql/test/parser/`, `migql/test/lexer/` and `migql/test/linking/`; the rest is for the workflow |
| `cli/src/make/…` | `cli/test/make/`, fast files only |
| another file of `cli/src/` | the test file of the same name, where there is one |
| `examples/bookshop/…`, `tests/mistakes/scenarios/…`, `samples/…` | nothing before the commit; named in the output as left to the workflow |
| `clients/java/…`, `clients/gradle/…` | `./gradlew test` of that build, which skips what is up to date |
| `editors/vscode/src/…` | `npm run test:editor` |
| `tools/…` | the test file of the same name |
| `MIG-Ace-vault/…`, `website/…` | nothing |
| anything else | nothing, and the file is named as not placed |

   The table is data at the top of the script. Fill in the folders that exist; where a row of this table does not fit what is there, correct the row and say so in the journal.
3. **It runs** the lint for the changed files, then one call of Vitest for each package with the picked files and folders, from the fast configuration. Slow test files are never run by it; those that a rule picked are listed.
4. **It prints,** in this order: what it ran and the seconds; the slow tests and the kinds of file it left to the workflow; the files it could not place. With nothing changed it says so and runs nothing.

## Acceptance criteria

- **M7.20-AC-01** The script of "What to build", with unit tests for the table: for each row a changed file and the tests it must pick.
- **M7.20-AC-02** On the twenty newest commits of `candidate` that changed code, the script is run with the difference of each commit. The journal has, for each: what it picked, the seconds, and whether a test that the workflow showed as failing for that commit was among the picked ones. The aim is under a minute on the coder's computer for a commit that touches one area.
- **M7.20-AC-03** The workflow runs everything as today on every push. `node tools/workflow-result.mjs` prints the result of the newest pushes from `gh`: green, or the jobs and the tests that failed, with the commit. No new job is needed for it if `gh run view` gives the names.
- **M7.20-AC-04** The limit of the fast stage counts and does not time: the number of test files of the fast stage that start a database or a whole command, for each part, with the number of today as its limit. The seconds are printed and fail nothing. The limits in seconds go, with their code.
- **M7.20-AC-05** `CLAUDE.md` and the coding rules say the way of working exactly; the review put a first form into `CLAUDE.md`: before a commit `npm run test:change`; commit, push, go on; before the next push and at the end of every milestone `node tools/workflow-result.mjs`; a red run is repaired before new work is pushed on top of it; a milestone is done only when the workflow of its last commit is green on the three systems.
- **M7.20-AC-06** One rule for new tests goes into the coding rules: a test of one check, one construct, one generator or one function imports that unit, and not the whole set of services, where the unit can be tested alone. Existing tests are not rewritten for it.
- **M7.20-AC-07** After two weeks of work with it, a note in the journal: how often the workflow found what the small set missed, in which area, and how many new tests follow M7.20-AC-06. The owner decides from it whether the language package is split.

## The testing must not get worse

The owner's condition of 27 December. **[decided]**

- **M7.20-AC-08** Nothing leaves the workflow: every stage and every job that runs on a push today still runs on every push, on the three systems. This milestone moves no test out of the workflow and removes none.
- **M7.20-AC-09** The number of tests of each part is written into a committed file by the workflow's own count, and a test of `tools/` fails when a number drops without a line in that file that says why. So a test that is deleted, skipped or no longer found by its configuration shows.
- **M7.20-AC-10** A red workflow is never left: `node tools/workflow-result.mjs` ends with an error code when the newest finished run of `candidate` is red, and the rule of M7.20-AC-05 says that it is run before every push. The journal of every milestone names the run of its last commit.

## Not taken, with the reason

`--since-last-run` as the gate, a tool that caches by package, and a store of results of our own: see the research.

## What to write down

Every time the small set missed a failure, one line: the change, the test, and which row of the table would have caught it.
