---
layout: ../../layouts/Doc.astro
title: With Spring Boot
description: A Spring Boot application whose schema is what Hibernate expects - MIG-Ace proves the migrations in the build and runs them at the start.
lead: This page follows a small Spring Boot application, the bookshop sample of the MIG-Ace repository. Hibernate says what the schema must be, MIG-Ace gets every database there, and the application refuses to work on any other schema.
audience: developer
---

The sample is in the repository of MIG-Ace, in `samples/spring-boot-bookshop/`. Every piece of code on this page is taken from it, and a test of MIG-Ace fails when the two differ. Other tests build the sample and start its JAR against a real PostgreSQL.

## The build

<!-- from samples/spring-boot-bookshop/build.gradle.kts -->
```kotlin
plugins {
    java
    id("org.springframework.boot") version "4.2.1"
    id("io.spring.dependency-management") version "1.1.7"
    // Proves the migrations in "check" and puts the migration script into the JAR.
    id("org.openbrod.migace")
}
```

The [Gradle plugin](/docs/gradle-plugin/) proves the migrations when you run `./gradlew check` and puts the migration script into the JAR. The application needs one library to run that script at its start:

<!-- from samples/spring-boot-bookshop/build.gradle.kts -->
```kotlin
    // Runs the migration script at the start of the application and verifies the schema.
    implementation("org.openbrod.migace:migace-runner:${property("migaceVersion")}")
```

The MIG-Ace project is in `src/main/migace/`: the desired schema in `schema/`, the snippets in `migrations/`, the release files in `releases/`, and a baseline of release 1.0.0 with rows in `baselines/`.

The sample is the bookshop of the other pages. Its project is the one of `examples/bookshop`, file for file, with one difference: the tables in `schema/101-generated.sql` are written by Hibernate here. Its six entities are the six tables of the bookshop (customers, books, orders, order items, order statuses, reviews), and each table has an address that reads a row and one that adds a row. The views, the trigger with its function, the procedure and the first rows of a new database are in the other files of `schema/`, written by hand: Hibernate knows nothing of them. The build proves that the two fit, because the proof migrates the baseline of the bookshop with the snippets of the bookshop and compares the result with what Hibernate wrote. So the application starts on a database that the script of `examples/bookshop` installed or upgraded.

## Hibernate writes the desired schema

Nobody writes the tables of the bookshop by hand. Hibernate knows what it expects for the entities, and a small class writes that into the schema folder of the MIG-Ace project. It needs no database:

<!-- from samples/spring-boot-bookshop/src/main/java/shop/GenerateSchema.java -->
```java
    /** Writes the statements that create the schema of the entities, for PostgreSQL. */
    public static void write(Path file) throws IOException {
        Files.createDirectories(file.toAbsolutePath().getParent());
        Files.deleteIfExists(file);
        StandardServiceRegistry registry = new StandardServiceRegistryBuilder()
            .applySetting("hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect")
            // The file is written from the classes alone.
            .applySetting("hibernate.boot.allow_jdbc_metadata_access", "false")
            .build();
        try {
            Metadata metadata = new MetadataSources(registry)
                .addAnnotatedClass(Customer.class)
                .addAnnotatedClass(Book.class)
                .addAnnotatedClass(OrderStatus.class)
                .addAnnotatedClass(Order.class)
                .addAnnotatedClass(OrderItem.class)
                .addAnnotatedClass(Review.class)
                .buildMetadata();
            // The settings of JPA for a script of the schema: the statements that create it, into the file, and nothing to a database.
            Map<String, Object> script = Map.of(
                "jakarta.persistence.schema-generation.scripts.action", "create",
                "jakarta.persistence.schema-generation.scripts.create-target", file.toString(),
                "hibernate.format_sql", "true",
                "hibernate.hbm2ddl.delimiter", ";");
            SchemaManagementToolCoordinator.process(metadata, registry, script, action -> { });
        } finally {
            StandardServiceRegistryBuilder.destroy(registry);
        }
    }
```

The build has a task for it:

<!-- from samples/spring-boot-bookshop/build.gradle.kts -->
```kotlin
tasks.register<JavaExec>("generateSchema") {
    group = "migace"
    description = "Writes the DDL that Hibernate expects for the entities into src/main/migace/schema/101-generated.sql."
    // The classes and their libraries, without the resources: those carry the migration script, which needs this file first.
    classpath = sourceSets.main.get().output.classesDirs + configurations.runtimeClasspath.get()
    mainClass.set("shop.GenerateSchema")
    args(layout.projectDirectory.file("src/main/migace/schema/101-generated.sql").asFile.path)
}
```

A test of the sample compares the committed file with what Hibernate writes now. So a change of an entity that nobody followed up fails the build, and the message says what to do:

<!-- from samples/spring-boot-bookshop/src/test/java/shop/SchemaIsWhatHibernateWritesTest.java -->
```java
    @Test
    void theCommittedSchemaFileIsTheDdlOfTheEntities() throws IOException {
        Path written = folder.resolve("101-generated.sql");

        GenerateSchema.write(written);

        assertEquals(text(Path.of(System.getProperty("bookshop.schema"))), text(written),
            "An entity changed. Run ./gradlew generateSchema, then ./gradlew migMake for the snippet.");
    }
```

## A change of an entity

The folder `next-state/` of the sample holds its next version, in which a book has a language. It has the four files that change:

