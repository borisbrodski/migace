---
layout: ../../../layouts/Doc.astro
title: Upgrading from a command line
description: For the person who runs the database - one download, one file that names your databases, and one command for each step of an upgrade. No cluster is needed, and no password is ever typed as an argument or written into a file of the runner.
lead: You upgrade the database of an application from a shell. You see what the database is at before you change it, each command says which database it will change and asks, and the password comes from a place that you choose. A pipeline can run the same commands without a keyboard.
audience: host
---

## What you need

- **Java 11 or newer** on the computer that runs the commands. Nothing else is installed.
- **The download of the runner,** `migace-runner-<version>.zip` or `.tar.gz`. It is one folder: a start script for Linux and macOS, one for Windows, the runner and the JDBC driver of PostgreSQL.
- **The two files of a release,** from the developers of the application: the migration script `migration-script-pg.sql`, and next to it `migration-script-pg.json`. Put them into the folder of the download.

The developers can also hand you both in one archive: the download with the two files of their release already in it.

```text
migace-runner-0.1.0/
  bin/migace-runner          the start script for Linux and macOS
  bin/migace-runner.bat      the start script for Windows
  lib/                       the runner and the driver
  migration-script-pg.sql    from the developers, with its file migration-script-pg.json
```

The commands of this page are typed in that folder. On Windows the script is `bin\migace-runner.bat`.

## The file with your databases

<!-- from the run of the download -->
```text
$ bin/migace-runner init
Wrote /home/host/migace-runner-0.1.0/migace-runner.yaml. Edit it, then try: migace-runner config --connection local
```

`migace-runner.yaml` names every database that you upgrade. Each has a name, an address for the JDBC driver, a user, and the place where its password comes from:

```yaml
connections:

  production:
    url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full&sslrootcert=/etc/ssl/certs/db-ca.pem
    user: bookshop_migration
    schema: public
    password: { file: /run/secrets/bookshop-db }

  staging:
    url: jdbc:postgresql://staging.example.org:5432/bookshop?sslmode=verify-full
    user: bookshop_migration
    password: { env: BOOKSHOP_DB_PASSWORD }
```

**No password stands in this file.** The runner refuses a file with one, also a password inside the address. So you can keep the file in a repository and share it with your colleagues.

