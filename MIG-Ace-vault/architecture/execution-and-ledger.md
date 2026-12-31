---
type: architecture
status: mixed
---

# Execution and ledger

## Migration script

- The build produces one static script per dialect, for example `migration-script-pg.sql`. The script contains all logic: ledger, conditions, retries, batching, and the fingerprint that it stores at its end. **[direction]**
- The script can be run repeatedly. Only missing steps are executed. **[decided]**
- Supporting another database means writing another compiler target. **[direction]**
- The compiler first produces an intermediate plan (statements plus control data). The script is one rendering of that plan. **[direction]**

## One schema

A run works in the schema of the migration and in no other. **[decided]** Its ledger, its lock and every object it changes belong to that schema. Nothing of another schema is read or written, also when that schema has a ledger of its own. Schemas that a run has to see, for example one with tables that several applications share, are named by the parameter `migace.extra_schemas`. After a run the session is as it was before: its search path, its settings, no lock and no function of MIG-Ace. Built with [M4.4](../specs/m4-4-corrections.md):

- The search path of a run is the schema of the migration, then the schemas of `migace.extra_schemas`, in their order. The session's own path is saved at the start and set back at the end.
- The script names its ledger tables with their schema. A ledger in a schema of `migace.extra_schemas` is neither read nor written.
- The lock of a run is `pg_try_advisory_lock` with one key of 64 bits: the letters `MIGA` in the upper half, the number (`oid`) of the schema in the lower half. Two schemas of one database never share it. No hash is used.

## Inside the script

How the script reaches its behaviour with an adapter that has no logic. **[direction]** The first implementation may change details where a test shows a problem; the reason is then written here.

- **One statement, one transaction.** The adapter sends every statement on its own with autocommit on.
- **The start.** The script takes the lock, creates or upgrades the ledger, creates its helper functions for this session only, and writes the row of the run.
- **One step of a part is one statement of the script.** It is a block that:
  1. does nothing if an earlier step failed in this run, or if the ledger says this step is done;
  2. decides `when` before the first step, and `verify-before`;
  3. runs the statement of the step;
  4. checks `verify-after` after the last step;
  5. writes the result into the ledger.

  The statement and its record are committed together. A step is done completely, with its record, or not at all.
- **The start of every try is committed before its statement runs** (since M4.4). A step inside a transaction is two statements: a call that decides and writes the row of the try with the state `started`, and a call that runs the statement and ends that row. A try whose session, server or computer ended in the middle keeps its row with `started`. The next run marks it `abandoned`, writes a line into the log, and starts a try of its own. The two rows stay apart.
- **A failure is caught inside the block.** The block undoes its statement, writes the error with all details into the ledger, marks the run as failed in a session setting, and ends without an error. Every later block then does nothing. The last statement of the script raises the error, and the adapter reports it. This is how the ledger gets the full error from an adapter that only stops.
- **A part with several steps** is several such blocks. After a failure the next run continues at the step that failed, not at the first one.
- **A statement that cannot run inside a block**, such as `create index concurrently`, is sent as it is. A guard query before it decides whether it runs and records the start; a statement after it records the end. If it fails, the adapter stops; the ledger shows a step that started and did not end. The next run first removes what the failed attempt left, such as an invalid index, and repeats the step.
- **A connection that is lost** rolls back the current step. Its try stays `started`, so the next run marks it `abandoned` and runs the step again.
- **Progress** is reported with notices: one line per part that ran, was skipped or failed.

### The format of the script

The script is a text file with LF line endings that `psql` runs, since [M7.21](../specs/m7-21-a-script-that-psql-runs.md): **[decided]** by the owner on 28 December 2026, a database administrator can run a release with `psql` and no tool of MIG-Ace. A statement ends with a line that holds `;` alone, and the lines that decide what is sent are those of `psql`. A runner reads the file line by line and needs to know nothing of SQL. Fixed by the client contract, `clients/contract/README.md`.

