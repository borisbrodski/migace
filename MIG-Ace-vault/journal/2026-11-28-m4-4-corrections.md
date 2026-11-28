---
type: journal
date: 2026-11-28
milestones: [M4.4]
---

# M4.4 Corrections

What was found and chosen while [M4.4](../specs/m4-4-corrections.md) was built.

## Before the work: langium-tools 0.5.0 and Vitest 5

The steps in [langium-tools](../migql/langium-tools.md) were done first.

| | Before | After |
|---|---|---|
| langium-tools | 0.4.0 | 0.5.0 |
| Vitest and its coverage | 2.0.5 | 5.1.2 |
| Stryker | 8.7.1 | 10.1.1 |
| `npm audit` | 19 findings, 4 critical | 5 moderate, all brought by Stryker 10 (`minimatch`, `qs`), no fix available |

- **Issue #4 is fixed.** With 0.5.0, 77 tests failed at first: they asked to ignore parser errors, which until then came twice, and now there was nothing else. The option is removed, and the helper `error()` no longer names the source. A new test says that a syntax error comes once, from the parser, with its whole range.
- **The coverage of branches fell from 95.4 % to 93.9 %** with no change of the code. Since Vitest 4 the branches are counted from the syntax tree, not from V8's byte ranges. The limit is now 93 %, with the reason in `vitest.coverage.config.ts`. The option `all` no longer exists; `include` decides which files are counted.
- **Vitest 5 hides what a passing test prints.** The timing line of the bookshop on the server appears only with `--silent=false`.

## The bookshop before the changes (M4.4-AC-15)

Measured on 2026-11-28, before the first correction, on this computer (Linux, PostgreSQL 18.7 from the package that M4.4 removes), five runs:

| | Value |
|---|---|
| Statements of the bookshop script | 58 |
| Lines of the script | 561 |
| First run | 36 to 51 ms, middle value 44 ms |
| Second run | 16 to 23 ms, middle value 17 ms |

## One schema, nothing shared (M4.4-AC-01 to 05)

- **The parameter is `migace.extra_schemas`**: further schemas, separated by commas. The search path of a run is the schema of the migration and these, nothing else.
- **The bookshop's `pg_trgm` now lives in a schema `extensions`** in every test database, on PGlite and on the real server. The bookshop run names it with `extra_schemas`. Without it, the title-search index fails with `operator class "gin_trgm_ops" does not exist`, and a test shows it.
- **The ledger tables are named with their schema.** The schema is known only when the script runs, so a statement that names them is the text of an `execute` with the name put in. A hand-made break that drops the schema from the names is caught by the test of M4.4-AC-04.
- **The lock key** is `MIGA` in the upper 32 bits and the `oid` of the schema in the lower 32 bits. To show that the old key, `hashtext('migace ' || schema)`, could be shared, 300 000 names were hashed on PGlite. `tenant_28465` and `tenant_132194` have the same hash. The test of M4.4-AC-05 uses these two names: with the old key the run on the second schema waited 2.3 s for the first; with the new one it does not wait.
- Three of the five new tests fail on the code before M4.4. The other two, M4.4-AC-04 and AC-05 with ordinary names, passed already; AC-04 is held by the hand-made break, AC-05 by the two colliding names.

## What a run leaves in its session (M4.4-AC-06 to 10)

- **The contract has a new marker, `-- @migace finally`.** The statements after it are sent also after an error. An error among them is passed over: the runner sends the next one and reports the first error of the run. The format number stays 1, because no runner of format 1 was released. Seven new cases (24 to 30); the reference runner and the Java runner pass all 30.
- **The script's last part** sets the search path, `lock_timeout` and `statement_timeout` back to what the session had, releases its own lock (and no lock of the application), drops its functions in `pg_temp`, and empties every setting of the run.
- **Placeholder settings are not listed in `pg_settings`.** `migace.failed` and the others cannot be found by a query, so the script keeps one list, `RUN_SETTINGS`, and empties each by name. A test checks that every setting the script names is in the list.
- **Every run in the PGlite tests now checks its session.** The tests share one session, like the connections of a pool. Until now the helper released all locks and reset the search path after every run, and so hid finding 4. Without that help, 35 of 38 script tests failed on the old script; they all pass now.
- **A leftover parameter leaked into the next run.** A test that ran the bookshop without `extra_schemas` passed when it ran alone and failed after the others: the value of an earlier run was still in the session. It passes now in both orders.
- **The Java tests did not run again when a case changed.** Gradle did not know the folder of cases, so it called `test` up to date after seven new cases. The folder is now an input of the task.
- M4.4-AC-10 is shown for the Java library with a scripted pool of one connection: after a failure the last part is sent before the connection is given back, and the next run uses it. What the database keeps is shown by M4.4-AC-09 on a real server.

