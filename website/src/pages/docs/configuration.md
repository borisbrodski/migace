---
layout: ../../layouts/Doc.astro
title: Configuration
description: The project file migace.yaml, the user file in ~/.config/migace, environment variables, and which setting wins.
lead: MIG-Ace reads a project file that your team shares, and an optional user file with the settings of your own computer.
audience: developer
---

## Two kinds of settings

| Kind | It decides | Where it lives |
|---|---|---|
| Project setting | **What** is proven. It must be the same for every developer and for CI. | `migace.yaml` in the project, committed to git |
| Machine setting | **How** MIG-Ace works on one computer. It never changes a result. | The user file, an environment variable or the command line |

The split keeps builds reproducible. Nothing on your laptop can make your proof differ from the one in CI.

## The project file

```yaml
# migace.yaml
dialects:
  - postgresql

postgresql:
  version: 17

schema: schema/
migrations: migrations/
releases: releases/
archive: archive/

upgrade-from: 1.1.0

reference-tables:
  - order_status
```

| Setting | Meaning | Default |
|---|---|---|
| `name` | The name of the setup, such as `bookshop`. In a cluster, every pod that uses the schema carries it as a label; see [Rolling upgrades in Kubernetes](/docs/host/kubernetes/). At most 63 letters, digits, `-`, `_` and `.`. | none |
| `dialects` | The databases the project supports. See [Native SQL](/docs/native-sql/). | `postgresql` |
| `postgresql.version` | The major PostgreSQL version of the temporary database. Use the version you run in production. The build holds the functions of your snippets against this version. The proof itself runs on the PostgreSQL that MIG-Ace brings, which is newer: a statement that only a newer PostgreSQL takes passes the proof and stops on your server. | required |
| `postgresql.time-zone` | The time zone that a run sets for its session, such as `Europe/Berlin`. Default: `UTC`. PostgreSQL converts a time without a zone with the zone of the session, so with a zone of its own a run gives the same result whoever sends the script. See [Running migrations](/docs/running-migrations/#one-time-zone-whoever-runs-the-script). |
| `postgresql.native-sql.standard-conforming-strings` | How the native SQL of your snippets reads a backslash in an ordinary text: `on` is the standard of SQL, `off` the way of PostgreSQL before 9.1, where a backslash starts an escape. See [A backslash in a text](/docs/native-sql/#a-backslash-in-a-text). | `on` |
| `schema` | The folder with the [desired schema](/docs/desired-schema/). | `schema/` |
| `migrations` | The folder with the snippets. | `migrations/` |
| `releases` | The folder with the [release files](/docs/releases-and-branches/). | `releases/` |
| `archive` | The folder with the [archived snippets](/docs/releases-and-branches/#archiving-old-snippets), one folder per year. | `archive/` |
| `baselines` | A folder with database dumps you add yourself, for the [proof loop](/docs/proof-loop/). | none |
| `upgrade-from` | The oldest release a database may still be on. Every release from here on is tested as a starting point. | the first release |
| `reference-tables` | Not built yet: tables whose rows the proof is to compare too. What is built: `mig test` warns where a part fills a table that a new database has without rows. See [New and existing databases](/docs/first-run/#rows-a-new-database-needs). | none |
| `ledger.prefix` | The name prefix of the ledger tables. | `mig_` |
| `ha.enabled` | The project upgrades while older instances of the application still run: a part can be of the phase `finish`, and `mig test` proves the rolling upgrade. See [Zero-downtime changes](/docs/zero-downtime/). | `false` |
| `ha.baseline` | The HA baseline: the oldest release from which a rolling upgrade is proven. `mig ha-baseline <release>` writes it. Write a release that looks like a number in quotes: `"1.10"`. | none |
| `ha.max-releases` | From this number of releases between the HA baseline and the newest one on, `mig test` warns: each is a walk of the proof. | `7` |
| `ha.triggers.track` | With `ha.enabled`, MIG-Ace looks at every trigger in `schema/`. See [Triggers](/docs/zero-downtime/#triggers). | `true` |
| `ha.triggers.allowed` | The names of the triggers you have looked at and accept. | none |
| `ha.triggers.unknown` | How a trigger that is not on the list is reported: `ignore`, `warning` or `error`. | `warning` |

## The user file

```yaml
# ~/.config/migace/config.yaml
postgresql:
  binaries: /opt/postgresql/17    # use this PostgreSQL installation

llm:
  api-key: your-key

proxy: http://proxy.example.internal:8080
```

| System | Location |
|---|---|
| Linux and macOS | `~/.config/migace/config.yaml`, or `$XDG_CONFIG_HOME/migace/config.yaml` if that variable is set |
| Windows | `%APPDATA%\migace\config.yaml` |

The file is optional. Without it, MIG-Ace uses the defaults.

| Setting | Meaning | Default |
|---|---|---|
| `postgresql.server` | A PostgreSQL server to use instead of the database in memory, see below. | none |
| `llm.endpoint`, `llm.model` | The LLM that names and groups [generated snippets](/docs/generated-snippets/), gives their test data realistic values, and fills a new baseline with realistic rows. Only the schema is sent to it, never a row. Any server that offers the chat completions of OpenAI works, a local one too. | no LLM |
| `llm.api-key` | The key for that endpoint. | none |
| `llm.timeout` | How many seconds MIG-Ace waits for one answer of the LLM. | `300` |
| `llm.context-length` | How many tokens the LLM takes. MIG-Ace sends as much of the schema as fits: first the tables of the question, then their neighbours, then the rest. At least `1000`. | `8000` |
| `make.doc` | How much `mig make` writes into the `doc` of a part. `short`: one sentence that says what the part changes; the migration script adds what the statement does to the database. `full`: that text is written into the snippet too, where you can adapt it. The option `--doc` of `mig make` sets it for one run. | `short` |
| `editor.schema-state` | Whether an editor checks and completes the names of tables and columns: `on` or `off`. With `on` the language server keeps the schema of the project in a PostgreSQL in memory, about 600 MB. See [editor support](/docs/editor-support/#switching-it-off). | `on` |
| `editor.schema-state-seconds` | How many seconds building that schema may take. When it takes longer, the language server stops checking names until the editor is started again. | `30` |
| `editor.schema-state-memory` | How many megabytes of memory the language server may use, at least `256`. Above it, the language server stops checking names until the editor is started again. | `2048` |
| `proxy` | The proxy for the LLM. | none |
| `batch` | `true` means: never ask a question. | `false` |
| `color` | `auto`, `always` or `never`. | `auto` |

## Team defaults for machine settings

Most teams use the same LLM. The project file may therefore set a default for a machine setting:

```yaml
# migace.yaml
llm:
  endpoint: https://llm.example.internal/v1
  model: your-model
```

Each developer then only adds a key, in the user file or in an environment variable.

## Settings for one project on one computer

Put them into `migace.local.yaml`, next to `migace.yaml`, and add that file to `.gitignore`. It accepts the same settings as the user file.

```yaml
# migace.local.yaml
postgresql:
  binaries: D:\tools\postgresql-16
```

## Where PostgreSQL comes from

You install no PostgreSQL for MIG-Ace. It brings [PGlite](https://pglite.dev/), PostgreSQL compiled to WebAssembly, and runs every database of the [proof loop](/docs/proof-loop/) in memory, inside its own process. Nothing is written to disk, no server is started, and nothing is left behind.

PGlite brings one major version of PostgreSQL. Set `postgresql.version` in `migace.yaml` to the version of your production. When the two differ, every command says so: PostgreSQL describes some objects differently from version to version, so a proof on another major version proves less.

For that case, `postgresql.server` points MIG-Ace at a PostgreSQL server of your own. MIG-Ace then creates its databases there as temporary schemas and drops them afterwards.

## Environment variables

Every machine setting has an environment variable. Take the name of the setting in upper case, replace dots and dashes with underscores, and put `MIGACE_` in front.

| Setting | Variable |
|---|---|
| `llm.api-key` | `MIGACE_LLM_API_KEY` |
| `postgresql.server` | `MIGACE_POSTGRESQL_SERVER` |
| `batch` | `MIGACE_BATCH` |

This is the usual way to configure CI.

## Which one wins

When a machine setting is given in several places, the first of these wins:

1. An option on the command line, such as `--batch`
2. An environment variable
3. `migace.local.yaml`
4. `migace.yaml`
5. The user file
6. The built-in default

`mig config` shows what MIG-Ace will use, and where each value comes from:

```text
$ mig config
postgresql.version     17                                  migace.yaml
upgrade-from           1.1.0                               migace.yaml
color                  never                               ~/.config/migace/config.yaml
llm.endpoint           https://llm.example.internal/v1     migace.yaml
llm.api-key            (set)                               MIGACE_LLM_API_KEY
batch                  false                               default
```

## What may go where

Two rules protect you from surprises:

- **A project setting is accepted in `migace.yaml` only.**

  ```text
  ~/.config/migace/config.yaml: "upgrade-from" is a project setting.
  Set it in migace.yaml.
  ```

- **A key or password is not accepted in `migace.yaml`.** That file is in git.

  ```text
  migace.yaml: "llm.api-key" must not be stored in the project file.
  Use the user file or the variable MIGACE_LLM_API_KEY.
  ```

## The cache folder

MIG-Ace keeps prepared baselines in a cache folder. You can delete it at any time. It is filled again when needed.

| System | Location |
|---|---|
| Linux and macOS | `~/.cache/migace`, or `$XDG_CACHE_HOME/migace` |
| Windows | `%LOCALAPPDATA%\migace\cache` |

## In production

There is no settings file in production. The `mig` tool is not installed there, only the small runner. What the runner needs, you pass directly: as options on the command line or as calls in Java. See [Running migrations](/docs/running-migrations/) and [Commands](/docs/commands/).
