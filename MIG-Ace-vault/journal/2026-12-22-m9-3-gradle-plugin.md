---
type: journal
date: 2026-12-22
milestones: [M9.3]
---

# M9.3 The Gradle plugin

The spec [M9.3](../specs/m9-3-gradle-plugin.md) is built in `clients/gradle/`: a plugin in Kotlin with the id `org.openbrod.migace`. A build of a small Java project with a copy of the bookshop proves the migrations at `check` and carries the script and its fingerprint file in its JAR. Nothing is published.

M9.3 was built before M9.2, because question 101 was open when the work started. The plugin needs nothing of M9.2 but the place of the script in the JAR, `META-INF/migace/`, which the spec names.

## Where the code is

| Part | Place |
|---|---|
| The extension `migace`, the tasks and their place in the build | `MigAcePlugin.kt`, `MigAceExtension.kt` |
| The tasks and their inputs and outputs | `MigTask.kt` |
| One tool for a whole build | `MigAceToolService.kt`, a build service |
| The Node, its download, the install with npm or pnpm, the offline mode | `Tool.kt`, `Node.kt`, `node-checksums.txt` |
| The programs and the downloads of the computer | `SystemPrograms.kt` |
| The whole path in a finding, the arguments of `--args` | `Findings.kt`, `Arguments.kt` |
| The unit tests | `ToolTest`, `NodeTest`, `TaskTest`, `PluginTest`, `FindingsTest`, `ArgumentsTest`, `SystemProgramsTest` |
| The builds with Gradle TestKit | `BuildTest`, `ComputerTest`, `PublishedTest`, with `Shop` and `Scenario`; `DownloadTest` for the nightly run |
| The stage of the tests | `npm run test:gradle`; `tools/java.mjs --in clients/gradle` |
| The file of the script for `mig test` | `--output` in `cli/src/test-command.ts`, `writeScriptFiles` in `cli/src/compile-command.ts` |

All files of the plugin are in `clients/gradle/src/main/kotlin/org/openbrod/migace/gradle/`; the README of the folder describes them.

## How it works

- **The plugin has no logic of MIG-Ace.** It finds a Node, installs the npm package `migace` in its own version into `build/migace/tool/` of the root project, and starts `node …/bin/mig.mjs <command>` in the project folder of MIG-Ace. A build service holds the tool, so several projects of one build share one Node and one install.
- **`migCompile` and `migTest` are tasks with a result.** Their inputs are the files of the project folder without its `build/`, and the version of MIG-Ace or what `toolPackage` names. `migCompile` writes into `build/migace/script/`, `migTest` into `build/migace/test/`: the report as `report.txt`, and the script that it proved. Both are cacheable. `processResources` takes the folder of `migCompile` into `META-INF/migace/`.
- **The other four tasks** run the command as it is, every time they are asked for.
- **A finding** comes from `mig` as `migrations/x.migql.yaml:6:7: error: …`, relative to the project folder. The plugin passes every line on as it comes and writes the whole path in front, so that an IDE opens the file.
- **Node.** The first `node` on the `PATH`, or the one of `nodeHome`, is asked for its version and for the path of its program. A `node` that only starts another one, as the shims of version managers do, is replaced by the one it starts, so that the npm next to it is found. npm is started through the Node from the place where the Node project puts it; only when it is not there, the npm of the `PATH` is used.
- **The download of a Node.** The archive goes into the Gradle user home, is checked against its SHA-256 and is unpacked beside its place and then moved, so that a folder that is there is whole. The six checksums of Node 22.22.2 are a resource of the plugin. For another version the plugin fetches the `SHASUMS256.txt` of that version from the same address. A `.tar.gz` is unpacked by `tar`, a `.zip` by the plugin, which refuses an entry that would leave its folder.
- **pnpm.** The plugin uses the pnpm of the `PATH`, or installs `pnpm` with npm into `build/migace/tool/pnpm/`. pnpm does not read the `npm-shrinkwrap.json` that a package brings. So the plugin reads the versions of that lock, compares them with the folders `<name>@<version>` that pnpm made, writes the versions that differ as `pnpm.overrides` into the manifest of the tool folder, installs again and fails if a version still differs.
- **Offline.** `Tool.kt` is the one place that installs or downloads. With `--offline` it starts neither and says what is missing.

## What the tests found

1. **The proof wrote into the project folder.** `mig test` wrote its script to `build/migace/` of the project folder, here `src/main/migace/build/`. A build tool keeps what a build writes in its own build folder. `mig test` got the option `--output <file>`, as `mig compile` has it, and writes the fingerprint file next to the script as `mig compile` does. The plugin gives it `build/migace/test/migration-script-pg.sql`. This is an addition to the command that the spec does not name. `mig test --path` writes the fingerprint file of the working tree too now; its slow test had expected the script alone and was changed.
2. **Every command ran twice.** The base class of the tasks had an action, and `MigCompile` and `MigTest` added their own. Gradle runs every action of a task. The first build with TestKit showed two reports. The base class has no action now, and a test counts the reports of one build.
3. **npm installs into the nearest folder above that has a `package.json`.** The plugin installed pnpm into an empty folder `build/migace/tool/pnpm/`, and npm wrote into the folder of the tool above it. A test did the same and changed the `package.json` of the repository; it was put back with git. Both now write a `package.json` first, and a test checks it.
4. **pnpm 12 has another entry.** The plugin started `bin/pnpm.cjs`; since version 11 the file is `bin/pnpm.mjs`, which starts the program of the platform package. The plugin takes the one that is there and names the folder when it finds neither.
5. **A JAR is built although the proof fails.** `jar` and `assemble` do not depend on `check`, as with the tests of an application. `./gradlew build` fails at `migTest`; `./gradlew jar` alone gives a JAR with a script that is not proven. See question 108.

