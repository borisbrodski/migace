---
type: spec
status: done
milestone: M9.3
---

# M9.3 The Gradle plugin

## Goal

A Gradle build of a Java application proves its migrations and carries the migration script: `./gradlew check` runs `mig test`, and the JAR holds the script and its fingerprint, where the start check of M9.2 finds them.

## Non-goals

- A Maven plugin.
- Generating the DDL from the entity classes. The build of the application writes `schema/`, see question 12.
- Publishing to the Gradle plugin portal. The first versions go to the local staging repository of M9.4.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md): a Gradle plugin in Kotlin, as a Maven artifact. **[decided]**
- [M9.1](m9-1-npm-package.md): the npm package. [M9.2](m9-2-start-check-for-java.md): where the application expects the script.

## Choices of this spec

Each is **[direction]**. Names are provisional.

1. **The plugin id is `org.openbrod.migace`**, the artifact `org.openbrod.migace:migace-gradle-plugin`, written in Kotlin, for Gradle 8.5 and newer and Java 17 and newer for the build.
2. **The plugin runs the npm package.** It installs `migace` in the version of the plugin into a folder of the build and calls `mig`. By default it uses the Node of the computer, found on the `PATH` or given with `migace { nodeHome = … }`. With `migace { downloadNode = true }` it downloads a Node of its own. With `migace { packageManager = "pnpm" }` it installs with pnpm in place of npm. **[decided]**, see [Answers after M7.5](../decisions/answers-after-m7-5.md); the names of the options are provisional.
3. **The project folder of MIG-Ace** is `src/main/migace/` by default: `migace.yaml`, `schema/`, `migrations/`, `baselines/`, `releases/`, `archive/`.

## Acceptance criteria

### Tasks

- **M9.3-AC-01** The plugin adds the tasks `migCompile`, `migTest`, `migMake`, `migBaseline`, `migRelease` and `migConfig`, in the group `migace`. Each calls the command of the same name in the project folder; arguments are given with `--args`, as for `run`.
- **M9.3-AC-02** `check` depends on `migTest`. `processResources` depends on `migCompile` and puts the script and its JSON file into `META-INF/migace/` of the resources.
- **M9.3-AC-03** `migCompile` and `migTest` have their inputs and outputs declared: the project folder without `build/`, and the version of MIG-Ace. A second build without a change does not run them (`UP-TO-DATE`), and they work with the build cache and the configuration cache.
- **M9.3-AC-04** The output of `mig` is shown as it comes. A finding has the form `file:line:column:` with a path that an IDE opens. A failed command fails the task with the exit code in the message.
- **M9.3-AC-05** `migMake` and `migBaseline` are never up to date and never part of `build`. In a build without a console, `migMake` runs with `--batch`.

### Node and the package

- **M9.3-AC-06** The package is installed once per version into `build/migace/tool/` of the root project, from the registry that npm is set to, or from `migace { registry = … }`. An offline build with the package already installed works.
- **M9.3-AC-07** Without Node, with a Node older than 22, or when the package cannot be installed, the task fails with one sentence that says what is missing and how to set it.
- **M9.3-AC-14** `downloadNode = true` downloads the version of Node that the plugin names, or the one of `nodeVersion = …`, for the system and the processor of the build, from `https://nodejs.org/dist` or from `nodeDistUrl = …` for a mirror. The archive is checked against the SHA-256 of the `SHASUMS256.txt` of that version; for the default version the checksums are part of the plugin. It is unpacked once into the Gradle user home and used by every project. A checksum that differs fails the build and leaves nothing unpacked.
- **M9.3-AC-15** A test runs a build with `downloadNode = true` against a small server in the test that serves an archive: a right checksum, a wrong one, and a mirror address. No test downloads from nodejs.org; one job of the nightly run does, on the three systems.
- **M9.3-AC-16** `packageManager` is `npm`, the default, or `pnpm`. With `pnpm`, the plugin uses the pnpm it finds; when there is none, it installs pnpm with npm into the folder of the tool, in the version of `pnpmVersion = …` or the one that the plugin names, and uses that. The package is then installed with pnpm, with its lock respected.
- **M9.3-AC-17** The tests of M9.3-AC-09 run with npm and with pnpm, and with a pnpm that is there and one that is not.
- **M9.3-AC-18** Every download and every install of the plugin goes through one place that honours the offline mode of Gradle: with `--offline` nothing is fetched, and what is missing is named.
- **M9.3-AC-08** `migace { projectDir = … }` names another project folder; `migace { schema = "shop" }` and the other project settings are not repeated in Gradle: they stay in `migace.yaml`.

### Tests and publishing

- **M9.3-AC-09** The plugin is tested with Gradle TestKit on a copy of the bookshop inside a small Java project: a build that passes, a build with a broken snippet that fails at `migTest` with the report, the script in the JAR, and the second build that is up to date. On the oldest and the newest supported Gradle.
- **M9.3-AC-10** The tests run in the workflow on Linux, Windows and macOS, with the npm package built in the same run.
- **M9.3-AC-11** `./gradlew publishToMavenLocal` publishes the plugin with its marker artifact, so that `plugins { id("org.openbrod.migace") version "…" }` resolves from a Maven repository. The version is that of `version.txt`.
- **M9.3-AC-12** Coverage limits and mutation testing (PIT, with its Kotlin support, or the journal says why not) hold for the plugin.
- **M9.3-AC-13** The website has a page for the Gradle plugin; the status page says what is built.

## Open points

- Yarn and Bun as package managers, when somebody asks.
