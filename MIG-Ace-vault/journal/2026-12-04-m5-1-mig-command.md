---
type: journal
date: 2026-12-04
milestones: [M5.1]
---

# M5.1 The `mig` command and the project file

All 37 criteria of [M5.1](../specs/m5-1-mig-command-and-project-file.md) are built. In `examples/bookshop/`, `node ../../cli/bin/mig.mjs compile` writes the migration script, and `mig config` shows the settings.

## What was built

| Piece | Where |
|---|---|
| The command, its help, its options and the exit codes | `cli/src/main.ts`, `command.ts`. The options are read by the command itself, so that a wrong option gets the message of the spec; no package for options. |
| The settings and their sources | `cli/src/settings.ts`, with the package `yaml`, which gives the line of every key. |
| `mig config`, `mig compile` | `cli/src/config-command.ts`, `compile-command.ts` |
| The interface of the databases | `Database` and `DatabaseProvider` in `core/src/database/`. It knows nothing of PostgreSQL: send, query, load, dump, close. |
| Its implementation on PGlite | `databases/postgresql/src/pglite-database.ts`, with `pgDump` of `@electric-sql/pglite-tools`. |
| The acceptance tests | `tests/acceptance/`, run by `npm test` after a build. They run `cli/bin/mig.mjs` as a program on a copy of the bookshop, with an environment of their own. |

## Choices on the way

- **The places of problems.** `mig compile` prints `file:line:column: error: message`. The plan had its problems as texts, and some had no line: a part was named as `file, part "p"`. `compileProject` and `PlanError` now carry every problem and finding with its folder, file, line and column; a problem of a part is at the name of the part. The texts are unchanged, so no test of the plan changed. The problems of `schema/` keep the line of their statement and get the column 1.
- **The package entries.** `migql` and `databases/postgresql` had no entry for other packages; the tests reached their sources through aliases. Both got `exports`; `migql/src/api.ts` is what the command uses of MigQL.
- **PGlite is a dependency of `databases/postgresql`**, pinned to 0.5.17, its tools to 0.4.17; `migql` takes the same version for its tests. A test compares the versions of both package files, of the installed packages, and the peer dependency of the tools.
- **A dump** is written with `--no-owner --no-privileges`. Without them it has `ALTER … OWNER TO postgres`, which fails on a server without that role.
- **The fingerprint.** `mig compile` runs the statements of `schema/` in the order of the files, each object with its comments and grants, in a schema of the name of `postgresql.schema`, and reads the model of that schema. A statement that fails ends the command with the file, the line of the statement and the statement.
- **Line endings.** `readSchemaFolder` reads a file with `\r\n` as one with `\n`, so that a schema file checked out on Windows gives the same script. A test of the command compares the scripts of both.
- **`postgresql.version`** defaults to the major version of PGlite. M4.8 checks the functions of native SQL against this version; `mig compile` gives it to the plan.
- **Variables.** A variable `MIGACE_…` of a project setting is an error. A variable of a setting that is not built, such as `MIGACE_POSTGRESQL_BINARIES`, which the tests of MIG-Ace itself use, is not read.

## Where the page Configuration and the tool differ

The spec says that the implementation session does not change the page Configuration. The differences:

| Page | Tool |
|---|---|
| The example of `migace.yaml` has `releases`, `upgrade-from`, `compatible-with` and `reference-tables` | These are errors: "the setting … is not built yet". |
| `postgresql.version` is required | It is optional; the default is the version of PGlite. |
| `baselines` has no default | `baselines/` |
| `postgresql.schema` is missing | It is a project setting, default `public`. |
| The user file shows `postgresql.binaries`, `llm.api-key` and `proxy` | Not built: errors. |
| `postgresql.server`, `batch` and the `llm.*` settings are machine settings | Not built yet; `llm.*` comes with M5.4. |
| Every machine setting has a variable | Only `MIGACE_COLOR` so far. |

## Numbers

| | |
|---|---|
| Tests of `cli/` | 68 |
| Acceptance tests | 4 |
| TypeScript tests in one run (`npm run test:coverage`) | 2,055 |
| Lines covered | 99.3 % |
| Branches covered | 94.7 % |
| `mig compile` in the bookshop, here | about 2 seconds, most of it the start of PGlite |
