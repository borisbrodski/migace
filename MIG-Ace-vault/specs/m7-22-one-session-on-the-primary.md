---
type: spec
status: open
---

# M7.22 One session on the primary

Question 163, decided by the owner on 28 December 2026; see [Answers after M7.5](../decisions/answers-after-m7-5.md) and the [journal](../journal/2026-12-28-a-night-of-answers-and-a-look-at-the-open-questions.md).

A migration needs one real session on the server that takes writes. Between an application and its database there can be a pooler that gives every transaction another session (PgBouncer and others in transaction mode), a proxy that sends some statements to a replica (Pgpool-II and others), or an address that leads to a replica. The start check and an instance that waits are safe there as they are built: each asks with one statement. A run is not.

What is known and what is not: the coder tried PgBouncer 1.16.1 in transaction mode (M7.19). Amazon documents that RDS Proxy keeps a client on one connection once it uses `SET` or `pg_advisory_lock`, which the script does at once; that was not tried. The review could try no pooler.

## The script

The order is the owner's: first the primary, then the lock.

- **M7.22-AC-01** The first statements of a run ask `pg_is_in_recovery()`. On a replica the run ends before it changes or locks anything, and says that this server only reads, that a migration needs the primary, and what the usual names of such addresses are (a service that ends in `-rw`, the port of the primary of a proxy). The dry run has this check today; it becomes the one check of every run.
- **M7.22-AC-02** Before the run takes its lock, it asks `pg_locks` whether its own backend holds that lock already. A session of its own never does at that moment; a session that a pooler shares with another run does. Then the run ends before it changes anything and says so: another run works in this same session of the database, which happens behind a pooler in transaction mode; connect to the server itself or through a pooler in session mode. A test without a pooler: a second run of the script in a session that holds the lock.
- **M7.22-AC-03** A step that finds the settings of its session gone, or another `pg_backend_pid()` than the one the run noted at its start, ends with a message in words in place of `unrecognized configuration parameter`: this statement reached another session of the database than the ones before; what was done is recorded, nothing is half done by this; connect directly and start the run again. The outcome of such a run in the ledger is its own kind and breaks no installation (as `interrupted`, M7.19). A test without a pooler, with a session that is swapped by the test.
- **M7.22-AC-04** A statement that a replica refuses in the middle of a run (`cannot execute … in a read-only transaction`), which is what a proxy that spreads statements can lead to, ends the run with the same kind of message and outcome as AC-03.
- **M7.22-AC-05** While a run or an instance waits for the lock of a run, its line of every minute says how long the session that holds the lock has been idle, when it is (`state` and `state_change` of `pg_stat_activity`, as far as the user may read them), and after five minutes of idleness that the run may be over and its lock left behind in a pooler. It still waits: the owner's rule is to wait without a limit.

## The runners and the application

- **M7.22-AC-06** Try the test with two connections that the review thought of, with the PgBouncer of M7.19, and write into the journal what it finds for the modes session, transaction and statement, for pools of one, two and twenty sessions, quiet and under load: the first connection begins a transaction and notes its backend; the second begins one too; both end; the first asks for its backend again. Behind a pooler in transaction mode the backend can have changed; with a session of its own it never does. If the test finds the pooler every time, the Java runner makes it before `migrateIfRequired()`, `migrateStart()` and `migrateFinish()` and before a command that changes a database, and refuses with the message of AC-02. If it does not find it every time, build nothing of it, and say in the journal how often it missed.
- **M7.22-AC-07** `MigAce` takes a connection for the migration apart from the one of the application: a second data source or an address, user and place of the password as the runner has them (the names are provisional). With it, `migrateIfRequired()` migrates through that connection and checks through the application's. The page for developers says when it is needed: the data source of the application leads through a pooler.
- **M7.22-AC-08** The chart has the connection of the migration as values of its own, beside those of the application, for the init container, the Job and the manual way, with the same rule for the password as everywhere: a reference to a secret, never the value. The example shows an application behind a pooler whose init container connects to the primary.
- **M7.22-AC-09** `MigAceCheck.verify()` and an instance that waits stay as they are. A test holds what makes them safe: each asks for the lock with one statement and holds nothing after it.

## The pages

- **M7.22-AC-10** A page of the host, "Which address a migration takes": one real session on the primary; for each common setup what that means (a server alone; a primary with replicas and a manager of failover; an operator in Kubernetes with its services for writing and reading; a pooler in session and in transaction mode; a proxy that spreads statements; RDS Proxy, with what Amazon documents and the note that it was not tried; services that offer a pooled and a direct address), and each message of this spec with what to do. Setups with several servers that take writes are named as not supported.

## Not in this spec

A script that needs no session (the way (c) of question 163). What the tester finds with [T6](../test-specs/t6-poolers-and-proxies.md) becomes a spec of its own.
