---
type: guide
status: decided
---

# Coding rules

## Test-driven development, strictly

This applies to every coding task that is not user-interface work. **[decided]**

Work in small cycles. One cycle:

1. **Add one unit test** for the next feature, or for the next small step towards it.
2. **Run it and see it fail.** A test that passes at once proves nothing new. Change it until it fails for the right reason.
3. **Add the implementation.** Write only what the test requires, just enough to make it pass. No extra logic for cases that no test asks for.
4. **Refactor.** Make the code and the tests clean and well structured. Remove comments that only tell the history of the change. All tests stay green.

Then start the next cycle.

Notes on applying it:

- The acceptance criteria of a spec say what has to exist at the end. The cycles are the way there; one criterion usually needs many cycles.
- Step 2 is not optional. Do not write the test and the implementation in one go.
- If the implementation needs something no test asks for, write that test first.

## Tests before a commit, and after a push

Decided by the owner on 27 December; built with [M7.20](../specs/m7-20-tests-that-follow-the-change.md). **[decided]**

1. **Before a commit: `npm run test:change`.** It runs the lint for the changed files and the small set of tests that the change picks, by the table at the top of `tools/test-change/test-change.mjs`. It names what it left to the workflow and the files that no row of the table places.
2. **Commit, push, and go on with the work.** The workflow runs everything on Linux, Windows and macOS.
3. **Before the next push, and at the end of every milestone: `node tools/workflow-result.mjs`.** It prints the result of the newest pushes: green, running, or red with the jobs, the steps and the tests that failed. It ends with an error code when the newest finished run is red.
4. **A red run is repaired before new work is pushed on top of it.**
5. **A milestone is done only when the workflow of its last commit is green on the three systems.** The journal note of the milestone names that run.

When the small set missed a failure that the workflow found, one line goes into the journal: the change, the test, and the row of the table that would have caught it. Correct the table with it.

The whole stages are still there, to run by hand: when the workflow shows a failure to look into, or before a change that the small set cannot judge, such as one of the schema model, of the reader or of the generators.

| Stage | Command |
|---|---|
| Fast | `npm test` |
| Slow | `npm run test:slow` |

`npm run test:all` runs both. A test file of the slow stage is named `*.slow.test.ts`; every other test file is in the fast stage. The slow stage has the round trips of `mig make` and the tests that run whole commands on the bookshop many times. A test of `tools/` fails when a test file is in no stage or in both. The coverage run and the workflow run both stages in one run.

**A new test of one unit imports that unit alone.** **[decided]** A test of one check, one construct, one generator or one function imports that unit, and not the whole set of services, where the unit can be tested alone. Almost every test of the language package builds the whole set of services today, so a change of one file is reached by nearly every test, and no tool can pick a small set by imports. Existing tests are not rewritten for it.

**The fast stage has a limit that counts.** For each part of `npm test`, the number of test files that start a database or a whole command has the number of 27 December as its limit (`LIMITS` in `tools/stages/fast-stage.mjs`). A test file counts when its text, or the text of a helper beside it, creates a database, starts a server or a process, or calls `mig` with its arguments. One more fails a test of `tools/`: the new test is written against the unit, or it is a slow test. The seconds of the stage are measured in the workflow and printed; they fail nothing, because a shared computer is a third slower on one day than on another.

**The testing must not get worse.** **[decided]** Nothing leaves the workflow: a test of `tools/` names every step and every job that ran on 27 December. The workflow counts the tests of each part that passed (`tools/counted.mjs`), and the last step of a job fails when a part ran fewer tests than `tools/test-counts/counts.json` has for that system. `node tools/test-counts.mjs take` writes the numbers of the newest green run into the file; a number that drops is taken only with `--why "<reason>"`, and the reason stays in the file.

## Deliberate breaks

A test that was written after its code is proven once: the code is broken, and the test is seen to fail. **[decided]**

- **A series of deliberate breaks runs in a copy of the repository, never in the working copy.** `node tools/break-series.mjs <file of breaks>` does that: it copies the repository, applies one break at a time, runs the test command, and lists the breaks that no test noticed. The files of breaks are in `tools/break-series/breaks/`; a new series is committed there, so that it can run again.
- **Who breaks code by hand** creates the file `.break-series-running` in the working copy first and removes it when the code is whole again. The pre-commit hook of `tools/git-hooks` refuses a commit while it exists.
- **A session ends with a clean `git status`**, or it says in its last note what is not committed and why.

A break was left in the code twice, in M4.6 and in M6.4, by a series that edited the working copy and was interrupted.

## Other rules

- **One commit is one logical change.** A commit does not have to follow the test-first cycles. In the first phase of the project, while whole parts are built for the first time, larger commits are fine. **[decided]**
- **A non-goal of a spec is not built.** If it seems needed, write the reason into the journal and ask. **[direction]**
- No test may need Docker.
- A test makes a temporary folder only with `temporaryFolder(…)` of `tools/testing/temporary-folder.ts`, which removes it when the tests of the file have ended; a test in Java or Kotlin takes `@TempDir`. A test of the tools fails otherwise (question 155, answered on 28 December 2026).
- `core/` imports nothing from `databases/` and nothing from `migql/generators/`.
- All examples use the bookshop. Nothing comes from a real or private project.
- When a spec leaves a detail open, do not invent it silently. Write the question into [Open questions](../questions/open-questions.md), choose the least surprising option, and mark the choice in the journal.

## Times in tests

A limit of time that a criterion gives for the computer of a user is held in a test with `holdsTheLimit` of `tools/testing/time.ts`: the test prints what it measured and fails at three times the limit, which only a real loss of speed reaches on a computer of the workflow. Something that must happen within a time, such as a lock that is free after a run has ended, is held with `happensWithin`; a test compares no time with an upper bound in another way, and a test of `tools/` fails for one that does.
