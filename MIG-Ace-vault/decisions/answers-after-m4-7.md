---
type: decision
status: decided
date: 2026-12-04
---

# Answers after M4.7

## Context

The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) left questions 67, 68 and 72 to 74 for the project owner. 72 to 74 are about the draft spec [M4.7](../specs/m4-7-data-parts.md). The owner answered them on 4 December 2026, and in a second round on the same day answered the follow-up questions 78 to 80 and the open point on `verify-before` and `verify-after`.

## Decisions

| Topic | Decision |
|---|---|
| 67 Triggers during a run | A run switches off **no** trigger and no constraint. They all stay on, for the run as for every other session. An author who must switch a trigger off writes it in a part: `alter table … disable trigger …` and the part that enables it again. |
| 68 Functions in parts | A part calls no function of the project or of any other schema. Allowed are the functions that come with the database, and the **part API** of MIG-Ace. The build refuses every other call, also in native SQL, with PostgreSQL's own parser. |
| 72 The checksum | `batch`, `expect-rows`, `verify-before` and `verify-after` do not count for the checksum of a part, as `former-names` and `retired` do not. They say how a part runs and when it stops, not what it changes. How this reaches the checksums that exist is question 81. |
| 73, 80 `expect-rows` | The value of `expect-rows` is always a map with named bounds, never a number and never a range. The bounds are `exactly`, `at-least`, `at-most`, `more-than` and `less-than`. `exactly` stands alone. The others combine: one lower and one upper bound, `{ at-least: 0, at-most: 1000 }`. |
| 74 `expect-rows` and `batch` | A part with both keys is an error at build time. This holds for the prototype. Support for both together may come later. |
| 78 Which functions | The functions that come with PostgreSQL are allowed in native SQL. In MigQL the list of [Functions](../migql/functions.md) holds, as before; it grows with need. |
| 79 The part API | Questions about the schema as it is now, usable in `when`, `verify-before` and `verify-after` of every part. They are written like the three that MigQL has since M3: `table … exists`, `column … exists`, `index … exists`. The list is in [Functions](../migql/functions.md#the-part-api). |

### What follows

- **67.** Way (a) and way (b) of the [note on triggers](../journal/2026-11-27-triggers-during-a-run.md) are not built. A trigger of the project fires during a data part in the version of the older release, because replaceable objects are brought up to date after the snippets. That is accepted: it is how the older application, which keeps running, sees the data too.
- **68, 78.** Today the build refuses the functions and procedures of `schema/` in a part, see M4.6. The new rule is wider: in native SQL it refuses every function that does not come with PostgreSQL, also one of another schema or one that an administrator created. `upper`, `trim` and `coalesce` stay allowed. The bookshop and the website do not change.
- **68.** A function of the project in an index, a default or a constraint can therefore not be created by a snippet. That stays so. The install of such an object from `schema/` is not answered yet; it stays in question 68.
- **72.** The checksum of every part with `verify-before`, `verify-after`, `batch` or `expect-rows` changes. The bookshop has three snippets with such parts. Question 81 asks whether rule `v1` is changed once more or a rule `v2` is added.
- **79.** The questions are part of MigQL, not functions in the database. The generator writes them as queries of the catalogue, in the schema of the run, for every database it supports. Nothing is created in the database and nothing is left behind. A native statement cannot use them; its `when` can, because a condition is always MigQL.
- **73.** The form `0..1000` goes. The bookshop, the website and the grammar of M4.7 change. A range is written with two bounds.
- **74.** The count before the first portion, which the draft built, goes.

## Third round, 4 December 2026

The owner answered questions 75, 76, 77 and 81, and commented on 68.

| Topic | Decision |
|---|---|
| 81 The version of the checksum rule | Rule `v1` stays `v1`. The keys of question 72 are left out like `retired`. The committed list of checksums is written again once for the parts that have `verify-before` or `verify-after`; no database outside the tests holds such a checksum. |
| 75 A baseline | A baseline is a dump of a database state, and **it always has a ledger**. A baseline without one is an error. The first baseline of a project is made by MIG-Ace: install the schema of now with its ledger, in which every snippet is recorded as included; insert test rows into every table; dump. |
| 76 The scratch databases | The tool works on **PGlite in memory**, and for the prototype on nothing else. Every database of a command, the comparison included, is a PGlite instance in the process. Later, configurable: a pool of connections to prepared databases, or a connection with the right to create and drop schemas. |
| 77 Test rows | The proof uses the plain generated values. An LLM, where one is configured, may make the rows of a new baseline more realistic. That may take its time, because a baseline is made rarely; it never slows the work on a snippet. Changed in the fourth round: in the prototype. |
| 68 The part API | It must stay compatible with every older script and be generated anew by every run. It is: the questions are written into every statement where they are used, and nothing of them stays in the database. |

### What follows

- **81.** Question 81 asked whether the changed checksums need a second rule. They do not, because nobody depends on them yet. The rule that a rule never changes holds from the first public release on.
- **75.** A baseline is still a folder of SQL files in `baselines/<name>/`, loaded in the order of their names. The files are loaded by PGlite, not by `psql`. A dump with `COPY … FROM stdin`, the default of `pg_dump` on a server, cannot be loaded that way; it is an error with the hint `pg_dump --inserts`. A dump made by MIG-Ace with `pgDump` of `@electric-sql/pglite-tools` writes `insert` statements already. This was measured on 2026-12-04 with PGlite 0.5.17 and the tools 0.4.17.
- **75.** The command that makes a baseline is provisionally called `mig baseline`. Its rows are the generated rows of [M5.3](../specs/m5-3-test-data.md): a full and a minimal row for every table, in the order of the foreign keys.
- **76.** This replaces, for the tool, the answer to question 53 in [Answers after M4.3](answers-after-m4-3.md): the tool no longer looks for an installed PostgreSQL. The tests of MIG-Ace itself still run the script on installed servers, `npm run test:server`, because a project's production runs on a server.
- **76.** PGlite brings one major version of PostgreSQL: 0.5.17 is PostgreSQL 18.7, 0.6.1 is PostgreSQL 19.0. A project whose production runs another major version is proven on the version of PGlite. The setting `postgresql.version` says which version production has; when it differs from PGlite, every command warns.
- **76.** `@electric-sql/pglite-tools` becomes a dependency, from the same project and under the same licence (Apache-2.0) as PGlite. Its version must match PGlite: 0.4.17 for PGlite 0.5.17.

## Fourth round, 4 December 2026

| Topic | Decision |
|---|---|
| 68 Objects of `schema/` that use a function of the project | Moved behind the prototype. The build keeps refusing them. The new page [After the prototype](../after-the-prototype.md) collects such work. |
| 77 An LLM in the prototype | `mig baseline` asks a configured LLM for realistic rows. The tests use a fake that answers from a committed YAML file of questions and answers, so they run without a model. A connection to a real model is built; the owner gives the implementation session a local model for the tests that are run by hand. Spec: [M5.4](../specs/m5-4-llm-rows.md). |

The review added to 77, as **[direction]** in M5.4: only the schema is sent to the LLM, never a row; the LLM gives the plain columns and MIG-Ace the keys; every row is checked by the database; when the LLM fails, the baseline is made without its rows. The connection speaks the chat completions of OpenAI, which the usual local servers offer.

## Fifth round, 4 December 2026

Asked by the implementation session before M4.8: the build does not know the version of production before M5.1, so which built-in functions may a native part call?

| Topic | Decision |
|---|---|
| Which list of built-in functions | The project names the lowest version of PostgreSQL that it runs on, and native SQL is checked against the functions of that version. Until M5.1 brings `postgresql.version`, the generator takes the version as an option. |
| A spelling that marks a function as built in | Wanted if PostgreSQL has one, then no list would be needed. It has none: a call with `pg_catalog.` in front is still a call of a function that a superuser may have created in `pg_catalog`. So the check uses the committed lists of the catalogue, and `pg_catalog.` in front is checked against the same list (M4.8-AC-11). |
| How many lists | Two for now, PostgreSQL 15 and 18, which differ by functions that are new in 16 to 18, so that the code can be tested with a function that one version has and the other has not. A version between two lists is checked against the list below it. |
| Publishing | After M5.4 the vault and the website are brought up to date, and `main` and the website are published. |

## Can a native statement be kept from calling a function?

The owner asked whether calls can be prevented in native SQL too. The answer: at build time almost completely, at run time not reliably.

**At build time.** The build already reads every statement of a part with PostgreSQL's own parser, `libpg-query`: native statements, conditions and checks. It finds every call of a function and today reports those of `schema/` (`migql/generators/postgresql/schema-uses.ts`). The same walk can refuse every call that is not on a list of allowed functions.

- A `do` block is a gap today: its code is text, and the build only reports that it did not check it. `libpg-query` has a second parser for PL/pgSQL, `parsePlPgSQL`, which reads that text. Its statements can then be checked like any other.
- `execute` of a text that is built while the block runs cannot be checked by any parser. Such a part must be refused, or be allowed only with a marker that says the author takes the responsibility.

**What no parser sees.** A function that runs because of the statement, not because the statement names it: a trigger (it stays on, see 67), the default of a column, a check constraint, an operator or a cast that the project defined with a function of its own. These are not calls of the part. They are not refused.

**At run time.** PostgreSQL has no setting that forbids calls of functions for one session.

- Taking the right to execute away would also take it from the older application, which keeps running. It changes nothing for the owner of a function or a superuser.
- A search path without the schema of the project does not stop a name with its schema in front, and the parts must find their tables.
- Event triggers fire for changes of the schema, not for calls.
- `track_functions` with `pg_stat_user_functions` only counts calls afterwards, and needs a superuser to switch it on.

**Decided by the owner:** the check uses PostgreSQL's parser, at build time. `do` blocks are read with the PL/pgSQL parser. `execute` of a text built at run time is refused. The criteria are in [M4.8](../specs/m4-8-corrections.md).

## Rejected alternatives

| Rejected | Instead |
|---|---|
| A run switches the triggers of the project off for itself, with `session_replication_role` or `disable trigger user` | All triggers and constraints stay on. A part may switch a trigger off itself. |
| A function of the project is created before the snippets, so that a snippet can use it | No function in parts, except the part API |
| `expect-rows: 5` means exactly five; `expect-rows: 0..1000` is a range | Always a map with named bounds |
| With `batch`, `expect-rows` counts the rows before the first portion | Both keys together are an error at build time |
| A check at run time that keeps a session from calling functions | A check at build time |
| Part API functions named in camel case, such as `existsTable`, created in the database | Questions in MigQL, written like `table … exists`, generated as queries of the catalogue |
| A rule `v2` of the checksum for the keys that no longer count | Rule `v1` changed once more, before the first public release |
| A baseline without a ledger, taken as a database from before the first snippet | Every baseline has its ledger; MIG-Ace makes the first one |
| The tool starts a temporary server from the installed PostgreSQL | PGlite in memory |
