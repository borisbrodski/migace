---
type: journal
date: 2026-12-31
---

# M7.30 A migration does not go through a pooler: the trial

By the coder. Spec: [M7.30](../specs/m7-30-a-migration-does-not-go-through-a-pooler.md). **AC-01 is built** (the page). **AC-02, the trial, is made, and its numbers are below. By them AC-03 is not built:** one pooler of four gives the same number as a server. Question 173 asks whether that should stop it. **AC-05 and AC-06 are built** (the chart and the pages). **Of AC-07 the half that needs no AC-03 is built and was run on a cluster.** AC-04 waits with AC-03.

## AC-02 The sign: the process that the driver was told, and the one that the server names

When a connection begins, the server tells the client the number of its process, with the key for a cancel request. The JDBC driver keeps it (`PGConnection.getBackendPID()`). The server names the process of a session with `select pg_backend_pid()`. A program opened a hundred connections, one after the other, and compared the two numbers for each; "under load" means that twenty other threads opened connections through the same way and sent short statements all the time (ten for Pgpool-II, PgCat and Odyssey). The server was PostgreSQL 14.25 on this computer, the driver 42.7.5, and every pooler ran in a container.

| Between the client and the server | Mode | Pool | The same, of 100, quiet | The same, of 100, under load |
|---|---|---|---|---|
| Nothing: the server itself | | | 100 | 100 |
| A forwarder of TCP (`socat` 1.7.4.1) | | | 100 | 100 |
| PgBouncer 1.26.2 | session | 1 | 0 | 0 |
| | session | 2 | 0 | 0 |
| | session | 20 | 0 | 0 |
| | transaction | 1 | 0 | 0 |
| | transaction | 2 | 0 | 0 |
| | transaction | 20 | 0 | 0 |
| | statement | 1 | 0 | 0 |
| | statement | 2 | 0 | 0 |
| | statement | 20 | 0 | 0 |
| PgCat 1.2.0 | transaction | 2 | 0 | 0 |
| | session | 20 | 0 | 0 |
| Odyssey 1.5.7 | transaction | 2 | 0 | 0 |
| | session | 20 | 0 | 0 |
| Pgpool-II 4.6.2 | 20 children, one connection each | | **100** | **100** |

No connection failed. 400 direct connections of 400 had the same number; 2,600 connections of 2,600 through PgBouncer, PgCat and Odyssey had another; 200 of 200 through Pgpool-II had the same.

- **PgBouncer, PgCat and Odyssey answer the client themselves,** with a number of their own making, in every mode. The sign finds each of them every time, and it does not tell their modes apart, as the spec foresaw.
- **Pgpool-II passes the number of the server on.** A client of Pgpool-II is served by one process of Pgpool-II, and that process keeps one connection to the server for as long as the client stays. It has no mode in which a client changes its session between two transactions.
- **The forwarder counts as direct,** as it must.

## What the numbers decide

The criterion says: the same in every direct case and different in every case with a pooler is what is needed; anything else, write it down and build nothing of AC-03. Pgpool-II is a pooler, and its number is the same. **So nothing of AC-03 is built.**

The coder would build it all the same, and says why in question 173: the refusal is for a pooler that moves a client from one session to another, which breaks the lock of a run and the settings of its session. The three poolers that can do that are found every time. Pgpool-II cannot do it; a run through it has one session on the server, and counting it as direct is right for the same reason for which the forwarder counts as direct. What Pgpool-II can do to a run is another thing, which the sign was never meant to find: with load balancing it sends statements to a replica, and the guards of M7.22 answer that.

What waits with AC-03: AC-04, the sentence about `psql`, which compares it with a check that does not exist yet; and the second half of AC-07, the run through the pooler that is refused.

## AC-01 What a host sees in the middle of a part

