---
type: journal
date: 2026-12-30
---

# M7.27 Corrections of the review of 30 December

By the coder. Spec: [M7.27](../specs/m7-27-corrections-of-the-review-of-30-december.md).

## AC-01 The build of the workspace finds the grammars

`postgresqlGrammars()` has a fourth place, three folders up from its own file, which is where `migql/grammars/` is seen from `migql/out/src/lsp/`. It is the last of the four: in the npm package the bundled code lies higher, and three folders up from there is a folder of the project that installed the package, which must not be asked first.

Test: `cli/test/ls-built.slow.test.ts` starts `node cli/bin/mig.mjs ls --stdio` of the built workspace and reads the colours of a `do` block, as the test of the installed package does. It was red before the change (no colours at all). Deliberate break: one in `m8-5-colours.json`, with the build, noticed.

## AC-02 A push of the tester

- **The two workflows:** `build.yml` leaves out a push that changes nothing outside `MIG-Ace-vault/` and `tests/field/`; `vault.yml` starts for both folders and runs `npm run test:vault` and the new `npm run test:texts`, the tests of `tools/commands/` and `tools/testing/`: the form of the command through `npx`, and the rules for the tests. Neither builds anything. One workflow for both folders, so `node tools/workflow-result.mjs` knows such a run as it knew the run of the vault alone, by the file of its workflow. It calls it "without the build" now, because "the vault alone" would be wrong for a push of the tester.
- **The rules for the tests leave the folder out.** The four checks (git through the helper, temporary folders, a time in a test, a right taken from a file) each had a walk of their own through the folders of the tests. They share one now, `filesOfTests` in `tools/testing/test-files.ts`, which does not enter `tests/field/`. The check of the form of `npx` reads the folder as before, and a test holds that.
- **The counts** are taken from a full run, as before: `node tools/test-counts.mjs take --run <id>` names it.

Deliberate breaks: six in `m7-23-vault.json`, all noticed. Two entries of that file were stale after the new words of the result tool and are repaired.

## AC-03 The limit of about 3,000 tables

What holds the locks is the load of a dump, which is one transaction; the dump itself went through with any number.

| `max_locks_per_transaction` | Memory of the process after the start of one database | 2,500 tables | 3,500 | 5,000 | 10,000 | 20,000 |
|---|---|---|---|---|---|---|
| 64, what PostgreSQL has by itself | 370 to 410 MB | loads | `out of shared memory` | | | |
| 256 | about 410 MB | | | loads | `out of shared memory` | |
| 1024 | 420 to 440 MB | | | loads | dumped in 15 s, loaded in 11 s, 2.2 GB | dumped in 34 s, loaded in 25 s, 3.7 GB |
| 4096 | 510 to 540 MB | | | | dumps | dumps |
| 16384 | 965 MB | | | | | |

The tables have a primary key and one index. The start of a database took 1.2 to 1.9 seconds with every value; the differences are those between two runs. The memory is that of a Node process that holds the two databases, the one that is dumped and the one that loads.

**It is cheap, so it is set:** `LOCKS_OF_A_TRANSACTION = 1024` in `pglite-database.ts`, given to PGlite as a line of `postgresql.conf` for every database: the first one, each later one that starts from the files of the first, and one that comes back from kept files. The thread of the databases of an editor is a file of its own that loads nothing of MIG-Ace; it has the same number, and a test holds the two together. Beyond 20,000 tables nothing was tried: the memory of the computer ends before the locks do.

Tests: `show max_locks_per_transaction` for the three ways in which a database starts, for a command and for the thread; and `cli/test/large-schema.slow.test.ts` dumps and loads 4,000 tables, which is above where it failed. The page "How MIG-Ace is tested" has the numbers.

## AC-04 The findings

The journal note of M7.25 names the finding of each criterion that is built ([M7.25, the first test round](2026-12-29-m7-25-the-first-test-round.md), last section). The coder read the names of the files in that folder and nothing in them.

## AC-05 The defect of PGlite's dump

- **The issue is named** in the comment of `whole-messages.ts`, on the page of the status and here: `electric-sql/pglite` issue 1340, pull request 1341. The wrapper goes when a version of the tool with the correction is taken.
- **A tool that frames by itself and the wrapper together:** a test sends what such a tool would send, the first message of a connection, a long query and two messages in one piece, each whole, and the stand-in passes every piece on as it came, with the answer of each.
- **The other triggers,** each a test of the slow stage in `cli/test/large-schema.slow.test.ts`: one table with a thousand columns of 63 characters; 200 tables with names of 63 characters in a schema with such a name; three tables with 400 foreign keys, 400 indexes and 400 triggers. Each was seen to hang without the wrapper (a deliberate break for each, stopped by the limit of the series), so each is a trigger of its own.
- **A first message of a connection and a query in one piece:** `pg_dump` does not send them so. Looked at with a stand-in that notes every piece of a dump of one table: 72 pieces; the first is the start of the connection, 75 bytes, alone; every other piece starts with the type of a message, and the first of them is a query of 61 bytes. That is what the library of PostgreSQL does on every connection: it sends the start, waits for the answer that the server is ready, and only then sends a query. If a tool did send both in one piece, the wrapper would pass them on together, and PGlite would drop the query as the issue says; the wrapper does not split what is whole.

## Tests and breaks

- `m7-27-long-statements.json`: the four dumps without the wrapper, each stopped by the limit of the series, and the 4,000 tables with the locks of PostgreSQL: five, all noticed.
- `m7-27-locks.json`: five, all noticed. Two more were not noticed at first and showed code that did nothing: a database that starts from the files of the first one has the setting of the first one in those files, so giving it again changed nothing, and it is gone. A database that comes back from kept files needs it, for files that an earlier version kept; the tests make such files with a plain PGlite now.
- One more in `m7-25-large-schema.json`, for the tool that frames by itself.

## The workflow

Run 52661621394 of `3621a81` is green on Linux, Windows and macOS, with every job. The same run holds the sample as the bookshop (M7.25-AC-07), commit `cf807c7`. The push itself started both workflows, the build and the one of the vault, because it changed files on both sides; a push of `tests/field/` alone has not been seen yet.

## Found on the way

- **The check of the criteria did not read this spec.** It took a criterion as the bold text that is its number alone, `**M7.27-AC-01**`. The specs that the review writes give the title in the same bold, `**M7.27-AC-01 The build …**`, so none of their criteria was held against the tests. It reads both forms now, and a test holds that; with it every criterion of M7.27 is named by a test, or explained in the list by hand (AC-04).
