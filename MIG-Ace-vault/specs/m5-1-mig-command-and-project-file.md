---
type: spec
status: open
milestone: M5.1
---

# M5.1 The `mig` command and the project file

## Goal

MIG-Ace gets its command. A developer goes into the bookshop, types `mig compile`, and gets the migration script. `mig config` shows the settings in use and where each comes from.

Until now every function is reached from tests only. After this spec the same functions are reached as a user reaches them: from a project folder with a file `migace.yaml`.

The spec also fixes how settings are read. Every later command builds on it.

## Non-goals

- `mig test`. It is [M5.2](m5-2-proof-loop.md).
- `mig make`, `mig release`, `mig archive`, `mig ls`.
- Publishing the command as a package. It is run from the repository.
- The Gradle plugin.
- Settings whose feature does not exist: `upgrade-from`, `compatible-with`, `reference-tables`, `releases`, `llm.*`, `proxy`, `batch`, `postgresql.server`. They are refused, see M5.1-AC-11.
- A secret setting. None exists yet, so the rule "no secret in `migace.yaml`" has nothing to check.
- A cache.
- A second dialect.

## Builds on

- [Configuration](../architecture/configuration.md): two kinds of settings, the sources and which one wins. **[direction]**
- [Tooling](../architecture/tooling.md): the commands. Their names are provisional.
- [Repository layout](../architecture/repository-layout.md): `cli/` holds the commands, `tests/acceptance/` runs the tool as a user would.
- [Execution and ledger](../architecture/execution-and-ledger.md): the script records the fingerprint that is expected; it does not compute one.
- [Answers after M4.3](../decisions/answers-after-m4-3.md): PostgreSQL comes from the installation of the computer.
- The page [Configuration](../../website/src/pages/docs/configuration.md) and the page [Commands](../../website/src/pages/docs/commands.md) of the website. Where this spec and a page differ, the spec holds and the journal lists the difference.

## Choices of this spec

Each is **[direction]**. The names are provisional like every name of a setting.

1. **The schema of the database is the project setting `postgresql.schema`**, default `public`. The key `schema` of the project file is taken: it names the folder of the schema files.
2. **A setting that this version does not know is an error.** A setting that the website describes and that is not built is an error that says so. A setting that is accepted and ignored would let a user believe that it works.
3. **`mig compile` needs a PostgreSQL.** The script records the fingerprint of the schema that the application expects. That fingerprint is read from a database on which the files of `schema/` ran. So `mig compile` builds that database first. This is also the first check that the files run at all. See question 76.
4. **The scratch database is reached through an interface.** The command uses a temporary server from the installed PostgreSQL. The tests of `npm test` use PGlite behind the same interface. PGlite is not a choice of the user yet.
5. **Exit codes:** 0 done. 1 the project has a problem: a snippet with an error, a file of `schema/` that fails. 2 the command could not start: wrong use, a wrong setting, no PostgreSQL. 3 an error of the tool itself.

## Order of work

1. The package `cli/` with `mig`, `mig --help`, `mig --version` and the exit codes.
2. The settings: the project file, then the other sources and which one wins.
3. `mig config`.
4. The interface of the scratch database with its two implementations.
5. `mig compile`.
6. The bookshop gets its `migace.yaml`. The first tests in `tests/acceptance/`.

## Acceptance criteria

### The package and the command

- **M5.1-AC-01** `cli/` is a package of the workspace with the command `mig`. `npm run build`, `npm run lint`, `npm test` and `npm run test:coverage` include it. It imports from `core/`, `migql/` and `databases/postgresql/`. None of them imports from `cli/`.
- **M5.1-AC-02** `mig` without a command and `mig --help` list the commands with one line each. `mig <command> --help` describes the command and its options. `mig --version` prints the version of the package.
- **M5.1-AC-03** A command or an option that does not exist ends with exit code 2. The message names it and lists the commands, or the options of the command.
- **M5.1-AC-04** `mig make`, `mig test`, `mig release`, `mig archive` and `mig ls` end with exit code 2 and the message that the command is not built yet. `mig test` loses this message with M5.2.
- **M5.1-AC-05** The exit codes are those of choice 5. A problem of the project and a wrong setting never show a stack trace. An error of the tool itself shows one and ends with 3.
- **M5.1-AC-06** The result of a command goes to standard output. The messages of exit codes 2 and 3 go to standard error.
- **M5.1-AC-07** Output has colours only when the setting `color` allows it. `auto`, the default, means: only when standard output is a terminal and the variable `NO_COLOR` is not set. No test depends on colours.
- **M5.1-AC-08** A file name in any output is relative to the project folder and has `/` between folders, on every system.

### The project

- **M5.1-AC-09** The project folder is the folder with `migace.yaml`: the current folder, or the nearest folder above it. The option `--project <folder>` names it directly. Without a project file the command ends with exit code 2, and the message shows the smallest project file that works.
- **M5.1-AC-10** The project file knows these settings:

  | Setting | Meaning | Default |
  |---|---|---|
  | `dialects` | the databases of the project; only `postgresql` | `postgresql` |
  | `postgresql.version` | the major version of the scratch database | none; needed by every command that uses a database |
  | `postgresql.schema` | the schema that is migrated | `public` |
  | `schema` | the folder with the schema files | `schema/` |
  | `migrations` | the folder with the snippets | `migrations/` |
  | `baselines` | the folder with the baselines | `baselines/` |
  | `ledger.prefix` | the prefix of the ledger tables | `mig_` |

  A folder is relative to the project folder.
