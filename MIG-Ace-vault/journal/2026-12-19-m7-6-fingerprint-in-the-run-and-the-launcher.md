---
type: journal
date: 2026-12-19
milestones: [M7.6]
---

# M7.6 The fingerprint in the row of a run, and the first check in the launcher

The spec [M7.6](../specs/m7-6-fingerprint-in-the-run-and-the-launcher.md) is built: the ledger has format 4 with the fingerprint of the script in the row of every run, and a runner that has the fingerprint file asks the database first and sends nothing to a database that is up to date.

## Where the code is

| Part | Place |
|---|---|
| The column, the upgrade from format 3, the value in the row of a run | `databases/postgresql/src/script.ts`: `LEDGER_FORMAT`, `FINGERPRINT_OF_RUN` |
| The query that a launcher asks with | `storedFingerprint` in `databases/postgresql/src/script.ts` |
| The first check of the reference runner; reading the fingerprint file | `runScript`, `stored` and `fingerprintOfFile` in `databases/postgresql/src/runner.ts` |
| The first check of the Java runner | `MigAce.java`, `Script.java`, `FingerprintFile.java`, `Main.java` in `clients/java` |
| The contract | `clients/contract/README.md`, the cases 37 to 52, `case.schema.json` |
| A committed dump of a ledger of format 3 | `migql/test/script/fixtures/bookshop-baseline-ledger-format-3.sql` |

## How it works

- **The row of a run.** The run writes the fingerprint when it creates its row, from the setting that the first statement of the script has set. A failed run has it too. The meta table gets it at the end of a run without a failure, as before.
- **Format 4.** A ledger of an older format gets the column at the start of the next run. Rows from before have no value.
- **The script carries the question.** Behind the first statement stands the line `-- @migace stored-fingerprint` with one query. The script writes it, so it has the prefix of the ledger, and it finds the schema as the script does: the parameter `schema`, else the schema of the session. A runner needs to know neither.
- **The query never fails for a missing ledger.** A statement that names a table which does not exist is refused as a whole, so the query names the table at run time: `query_to_xml` runs the inner query, and `to_regclass` leaves it out where there is no meta table. A schema without a ledger gives no row; a ledger without a fingerprint gives a row without a value.
- **The runner** reads the fingerprint file before it sends anything, sends the parameters, then the query. Equal fingerprints: a notice, the statements after `-- @migace finally`, success. Anything else: the script as always.
- **The fingerprint file comes from where the script comes from.** The command line of the Java runner reads the file next to the script file. `MigAce.fromJar` reads the resource next to the script in the JAR. `MigAce.script(text)` has no file; `fingerprintFile(text, name)` gives one.
- **The proof** calls the runner without a fingerprint file, so it never asks.

## Choices made while building

- **A new marker line, not a statement that the contract fixes.** The spec says that the contract says which statement a runner sends. A fixed statement would need the prefix of the ledger and the rule for the schema in every runner. The marker keeps both in the script. The format of the script stays 1: the owner decided on 19 December that anything may change until the first release.
- **The parameters are sent before the question,** because the question needs the schema. They are settings of the session, no rows. The statements after `-- @migace finally` take them away again, as after a run; that is why they are sent for a database that is up to date.
- **A refused question is not reported.** The spec lists "the meta table cannot be read" among the cases in which the script is sent. The script then fails with the real reason.
- **The Java runner has no library for JSON.** `FingerprintFile` reads the known form with a pattern: one object whose values are texts and whole numbers. Anything else is "cannot be read".
- **`query_to_xml` needs a PostgreSQL that was built with XML support.** The packages of the PostgreSQL project and PGlite have it. On a build without it the question fails, and the script is sent: slower, never wrong.
- **AC-04, the baselines.** The baseline of the bookshop is written again in format 4 with `tools/bookshop-baseline/make.mjs`; the acceptance test compares it byte for byte. The baselines of the tests are made by `mig baseline` in each test and are format 4 by themselves. The dump of format 3 is kept as the fixture of AC-02.
- **The script changed, so every fingerprint changed:** the committed fingerprint of the bookshop, its release files and the expected scripts are written again, as the checklist says.

## Proof of the tests

Written before their code and seen to fail: the tests of the row of a run and of format 4, the 16 contract cases with the reference runner, the tests of the first check on a real database, and the tests of the Java command line and of the JAR. The first check of the Java library was written together with the change of its contract test. The file `tools/break-series/breaks/m7-6-first-check.json` has 22 deliberate breaks of the TypeScript code.

The first run noticed 21 of the 22 breaks. Not noticed: a question that fails for a schema without a ledger. A runner sends the script after a refused question, so the outcome was the same. A test now asks the question itself, on a schema without a ledger and on a ledger without a fingerprint. With it, all 22 breaks are noticed.

## Not done

- The coverage run with its limits did not run on the computer of this session after the last change: the computer was short of memory, and the fast and the slow stage ran one package at a time instead. The workflow runs it.

- The tests on a real PostgreSQL server did not run on the computer of this session; the workflow runs them. They are the first run of the query on a server.
