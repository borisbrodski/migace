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

   The database cannot list the settings of a session that were set this way, so the script learns from this list which parameters were given. It refuses a name it does not know, a name of the list whose setting has no value, and a parameter that has a value and is not in the list. Without parameters, this statement is not sent.
4. With the **fingerprint file** of the script, it asks the database first: see [The first check](#the-first-check). Without the file this step is left out.
5. It acts on the **lines** of the script in order, as `psql` does: it sends a statement, it sends a query and keeps its answer as variables, and it leaves out what stands in an `\if` that does not hold. See [The script](#the-script).
6. At the **first error** it stops acting on the lines before the line `-- @migace finally`. It reports the error with the message and the code of the database. If the statement has a label, the label and `: ` stand in front of the message. An answer that the lines of `psql` cannot take is such an error, and so is a failed parameter.
7. Before the lines after `-- @migace finally`, it **tells the script what failed**, when the run stopped at an error of the database and such lines are there:

   ```sql
   select set_config('migace.error_code', '<code>', false), set_config('migace.error_message', '<message>', false)
   ```

   The code is that of the database, and the message is the message of the database alone: without the label of the statement and without what a driver puts around it, a single quote doubled. A statement outside a transaction, such as `create index concurrently`, fails where the script can record nothing; with this word the script records the failure in the row of its part, takes away what the statement left, and tells a wait that reached its limit from a failure. An error that the runner made itself, such as a guard without a clear answer, has no code and is not told. If this statement fails too, as on a session that is lost, the runner goes on. `psql` ends at the first error and sends nothing more: there the next run finds the try that did not end.
8. It then acts on the lines after the line **`-- @migace finally`**, in order, whether an error came or not. They put the session back as it was before the run. An error among them does not stop them: the runner goes on with the next line. It never hides the first error: the runner reports the first error of the whole run.
9. It passes the **notices** of the database to its caller, in the order in which they arrive.

## The script

A script is a text file that `psql` runs: `psql -X -f <script>` on a database does what a runner does with it, as far as `psql` can. Its line endings are LF or CRLF; a runner reads both. A runner reads it line by line, and needs to know nothing of SQL.

The first line is `-- @migace script format=3`. The number is the version of this contract. A runner refuses a number it does not know, also the formats `1` and `2` of earlier versions, which had marker lines of MIG-Ace in place of the lines of `psql`.

**Between two statements** a line is one of these:

| Line | Meaning |
|---|---|
| an empty line | Nothing. |
| a line that starts with `\` | A line of `psql`. A script has six of them, see below. Every other one is an error. |
| `-- @migace label="<text>"` | What the next statement or query belongs to, and no other: the text stands in front of its error. The text has no double quote. |
| `-- @migace finally` | The lines after this one are acted on also after an error. A script has this line at most once, and outside every `\if`. |
| `-- @migace stored-fingerprint <query>` | The rest of the line is a query that reads the fingerprint which the database holds. It is no statement of the script: a runner sends it only for [the first check](#the-first-check), and `psql` never. A script has this line at most once. |
| another line that starts with `-- @migace ` | An error. |
| every other line | The first line of a statement. |

For `psql` the lines that start with `-- @migace ` are comments.

**A statement** is every line from its first to the line before its end. Its end is a line that holds `;` alone: the statement is sent. Or its end is a line that holds `\gset` alone: the statement is a query, it is sent, and its answer becomes variables. Empty lines, comment lines, semicolons and blocks in dollar quotes are part of a statement; empty lines after its last line are not sent; line breaks inside it are sent as LF. Neither `;` nor `\gset` is sent.

- Inside a statement no line holds `;` alone, and no line starts with `\`. The script takes care of that: a text of a snippet with such a line is written with escapes, on one line (`E'first\n;\nlast'`). A runner that meets a line that starts with `\` inside a statement refuses the script.
- The line `-- @migace fingerprint <value>` carries the fingerprint of the script. A runner does not read it. It is a line of its statement like any comment line and is sent with it: the script keeps it inside a text in dollar quotes and stores the value at the end of a run. Between two statements it would be an unknown line, and an error.
- A statement that has no end when the script ends, an `\if` without its `\endif`, an `\endif`, `\else` or `\elif` without an `\if`, a second `\else`, an `\elif` behind an `\else`, a `\gset` without a query, a second `-- @migace finally` and one inside an `\if`: each is an error that names the line, and nothing is sent.

**The six lines of `psql`.** Each stands alone in its line.

| Line | What a runner does |
|---|---|
| `\gset` | Ends a query. The query must return exactly one row; no row and more than one row are errors, as in `psql`. Every column becomes a variable with the name of the column, which is made of letters, digits and underscores. Its value is the text of the column. A true column is `t` in `psql`; a runner may keep it as its driver hands it over, `t` or `true`, because an `\if` reads both. A column without a value takes the value of its variable away. |
| `\set <name> <value>` | Gives the variable a value. The first lines of a script are `\set ON_ERROR_STOP on` and `\set AUTOCOMMIT on`: with them `psql` stops at the first error and makes every statement a transaction of its own. A runner does both anyway and keeps the two as variables that nothing reads. |
| `\if <word>` | The lines up to the `\elif`, `\else` or `\endif` of this `\if` are acted on when the word is true. The word is a variable, written `:<name>`, or a value. |
| `\elif <word>` | The same, when no branch of this `\if` before it was taken. |
| `\else` | The lines up to the `\endif` are acted on when no branch before was taken. |
| `\endif` | Ends the `\if`. |

- True and false are read as `psql` reads them, without regard to case: `true`, `false`, `yes`, `no` and every start of one of them (`t`, `fa`, `y`), `on`, `off`, `of`, `1` and `0`.
- A word that is none of these, and a variable without a value, are errors of the run that name the line. `psql` prints an error there and goes on as if the word were false; the script never lets that happen, and a runner does not guess.
- Inside a branch that is not taken nothing is sent and nothing is asked: a query before `\gset` is not sent, `\set` sets nothing, and the word of an `\if` is not looked at. The lines are still read: a line that is no line of a script is an error there too.
- A runner puts no variable into a statement. `psql` would put the value of a variable in the place of `:<name>` in a statement, so no statement of a script has `:` before the name of a variable of the script or of `psql` itself.

**A guard** is these lines together: a query that returns true or false in the column `migace_guard`, `\gset`, `\if :migace_guard`, the guarded statement, `\endif`. The statement that the database refuses inside a transaction, such as `create index concurrently`, stands in the script as it is, behind such a guard; every other statement of a snippet is a text that a function of the script runs.

- The script contains nothing that only one client understands, beside the lines `-- @migace finally` and `-- @migace stored-fingerprint`, which `psql` reads as comments: `psql` ends at the first error, and its session with it, so nothing is left to put back; and it asks no question before it sends the script.

## The first check

A database that holds the fingerprint of a script has run that script without a failure, and the script would find nothing to do. A runner that has the [fingerprint file](#the-fingerprint-file) of the script finds that out with one query and sends no statement of the script.

1. The runner reads the fingerprint file before it sends anything. A file that is there and cannot be read, that has another `format` than `3`, that has no fingerprint in the known form, or whose `script` is not the file name of the script that was given, is an error: the runner refuses, and nothing is sent. A file that is missing is no error: the runner sends the script as without this check.
2. After the parameters, and before the first statement, the runner sends the query of the line `-- @migace stored-fingerprint`. The script wrote it: it reads the meta table of the ledger in the schema of the run, with the prefix of the script, and nothing else. It takes no lock and writes nothing. It gives no value when the last run of a script failed or did not end: then the fingerprint that the table holds is that of a run before.
3. If the answer is one row whose one value is the fingerprint of the file, the database is up to date. The runner passes the notice `The database is up to date: <fingerprint>.` to its caller, sends `select set_config('migace.nothing_sent', 'yes', false)`, with which the last statements of the script learn that no statement of the script ran in this session, and acts on the lines after `-- @migace finally`, which put the session back, and ends with success. In a run with the parameter `phase` set to `start` the notice is `The phase start of this script has run on this database: <fingerprint>. The phase finish is a run of its own.`: a database that is started at the script gives the same answer as one that is finished at it, and only the second is up to date.
4. In every other case the runner sends the script as always: another value, no row, more than one row, a row without a value, or a query that the database refuses. A refused query is not reported: the script says what is wrong when it runs.
5. The runner does not ask, and sends the script, when the parameter `replace_objects` is `all`, when the parameter `decide_again` is `yes`, when its caller told it to send the script always, and when the script has no line `-- @migace stored-fingerprint`.

## A statement that takes back

A script with phases has statements that take back what the run did before them. They stand behind the statement that marks the phase `finish` in the database, and they take that mark back. They are inside `\if :migace_veto`, and the line before that is `\set migace_veto false`: `psql` never sends them.

```
select pg_temp.migace_marked_now() as migace_guard
\gset
\if :migace_guard
\set migace_veto false
\if :migace_veto
select pg_temp.migace_take_back()
;
\endif
\endif
```

1. Without a caller to ask, a runner reads the variable as `psql` does: it is false, the statements are not sent, and the run goes on.
2. With a caller to ask, the runner asks its caller when it comes to the line `\if :migace_veto`, in place of reading the variable. It comes there only when the `\if` around it holds: that one says whether the run is at the point where something can be taken back.
3. If the caller agrees, the statements are not sent and the run goes on.
4. If the caller refuses, with a reason, the runner sends the statements up to the `\endif` of this `\if`, acts on nothing more before `-- @migace finally`, acts on the lines after it, and ends with an error whose message is the reason of the caller.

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

## A dry run

A script knows the parameter `dry_run`. With the value `yes` it walks through all its conditions, says what a run would do, and changes nothing: no row of the ledger, no key of the meta table, no object of the schema. A runner needs nothing for it but to pass the parameter on and to show the notices, and an administrator gets the same with `psql`. There is no third file next to the script, and the fingerprint file says nothing about single parts.

- The first notice is `A dry run: it says what a run of this script would do here, and changes nothing.`
- For every part of the script, in its order, one notice: `<snippet>, part <part>: ` and then `already done`, `retired, never runs: <reason>`, `would run`, `would run again: it failed at its last try`, `would run again: its last try did not end`, `would be tried: …` for a part with a condition behind a part that has not run, or `would be left out as the database is now, because this is not true: <condition>`. In a script with phases the notice ends with ` (phase start)` or ` (phase finish)`, and a part with steps in both phases has one notice for each.
- For every view, function, procedure and trigger that a run would change: `<kind> <name>: would be created`, `would be replaced` or `would be dropped`.
- The last notice starts with `Dry run` and ends with `Nothing was changed.` It says `nothing is left to run` only on a database that holds the fingerprint of the script. Where no part would run and a view, a function, a procedure or a trigger would change, it says so, and where only the fingerprint would be stored, it says that: a run that was stopped behind its last part has both left to do.
- The dry run takes the lock of the run in its shared form and waits for nothing: while a run goes on, it ends with an error that says so.
- From the moment its functions exist, the script holds its session read-only (`default_transaction_read_only`), so that the database itself refuses a write; its last statements give the session back.
- Where a run would stop before its first part, the dry run stops with the same error: a phase that is refused, an empty schema without the permission to install, a ledger of a newer version.
- It needs what every run needs to make its functions: the right for temporary objects in the database, and a server that takes writes. Without one of them it ends with an error that names it.

The command `status` of the Java runner reads these notices and sorts the parts by their phase (`Status` in `clients/java`). It names the objects that would change too, and says that nothing is left only where the database holds the fingerprint of the script: the meta table tells it.

## A database that has been further

A script ends at once, before it changes or stores anything, on a database that has been further than it: MIG-Ace has no way back to an older release, and an older script that ran there would replace the views of the newer release by its own and drop those that only the newer release has. The run fails at its last statement, as every refusal does, with the code `MA005`. A runner knows the refusal by that code and needs to know nothing else. The same holds for a run of one phase and for a dry run.

A database has been further when one of these holds:

- The meta table names the release or the fingerprint of the script under `releases`, the releases that the script of the database knew as older than itself. Not so when the database holds the fingerprint of the script, and not when the script names the fingerprint of the database among the releases before its own.
- The ledger has a part done, or a snippet that came with an install, whose `uid` is not among the snippets that the script ever had, the archived ones included.
- The meta table says under `phase` that another script has started or is finishing a rolling upgrade, and the release that the upgrade began from is the one of this script.

The message says what the database is at, what the script is, which of the two is older where that is known, and what to do. A runner reports it in the words of the script alone, without what a driver puts around the message of the server.

A runner that migrates at the start of an application and then checks the schema makes the check also after this refusal, and ends well when it passes: in a rolling upgrade before its phase `finish`, an instance of the release before is meant to run on a database that the newer release has started. It checks and does not migrate. Where the check does not pass, the refusal is the failure.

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

The check asks the catalog first whether the meta table is there and may be read, and with the same statement whether the server only reads (`pg_is_in_recovery()`). On a replica the message of a schema that is not at the state of the build says first that the server is a replica and may be behind its primary: nothing that the message says to run can run there. A replica that holds the fingerprint of the build passes like every other server. The lock of a run lives on the primary, so on a replica a row that says `running` counts as a run that is going on.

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
| `answers[].columns` | The names of the columns of the result, which `\gset` makes variables of. Without it they are `column0`, `column1` and so on. |
| `answers[].rows` | The rows of the result. Each row is a list of values. Only a query before `\gset` and the query of the stored fingerprint have rows. |
| `answers[].notices` | Notices that the database sends while the statement runs. |
| `answers[].error` | The statement fails with this `code` and `message`, after its notices. |
| `expected.outcome` | `success`, `failure` (a statement failed, or an answer was none that the lines of `psql` take) or `refused` (the runner did not accept the script). |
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
