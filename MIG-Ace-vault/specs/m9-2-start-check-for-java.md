---
type: spec
status: open
milestone: M9.2
---

# M9.2 The start check for Java applications

## Goal

A Java application calls one method at its start. The method compares the fingerprint that the application was built with to the fingerprint in the database, and the application refuses to start when they differ. Optionally the same call runs the migration script first.

It is a small Maven artifact without dependencies, usable in Spring Boot, Jakarta EE and plain Java.

## Non-goals

- A Spring Boot starter with auto-configuration, and a CDI extension. A few lines of the application call the method; M9.4 shows them.
- Compatible fingerprints for older versions of the application during an upgrade. They come with the phases.
- Other languages.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md): a small Maven artifact in Java. **[decided]**
- [M7.4](m7-4-fingerprint-of-the-script.md): the JSON file. [M7.6](m7-6-fingerprint-in-the-run-and-the-launcher.md): the check of the launcher and its contract.
- [M4.3](m4-3-client-contract-and-java-runner.md): the Java runner, `org.openbrod.migace`.
- [Execution and ledger](../architecture/execution-and-ledger.md): the application needs `usage` on the schema and `select` on the meta table only.

## Choices of this spec

Each is **[direction]**.

1. **Two artifacts, one build.** `org.openbrod.migace:migace-check` is the start check: a few classes, Java 11, no dependency. `org.openbrod.migace:migace-runner` is the runner of today and depends on the check. An application that only checks takes the small one.
2. **The script and its JSON file are resources of the application**, at `META-INF/migace/`, put there by the Gradle plugin of M9.3. The check finds them on the class path; a path can be given instead.
3. **The check reads JSON without a library**: the file has three keys of a fixed form.

## Acceptance criteria

### The check

- **M9.2-AC-01** `MigAceCheck.forSchema(dataSource, "public").verify()` reads the JSON file from the class path, reads the fingerprint of the meta table of the schema, and returns when they are equal. Otherwise it throws `SchemaOutOfDateException`, whose message has both fingerprints, the schema, and the sentence: run the migration script of this build first.
- **M9.2-AC-02** It also throws, each with a message of its own: when the schema has no ledger; when the last run failed or is unfinished, with the name of the failed part; when the JSON file is missing or has another form; when the database cannot be read.
- **M9.2-AC-03** The check sends one statement that reads, in the schema it was given, with the prefix of the script. It takes no lock and changes nothing. A test runs it with a role that has only `usage` on the schema and `select` on the meta table.
- **M9.2-AC-04** A `Connection` can be given in place of a `DataSource`; the check does not close it and leaves its settings as they were.
- **M9.2-AC-05** `verify()` logs through `System.Logger`: one line when the schema is up to date, with the fingerprint.
- **M9.2-AC-06** The artifact has no dependency, works on Java 11 and newer, and its JAR is at most 50 kB. It has a module name.

### Migrating at the start

- **M9.2-AC-07** With `migace-runner` on the class path, `MigAce.forSchema(dataSource, "public").migrateAndVerify()` does the check of the launcher (M7.6), sends the script when the fingerprints differ, and then verifies. A failed part is thrown as `MigrationFailedException`, as today.
- **M9.2-AC-08** Two applications that start at the same time: one runs the script, the other waits at the lock of the script and then finds the database up to date. A test on a real server shows it.

### The contract and the build

- **M9.2-AC-09** The cases of the client contract for the check of the launcher are played by the start check too.
- **M9.2-AC-10** `./gradlew publishToMavenLocal` publishes both artifacts with sources, Javadoc and a POM that has the licence, the description and the address of the repository. The version is that of `version.txt`.
- **M9.2-AC-11** Coverage and mutation testing hold for the new classes with the limits of the runner.
- **M9.2-AC-12** The page Running migrations shows the call; the status page says what is built.