| Line | Meaning |
|---|---|
| `-- @migace script format=3` | The first line. It names the version of this format. A runner refuses a version it does not know, also the formats 1 and 2, which had marker lines of MIG-Ace. |
| `\set ON_ERROR_STOP on`, `\set AUTOCOMMIT on` | What `psql` needs to run the script as a runner does: it stops at the first error, and every statement is a transaction of its own. |
| a line that holds `;` alone | Ends a statement. |
| a line that holds `\gset` alone | Ends a query whose one row becomes variables, one for each column. |
| `\if :migace_guard` … `\endif` | The statement between them is sent when the query before it answered true. Together with that query this is a guard: before a statement that the database refuses inside a transaction. |
| `\set migace_veto false`, `\if :migace_veto` … `\endif` | The statements that take the mark of the phase `finish` back. `psql` never sends them; a runner with a caller asks its caller there. |
| `-- @migace label="<text>"` | Says what the next statement belongs to. A runner puts it in front of the message of an error of that statement. A comment for `psql`. |
| `-- @migace finally` | The statements after it are sent by a runner also after an error. They set the session back: its search path and limits, the lock, the functions and the settings of the run. `psql` ends at the first error, and its session with it. |
| `-- @migace stored-fingerprint <query>` | The query of the first check of a runner. A comment for `psql`. |

- Parameters of a run are session settings `migace.<name>`, and `migace.parameters` lists their names. A runner sets them before the first statement; an administrator with `psql` gives them with `PGOPTIONS` or with `set`. The script refuses a name it does not know, a name of the list without a value, and a parameter with a value that the list does not name. `migace.schema` is the schema of the migration.
- The script contains nothing that only one client understands, beside the two last lines of the table.
- No text of a snippet can be taken for a line of the script. A statement of a part is a text literal inside a call of a function of the script; a quote in it is doubled, and a text with a line that holds `;` alone or starts with a backslash is written with escapes, on one line. The one statement that stands in the script as it is, `create index concurrently`, is read as `psql` would read it when the script is written, and refused when `psql` would not take it for one statement.

Parameters of a run. Their names are provisional. **[direction]**

| Session setting | Meaning | Default |
|---|---|---|
| `migace.schema` | The schema of the migration. | the current schema of the session |
| `migace.extra_schemas` | Further schemas that the run sees, separated by commas, for example the schema of an extension. They come after the schema of the migration in the search path. | none |
| `migace.lock_timeout` | How long one wait for a lock may take. | `500ms` (decided on 31 December 2026, question 175; `5s` before) |
| `migace.lock_attempts` | How often a step is tried when it got no lock, before the run gives up. | `0`, no limit (since M7.19) |
| `migace.lock_pause` | The pause between two attempts. | `5s` |
| `migace.lock_report` | How often a step that waits for a lock says so. | `1min` |
| `migace.statement_timeout` | How long one statement of the script may take. A step inside a transaction is one statement with all its attempts, so its waits for locks count. | `0` |
| `migace.replace_objects` | `all` replaces every view, function, procedure and trigger, whatever the checksums in the ledger say. For a change somebody made by hand on the server. | none |

`0` means no limit, for each of the limits. One wait is short: every statement of the application queues behind a migration that waits for a lock, so one wait stays at seconds. **[decided]** on 2026-11-23. The number of attempts has no limit by default: waiting is not a broken state, and the default is to wait as long as it takes. **[decided]** by the owner on 27 December 2026 (question 154, [M7.19](../specs/m7-19-waiting-for-a-run.md)); until then the default was 90 attempts, fifteen minutes. A step that waits says so when the waiting starts, with the session that holds the lock, and then once a minute. With a limit, the run ends when it is reached, with the outcome `gave up at a lock` in the table of runs and `no lock: <snippet>, part <part>` under the key `run` of the meta table, and says that nothing is wrong with the database. Such a run, and a run that ended without a word, break no installation: the next run, of this or of a later script, goes on at that part.

