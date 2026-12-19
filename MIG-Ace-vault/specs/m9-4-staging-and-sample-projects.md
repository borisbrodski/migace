---
type: spec
status: open
milestone: M9.4
---

# M9.4 A staging repository and sample projects

## Goal

Before anything is published, the artifacts of MIG-Ace are deployed to a local staging repository and used by small sample projects exactly as a stranger would use them: by coordinates and version, with nothing of the repository on the class path. The first sample is a Spring Boot application.

After this spec the owner can publish 0.1.0 to npm and Maven Central and try it in a real project.

## Non-goals

- The publishing itself, the accounts and the signing keys. They are the owner's.
- A sample for every framework.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md): deploy to a local staging repository, test with simple test projects such as a Spring Boot project; publish from 0.1.0. **[decided]**
- [M9.1](m9-1-npm-package.md), [M9.2](m9-2-start-check-for-java.md), [M9.3](m9-3-gradle-plugin.md).

## Choices of this spec

Each is **[direction]**.

1. **The staging repository is a folder**, `build/staging/`: a Maven repository as files (`maven/`) and the npm package as a file (`npm/`). No server is started; Gradle reads a file repository, and npm installs a file. No test needs Docker.
2. **The samples are in `samples/`**, each a project of its own with its own Gradle wrapper and settings. They are no part of the build of MIG-Ace and name MIG-Ace only by coordinates and a version that the test gives them.
3. **The samples use the bookshop.** No name of a real project.
4. **A real PostgreSQL where it matters.** The samples start their database from the PostgreSQL that is installed, as `npm run test:server` does.

## Acceptance criteria

### Staging

- **M9.4-AC-01** `npm run stage` builds every artifact and fills `build/staging/`: the npm package, `migace-check`, `migace-runner` and the Gradle plugin with its marker, each with sources, Javadoc, POM and checksums.
- **M9.4-AC-02** A check lists what a public release needs and the staging lacks, such as signatures; the list is printed, and the journal has it.

### The Spring Boot sample

- **M9.4-AC-03** `samples/spring-boot-bookshop/` is a Spring Boot application with JPA entities of the bookshop, built with Gradle and the plugin of M9.3. Its MIG-Ace project is in `src/main/migace/`. Hibernate writes the DDL of the entities into `schema/101-generated.sql` in a task of the sample; the committed file is compared with what Hibernate writes, so the sample shows the answer to "the schema is exactly what Hibernate expects".
- **M9.4-AC-04** `./gradlew build` of the sample, with the staging repository as its only source of MIG-Ace, runs `mig test` and puts the script into the JAR.
- **M9.4-AC-05** The application calls `migrateAndVerify()` at its start. A test starts the JAR against an empty database of a real PostgreSQL: the database is installed and the application answers a request that reads a book.
- **M9.4-AC-06** The upgrade: the test starts the JAR of a first state of the sample, stops it, then starts the JAR of a second state, which has one more entity field and the snippet that `mig make` wrote for it. The second start migrates, and rows written by the first state are still there.
- **M9.4-AC-07** The refusal: with `verify()` in place of `migrateAndVerify()`, the JAR of the second state does not start on the database of the first, and the log has the sentence of `SchemaOutOfDateException`.
- **M9.4-AC-08** Hibernate's own check agrees: the sample runs with `hibernate.hbm2ddl.auto=validate` against the migrated database and starts.

### A plain sample

- **M9.4-AC-09** `samples/plain-java/` has no framework: a `main` method, the PostgreSQL driver, `migace-check`, and the runner as a command in a script. It shows the use without Gradle: `npx mig compile`, then `java -jar migace-runner.jar`. A test runs it.

### The workflow and the release list

- **M9.4-AC-10** A job of the workflow stages and runs the samples on Linux; on Windows and macOS at least the Spring Boot build with `mig test` runs. The job is no part of the fast or the slow stage; it runs on a push to `candidate` and at night.
- **M9.4-AC-11** [Stable state and release](../engineering/stable-state-and-release.md) gets the steps of a release of MIG-Ace itself: the version in `version.txt`, staging, the samples, then publishing to npm and to Maven Central by the owner, then the tag. The journal says what the owner has to set up once: the npm name, the Maven namespace `org.openbrod`, a signing key.
- **M9.4-AC-12** The website has a page "With Spring Boot" made from the sample; the code on the page is taken from the sample by a test, so the two cannot differ.
