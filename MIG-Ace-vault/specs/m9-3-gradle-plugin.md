---
type: spec
status: open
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
2. **The plugin runs the npm package.** It installs `migace` in the version of the plugin into a folder of the build, with the `npm` it finds, and calls `mig`. Node is found on the `PATH`, or given with `migace { nodeHome = … }`. The plugin downloads no Node by itself in this version; see the open points.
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
- **M9.3-AC-08** `migace { projectDir = … }` names another project folder; `migace { schema = "shop" }` and the other project settings are not repeated in Gradle: they stay in `migace.yaml`.

### Tests and publishing

- **M9.3-AC-09** The plugin is tested with Gradle TestKit on a copy of the bookshop inside a small Java project: a build that passes, a build with a broken snippet that fails at `migTest` with the report, the script in the JAR, and the second build that is up to date. On the oldest and the newest supported Gradle.
- **M9.3-AC-10** The tests run in the workflow on Linux, Windows and macOS, with the npm package built in the same run.
- **M9.3-AC-11** `./gradlew publishToMavenLocal` publishes the plugin with its marker artifact, so that `plugins { id("org.openbrod.migace") version "…" }` resolves from a Maven repository. The version is that of `version.txt`.
- **M9.3-AC-12** Coverage limits and mutation testing (PIT, with its Kotlin support, or the journal says why not) hold for the plugin.
- **M9.3-AC-13** The website has a page for the Gradle plugin; the status page says what is built.

## Open points

- Question 99: may the plugin require Node on the build computer, or must it download Node itself?