- The limits are set for the session after the lock of the run, so they hold for a statement outside a transaction as well. The last part of the script sets the values of the session back. A statement outside a transaction is not tried again in the same run. On PostgreSQL 18, `create index concurrently` obeys `lock_timeout` while it waits for older transactions (measured in [M4.4](../journal/2026-11-28-m4-4-corrections.md)).
- A parameter that the script does not know stops the run before it changes anything, and the message lists the parameters. A session cannot list its settings of this kind, so a runner sends the names of the parameters it set as one more setting, `migace.parameters`.

A step that got no lock writes a ledger row with the state `no lock` for every attempt. When the last attempt fails, the run ends with a failure that names the snippet, the part and the tables that other sessions hold locks on. The row of the try and the log also name, for every session that holds such a lock, its process number, its user, the name of its application, the kind of lock and the start of its transaction. The text of its statement is not stored: it can hold data of persons.

**Former names** (since [M4.5](../specs/m4-5-former-names.md)):

- The rows of a part keep the name they were written with. A part is found in the ledger by its present name and by every name under `former-names`: a step done under an old name is done, a step that failed continues under the new name, and `ran` is true. A snippet is found by its `uid`; its former slugs matter only for conditions.
- The first run that meets rows under a former name writes one line into the log, event `renamed`: the part is the new name, the message the old one.
- Before the first part of a snippet, the script looks for done rows of a part that it does not know by any name. A notice reports the unknown part, and the run goes on, whether the snippet has a part that did not run or not: a part is found in the ledger by its name or by one of its `former-names`, and one that is not found is a new part and runs (question 178, M7.32-AC-26). Nothing stops. Where the question belongs, at the build, the guard of released snippets says for a snippet that lacks a part and has a new one that an installation which ran the one runs the other as a new part.

States of a row of the part-run table: `started`, `done`, `failed`, `skipped`, `no lock`, `abandoned`.

The log table has one line per event, with the columns `event`, `snippet_name`, `part`, `step` and `message`. Events: `run started`, `waited` (for the lock of another run), `renamed`, `started`, `done`, `failed`, `skipped`, `no lock`, `attempt` (a further attempt after `no lock`), `abandoned`, `run ended` (with the outcome). The log of the first bookshop run is the committed file `migql/test/script/bookshop-first-run-log.txt`.

The contract in full, with its cases as data, is in `clients/contract/README.md`. Fixed there in M4.3: the first line of a script names the version of the format, and a runner refuses a version it does not know; a guard query answers with exactly one row that holds true or false, and any other answer is an error; a runner reads the whole script before it sends anything.

Rights. **[direction]**

- The script runs as the owner of the schema. It needs no superuser. It creates its ledger tables in the schema and its functions for the session only.
- An application that checks the fingerprint at its start needs `usage` on the schema and `select` on the meta table (`mig_meta`). It needs no right on the other ledger tables.

What the first implementation does differently from the list above, and why:

- **Waiting for the lock of the run is a loop.** A plain call of `pg_advisory_lock` keeps a transaction open while it waits. `create index concurrently` of the run that holds the lock waits for every older transaction, so the two waited for each other and PostgreSQL ended one of them. The script now tries the lock, ends its transaction, pauses and tries again.

- **A step is a call, not a block.** The logic of a step is in functions that the script creates for the session (`pg_temp.migace_step` and others). A step is then one short `select`, and the statement of the part is an argument. This keeps the script small and makes hostile text harmless.
- **The search path** is the schema of the migration and the schemas of `migace.extra_schemas`, nothing else. Until M4.4 it kept what the session had behind it; the [review](../journal/2026-11-22-review-of-m3-1-to-m4-3.md) showed that a run then used the ledger of another schema.
- **The end of a run** is a part of its own, after `-- @migace finally`. The runner sends it also after an error. Until M4.4 the lock was released by a statement that a failure outside a transaction never reached.
- **The tables of the ledger are named with their schema**, which is known only when the script runs. A statement that names them is sent as the text of an `execute`, and the name of the schema is put in first.
- **A statement outside a transaction** is three entries: a guard that decides and records the start, the statement, and a call that records the end.

### Checksum of a part

The ledger and the release files store a checksum for every part.