## Every try is recorded (M4.4-AC-11 to 15)

- **A step inside a transaction is now two statements.** The first decides (done before, condition, `verify-before`), marks an earlier unfinished try as `abandoned`, and writes the new try as `started`. It is committed on its own. The second runs the statement and ends the row as `done`, `failed` or `no lock`. A statement outside a transaction already worked this way; both now use the same function, `migace_begin`.
- **Further attempts after `no lock`** are tries of their own: the row of the attempt ends as `no lock`, and a new row starts. If the session ends during the wait, the last row stays `started`.
- **A verify-after that is not true after a statement outside a transaction** keeps the row of the try as `done`, because the statement cannot be undone, and adds a `failed` row. This is what the code did before; it is now said in the code.
- **The log table has new columns** (`event`, `snippet_name`, `part`, `step`; `message` may be empty). The ledger format stays 1: no ledger of format 1 exists outside the tests.
- **A test on PGlite shows that the start is committed**: the statement of the part itself asks the ledger for its own row with `started`, and fails without it.
- **Who holds a lock** comes from `pg_locks` and `pg_stat_activity`. For a session of another user without the right `pg_read_all_stats`, PostgreSQL may hide its user, application and times; the text then says `unknown`.

### The bookshop after the changes (M4.4-AC-15)

Same computer and server as before, five runs:

| | Before | After |
|---|---|---|
| Statements of the bookshop script | 58 | 95 |
| Lines of the script | 561 | 824 |
| First run | 36 to 51 ms, middle value 44 ms | 44 to 84 ms, middle value 56 ms |
| Second run | 16 to 23 ms, middle value 17 ms | 21 to 52 ms, middle value 27 ms |

The 37 statements added: one more for each of the 29 steps inside a transaction, three more functions of the session, the four statements of the last part, and two more at the start; the release of the lock moved into the last part. The runs are about a quarter slower; every added statement is a round trip.

## Limits (M4.4-AC-16 to 20)

- **A typo in a parameter could not be seen by the script.** A setting such as `migace.lock_timout` is a placeholder; neither `pg_settings` nor `pg_show_all_settings()` lists it, on PGlite and on PostgreSQL 18.7. So the contract changed: after the parameters a runner sends their names as `migace.parameters`. The script refuses a name it does not know, before the lock, with a message that lists the parameters. Cases 02 and 11 have the new statement; both runners send it.
- **The defaults** are `lock_timeout` 5 s, `lock_attempts` 90, `lock_pause` 5 s and `statement_timeout` 0: fifteen minutes in sum. `0` means no limit for each, also for the number of attempts.
- **The limits are set for the session** after the lock of the run and set back by the last part of the script. Before, `lock_timeout` was set inside each step only, and a statement outside a transaction had no limit.
- **`create index concurrently` obeys `lock_timeout`** while it waits for an older transaction, on PostgreSQL 18.7: with an open writing transaction and `lock_timeout` 500 ms it stopped after 520 ms with `canceling statement due to lock timeout`. It leaves an invalid index; the next run marks the try as abandoned, drops the index and builds it. It was not tried on PostgreSQL 15; the nightly job runs the same test there.
- **PGlite has no timers**: `statement_timeout` never fires there. The test of `statement_timeout` runs on the real server.
- **A step inside a transaction holds its transaction open while it waits** between attempts, up to fifteen minutes with the defaults. That was so before as well, with three attempts. Moving the pause out of the transaction would need one statement per attempt. Not changed.

## Checksums (M4.4-AC-21 to 23)

