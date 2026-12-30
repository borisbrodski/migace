# The book stall in plain Java

A stall with one table of books: much smaller than the shop of `examples/bookshop`, which the Spring Boot sample next to it is.

MIG-Ace without a build tool and without a framework: a `main` method, the PostgreSQL driver, and two small scripts.

| File | What it is |
|---|---|
| `migace/` | The MIG-Ace project: `schema/` is the desired schema, `migrations/` gets the snippets. |
| `migrate.sh` | Writes the migration script with `npx migace compile` and sends it with the runner. |
| `src/shop/Main.java` | The application. It checks the schema at its start with `MigAceCheck` and counts the books. |
| `run.sh` | Compiles and starts the application. |

## What it needs

- Node 22 or newer, for the command `mig`: `npm install` in this folder.
- A JDK 11 or newer.
- Three JARs in `lib/`, without a version in their names:

| JAR | Coordinates |
|---|---|
| `lib/migace-runner.jar` | `org.openbrod.migace:migace-runner` |
| `lib/migace-check.jar` | `org.openbrod.migace:migace-check` |
| `lib/postgresql.jar` | `org.postgresql:postgresql` |

The runner is for the step that migrates, the check for the application. The application does not need the runner.

## Use it

```sh
npm install
./migrate.sh jdbc:postgresql://localhost:5432/bookstall bookstall_owner --install
./run.sh jdbc:postgresql://localhost:5432/bookstall bookstall_app
```

`migrate.sh` with `--install` installs the schema into an empty database. Without it a run on an empty database stops and changes nothing; leave it out for every later run. `run.sh` on a database that was not migrated ends with the message of the check:

```text
The schema of the connection is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.
```

MIG-Ace is not published yet. The test of the samples in the repository of MIG-Ace fills `lib/` and installs the command from the staging folder.