- **A checksum names the version of its rule:** `v1:9f3e…`. The number is the version of the rule below, the rest is the value. **[decided]**
- **Rule `v1`:** the checksum is computed from the tokens of the part as the author wrote it. White space and comments do not count. The case of a keyword does not count, except for the keywords that can be names: the words marked "yes" in [Keywords and names](../migql/keywords.md). Such a word counts with its characters wherever it stands, also where it is a keyword: `update t …` and `UPDATE t …` differ. Everything else counts, also the choice between two spellings of the same thing. **[direction]**
- **A name counts with its characters**, also when the word is a keyword elsewhere, and quotes around a name do not count: `value` and `Value` differ, `Price` and `"Price"` are the same. **[decided]** In the code, a plain name, a name in quotes without its quotes, and a keyword that can be a name are all counted as a name. Built with [M4.4](../specs/m4-4-corrections.md).
- **The name of a part, its `former-names` and its `retired` do not count** (since M4.5). They say how the part is found and treated, not what it does. No checksum of the committed list changed with this.
- **`batch`, `expect-rows`, `verify-before` and `verify-after` do not count either.** **[decided]** on 2026-12-04, see [Answers after M4.7](../decisions/answers-after-m4-7.md). They say how a part runs and when it stops. For the first two this holds since M4.7. For the checks it changes checksums of the committed list. They change within rule `v1`, and the list is written again once more, with [M4.8](../specs/m4-8-corrections.md): no database outside the tests holds them. From the first public release on, a rule never changes.
- **The committed list of checksums was written again on 2026-11-28**, for this rule, and is written again once with M4.8. After that the list only grows.
- It is not computed from the syntax tree: a change of the grammar or the parser in a newer MIG-Ace must not change a checksum. It is not computed from the generated SQL: a newer MIG-Ace may generate better SQL for the same part.
- The text of a `native` part is taken as it is, without the white space at the ends of lines.
- **A rule never changes.** A different rule gets a new version number, and every earlier version stays in the code, so that a checksum written years ago can still be computed and compared. **[decided]**

Two tests guard this. **[decided]**

1. **In MIG-Ace:** a committed list holds the checksum of every example of the catalogue and of the bookshop snippets. A test fails when one of them changes. The list only grows.
2. **In every project:** the build compares the parts of released snippets with the checksums in the release files. After an upgrade of MIG-Ace this is the proof that the checksums of the project are still the same. When parts differ that nobody edited, the message says that this is a defect of MIG-Ace and names the versions.

## Adapters

The script is executed through a JDBC connection or an equally thin adapter in another language. **[decided]** An adapter contains no logic. Its contract: **[direction]**

1. One connection with autocommit on.
2. Send one statement at a time. Statements are separated by a marker line, so the adapter needs no SQL parsing.
3. A marker can carry a guard query. The adapter runs the following statement only if the query returns true. This is needed for statements that cannot run inside a block, such as `create index concurrently`.
4. Stop at the first error and report failure.
5. Print server notices.

Run-time parameters such as the object exclusion patterns are passed as session settings.

For Java, the adapter is a small library. **[decided]**

- The build puts the migration script into the application's JAR as a resource.
- The script and its fingerprint file are at `META-INF/migace/` of the class path; the Gradle plugin puts them there ([M9.3](../specs/m9-3-gradle-plugin.md)). One call reads them from there, sends the script when the database does not hold its fingerprint, and verifies: `MigAce.forSchema(dataSource, "public").migrateIfRequired()` ([M9.2](../specs/m9-2-start-check-for-java.md)). A script at another place is run with `MigAce.fromJar(SomeClassFromTheJar.class, "/…/migration-script-pg.sql")`. The exact API is provisional. **[direction]**
- The same library works as a command-line program for teams that migrate as a separate step. **[direction]**

## Ledger

The ledger is a set of detailed protocol tables. **[decided]** Table names are provisional. **[direction]**

