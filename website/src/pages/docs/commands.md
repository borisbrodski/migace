---
layout: ../../layouts/Doc.astro
title: Commands
description: The mig commands and the options of the runner.
lead: MIG-Ace has a handful of commands. With the Gradle plugin, most of them are also a task.
audience: developer
---

## Overview

| Command | Gradle task | What it does |
|---|---|---|
| `mig make [name]` | `migMake` | Writes snippets for the difference between the desired schema and your migrations. |
| `mig test` | `migTest` | Runs the [proof loop](/docs/proof-loop/). |
| `mig baseline <name>` | `migBaseline` | Makes a baseline, or moves it to a later release. |
| `mig compile` | `migCompile` | Writes the migration script. |
| `mig release <version>` | `migRelease` | Writes the release file. |
| `mig archive` | | Moves the snippets that every database has run into the archive. |
| `mig ha-baseline [release]` | | Names the oldest release from which a rolling upgrade is proven, or shows it. |
| `mig ha enable` | | Switches rolling upgrades on in a project that exists. |
| `mig config` | `migConfig` | Shows the settings in use and where each one comes from. |
| `mig schemas` | | Writes the JSON Schemas of the files of MIG-Ace into the project, for editors. |
| `mig ls` | | Starts the language server for editors. |

A task takes the arguments of its command behind `--args`: `./gradlew migRelease --args="1.3.0 --dry-run"`. See [The Gradle plugin](/docs/gradle-plugin/).

## `mig make`

Compares the [desired schema](/docs/desired-schema/) with the result of your current snippets and writes a new snippet for the difference.

```text
$ mig make review-table

schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 1 snippet, 3 parts                     ok

Wrote 1 snippet:
  migrations/20260309-1400-review-table.migql.yaml
    + review-create-table
    + review-add-fk-review-book
    + review-add-fk-review-customer
    + review-add-ix-review-book

1.0.0      loaded from baselines/1.0.0/                     ok
check      migrated: 2 snippets, 7 parts                    ok
check      the new snippets reach schema/                   ok

Run "mig test" to prove the new snippets with data.
```

| Option | Meaning |
|---|---|
| `mig make` | MIG-Ace chooses the names. With an LLM configured it also groups the changes; otherwise it writes one snippet per table. |
| `mig make <name>` | All changes go into one snippet with this name. |
| `--single-snippet` | All changes go into one snippet, and MIG-Ace names it. |
| `--batch` | Ask no questions. Open decisions become `todo` entries. This is also the behaviour when no terminal is attached. |
| `--empty` | Write an empty snippet, for example for a data-only change. It has one part, `todo: write the parts`. |
| `--from 1.0.0` | Start from this baseline. Without it, the last one. |

A generated snippet is a starting point. You add what MIG-Ace cannot know: data parts and the values of the test data. After writing, MIG-Ace migrates the baseline again with the new snippets and checks that they reach `schema/`. See [Generated snippets](/docs/generated-snippets/).

## `mig test`

Runs the [proof loop](/docs/proof-loop/): from every baseline, and as an install on an empty database.

