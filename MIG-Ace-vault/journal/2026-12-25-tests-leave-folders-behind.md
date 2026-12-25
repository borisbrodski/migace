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
