---
type: journal
date: 2026-12-22
milestones: [M9.4]
---

# M9.4 A staging repository and sample projects

The spec [M9.4](../specs/m9-4-staging-and-sample-projects.md) is built: `npm run stage` fills a staging folder with every artifact, and two sample projects in `samples/` use them from there by coordinates and version. Nothing is published.

## Where the code is

| Part | Place |
|---|---|
| The staging: what it must hold, and what a public release lacks | `tools/stage/stage.mjs`, tests next to it; the command is `tools/stage.mjs`, `npm run stage` |
| The staging repository of the two Gradle builds | the repository `staging` in `clients/java/build.gradle` and `clients/gradle/build.gradle.kts` |
| The Spring Boot sample | `samples/spring-boot-bookshop/` |
| The files of its first state | `samples/spring-boot-bookshop/first-state/` |
| The plain Java sample | `samples/plain-java/` |
| The tests of the samples | `tests/samples/`, `npm run test:samples` |
| The page of the website and the test that compares it with the sample | `website/src/pages/docs/spring-boot.md`, `tools/samples/samples.test.ts` |
| The job of the workflow | `samples` in `.github/workflows/build.yml` |

## The staging folder

`npm run stage` builds the npm package, publishes the Maven artifacts of `clients/java` and `clients/gradle` into `build/staging/maven/`, copies the package to `build/staging/npm/`, and fails when a file is missing. It holds 116 files: the package, and for `migace-check`, `migace-runner` and `migace-gradle-plugin` the JAR, the sources, the Javadoc and the POM, for the marker of the plugin its POM, each with four checksums, and the files of Gradle and Maven about the modules.

Between two releases the version is `0.1.0-SNAPSHOT`. A snapshot is published with the time of its build in the names of its files; the tools read them without it.

**What a public release needs and the staging lacks** (M9.4-AC-02), as `npm run stage` printed it on 22 December 2026:

- The version 0.1.0-dev is a version between two releases. Maven Central and a release on npm take a version without `-dev`: `node tools/version.mjs <version>`.
- No file has a signature (`.asc`). Maven Central takes only signed files; the signing key is the owner's.
- The POMs of `migace-check`, `migace-runner`, `migace-gradle-plugin` and of the marker have no `<developers>`. Maven Central asks for it.

The first run of the check also found that the POMs of the plugin and of its marker had no name, description, address, licence and source address. They have them now, and a test of the plugin reads them from the published POM.

**What the owner sets up once:**

1. The npm name `migace` is reserved, see [the note](2026-12-19-npm-name-reserved.md). Publishing needs the one-time code of the account.
2. The Maven namespace `org.openbrod` must be verified in the account of the owner at the Central Portal, by a record in the DNS of `openbrod.org`.
3. A signing key: an OpenPGP key whose public part is on a key server. The files of `build/staging/maven/` are signed with it before the upload.
4. The `<developers>` of the POMs: a name, and what else the owner wants to show.

The steps of a release are in [Stable state and release](../engineering/stable-state-and-release.md), section 6.

## The Spring Boot sample

- **Spring Boot 4.2.1** with Hibernate 7.4, Java 21, Gradle 9.8.2. The three entities are `Book`, `Customer` and `Review`.
- **Hibernate writes the desired schema.** `GenerateSchema` builds the metadata of the entities with the dialect of PostgreSQL and without a connection, and lets Hibernate's schema tool write the statements into `src/main/migace/schema/101-generated.sql`. `./gradlew generateSchema` runs it. A test of the sample compares the committed file with what Hibernate writes now. The class `SchemaExport` of older versions of Hibernate is gone in 7; the sample uses `SchemaManagementToolCoordinator` with the settings of JPA for a script.
- **The MIG-Ace project was made with the commands**, not by hand: `mig release 1.0.0` and `mig baseline 1.0.0` on the first state, then the field `language` in `Book`, `generateSchema`, and `mig make`, which wrote the snippet `20261222-1051-book-language`. The snippet is not edited.
- **At the start** a `BeanPostProcessor` calls `MigAce.forSchema(dataSource).migrateIfRequired()` when the data source is ready. Hibernate needs the data source, so the migration has run before Hibernate validates. The sample uses only the core of Spring for this, no class of Spring Boot that a new version might move. `spring.jpa.hibernate.ddl-auto=validate` is on in every start, so Hibernate's own check agrees with MIG-Ace each time (M9.4-AC-08).
- **In the Spring Boot JAR** the script is at `META-INF/migace/` at the root of the JAR, not under `BOOT-INF/classes/`: Spring Boot keeps `META-INF` of the resources there. The class loader of the thread finds it.
- **The first state** is the sample without the field: three files in `first-state/`, and no snippet. The test builds it from a copy.

## The plain Java sample

No Gradle and no framework. `migrate.sh` runs `npx mig compile` and then the runner as a program; `run.sh` compiles a `main` class against `migace-check.jar` and starts it. The application checks the schema with `MigAceCheck` and the fingerprint file that `mig compile` wrote. The scripts are for a shell, so the test of this sample runs on Linux only.

## What differs from the spec

- **`migrateAndVerify()`** of the spec is `migrateIfRequired()`: M9.2 took that name after the answers of 22 December, and it verifies at its end. `verify()` is `MigAceCheck…verify()`, chosen in the sample with the setting `bookshop.database=check`.
- **`java -jar migace-runner.jar`** of the spec cannot find the driver of the database, which is no part of the JAR. The sample uses `java -cp "lib/migace-runner.jar:lib/postgresql.jar" org.openbrod.migace.Main`.
- **The version and the staging folder** reach a sample as the Gradle properties `migaceVersion` and `migaceStaging`. The version of a plugin cannot be computed in the `plugins` block of a build file; it is set in `pluginManagement` of the settings.

## Tests

- `tools/stage/stage.test.ts`: 8 tests on staging folders that the test writes.
- `tools/samples/page.test.ts` and `samples.test.ts`: 8 tests. Every block of code of the website page stands in its file of the sample, letter for letter; no file of a sample names a folder of the repository; the workflow has the job.
- `tests/samples/`: 7 tests. Three run everywhere: the staging is there, the build of the sample proves its migrations and packs the script, and a changed entity fails the build until `generateSchema` ran. Four start applications on a real PostgreSQL and run on Linux: an empty database with a request that writes and reads a book, the upgrade from the first state with a row that stays, the refusal with the sentence of `SchemaOutOfDateException`, and the plain sample.
- **On this computer** `npm run test:samples` passes with all seven tests, in about four minutes. The PostgreSQL here is 14, older than what MIG-Ace supports: the temporary server of the samples takes it, only the tests of `npm run test:server` refuse it. In the workflow the samples run on PostgreSQL 18.

## Deliberate breaks

`tools/break-series/breaks/m9-4-staging-and-samples.json`: 14 breaks of the staging checks, of the samples and of the workflow job, all noticed. The copy of the break series leaves the website out, so the four tests of the page run in a file of their own and are no part of the series. They were proven with four breaks in a copy made by hand: another call in the sample, an edited snippet, a block without its source, and the page out of the navigation. All four were noticed.