The page [Which address a migration takes](https://migace.openbrod.org/docs/host/which-address/) shows the three raw messages of PostgreSQL beside the message of MIG-Ace, with the same advice. They were taken from PostgreSQL 14, not written from memory:

- `schema "pg_temp" does not exist`: the other session never had a temporary object, so it has no such schema. This is the one a host meets first, and the spec did not name it.
- `function pg_temp.migace_step(…) does not exist`: the other session has a temporary schema, of another run or of the application, and not the functions of this run.
- `unrecognized configuration parameter "migace.failed"`.

The page says too what the criterion accepts as built: such a run stays `running` in the table of runs until the pooler closes its session, and the next run records it as `interrupted`.

## AC-05 The chart knows of the pooler

The value is `database.pooler: true`, a value of the chart of the application beside `database.url`; `values-pooler.yaml` sets it. With it the library chart holds the server and the port of `migace.database.url` against those of `database.url`, and the rendering fails with a sentence when they are the same (`migace.direct` in `clients/kubernetes/chart/migace/templates/_resources.tpl`).

- **The server and the port are compared, not the whole address.** The same pooler with another parameter behind the name of the database is the same pooler. An address without a port is read with the port 5432.
- **The way `manual` is not held.** No container of the chart migrates there; a pod only waits with the start check, which is safe through a pooler.
- **The library chart reads two values of the chart of the application,** `database.url` and `database.pooler`. A chart that names the address of its application in another way gets no check. The page of the chart for a developer says so.
- **The chart asks no server.** It compares two values, and cannot see a pooler that nobody told it about. That is what AC-03 would add.

Nine tests in `tools/kubernetes/chart.test.ts`, written before the template.

## AC-06 The pages

The two sentences stand on four pages, word for word, and a test holds them there (`tools/website/pooler.test.ts`): the page of the chart for a developer, the page of the values for a host, the page of Kubernetes below the three ways to run `start`, and the page of the first install, which is where a host begins. The spec says "Getting started for Kubernetes"; the website has no page of that name, and the first install is the nearest. The page of the addresses has a new section, "What the chart refuses", with the sentence of the chart, which the test holds against the template.

## AC-07 On a cluster

`tests/cluster/pooler.test.ts`, with `tests/cluster/pgbouncer.yaml`: PgBouncer 1.26.2 in transaction mode as the service `pgbouncer`, under the level `restricted` of pod security, and the sample installed with `values-pooler.yaml`. Run with `npm run test:cluster:docker -- pooler` on k3s v1.34.1 in Docker, on 31 December: 4 tests passed, one is a `todo`.

- The pooler is in transaction mode, every pod of the application is a client of it, and PostgreSQL has sessions from the pooler alone.
- The first install went past the pooler: the init container has the address of PostgreSQL itself.
- An upgrade whose migration would take the address of the pooler is refused by the chart, at `helm upgrade`, with the sentence; the three pods of the old release stay as they are.
- With the init container on the direct address the upgrade goes through without a word. A client read and wrote through the pooler all the time: 130 answers of the old release, 112 of the new, **no error**. So `autosave=conservative` also carries an application through the phase `start` behind PgBouncer 1.26 in transaction mode with `max_prepared_statements = 200`. One run is one run: it says that this can work, not that it always does.
- **The `todo`:** a chart that does not know of the pooler, and an init container on the pooler's address, refused by the runner. That is AC-03.

The first run on the cluster failed at three expectations of the test, none of the product: `psql` ends its answer with a line break, and after the phase `start` of a rolling upgrade the key `fingerprint` still holds the old release; the key `phase` says `started`.

## Done

Question 173 was decided on 31 December: (a), the refusal as it stands, with Pgpool-II counted as direct. AC-03 is built with M7.32-AC-15, see [A question through the pool of the application](2026-12-31-m7-32-a-question-through-the-pool.md); the page *Which address a migration takes* says what `psql` cannot check (AC-04); the `todo` of the cluster test is a test. Run 53017741678 of `b7063b8` is green on Linux, Windows and macOS. The tests on a cluster are no part of the workflow; they passed in the Kubernetes in Docker of this computer on 31 December, six of six.

