# T6 played — poolers, proxies and replicas

`node -v`: v22.22.2 · PostgreSQL 17.12 · commit 3e3b4e4 (the MIG-Ace commit of the build)

Setup 3 of T6 only: a primary on port 5432 and one streaming replica on port 5433, made by `tests/field/poolers/replica.sh` (pg_basebackup -R, socket folder /workspace/pgrun, /workspace/pgreplica). The runner of `build/staging/runner`, unpacked in /workspace/runner. The releases of step A in /workspace/releases/bookshop2. PgBouncer is not in this sandbox, so setups 1, 2 and the parts of T1 and T4 that need a cluster were not played (see the end).

| Play | What | Result |
|---|---|---|
| 2a | The address of the replica (5433), database rep_a at 1.4.0, script 1.5.0: status, check, migrate --dry-run, migrate --yes, and the same script with psql -v ON_ERROR_STOP=1 -f. After each: ledger and pg_locks on the primary. | **Works as promised — every command refuses clearly on the replica, nothing changed and nothing locked.** Played on 2026-12-31, log /workspace/logs/rep-2a.log, script tests/field/poolers/rep-play-2a.sh. **status**: names the state of both sides and says "A run of it would stop here, and so does its dry run: ERROR: This server only reads: it is a replica, and a migration needs the primary, the server that takes writes. Nothing was changed and nothing was locked. Connect to the primary and start the run again. …" — exit 0 (status changes nothing, so it does not fail). **check**: exit 1, "This database is at release 1.4.0 … This build is release 1.5.0 …, which is newer. Run the migration script of this build first." — the check does not ask pg_is_in_recovery() (it is one question, safe everywhere, as the spec says) and says what to do, though it does not name the replica. **migrate --dry-run**: exit 1, the replica message of M7.22-AC-01, word for word as the page promises. **migrate --yes**: exit 1, the same message. **psql -v ON_ERROR_STOP=1 -f**: exit 3 (psql's code for ON_ERROR_STOP), the same message as an ERROR at line 20 of the script. After every one of the five: mig_run still 2 rows, mig_meta unchanged (fingerprint still 1.4.0), and 0 relation locks on rep_a in pg_locks of the primary. |
| 2b | The same address, database rep_b already at 1.5.0: status, check, migrate --yes. Does "nothing to do" work on a replica? | **Works — and this is the safe way through a replica.** Played on 2026-12-31, log /workspace/logs/rep-2b.log, script tests/field/poolers/rep-play-2b.sh (builds rep_b with rep-build.sh if it is not there). **status**: exit 0, "It is finished at 1.5.0 … The script … is 1.5.0 …" and the same note as 2a that a run would stop here (a dry run needs a writable server). **check**: exit 0, "The schema of the connection is up to date: s1:c9bd60a4…" — the check passes on a replica, as M7.22 says it should (one question, safe everywhere). **migrate --yes**: exit 0, "The database is up to date: s1:c9bd60a4…" — the runner asks the database for the stored fingerprint first (M7.6); it matches the script, so the runner says the database is up to date and never runs the script, and the script's first statement (the pg_is_in_recovery() guard) is never reached. Nothing was changed. A second application's start check on a replica therefore works, and so does a runner that finds the database already migrated. **But status and migrate contradict each other on the same database**: status says "A run of it would stop here, and so does its dry run" (the replica message), migrate --yes says "The database is up to date", exit 0. The same disagreement as [t2-when-skipped-not-reexamined.md](t2-when-skipped-not-reexamined.md) in shape — migrate looks at the stored fingerprint first and status does not — but here it is harmless: nothing was changed. No finding of its own. |
| 2c | An empty database (rep_c) through the replica: migrate --install --yes. | **Works — refuses clearly.** Played on 2026-12-31, log /workspace/logs/rep-2c.log (the commands are in the log; the build of rep_c is two psql lines at its head). Exit 1, the replica message of AC-01 ("This server only reads: it is a replica … Nothing was changed and nothing was locked. Connect to the primary and start the run again. …"). On the primary afterwards: 0 tables in public, no mig_meta table — the install never began. |
| 2d | Both servers in one address: jdbc:postgresql://127.0.0.1:5433,127.0.0.1:5432/rep_d (rep_d at 1.4.0), first without an option, then with ?targetServerType=primary; migrate --yes 1.4.0 → 1.5.0 with each. | **Works as the driver and the page say.** Played on 2026-12-31, log /workspace/logs/rep-2d.log. **Without the option**: the JDBC driver tries the hosts in order and takes the first that answers — the replica — and the run ends with the AC-01 replica message, exit 1; the ledger on the primary is unchanged (still 1.4.0). **With ?targetServerType=primary**: the driver goes to the primary, the run does its 3 steps ("Done: 3 steps ran."), exit 0; the ledger's release is 1.5.0 and the phase is finished. So the list of addresses is a trap without the option and works with it; the page names the service for writes and the port of the primary, and says an address "that can also lead to a replica" is the wrong one — the driver's own default is the wrong behaviour here, and MIG-Ace's guard catches it. |
| 2e | The Spring Boot sample (1.3.0, its script "after 1.2.1", /workspace/scratch/claude-sample-old) on the replica: database rep_e2 installed on the primary with its own script; the sample starts once with --bookshop.database=check and once with migrate. | **Works — both start.** Played on 2026-12-31, logs /workspace/logs/rep-2e.log and rep-2e-sample-{check,migrate}.log, script tests/field/poolers/rep-play-2e.sh. With check: "MigAceCheck: The schema of the connection is up to date: s1:2864427c…" and "Started BookshopApplication in 1.668 seconds" — Tomcat on 18111. With migrate (the default): "MigAce: The database is up to date: s1:2864427c…", then the same check line, "Started BookshopApplication in 1.688 seconds" — Tomcat on 18112. Both processes were ended by the test's 60 s timeout (exit 124); the application itself had started. The ledger on the primary is unchanged. **The fair variant** (log /workspace/logs/rep-2e-extra.log): a database whose fingerprint is not the sample's (rep_f at 1.4.0, newer than the sample's "after 1.2.1") reached through the replica with bookshop.database=migrate: the stored fingerprint does not match, the sample sends the script, and the script's first statement refuses it — the sample fails to start, exit 1, with "Caused by: org.openbrod.migace.MigrationFailedException: ERROR: This server only reads: it is a replica, …" inside the Spring context error — the AC-01 message, named as the cause, and nothing was changed. So an application whose database needs the migration is stopped from starting on a replica, and one whose database is up to date starts. |
| 2f | A replica that is behind: pg_wal_replay_pause() on 5433, upgrade of rep_g on the primary to 1.5.0, then check of 1.5.0 on the replica; pg_wal_replay_resume(), check again. | **Fails unclearly — a finding of the spec.** Played on 2026-12-31, logs /workspace/logs/rep-2f.log, rep-2f-verify.log and rep-2f-rerun.log, script tests/field/poolers/rep-play-2f.sh; the migrate --yes variant replayed with a working pause in logs rep-2f-extra2.log. The lag was real and checked twice (rep-2f-verify.log): primary LSN 12/C835FEF0 vs replica replay 12/C835FE20 while paused; after the upgrade on the primary the replica still said 1.4.0. **Check on the replica while behind**: exit 1, "This database is at release 1.4.0 … This build is release 1.5.0 …, which is newer. Run the migration script of this build first." — the message names neither the replica nor the lag, and the advice cannot be followed on this address (2a): what helps is to wait for the replica to catch up. **Finding:** [t6-check-does-not-name-the-replica.md](t6-check-does-not-name-the-replica.md). **After pg_wal_replay_resume()**: the replica caught up (release 1.5.0) and the check said "The schema of the connection is up to date: s1:c9bd60a4…", exit 0. **migrate --yes on the replica while behind** (rep-2f-extra2.log, database rep_e, the pause working this time): the runner sent the script and its first statement refused it — exit 1, the AC-01 replica message ("ERROR: This server only reads: it is a replica …"), nothing changed, the ledger on the primary unchanged (still release 1.5.0 from the upgrade, 3 rows in mig_run). The first attempt of this play (rep-2f-extra.log) was botched — the pause command was not found, so the replica was at 1.5.0 and said "The database is up to date", exit 0 — it is not counted. |

# Round of 31 December 2026 — PgBouncer, Pgpool-II, HAProxy

**Engine: rootless Podman 4.9.3, not Docker.** PostgreSQL 18.7 where nothing else is said, 17.12 and 15.20 where named, PgBouncer 1.26.2, Pgpool-II 4.6.2, HAProxy LTS, all from images and each with a limit of memory. Product as of c53057b. The load is `pgbench` with 8 clients on a table of its own through the same pool, and not yet the load of T1.

## The question: can two runs ever work at the same time?

**No. 1,627 tries, 1,127 of them through a pool in transaction mode, and never did two runs change the database at the same moment.**

Asked were three witnesses of the server and not the runs: every committed change of the schema with its time and client, by an event trigger; the runs of the ledger; `pg_locks`, read every 20 ms. A control with two clients that change the schema at once shows that the first witness can see an overlap. `tests/field/poolers/series.sh`, the bookshop from 1.0.0 to the head.

| Entry | Pool | Load | Runs at once | Tries | Changed at the same time | Changed one after the other | A run went through | None went through | Lock left in the pool | Schema wrong after a retry on the primary |
|---|---|---|---|---|---|---|---|---|---|---|
| primary | – | quiet | 5 | 100 | 0 | 0 | 100 | 0 | 0 | 0 |
| session | 20 | quiet | 2 | 100 | 0 | 0 | 100 | 0 | 0 | 0 |
| session | 20 | quiet | 5 | 100 | 0 | 0 | 100 | 0 | 0 | 0 |
| session | 20 | load | 2 | 100 | 0 | 0 | 100 | 0 | 0 | 0 |
| session | 20 | load | 5 | 100 | 0 | 0 | 100 | 0 | 0 | 0 |
| transaction | 1 | quiet | 2 | 100 | 0 | 0 | 27 | 73 | 1 | 0 |
| transaction | 1 | quiet | 5 | 100 | 0 | 0 | 5 | 95 | 6 | 0 |
| transaction | 1 | load | 2 | 100 | 0 | 0 | 14 | 86 | 13 | 0 |
| transaction | 1 | load | 5 | 64 | 0 | 0 | 1 | 63 | 46 | 0 |
| transaction | 2 | quiet | 2 | 100 | 0 | 1 | 33 | 67 | 49 | 0 |
| transaction | 2 | quiet | 5 | 100 | 0 | 1 | 47 | 53 | 35 | 0 |
| transaction | 2 | load | 2 | 100 | 0 | 0 | 1 | 99 | 14 | 0 |
| transaction | 2 | load | 5 | 91 | 0 | 0 | 0 | 91 | 29 | 0 |
| transaction | 20 | quiet | 2 | 100 | 0 | 0 | 30 | 70 | 37 | 0 |
| transaction | 20 | quiet | 5 | 88 | 0 | 3 | 32 | 56 | 42 | 0 |
| transaction | 20 | load | 2 | 100 | 0 | 0 | 0 | 100 | 24 | 0 |
| transaction | 20 | load | 5 | 84 | 0 | 0 | 1 | 83 | 30 | 0 |

Rows with fewer than 100 tries reached their limit of 15 minutes. "One after the other": a run failed in the middle, a second one of the same try took over and went on where it stopped.

What the 3,835 runs through transaction mode said: 191 done, 78 nothing to do, 397 still waiting after 6 seconds, 1,219 refused with the message of MIG-Ace, 1,317 one of the two raw errors that the page names, and 634 an error that neither names the pooler nor stands on the page ([finding](2026-12-31-pooler-errors-without-the-pooler.md)). In 303 of 1,127 tries the retry on the primary waited for a lock that the pool still held ([finding](2026-12-31-retry-waits-for-a-lock-left-in-the-pooler.md)); it went through as soon as that session was ended.

## The other setups

| Setup | What | Result |
|---|---|---|
| PgBouncer | A run killed with `kill -9` at a random moment, then the same command at once: primary 20, session 20, transaction 20 tries | **Works.** The lock of the killed run was gone after at most 370, 449 and 592 ms. The next run through the same entry went on and ended the upgrade in 58 of 60; the two others, both in transaction mode, met the settings of the killed run in the pooled session (see the finding on the errors). A run on the primary afterwards found or made the right end 60 of 60. |
| PgBouncer | The same, but killed while a part was running: primary 10, session 10, transaction 10 tries | **Works.** The next run ended the upgrade in 30 of 30. The lock was gone after at most 390, 347 and 470 ms. |
| M7.30, the chart | `database.pooler: true`, and fourteen pairs of addresses for the application and the migration, by `helm template`; product as of e4461cf | **Works as its page says.** The same address is refused also in capitals, without the port, with other parameters, as IPv6, and with `migace.start: job`. The page says that two values are compared, and so another spelling of the same server passes: `pgbouncer.default:6432` beside `pgbouncer:6432`, and an address with two servers of which one is the pooler. `database.pooler: "yes"` as a text is taken as no, without a word. |
| Pgpool-II, load balancing by session and by statement, two replicas (PostgreSQL 17.12) | Install, status, check, dry run, `start`, `finish`, upgrade, a second run, `psql`; one play each | **Refuses clearly, everywhere.** Every run ends before its first change with "This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server …". `check` works. `status` works and says that a run would stop here. Only the last steps of the play by statement were not reached in the time I gave it. |
| HAProxy, the primary dies in the middle of a data part, a replica is promoted | PostgreSQL 18.7: 5 tries; 15.20: 4 tries | **Works.** The run that is met ends with an error that does not say why ([finding](2026-12-31-runner-does-not-say-why-its-session-ended.md)). The same command before the promotion: "This server only reads: it is a replica …". After the promotion it goes on and ends, 9 of 9, no price wrong, nothing left to do. Once the replica had not even received the start of the run; the result was right too. |
| The same with a replica that is empty | 1 try, by a mistake of my setup | **Refuses clearly:** "The schema public of the database bookshop is empty … This run does not install a new schema there, and changes nothing." |

## More poolers, product as of e4461cf

`tests/field/poolers/every-command.sh`: ten steps (install, `status`, `check`, dry run, `start`, `finish`, upgrade, a second run, `--always`, `psql`), five times each, through every entry, quiet and with `pgbench` beside it. PostgreSQL 18.7, pools of 2, the upgrade 1.1.0 to 2.0.0 of the tree. "Works" means exit code 0 and the same schema and state on the primary as without a pooler. After a step that failed, the same step ran on the primary itself. The images of Odyssey and of PgBouncer 1.8.1 are for another processor and ran emulated.

| Pooler | Mode | Quiet, of 50 | Under load, of 50 |
|---|---|---|---|
| PgBouncer 1.8.1 | session | 50 work | 50 work |
| PgCat 1.2.0 | session | 50 work | 50 work |
| Odyssey 1.5.7 | session | 50 work | 50 work |
| PgBouncer 1.8.1 | transaction | 50 work | 15 work, 20 refuse clearly, 15 unclear |
| PgBouncer 1.26.2 | transaction | 50 work | 15 work, 13 refuse clearly, 22 unclear |
| PgBouncer 1.26.2 | statement | 50 work | 15 work, 15 refuse clearly, 20 unclear |
| Odyssey 1.5.7 | transaction | 50 work | 15 work, 16 refuse clearly, 19 unclear |
| PgCat 1.2.0 | transaction | 15 work, 35 refuse clearly | 15 work, 24 refuse clearly, 11 unclear |
| PgCat 1.2.0, which sends what reads to the replicas | transaction | 7 work, 21 refuse clearly; 22 do not count, my own setup had ended their sessions | 15 work, 35 refuse clearly |

- **No step was wrong without a word, none waited without end, and on the primary every failed step then ended right.** Sometimes a lock that was left in the pool had to be ended first.
- **The 15 that work under load** are `status`, `check` and the second run that finds nothing. `status` ends with exit code 0 there, and says that a run would stop, with the message of the pooler or with a raw one.
- **Unclear** is the [known finding](2026-12-31-pooler-errors-without-the-pooler.md) in every case.
- **In transaction mode the sessions of the application keep the settings of a run**, and with most poolers it then cannot write: [the finding](2026-12-31-status-through-a-pooler-makes-the-application-read-only.md). It is the heaviest one behind a pooler.
- **A pool in session mode without a free place:** the runner waits without a word, and after two minutes ends with `No connection to the database: FATAL: query_wait_timeout`, which are the words of PgBouncer and not on the page. Rough; no finding of its own.

**Two and five runs at once through PgCat and Odyssey**, in transaction mode with pools of 2 and 20, quiet and under load, 50 tries each, with the same three witnesses as above: **800 tries, and never did two runs change the database at the same moment.**

| Pooler | Tries | Changed at the same time | Changed one after the other | A run went through | A lock left in the pool | Schema wrong after a retry on the primary |
|---|---|---|---|---|---|---|
| PgCat 1.2.0 | 400 | 0 | 0 | 0 | 21 | 0 of 394; in 6 the retry still waited |
| Odyssey 1.5.7 | 400 | 0 | 5 | 47 | 128 | 0 |

In the six, the session with the lock was ended once, as the page says, and the retry waited again: behind PgCat [a dead run inherits the lock](2026-12-31-retry-waits-for-a-lock-left-in-the-pooler.md).

**PgBouncer 1.26.2 with `server_reset_query_always = 1`,** which clears a session after every transaction; pool of 5, PostgreSQL 18, product as of e4461cf:

| Play | Tries | Result |
|---|---|---|
| Ten steps in the modes transaction and statement, quiet and under load (`every-command.sh`) | 200 | `status`, `check` and a run with nothing to do work, 60 of 60; everything else is refused with the words about a pooler, 140 of 140, and ends well on the primary right afterwards, 140 of 140 |
| What stays in the sessions of the application (`what-stays.mjs`) | 200 | **nothing**, and no write of the application failed. Without the setting [`status` leaves sessions that only read](2026-12-31-status-through-a-pooler-makes-the-application-read-only.md) |
| Two and five runs at once under load (`runs-at-once.sh`) | 100 | 350 of 350 runs refused; nothing changed, no lock left, the retry on the primary went through at once, 100 of 100 |

So this setting takes away both findings about what a run leaves in a pool. `status` ends with 0 there and says that a run would stop, and why.

**The sign of M7.30-AC-02, tried again** on other versions (`tests/field/poolers/number-of-the-session.mjs`, 100 connections for each entry): the server itself, a replica and HAProxy show the same number in 500 of 500; PgBouncer 1.8.1, 1.24.1 and 1.26.2, PgCat and Odyssey in every mode another one in 1,400 of 1,400. That is the coder's result. One thing to add for question 173: **through Pgpool-II the number is not always the same.** It was in 181 of 200 connections when the question reached the primary; the first connection of each process of Pgpool-II showed another one. With AC-03 as it stands, a run through Pgpool-II would be refused now and then, and not by a rule that a host could see.

## For the owner: what can be called supported

- **Supported:** the primary itself; PgBouncer, PgCat and Odyssey in session mode; HAProxy or any proxy that only passes a connection on, also over a failover.
- **Must be refused, and is:** Pgpool-II with load balancing, by session or by statement. A replica.
- **Must be refused, and is not always:** PgBouncer in transaction mode. No data was harmed in 1,127 tries, but a run seldom goes through, and what it says and leaves behind is a matter of luck. An outright refusal at the start (M7.30) answers all three findings at once.
- **Cannot be told apart by MIG-Ace at the start:** a pool in transaction mode while nobody else uses it. It hands out the same session each time, and the run goes through.

## What was left out, and why

- **Setups 1, 2 (PostgreSQL alone as the comparison, PgBouncer)**, played in the round of 31 December above: point 4 of step C was the only part of this session's task; PgBouncer is not in the sandbox and cannot be installed from the mirror. The comparison runs (one run, two at once, a killed run) were played in T2 (plays 6, 8, Rl) and are not repeated.
- **The cluster parts of T3, T1 and T4**: no Docker and no Kubernetes here.
- Setup 7, the cluster with a pooler and the load of T1 through it, is in `t3-played.md`.
- **AC-04 in the middle of a run** (a statement that a replica refuses after the run began): not played. It needs a proxy that spreads statements to several servers, or a run that starts on the primary and is sent to a replica mid-run; with one replica and no proxy there is no way to make a statement of a run land on the replica after the first check. The guard exists in the script (the error 25006 handler in databases/postgresql/src/script.ts) but was not exercised.