- **A keyword that can be a name, a plain name and a name in quotes are now one kind of token for the checksum**, counted with their characters; the quotes do not count. The list of keywords that can be names is taken from the rule `Name` of the grammar, the same list that the messages of the parser use and that a test compares with [Keywords and names](../migql/keywords.md).
- **The consequence that the rule asks for:** the case of these 26 words counts also where they are keywords. `update t set a = 1` and `UPDATE t set a = 1` now have different checksums; `SET` and `set` still have the same. Two older tests wrote `UPDATE` in capitals to show that the case of keywords does not count. They now use keywords that cannot be names, and a new test states the consequence.
- **The property test** builds its names from the list in `keywords.md` and from ordinary names. It changes the case of one letter and expects another checksum, and puts the name in quotes and expects the same one.
- **The committed list was written again once.** 67 of its 88 checksums changed; the parts and their order are the same. The plan and the script of the bookshop hold checksums too and were written again. **This was the last time before the first release.**

## Conditions (M4.4-AC-24 to 26, 39 to 41)

- **`when` on a snippet** is still read by the lexer, so that the check can say where the condition belongs instead of "unknown key". The editor schema (`migql/schema/migql.schema.json`) no longer offers it; a key can be marked `removed` for this. The one example that had it, the bookshop repair `20260622-0900-repair-order-status`, has the condition on its part now. Its part `relink` therefore has a new checksum: one line of the committed list changed, in the same spec as the new rule and before any release.
- **`retired` on a part** keeps its steps in the plan. The script writes one row `retired` with the reason, once, and a line in the log. The state of the snippet ignores a retired part. `ran` stays true where the part ran before.
- **`ran <slug>`** without a part is read as a reference, and the linker answers with the parts of that snippet. Before, it was a parser error.
- **`ran` on a part that runs later** is an error at the condition. A condition under `let` counts for every part that uses it, also through other names; a name that refers to itself does not stop the search.
- **One older script test became impossible**: it asked whether a half-done part of a *later* snippet had run. Within a valid script, a part that waits for another always runs after it, so the question cannot come up in a run. The test now asks the function `migace_ran` of the script directly, with rows of the ledger.
- **M4.4-AC-25 and 26 held already.** The tests now say so: a run with only done and skipped parts stores the fingerprint; a part whose first step is done ends, although its condition has become false.

## Binaries from official sources (M4.4-AC-27 to 30)

- **The temporary server uses an installed PostgreSQL**, found in this order: the machine setting `MIGACE_POSTGRESQL_BINARIES`, the folder of `pg_config --bindir` (passed over if it holds no server, as with a client package alone), then the usual places, the newest version first: `/usr/lib/postgresql/<n>`, `/usr/pgsql-<n>`, `/usr/local/pgsql` on Linux; Homebrew, Postgres.app and the installer of EDB on macOS; `Program Files\PostgreSQL\<n>` on Windows. The search is a module with its own tests and a replaceable view of the computer.
- **The tests say which installation they use** in their first lines, from a global setup of both server configurations. The same setup fails the run without PostgreSQL, with the download page of the PostgreSQL project for the system, and refuses a version below 15.
- **This computer has PostgreSQL 14 from Ubuntu**, which left support on 12 November 2026, and no right to install packages. For the measurements here, the server package 18.7 was taken from the pool of apt.postgresql.org, checked against the SHA-256 of the repository's index, and unpacked into a temporary folder; `MIGACE_POSTGRESQL_BINARIES` named it. Nothing was installed on the system.
- **The packages `@embedded-postgres/*`** are gone from `package.json`, the lock file and `node_modules`.

What the images of the runners had, on 2026-11-28, and what the workflow does:

| Runner | Had | The workflow |
|---|---|---|
| `ubuntu-latest` (Ubuntu 26.04) | PostgreSQL 18.7 from the apt repository of the PostgreSQL project | installs `postgresql-18` from that repository; it is there already |
| `windows-latest` | PostgreSQL 17 in `Program Files`; a `pg_config` of 16.2 on the path | downloads the archive of the Windows binaries 18.7 by EDB, checks its SHA-256 against `.github/postgresql/`, keeps it in the cache of the workflow |
| `macos-latest` | no PostgreSQL | `brew install postgresql@18` (18.7) |
| nightly job, Linux | as above | installs `postgresql-15` from the apt repository |

The archive for Windows is 390 MB. Its hash was computed here once, by reading the download as a stream.

## Test commands and mutation testing (M4.4-AC-31 to 33)