| Option | Meaning |
|---|---|
| `--from 1.0.0` | Proves this one baseline only. Faster while you work on a snippet. |
| `--dump <folder>` | Writes every database of the proof as a dump into the folder, so you can look into it. |
| `--output <file>` | Where the proven script is written, with its fingerprint file next to it. Default: `build/migace/migration-script-pg.sql` in the project folder. |
| `--revision <text>` | With `--output`: the revision that the script names as its source, as for [`mig compile`](#mig-compile). |
| `--path 1.2.0,1.2.1` | Replays one upgrade path: each release in this order, as its [release file](/docs/releases-and-branches/#what-a-release-keeps) has it, then the working tree. A name that is no release is a git revision. See [a concrete upgrade path](/docs/proof-loop/#a-concrete-upgrade-path). |

The command ends with an error if any step fails, so it fits into CI as it is. A path of releases reads the release files and needs no git history, so it runs in a pipeline with a shallow clone.

## `mig baseline`

```text
$ mig baseline 1.3.0
wrote baselines/1.3.0/1.3.0.sql
  6 tables, 9 rows: book, customer, order_item, order_status, orders, review
```

Makes a [baseline](/docs/proof-loop/#baselines-where-the-migration-starts): a dump of a database with its ledger and with rows. Without `--release` and `--at` it is an install of the schema of now, the first baseline of a project.

| Option | Meaning |
|---|---|
| `--release <release>` | Moves the baseline to a release, from the [release files](/docs/releases-and-branches/#what-a-release-keeps): the baseline that exists is migrated with the snippets as the releases shipped them, with their test data, and gets the views, functions, procedures and triggers of the release. Then the dump is written and the old baseline is removed. No git is needed. |
| `--at <revision>` | Moves the baseline with the project as it was at a git revision, a tag, a branch or a commit id, and proves it against the `schema/` of that revision. In a project with release files the revision must be a released state, with every snippet of it in a release file. |
| `--from <baseline>` | With `--release` or `--at`: the baseline to start from, where the project has several. |
| `--keep` | With `--release` or `--at`: keeps the old baseline. |
| `--accept-unsettled` | With `--release` or `--at`: writes the baseline although it is [not at a settled state](/docs/proof-loop/#a-baseline-is-a-settled-state). |
| `--replace` | Makes a baseline again whose name exists already. |
| `--no-llm`, `--llm-rows <n>` | For a first baseline: whether an [LLM](/docs/configuration/) adds realistic rows, and how many per table. |
| `--rows <file>` | For a first baseline: a file of rows for the tables whose rows cannot be generated, with the key `testdata` and entries as a snippet has them. See [Rows that `mig baseline` cannot make](/docs/proof-loop/#rows-that-mig-baseline-cannot-make). |

## `mig compile`

```text
$ mig compile
wrote build/migace/migration-script-pg.sql
  10 snippets, 22 parts, 6 replaceable objects
  fingerprint s1:3799a055c6a4a83e0ab082d5b6c617e7384bd8e400c489aa82045e39b222b4e1
```

Writes the migration script and, next to it, `migration-script-pg.json` with the [fingerprint](/docs/desired-schema/#the-fingerprint) of the script for your application. It fails while any snippet contains a `todo`. It starts no database: whether the files of `schema/` run is shown by `mig test`. See [Running migrations](/docs/running-migrations/).

| Option | Meaning |
|---|---|
| `--output <file>` | The file of the script. The fingerprint file gets the same name with `.json` in place of `.sql`. |
| `--revision <text>` | The revision of your project that the script names as its source. Default: the commit of the git repository around the project folder, with a word when the working tree has changes; nothing where there is no git. |

The script says what it is, in lines behind its fingerprint: the release whose script it is, or `after 1.2.1` for a script that no release has; the revision; the time of the build; the version of MIG-Ace; and the releases before it. A run writes them into the database, so that a database can say which release it is at, since when, and who migrated it. None of it is part of the fingerprint: two builds of the same sources have one fingerprint. A build that must give the same file twice names its time in the variable `SOURCE_DATE_EPOCH`.

## `mig release`

```text
$ mig release 1.2.1
wrote releases/1.2.1.yaml
  fingerprint s1:0ea3383762bb8b9d6b7933fc89a0035e7889810f937f5a9f32dd8c8c4c9ca26d
  builds on 1.1.1 and 1.2.0
  1 new snippet
    20260622-0900-repair-order-status, 1 part
  1 changed snippet
    20260518-1000-order-status, 7 parts
      reason: Status values were matched exactly; now case and spaces are ignored
  removed "changed:" from migrations/20260518-1000-order-status.migql.yaml
```

Run it in your release build, after `mig test`, and commit the file it writes. It also removes the `changed` line from the snippets it recorded. The script of a release is the one that `mig compile` or `mig test --output` writes after `mig release`, which is the script of the tag: `mig compile` says `This is the script of the release 1.2.1.` then. Where the snippets, views, functions, procedures and triggers are those of the newest release and the fingerprint is another one, `mig compile` warns and names both fingerprints: either a table in `schema/` has changed since the release, or this version of MIG-Ace writes another script than the one that wrote the release file. The command cannot tell the two apart. It warns only where git has nothing uncommitted in the project folder. See [Releases and branches](/docs/releases-and-branches/).

| Option | Meaning |
|---|---|
| `--dry-run` | Does every check and prints what would be written, with the fingerprint. Writes and changes no file. Run it early in a pipeline, so that a release does not stop half way. |
| `--ha-relevant` | With `ha.enabled`: instances of this release can be running when the next upgrade starts. The release file gets `ha-relevant: true`. On a release that has its file, the option changes the key and nothing else. |
| `--not-ha-relevant` | With `ha.enabled`: no instance of this release runs when the next upgrade starts, for example a release that only reached a test environment. |
| `--at <revision>` | On a release whose file an older MIG-Ace wrote: adds the snippets and the views and functions of the release, read from this git revision. See [a release file from before](/docs/releases-and-branches/#a-release-file-from-before). |

- A version is any name that can be a file name: `1.10.0`, `2024-Q3`, `r47b`. MIG-Ace does not compare versions.
- The command compiles the project and does not prove it. The proof is `mig test`.
- It refuses a project with an error or a `todo`, an edited released snippet without a reason, and a version that has a file already. Then it writes nothing.
- With `ha.enabled` it needs one of the two options above. In a terminal it asks; without one it stops. It also records every view and function with a digest of its definition. See [Zero-downtime changes](/docs/zero-downtime/#mig-ace-proves-this-for-you).

## `mig ha-baseline`

```text
$ mig ha-baseline 1.2.1
wrote migace.yaml
  ha.baseline: 1.2.1
  mig test makes a walk of a rolling upgrade from: 1.2.1

$ mig ha-baseline
HA baseline: 1.2.1
mig test makes a walk of a rolling upgrade from each of these releases:
  1.2.1
```

For a project with `ha.enabled`. The HA baseline is the oldest release from which `mig test` proves a rolling upgrade; see [Zero-downtime changes](/docs/zero-downtime/#mig-ace-proves-this-for-you).

- With a release, the command writes `ha.baseline` into `migace.yaml` and leaves the rest of the file as it is.
- It stops when the release has no file, when its file does not say `ha-relevant: true`, and when the release is older than the baseline of the dumps.
- Without a release it prints the HA baseline and the releases after it, and names a release file that does not say `ha-relevant` yet.
- It proves nothing itself. It says where `mig test` will start a walk, and where not: a release that says `ha-relevant: true` and is older than the HA baseline or on another release line, and every release while the project has no baseline of the dumps.

## `mig ha enable`

```text
$ mig ha enable --name bookshop --relevant 1.2.0,1.2.1,1.3.0 --dry-run
The plan:
  migace.yaml
    name: bookshop
    ha.enabled: true
    ha.baseline: 1.2.0
  releases/1.1.0.yaml
    ha-relevant: false
  …
  The HA baseline is 1.2.0: mig test makes a walk of a rolling upgrade from 1.2.0, 1.2.1 and 1.3.0.
  Tried in a copy of the project: the proof passes, with 3 walks of a rolling upgrade.
Nothing was written.
```

Switches [rolling upgrades](/docs/zero-downtime/) on in a project that has releases already. It takes the steps of the manual, [Switching rolling upgrades on and off](/docs/switching-rolling-upgrades/), where its whole output is shown.

| Option | Meaning |
|---|---|
| `--name <name>` | The name of the setup, which a cluster needs. In a terminal the command asks for it. |
| `--relevant <releases>` | The releases of which instances can still be running, with commas between them, or `none`. Every other release without a status gets `ha-relevant: false`. In a terminal the command asks for every release without a status. |
| `--yes` | Writes the plan without asking. Without a terminal nothing is written without it. |
| `--dry-run` | Shows the plan and writes nothing. |

- It tries its changes in a copy of the project folder and writes only after the plan is shown and agreed to: every file, or none.
- It proposes the oldest relevant release as the HA baseline and, where the proof fails with it, the next one with which the proof passes. The plan names every release that it leaves behind, with the reason.
- After writing it runs `mig test` and ends with what no command can do.
- In a project that has `ha.enabled` already it changes nothing.
- There is no `mig ha disable`. Switching off is a few steps by hand; the manual has them.

## `mig archive`

```text
$ mig archive
```

Moves the snippets that the baseline records as run from `migrations/` into `archive/<year>/`. The migration script leaves them out from then on. In a project with release files, a snippet that no release lists stays where it is, and the report names it. See [Archiving old snippets](/docs/releases-and-branches/#archiving-old-snippets).

| Option | Meaning |
|---|---|
| `--from <baseline>` | The baseline that says which snippets are old, where the project has several. |
| `--dry-run` | Prints the snippets that would be moved, and the signs that the baseline is not at a settled state. Moves nothing. |
| `--accept-unsettled` | Moves the snippets although the baseline is [not at a settled state](/docs/proof-loop/#a-baseline-is-a-settled-state). |

## `mig config`

Prints every setting MIG-Ace will use, and the file or variable it comes from. See [Configuration](/docs/configuration/).

## `mig schemas`

Writes one [JSON Schema](https://json-schema.org) for each kind of file of MIG-Ace into the folder `.migace/schemas/` of the project. Commit the folder. With these files an editor validates and completes a snippet, `migace.yaml` or a release file without a network and without the MIG-Ace extension; see [Editor support](/docs/editor-support/#without-the-extension).

| File | The schema of |
|---|---|
| `migql.schema.json` | a snippet, `*.migql.yaml` |
| `migace.schema.json` | the project file, `migace.yaml` |
| `migace.local.schema.json` | the local file, `migace.local.yaml` |
| `user.schema.json` | the user file |
| `release.schema.json` | a release file |
| `fingerprint.schema.json` | the fingerprint file next to the migration script |
| `migace-runner.schema.json` | `migace-runner.yaml`, the file with which a host names the databases for the runner |

```text
$ mig schemas
wrote .migace/schemas/fingerprint.schema.json
wrote .migace/schemas/migace-runner.schema.json
wrote .migace/schemas/migace.local.schema.json
wrote .migace/schemas/migace.schema.json
wrote .migace/schemas/migql.schema.json
wrote .migace/schemas/release.schema.json
wrote .migace/schemas/user.schema.json
```

The command writes only what is missing or different, and nothing when the files are as they should be.

| Option | Meaning |
|---|---|
| `--check` | Writes nothing. Ends with exit code 1 when a schema is missing or not as this version of MIG-Ace writes it. For a build that wants the committed schemas to be current. |

You rarely call it yourself. `mig make`, `mig release` and `mig compile` put a reference to the schema into the files they write, and write the schemas when the project has none. After an update of MIG-Ace every command reminds you:

```text
warning: the schemas in .migace/schemas/ are of MIG-Ace 0.3.0, and this is MIG-Ace 0.4.0. Write them again: mig schemas
```

## `mig ls`

Starts the language server of MigQL. An editor starts it and talks to it over the standard input and output; you do not type this command. The [VS Code extension](/docs/editor-support/) uses the one of the package that your project has installed, so the editor and the build know the same MigQL. Another editor with support for language servers is configured with:

```text
mig ls --stdio
```

## The runner

The runner is the small Java library `migace-runner`. It is the only piece that reaches the production database. Use it from your application with `MigAce.forSchema(dataSource, "public").migrateIfRequired()`, or as a program:

```text
java -cp migace-runner.jar:<jdbc-driver>.jar org.openbrod.migace.Main \
    --url <jdbc-url> --user <user> [options] <script>
```

The JDBC driver of your database is not part of the runner. The password is read from the variable `MIGACE_PASSWORD`, or asked for.

| Option | Meaning |
|---|---|
| `--schema <schema>` | The schema to migrate. A run never touches another one. |
| `--always` | Sends the script also when the database holds its fingerprint already. Without it, the runner asks first and sends nothing to a database that is up to date. See [Running migrations](/docs/running-migrations/#the-first-check). |
| `--check` | Sends nothing: compares the fingerprint file of the script with the fingerprint that the database holds, as the [check at application start](/docs/running-migrations/#the-check-at-application-start) does. Exit code 1 when they differ. |
| `--packed` | In place of the script file: takes the script and its fingerprint file from the class path, at `META-INF/migace/`, migrates if required and verifies, as an application does at its start. |
| `--param <name>=<value>` | A parameter of the run, such as `lock_timeout=2min` or `extra_schemas=reference`. See [Running migrations](/docs/running-migrations/#limits). |
| `--phase start` or `--phase finish` | Run one phase of an upgrade without downtime. Without the option the script does everything. See [Zero-downtime changes](/docs/zero-downtime/). |
| `--adopt <release>` | Put a database that existed before MIG-Ace under its control. See [New and existing databases](/docs/first-run/). |
| `--maintenance` | Allow snippets marked `requires-downtime`. |

## Settings

The project file `migace.yaml` and the user file in `~/.config/migace` are described on the [Configuration](/docs/configuration/) page.
