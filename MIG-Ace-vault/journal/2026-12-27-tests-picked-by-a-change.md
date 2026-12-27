---
type: journal
date: 2026-12-27
milestones: [M7.20]
---

# Tests picked by a change: what exists, tried on this repository

Research by the second session, on the owner's word: the review does the research, the coder gets clear instructions. Tried in a clone of `candidate` at `f2e4615` with Vitest 5.1.2, on Linux with two cores. The instructions are in [M7.20](../specs/m7-20-tests-that-follow-the-change.md).

## What exists

| Tool | What it does | Tried here |
|---|---|---|
| `vitest run --changed [revision]` | Asks git for the changed files and runs every test file whose imports reach one of them. `vitest list --changed --filesOnly` prints the choice without running. | yes |
| `vitest related <files>` | The same, for files that are named. | not needed beside `--changed` |
| `vitest run --since-last-run` (new in 5.1.0) | Keeps, for every test file, the modules it loaded in its last run, and runs a test again when one of them has a newer time on disk. A test that failed runs until it passes. This is the idea of Blood and Unison inside the tool that MIG-Ace already has. | yes |
| `forceRerunTriggers` of Vitest | A file that matches runs the whole suite. | yes |
| Gradle | A test task whose inputs did not change is `UP-TO-DATE` and is not run. Nothing to set up. | known, not run here |
| Turborepo, Nx | Keep the result of a task of a package under a digest of its inputs. The unit is a package. | not tried, see below |

## What the trials showed

**It works as promised.** In `core/`: the first run with `--since-last-run` ran 8 files in 4 s; the second, with nothing changed, ended in half a second with "No changed files found". In `migql/`: 95 files and 243 s the first time, nothing the second time.

**The code of MIG-Ace is shaped like a hub, and that takes most of the gain away.** How many test files one changed file picks (`vitest list --changed --filesOnly`):

| Changed file | Test files picked |
|---|---|
| `migql/src/validation/narrower-type.ts` | 85 of 95 |
| `migql/src/lsp/migql-semantic-token-provider.ts` | 84 of 95 |
| `migql/src/validation/project-findings.ts` | 84 of 95 |
| `migql/src/constructs/generated-instead.ts` | 85 of 95 |
| `migql/src/parser/migql-parser-error-message-provider.ts` | 84 of 95 |
| `migql/generators/postgresql/column-indexes.ts` | 85 of 95 |
| `migql/generators/postgresql/calls.ts` | 28 of 95 |
| `cli/src/compile-command.ts`, `release-proof.ts`, `settings.ts`, `ls-names.ts`, `make/changes.ts` | 14 to 16 of 29 fast, 20 or 21 of 21 slow |
| `core/src/schema/canonical.ts` | 8 of 8 in `core/`, 18 of 95 in `migql/` |

Almost every test of the language package builds the whole set of services, and that set imports every part: the parser, the checks, the editor, the constructs. So every source file of the package is reached by nearly every test. After a touch of one check, `--since-last-run` ran 85 files in 230 s, against 243 s for all. In the command package it is the same in small: every test goes through the commands.

**What a choice by imports does not see.** A file that a test reads and does not import: an expected SQL file, a file of the bookshop, a scenario. With `--since-last-run` a touched data file picked nothing, also when it was listed in `forceRerunTriggers`; with `--changed` the trigger worked and picked the whole suite, which is too much. And `--since-last-run` did not notice a change in the built files of `core/` from the tests of `migql/`.

## What follows

- **For a commit, the choice by imports is not the tool here.** It picks nearly everything. What is small and right in this repository is the choice by folder: `test/<area>` mirrors `src/<area>` in `migql/` (`validation`, `lsp`, `parser`, `constructs`, `lexer`, `schema`, `releases`, `settled`), and a table for the files that are read.
- **`--changed` stays useful where the code is not a hub:** `core/`, and single files of the generators.
- **`--since-last-run` is not taken as a gate:** it is blind to the files that tests read and to the built packages, and it goes by times on disk. It is fine as a loop of a person at work.
- **Turborepo or Nx are not taken.** Their unit is a package, there are four, and `cli` depends on the other three: a change in `core` would run everything, a change in `cli` only `cli`, which the folder rule gives too. Their cache in the workflow needs a service outside GitHub or more setting up than the gain is worth now.
- **The question of more modules has its data now.** The gain of every tool that picks tests is bounded by the hub. Two ways lower it without a split: new tests of one check, one construct or one generator import that unit and not the whole set of services, where the unit can be tested alone; and the tests that need the whole stay in their folders. A split of the language package into parts would do the same by force, at the price of a large change. This is for the owner to decide, after some weeks of the first way.
