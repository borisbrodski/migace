---
layout: ../../layouts/Doc.astro
title: Running migrations
description: The migration script, running it from Java or from the command line, the ledger and the start-up check.
lead: In production you run one SQL script. It applies what is missing, records every step and checks the result. Your application can run it itself with one line of Java.
audience: developer
---

## The migration script

The build compiles all snippets into one file, `migration-script-pg.sql`. The script contains every snippet and all the logic around them. You can open it and read it.

It is safe to run the script at any time, on any release of your database:

- Parts that already ran are skipped.
- Parts that are missing are applied in order.
- A run that was interrupted continues where it stopped.

Every snippet and every part starts with its name and its [description](/docs/snippets/#descriptions-for-the-administrator) as comments, so that an administrator who reads the script, or looks for a part that failed, sees what it is meant to do. After the description of a part, the script says what its statement does to the database: the lock, what is read or rewritten, and what a failure leaves behind:

```sql
-- @migace label="20260309-1400-review-table, part fk-book"
-- part fk-book
--   Links every review to its book. The table review is new and has few rows, so the check is short.
--   A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.
select pg_temp.migace_begin('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'fk-book', …
```

The script is a file that `psql` runs. Every statement of it ends with a line that holds `;` alone, and where the script decides whether a statement is sent, it does so with the lines of `psql`: a query whose answer `\gset` keeps, and an `\if` around the statement. A line that starts with `-- @migace` is a comment for `psql` and a piece of information for a runner. So a database administrator can run a release with `psql -X -f migration-script-pg.sql` and no program of MIG-Ace; the page [Running the script with psql](/docs/host/with-psql/) of the path for hosts shows how, and what a runner does beyond it.

The [Gradle plugin](/docs/gradle-plugin/) puts the script into your JAR or WAR under `META-INF/migace/`. `mig compile` writes it as a separate file.

The same script also sets up a new, empty database, and it creates its own ledger tables. See [New and existing databases](/docs/first-run/).

## Run it from Java

Add the runner library:

```kotlin
dependencies {
    implementation("org.openbrod.migace:migace-runner:0.1.0")
}
```

Then one call is enough:

```java
MigAce.execFromJar(BookshopApp.class, "/META-INF/migace/migration-script-pg.sql", dataSource);
```

The first argument is any class from the JAR that contains the script. MIG-Ace reads the script from that JAR and sends it to the database.

When you need options, use the longer form:

```java
MigAce.fromJar(BookshopApp.class, "/META-INF/migace/migration-script-pg.sql")
      .parameter("schema", "shop")           // the schema to migrate
      .onNotice(line -> log.info(line))      // one line per part
      .exec(dataSource);
```

A failure is an exception that names the step:

```java
try {
    MigAce.execFromJar(BookshopApp.class, "/META-INF/migace/migration-script-pg.sql", dataSource);
} catch (MigrationFailedException e) {
    log.error("Migration stopped: {}", e.getMessage(), e);   // names the snippet and the part
    throw e;
}
```

The library is small on purpose. It reads the script, sends it statement by statement and reports the result. All migration logic is in the script, so what runs in production is exactly what the [proof loop](/docs/proof-loop/) tested.

### At application start

Your build packs the script and its [fingerprint file](#the-fingerprint-file) into the application, at `META-INF/migace/`. One call at the start finds them there, migrates if the database needs it, and then checks that the schema is the one this application was built for:

```java
@Singleton
@Startup
public class DatabaseMigration {

    @Resource(lookup = "java:jboss/datasources/BookshopDS")
    private DataSource dataSource;

    @PostConstruct
    void migrate() {
        MigAce.forSchema(dataSource, "public").migrateIfRequired();
    }
}
```

- A database that holds the fingerprint of this script gets no statement of it. See [the first check](#the-first-check).
- The schema may be left out: `MigAce.forSchema(dataSource)` uses the schema of the connection.
- The call also takes a JDBC `Connection`. It leaves the connection open and gives it back with the autocommit setting it had.
- A part that fails is a `MigrationFailedException`. A schema that is not right afterwards is a `SchemaOutOfDateException`.
- An empty database is installed only when the application says so: `MigAce.forSchema(dataSource).installIfEmpty().migrateIfRequired()`. Without that call a migration on an empty database stops and changes nothing, so an application that is pointed at a wrong, empty database does not start on a new schema without its data. See [New and existing databases](/docs/first-run/#a-new-empty-database).

The library does not depend on JPA. With an `EntityManager`, take the connection from it:

```java
Session session = entityManager.unwrap(Session.class);
session.doWork(connection -> MigAce.forSchema(connection, "public").migrateIfRequired());
```

If several application instances start together, one migrates and the others wait until it has finished: see [An instance that meets a run of another instance](#an-instance-that-meets-a-run-of-another-instance).

In a project that upgrades while older instances keep running, the call at the start is `migrateStart()`, and a step of the deployment calls `migrateFinish()` later. See [Zero-downtime changes](/docs/zero-downtime/#running-the-two-phases).

The connection goes back to your pool as it came: with its own search path and settings, and without a lock. This holds after a failed run too.

### A rollback of the application

The database does not go back. MIG-Ace has no way from a release to an older one, and a script never undoes what a later script did. So when you roll your application back to an older version, the question is only whether that version still works on the database as it is.

An older version that comes up once more and calls `migrateIfRequired()` sends its script, and the script ends at once: it finds a database that has been further, changes nothing and stores nothing.

- **After a full upgrade,** and after the phase `finish` of a rolling upgrade, the call throws a `MigrationFailedException` with the message of the script, and `databaseHasBeenFurther()` of the exception is true. The application does not start, as it does not start when `MigAceCheck` fails. The message names both releases with their fingerprints and says which is older:

  ```text
  This database is at release 1.5.0 (s1:c9bd60a4…), migrated on 2026-12-30. This script is release 1.4.0 (s1:02c74ee7…), which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
  ```

- **In a rolling upgrade before `finish`,** the older version is meant to run: the newer release has run its phase `start`, which leaves the database usable for the release before. There the call checks in place of migrating, writes one line that says so, and returns. Your application starts. This is the only way back that MIG-Ace has: redeploy the older version before `finish`. See [There is no way back after finish](/docs/host/upgrade-without-downtime/#there-is-no-way-back-after-finish).

A script knows that a database has been further in three ways. The database names the releases that its own script knew as older, and this script is one of them. Or the ledger has run a snippet that this script never had: a later build migrated the database, or a release of another branch that was not merged into this one. Or a later release has started a rolling upgrade from the release of this script.

Two builds that no release has, and that differ only in a view or a function of `schema/`, say nothing about which of them is older. There the script runs as it always did and brings the views to its own state. What you deploy should be a release: a release names every release before it.

## Run it from the command line

Some teams prefer to migrate as a separate step, for example in a deployment pipeline or by a database administrator. The same library works as a program:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://db.example/bookshop --user bookshop_owner \
    migration-script-pg.sql

20260518-1000-order-status
  create-status-table   done
  add-statuses          done   5 rows
  add-status-id         done
  link-status           done   1,203,455 rows in 61 batches
  default-unknown       done   312 rows
  status-fk             done
  status-mandatory      done
20260525-1100-orders-ship-by
  add-column            done
  fill-ship-by          done   1,203,455 rows in 61 batches
Views, functions and triggers
  v_order_totals        replaced
Fingerprint s1:4be1…07c2 recorded.
```

With `--packed` in place of the script file, the program takes the script and its fingerprint file from the class path, at `META-INF/migace/`, as an application does at its start. Put the JAR of your application on the class path for that.

| Option | What it does |
|---|---|
| `--install` | Allows the run to install the schema into an [empty database](/docs/first-run/#a-new-empty-database). Without it a run on an empty database stops. |
| `--phase start`, `--phase finish` | One phase of a [rolling upgrade](/docs/zero-downtime/#running-the-two-phases). Without it the run does everything. |
| `--check` | Sends nothing: the [check at the start](#the-check-at-application-start) of an application, as a command. |
| `--wait` | The same check, again and again every two seconds, until the database suits the script. It prints one line when it starts to wait and one for every change of what it sees. `--wait-timeout <seconds>` gives the wait a limit. A [pod that waits](/docs/host/kubernetes/#a-pod-that-waits) for a migration by hand runs this. |
| `--always` | Sends the script also when the database holds its fingerprint already. |
| `--decide-again` | Asks the conditions of the parts that a run of this script left out once more, and runs those that have become true. Sends the script also when the database holds its fingerprint. See [A condition is decided once](/docs/conditions/#a-condition-is-decided-once). |
| `--param <name>=<value>` | Another parameter of the run, such as a [limit](#limits). |

A part that runs long shows its progress while it runs: the notices of the database are printed when they arrive.

The password is read from the environment variable `MIGACE_PASSWORD`. Without it, the program asks. There is no option for a password, and no output ever shows one. The JDBC driver of your database is not part of the runner; put it on the class path as shown.

## When a part fails

```text
20260601-0900-book-price-check
  price-not-negative    FAILED
    verify-before: 2 rows in book have price_cents < 0 (ids 4411, 9032)
Stopped. Nothing after this part was run.
```

The log of the run repeats the description of the failed part after the message of PostgreSQL, with what its statement does to the database:

```text
20260601-0900-book-price-check, part price-not-negative: FAILED: …
About this part:
Refuses negative prices from now on. Fails, naming the books, if a price is negative already.
Adds the constraint as not valid under an ACCESS EXCLUSIVE lock held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row breaks the rule, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.
```

Fix the cause, here the two prices, and run again. The run continues with the failed part.

Three things you can rely on after a failure:

- **Nothing is half done.** A statement and its record in the ledger are saved together or not at all.
- **Every attempt is in the ledger**, also one that never ended because the connection, the server or the computer went down. The next run marks it as abandoned and records its own attempt.
- **An action of several statements leaves nothing half-made.** If [`column-set-not-null`](/docs/actions/#column-set-not-null) fails at its second statement, the run takes away what the first one made, and says so. The next run starts the action at its first statement.

## One schema, and nothing else

A run works in one schema. Its ledger, its lock and everything it changes are in that schema.

```text
--schema shop
```

Two schemas in one database, for example one per customer or one per application, are migrated independently. Each has its own ledger, and a run on one never reads or writes the other.

If your schema uses something from another schema, such as a table of reference data that several applications share, name that schema:

```text
--param extra_schemas=reference
```

## One time zone, whoever runs the script

PostgreSQL converts a time without a zone, a `timestamp`, into a time with one, a `timestamptz`, with the time zone of the session. A Java program gives its sessions the zone of its own computer, and `psql` leaves the zone of the server. The same script would turn `12:00` into another moment from a computer in Berlin than from one in New York, and nobody could tell afterwards which rows were shifted.

So a run has a time zone of its own. It is `UTC`, unless the project names another one:

```yaml
# migace.yaml
postgresql:
  time-zone: Europe/Berlin
```

Write the name that the zone has today, such as `America/New_York`. An old name such as `US/Eastern` is refused: the databases of `mig test` know it, and many servers do not.

The script sets the zone for its session and gives the session its own zone back at its end. A run says once when the session came with another zone. The proof of `mig test` runs the same script, so it proves what a run does. If the times of a column were written in another zone than the run has, say so in the statement, such as `at time zone 'Europe/Berlin'`.

## Limits

A migration sometimes has to wait: another session holds a lock on the table it wants to change. Every limit is a parameter of the run.

| Parameter | Meaning | Default |
|---|---|---|
| `lock_timeout` | How long one wait for a lock may take | half a second (`500ms`) |
| `lock_attempts` | How often a statement is tried again before the run gives up | no limit: waiting for a lock is no failure |
| `lock_pause` | The pause between two attempts | five seconds (`5s`) |
| `lock_report` | How often a step that waits for a lock says so | once a minute |
| `statement_timeout` | How long one statement may run | no limit |

The value `0` means no limit.

One wait is short on purpose. While a migration waits for a table, every statement of your application on that table waits behind it. Many short waits disturb the application far less than one long wait: with the defaults, a statement of the application waits half a second at most behind a step that waits, once in five and a half seconds. A run does not give up by itself. All three are yours to set.

When all attempts fail, the run stops. The ledger then says which tables were locked and by which sessions: the process number, the user, the name of the application and since when.

### An index that is built while the application writes

In a project with rolling upgrades, and wherever a part says `concurrently`, an index is built in the way that lets the application write. **What holds such a build up is any long transaction in the same database, also one that never touches the table:** at its end PostgreSQL waits for every transaction that began before the build, such as a report that reads another table for twenty seconds.

So this statement waits once, for as long as all the attempts together would take, and without a limit by default. Its lock lets everybody read and write, so the wait holds nobody up, and a new try would build the whole index again. Before it starts, the run says which sessions have a transaction open:

```text
20260302-0900-a, part index: this statement runs outside a transaction and waits for every transaction of this database that began before it, also for one that never touches the table. Open now: process 4711, user reports, application the report, since 2026-12-31 02:59:27 UTC. It waits without a limit.
```

With `lock_attempts` the wait has an end. A run that reaches it gave up at a lock: it is not a failed run, the index that was not finished is taken away at once, and the try in the ledger names the sessions that were still open. Start the same run again. A runner records this; `psql` ends at the error, and the next run records it and clears the index away before it builds it again.

For a heavy migration that you run by hand in a quiet hour, set your own limits:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://db.example/bookshop --user bookshop_owner \
    --param lock_timeout=2min --param lock_attempts=1 \
    migration-script-pg.sql
```

A parameter that the script does not know stops the run before anything changes. A mistyped name is never silently ignored.

## The ledger

MIG-Ace keeps its records in a few tables in your database. Their names start with `mig_`.

| Table | What it holds |
|---|---|
| `mig_run` | One row per run: when, with what result, and the fingerprint of the script that ran. |
| `mig_snippet` | The state of every snippet: done, failed, skipped, retired or included. |
| `mig_part_run` | Every attempt of every statement of every part: the SQL that ran, the duration, the full error, and for an attempt that got no lock, who held it. |
| `mig_object` | The views, functions and triggers that MIG-Ace installed, to see which of them changed. |
| `mig_log` | One line for every event of a run: started, done, failed, skipped, abandoned, waiting for a lock, trying again. |
| `mig_meta` | The fingerprint of the script that ran last without a failure, and the fingerprints this database is compatible with. |

You can query them like any table:

```sql
select snippet, part, attempt, error_message
from mig_part_run
where state = 'failed'
order by started_at desc;
```

The ledger travels with the database. A backup that you restore elsewhere still knows its own history.

You do not create these tables. The script creates them on the first run, see [New and existing databases](/docs/first-run/).

## Views, functions and triggers

After the last snippet, the script replaces the views, functions and triggers that changed. You write no snippets for them. See [Views, functions and triggers](/docs/views-functions-triggers/).

## The fingerprint at the end

When a run ends without a failure, the script records its own [fingerprint](/docs/desired-schema/): the digest of the script file. The [proof loop](/docs/proof-loop/) has shown in your build that a database on which this script ran has the schema of `schema/`.

The script carries the fingerprint in its fifth line, `-- @migace fingerprint s1:…`. You can check it with any tool that computes SHA-256: leave that line out and hash the rest of the file.

```sh
grep -v '^-- @migace fingerprint ' migration-script-pg.sql | sha256sum
```

The script does not read your schema to compute anything in production. PostgreSQL describes some objects differently from version to version, for example the text of a view. A value computed on the server would differ for reasons that are no mistake, and your application would refuse to start.

A run that had nothing to do records the fingerprint too. That matters after an upgrade of MIG-Ace alone: the new version may write the script differently, so the script of your unchanged project gets a new fingerprint. Your application of the new build then refuses to start until the new script ran once, though the run changes nothing. This is the usual order of a deployment: first the migration, then the application.

### The fingerprint file

`mig compile` writes a small file next to the script, with the name of the script and `.json` in place of `.sql`. Your build packs both into the application.

```json
{
  "fingerprint": "s1:3799a055c6a4a83e0ab082d5b6c617e7384bd8e400c489aa82045e39b222b4e1",
  "release": "1.2.1",
  "script": "migration-script-pg.sql",
  "ledger-prefix": "mig_",
  "format": 3
}
```

`mig release` writes the same fingerprint into the [release file](/docs/releases-and-branches/), so it is committed with the release.

- **`release`** is there when a release file of the project holds the fingerprint of the script: the build is at that release. A script that is built between two releases has no such key.
- **A project with [rolling upgrades](/docs/zero-downtime/)** also gets the list `compatible`: the releases from which the start phase may run, each with its name and the fingerprint of its script.
- **A message names a release with its fingerprint**, `1.2.1 (s1:3799…)`, and never the name alone: two builds can carry the same version, and the fingerprint proves which script a build holds. A build that the file does not know is named by its fingerprint.

### The first check

The runner uses the fingerprint before it sends the script. It reads the fingerprint file next to the script and asks the database, with one query, which fingerprint it holds. If they are equal, this script has run here without a failure. The runner then sends no statement of the script:

```text
The database is up to date: s1:3799a055…b222b4e1.
```

- The question only reads. It takes no lock and writes no row, so an application that starts many instances at once does not queue behind a migration that has nothing to do.
- It looks at the ledger of the schema of the run only.
- In every other case the script is sent as always: another fingerprint, a last run that failed or did not end, no ledger yet, a user who may not read the ledger, or no fingerprint file. The script then looks at every snippet and does only what is needed.
- A fingerprint file that cannot be read, or that belongs to another script, is an error. Nothing is sent.
- `--always` on the command line, `.always()` in Java, and the parameter `replace_objects=all` send the script in any case.

The proof loop does not use this check. Its second run really sends the script, so that "a second run changes nothing" stays a statement about the script.

A part that was skipped because its condition was false is not missing work. It had nothing to do on this database, so the run is complete.

## The check at application start

An application that does not migrate by itself should still refuse to run on the wrong schema. For that there is a second, very small library without any dependency:

```kotlin
dependencies {
    implementation("org.openbrod.migace:migace-check:0.1.0")
}
```

Take one of the two libraries, never both: `migace-runner` contains the check too. A Gradle build with both on its class path fails and says so.

```java
@Singleton
@Startup
public class SchemaCheck {

    @Resource(lookup = "java:jboss/datasources/BookshopDS")
    private DataSource dataSource;

    @PostConstruct
    void verify() {
        MigAceCheck.forSchema(dataSource, "public").verify();
    }
}
```

The check reads the fingerprint file that your build packed, and compares its fingerprint with the one the database holds. If someone starts version 1.3.0 of the bookshop against a database that is still on 1.1.0, the application stops with a clear message instead of failing later with a confusing SQL error:

```text
This database is at release 1.1.0 (s1:0ea33837…4c9ca26d), migrated on 2026-06-12. This build is release 1.3.0 (s1:3799a055…b222b4e1), which is newer. Run the migration script of this build first.
```

| What the check finds | What it throws |
|---|---|
| The fingerprint of this build | Nothing. It logs one line with the fingerprint. |
| Another fingerprint, or none | `SchemaOutOfDateException` with both fingerprints |
| A schema without a ledger | `SchemaOutOfDateException`: the migration script never ran here |
| The last run failed | `SchemaOutOfDateException` with the snippet and the part that failed |
| A run that has not ended | `SchemaOutOfDateException` with the snippet and the part where it is |
| No fingerprint file in the application, or one it cannot read | `SchemaCheckException` |
| A user who may not use the schema or may not read `mig_meta` | `SchemaCheckException` that names the missing right |

Before the check throws, it writes the message to the logger of the Java platform, as one line of the level `ERROR` under the name `org.openbrod.migace.MigAceCheck`. In the log of an application the exception itself can stand at the end of a long stack trace; the line says it first. Spring Boot shows it in its own log, and a program without a framework prints it to its standard error.
| A database it cannot read | `SchemaCheckException` with the message of the database |

- It sends two statements that only read. The first asks the catalog whether the table `mig_meta` of your schema is there and whether the user may read it. Only then the second one reads the table. Neither sets anything in the session, takes a lock of its own or changes anything.
- It sets no savepoint. You can call it on a connection inside a transaction, also one of a container that allows no savepoints: a schema without a ledger and a missing right fail no statement, so your transaction stays usable.
- The user of the application needs `usage` on the schema and `select` on `mig_meta`, and nothing else of the ledger.
- The script writes the state of its run into that table: `running`, `done`, `failed`, or `no lock` for a run that gave up at a lock, with the snippet and the part. So the check knows a failed run without reading the rest of the ledger. `running` is written when a part starts, not when the run starts.

`migrateIfRequired()` ends with the same check, so an application that migrates at its start does not need a second one.

### An instance that meets a run of another instance

When several instances start at the same time, one of them runs the script and the others wait for it. What says that a run is going on is the lock of the run, an advisory lock for the schema that the run holds from its first statement to its last. PostgreSQL takes it away when the session of the run ends, however it ends. The state in the meta table only says where a run is, for the messages.

- **`migrateIfRequired()`, `migrateStart()` and `migrateFinish()` wait** for a run of another instance: before they send the script, and when the check at their end meets a run. They ask for the lock with a call that does not block, give it back at once when they get it, and ask again a tenth of a second later. They print one line when they start to wait, with the snippet and the part that the other run is at, and one line each minute.
- **By default the wait has no limit:** waiting is no failure. `waitForRun(Duration)` sets one, and `--wait-for-run <seconds>` for the runner as a program. After it the call fails with a `SchemaOutOfDateException` whose message says to start the application again when the migration has finished.
- **`MigAceCheck.verify()` does not wait** unless it is told to, with the same `waitForRun(Duration)`. It asks for the lock only when the meta table says that a run is going on, with one statement that leaves nothing behind in the session, also inside a transaction of the caller. Inside such a transaction it does not wait: a transaction that stays open holds up an index that the run builds with `concurrently`.
- **A run that died is told from a run that goes on.** When the meta table says `running` and nobody holds the lock, the run is over: its session was lost, or its process was stopped. The check then says that the last run ended without a word, with the snippet and the part, and the next run goes on there. A run with nothing to do marks nothing, so two instances that start together never see each other as running.

```java
MigAce.forSchema(dataSource, "public")
    .waitForRun(Duration.ofMinutes(10))
    .migrateIfRequired();
```

**A pooler in transaction mode breaks this, and the run.** Behind PgBouncer with `pool_mode = transaction`, every transaction gets the next free backend. A lock of a session then belongs to the backend and not to the client: a second run is given the same lock, and the lock stays held when the run is over. The script keeps its state in settings of its session and fails with `unrecognized configuration parameter`. Tried with PgBouncer 1.16.1 on PostgreSQL 14. The data source of the migration and of the check must reach the server itself, or go through a pooler in session mode.

The same check is an option of the program, for a pipeline that wants to know before it starts the application:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://db.example/bookshop --user bookshop_app --schema public \
    --check migration-script-pg.sql
The schema "public" is up to date: s1:3799a055…b222b4e1.
```

## Several application versions at once

During a rolling update, old and new application instances run side by side for a while. The database then lists more than one compatible fingerprint. [Zero-downtime changes](/docs/zero-downtime/) explains how MIG-Ace decides which versions are compatible.

## Local additions

An index or a view that a local administrator added is left alone. MIG-Ace changes what your snippets name and replaces only the views, functions and triggers it installed itself. See [The desired schema](/docs/desired-schema/#objects-your-administrators-add).