- **`npm test` runs no Java tests.** `npm run test:java` runs `./gradlew check`; the workflow runs it as a step of its own. A test reads `package.json` and holds this.
- **Mutation testing** takes the number of test processes from `MIGACE_MUTATION_PROCESSES` (default 2), reuses its earlier results (`incremental`, one file per package in `reports/mutation/<package>/`), and runs one package alone with `npm run test:mutation:core`, `:migql` or `:postgresql`. Measured for `core/` on this computer (16 GB, 20 cores), with the defaults:

  | Run | Time | Peak of memory, all processes of the run |
  |---|---|---|
  | All mutants (`--force`) | 6 min 17 s | 2.3 GB |
  | Again, nothing changed | 22 s | 1.5 GB |

  Score of `core/`: 312 of 328 mutants noticed, 95.1 % (94.7 % on 22 November). A first measurement showed 6.1 GB; it counted every vitest process of the computer, also a test run started meanwhile. The second counted only the processes that descend from the run.
- **The weekly job** (`.github/workflows/mutation.yml`) runs on Sundays and by hand, one package per job, 180 minutes at most, keeps the reports as artifacts, and fails no build. Like the nightly job, it starts by schedule only once `main` has the file.
- **The lint found the sandbox of Stryker** (`.stryker-tmp/`) while a run was going on. It and `reports/` are now left out of the lint.

## Smaller points (M4.4-AC-35 to 37)

- **`localeCompare`** was used once, to sort the files of a project. They are sorted by their characters now, and a lint rule forbids `localeCompare` in `core/`, `migql/` and `databases/`. The test of the order uses the folders `Z`, `a` and `b`: `b` and `B` would be one folder on Windows and macOS.
- **`on delete`** is part of a foreign key under `do` (`cascade`, `set null`, `restrict`, `no action`) and the parameter `on-delete` of `constraint-add-foreign-key`. The value of a parameter is an expression, which cannot hold two words, so the rule for a deleted row is a value of its own in the grammar; a check allows it only after `on delete` and as the value of `on-delete`. `cascade`, `restrict` and `no` need quotes as names now, because they start a value where a name could stand; `action` does not. A test on PGlite reads the rule back from the database.
- **The actions of the workflow** are at their current versions: `checkout@v7`, `setup-node@v7`, `setup-java@v6`, `cache@v6`, `upload-artifact@v7`.

## Types (M4.4-AC-42 and 43)

- **The list of types** has the names of standard SQL with several words, and the short names as aliases: `character varying` (`varchar`), `character` (`char`), `double precision` (`float8`), `time with time zone` (`timetz`), `time without time zone` (`time`), `timestamp with time zone` (`timestamptz`), `timestamp without time zone` (`timestamp`). The generated SQL writes the short form, so no expected file of the catalogue changed.
- **The aliases of the website** (`int`, `int4`, `int8`, `decimal`, `bool`) are in the list as well. The page on statements names them; without them a snippet with `int` would have named a type of the schema.
- **The grammar reads the words** in a statement, in a cast and as the value of the parameter `type`. `double` and `character` need quotes as names now; `precision`, `varying`, `with`, `without`, `time` and `zone` do not. A time zone after another type is an error. Where a type is missing, the message says "Expected a type" instead of listing `double` and `character`.
- **A type and its alias are one type** on the database: PostgreSQL compares the type itself, and the test on PGlite shows it for five pairs. `column-ensure` now also knows the precision of `time` and `timestamp`: `timestamp(6)` has the modifier 6.

## Names of the parameters

The website page [Running migrations](../../website/src/pages/docs/running-migrations.md), written by the review on 27 November, calls two parameters `extra_schemas` and `lock_pause`. The code first used `other_schemas` and `lock_wait` (the second since M4.2). All of them are provisional, so the code now uses the names of the website. This note uses the new names throughout.

## The break series of the script

`tools/break-the-script.mjs` breaks one rule of the SQL of the script at a time and runs the tests. It now has 21 breaks: the eleven of 22 November, adapted to the new text, and ten for the rules of M4.4 (the ledger of another schema, the search path of the session, the lock as a hash, the four statements of the last part, an unknown parameter, a retired part, the start of a try).

**Vitest 5 changed the meaning of `-u`.** It now takes a value, so `vitest run -u test/script test/plan` read `test/script` as the value and ran `test/plan` alone. The first run of the series therefore "noticed" breaks only by the server tests, and nine breaks not at all. The command now ends with `--update`. In the second run all 21 breaks were noticed, 18 of them by the tests on PGlite.

## The list "Stable state", run once (M4.4-AC-34)

Run on 2026-11-28 on this computer, step by step:

