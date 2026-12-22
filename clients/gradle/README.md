# clients/gradle

The Gradle plugin of MIG-Ace, `org.openbrod.migace`: the commands of `mig` as tasks of a build. `check` proves the migrations, and the JAR of the application carries the migration script with its fingerprint file in `META-INF/migace/`.

How to use it is on the website page [The Gradle plugin](../../website/src/pages/docs/gradle-plugin.md).

- Written in Kotlin, for Gradle 8.5 and newer, compiled for Java 17. No dependency besides Gradle itself.
- The artifact is `org.openbrod.migace:migace-gradle-plugin`. Its version is that of `version.txt`; between two releases it is a snapshot.
- The plugin has no logic of MIG-Ace. It installs the npm package `migace` in its own version and runs its commands.
- The names of the tasks and of the settings are provisional.

## How it is built

| File | What it is |
|---|---|
| `MigAcePlugin.kt` | The extension `migace`, the tasks, and their place in the build: `check` and `processResources`. |
| `MigTask.kt` | The tasks. `MigCompile` and `MigTest` declare their inputs and outputs; the others run every time. |
| `MigAceToolService.kt` | One tool for a whole build, as a build service: the Node is looked for once, and the package is installed once. |
| `Tool.kt` | Finding the Node, downloading one with its checksum, installing the package with npm or pnpm. Every download and every install is here, and honours the offline mode. It reaches the computer only through `Programs` and `Downloads`, which the unit tests play. |
| `SystemPrograms.kt` | The real `Programs` and `Downloads`. |
| `Node.kt` | The version of Node that is needed, the names of its archives, and the checksums of the version that the plugin names (`node-checksums.txt`). |
| `Findings.kt`, `Arguments.kt` | The whole path in a finding, and the arguments behind `--args`. |

## Commands

From this folder, with a JDK 17 or newer:

```sh
./gradlew test             # the unit tests: no Node, no network
./gradlew functionalTest   # builds of a small Java project with Gradle TestKit; needs dist/migace-<version>.tgz and the npm registry
./gradlew check            # both, and the coverage limits of the unit tests
./gradlew pitest           # mutation testing of the unit tests; fails below its threshold
./gradlew downloadTest     # the one test that downloads a Node from nodejs.org; a job of the nightly run starts it
./gradlew publishToMavenLocal
```

From the root of the repository, `npm run test:gradle` builds the npm package and runs `check` here.

## The tests

- **Unit tests.** `ToolTest` plays the programs and the downloads of a computer and checks what the plugin starts, in which order, and what it says when something is missing. `TaskTest` and `PluginTest` use a test project of Gradle and a played tool.
- **Functional tests** (tag `functional`). `Shop` is a small Java project with a copy of the bookshop in `src/main/migace/`. The tests build it with Gradle TestKit on the oldest and the newest supported Gradle: with npm, with pnpm that is there and that is not, with a Node that the plugin downloads from a server in the test, offline, and with the plugin taken from a Maven repository by its id.
- A new version of Node as the default needs its six lines of `SHASUMS256.txt` in `node-checksums.txt`. The nightly job fails when they do not match what nodejs.org serves.
- The supported Gradle versions of the tests are named once, in `build.gradle.kts`.
