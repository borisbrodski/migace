---
type: journal
date: 2026-12-31
---

# M7.32 A migration gives way to the application

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-06 to AC-10. The note before this one: [A refusal changes nothing](2026-12-31-m7-32-a-refusal-changes-nothing.md). **AC-06, AC-07, AC-09 and AC-10 are built. Of AC-08 the half for a portion is built; the half for a step that is no portion is the work of M7.33-AC-05.**

## The finding, seen first

The small scenario of the tester is a test now, `migql/test/server/gives-way-on-server.test.ts`: the application changes row A and, some time later, row B in one transaction, while a portion has locked B and asks for A. Before the change, on a server:

- the application comes back after 0.3 s: the part fails with `deadlock detected`, and the run stops;
- the application comes back after 1.5 s: the application loses its transaction with `40P01`.

Both for a data part with `batch` and for the copy of a rename.

## What was built

**AC-06 A portion gives way.** A portion of `batch` (`migace_batch` in `databases/postgresql/src/script.ts`) and of the copy of a rename (`renameColumnInPhases` in `migql/generators/postgresql/rename-in-phases.ts`) sets its lock limit to half of the `deadlock_timeout` of the server, for its transaction alone, whatever the lock limit of the run is. A portion that got no row is taken back; the run pauses 50 ms, twice as long with each try in a row, up to the pause of the run (`lock_pause`); then it tries again. A limit of tries (`lock_attempts`) ends the run as before, as one that gave up at a lock. The copy of a rename does all of this in its own block and calls no function of the script, because its statements are also sent without a script, by the cases of a renamed column and by the tests.

**What else was needed: a smaller portion.** With portions of 5,000 rows, a data part on 20,000 rows under the load of the test took 17.6 s and 21.2 s in two runs, against 0.2 s without load, and once ended only when the load did: a portion that gave way came back as large as before, and met the application again. So a portion that gave way comes back half as large, down to one row (for the copy: one block of the table), and a portion that got through is followed by one twice as large, up to the size that the part names. With that the same part took 1.8 s.

**AC-07 A deadlock is no failure of a part.** Where PostgreSQL ends a statement of a step or of an object of `schema/` as the victim of a deadlock, the step is tried again like one that got no lock, with the same limits; the try is recorded with the state `no lock`, the code `40P01` and the words "ended by PostgreSQL in a deadlock with another session". A run with a limit of tries ends with the outcome `gave up at a lock`. A portion cannot be the victim: PostgreSQL looks for a deadlock in the session that has waited for `deadlock_timeout`, and a portion waits half of that. So the handlers of a portion catch the lock limit alone; a break that took the deadlock out of them was noticed by nothing, which is how this was found.

**AC-08, the half for a portion.** A try that got no lock says who holds it when the waiting has lasted a second, and then as often as `lock_report` says (a minute): not with the first try, since a portion gives way twice in a second. For a step that is no portion the first try ends after the lock limit of the run, five seconds, so its first word comes then, as before. To say it after one second there, the step would have to end its first wait after a second; that changes what a try is, and belongs to M7.33-AC-05, which is about the same line.

**AC-10 The pages.** *Upgrade without downtime* says what an application has to expect during `start`; *An upgrade failed* names the two cases under "If nothing was wrong with your rows". No page reads a deadlock as a row that only one database has.

## AC-09 The proof on a server

The small scenario, with the application coming back after 0.3 s and after 1.5 s: the application commits, and `start` ends without a failure, for `batch` and for the copy.

Under load: eight sessions that each change three rows of a table of 20,000 rows in one transaction, in an order that is not the order of the keys, with a millisecond between two statements, for thirty seconds; the migration starts after ten. Each session has rows of its own, so that whatever ends a transaction is the migration and not another session of the application. The data part has `batch: 5000 by id`. The test writes its numbers to `build/under-load/`.

| PostgreSQL | Migration | Transactions | Deadlocks | Lock limits | Longest transaction | The migration took | Portions that gave way |
|---|---|---|---|---|---|---|---|
| 15.20 | data part with `batch` | 27,741 | 0 | 0 | 546 ms | 3.3 s | 5 |
| 15.20 | `start` of a rename | 28,687 | 0 | 0 | 551 ms | 2.0 s | not counted |
| 18.7 | data part with `batch` | 28,407 | 0 | 0 | 528 ms | 2.8 s | 4 |
| 18.7 | `start` of a rename | 30,999 | 0 | 0 | 541 ms | 0.7 s | not counted |
| 14.25 | data part with `batch` | 52,873 | 0 | 0 | 517 ms | 1.8 s | 3 |
| 14.25 | `start` of a rename | 47,747 | 0 | 0 | 525 ms | 4.8 s | not counted |

15.20 and 18.7 ran in containers on the computer of the session, with the same test pointed at them; 14.25 is the PostgreSQL installed there, which the tests of the session use as a dry run. The workflow plays the test on its own versions.

**What the numbers say.** No transaction of the application is lost. The price is the longest transaction: about half a second, which is the time a portion waits before it gives way, while the application waits for a row of that portion. A shorter wait would lower it; the tester measured with 300 ms. Half of `deadlock_timeout` is what the spec names, and an administrator who lowers `deadlock_timeout` lowers this with it.

## Tests and breaks

- `migql/test/server/gives-way-on-server.test.ts`, nine tests; one older test of `data-parts-on-server.test.ts` follows the smaller portions and the first word after a second.
- Deliberate breaks: `tools/break-series/breaks/m7-32-gives-way.json`, eleven. Ten were noticed at once; the eleventh, a portion that stays small, showed a weak assertion, which is corrected. Three older entries followed the new text.
- The fingerprint of every script changed again with the functions of the script; the release files of the bookshop and of the sample have their new ones.

## AC-23 The page says what happens

*An upgrade failed* said that a step which waits for a table "never makes the application wait behind it". It does, for as long as one try lasts, and *Running migrations* said so already. The page says the same now, names the two limits, `lock_timeout` for one try and `lock_attempts` for the number of tries, and what a host can do: find the session that the run names, and choose the limits. No number stands there: the lengths of a try and of a pause by default are question 175. `tools/website/waiting-for-a-table.test.ts` holds the sentences, with those of AC-10.

