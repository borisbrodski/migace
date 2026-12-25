---
layout: ../../layouts/Doc.astro
title: The Gradle plugin
description: The mig commands as tasks of a Gradle build - check proves the migrations, and the JAR carries the migration script.
lead: With the plugin, your normal build proves the migrations and puts the migration script into your JAR. You install nothing by hand except Node.
audience: developer
---

## Add it to the build

```kotlin
// build.gradle.kts
plugins {
    java
    id("org.openbrod.migace") version "0.1.0"
}
```

The plugin works with Gradle 8.5 and newer, on Java 17 and newer. It needs Node 22 or newer on the computer of the build, or [downloads one](#node).

The MIG-Ace project lives in `src/main/migace/`: `migace.yaml`, `schema/`, `migrations/`, `baselines/` and `releases/`. Everything that describes the project stays in [`migace.yaml`](/docs/configuration/). The build file names only what belongs to the build.

## What a build does

| When you run | What happens |
|---|---|
| `./gradlew check` or `./gradlew build` | `migTest` runs the [proof loop](/docs/proof-loop/). A migration that is not proven fails the build. |
| `./gradlew jar`, `./gradlew build` | `migCompile` writes the migration script, and the script goes into the JAR as `META-INF/migace/migration-script-pg.sql`, with `migration-script-pg.json`, the file with its [fingerprint](/docs/desired-schema/#the-fingerprint). |

Both tasks know their inputs: the files of `src/main/migace/` and the version of MIG-Ace. A second build without a change does not run them again, and both work with the build cache and the configuration cache of Gradle.

```text
$ ./gradlew build

> Task :migTest
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 8 snippets, 12 parts                   ok
…
Proven with 1 baseline.

BUILD SUCCESSFUL
```

The report is also kept in `build/migace/test/report.txt`.

## The tasks

Every task is in the group `migace`. Arguments of a command go behind `--args`, as for the task `run`.

| Task | Command | When it runs |
|---|---|---|
| `migTest` | [`mig test`](/docs/commands/#mig-test) | With `check`, when something changed |
| `migCompile` | [`mig compile`](/docs/commands/#mig-compile) | Before the resources are packed, when something changed |
| `migMake` | [`mig make`](/docs/commands/#mig-make) | Only when you ask for it |
| `migBaseline` | [`mig baseline`](/docs/commands/#mig-baseline) | Only when you ask for it |
| `migRelease` | [`mig release`](/docs/commands/#mig-release) | Only when you ask for it |
| `migConfig` | [`mig config`](/docs/commands/#mig-config) | Only when you ask for it |

```text
$ ./gradlew migRelease --args="1.3.0 --dry-run"
$ ./gradlew migTest --args="--from 1.0.0"
```

A build cannot answer questions. In a build without a console, `migMake` runs with `--batch` and writes a `todo` where it would have asked. To answer the questions yourself, run `npx mig make` in `src/main/migace/`.

A finding is shown with the whole path of its file, so that your IDE opens it with a click:

```text
/home/you/shop/src/main/migace/migrations/20260907-1000-customer-email.migql.yaml:6:7: error: a todo is left: Decide
```

## One archive for the people who run the database

Not every installation starts its migration from the application. Where a person upgrades the database from a shell, hand them one archive:

```text
$ ./gradlew migRunnerZip migRunnerTar
```

| Task | Writes |
|---|---|
| `migRunnerZip` | `build/distributions/<project>-migace-runner-<version>.zip` |
| `migRunnerTar` | the same as `.tar.gz`, which keeps the right to run the start script |

The archive is the download of the runner, with the proven migration script of this build in it, its fingerprint file and its status query. Both tasks run `migTest` first. The runner comes from the repositories of your build, by the coordinates `org.openbrod.migace:migace-runner`, in the version of the plugin; it needs a Java 11 or newer on the computer of the person who runs it, and nothing else.

What they do with it: [Upgrading from a command line](/docs/host/command-line/).

## Settings

All of them are optional.

```kotlin
migace {
    projectDir = layout.projectDirectory.dir("database")   // default: src/main/migace
    nodeHome = file("/opt/node-22")                         // default: the first Node on the PATH
    registry = "https://npm.example.org/"                   // default: the registry that npm is set to
    packageManager = "pnpm"                                 // default: "npm"
}
```

| Setting | What it does |
|---|---|
| `projectDir` | The folder of the MIG-Ace project. |
| `nodeHome` | The folder of the Node to use, as the Node project unpacks it. |
| `downloadNode`, `nodeVersion`, `nodeDistUrl`, `nodeChecksum` | See [Node](#node). |
| `registry` | The npm registry from which MIG-Ace is installed. |
| `packageManager`, `pnpmVersion` | See [pnpm](#pnpm). |
| `toolPackage` | Another version or a file of the npm package, in place of the version of the plugin. For tests of MIG-Ace itself. |

## Node

The commands of MIG-Ace are an [npm package](/docs/getting-started/#without-gradle-the-npm-package). The plugin installs it once, in its own version, into `build/migace/tool/` of the root project, and every project of the build uses it. The install runs no script of any package.

By default the plugin uses the Node of the computer: the first on the `PATH`, or the one of `nodeHome`. Without a Node, or with one older than 22, the task fails with one sentence that says what is missing and how to set it.

A build can also bring its own Node:

```kotlin
migace {
    downloadNode = true
    nodeVersion = "22.22.2"                              // default: the version that the plugin names
    nodeDistUrl = "https://mirror.example.org/node"      // default: https://nodejs.org/dist
    nodeChecksum = "978978a635eef872fa68beae09f0aad0bbbae6757e444da80b570964a97e62a3"   // default: none
}
```

- The plugin downloads the archive for the system and the processor of the build.
- It checks the archive against its SHA-256 before it unpacks anything. For the version that the plugin names, the checksums are part of the plugin. For another version, they come from the `SHASUMS256.txt` of that version.
- With `nodeChecksum` the archive must have this SHA-256, whatever the version and the address; then no list is fetched. The archive is the one of the system the build runs on, so a build for several systems sets it per system.
- A mirror together with another version than the one that the plugin names needs `nodeChecksum`. Without it the build stops before any download: the list of checksums would come from the same place as the archive, and would prove nothing.
- A checksum that differs fails the build, and nothing is unpacked.
- The Node is unpacked once into the Gradle user home and used by every project.

## pnpm

With `packageManager = "pnpm"` the plugin installs MIG-Ace with pnpm. It uses the pnpm of the `PATH`. When there is none, it installs pnpm with npm into the folder of the tool, in the version of `pnpmVersion` or the one that the plugin names, and uses that.

MIG-Ace comes with exact versions of its dependencies. pnpm does not read the lock that a package brings, so the plugin compares what pnpm installed with that lock, pins the versions where they differ, and fails the build if a version still differs.

## Offline

Every download and every install of the plugin honours `--offline`. With `--offline` nothing is fetched, and a build with the package installed works as always. When something is missing, the task names it:

```text
Gradle is offline, and the npm package migace@0.1.0 is not installed in /home/you/shop/build/migace/tool yet. Run the build once without --offline.
```
