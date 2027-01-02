---
type: finding
date: 2027-01-02
commit: fee042e (product as of 78c639a)
spec: T8 (P4, five programs at once), T9
severity: breaks an upgrade
status: corrected
---

# A database that is up to date ends with an error while another tenant is upgraded, and the message tells the host to end that upgrade

## What I did

Two shops in one database, a schema for each, as *One schema, and nothing else* describes it. `north` is at 2.2.0. `south` is being upgraded to 2.2.0. Meanwhile somebody starts the script of 2.2.0 for `north` once more, as a pod or a nightly job does. The runner goes directly to PostgreSQL 18. There is no pooler.

```sh
migace-runner migrate --yes --schema north --url … migration-script-pg.sql
```

## What I expected, and why

Code 0 and "The database is up to date", as without a neighbour. The lock is one for each schema, and a run that has nothing to do takes none.

## What I saw

Code 1, and both sentences in one output:

```text
The database is up to date: s1:970c7dbb….
ERROR: The last statements of this run reached another session of the database than the one in which it began: a pooler stands between this run and the server. The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number 140, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.
```

Nothing of it is so. Session 140 is the healthy upgrade of the other shop. Who follows the message cuts it off in the middle, and then looks for a pooler that does not exist. `check` says code 0 at the same moment.

## How often

| The upgrade of the neighbour | Starts of `north` meanwhile | End with the error |
|---|---|---|
| on the same computer, 1 s | 4 | 0, 1 and 1, in three rounds |
| over a line of 5 ms each way, 3.1 s | 38 and 39 | **28 and 32** |
| its client stands still (a laptop that sleeps, a host that swaps) | 1 | 1, every time |

**With one schema too.** The database is recorded as done a moment before the run gives its lock back, and who asks in that moment gets the error. Five runners that start the same phase at once, as the pods of a deployment do, on the same computer and with nobody ended: **3 of 15 plays** had one runner with code 1, after the phase `start` as well as after `finish`. Ten pods 0.4 s behind each other, four rounds, had none. I found it by `all-at-once.mjs` (seed 88, play 11) and by the pairs of the search (seed 20270102, scenario 16).

`psql` does not have it, since it always sends the whole script. The runner has it, and so has the library: an application that migrates at its start gets a `MigrationFailedException` with this text and does not start.

## What I think the cause is

`MigAce.java`, about line 200: where the stored fingerprint is that of the script, the runner sends no statement of the main part, but it does send those behind `-- @migace finally`. There the block that gives the lock back (`script.ts:3165`) finds neither a lock nor its mark `migace.session_pid`, which is right, for nothing began. It takes the missing mark for another session as soon as **any** session of the database holds a lock of MIG-Ace and is not `active` at that moment. It does not ask for which schema. A run is not `active` between two of its statements, so the chance grows with the distance to the server.

Without a run there is nothing to give back. The block could tell "nothing began in this session" from "my session is another one": by `migace.run`, as the block before it does ("a database that was up to date got no statement"), and by the schema of the lock.

## The scenario as data

`RELEASES=<tree>/releases RUNNER= node tests/field/search/pooler-that-is-not-there.mjs`, four cases; and `search.mjs again` with five runs of 1.3.0 > 1.4.0 in two phases.

**Tried again on 72067b70, 2027-01-02: half.** Beside the run of another schema it is right: 0 of 48 starts over the line of 5 ms, 0 with a client that stands still, and the application with the library starts. **With one schema it is as before:** five runners that start the same phase at once, 3 of 12 plays with one runner at code 1, after `start` and after `finish`:

```text
The phase start of this script has run on this database: s1:138a90b3…. The phase finish is a run of its own.
ERROR: The last statements of this run reached another session of the database than the one in which it began: a pooler stands …
```

The lock that it meets is of its own schema here, held by the run that did the work and has not given it back yet. What tells the two apart is not the schema but that this runner sent no statement of a run. To play it: `play.mjs` with `{"install": "1.3.0"}, {"seed": true}` and the phases `start` and `finish` of 1.4.0, each with `"runs": 5`; about one play in four.

**Met again on 0b0a33b7, 2027-01-02,** without looking for it: 1 of 20 plays of `all-at-once.mjs` (seed 88, PostgreSQL 16, 1.1.0 to 2.2.0, `finish`), one schema, five programs, one runner at code 1 with the sentence about the pooler. The schema and the rows were those of one run.

**Tried again on 6dca18f0, 2027-01-02: right, as far as chance lets me say it.** One schema, five runners that start the same phase at once, 1.2.0 to 1.3.0, `start` and `finish`: 0 of 36 plays with a runner at code 1. The product of before, 0b0a33b7, had 2 of 36 in the same scenario, so the scenario finds it, but seldom. `all-at-once.mjs` with seed 88, which found it the last time: 0 of 20. The four cases beside the run of another schema are right as before, 0 of 48 starts over a line of 5 ms.
