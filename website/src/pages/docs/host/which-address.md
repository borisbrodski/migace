---
layout: ../../../layouts/Doc.astro
title: Which address a migration takes
description: For the person who runs the database - why a migration needs one real session on the server that takes writes, what that means for a primary with replicas, an operator in Kubernetes, a pooler and a proxy, and what a run says when its address is the wrong one.
lead: A migration needs one real session on the server that takes writes, from its first statement to its last. Between an application and its database there is often something that does not give that. This page says which address to take in each setup, and what a run says when it got the wrong one.
audience: host
---

## Why one session

A run of the migration script does three things that belong to a session of the database:

- **It holds a lock** for as long as it works, so that no second run starts beside it. PostgreSQL ties that lock to the session and takes it away when the session ends.
- **It keeps what it knows** as settings and temporary functions of its session: how far it is, what failed, what to give back at the end.
- **It writes.** A server that only reads cannot take it.

So the address of a migration leads to the primary, the one server that takes writes, and gives the run a session that nobody else uses and that stays the same.

The application itself is not bound by this. It may connect through a pooler or to a proxy as before. Its check at the start is one question, and that is safe everywhere.

The same address is for every other command: `status` and a dry run change no table, but they set their session to read only while they look. Through a pooler in transaction mode that setting can stay in a session which the pooler then hands to the application, and the application cannot write. So a question through the pool of the application can harm the application. Only `check` goes through any pooler.

## Your setup

| What you have | The address of the migration |
|---|---|
| One server | That server. |
| A primary with replicas, and a manager of failover such as Patroni or repmgr | The address that always leads to the primary: the one of the manager for writes, or the port for writes of the load balancer before it. Not an address that can also lead to a replica. |
| An operator for PostgreSQL in Kubernetes | The service for writes. Most operators name it `<cluster>-rw`; the service `-ro` and the one for any server, often `-r`, are the wrong ones. |
| A pooler in session mode | Fine. A client keeps its session of the database for as long as it is connected. The runner cannot see the mode of a pooler, so you tell it: `--pooler-in-session-mode`. |
| A pooler in transaction mode, such as PgBouncer with `pool_mode = transaction` | Not through it. It gives every transaction a session that it has free, and others use the same sessions. Take the address of the server behind it, or a second entry of the pooler in session mode. |
| A pooler in statement mode | Not through it, for the same reason. |
| A proxy that sends statements to several servers, such as Pgpool-II with load balancing | Not through it, or through an entry that sends everything to the primary. A statement of the run that lands on a replica is refused there. |
| RDS Proxy of Amazon | Amazon documents that the proxy keeps a client on one connection from the moment it uses `SET` or an advisory lock, which a run does with its first statements. So a run should get one session there. **This was not tried.** If you can, give the migration the address of the database itself. |
| A service with two addresses, one pooled and one direct | The direct one. |
| Several servers that all take writes | Not supported. MIG-Ace knows one primary. |

