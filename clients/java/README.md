# clients/java

The Java runner of MIG-Ace: a small library that sends a migration script to the database, and the same JAR as a program.

It follows the [client contract](../contract/README.md). All logic of a migration is in the script; the runner has none.

- Java 11 or newer.
- No dependency besides the JDK. The JDBC driver comes from the application.
- The names of the calls and of the options are provisional.

## Two artifacts

| Artifact | What it is |
|---|---|
| `org.openbrod.migace:migace-runner` | The runner as a library and as a program, with the start check in it. |
| `org.openbrod.migace:migace-check` | The start check alone: under 10 kB, for an application that is migrated by something else. |

An application takes one of the two, never both: the JAR of the runner holds the classes of the check. Both give the same capability to Gradle, so a Gradle build with both on one class path fails and names them. Each JAR has a module name: `org.openbrod.migace` and `org.openbrod.migace.check`.

## At the start of an application

The build of the application packs the migration script and its fingerprint file at `META-INF/migace/`; the Gradle plugin in `clients/gradle` does that. One call migrates if the database needs it, and then verifies the schema:

```java
MigAce.forSchema(dataSource, "public").migrateIfRequired();
```

An application that does not migrate only checks, with the small artifact:

```java
MigAceCheck.forSchema(dataSource, "public").verify();
```

- In a project with phases (`ha.enabled`), an application that migrates at its start during a rolling upgrade calls `migrateStart()` in place of `migrateIfRequired()`. A step of the deployment calls `migrateFinish()` when no older instance is left; `.veto(() -> reason or null)` lets that step refuse right behind the mark of `finish`, and the mark is taken back.
- **A rollback of the application.** The database does not go back. `migrateIfRequired()` of an older build on a database that has been further throws a `MigrationFailedException` whose `databaseHasBeenFurther()` is true, with the message of the script, and the script has changed nothing. The older build starts only where the newer release is still compatible with it, in a rolling upgrade before its phase `finish`: there the call checks in place of migrating, says so in one line, and returns.
- Both take a `DataSource` or a JDBC `Connection`. The schema may be left out; then it is the schema in which the connection finds its tables.
- `verify()` sends two statements that only read: a question to the catalog, whether the meta table of the ledger is there and whether the user of the connection may read it, and then one `select` on that table. It sets nothing in the session, changes nothing and sets no savepoint. A schema without a ledger and a missing right fail no statement, so a transaction of the caller stays usable, also one of a container that allows no savepoints.
- A schema that is not at the state of the build is a `SchemaOutOfDateException`: another fingerprint or none, no ledger, a last run that failed or has not ended. A fingerprint file or a database that cannot be read is a `SchemaCheckException`, its parent class.
- A schema that is up to date is logged in one line through `System.Logger`, logger `org.openbrod.migace.MigAceCheck`.
- `resource(classLoader, name)` names another place on the class path; `fingerprintFile(text)` and `script(text, name, fingerprintFile)` take the texts themselves.

## With a script that the application names

Put the migration script into the JAR of the application as a resource. Run it at the start, before anything else uses the database:

```java
MigAce.execFromJar(BookshopApp.class, "/META-INF/migace/migration-script-pg.sql", dataSource);
```

With parameters and with a listener for the notices:

```java
MigAce.fromJar(BookshopApp.class, "/META-INF/migace/migration-script-pg.sql")
    .parameter("schema", "shop")
    .onNotice(line -> log.info(line))
    .exec(dataSource);
```

- `exec(DataSource)` takes one connection and closes it. A pool gets the connection back as it was before the run: the script ends with statements that set the search path and the limits back, release its lock and drop its functions, also after a failure.
- `exec(Connection)` uses the given connection. It switches autocommit on, gives the earlier setting back and does not close the connection.
- Without a listener the notices go to the logging of the JDK (`java.util.logging`, logger `org.openbrod.migace.MigAce`, level INFO).
- A failure is a `MigrationFailedException`. Its message names the snippet and the part. `getSqlState()` is the code of the database. The cause is the exception of the driver.

## As a program

```sh
export MIGACE_PASSWORD=…
java -cp migace-runner.jar:postgresql-42.7.5.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://localhost:5432/bookshop --user bookshop_owner --schema shop \
    migration-script-pg.sql
```

On Windows the separator of the class path is `;`. The JDBC driver is not part of the JAR.

