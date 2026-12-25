The runner of MIG-Ace @version@

This folder upgrades the database of an application from a command line.
It needs Java 11 or newer, and nothing else: no installation, no server.

  bin/migace-runner        the start script for Linux and macOS
  bin\migace-runner.bat    the start script for Windows
  lib/                     the runner and the JDBC driver of PostgreSQL

The developers of the application give you the migration script of a release:
migration-script-pg.sql, with the two files migration-script-pg.json and
migration-script-pg.status.sql next to it. Put the three into this folder,
or name the script after the options of a command.

First steps, in this folder:

  bin/migace-runner init
      writes migace-runner.yaml, the file with your databases. Edit it.
      No password stands in that file: it says where the password comes from.

  bin/migace-runner config --connection <name>
      says what a connection resolves to, and where each value comes from.

  bin/migace-runner status --connection <name>
      changes nothing: says what the database is at, and what the script would run.

  bin/migace-runner migrate --connection <name>
      runs everything in one go, with the application stopped.

  bin/migace-runner start --connection <name>
  bin/migace-runner finish --connection <name>
      the two phases of an upgrade while the application runs.

Every command has --help. A command that changes a database says first which
one, and asks; --yes answers for a pipeline, and --dry-run ends after the line.

The whole guide: https://migace.openbrod.org/docs/host/
