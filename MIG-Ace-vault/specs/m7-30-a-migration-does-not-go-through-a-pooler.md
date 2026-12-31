---
type: spec
status: in work
---

# M7.30 A migration does not go through a pooler

The owner's answer to question 169, 31 December 2026; see [Answers after M7.5](../decisions/answers-after-m7-5.md). It follows [M7.22](m7-22-one-session-on-the-primary.md).

With a real connection a run stays in one session of the database until the connection ends: nothing can move it. A statement in another session happens only behind something that is no session, a pooler in transaction mode or a proxy that spreads statements. The guards of M7.22 catch that when it happens. The owner wants more: it should not happen. Where PgBouncer is used, the migration takes a direct connection, and where MIG-Ace can see that it does not, it refuses.

## What is accepted as built (question 169)

- **M7.30-AC-01** A run that a guard stops because a statement reached another session stays `running` in the ledger until its session ends, and the next run records it as `interrupted`. No new format of the ledger. The page of the host shows, beside the message of MIG-Ace, the raw message of PostgreSQL that a host sees when the swap falls into the middle of a part (a function `pg_temp.migace_…` does not exist), with the same advice: connect directly.

## Finding a pooler: a way to try

The test with two connections (M7.22-AC-06) found a pooler only sometimes and was not built. The review proposes another sign. It needs no second connection and no luck; it is **not tried**.

- **M7.30-AC-02 Try it and write the numbers into the journal.** When a connection begins, the server tells the client the number of the process that serves it, with the key for a cancel request. A pooler that speaks the protocol of PostgreSQL answers this itself, with a number of its own making. The JDBC driver keeps what it was told (`PGConnection.getBackendPID()`); the server says who really serves the session (`select pg_backend_pid()`). The idea: with a real session the two are the same, always; behind PgBouncer they are not. Try it with the PgBouncer at hand in the modes session, transaction and statement, with pools of 1, 2 and 20, quiet and under load, a hundred connections each; with the server itself; through a plain forwarder of TCP (the relay of the tester will do, or `socat`), which must count as direct because it keeps the session; and, if their packages can be had, Pgpool-II, Odyssey and PgCat. For each: how often were the two numbers the same? The same in every direct case and different in every case with a pooler is what is needed. Anything else: write it down and build nothing of AC-03.
- **M7.30-AC-03 If the sign is exact, enforce it** in the Java runner and the library, before the first statement of a run that would change a database: `migrateIfRequired()`, `migrateStart()`, `migrateFinish()`, and the commands `migrate`, `start`, `finish` of the runner. A connection through a pooler is refused with the message of the page: a migration takes a direct connection to PostgreSQL; in Kubernetes that is the init container with the address of the database itself; where the application's own data source leads through a pooler, `migrateThrough(direct)`. The sign cannot tell the mode of a pooler, and a pooler in session mode is safe: an option says "this pooler is in session mode" (provisional: `--pooler-in-session-mode`, a method of the API, no value of the chart) and lets the run go on, with the guards of M7.22 as the net. The start check (`MigAceCheck.verify()`), `status`, `verify` and a dry run go through any pooler, as today.
- **The answer to question 173, of 31 December:** AC-03 is built as it stands. Pgpool-II is not found by the sign and counts as direct; the page *Which address a migration takes* says so in a paragraph of its own: what Pgpool-II does (one session for a client, reading statements to a replica where load balancing is on), that the guards of M7.22 answer the second, and that the address of the primary itself is still the right one. The refusal holds for `status`, `verify` and every dry run too ([M7.32](m7-32-the-third-test-round-what-breaks-and-what-disturbs.md)-AC-15); the start check goes through any pooler. AC-04 and the refused half of AC-07 no longer wait.
- **M7.30-AC-04 What `psql` cannot check.** `psql` does not give a script the number it was told. A run with `psql` has the guards of M7.22 and no more; the page says so.

## The chart and the pages

- **M7.30-AC-05** The chart knows whether the application goes through a pooler: a value says so (provisional: `database.pooler: true`; `values-pooler.yaml` sets it). Then the address of the migration (`migace.database.url` or what M7.22-AC-08 called it) must be set and must differ from the application's, and `helm template` fails with a sentence that says why when it is not. The example shows an application behind PgBouncer whose init container goes to PostgreSQL itself.
- **M7.30-AC-06** The pages say it where a host and a developer look first, not only on the page of addresses: the page of the chart, the page of the three ways to run `start`, and "Getting started" for Kubernetes each have the two sentences: where PgBouncer or another pooler stands before the database, the application may use it and the migration does not; the init container, the Job and the runner of a host take the address of PostgreSQL itself. The page of addresses has the reason and what MIG-Ace checks.
- **M7.30-AC-07** A test of the cluster (`tests/cluster/`), with PgBouncer in transaction mode as a service between the application and the database: the sample with its init container on the direct address upgrades without a word; the same with the init container on the pooler's address is refused, and the pods of the old version keep serving.
