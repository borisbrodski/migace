---
type: spec
status: open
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
- **M7.19-AC-02** `migrateIfRequired()`, `migrateStart()` and `migrateFinish()` wait for a run of another instance by asking for the advisory lock of the run in its shared form, and give it back at once. They do not ask again in a loop. The time they wait at most is a setting of the call, `waitForRun(Duration)`, with a minute as its default; the runner takes `--wait-for-run <seconds>`. After that time they fail with what the check says, and the message names the setting.
- **M7.19-AC-03** `MigAceCheck.verify()` does not wait by default, as today. With `waitForRun(Duration)` it waits the same way. It takes no lock when no run is going on, sets nothing in the session that stays, and works inside a transaction of the caller without leaving a lock behind when it returns; a test on a connection in a transaction proves it. The rule of M9.2 that the check takes no lock is changed to this, in the spec and in the contract.
- **M7.19-AC-04** A test of the server stage: a run of ten seconds; a second instance that waits returns within a quarter of a second after the run has ended, and a third with a limit of two seconds fails after two seconds with the message.
- **M7.19-AC-05** The pages for hosts and for developers say what an instance does when it meets a run, and what a pooler means for it, in the words of the finding.

## What to write down

The finding about a pooler, with the versions it was tried on.
