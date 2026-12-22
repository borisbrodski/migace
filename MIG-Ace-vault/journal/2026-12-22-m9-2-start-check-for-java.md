---
type: journal
date: 2026-12-22
milestones: [M9.2]
---

# M9.2 The start check for Java applications

The spec [M9.2](../specs/m9-2-start-check-for-java.md) is built, after the answers to question 101 came on 22 December. It was built after [M9.3](2026-12-22-m9-3-gradle-plugin.md), which puts the script and its fingerprint file where the check expects them.

## Where the code is

| Part | Place |
|---|---|
| The state of the last run in the meta table | `RUN_STATE`, `migace_start_try` and `migace_finish` in `databases/postgresql/src/script.ts` |
| The question of a launcher, which gives no fingerprint after a run that is not done | `storedFingerprint` in the same file |
| The fingerprint file in format 2, with `ledger-prefix` | `fingerprintFile` in `cli/src/compile-command.ts`; `clients/contract/fingerprint-file.schema.json` |
| The start check | `clients/java/src/startCheck/java/org/openbrod/migace/`: `MigAceCheck`, `SchemaOutOfDateException`, `SchemaCheckException`, `FingerprintFile` |
| Migrating at the start | `MigAce.forSchema` and `StartMigration` in `clients/java/src/main/java/org/openbrod/migace/` |
| The options `--check` and `--packed` of the program | `Main` |
| The two artifacts and their publication | `clients/java/build.gradle` |
| Tests | `MigAceCheckTest`, `StartMigrationTest`, `ArtifactsTest`, `ContractTest`, `MainTest`; `migql/test/script/last-run.test.ts`, `last-run-outside-a-part.test.ts`; `migql/test/server/java-runner.test.ts` |

## How it works

- **The state of a run.** The script writes it into the meta table under the key `run`: `running` when the run starts, `running: <snippet>, part <part>` when a try of a part starts, and at its end `done` or `failed: <snippet>, part <part>`. A failure outside a part, such as a ledger that has parts which the script does not know, is `failed` alone. A failed view or function is `failed: objects, part function f()`. A run that ended in the middle stays `running`, with the part that started last. The format of the ledger stays 4: the key is one more row, and a ledger without it is judged by its fingerprint alone.
- **The value is one text.** The check takes the state from its start and shows the rest as it is. It does not take the snippet and the part apart, so a name with a space in it, such as the file of an install or `function f()`, needs no rule.
- **The fingerprint file** has a fourth key, `ledger-prefix`, and the format 2. The form before is refused by both runners; nothing was released with it.
- **The check** reads the fingerprint file from the class path, at `META-INF/migace/migration-script-pg.json`, from the class loader of the thread first, which sees the application in an application server. It sends one statement: `select key, value from "<schema>"."<prefix>meta" where key in ('fingerprint', 'run')`. The schema is quoted as a name, and the prefix must be small letters, digits and `_`, so neither can change the statement. Without a schema the table name stands alone, and the connection finds it through its search path.
- **A connection with a transaction open** gets a savepoint before the select, and the check goes back to it when the select fails. Otherwise a schema without a ledger would leave the transaction of the caller unusable.
- **Migrating at the start** reads the script and the file, sends the script as the launcher does, with its first check, and then verifies on the same connection.
- **Two artifacts from one build.** The classes of the check are a source set of their own, compiled without the runner, so that they cannot use it. The JAR of the check has 8.6 kB. The JAR of the runner holds both and still depends on nothing. Both give Gradle the capability `org.openbrod.migace:migace-check`, so a Gradle build with both on one class path fails. A Maven build has no such rule.

## What differs from the spec, and what was added

- **A failed last run and the first check.** After the same script ran without a failure and then failed, the meta table holds the fingerprint of the script and the state `failed`. The launcher would have sent nothing, and the check would have refused the start for ever. The query behind `-- @migace stored-fingerprint` now gives no value when the state is not `done`, so the script is sent again. The spec does not name this.
- **`--check` and `--packed`** are options of the program that the spec does not name. `--check` is the start check for a pipeline. `--packed` is `migrateIfRequired()` from the command line, with the application on the class path; the test on a real server with two applications at the same time needs an entry that it can start twice.
- **A prefix of the ledger with a capital letter** passed the check of the setting and then stopped `mig compile` with an error of MIG-Ace itself. The database keeps a name without quotes in small letters, so such a prefix names tables that a reader would not find. The setting now takes small letters only.
- **The name of the snippet and the part of a run that has not ended** is the part whose try started last. A part that the script has not started yet is not known to the meta table.
- **Names.** `forSchema(dataSource)` without a schema, `resource(…)`, `fingerprintFile(…)` and `script(…)` are provisional, as the spec says of all names.

## Tests

- **Java.** 144 tests. The start check and the migration at the start run against the scripted database of the runner's tests. The cases of the client contract that give a fingerprint file, 13 of them, are also played through `migrateIfRequired()`: it sends what the launcher sends, and after a run without a failure its one select.
- **The artifacts.** A test looks into the JARs that the build made and into the repository folder that it published to: the size and the classes of the check JAR, Java 11 as the class version, the module names, sources, Javadoc, the POM with licence, description and address, and the capability in the module file of the runner.
- **On a real server** (`npm run test:server`, PostgreSQL 15 or newer): the check with a role that has `usage` on the schema and `select` on the meta table only; the messages for a schema without a ledger, for a ledger without a fingerprint and after a failed run; the packed script; and two programs that start at the same time. This computer has PostgreSQL 14 only, which the tests refuse, so these four tests ran in the workflow first. Three passed there at once, among them the role with the two rights and the two programs at the same time. The fourth failed on one expectation of the test: the driver of the database puts `ERROR:` in front of the message of the script.
- **Coverage** of the Java runner with the new classes: lines 96.5 %, branches 95.2 %, above the limits of 95 % and 94 %.
- **Mutation testing, Java:** 98 %, 216 of 221. Three of the five that are left are in the lines that start the program, two change nothing that can be seen. Two branches that changed nothing were removed from the code.
- **Deliberate breaks** of the TypeScript side, `tools/break-series/breaks/m9-2-start-check.json`: 14 breaks, 12 noticed at first, 14 after two tests. The two were: a second run that stayed `done` while it ran, and a failure outside a part in a session that had never run a script, where the setting with the place of a failure did not exist yet.

## What changed for files that are committed

The script changed, so the fingerprint of the bookshop changed: the committed script of the tests, the expected file of the acceptance test, the value in `tools/fingerprint/`, the release files of the bookshop and the examples of the website were written again. The baseline of the bookshop is as before: `tools/bookshop-baseline/make.mjs` removes the row of the state, as it removes the fingerprint, because a shop of 1.0.0 never ran a script.
