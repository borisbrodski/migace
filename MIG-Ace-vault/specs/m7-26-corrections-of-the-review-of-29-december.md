---
type: spec
status: open
---

# M7.26 Corrections of the review of 29 December

From the [review of M7.19 to M8.5](../journal/2026-12-29-review-of-m7-19-to-m8-5.md). Small, and the first thing of the next session, because the first one is a red workflow.

- **M7.26-AC-01 The workflow is red since `93f1c80`.** Run 52522097656, on the three systems, and the same on the computer of the review: `databases/postgresql/test/worker-databases.test.ts`, "the names before the parts of a snippet are the same as with a database in the process". The database in a thread gives a failure without `at`, the place of the error that the commit added; the database in the process gives it. Where the review looked: the thread answers a failed call with `{ message, code }` (`databases/postgresql/worker/pglite-worker.mjs`), so the `position` of an error of PostgreSQL does not cross. Repair it, with the test that exists, and add a row to the table of `tools/test-change/test-change.mjs` so that a change of `part-states.ts` picks the tests of the worker. The rule holds: nothing new is pushed on a red run but its repair.
- **M7.26-AC-02 `CLAUDE.md` says "The questions that wait for the owner are listed in the review of 24 December in the journal."** That is long past. The sentence names `questions/open-questions.md`, where a question without a closing mark waits.
- **M7.26-AC-03 A parameter of a run for an administrator with `psql`.** Today two settings say one thing: `-c migace.parameters=install -c migace.install=yes`. The reason is good (a setting left in a session must not count), and the run scripts of [M7.24](m7-24-answers-to-the-questions-158-to-167.md)-AC-16 hide it. Until they exist nothing changes; when they exist, the page shows the run scripts first and the two settings as what is behind them.
- **M7.26-AC-04 The test of the Java runner's dry run and three tests of `psql.test.ts` stop with "The Java runner is not built".** Right for a computer without it. But `psql.test.ts` also failed here because the folder `build/psql-report` could not be made by another user than the owner of the clone. A test that writes a report makes its folder with the helper for temporary folders, or says in its error what it needs.
