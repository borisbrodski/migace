---
layout: ../../../layouts/Doc.astro
title: Running the script with psql
description: For the person who runs the database - the migration script is one file of SQL that psql runs, without a program of MIG-Ace. The command, the settings of a run, what you see when a step fails, and what the runner does that psql cannot.
lead: The migration script is one file of SQL. You can read it, and you can run it with psql and nothing else. This page shows the command, how you tell the script what you allow, what you see, and what you give up against the runner.
audience: host
---

## When to take psql

The [runner](/docs/host/command-line/) is the comfortable way: it knows your databases by name, asks before it changes one, and says what a script would still do. Take `psql` when you want no further program on the computer that reaches the database, or when you want to see every statement that runs with your own eyes.

Both do the same to the database. The script holds all the logic: what runs, what is left out because it has run, and what is written down. A test of MIG-Ace runs the same script with `psql` and with the runner on two copies of one database and compares the tables and every row of the records.

You need `psql` of PostgreSQL 15 or newer, the file `migration-script-pg.sql` of the release, and a user of the database with the [rights of a run](/docs/host/#the-rights-it-needs).

## The command

<!-- from a run of psql -->
```text
$ psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:2120: NOTICE:  Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 5 left alone.
psql:migration-script-pg.sql:2122: NOTICE:  Nothing to do.
```

This is a database that is up to date. The script found nothing to do, and said so.

| Option | Why |
|---|---|
| `-X` | Leaves your `~/.psqlrc` out. The script needs two settings of `psql`, and sets them in its first lines: it stops at the first error, and every statement is a transaction of its own. A file of your own could change more than these two. |
| `-q` | No greeting and no line for every `SET`. |
| `-o /dev/null` | `psql` prints the answer of every statement, and the script has hundreds. They say nothing to you. What the script wants to tell you comes as a `NOTICE`, and those you still see. On Windows write `-o NUL`. |
| `-d`, and `-h`, `-p`, `-U` as you need them | The database. Connect to the server itself or through a pooler in session mode, [never through a pooler in transaction mode](/docs/host/#how-it-connects-and-what-a-pooler-means). |
| `-f` | The script. |

`psql` ends with the code 0 when the run ended well, and with 3 when a statement failed. Run the script as often as you like: a second run does what the first left, and nothing twice.

## What you allow: the settings of a run

The script takes its orders from settings of the session. Each is called `migace.<name>`, and one more setting, `migace.parameters`, lists the names that you gave, separated by commas. You give both, always. This is on purpose: a name that you mistyped in one of the two places is found, and the run stops before it changes anything. A database cannot list such settings itself.

The first install into an empty database needs your word. Without it the script changes nothing:

<!-- from a run of psql -->
```text
$ psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:2130: ERROR:  The schema public of the database bookshop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().
CONTEXT:  PL/pgSQL function inline_code_block line 6 at RAISE
```

With `psql` the word is the setting `migace.install`. The environment variable `PGOPTIONS` gives settings to the session before its first statement:

<!-- from a run of psql -->
```text
$ PGOPTIONS="-c migace.parameters=install -c migace.install=yes" psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:1425: NOTICE:  install, part 101-generated.sql: done
psql:migration-script-pg.sql:1449: NOTICE:  install, part 102-indexes.sql: done
…
psql:migration-script-pg.sql:2120: NOTICE:  Views, functions, procedures and triggers: 5 created, 0 replaced, 0 dropped, 0 left alone.
psql:migration-script-pg.sql:2122: NOTICE:  Installed. Every snippet is recorded as included.
psql:migration-script-pg.sql:2122: NOTICE:  Done: 16 steps ran.
```

An [upgrade without downtime](/docs/host/upgrade-without-downtime/) has two runs. The first one, `start`, changes only what the version of the application that runs can live with:

<!-- from a run of psql -->
```text
$ PGOPTIONS="-c migace.parameters=phase -c migace.phase=start" psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:1464: NOTICE:  20261101-0900-book-language, part add-language: already done
psql:migration-script-pg.sql:1490: NOTICE:  20261201-0900-book-shelf, part add-shelf: done
psql:migration-script-pg.sql:1513: NOTICE:  Done: 1 step ran.
```

The second one, `finish`, runs when no instance of the older version is left. **`psql` cannot look whether one is left. You look yourself.** The runner in a cluster asks the cluster at this point and steps back when it finds one; with `psql` nothing steps back.

<!-- from a run of psql -->
```text
$ PGOPTIONS="-c migace.parameters=phase -c migace.phase=finish" psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:1507: NOTICE:  20261201-0900-book-shelf, part drop-language: done
psql:migration-script-pg.sql:1513: NOTICE:  Done: 1 step ran.
psql:migration-script-pg.sql:1513: NOTICE:  The database is marked as finished at this release, s1:0760565a…. Instances of an older release cannot start from now on.
```

The names you can give:

| Name | Value | Meaning |
|---|---|---|
| `install` | `yes` | The run may install into an empty schema. |
| `decide_again` | `yes` | The run asks again whether the steps that a run of this same script left out are needed now, and runs those that are. Without it a script decides that once for a database. |
| `phase` | `start`, `finish` or `all` | Which of the two runs of an upgrade without downtime this is. Without it the run is `all`, for an application that is stopped. Only the script of an application that is built for such upgrades knows this name. |
| `schema` | a name | The schema to work in. Without it: the first schema of the search path of your user. |
| `extra_schemas` | names, separated by commas | Schemas that the statements of the run may see beside their own. |
| `lock_timeout`, `lock_pause`, `lock_attempts`, `lock_report`, `statement_timeout` | as PostgreSQL writes a time, or a number | How long one wait for a lock of a table takes, how long the pause is, how often the script asks again before it gives up (`0`: without an end), how often it says that it waits, and how long one statement may take. |

A setting that has a value and that the list does not name stops the run, and the message says what to add:

```text
ERROR:  The setting migace.lock_timeout has a value, and migace.parameters does not name it. A run takes the parameters that migace.parameters names, separated by commas: add lock_timeout there, or take the value away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".
```

### In a session that you keep open

In place of `PGOPTIONS` you can set the same in a session of `psql` and then read the file:

```text
bookshop=> set migace.parameters = 'install';
bookshop=> set migace.install = 'yes';
bookshop=> \i migration-script-pg.sql
```

At its end the script takes its settings out of the session again and gives the search path and the time limits back as they were. So a second `\i` in the same session is a run without any of them.

Start such a session with `psql -X`. If a statement fails, `\i` stops there, and your session still holds what the run held: the lock that keeps a second run away, and the changed search path. **Leave the session with `\q` after an error.** With `-f` on the command line this cannot happen: `psql` ends, and the session with it.

## What a run would do, asked without a run

The script can say what it would do and do nothing. The setting for that is `migace.dry_run`:

<!-- from a run of psql -->
```text
$ PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:85: NOTICE:  A dry run: it says what a run of this script would do here, and changes nothing.
psql:migration-script-pg.sql:1658: NOTICE:  20261101-0900-book-language, part add-language: already done (phase start)
psql:migration-script-pg.sql:1678: NOTICE:  20261201-0900-book-shelf, part add-shelf: would run (phase start)
psql:migration-script-pg.sql:1695: NOTICE:  20261201-0900-book-shelf, part drop-language: would run (phase finish)
psql:migration-script-pg.sql:1707: NOTICE:  Dry run: the phase start has 1 part to run, the phase finish 1. Nothing was changed.
```

This is what `status` of the runner shows, in the words of the script. A dry run goes through every step with its conditions and writes nothing: no table of the application, no row of the records. It does not rely on its own care for that. As soon as it has prepared itself, it sets its session to read-only, and from then on PostgreSQL refuses every write of that session, whatever the script would try.

- **It waits for nothing.** While a run goes on in the same schema, a dry run says so and ends with an error.
- **It says what it cannot know.** A step that depends on a step before it, which has not run, is named as one that `would be tried`. A condition about rows is asked as the rows are now.
- **Together with `migace.phase`** it says what that one run would do, and it ends with the words of the refusal where that run would be refused.
- **It needs a user that may create temporary objects,** as every run does, and a server that takes writes: on a replica that only reads it says so and ends. A user that may only read your tables is enough for it.

## When a step fails

<!-- from a run of psql -->
```text
$ psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:1264: NOTICE:  20261201-0900-book-copies, part add-copies: done
psql:migration-script-pg.sql:1279: NOTICE:  20261201-0900-book-copies, part fill-copies: FAILED: division by zero
About this part:
…
psql:migration-script-pg.sql:1283: NOTICE:  Stopped. Nothing after the failed part was run.
psql:migration-script-pg.sql:1291: ERROR:  20261201-0900-book-copies, part fill-copies: division by zero
CONTEXT:  PL/pgSQL function inline_code_block line 6 at RAISE
```

You see what the runner shows: the step that failed, the error of the database, and after `About this part:` what the statement does to the database and what a failure of it leaves behind. The developers call such a step a **part**; each line names a group of them and one of the group. The number behind the name of the file is the line of the script where the statement ends, so you can read it.

The failed step changed nothing, the steps before it stay, and nothing after it ran. All of it is written down in the database, as after a run of the runner. [An upgrade failed](/docs/host/upgrade-failed/) says what this means for the application and how you go on; every word of that page holds for a run of `psql` too. When the row that stood in the way is repaired, the same command goes on at the step that failed:

<!-- from a run of psql -->
```text
$ psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql
psql:migration-script-pg.sql:1258: NOTICE:  20261201-0900-book-copies, part add-copies: already done
psql:migration-script-pg.sql:1279: NOTICE:  20261201-0900-book-copies, part fill-copies: done
psql:migration-script-pg.sql:1283: NOTICE:  Done: 1 step ran.
```

### One case that psql records differently

An index that is built while the table stays writable (`create index concurrently`) cannot run inside a function, so it is the one kind of statement that stands in the script as it is. When it fails, the database tells only the program that sent it. The runner then tells the script, and the failure is written down. `psql` ends, and nothing is written down.

Nothing is lost by that. The next run sees that the run before it has not ended and that nobody holds its lock, says `The run before this one ended without a word`, takes the half-built index away, and builds it again. The one difference is in the records: they say that the run was interrupted, where the runner would have written that it failed.

## What the runner does that psql cannot

| | The runner | psql |
|---|---|---|
| A database that is up to date | Asks one question and sends nothing. | Sends the whole script, which finds nothing to do. That takes a second. |
| `finish` while an older instance runs | In a cluster it asks the cluster and takes its mark back. | Goes on. You look before you start it. |
| A failed build of an index without blocking writes | Written down as failed. | Written down as interrupted by the next run. |
| A long statement | Shows what it says while it runs. | The same. |
| What a script would still do, without changing anything | `status`, and `--dry-run` of every command. | The setting `migace.dry_run`: the same lines, not sorted by phase. |
| Will the application start on this database? | `check`. | Not with this script alone. |
| A password | From a file, a variable or a program that you name. | As `psql` takes it: `~/.pgpass`, `PGPASSWORD`, or the keyboard. |

## From the other side

The developers build the script with every release and prove it before it reaches you: [Running migrations](/docs/running-migrations/).
