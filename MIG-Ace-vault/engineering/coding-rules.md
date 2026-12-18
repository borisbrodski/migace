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

## Two stages of tests

The tests are in two stages. **[decided]** ([M6.5](../specs/m6-5-corrections.md))

| Stage | Command | When |
|---|---|---|
| Fast | `npm test` | in every TDD cycle, and before every commit |
| Slow | `npm run test:slow` | before every push; and always after a change of `cli/src/make/`, of the schema model, of the reader or of the generators |

`npm run test:all` runs both. A test file of the slow stage is named `*.slow.test.ts`; every other test file is in the fast stage. The slow stage has the round trips of `mig make` and the tests that run whole commands on the bookshop many times. A test of `tools/` fails when a test file is in no stage or in both. The coverage run and the workflow run both stages in one run.

A new test goes into the fast stage. Move a file to the slow stage only when the fast stage would take more than three minutes on the Linux runner of the workflow with it.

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
- `core/` imports nothing from `databases/` and nothing from `migql/generators/`.
- All examples use the bookshop. Nothing comes from a real or private project.
- When a spec leaves a detail open, do not invent it silently. Write the question into [Open questions](../questions/open-questions.md), choose the least surprising option, and mark the choice in the journal.