| Table | Content |
|---|---|
| run | one row per invocation: time, outcome, and the fingerprint of the script that ran, from the start of the run, also when it fails (since format 4) |
| snippet | state per snippet: pending, running, done, failed, skipped, retired, included |
| part run | every attempt of every part: executed SQL, checksum, timing, full error |
| batch | progress of batched data statements, so an interrupted run resumes: the last key, the portions and the rows so far (since format 3) |
| meta | format of the ledger, state of an install, the fingerprint of the script that ran last without a failure, the state of the last run under the key `run` (since M9.2), and for a script with phases the keys `phase`, `phase-run` and `fingerprint-before` (since M7.8) |
| log | event log, correlated by run |
| object | the views, functions, procedures and triggers that MIG-Ace installed: kind, identity, checksum, when and by which run (since format 2) |

The ledger lives in the migrated schema, so a dump of the schema carries its history. **[direction]**

## Application start

**The first check of a launcher** ([M7.6](../specs/m7-6-fingerprint-in-the-run-and-the-launcher.md)). A runner that has the fingerprint file of the script asks the database before it sends the script, with the query that the script carries behind the line `-- @migace stored-fingerprint`. When the database holds the fingerprint of the script, no statement of the script is sent. The query reads the meta table of the ledger in the schema of the run, takes no lock and writes nothing. The rules are part of the [client contract](../../clients/contract/README.md). The proof never uses the check. **[decided]** that a launcher may do the first check; the rules are **[direction]**.

The application compares its expected fingerprint with the one stored by the last successful migration and refuses to start on a mismatch that is not in the compatible set. **[decided]**

**The state of the last run** ([M9.2](../specs/m9-2-start-check-for-java.md)). The script writes it into the meta table under the key `run`: `running` when the run starts, `running: <snippet>, part <part>` when a try of a part starts, and at the end `done` or `failed`, the second with `: <snippet>, part <part>` when a part or a replaceable object failed. A run that ended in the middle stays `running`. So an application that may read the meta table alone knows a failed run. **[decided]** that the script writes the state there; the form of the value is **[direction]**. The first check of a launcher gives no fingerprint when the state is not `done`: after a failed run of the same script the script is sent again. The format of the ledger stays 4: the key is a new row, and a ledger without it is judged by its fingerprint alone.

**The state of the phases** ([M7.8](../specs/m7-8-phases-in-the-script.md)). A script of a project with `ha.enabled` knows the parameter `phase`. It writes into the meta table:

| Key | Value | Written |
|---|---|---|
| `phase` | `started <fingerprint>`, `finishing <fingerprint>`, `finished <fingerprint>` | `started` with the end of the phase `start`; `finishing` by the first statement of the phase `finish`, in a transaction of its own; `finished` with the end of `finish` and of a run without a phase |
| `fingerprint` | what the check of every release compares | by the mark `finishing`, and at the end of a run without a phase. The phase `start` leaves it: the instances of the release before read their own fingerprint until `finish` begins |
| `fingerprint-before` | the fingerprint before the mark `finishing` | by the mark; removed at `finished`. With it the mark can be taken back |
| `phase-run` | the state of the last run of one phase, in the forms of `run` | by `start` and `finish`. They leave `run` as it is: the check of the release before reads `run` |

A database without the key `phase` was brought up to date by a script without phases: it counts as finished at the fingerprint it holds, when its last run is done. The rules of `start` and `finish` are in [Upgrade phases](upgrade-phases.md). The names of the keys and the form of their values are **[direction]**.

The fingerprint file of the script names the prefix of the ledger since its format 2 (`ledger-prefix`), so that the application finds the meta table: it builds one `select` from the schema it was given and that prefix. **[decided]** that the metadata file carries what the application needs.