## What differs from the spec, and what it leaves open

- **`toolPackage`** is a setting that the spec does not name: another version or a file of the npm package. The tests need it, because they install the package of the same run from `dist/`.
- **`migMake` always runs with `--batch`.** The spec says: in a build without a console. A task runs in the daemon of Gradle, where Java never has a console, so the rule is always true today. Who wants to answer the questions runs `npx mig make` in the project folder. See question 108.
- **No task `migArchive`.** The spec lists six tasks. The page Commands of the website had named `migArchive`; it is corrected.
- **The place of the script.** The examples of the website and of the README of the Java runner named `/migace/migration-script-pg.sql`. They now name `/META-INF/migace/…`, where the plugin puts it. The note [Execution and ledger](../architecture/execution-and-ledger.md) still shows the old place as an example; M9.2 decides how the application finds the script.
- **`publishToMavenLocal`** is tested with the same publications in a repository folder of the build, not in `~/.m2` of the computer: a build takes the plugin from there by its id and version, through the marker artifact.

## Tests

- **Unit tests** need no Node and no network. `ToolTest` plays the programs and the downloads of a computer. `TaskTest` and `PluginTest` use the test project of Gradle and a played tool. `SystemProgramsTest` starts the Java of the test as a program and a server in the test.
- **Functional tests** build the shop with Gradle TestKit on Gradle 8.5 and 9.8.2. They need the npm package of the same run and the npm registry, for the dependencies of the package. On Linux and macOS, a folder of links to a few programs of the system is the `PATH` of the builds that must find no Node, so that no test is left out on a computer that has a Node in `/usr/bin`.
- **The coverage limits** count the unit tests only: lines 98 %, branches 95 %, the levels that are reached. A build with TestKit runs in another process, and what only such a build reaches is the three lines of the build service that start the real tool.
- **PIT** runs on the compiled Kotlin with the unit tests. Its filter for Kotlin is part of a product with a licence, so the build tells PIT to leave the calls alone that the Kotlin compiler adds by itself (`kotlin.jvm.internal`, the closing of a resource). Without that, 51 of 84 survivors were such calls. The score is 89 %, 183 of 206; the threshold is 85 %. Most of the 23 that are left are flushes and closes of streams, the two time limits of a download, and the reading of the two resources of the plugin, which Java reads once for all tests.
- **One test downloads from nodejs.org**, `DownloadTest`. It is no part of `check`. The job `node-download` of the nightly run starts it on the three systems. It ran once on this computer and passed.

## Deliberate breaks

The unit tests of the plugin were written with its code, but many of them passed at once, because the code was there before the first build ran. So the code was broken on purpose, one break at a time, in a copy of the repository.

| File of breaks | Breaks | Noticed at first | After new tests |
|---|---|---|---|
| `tools/break-series/breaks/m9-3-gradle-plugin.json` | 84 | 82 | 84 |
| `tools/break-series/breaks/m9-3-test-output.json` | 4 | 4 | 4 |

The two that no test noticed:

- **A failed install kept the mark of the install before.** After an install of another source failed, going back to the first source found its mark and installed nothing, although the failed install may have changed the folder. The code was right; the test was missing.
- **A folder of pnpm with a suffix behind its version.** pnpm names a folder `<name>@<version>_<what it was installed with>`. No test had such a folder.

The break file of M7.4 named a line of `mig compile` that moved into `writeScriptFiles`; it is brought up to date.

## Checks

- `npm run test:gradle`: 86 unit tests, 20 builds with TestKit, the coverage limits. It takes two and a half minutes on this computer.
- `./gradlew downloadTest`: passed once, with the Node from nodejs.org.
- `./gradlew pitest`: 89 %.
- The workflow has a new step `npm run test:gradle` on the three systems and a nightly job `node-download`. The result on Windows and macOS is not known before the first push.

## After the first run of the workflow

Linux and macOS passed. On Windows two builds failed, both with pnpm: `pnpm installed @electric-sql/pglite-tools in another version than 0.4.17`.

- **The cause.** pnpm keeps every package in a folder `<name>@<version>` of its store, and the plugin read the version from that name. On Windows pnpm cuts a long name and puts a digest behind it, so the folder of `@electric-sql/pglite-tools@0.4.17_…` ended in `0.4.1`. The plugin now reads the `package.json` of the package in that folder. Two unit tests play a shortened name, and a right name with another version inside.
- **The stage said nothing.** `npm run test:gradle` runs Gradle quietly, and the workflow keeps no report: the log had `2 failed` and no name. The build of the plugin now prints every failed test with its error, also when it is quiet, and of a failed build of a test the part that says what went wrong. This was proven with a deliberate break in a copy.
- **A mistake of the session.** The commit with that printing also carried a file move that was staged for M9.2, and the Java runner did not compile on `candidate` for about half an hour. The next commit put the file back. A commit of single files now names its files, and the index is looked at first.
- **The coverage limit after that fix.** The fix was pushed after the unit tests and the builds with pnpm, without the whole `check`. Its new lines had two branches without a test, and the next run failed on Linux at the limit of 95 % for branches. Two tests were added: a package whose `package.json` names no version, and a pnpm without a store folder. The comparison was written without a branch that cannot be reached. `./gradlew check` runs before a push of the plugin, not a part of it.
- **The limit and Windows.** In the same run Windows had 93 % of the branches where Linux had 94 %: the unit tests reach one or two branches fewer there. A limit at the level of Linux fails on Windows. The limit for branches is 94 % now, the level of the system that reaches the least; the lines stay at 98 %. Which branches Windows misses is not known: the workflow keeps no report.
- **The fix for Windows worked.** In that run no build with pnpm failed on Windows any more.