<!-- from samples/spring-boot-bookshop/next-state/src/main/java/shop/Book.java -->
```java
    // New in the next state of the sample. The snippet in src/main/migace/migrations/ adds the column to a database of the state before.
    @Column(name = "language", length = 2)
    private String language;
```

Three commands made the other three:

```text
$ ./gradlew generateSchema     # Hibernate writes the schema file again, now with the column
$ ./gradlew migMake            # MIG-Ace writes the snippet for the difference
$ ./gradlew check              # the proof: the baseline with its rows is migrated and compared
```

`migMake` wrote this snippet. It was not edited:

<!-- from samples/spring-boot-bookshop/next-state/src/main/migace/migrations/20261222-1051-book-language.migql.yaml -->
```yaml
migration: 20261222-1051-book-language
uid: 01MAEJJMDS3E0Z655AVWFCK3AC
doc: Adds the column book.language

parts:
  - book-add-column-language:
      doc: Adds the column book.language.
      do: alter table book add column language varchar(2)

testdata:
  - table: book
    fill: all
  - table: book
    fill: required
```

## At the start of the application

<!-- from samples/spring-boot-bookshop/src/main/java/shop/DatabaseAtStart.java -->
```java
@Component
public class DatabaseAtStart implements BeanPostProcessor {

    private final Environment environment;

    public DatabaseAtStart(Environment environment) {
        this.environment = environment;
    }

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) {
        if (bean instanceof DataSource dataSource) {
            String database = environment.getProperty("bookshop.database", "migrate");
            if ("check".equals(database)) {
                // An application that something else migrates, such as a step of the deployment: it only refuses a wrong schema.
                MigAceCheck.forSchema(dataSource).verify();
            } else if ("install".equals(database)) {
                // The first start on a new database. An install is said out loud: an application that is pointed
                // at a wrong, empty database must not build a new schema and start on it without its data.
                MigAce.forSchema(dataSource).installIfEmpty().migrateIfRequired();
            } else {
                MigAce.forSchema(dataSource).migrateIfRequired();
            }
        }
        return bean;
    }
}
```

- The data source is the first thing of the application that reaches the database, and Hibernate needs it. The migration runs when the data source is ready, so Hibernate already finds the new schema.
- `migrateIfRequired()` reads the script from the JAR, asks the database for its [fingerprint](/docs/desired-schema/#the-fingerprint), sends the script only when it is needed, and then verifies. See [Running migrations](/docs/running-migrations/#at-application-start).
- An empty database is installed only when the application says so: `installIfEmpty()`, here with `bookshop.database=install` at the first start. Without it the call stops on an empty database and changes nothing. An application that is pointed at a wrong, empty database must not quietly build a new schema and start on it without its data.
- With `bookshop.database=check` the application only verifies. That is for a deployment that migrates in a step of its own.

Hibernate changes nothing in the database. It only validates:

<!-- from samples/spring-boot-bookshop/src/main/resources/application.properties -->
```properties
# Hibernate changes nothing in the database. It compares the tables with the entities and refuses to start when
# they differ: MIG-Ace has brought the schema to the state of this build before.
spring.jpa.hibernate.ddl-auto=validate
```

So two checks agree at every start: MIG-Ace has proven in the build that its script leads to the schema of `schema/`, and Hibernate finds that the schema fits the entities.

## When the data source leads through a pooler

A migration needs one real session on the server that takes writes, from its first statement to its last. The data source of an application often does not give that: it leads through a pooler in transaction mode, which gives every transaction another session, or to a proxy that sends some statements to a replica. The check of the schema is one question and is safe there. The migration is not.

Then give the migration a connection of its own, to the primary itself: `MigAce.forSchema(dataSource).migrateThrough(direct).migrateIfRequired()`. `direct` is a second data source, which is opened for the run and closed after it, or a connection that you opened. The script runs through it, and the schema is checked through `dataSource`, the one that the application works with. `migrateStart()` and `migrateFinish()` take it the same way.

In a cluster the simpler way is not to migrate in the application at all: the init container of the chart migrates, with an address of its own, and the application only checks. See [The Helm chart](/docs/helm-chart/). What a run says when it got a wrong address is on the page of the host, [Which address a migration takes](/docs/host/which-address/).

## What the tests of the sample show

| Test | What happens |
|---|---|
| The build | `./gradlew build` proves the migrations and puts the script into the JAR. MIG-Ace comes by coordinates and version only. |
| An empty database | The JAR starts, installs the schema, and a request writes and reads a book. |
| Every table | A request adds a row to each of the six tables and reads it again, and the trigger of the bookshop writes the total of the order. |
| A database of the bookshop | The script of `examples/bookshop` installs one database and upgrades another from the baseline with its rows. The JAR starts on both, runs no part, and reads and writes. |
| The upgrade | The JAR of the sample writes a book. The JAR of its next state starts on the same database, adds the column, and the book is still there. |
| The refusal | The JAR of the next state with `bookshop.database=check` does not start on a database of the state before. Its log has the reason, first as one line of the level `ERROR` from `org.openbrod.migace.MigAceCheck`, and again at the end of the stack trace of the start that failed: |

```text
SchemaOutOfDateException: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:2bf9d235…2691ca353, and this build has s1:2a2c3484…8fee0d33b. Which of the two is the newer one, they do not say. If this build is newer, run its migration script first. If the database is newer, start the build that it was migrated with, or a later one.
```

There is a second sample without Gradle and without a framework, `samples/plain-java/`, a book stall with one table: `npx migace compile` writes the script, the runner sends it from a shell script, and a `main` method checks the schema with the small library `migace-check`.