| Step | Result |
|---|---|
| `npm ci`, `npm run build`, `npm run lint` | pass |
| `npm test` | pass |
| `npm run test:generate`, then `git status` | no change |
| `npm run test:coverage` | pass |
| `npm run test:server`, PostgreSQL 18.7 | pass, 26 tests |
| the same with PostgreSQL 15.20 | pass, 26 tests. `create index concurrently` obeys `lock_timeout` on 15 as well |
| `npm run test:java` | pass |
| Mutation testing of `core/` and `postgresql` | see below |
| `./gradlew pitest` | 115 of 119; the four left are the known ones |
| `node tools/break-the-script.mjs` | 21 of 21 noticed |
| Push, `gh run list` | green on Linux, Windows and macOS, and the job for PostgreSQL 15 started by hand |
| The website: `npm ci`, `npm run build` | pass with Node 24 |
| Private words | `.private-words` does not exist in this working copy; the hook had nothing to check |

Corrected in [Stable state and release](../engineering/stable-state-and-release.md):

- **The website does not build with the Node version of the workspace.** Astro needs Node 22.23.4 or newer, and `website/` has no version of its own; the note now says so.
- The steps for the oldest PostgreSQL, for mutation testing and for the break series now name the commands as they are.

## Mutation testing at the end of M4.4

With the defaults (two processes), on this computer:

| Package | Noticed | Score | Time, all mutants | Peak of memory |
|---|---|---|---|---|
| `core/` | 312 of 328 | 95.1 % | 6 min | 2.3 GB |
| `databases/postgresql/` | 700 of 745 | 94.0 % | 13 min | 2.4 GB |
| Java runner (PIT) | 115 of 119 | 96.6 % | 1 min | not measured |

In `databases/postgresql/`, the first run found 58 survivors and 10 mutants without a test. Tests were added for those in code that M4.4 changed: the details of the search for PostgreSQL (a folder with only some programs, the line end of `pg_config`, versions such as `17.10`, folder names that only look like versions, the comparison of versions of different length, Windows without `ProgramFiles`, another system), a ledger prefix that starts with a capital or a digit, and the state of a snippet whose retired part never ran. What is left in code that M4.4 changed, and why:

| Where | Change | Why it stays |
|---|---|---|
| `installation.ts`, the call of a program | other options for `stdio`, `windowsHide`, an empty `catch` | They change what the console shows, not what the function returns. An empty `catch` returns nothing, as the original does. |
| `installation.ts`, `?? ''` after the call | another text | No text without a number gives a version: both give `unknown`. |
| `installation.ts`, the loop of the comparison | `<` becomes `<=` | One more round compares two missing parts, which are both 0. |
| `script.ts`, the attribute `outside-transaction` | the attribute left out | Two tests notice it when the change is made by hand; Stryker does not run them for this mutant. |
| `script.ts`, the message of a hostile line | the label `A statement` | Only the statements of parts can hold text of an author, and they always have a label. |

The survivors in `runner.ts` (9) are in lines from M4.3 that M4.4 did not change, as are the 28 of `schema-reader.ts`, which had no run of its own before. They are a task for a later spec.

### The first full run of `migql/`

- **The sandbox of Stryker left out the folder `website/`**, but three tests of `migql/` read the examples of its pages; the first test run of Stryker failed. Only the built and installed files of the website are left out now. The runs of `core/` and `postgresql` had not met this, because Stryker runs only the tests that reach the mutated files.
- **Result:** 2708 of 3135 mutants noticed, 86.4 %, in 85 minutes, with a peak of 5.8 GB with two processes. The peak is far above the other packages: the tests of `migql/` start many Langium services and databases in memory.
- **The result is not reliable for single mutants.** 50 survivors stand on lines that M4.4 changed. Three such survivors were made by hand, two in `migql/` and the attribute `outside-transaction` in `postgresql`: each is noticed by 2 to 27 tests (for example, a type of several words taken as quoted fails 27 tests of types; the files of a project in any order fail 7 tests of projects). Stryker reported all three as surviving. The cause was not found; the setting `coverageAnalysis: 'perTest'` with the Vitest runner is the first suspect. Until it is known, the score is a lower bound, and the survivors of `migql/` are not worked through one by one. Question 70.
- What the 50 survivors show where they are likely real: optional chaining on `$cstNode`, which always exists after parsing; `toLowerCase()` of `with` and `without`, which `knownType` repeats; a search through names under `let` that refer to other names, which has no test of its own.
