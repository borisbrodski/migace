---
type: journal
date: 2026-11-29
milestones: []
---

# mise, portable examples, named targets and mutation testing of MigQL

The work on the [Answers after M4.6](../decisions/answers-after-m4-6.md), on 29 November.

## mise

- mise 2026.11.14 is installed in `~/.local/bin/mise` with its own installer, which checks the download against the checksums of the GitHub release. `~/.zshrc` activates it.
- `.tool-versions` pins `node 22.22.2` and `java temurin-21`, `website/.tool-versions` pins `node 22.23.4`. mise merges them: in `website/` Node is 22.23.4 and Java comes from the root.
- `setup-node` reads `.tool-versions` (and, in its newest version, `mise.toml`). `setup-java` reads `.tool-versions` and takes the distribution from the prefix `temurin-`. The workflow passed on Linux, Windows and macOS with the versions from these files.
- The Java runner passes its tests with Temurin 21. Before, the computer of the owner used Java 19 from the system and the workflow Java 21.
- The keys `volta` are gone from all `package.json`. Volta itself stays installed for other projects: a folder without a file of mise gets the default Node of Volta.
- A session of a tool that started before mise was activated still finds the Node of Volta; `mise exec -- <command>` gives it the pinned versions.

## Portable examples

- The bookshop snippet `book-title-search` has one native part now, `create index ix_book_title_lower on book (lower(title))`, and `schema/103-search.sql` the same index.
- The PGlite of the tests loads no extension, and no test schema for extensions is made. The default parameters of a run name its schema only.
- The test of the reader that lists extensions uses a database of its own with `pg_trgm`. Its test of special indexes uses `hash` and `varchar_pattern_ops`, which PostgreSQL has without an extension.
- The canonical form had no test for extensions any more once the bookshop model had none; a test was added and proven by dropping one extension from the code.
- The script of format 1 in `migql/test/script/fixtures/` was changed by hand: its part of `book-title-search` is the new one, written as the script of M4.5 wrote parts, with the checksum of the new part.
- The list of checksums keeps the lines of the two parts that are gone: a line is never changed, and a new part only adds one.

## Named targets

The generator writes `<snippet>.sql` into the target `postgresql`. The runner of langium-tools writes `generated/postgresql/` and `postgresql-metadata.json` and leaves nothing of the empty default target on disk. No SQL file changed.

## Mutation testing of MigQL (question 70)

The question was why Stryker reports mutants as surviving that the tests notice when the same change is made by hand.

### Ruled out

- **The coverage per test.** The report of `databases/postgresql` lists, for the mutant `outside-transaction` of M4.4, 88 covering tests, among them both tests that fail when the change is made by hand. Stryker knew the right tests.
- **The option `related` of Vitest.** `vitest related databases/postgresql/src/script.ts` selects both test files.
- **When the mutant is switched on.** The setup file of the Stryker runner switches it on in a `beforeAll` before the hooks of the test file, for the whole file.
- **Caches in the code or the helpers.** None at the level of a module.

### Found

- A run of Stryker on the one line of `outside-transaction`, without the results of earlier runs, kills that mutant. The survivor on that line is another mutant: the `'` that replaces a `"` in a label. No test has a label with a double quote, so that survivor is real.
- So the false survivor of M4.4 does not come back in a fresh run. The suspect is the incremental mode, which takes the result of a mutant from an earlier run when Stryker believes that neither the mutant nor its tests changed.

### A fresh run of `migql/` and 40 survivors checked by hand

- **The fresh run**, without earlier results, in a worktree of the same commit: 3,343 of 3,892 mutants noticed, 85.9 %, in 151 minutes with two processes (the computer ran other tests at the same time). 480 survived, 69 had no test, 497 were left out because they run when a file is loaded. The incremental run of M4.4 had 86.4 %: the incremental mode is not the cause of the many survivors.
- **40 survivors checked by hand**, a fixed random sample (seed 20261129), with a small tool that applies the change of the report to the source and runs all tests of `npm test` without Stryker: **all 40 survive.** 13 are in the generator, 10 in the lexer, 4 in the services of the editor, the rest spread over checks, references, checksum and project. By kind: 10 regular expressions, 7 optional chainings, 6 conditions, 5 comparisons, 4 method calls, 3 logical operators, 3 lists, 2 texts.
- **The first pass of the tool said "killed" for one of them, wrongly.** Stryker changes the syntax tree, so its mutant `known || WITH_LENGTH.has(known)` stands for `(known || WITH_LENGTH.has(known)) && …`. Put into the text without brackets, it became `known || (WITH_LENGTH.has(known) && …)`, another change, which a test notices. With brackets every test passes. The second pass puts every expression in brackets.
- **What explains the suspicion of M4.4.** The mutant of `outside-transaction` had an old result from the incremental mode; a fresh run kills it. The two survivors of `migql/` that M4.4 changed by hand were most likely not the same change as the mutants of Stryker, the same trap as the first pass of the tool above. They cannot be checked again: the code has changed since.

### Result

Stryker works properly for the Langium code of MigQL. Its survivors are real: a test is missing, or the change makes no difference (for example `?.` on a syntax node that always exists). Mutation testing stays on for `migql/`, and its score is reported like the others. The survivors are worked through like those of the other packages, a task of its own. The incremental mode can carry an old result; a score that is reported comes from a full run (`-- --force`), as the note on a stable state already says.

## The nightly job on main

The scheduled job "oldest PostgreSQL" runs the workflow file of `main`, and that file checks out `candidate`. On `main` the job still takes the binaries of the package `embedded-postgres`, which M4.4 removed from `candidate`. It passed on 28 November, before M4.4 was pushed, and fails since 29 November: `No PostgreSQL binaries in ".../embedded-postgres-15-linux-x64/native"`. `candidate` has the corrected job (the apt repository of the PostgreSQL project). The job heals when `main` gets the workflow file of `candidate`, with the next release or on its own. `main` is changed only by a release, so this waits for the owner. Resolved the same evening: the owner asked for the release, and `main` has the file of `candidate` since; see the [release note](2026-11-29-release-of-29-november.md).