The runner looks for the file in the folder where you type the command, then in the folder for your settings (`~/.config/migace/` on Linux and macOS, `%APPDATA%\migace\` on Windows). `--config <file>` names another one.

`config` shows what a connection resolves to and where each value comes from. It reads no password:

<!-- from the run of the download -->
```text
$ bin/migace-runner config --connection production
file        /home/host/migace-runner-0.1.0/migace-runner.yaml
connection  production  (the option --connection)
url         jdbc:postgresql://db.example.org:5432/bookshop  (migace-runner.yaml:3)
```

## Where a password comes from

| In the file | The password is |
|---|---|
| `password: { file: /run/secrets/bookshop-db }` | the text of a file. Only you should be able to read it: `chmod 600`. If others can, the runner warns and names that command. |
| `password: { env: BOOKSHOP_DB_PASSWORD }` | the value of an environment variable, as a pipeline gives it. |
| `password: { command: [vault, kv, get, -field=password, secret/bookshop] }` | what a program prints. For a vault, and for the tokens of a cloud that live for minutes. |
| `password: ask` | typed at the keyboard, unseen. |
| nothing | asked for at the keyboard where there is one; else the driver goes without, or takes it from the password file of PostgreSQL. |

The rules of a command:

- **It is a list:** a program and its arguments. No shell reads it, so a space or a `$` in an argument is that sign and nothing more. On Windows, keep double quotes out of the arguments: a program gets its arguments as one line there, and a quote inside one does not arrive unchanged. A script as the program avoids it.
- **It runs at every connect.** A token that lives for fifteen minutes is fetched when it is needed.
- **What it prints is the password** and is shown nowhere. Of several lines the first counts.
- **What it writes to its error output is shown to you.** A program that fails, or prints nothing, stops the run before any connection is tried.

Tokens of the large clouds, as commands:

```yaml
connections:

  on-aws:
    url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full
    user: bookshop_migration
    password: { command: [aws, rds, generate-db-auth-token, --hostname, db.example.org, --port, "5432", --username, bookshop_migration] }

  on-azure:
    url: jdbc:postgresql://bookshop.postgres.database.azure.com:5432/bookshop?sslmode=verify-full
    user: bookshop_migration
    password: { command: [az, account, get-access-token, --resource-type, oss-rdbms, --query, accessToken, -o, tsv] }

  on-google-cloud:
    url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full
    user: bookshop_migration
    password: { command: [gcloud, sql, generate-login-token] }
```

A password is never an argument of a command of the runner: arguments are visible to every user of the computer. There is no option for one.

## Without a file: a pipeline

Everything can come from the environment:

| Variable | Meaning |
|---|---|
| `MIGACE_CONNECTION` | the name of a connection of the file |
| `MIGACE_URL`, `MIGACE_USER`, `MIGACE_SCHEMA` | the address, the user and the schema |
| `MIGACE_PASSWORD` | the password |

An option wins over the environment, and the environment over the file. A command that changes a database asks first; a pipeline has no keyboard, so it gives `--yes`. Without it nothing runs.

## What the database is at

`status` changes nothing. It says what your database is at, and what the script of the folder would do. Give it the address of the server itself, as every command but `check`: it sets its session to read only while it looks, and through a pooler that could stay in a session of the application. The runner refuses a connection through a pooler; see [Which address a migration takes](/docs/host/which-address/).

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
It is finished at 1.0.0 (s1:8343bd6a…).
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
The phase start has 1 part to run:
  20261222-1051-book-language, part book-add-column-language
The phase finish has nothing to run.
```

Each line under a phase is one step of the script. The developers call a step a **part**; you find it under this name in the script, with a sentence that says what it does to a database in use.

The text in brackets after a release is the fingerprint of its script. Two builds can carry the same version; the fingerprint is what proves which script a database has run.

A run does more than its steps. Behind them it brings the views, functions and triggers of the release up to date, and at its very end it stores the fingerprint of the script in the database. `status` counts both. A run that was stopped behind its last step has left them undone, and then `status` names what is left:

```text
No part is left to run. A run would still change 1 view, function, procedure or trigger, and store the fingerprint of the script:
  trigger trg_order_item_total on order_item: would be created
```

Run the same command again there: it finishes the work. **`Nothing is left to run.` is said only of a database that holds the fingerprint of the script.**

## A dry run

Every command that changes a database takes `--dry-run`. The script is then sent as it is for the real run, with one order more: change nothing. It goes through all its steps, says of each whether it would run, and the database refuses every write of that session while it does:

<!-- from the run of the download -->
```text
$ bin/migace-runner start --connection production --dry-run
The phase start of migration-script-pg.sql would change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
A dry run: it says what a run of this script would do here, and changes nothing.
20261222-1051-book-language, part book-add-column-language: would run (phase start)
Dry run of the phase start: 1 part would run. Nothing was changed.
```

`status` asks the same question for both phases at once and sorts the answer. A dry run cannot know everything: a step that depends on a step before it, which has not run, is named as one that `would be tried`. And where the real run would stop before its first step, the dry run stops with the same words and the same exit code, so that a script of yours can ask before it acts.

A dry run needs what a run needs to prepare: the right for temporary objects in the database, and a server that takes writes. On a replica that only reads it says so and ends.

## A step that was not needed

A release can carry a step that runs only where it is needed: its developers gave it a condition. A run that finds the condition false leaves the step out. That is decided for this script and this database: a later run of the same script does not ask again, whoever starts it and with which tool. `status` names such a step:

```text
Left out by its condition, and not asked again by this script:
  20261222-1051-book-language, part fill-language, decided on 2026-12-30
To ask again: migace-runner migrate --decide-again.
```

Nothing is to do about it. Ask again only when you changed the data by hand and the developers tell you that the step is wanted now: `--decide-again` on `migrate`, `start` or `finish` asks every such condition once more and runs the steps that have become due. The next release asks by itself.

## A view of your own that a run takes away

A release owns the views, functions and triggers that it brings. A view that you made yourself in the schema of the application, for a report for example, is yours: no upgrade carries it along. Most upgrades leave it alone. But PostgreSQL does not let a column change its type or go, and does not let a table go, while a view reads it. A step that does one of these takes such a view away first, and **it does not come back**. The same holds for a function or a procedure of yours whose body PostgreSQL knows, and for a view of yours that is built on a view of the release which changes.

`status` and every dry run tell you before it happens:

```text
A full run has 1 part to run:
  20261201-0900-order-total-as-bigint, part widen-total
A run would take away 1 view, function or procedure that is not of schema/, and would not bring it back:
  view v_report (20261201-0900-order-total-as-bigint, part widen-total: uses a column that this part changes)
This is as the database is now. The run keeps in its log what brings each back.
```

- **The list is as good as the database at that moment.** It is read from what PostgreSQL knows about who uses what, when you ask. A view that somebody makes between the dry run and the run is not in it. And a step that comes behind another step is asked on the database as it is now, not as that step will leave it.
- **A materialized view is not taken away,** because it holds data. The step stops there, and the dry run says `would stop` with the name. Drop it yourself before the run, and build it again behind it.
- **The run counts** what it took away, at its end: `Taken away, not of schema/: 1 (view v_report).`

The run keeps what brings each one back in its log: the view or the function itself, its options, its owner, its comment and its permissions, each as a statement that you can run. Read it with:

```sql
select at, message from mig_log where event in ('view dropped', 'routine dropped') order by id;
```

Whether the statements still fit is yours to judge. A view on a column that got another type usually comes back as it was. A view on a column or a table that is gone needs a new text.

## The first install

On an empty database nothing is installed unless you say so:

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection production --install --yes
The full run of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
install, part 101-generated.sql: done
Installed. Every snippet is recorded as included.
```

The first line is the same for every command that changes a database: which database of which connection, which schema, which user. With a keyboard the command then asks `Go on? [y/N]`. With `--dry-run` it asks nothing and changes nothing: see [A dry run](#a-dry-run).

## An upgrade while the application runs

It has two steps. Between them you replace the old instances of the application by the new ones.

**1. The phase start.** It makes the changes that the old version can live with:

<!-- from the run of the download -->
```text
$ bin/migace-runner start --connection production --yes
The phase start of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
20261222-1051-book-language, part book-add-column-language: done
Done: 1 step ran.
```

Now both versions of the application work with the database. Start the new instances and stop the old ones, at your pace.

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
An upgrade to 1.1.0 (s1:79a638fe…) is started and not finished.
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
No part is left to run. The phase finish has not run yet: it marks the database as finished at this release.
```

**2. The phase finish.** Run it when no instance of the old version is left. It makes the changes that the old version could not live with, and marks the database:

<!-- from the run of the download -->
```text
$ bin/migace-runner finish --connection production --yes
The phase finish of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
Nobody checks whether older instances of the application still run: this run is not in a cluster.
No part of the phase finish had to run.
The database is marked as finished at this release, s1:79a638fe…. Instances of an older release cannot start from now on.
```

Outside a cluster nobody can check for you that the old instances are gone. That is the sentence in the second line, and with a keyboard it stands in the question before the run.

## An upgrade with the application stopped

Stop the application, and run everything in one go:

```text
$ bin/migace-runner migrate --connection production
```

This is also the way for a database on which an earlier upgrade failed: see [An upgrade failed](/docs/host/upgrade-failed/).

## Will the application start?

`check` is the check that the application makes at its own start. It changes nothing, and its exit code says the answer:

<!-- from the run of the download -->
```text
$ bin/migace-runner check --connection production
The schema of the connection is up to date: s1:79a638fe….
```

## Encryption

The options of the address go to the driver as they are. `sslmode=verify-full` encrypts the connection and checks the certificate of the server against the one of `sslrootcert`, or against the certificates of your system.

When the address names another computer and does not require encryption, a command says so once:

```text
note: the connection to db.example.org is not sure to be encrypted (no sslmode). Add sslmode=verify-full to the address, and the certificate of the server is checked too.
```

## The files of PostgreSQL for passwords and services

If you already have `~/.pgpass` and `~/.pg_service.conf` for psql, the runner works with them as they are. The JDBC driver reads both.

- **A service:** an address with a service alone, `url: jdbc:postgresql://?service=bookshop`, takes host, port, database and user from your service file.
- **The password file:** a connection without a password of its own gets it from your password file.

What you give the runner yourself wins over these files. The runner cannot show what a service resolves to: its messages name the address as you wrote it.

## For a program that reads the result

| | |
|---|---|
| `--output json` | `status` and `check` print one JSON object in place of the sentences. |
| Exit code `0` | done |
| Exit code `1` | refused or failed: the database was not changed by this command, or a step failed |
| Exit code `2` | wrong use: an unknown option, a file with a mistake, no `--yes` without a keyboard |

Every command has `--help`, with its options and an example.

## From the other side

How the developers build the script that you run: [Running migrations](/docs/running-migrations/).
