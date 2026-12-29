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

## Found in the workflow on the way: the sample ended with 143 on the signal

The run of `9f856d3` failed in one job, the samples on Linux: "on the signal with which a cluster stops a pod, the application closes down and ends with the code 0" got the code 143.

- **The cause is in the sample, not in the test.** The sample registered the hook that ends it with 0 behind `application.run(args)`. Spring prints "Started BookshopApplication" inside that call. The test sends the signal when it sees the line, and a cluster can send it at any moment: between the line and the hook, the process took the signal as every Java process does and ended with 143.
- **The repair** (`samples/spring-boot-bookshop/src/main/java/shop/BookshopApplication.java`): the hook is registered before the start, and learns the context from an initializer, which Spring calls when it has made the context. An application that could not start keeps the code of its failure: the hook forces 0 only when `run` did not throw.
- **No new test:** the window is a few milliseconds, and the test that exists is the one that met it. The eight tests of the sample on a real PostgreSQL ran here with the repair, the refusal with its code among them.
