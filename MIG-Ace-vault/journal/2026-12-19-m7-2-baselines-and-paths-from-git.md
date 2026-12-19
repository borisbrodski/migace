---
type: journal
date: 2026-12-19
milestones: [M7.2]
---

# M7.2 Baselines and upgrade paths from the git history

The spec [M7.2](../specs/m7-2-baselines-and-paths-from-git.md) is built: `mig baseline <name> --at <revision>` moves the baseline, and `mig test --path <revision>,…` replays one upgrade path.

## Where the code is

| Part | Place |
|---|---|
| A revision and the files of the project at it | `cli/src/revision.ts` |
| The project at each revision in a folder of its own, the baseline a path starts from, one step of a path | `cli/src/path.ts` |
| `mig test --path` | `replay` in `cli/src/test-command.ts` |
| `mig baseline --at` | `moved` in `cli/src/baseline-command.ts` |
| The steps of the proof that both use | `expected`, `advance` and `again` of `Proof` in `cli/src/test-command.ts` |

## How a revision is read

- `git rev-parse --verify <revision>^{commit}` gives the commit. A name that starts with a dash is not read as an option.
- `git ls-tree -r -z <commit>`, run in the project folder, lists the files of that folder at the commit. One `git cat-file --batch` gives the content of them all. The files are written into a temporary folder, which is removed at the end, also after a failure and after Ctrl+C.
- Nothing else of git is called: no checkout, no stash, no change of `HEAD` or of the index. Tests compare `git status --porcelain`, `HEAD` and every file of the working tree before and after, also for a command that fails and for one that is interrupted.
- Symbolic links and submodules of a revision are left out.
- The folder of the baselines is not read from a revision: the baselines are those of the working tree.
- git runs with the environment of the command. The tests give it a user of their own and switch off the settings of the system and of the developer.

## Choices made while building

Each is a choice of the implementation. Say so if one should be different.

| Topic | Choice |
|---|---|
| The report of a step | The label is the revision, cut to ten characters; the first line of a step has the revision in full and the commit id: `step 2 of 4: 1.2.1 at ad1c3ec`. The last step of `--path` has the label `tree`. |
| "migrated: N snippets, M parts" | As in `mig test`: what this run applied. So the second step of a path shows only what was new for it. |
| The working tree in `--path` | Compiled before the first step, with the guard of released snippets as an error, as `mig test` has it. A usage error (an unknown revision, no baseline) comes before that. |
| `--path` and the script | The last step writes `build/migace/migration-script-pg.sql`, as `mig test` does. |
| `--dump` with `--path` | `<step>-<revision>.sql`; every character that is no letter, digit, dot, `_` or `-` becomes `-`. The last step is `<n>-tree.sql`. |
| `mig baseline --at` and the second run | The script of the revision is also run a second time, which must do nothing, as in `mig test`. |
| The times in the ledger | Set to one fixed time, as `mig baseline` does, so that the same command gives the same file. |
| The name of the new baseline | A name that exists is refused without `--replace`, also when it is the name of the old baseline. |
| A database that is newer than a revision | Found before the script runs: the ledger has a snippet whose `uid` the project at the revision lacks. |

## What was found

- **PGlite after a dump.** `pg_dump` leaves the session in a transaction that only reads, so the next step of a path failed with "cannot execute … in a read-only transaction". The dump of the PGlite database now ends that transaction. A test in `databases/postgresql` shows it.
- **AC-23 cannot show "the repair part did not run".** The repair part of the bookshop has `when: ran order-status.link-status`, without `from 1.2.0`, because a condition cannot name a release yet. So it runs on both ways; without a path it finds no order to correct. The test shows what can be seen: on the path, the release with the mistake leaves orders as UNKNOWN, the corrected part is skipped at 1.2.1, the repair part corrects the orders, and both ways end equal to `schema/`. With `from 1.2.0` the criterion can be met as written.
- **The history for the tests.** `schema/` of an older state of the bookshop is not kept anywhere. The tests make a history of three tags that needs one change of `schema/` only: before `customer-email` the column is `mail`.

## Proof of the tests

The tests were written before the code. `tools/break-series/breaks/m7-2-revisions.json` has 27 breaks of the reading of a revision, of the path and of the move of a baseline. All 27 are noticed.

The first run left 3 unnoticed. Each showed a missing test, which was added:

| Break | The test that was missing |
|---|---|
| A tag with a message is not followed to its commit | The tests had tags without a message only. |
| The folders with the files of the revisions stay | A command now takes its temporary folder from its environment, so a test gives its own and finds it empty after a proof, a failed step, a usage error and a move. |
| Every snippet of the ledger is said to have run | A move from a baseline that has run snippets before: the report names the snippets of this move only. |
