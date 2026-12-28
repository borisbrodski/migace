---
type: test-spec
status: open
---

# T6 Poolers, proxies and replicas

## Goal

To find out what MIG-Ace does when something stands between it and the database, or when the address leads somewhere else than the primary: where it works, where it refuses with words that help, and where it does something wrong without saying so. The last kind is what this spec looks for. The owner decides from your findings what is built further.

## What MIG-Ace promises

Read the page "Which address a migration takes" of the host path, when it exists, and [M7.22](../specs/m7-22-one-session-on-the-primary.md), which you may read as the description of what is meant. In short: a migration needs one real session on the primary; the script checks first that it is on the primary, then that its session does not hold the lock of a run already; a migration through a pooler in transaction mode is refused or ends with a clear message; the start check of an application and an instance that waits work through any pooler.

## The setups, each made by a script under `tests/field/poolers/`

Everything from the packages of the system or official images, on your computer.

1. PostgreSQL alone, as the comparison.
2. PgBouncer in front, in each mode: session, transaction, statement. Pools of 1, 2 and 20 sessions. With and without `server_reset_query_always`. The oldest version your system offers and the newest.
3. A primary with two replicas by streaming replication. The address of the primary, of a replica, and a list of all three in one address with and without the option that asks for the server that writes.
4. Pgpool-II in front of 3, with load balancing on, by session and by statement.
5. HAProxy in front of 3, with one port for the primary and one for the replicas; and a failover in the middle of a run: the primary is stopped and a replica promoted.
6. Two more poolers if their packages can be had: Odyssey and PgCat, in transaction mode.
7. The cluster of T3 with a pooler as a service between the application and the database, the init container once through the pooler and once direct.

Services of a cloud are not tried: nothing outside your computer is touched.

## What to play in each setup

- **A run alone:** install, upgrade, a second run that finds nothing, a dry run, `status`. With the runner, with `psql`, and with an application that migrates at its start.
- **A run under load:** the same while the load of T1 goes through the same pooler, so that sessions really change hands.
- **Two runs at once,** and five, of the same script and of two releases. This is the heart: can two ever work at the same time? Look into the ledger and the lock table of the server itself, not only at what the runs say.
- **A run and its watchers:** applications that start and check, and instances that wait, through the pooler, while a run goes on directly; and all of them through the pooler.
- **A run that dies:** killed in the middle of a part, in each setup. How long until another run or a waiting instance goes on? Does a lock stay in a session of the pooler, for how long, and what does everybody who waits see meanwhile?
- **A rolling upgrade:** `start` and `finish` in each setup, with the check of the cluster.
- **Index builds without blocking writes** through each setup: they run outside a transaction.

## What counts as a finding

- two runs that changed a database at the same time, in any setup, however rare: write down how many tries it took;
- a run that changed something and then ended without saying what is done and what is not;
- a message that does not name the pooler or the replica as the cause when it is;
- a wait without an end for a run that is over, and how the person who waits could know;
- a setup in which MIG-Ace refuses although it would be safe;
- a setup that works and that the page calls unsupported, or the other way round;
- a difference between the runner, `psql` and the application in the same setup.

## What to write down

A table: setup against what was played, with "works", "refuses clearly", "fails unclearly" or "wrong without a word" in each cell, and the number of tries. Every finding as a file. And for the owner, at the end of a round, one page: which setups MIG-Ace can call supported, which it must refuse, and which it cannot tell apart.