| Option | Meaning |
|---|---|
| `--url <jdbc url>` | The address of the database. |
| `--user <user>` | The user that runs the migration: the owner of the schema. |
| `--schema <schema>` | The schema of the migration. Default: the schema of the session. |
| `--param <name>=<value>` | Another parameter of the run, for example `lock_timeout=10s`. May be given several times. A name that the script does not know stops the run before it changes anything. |
| `--always` | Sends the script also to a database that holds its fingerprint. |
| `--decide-again` | The run parameter `decide_again=yes`: the script asks the conditions of the parts that a run of this script left out once more, and runs those that have become true. The script is sent also to a database that holds its fingerprint. In the API: `MigAce.forSchema(…).migrateDecidingAgain()`; `migrateIfRequired()` never does it. |
| `--install` | Allows the run to install the schema into an empty database: no ledger and no table. Without it a run on an empty database changes nothing and stops. In the API: `MigAce.forSchema(…).installIfEmpty()`. |
| `--wait` | Sends nothing: runs the check of `--check` again and again, every two seconds, until the database suits the script, and ends then. One line when it starts to wait, and one for every change of what it sees. An init container of a pod whose database a host migrates runs this. |
| `--wait-timeout <seconds>` | With `--wait`: gives up after this many seconds, with the exit code 1. Without it the wait has no limit. |
| `--phase <phase>` | `start` or `finish`, for an upgrade while older instances of the application run. Without it, or with `all`, the run does everything. Only a script with phases knows it. |
| `--check` | Sends nothing: compares the fingerprint file next to the script with the fingerprint that the database holds, as `MigAceCheck` does. Exit code 1 when the schema is not at the state of the script. |
| `--packed` | In place of the script file: takes the script and its fingerprint file from the class path, at `META-INF/migace/`, as `migrateIfRequired()` does. |
| `--namespaces <a,b>` | With `--phase` in a cluster: more namespaces whose pods use the schema, beside the one of the run. |
| `--no-cluster-check` | With `--phase finish` in a cluster: does not ask the cluster whether older instances of the application still run. The run says so in its first line. |
| `--strict-setup` | With `--phase start` in a cluster: fails when the setup is not ready for the phase `finish`, where it warns otherwise. |

- **Password.** It is read from the environment variable `MIGACE_PASSWORD`. Without the variable the program asks for it. There is no option for it.
- **Output.** The notices go to the standard output, one per line. An error goes to the standard error. A password is never printed, also not one that stands inside the address.
- **Exit code.** 0 after success, 1 after a failure of the migration, 2 if the call is wrong.

### A heavy migration by hand

The defaults suit a migration while the application runs: one wait for a lock takes at most half a second, so a statement of the application waits no longer than that behind a step; the step pauses for 5 seconds and asks again, without a limit of tries; and a statement has no time limit. A migration that rebuilds a large table is better run by hand, at a quiet time, with limits of its own:

```sh
export MIGACE_PASSWORD=…
java -cp migace-runner.jar:postgresql-42.7.5.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://localhost:5432/bookshop --user bookshop_owner --schema shop \
    --param extra_schemas=extensions \
    --param lock_timeout=2s --param lock_attempts=0 --param lock_pause=30s \
    --param statement_timeout=2h \
    migration-script-pg.sql
```

| Parameter | Meaning | Default |
|---|---|---|
| `schema` | The schema of the migration. | the schema of the session |
| `extra_schemas` | Further schemas that the run sees, separated by commas, for example the schema of an extension. | none |
| `lock_timeout` | How long one wait for a lock may take. | `500ms` |
| `lock_attempts` | How often a step is tried when it got no lock; `0` is without a limit. | `0` |
| `lock_pause` | The pause between two attempts. | `5s` |
| `statement_timeout` | How long one statement of the script may take, its waits for locks included. | `0` |

`0` means no limit. In the example, a step waits at most 2 seconds for a lock, so the application is held up for 2 seconds at most, and tries again every 30 seconds until it gets the lock; a single statement may take two hours. A statement outside a transaction, such as `create index concurrently`, has the same limits and is not tried again in the same run.

## Build and test

```sh
./gradlew build          # compiles, runs the tests, writes build/libs/migace-runner.jar
./gradlew copyDriver     # puts the PostgreSQL driver into build/driver, for the test on a real server
```

- The tests are JUnit 5. `ContractTest` plays every case of `../contract/cases` against a scripted connection. No test needs a database.
- `./gradlew check` also checks the coverage with JaCoCo: at least 95 % of the lines and 94 % of the branches. These are the levels of today; raise them when the coverage rises.
- `./gradlew pitest` runs mutation testing with PIT. It is no part of `check`. Of 119 changes, 115 are noticed by a test. The four that are not:

  | Where | Change | Why no test notices it |
  |---|---|---|
  | `Main.main` | `System.exit` removed | The three lines of `main` only run in a real process. The test on a real server checks the exit codes. |
  | `Main.main` | the check for a console replaced | As above. |
  | `Main.main` | the password prompt returns an empty text | As above. |
  | `MigAce.send` | `values.size() < 2` becomes `<= 2` | The behaviour is the same: two or three values both mean "more than one row". |

- From the repository root, `npm run test:java` runs `./gradlew check`. Without a JDK the tasks are left out with a message. `npm test` does not run them: it needs no JDK and no network.
- The run on a real PostgreSQL is `migql/test/server/java-runner.test.ts`, part of `npm run test:server`.
