---
type: journal
date: 2026-12-25
---

# Tests leave folders behind in the temporary folder

Found on 2026-12-25, while the disk of the computer of the session was nearly full: the folder for temporary files held about 2,400 folders of MIG-Ace's tests, 5 GB, from twenty days of runs.

| Folders | How many | Size | From |
|---|---|---|---|
| `migace-sample-*` | 61 | 4.2 GB | `tests/samples/support.ts`: every copy of a sample, with what Gradle built in it |
| `migace-staging-*` | 1,327 | 430 MB | `tools/stage/stage.test.ts`: a staging folder for every test |
| `migace-java-*`, `migace-check*` | 544 | 42 MB | the tests of the Java runner and of the check |
| `migace-cli-*`, `migace-full-run-*`, `migace-revision-*`, `migace-phases-*` | 456 | 35 MB | tests of the commands and of the tools; partly from runs that were stopped |

## Corrected

The two that hold nearly all of it remove their folders when the tests of their file have ended: the copies of the samples (after the applications of the file are stopped; a folder that cannot be removed fails no test), and the staging folders of the test of the staging tool. Tried: a run of each leaves nothing.

## Not corrected

- **The other tests.** 44 test files make a temporary folder themselves, and not all remove it. A rule like the one for git would end it: one helper in `tools/testing/` that makes a folder and removes it with its test file, and a test of the tools that finds a test which makes one another way. That is an afternoon of mechanical work and no part of a milestone: question 155.
- **A run that is stopped** leaves its folders whatever the test does. `node tools/break-series.mjs` removes its copy at its end, and one that is stopped by a signal does too; one that is killed does not.
- **What is there now.** The session removed nothing of it: the folders are the owner's, and a session of the review may run on the same computer.

## Corrected on 28 December, after the owner's answer to question 155

- **One helper.** `tools/testing/temporary-folder.ts` has `temporaryFolder('<start of the name>')`: a new folder in the temporary folder of the computer, with its real path, which is removed when the tests of the file that asked for it have ended, after the hooks of that file, also when a test made a part of it read-only. A folder that cannot be removed fails nothing. 37 files of tests and of their helpers use it now.
- **A check.** `tools/testing/temporary-folder.test.ts` fails for a test file, or a helper of tests, that calls `mkdtemp` or makes a folder below `tmpdir()` itself, and for a test of the Java runner or of the Gradle plugin that calls `createTempDirectory` or `createTempFile` in place of `@TempDir`. Three files are on their own, each with its reason in the test: the test itself, `tests/package/alone.mjs` and `editors/vscode/test/e2e/run.mjs`, which run without Vitest and remove their folder at their end. The test runs a test file of its own (`tools/testing/example/`) and looks after it whether its folders are gone; that is one more test file of `tools/` that starts a program, so the limit of the fast stage for `tools` went from 9 to 10.
- **The Java tests.** The 337 folders `migace-java-*` came from `migql/test/server/java-runner.test.ts`, and the 347 folders `migace-check…` from two tests of `MigAceCheckTest`, which take `@TempDir` now.
- **What was there.** 2,451 folders `migace-*` older than a day, 4.6 GB, are removed, and nothing else of the temporary folder. A fast stage, a slow stage and the changed files of the server stage were run after the change: none left a folder.
- **Still true.** A run that is killed leaves its folders. On macOS the helper gives the real path where 31 of the files had the path with the link before; the workflow shows whether a test minded.
