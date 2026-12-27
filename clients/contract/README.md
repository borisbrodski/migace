# clients/contract

The contract between a migration script and the program that sends it to the database. A program that follows it is a **runner**. A runner can be written from this file alone.

All logic of a migration is in the script: what runs, what is skipped, what is written into the ledger. A runner has none of it. It knows nothing about snippets, parts or the ledger.

## What a runner does

1. It opens **one connection** and switches **autocommit on**. Every statement is a transaction of its own.
2. It reads the script. If it cannot read it, it **refuses** it and sends nothing.
3. It sends the **parameters** of the run, in the order in which it got them. Each one is one statement:

   ```sql
   select set_config('migace.<name>', '<value>', false)
   ```

   A single quote in the value is doubled. The name is made of letters, digits and underscores.

   After the last parameter it sends the names of all parameters, separated by commas, in the same order:

   ```sql
   select set_config('migace.parameters', '<name>,<name>', false)
   ```

   The database cannot list the settings of a session that were set this way, so the script learns from this list which parameters were given, and refuses a name it does not know. Without parameters, this statement is not sent.
4. With the **fingerprint file** of the script, it asks the database first: see [The first check](#the-first-check). Without the file this step is left out.
5. It sends the **statements** of the script, one at a time and in order.
6. Before a statement with a **guard** it sends the guard query. The query returns one row with one value. `true`: the statement is sent. `false`: the statement is not sent, and the runner goes on with the next one. No row, more than one row, or a value that is neither: an error, as if a statement had failed.
7. At the **first error** it stops sending the statements before the line `-- @migace finally`. It reports the error with the message and the code of the database. If the statement has a label, the label and `: ` stand in front of the message. A failed guard is such an error, and so is a failed parameter.
8. It then sends the statements after the line **`-- @migace finally`**, in order, whether an error came or not. They put the session back as it was before the run. An error among them does not stop them: the runner sends the next one. It never hides the first error: the runner reports the first error of the whole run.
9. It passes the **notices** of the database to its caller, in the order in which they arrive.

## The script

A script is a text file. Its line endings are LF or CRLF; a runner reads both. Lines that start with `-- @migace ` are marker lines, with one exception: the line `-- @migace fingerprint <value>` is no marker line.

| Line | Meaning |
|---|---|
| `-- @migace script format=1` | The first line of every script. The number is the version of this contract: `1`, or `2` for a script that has a statement with the attribute `veto`. A runner refuses a number it does not know. |
| `-- @migace statement` | The lines up to the next marker line are one statement. |
| `-- @migace guard` | The lines up to the next marker line are a guard query. It belongs to the statement that follows. A guard is always followed by a statement. |
| `-- @migace finally` | The statements after this line are sent also after an error. A script has this line at most once. The line itself is no statement. |
| `-- @migace stored-fingerprint` | The lines up to the next marker line are a query that reads the fingerprint which the database holds. It is no statement of the script: a runner sends it only for [the first check](#the-first-check). A script has this line at most once. |
| `outside-transaction` | An attribute of a statement: the database refuses it inside a transaction. A runner with autocommit sends it like any other. |
| `label="<text>"` | An attribute of a statement: what it belongs to. The text has no double quote. |
| `veto` | An attribute of a statement, in a script of the format 2: the statement takes back what the run did before it. See [A statement that takes back](#a-statement-that-takes-back). |

- A statement is everything between its marker line and the next one: semicolons, blocks in dollar quotes, empty lines and comment lines are part of it. Empty lines before the first and after the last line of the statement are not sent. Line breaks inside a statement are sent as LF.
- The first line must be the line with the format. After it, a line that is no marker line and stands before the first marker is an error, unless it is empty. An unknown marker is an error. A second `-- @migace finally` is an error, and so is a second `-- @migace stored-fingerprint`. A guard that is followed by a marker other than `-- @migace statement` is an error. Each of them names the line, and nothing is sent.
- The line `-- @migace fingerprint <value>` carries the fingerprint of the script. A runner does not read it. It is a line of its statement like any comment line and is sent with it: the script keeps it inside a text in dollar quotes and stores the value at the end of a run. Before the first marker it is text outside a statement, and an error like any other line there.
- The script contains nothing that only one client understands.

## The first check

A database that holds the fingerprint of a script has run that script without a failure, and the script would find nothing to do. A runner that has the [fingerprint file](#the-fingerprint-file) of the script finds that out with one query and sends no statement of the script.

1. The runner reads the fingerprint file before it sends anything. A file that is there and cannot be read, that has another `format` than `3`, that has no fingerprint in the known form, or whose `script` is not the file name of the script that was given, is an error: the runner refuses, and nothing is sent. A file that is missing is no error: the runner sends the script as without this check.
2. After the parameters, and before the first statement, the runner sends the query of the line `-- @migace stored-fingerprint`. The script wrote it: it reads the meta table of the ledger in the schema of the run, with the prefix of the script, and nothing else. It takes no lock and writes nothing. It gives no value when the last run of a script failed or did not end: then the fingerprint that the table holds is that of a run before.
3. If the answer is one row whose one value is the fingerprint of the file, the database is up to date. The runner passes the notice `The database is up to date: <fingerprint>.` to its caller, sends the statements after `-- @migace finally`, which put the session back, and ends with success. In a run with the parameter `phase` set to `start` the notice is `The phase start of this script has run on this database: <fingerprint>. The phase finish is a run of its own.`: a database that is started at the script gives the same answer as one that is finished at it, and only the second is up to date.
4. In every other case the runner sends the script as always: another value, no row, more than one row, a row without a value, or a query that the database refuses. A refused query is not reported: the script says what is wrong when it runs.
5. The runner does not ask, and sends the script, when the parameter `replace_objects` is `all`, when its caller told it to send the script always, and when the script has no line `-- @migace stored-fingerprint`.

## A statement that takes back

A script with phases has one statement with the attribute `veto`. It stands behind the statement that marks the phase `finish` in the database, and it takes that mark back. A runner never sends it as a matter of course.

1. Without a caller to ask, the runner sends neither the statement nor its guard, and goes on.
2. With a caller to ask, the runner sends the guard of the statement first, if it has one. The guard says whether the run is at the point where something can be taken back. If it says no, the caller is not asked, the statement is not sent, and the run goes on.
3. Otherwise the runner asks its caller. If the caller agrees, the statement is not sent and the run goes on.
4. If the caller refuses, with a reason, the runner sends the statement, sends nothing more of the main part, sends the statements after `-- @migace finally`, and ends with an error whose message is the reason of the caller.

The caller is what the user of the runner gives it for this question: in the Java library `MigAce.veto(…)`, in the reference runner the option `veto`. It looks at what the script cannot see, such as the instances of the application that still run.

## The phase of a run

A script with phases knows the parameter `phase`: `start`, `finish` or `all`, and `all` without it. It is a parameter like any other; a runner only passes it on. A script without phases does not know it and refuses it like any unknown parameter. The query of [the first check](#the-first-check) of such a script answers for the phase of the run: with the fingerprint of the script when nothing is left for that phase.

## The fingerprint file

A build writes a JSON file next to the script, with the name of the script and `.json` in place of `.sql`. An application reads the fingerprint that it expects from this file and compares it with the value of the key `fingerprint` in the meta table of the ledger. `fingerprint-file.schema.json` is the schema of the file; it is a copy of the one that `mig schemas` writes into a project, and a test keeps the two the same.

| Key | Meaning |
|---|---|
| `$schema` | Only in a file that stands inside the project folder: where an editor finds the schema of the file, as a path relative to the file. A reader reads over it. |
| `fingerprint` | `s1:` and the SHA-256 digest, in hexadecimal digits, of the script without its fingerprint line and the line end of that line. |
| `release` | Only where the build knows it: the release whose release file holds this fingerprint, the newest when several do. A script that was built between two releases has none. |
| `script` | The file name of the script, without a folder. |
| `ledger-prefix` | The start of the names of the tables of the ledger: small letters, digits and `_`. The meta table is `<ledger-prefix>meta`. |
| `name` | Only for a project that names its setup: the `name` of `migace.yaml`. In a cluster, every pod that uses the schema carries it as the value of the label `migace.openbrod.org/setup`. |
| `compatible` | Only for a script with phases: the list of the releases from which its phase `start` may run, the oldest first. Each entry is an object with the `fingerprint` of the script of that release and, where it is known, its name as `release`. A reader that does not need the list reads over it. |
| `format` | The version of the form of this file: `3`. |

The keys stand in this order, with two spaces of indent, LF line ends and a line end at the end of the file.

A message that names a release from this file names it with its fingerprint, `1.0.0 (s1:…)`, and never alone: two builds can carry the same version, and the fingerprint is what proves which script a build holds. Where the file has no name for a fingerprint, the fingerprint stands alone.

## The status query

A build writes a third file next to the script, with the name of the script and `.status.sql` in place of `.sql`. It holds one query that only reads. A runner that tells a host what a script would still do on a database sends it, after the parameter `schema` of the run, and prints its rows; it sends nothing else of the script. An application does not need the file, and a JAR does not carry it.

The query gives one row for every part of the script, in the order of the script, with four texts:

| Column | Meaning |
|---|---|
| `phase` | `start` or `finish` for a script with phases, `all` for one without. |
| `snippet` | The name of the snippet. |
| `part` | The name of the part. |
| `state` | `done`: the ledger of the schema records its last step as done, also under a former name. `failed`: its last try failed or never ended. `retired`: the script does not run it. `to run`: everything else, also in a schema without a ledger. |

The script writes the query, because only the script knows its ledger. A runner knows nothing of the tables of the ledger besides the meta table of the check.

## The check at the start of an application

An application that does not run the script can still learn whether its schema is at the state of its build. It needs `usage` on the schema and `select` on the meta table, and nothing else. It reads four rows of the meta table, with a statement that it builds from the schema and the `ledger-prefix` of the fingerprint file:

```sql
select key, value from "<schema>"."<ledger-prefix>meta" where key in ('fingerprint', 'run', 'phase', 'phase-run')
```

| Key of the meta table | Value |
|---|---|
| `fingerprint` | The fingerprint of the script of the last run without a failure. |
| `run` | The state of the last run: `running`, `done`, `failed` or `no lock`. Behind `: ` stands where the run is, where it failed, or where it gave up at a lock, as `<snippet>, part <part>`; a failure outside a part has no such place. The value is written when a part or an object starts, never at the start of a run: a run that finds nothing to do leaves it as it is. A run that ended without a word stays `running`. A ledger that an earlier version of the script wrote has no such row. |

| `phase` | Only in a database of a script with phases: how far an upgrade is. `started <fingerprint>`, `finishing <fingerprint>` or `finished <fingerprint>`. While an upgrade is started, `fingerprint` is still that of the release before; with the mark `finishing` it becomes that of the new release. |
| `phase-run` | The state of the last run of one phase, in the forms of `run`. A run of one phase leaves `run` as it is, so that the instances of the release before pass their check while `start` runs and after a part of it failed. |

The schema is at the state of the build when `run` is `done` or missing, and `fingerprint` is the fingerprint of the file or `phase` is `started` with it. When neither holds and `phase-run` is `running` or `failed`, the phase `start` of the next release has not ended: the message says that, with the snippet and the part. The Java library does this in `MigAceCheck`; see `clients/java/README.md`.

### The lock of a run is the truth

Whether a run is going on is said by the advisory lock of the run, not by a row of a table. A run holds the lock from its first statement to its last, for its schema: the key is `(1296648001 << 32) | <oid of the schema>`. PostgreSQL takes the lock away when the session of the run ends, however it ends. The rows `run` and `phase-run` say where a run is or was, for the messages.

So a check that reads `running` asks for the lock, with one statement that does not block and that gives the lock back at once when it gets it:

```sql
select case when pg_try_advisory_lock_shared(k.key) then not pg_advisory_unlock_shared(k.key) else true end
from (select (1296648001::bigint << 32) | s.oid::bigint as key from pg_catalog.pg_namespace s where s.nspname = '<schema>') k
```

| The row says | The lock is | What it means |
|---|---|---|
| `running` | held | A run is going on. The check fails and says so, or waits: see below. |
| `running` | free | The run is over and could not say so: its session was lost, or its process was stopped. The check reports a run that ended without a word, at that part. The next run goes on there. |
| anything else | not asked | The check asks for no lock. |

The check needs no right for this statement. It sets nothing in the session and leaves no lock behind, also inside a transaction of the caller. Until M7.19 the check took no lock at all and read `running` as "wait or try again".

**Waiting.** An application that migrates at its start waits for a run of another instance: before it sends the script, and when its check meets a run. It asks for the lock with the statement above, pauses a tenth of a second and asks again, each time in a transaction of its own that ends. It does not use the call that blocks: a session that blocks in `pg_advisory_lock` keeps a transaction open, and `create index concurrently` of the run waits for every older transaction, so the two would wait for each other. For the same reason nothing is waited for inside a transaction of the caller. By default the wait has no limit; with a limit the call fails and says that the application is to be started again when the migration has finished. A check alone does not wait unless it is told to.

**A pooler.** All of this needs a session of its own. Behind a pooler in transaction mode every transaction of a client gets the next free backend, and a lock of a session belongs to the backend: another client is given the same lock, and the lock stays held after the run is over. The script also keeps its state in settings of its session, and fails there. So a run, a check and a waiting instance connect to the server itself, or through a pooler in session mode.

## The cases

`cases/` holds one JSON file per case. `case.schema.json` is the schema of a case; a test checks every case against it. Every runner runs every case against a scripted database, without a real one.

| Key | Meaning |
|---|---|
| `description` | What the case shows. |
| `script` | The text of the script file, with its line endings. |
| `scriptName` | The file name of the script, without a folder. Without it: `migration-script-pg.sql`. |
| `fingerprintFile` | The text of the fingerprint file next to the script. Without this key there is no such file. |
| `always` | The caller told the runner to send the script always. |
| `parameters` | The parameters of the run, in the order in which they are sent. |
| `answers` | What the scripted database answers. The first entry answers the first statement that is sent, parameters included. A statement without an entry succeeds. |
| `answers[].rows` | The rows of the result. Each row is a list of values. Only a guard query has rows. |
| `answers[].notices` | Notices that the database sends while the statement runs. |
| `answers[].error` | The statement fails with this `code` and `message`, after its notices. |
| `expected.outcome` | `success`, `failure` (a statement or a guard failed) or `refused` (the runner did not accept the script). |
| `expected.sent` | The statements that reach the database, in order. |
| `expected.notices` | The notices that reach the caller, in order. Missing means none. |
| `expected.error.message` | The exact message of the reported error. |
| `expected.error.code` | The code of the database that the reported error carries. |
| `expected.error.mentions` | Texts that the message must contain, where its wording is left to the runner: for example the number of a line. |

## Runners

| Runner | Where | Its test of the cases |
|---|---|---|
| Reference runner, TypeScript | `databases/postgresql/src/runner.ts` | `databases/postgresql/test/contract.test.ts` |
| Java library and command line | `clients/java/` | `clients/java/src/test/java/…/ContractTest.java` |

To add a runner, add a folder under `clients/` and a test that plays every file of `cases/`.
