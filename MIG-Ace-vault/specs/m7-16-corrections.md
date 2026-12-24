---
type: spec
status: done
milestone: M7.16
---

# M7.16 Corrections after the review of M7.12 to M8.2

## Goal

What the [review of 24 December](../journal/2026-12-24-review-of-m7-12-to-m8-2.md) and the coder's own questions 133, 134, 138 and 139 left to correct, as far as it needs no decision of the owner.

## Acceptance criteria

- **M7.16-AC-01** From question 134: when a view of `schema/` changed, the end of a run replaces it without `cascade`. What is built on it, views and the functions and procedures with a body in SQL, is taken away and brought back by the way of M7.15-AC-01, with the permissions it had. The definition of an object that does not come back, such as one of an administrator, is written into the log. A test of the server stage.
- **M7.16-AC-02** From question 133 (b): a part that drops a column on which a generated column is built writes one line into the log of the run that names the generated column that went with it. The other kinds of question 133 stay with PostgreSQL, which refuses the part and names what uses the column.
- **M7.16-AC-03** From question 138 (b): a phase `finish` that has no part does not print "Nothing to do." alone. It says that the database is marked as finished at this release and that instances of an older release cannot start from now on.
- **M7.16-AC-04** From question 138 (c): the start check writes its message as one line of its own, with the logger of the Java platform at the level of an error, before it throws. A test reads the line. The Spring sample then shows it without a change of the sample.
- **M7.16-AC-05** The pod of the release before that is listed as `Error` after a rollout in the way by hand ([journal of M7.14](../journal/2026-12-23-m7-14-ways-to-run-start.md), "More findings of the runs") is looked into, not assumed: which process ended with which code on which signal. If it is the sample that ends with another code than 0 on the signal of the cluster, the sample ends well on it, and the guide says what an application must do. The journal has the finding.
- **M7.16-AC-06** From question 139 (b): with `ha.enabled`, the editor warns about a `start` part that gives a column a narrower type, from the types that M8.2 knows, with the quick fix that adds `phase: finish` and the sentence that `mig test` decides.
- **M7.16-AC-07** The test of two runners at the same time in `phases-on-server.test.ts` says what it needs when the driver of the Java runner is not built, in one line, where it fails today with a missing folder.

- **M7.16-AC-08** The fast stage is measured for each package on the Linux computer of the workflow, and the numbers of 19 December and of today are in the journal. Tests that start a database for a whole command, or take more than a few seconds each, move to the slow stage, until the fast stage is under five minutes there. No test is removed. A test in `tools/` fails when the fast stage of a package grows over a limit that the journal reasons.

## What to write down

Nothing beyond the findings of M7.16-AC-05.
