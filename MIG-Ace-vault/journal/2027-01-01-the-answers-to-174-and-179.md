---
type: journal
---

# The answers to the questions 174 and 179, and a red run on Windows

1 January 2027, the coder.

## A red run: the folder of a test was still in use

The runs 53060883469 (`bcd16d3`) and 53063931897 (`ecd5b17`) failed on Windows in `cli/test/ls-built.slow.test.ts` with `EBUSY` at the removal of the folder of the test. The folder is the working folder of the language server that the test starts, and the test ended the process without waiting for its end. It waits now. Nothing of the two commits caused it; the test had passed on Windows before by its timing.

## M7.32-AC-04 The warning of `mig compile` (question 179)

Where the script of the project is not that of a release, `mig compile` looks at the newest release, the one that no other release builds on. It warns when three things hold: a new release would list no snippet, neither a new nor a changed one, and every released snippet is there; the views, functions, procedures and triggers of `schema/` are, text for text, the `objects` of that release file; and git reports nothing uncommitted in the project folder. The warning names both fingerprints, the release file and the two causes, and says that the command cannot tell them apart. The script is written and the command ends with 0.

- **Git is asked before the command writes.** Otherwise the script of a project that does not ignore its build folder would be the uncommitted file that switches the warning off at the first run. At the second run of such a project the files of the first are there and new to git, so the warning is not given: such a project gets it once. A project that ignores `build/` gets it every time.
- **Only the project folder counts,** `git status --porcelain -- .` in it. A changed file elsewhere in the repository does not switch the warning off.
- **No git, no repository, no commit:** no warning, by the review's reading of the answer.
- **Two newest releases** (two release lines that are not merged): no warning, because no one of them is "the newest".

`nothingUncommitted` in `cli/src/revision.ts`, `releaseWithAnotherScript` in `cli/src/compile-command.ts`. Tests: `cli/test/compile-at-a-release.slow.test.ts` (12). Breaks: `tools/break-series/breaks/m7-32-a-warning-of-compile.json`, all ten noticed; one showed that no test held the moment at which git is asked, and got a test. The page *Commands* has the sentence.

## M7.33-AC-18 The unused function of the bookshop (question 174)

The comment above `refresh_order_total()` in `schema/120-functions.sql` said what the criterion asks already, since M7.28-AC-07: no trigger runs it, a function is not changed where older versions may run, and it goes when the baseline has moved past the releases up to 1.2.1. It is left as it is, and a test holds its sentences now. The page *Views, functions and triggers* has the section "A function that is replaced under a new name", which shows the file from its first line to the trigger; `tools/website/a-function-under-a-new-name.test.ts` holds the block against the file.

The page says that a run drops the function, once it is deleted from the file, "in every database in which MIG-Ace installed it": a database that got the function from a baseline keeps it, as question 174 found.

## M7.39-AC-18 The folders of the tests on Windows

The test of the built language server waits for its process since `301a902`. The second half: `removeFolder` of `tools/testing/temporary-folder.ts` tries a removal again for five seconds on Windows and for half a second elsewhere, and writes one line to the error stream for a folder that stays, with the reason of the system. The folders of the tests of the commands, which `cli/test/support.ts` removed after each test with a call of its own and no second try, go through it. A folder that stays fails no test, as before in the helper; it is named now.
