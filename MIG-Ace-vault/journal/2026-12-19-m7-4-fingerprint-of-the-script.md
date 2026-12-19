---
type: journal
date: 2026-12-19
milestones: [M7.4]
---

# M7.4 The fingerprint is the digest of the migration script

The spec [M7.4](../specs/m7-4-fingerprint-of-the-script.md) is built: the script carries its fingerprint, a run stores it, `mig compile` builds no database and writes the fingerprint file, `mig release` writes the fingerprint into the release file, and a committed value of the bookshop guards an upgrade of MIG-Ace. Four points are with the owner as question 97.

## Where the code is

| Part | Place |
|---|---|
| The fingerprint line, the digest, `fingerprintOf(script)`; the run stores the value | `writeScript` and `migace_finish` in `databases/postgresql/src/script.ts` |
| The fingerprint line is no marker | `MARKER` in `databases/postgresql/src/runner.ts` and in `clients/java/.../Script.java`; the cases 35 and 36 of `clients/contract/cases/` |
| `mig compile` without a database; the fingerprint file | `cli/src/compile-command.ts`: `fingerprintFileOf`, `fingerprintFile` |
| The JSON Schema of the fingerprint file | `clients/contract/fingerprint-file.schema.json` |
| `fingerprint` in the release file | `migql/src/releases/release-file.ts`, `cli/src/release-command.ts` |
| The committed fingerprint of the bookshop and its test | `tools/fingerprint/` |

## How it works

- **The line.** The script starts with the format line, then one statement of three lines: `select set_config('migace.fingerprint', $migace_fingerprint$`, the line `-- @migace fingerprint s1:<hex>`, and `$migace_fingerprint$, false)`. So the line is the fourth of the file. `writeScript` writes everything else first, computes SHA-256 over it, and puts the line in.
- **Checking it** needs no MIG-Ace: leave out the line that starts with `-- @migace fingerprint ` and hash the rest. `grep -v '^-- @migace fingerprint ' script.sql | sha256sum` gives the digits.
- **The run** reads the value from the setting at its end: `migace_finish` takes the word after `fingerprint ` and writes it into the meta table. Nothing is computed on the server. A failed run returns before that. A run with nothing to do stores it.
- **The plan has no fingerprint any more.** `Plan.fingerprint` and the option of `compilePlan` are gone; every script has a fingerprint, and nobody passes one in.
- **`mig compile`** compiles the plan, writes the script and the fingerprint file, and prints the fingerprint. It still reads `schema/` and reports a file that cannot be split into statements. It no longer notes the kinds of objects that the proof does not compare; `mig test` does.
- **The fingerprint file** is `{"fingerprint", "script", "format"}` in this order, written with `JSON.stringify(…, undefined, 2)` and a line end.
- **The release file** has `fingerprint` after `date`. It is optional when a file is read, so the release files written before M7.4 stay valid; a value that is not a rule name and 64 digits is a problem of the file.

## Choices made while building

- **One line that is a comment and a value.** The spec asks for one line that carries the fingerprint, that the runners take as a comment, and for a run that stores the value without computing it. A plain comment cannot be read by a statement, and a second place with the value would have to be left out of the digest as well, which makes "the one line" two. A text in dollar quotes solves it: for PostgreSQL the line is content of a text, for a reader and for `grep` it is the line that the spec shows. Question 97 (a).
- **The contract changed, the format did not.** Until now every line that starts with `-- @migace ` was a marker, and an unknown marker an error. Now the fingerprint line is no marker. The format stays 1, as AC-06 says. A runner built before M7.4 refuses the new script as an unknown marker; no runner is released. Question 97 (b).
- **Only the meta table.** AC-02 says "in the meta table and in the row of the run, as today". The run table has no such column today, so nothing was added; a column would be format 4 of the ledger. Question 97 (c).
- **`mig compile` and the earlier criteria.** M5.1-AC-29 (compile runs `schema/` and reports a statement that PostgreSQL refuses) and the compile part of M5.5-AC-13 (the note of objects that are not compared) are replaced by choice 4 of this spec. The test of `mig test` that shows the failing statement now names M5.1-AC-29.
- **The baseline of the bookshop stays as it was.** Every script stores a fingerprint now, also the script without snippets that makes the empty ledger of a baseline. `tools/bookshop-baseline/make.mjs` removes the row again: the shop of 1.0.0 was not made by a script of MIG-Ace. The dump is unchanged, byte for byte.
- **The release files of the bookshop** are written again by their test and carry the fingerprints of the scripts of today's MIG-Ace. A real project never writes a release file again; the bookshop does, because its history is made by a test. When MIG-Ace changes the script, the four files change with the expected scripts.
- **A configuration for the tests in `tools/`.** `npm run test:tools` now uses `tools/vitest.config.ts`, which takes the sources of the packages as the other configurations do. The test of AC-08 runs `mig compile` in this process and needs no build.
- **The website** shows fingerprints as `s1:…` everywhere. The page First run described the adoption of a database with a comparison of fingerprints; it now says that the schema is compared. Question 97 (d).

## Proof of the tests

The tests of the fingerprint line, of the run, of `mig compile` and of the contract case 35 were written before their code and seen to fail. Written together with their code: the tests of `fingerprint` in the release file and in `mig release`. The file `tools/break-series/breaks/m7-4-fingerprint.json` has 35 deliberate breaks of the new code.

The result of the series is added below when it has ended.

The tests on a real PostgreSQL server (`npm run test:server`) did not run on the computer of this session, which has PostgreSQL 14 only; the workflow runs them.

## Also corrected

Finding 1 of the [review of 19 December](2026-12-19-review-of-m6-5-to-m7-3.md): the test of the pre-commit hook in `tools/break-series/series.test.ts` used the git settings of the computer and failed where commits are signed. It now runs git without the settings of the system and the user. Shown with a setting that signs commits with a program that does not exist: the test failed before and passes now. The findings 2 and 3 of that review change what `mig release` and `mig archive` write and are left for the owner.

## Not done

- The check of the fingerprint inside an application, and compatible fingerprints, are non-goals of the spec.
- AC-03, the same fingerprint on Linux, Windows and macOS: the acceptance test compares the script and the fingerprint file with the committed ones on every system of the workflow.