- **M5.1-AC-11** A key that this version does not know is an error with the file, the line and the key. A key of the non-goals above is an error that says: this setting is not built yet. Both end with exit code 2.
- **M5.1-AC-12** A value of the wrong kind is an error with the file, the line, the key and what is expected: a version that is not a whole number, a dialect other than `postgresql`, a folder that does not exist when a command needs it, a prefix that is not the start of a name.
- **M5.1-AC-13** A project file that is not YAML is an error with the file, the line and the message of the parser. A project file that is empty or has only comments is valid.

### Machine settings and their sources

- **M5.1-AC-14** The machine settings of this spec are `postgresql.binaries`, the folder of the PostgreSQL installation, and `color`.
- **M5.1-AC-15** A machine setting is taken from the first of these sources that has it: an option of the command line, a variable of the environment, `migace.local.yaml` next to the project file, `migace.yaml`, the user file, the default. A test shows each neighbouring pair.
- **M5.1-AC-16** The variable of a setting is its name in upper case, with `_` for dots and dashes, after `MIGACE_`. `MIGACE_POSTGRESQL_BINARIES` works as it does today for the tests of the other packages.
- **M5.1-AC-17** The user file is `$XDG_CONFIG_HOME/migace/config.yaml`, without that variable `~/.config/migace/config.yaml`, and on Windows `%APPDATA%\migace\config.yaml`. It is optional. The tests give the environment and the home folder; they never read the real ones.
- **M5.1-AC-18** A project setting in any source other than `migace.yaml` is an error that names the source and says: set it in `migace.yaml`. This holds for the local file, the user file, a variable such as `MIGACE_POSTGRESQL_VERSION`, and an option.
- **M5.1-AC-19** The local file and the user file accept machine settings only. Unknown keys and wrong values are errors as in the project file.

### `mig config`

- **M5.1-AC-20** `mig config` prints one line per setting: the name, the value and the source, in columns. Project settings come first, in the order of the table above. The source is `migace.yaml`, `migace.local.yaml`, the user file with `~` for the home folder, the name of the variable, `option` or `default`.
- **M5.1-AC-21** For `postgresql.binaries` without a value it prints the installation that will be used, with its version and how it was found, or that none was found. It needs no PostgreSQL to do so and starts none.
- **M5.1-AC-22** With a wrong setting `mig config` prints the error and ends with exit code 2.

### The scratch database

- **M5.1-AC-23** A scratch database is reached through one interface: create an empty database with a name, send statements to it, read rows from it, load a file into it, remove everything. `core/` defines no part of it that knows PostgreSQL.
- **M5.1-AC-24** The implementation for a temporary server uses the PostgreSQL that `postgresql.binaries` names, or the one that is found. One server is started per command. Every database of the command is a database of that server.
- **M5.1-AC-25** When the major version of the installation is not `postgresql.version`, the command ends with exit code 2 before it starts a server. The message names both versions, the folder of the installation, and the setting `postgresql.binaries`. Without `postgresql.version` a command that needs a database ends with exit code 2 and says so.
- **M5.1-AC-26** The server is stopped and its folder is removed when the command ends: after success, after a failure, and after the command is interrupted with Ctrl+C. A test on a real server shows the three cases.
- **M5.1-AC-27** The implementation for PGlite serves the tests of `npm test`. No test of `npm test` starts a server.

### `mig compile`

- **M5.1-AC-28** `mig compile` reads the snippets of `migrations` and the files of `schema`. Every problem is printed as `file:line:column: error: message`, or with `warning`, in the order of the files and places. With an error the command ends with exit code 1 and writes nothing. Warnings do not stop it.
- **M5.1-AC-29** It creates a scratch database with the schema `postgresql.schema`, runs the files of `schema` in the order of their names, and reads the fingerprint. A statement that fails ends the command with exit code 1. The message has the file, the line of the statement, the statement and the message of PostgreSQL. Nothing is written.
- **M5.1-AC-30** It writes the script to `build/migace/migration-script-pg.sql` in the project folder, or to the file of the option `--output`. The script records the fingerprint and uses the prefix `ledger.prefix`. It is the script that the functions of the library give for the same input.
- **M5.1-AC-31** It prints the file that it wrote, the number of snippets, parts and replaceable objects, and the fingerprint. It prints the findings of the plan, for example the limits of this version.
- **M5.1-AC-32** The same project gives the same file, byte for byte, on Linux, Windows and macOS: no time, no name of a computer, no absolute path, and `\n` at the end of every line.
- **M5.1-AC-33** A snippet with a `todo` ends the command with exit code 1, as an error of the snippet.

### The bookshop and the acceptance tests

- **M5.1-AC-34** The bookshop gets a `migace.yaml`. `mig compile` and `mig config` work in `examples/bookshop/`.
- **M5.1-AC-35** `tests/acceptance/` runs the built command as a program, on a copy of the bookshop in a temporary folder. It never writes into `examples/`. A test that needs a server belongs to `npm run test:server` and writes the major version of the installed PostgreSQL into the copy.
- **M5.1-AC-36** The acceptance tests run in the workflow on Linux, Windows and macOS.
- **M5.1-AC-37** The README has the two commands. The status page of the website says what is built. The page Configuration is not changed by the implementation session: the journal lists where the page and the tool differ.

## Open points

- Question 76: must `mig compile` work without a database?
- How a user gets the command outside this repository. It belongs to M9.
- Whether PGlite becomes a choice of the user for fast checks. [The proof loop](../architecture/proof-loop.md) lists it as optional.