In a cluster, the chart has the address of the migration as a value of its own, `migace.database.url`, beside the address of the application: see [The values of the chart](/docs/host/chart-values/#the-address-of-the-database). From a command line it is the `url` of the connection in `migace-runner.yaml`.

## What a run says when the address is wrong

Each of these ends the run. None of them leaves a database that needs repair: start the same run again with the right address.

### A replica

The first thing a run asks is whether the server only reads. On a replica it ends before it changes or locks anything:

<!-- a message of MIG-Ace -->
```text
This server only reads: it is a replica, and a migration needs the primary, the server that takes writes. Nothing was changed and nothing was locked. Connect to the primary and start the run again. Its address is often the service whose name ends in -rw, or the port of the primary where a proxy has two.
```

### A session that another run uses too

Before a run takes its lock, it looks whether its own session holds that lock already. A session of its own never does. One that a pooler shares with another run does:

<!-- a message of MIG-Ace -->
```text
Another run of a migration script works in this same session of the database: the session held the lock of a run before this run asked for it. That happens behind a pooler in transaction mode, which gives every transaction a session that others use too. This run changed nothing. Connect to the server itself, or through a pooler in session mode, and start the run again.
```

### A connection through a pooler

The runner and the library look before they send anything. When a connection begins, the server names the process that serves it, and a pooler names one of its own making. Where the two differ, the command ends:

<!-- a message of MIG-Ace -->
```text
This connection goes through a pooler: the server serves it with the process …, and the pooler named … when the connection began. A command of MIG-Ace takes a direct connection to PostgreSQL, because a pooler can give each of its statements another session of the server, and the settings of a run would stay in a session that an application gets. Nothing was sent. Take the address of the server itself; in Kubernetes that is the init container with the address of the database. Where the data source of the application leads through a pooler, give the migration a connection of its own with migrateThrough(direct). A pooler in session mode keeps a client in one session and is safe: say so with --pooler-in-session-mode, or poolerInSessionMode().
```

PgBouncer, PgCat and Odyssey are found this way, every time. Pgpool-II is not: it passes the number of the server on. It keeps a client in one session, so it counts as a direct connection, and a statement that its load balancing sends to a replica is refused there, as the next sections show. `psql` does not look either: it does not give a script the number it was told. A run with `psql` has the questions below and no more.

### A statement that lands in another session

A run notes its session at its start and asks again before it takes the lock and before every step of the upgrade:

<!-- a message of MIG-Ace -->
```text
This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.
```

Behind a pooler in transaction mode this usually comes with the first statements, before anything was changed.

A run sets a few things for its own session: where it looks for tables, how long it waits for a lock, and for a dry run that the session only reads. It sets them only in the session in which it began, and only once that session holds the lock of the run. Where its last statements reach another session, those settings are still in the first one, which the pooler may hand to your application. The run then says so as its last word, and ends with an error:

<!-- a message of MIG-Ace -->
```text
The last statements of this run reached another session of the database than the one in which it began: a pooler stands between this run and the server.
```

<!-- a message of MIG-Ace -->
```text
The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number …, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.
```

A run cannot notice this every time: a statement sees its own session and nothing of the others. What always holds is that a session with settings of a run holds the lock of a run. So after a command that went through a pooler by mistake, look for yourself: `select pid from pg_locks where locktype = 'advisory' and classid = 1296648001` names such sessions, and while no migration is running, each of them can be ended.

The question is asked before every step of the upgrade, not before every statement. If the session changes between two statements of one step, PostgreSQL itself answers, in its own words. You then see one of these three, the second and the third with the name of another function or setting:

```text
ERROR: schema "pg_temp" does not exist
```

```text
ERROR: function pg_temp.migace_step(unknown, unknown, unknown, unknown, integer, integer, unknown, text[], text[], unknown, text[], unknown, unknown, unknown) does not exist
```

```text
ERROR: unrecognized configuration parameter "migace.failed"
```

Both mean the same as the message above: the functions and the settings of a run live in its session, and this statement was in another one. The advice is the same: connect to the server itself, and start the run again.

Such a run cannot write down how it ended, because the session that noticed is not its own. In the table of runs it stays `running` until the pooler closes its session; the next run then records it as `interrupted` and goes on. Nothing is half done by this.

The session in which the run began may still be open in the pooler, with the lock of the run. The next run waits for it and says so; see below.

### A statement that a replica refuses

A proxy that sends statements to several servers can send one statement of a run to a replica, in the middle:

<!-- a message of MIG-Ace -->
```text
This statement reached a server that only reads, a replica: a proxy that sends statements to several servers stands between this run and the primary. What the run did before is recorded, and nothing is half done by this. Connect to the primary itself and start the run again.
```

The run ends there, and says at its end:

<!-- a message of MIG-Ace -->
```text
Stopped: a statement did not reach the session of this run on the primary. Nothing is wrong with the database: start the same run again on the server itself.
```

The database is not broken by this. An application that starts meanwhile, and `status`, name it the same way:

<!-- a message of MIG-Ace -->
```text
The last run of the migration script on the schema … did not reach its own session on the primary…. Nothing is wrong with the database: run the migration script of this build again, on a connection to the server itself.
```

## What the chart refuses

In a cluster you can learn of a wrong address before a pod exists. The chart of the application has a value that says "the application connects through a pooler", `database.pooler: true` in the example. With it, `helm template`, `helm install` and `helm upgrade` fail when the address of the migration names the same server and port as the address of the application:

```text
database.pooler says that the application connects through a pooler, and migace.database.url leads to the same address (pgbouncer:6432). A migration does not go through a pooler: it needs one session of its own on the server. Set migace.database.url to the address of PostgreSQL itself.
```

The chart compares two values and asks no server. It cannot see a pooler that you did not tell it about. [The address of the database](/docs/host/chart-values/#the-address-of-the-database) shows the values.

## A wait that does not end

A run waits for another run of the same schema, for as long as that run takes. When a pooler stands between, the other run may be long over: it ended, and the pooler kept its session of the database open, with the lock. Nothing in the database can tell the two cases apart, so the wait goes on. But once a minute it says what it sees of the session that holds the lock:

<!-- a message of MIG-Ace -->
```text
The session that holds the lock (process …) has been idle for …: the run may be over, and its lock left behind in a pooler, which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.
```

A session that works gets no such line: a run is going on there. To look at the session, and to end it when you are sure:

```sql
select pid, usename, application_name, client_addr, state, state_change from pg_stat_activity where pid = 4711;
select pg_terminate_backend(4711);
```

The lock goes with the session, and the run that waited goes on. A user that may not read the sessions of others sees no time in that line; the wait is the same.
