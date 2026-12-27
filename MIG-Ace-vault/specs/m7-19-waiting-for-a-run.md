---
type: spec
status: in work
milestone: M7.19
---

# M7.19 Waiting for a run

## Goal

An instance that meets a run of another instance waits exactly until that run has ended, by a lock, and does not ask again and again. A run that has nothing to do disturbs nobody.

## Builds on

- Question 148 and the owner's word of 27 December in [Answers after M7.5](../decisions/answers-after-m7-5.md): wait for a lock. The lock is the advisory lock of a run, because a lock on a table ends with its transaction and a run is many transactions. **[direction]**
- [M7.16](m7-16-corrections.md): the waiting that is built, every 250 ms for at most a minute.

## How to work

Find out first and write to the journal: where in a run the key `run` is set to `running`, and why a run without a part to do sets it; what the shared form of the advisory lock needs (rights, a session, a transaction of the caller); and what happens behind a connection pooler that gives every transaction another session, for the lock of the run itself too. If the pooler breaks the lock of a run, that is a finding of its own and a question for the owner, not something to work around here.

## Acceptance criteria

- **M7.19-AC-01** A run that finds nothing to do does not mark the database as running. The test that found the failure on 24 December, two applications that migrate at their start at the same time, passes a thousand times in a row without the waiting of M7.16.
- **M7.19-AC-02** `migrateIfRequired()`, `migrateStart()` and `migrateFinish()` wait for a run of another instance by the advisory lock of the run. **Correction of the review, 27 December:** not by one call that blocks. [Execution and ledger](../architecture/execution-and-ledger.md) records why the run itself waits for its lock in a loop: a session that blocks in `pg_advisory_lock` keeps a transaction open, and `create index concurrently` of the run that holds the lock waits for every older transaction, so the two wait for each other. A waiting instance therefore asks with the call that does not block (`pg_try_advisory_lock_shared`), gives the lock back at once when it gets it, and otherwise sleeps a short time and asks again, each time in a transaction of its own that ends. The lock is still what decides, and it still ends with the connection of the run. By default it waits without a limit **[decided]**; `waitForRun(Duration)` and `--wait-for-run <seconds>` set one, and after it the call fails and says that the application is to be started again when the migration has finished. While it waits it prints one line when it starts to wait, with the snippet and the part that the other run is at, and one line each minute. A test of the server stage: a run that builds an index with `concurrently` while three instances wait ends, and none of them holds it up.
- **M7.19-AC-03** `MigAceCheck.verify()` does not wait by default, as today. With `waitForRun(Duration)` it waits the same way. It takes no lock when no run is going on, sets nothing in the session that stays, and works inside a transaction of the caller without leaving a lock behind when it returns; a test on a connection in a transaction proves it. The rule of M9.2 that the check takes no lock is changed to this, in the spec and in the contract.
- **M7.19-AC-04** A test of the server stage: a run of ten seconds; a second instance that waits returns within a quarter of a second after the run has ended, and a third with a limit of two seconds fails after two seconds with the message.
- **M7.19-AC-06** **The lock is the truth, not a mark.** **[decided]** Whether a run is going on is decided by the advisory lock alone, which PostgreSQL takes away when the connection that holds it ends, however it ends. The key `run` of the meta table says where a run is or was, for the messages; it never keeps an instance waiting or from starting by itself. A database whose key says `running` while nobody holds the lock is one whose run died: the check and the runners treat it as a run that failed at that part, say that the run ended without a word, and the next run goes on there. The same holds for the key of a phase.
- **M7.19-AC-07** Tests of the server stage for M7.19-AC-06: a run is killed with the signal that cannot be caught, in the middle of a part; and the server ends the connection of a run. In both, an instance that waited goes on within a second and reports the run that died; a check that starts later does the same; nobody waits for ever.
- **M7.19-AC-08** Every place in the script, the runners and the check where a mark in a table is read to decide whether to wait or to refuse is found and listed in the journal, with what it does after this milestone.
- **M7.19-AC-05** The pages for hosts and for developers say what an instance does when it meets a run, and what a pooler means for it, in the words of the finding.

Waiting for a lock on a table, and what a broken installation is. From question 154, the owner's word of 27 December: waiting is not a broken state; the default is to wait as long as it takes; optionally the run fails and says that it is to be started again. **[decided]** That the same holds for a lock on a table is how the review reads it. **[direction]**

- **M7.19-AC-09** A part that does not get the lock of a table within its lock limit gives the lock request up, pauses and asks again, as today, so that the writes of the application never queue behind it. By default it does this without an end. While it waits it prints one line when it starts, with the table and, where the database shows it, the session that holds the lock and since when, and one line each minute. The number of tries is a parameter of the run that sets a limit; with a limit, the run ends when it is reached and says that nothing is wrong with the database and that the same run is to be started again when the table is free.
- **M7.19-AC-10** A run that ended this way, and a run that ended without a word (a lost session, a killed process; M7.19-AC-06), do not make a broken installation: no phase of this or of a later script is refused for it, and the next run goes on at that part. The ledger records the try with its kind: gave up at a lock, or did not end.
- **M7.19-AC-11** An installation is broken, in the sense of [M7.18](m7-18-a-release-with-a-mistake.md), only by a part whose statement the database refused with an error of its own: of the data, of a constraint, of an object that is missing, of a right. The ledger keeps the code of the error of every failed try, and the rule of the refused phase reads the kind from it. An error that the script does not know counts as one of the statement, the safe side.
- **M7.19-AC-12** The scenario `lock-held` of `tests/mistakes/` changes with it: the installation whose part met a lock is not broken, the phase `start` of the next release runs and goes on at that part. A new scenario plays a session that is lost in the middle of a part, with the same expectation. The sentence that M7.18 added to the message of a refusal ("Or, if what stopped that run is gone …") goes, because that case is no refusal any more.

## What to write down

The finding about a pooler, with the versions it was tried on.