The fingerprint is the digest of the migration script ([Desired schema and model](desired-schema-and-model.md#fingerprint)). The application reads the expected one from the JSON file that the build writes next to the script. A run without a failure stores the fingerprint of its script in the meta table, also a run that had nothing to do: after an upgrade of MIG-Ace alone the new script has another fingerprint, and one run of it is enough. A run with a failure leaves the stored one as it was.

## Initialisation: the start of every run

There is no separate initialisation step and no second script. The migration script creates and upgrades its own ledger. **[direction]**

Every run starts the same way: **[direction]**

1. Take a session-level advisory lock. A second runner that starts at the same time waits, and then finds nothing left to do.
2. Look at the database and choose one of three paths.

| The script finds | Path |
|---|---|
| A ledger | **Migrate.** Bring the ledger tables to the current format if needed, then apply what is missing. |
| No ledger and no objects | **Install.** Create the ledger, run the content of `schema/` directly, record every snippet as `included`, store the fingerprint. |
| No ledger, but objects | **Stop.** The database is not managed by MIG-Ace. Nothing is changed. |

**Install** **[direction]**, built with [M4.6](../specs/m4-6-install-and-replaceable-objects.md):
- **An install is allowed by the caller.** **[decided]** that a parameter of the call controls it, [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round; its name and default are **[direction]**, [M7.14](../specs/m7-14-ways-to-run-start.md). The parameter `install=yes` of the script, `--install` of the runners, `installIfEmpty()` of the Java API. Without it a run on an empty schema, with no ledger and no table, changes nothing and stops, naming the database, the schema and the parameter: an upgrade that is pointed at a wrong, empty database must not quietly build a schema on which the application starts without its data. A database with a ledger ignores the parameter, and so does an install that failed in the middle. The proof of `mig test` builds its own databases and always installs. The chart gives the permission on `helm install` and not on `helm upgrade`.

- Before the ledger, a run checks that every extension that `schema/` names exists, and stops before it changes anything when one is missing. A run never creates an extension.
- *No ledger* means: no meta table of the prefix in the schema of the migration. *Objects* are tables, views, materialized views, sequences, foreign tables, functions, procedures, enumerations, domains and ranges of that schema; those of an extension do not count. The stop names up to ten of them.
- The install creates the ledger and stores `install = started` in the meta table. Every statement of `schema/` that is no replaceable object is a step of the snippet `@install`, part = file, one step per statement, so an install that fails continues at the statement that failed. The next run sees `install = started` and goes on installing. At the end the meta table holds `install = done`.
- The replaceable objects are created by the same phase that later replaces them, after the (here: skipped) snippets.

- A new database gets the desired schema directly. No snippet runs. Every snippet is recorded with the state `included`, so it never runs later.
- This is safe because the proof loop shows that migrating and installing produce the same schema (step 6 of the [proof loop](proof-loop.md)).
- The script therefore contains the statements of `schema/` in addition to the snippets. They are guarded by the "database was empty" result of step 2.
- A part of an `included` snippet did not run on this database. A condition `ran` is false for it. **[decided]**
- Rows that the application needs from the start (reference data) come from `insert` statements in `schema/` on this path, and from snippets on the migrate path. How the two are kept equal is an [open question](../questions/open-questions.md).

**Adopt** **[open]**, deferred

- A database that existed before MIG-Ace has objects and no ledger. Taking such a database under the ledger is not part of the first version. A project starts with an install and imports its data afterwards. **[decided]**
- For later, see question 66 in [Open questions](../questions/open-questions.md): the tool will have no connection to such databases, so the comparison with a release would have to be code in the script that goes through the objects of the database.

**Ledger tables** **[direction]**

- The ledger has a format number, stored in the meta table. The script upgrades an older format. It stops on a format that is newer than the one it knows.
- Format 4 (M7.6) adds the fingerprint of the script to the row of a run. Runs from before have no value. Tested with a committed dump of a ledger of format 3.
- Format 3 (M4.7) adds the table of the batches and, to every try, the number of rows that a data part changed.
- Format 2 (M4.6) adds the table of the objects. A ledger of format 1 gets it at the start of the next run; this was the first real upgrade, tested with a database that the script of M4.5 left.
- Ledger tables live in the application's schema. They are excluded from comparison and fingerprint. Their name prefix is a project setting.
- The role that runs the migration needs the right to create objects in the schema. The application role needs read access to the meta table for the start-up check.
