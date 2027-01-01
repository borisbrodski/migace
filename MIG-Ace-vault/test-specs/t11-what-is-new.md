---
type: test-spec
status: open
---

# T11 What is new, to break when it is built

The coder builds these while you test. Each was decided by the owner in the night of 31 December and on 1 January, each changes what an upgrade does, and none has met a database of yours. Play a part when the status of its spec says that it is built; the spec of the coder is your description of what is promised, and `decisions/answers-after-m7-5.md` has the owner's words. As always: what is promised and does not hold is a finding; what is not promised and hurts is a finding too.

## The schema that a database should have (M7.29)

A run checks the schema before it migrates and after it, against a description that the script brings, and `migace-runner verify` does it on demand.

- Change a database by hand in every way that the description knows and in every way that it does not: a column, its type, its length, its default, a mandatory rule, each kind of constraint, an index and each of its options, a sequence and its increment, a view, a function, a trigger; then a policy, a rule, a comment, a right, a tablespace, a statistic. For each: does the check before refuse, with which words, and can a host act on them without a developer?
- The ignore list: add, remove, list; an object of an administrator that is ignored and then meets a later release which makes an object of that name.
- The states: a check that fails before; after; a run that is killed between the two; the same script again; a patched script; the two options that skip a check; a rolling upgrade, where the check after comes with `finish`.
- **Where the database came from:** installed; upgraded through every release; loaded from `pg_dump` in the plain and in the custom format; moved with `pg_upgrade` from 15 to 18; a logical replica; a database of a cloud service if you have one. The description must hold for all of them: your finding about a check with a list after a dump is why.
- Every version of PostgreSQL that the tests have, and a description that a script of an older MIG-Ace wrote.

## A rename that changes the type (M7.36)

- Every conversion of T10's list of types, with both versions writing between the phases: what the old version wrote is there, converted; what the new version wrote is there.
- A value that cannot go back (`convert-back` refuses): the write of the new version fails; what does its user see, and what does the page promise?
- A conversion that loses on the way back (a time that becomes a date): the note of the proof.
- Rows at the edge: the largest number, an empty text, a time at the change of the clock, a value that is empty.
- With M7.39: a rename of a column that was renamed one release before, in one upgrade. MIG-Ace is to refuse that at the build. Does it, and in every combination of rename, conversion and guard?

## A change that lets a database hold more (M7.37)

- The three ways, `at-once`, `after-finish`, `after-ha-baseline`, for a longer `varchar`, a `varchar` that becomes `text`, a `numeric` with more digits, a column that becomes optional, a new value of an enum in each of its mappings.
- The real application of each version between the phases: the old one never meets a value that it cannot hold, in the two guarded ways; the new one gets the refusal of the guard, and its helper recognises it.
- The call `inEffect(...)` of the library and the function of the database: before `start`, between the phases, after `finish`, after the HA baseline has moved; with three pods that ask at once; through a pooler; with a name that does not exist.
- The lift after the HA baseline: a database that jumps over the release of the change; one that takes every release; one whose application was rolled back between the phases.
- A table of a million rows: the guard is promised to cost nothing. Measure `start` and what the application waits.
- A view on the column, and an index with another operator class: the review measured on PostgreSQL 16 that the first stops the statement and the second is built again under its lock.

## The history of a build (M7.38)

- Two builds of two commits, in both orders; two branches before and after a merge; a squash merge; a rebase; a working tree with a change; a checkout without depth, as your build service makes it; a build on a database of a release, and of a later release that the build does not know.
- T7's tree: every installation that ever took a build that was no release.

## The corrections of the last two days

When the status of a finding says `corrected`, its scenario is played again, as T9 says. These are the ones whose correction changed much, so play around them too, not only the scenario:

- a refusal changes nothing (every refusal, by the runner, `psql` and the library, and what the installed application says afterwards);
- a migration gives way to the application (your deadlock play at each load, and a table with a hot row that every transaction touches);
- a setting reaches the session of the run alone, and the runner refuses a pooler (every pooler you have, each mode; `psql` through each, which nothing refuses);
- one try for a table lasts half a second (your cluster play behind a report: how long does the application stand still now, and does `start` still come through when the table is never free for long?);
- a part that the ledger does not know is a new part (a renamed part with and without `former-names`, on a snippet that is half done);
- the values that the proof writes into columns that go (your split, your two renames, and copies that convert).
