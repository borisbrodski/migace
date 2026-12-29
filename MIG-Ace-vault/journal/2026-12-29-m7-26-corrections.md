---
type: journal
date: 2026-12-29
milestones: [M7.26]
---

# M7.26 Corrections of the review of 29 December

What was built for [M7.26](../specs/m7-26-corrections-of-the-review-of-29-december.md).

## AC-01 The red workflow

- **The cause** was as the review saw it. A database in a thread answers a failed call with the message and the code of the error. The character at which PostgreSQL stopped, which `93f1c80` started to read, did not cross.
- **The repair:** the thread passes `position` on, and the other side puts it on the error again (`databases/postgresql/worker/pglite-worker.mjs`, `databases/postgresql/src/worker-databases.ts`). The test that was red holds the place now, and the test of an error that comes back from the thread asks for its character.
- **Why the coder pushed it red:** the small set picked `part-states.test.ts` for the change of `part-states.ts` and not the tests of the thread, and the coder ran the packages `migql` and `cli` by hand, but not `databases`. The table of `tools/test-change/test-change.mjs` has a row now: a change of `part-states.ts`, of `worker-databases.ts` or of the thread picks both test files.
- An editor was not wrong meanwhile: its thread makes the whole run with the code of `part-states.js`, where the error never crosses.

## AC-02 The sentence of CLAUDE.md

It names `questions/open-questions.md` now.

## AC-03 A parameter for an administrator with psql

Nothing changes until the run scripts of M7.24-AC-16 exist, as the criterion says. The spec stays in work for it.

## AC-04 A report that cannot be written

- `migql/test/server/report-file.ts` has `writeReport`: it makes the folder and writes the file, and an error says where the test writes and that the user of the tests must be able to write there, with what the system said.
- The report stays in `build/psql-report/`: the page is written from it, so a temporary folder that goes with the test would not do.
- The tests that stop with "The Java runner is not built" are left as they are, as the criterion says.

## Tests

- `databases/postgresql/test/worker-databases.test.ts`, `migql/test/report-file.test.ts`.
- Deliberate breaks: two more in `errors-at-their-place.json` for the thread, two in `m7-26-corrections.json`; all noticed.
