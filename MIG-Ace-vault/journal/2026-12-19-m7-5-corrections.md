---
type: journal
date: 2026-12-19
milestones: [M7.5]
---

# M7.5 Corrections after the review of M6.5 to M7.3

The spec [M7.5](../specs/m7-5-corrections.md) is built: the findings of the [review of 19 December](2026-12-19-review-of-m6-5-to-m7-3.md) and the owner's answers to questions 94 to 96. Five points are with the owner as question 98.

## Where the code is

| Part | Place |
|---|---|
| A released snippet that is gone is an error | `releaseProblems` in `migql/src/project.ts`, the code `RELEASED_SNIPPET_GONE` |
| The signs that a baseline is not settled | `unsettledSigns` and `signText` in `migql/src/settled.ts` |
| The ledger of a baseline, the stop and the note | `cli/src/settled.ts`; used by `cli/src/baseline-command.ts` and `cli/src/archive-command.ts` |
| The quick fix with a place for the cursor | `editOf` in `migql/src/lsp/migql-code-action-provider.ts` |
| Aliases of functions | `ALIASES`, `mainFunction` and `aliasesOf` in `migql/src/functions.ts`; the generator in `expressions.ts`; the checksum in `aliasCalled` of `migql/src/checksum/checksum.ts` |
| Completion and hover of functions | `migql/src/lsp/migql-completion-provider.ts`, `migql-hover-provider.ts` |
| The check for a generated part | `mainNamesOnly` in `migql/src/expression-check.ts`, used by `cli/src/make/parts.ts` |
| Git in the tests | `tools/testing/git.ts`, and its test `tools/testing/git-in-tests.test.ts` |
| The slug behind a `uid` | `writeReleaseFile(file, slugs)` in `migql/src/releases/release-file.ts` |
| `not in any release` | `cli/src/archive-command.ts` |

## How it works

- **A snippet that is gone (AC-01).** The finding was a warning with the code of the guard, which `mig test` and `mig release` raised to an error. It is an error now, with a code of its own. An error among the problems of a project stops the compilation in every command, so no command had to change. A released snippet in the archive is not gone: the archive is read with the project.
- **A settled baseline (AC-03 to AC-07).** `unsettledSigns` takes the snippets of the working tree, its release files and the ledger of the baseline, and gives the signs. It asks no database. The commands read the ledger: the snippets with their state, and for every part the last record. `mig baseline --at` checks after the proof and before it writes, with the database as it will be dumped. `mig archive` checks the baseline that it loads. Both look at the working tree, because what came after the baseline says whether the history has come to rest there.
- **The quick fix (AC-08).** The provider listens to the start of the language server and keeps whether the editor announced `snippetEditSupport`. With it, the edit is a `SnippetTextEdit` with the text `changed: $0`, in `documentChanges`, and has no command. Without it, the edit and the command `migql.cursorTo` are as before.
- **Aliases (AC-09 to AC-12).** `mainFunction` gives the main name of a written name. The validator, the generator and the hover use it. In the checksum, a name that is an alias and is called counts as the main name in lower case.
- **Completion (AC-11).** Until now the editor offered no functions at all. They are offered where a value can start. Langium names the features that may follow; the one that only a value has is the opening parenthesis of the rule `Primary`, so the functions are offered with it. The aliases come after the main names, each with `Alias of …`.

## Choices made while building

- **Rule v1 of the checksums got an addition, not a successor.** "A call by an alias has the checksum of the main name" and "a rule never changes" both hold, because no part that compiled before M7.5 could call an alias. The rule works on tokens and does not know what a name is, so a name counts as a function when a parenthesis follows it and it does not stand behind `into`, `table`, `on` or `references`. A table with the name of an alias keeps its characters; tests show each case. One case is left: a data type with the name of an alias and a length. Question 98 (a).
- **`mig make` writes native SQL where the SQL of the database calls an alias.** The round-trip case `functions of PostgreSQL that are aliases in MigQL` failed first: a check with `char_length` and `substr` was written in MigQL, generated as `length` and `substring`, and the comparison differed. The check for a generated part now refuses an alias. Question 98 (b).
- **When a baseline has reached a release.** The spec names "a release that the baseline has not reached" and does not define it. Built: the baseline has run every snippet that is new in the release; a release without a new snippet is reached when a release that builds on it is reached. Question 98 (c).
- **A skipped part of a snippet that the project no longer has** is no sign: its condition cannot be read. A failed or unfinished part of such a snippet is one, named as the ledger names it.
- **A condition behind a name of `let`** counts as a `ran …` condition when its definition is one.
- **An installed snippet has run all its parts.** A baseline made by an install records its snippets as included and has no record of their parts. For sign 2 its parts count as run.
- **The message for a snippet that is gone** names the `uid`, as before. Question 98 (d).
- **`not in any release`** only in a project that has a release file. Question 98 (e).
- **The stop goes to standard error, the note to standard output**, as the other commands do with problems and reports.
- **Tests that were changed with the rule:** the tests that expected a warning for a gone snippet in `mig compile`; the two tests that move the bookshop's baseline to 1.2.0 on purpose, which now give `--accept-unsettled`; the test of a baseline with an early bookshop, which removed released snippets and now removes the release files too.

## What the break series found about itself

The series copies the repository without the vault. Two test files read a note of the vault (`test/plan/checksum.test.ts` and `test/lsp/part-api.test.ts`) and fail in a copy, so the series stopped before its first break. The command of the file of breaks names the tests that run in a copy. Three committed files of breaks named code that this milestone changed; a test finds that, and their texts are brought up to date.

## Proof of the tests

Written before their code and seen to fail: the tests of the gone snippet, of the mark in the archive report, of the slug comment, of the git helper, of the aliases in the validator, the generator and the checksum, of completion and hover, of the check for a generated part with its round-trip case, of the signs, and of the two commands. Written together with their code: the tests of the quick fix. The deliberate breaks are in `tools/break-series/breaks/m7-5-corrections.json` (55, fast tests) and `m7-5-corrections-slow.json` (6, slow tests).

The first run noticed 54 of the 61 breaks. Seven were not noticed, and each got a test:

| Break | Test added |
|---|---|
| `mig make` writes a statement with an alias | a round-trip case with a new table whose check calls `char_length` and `substr` |
| A part of several steps that stopped before its last step counts as run | sign 2 is not given for such a part |
| One new snippet is enough to reach a release | a release with two new snippets, of which the baseline has run one |
| A renamed part is not found | signs 1 and 2 for a part with `former-names` |
| The first record of a part counts, not the last | `mig archive` with a ledger that has two records of one part, in both orders |
| The signs are looked for without the archive | `mig archive --dry-run` after the repaired snippet is archived |
| An editor that says nothing takes edits with a cursor | the quick fix for an editor without the announcement |

The test for the archive found a gap: `mig archive --dry-run` printed no signs when no snippet was left to move. It prints them now. With the tests, all 61 breaks are noticed.

## Not done

- The signs are looked for from the working tree. A project whose working tree has a problem that stops its snippets from loading gives fewer signs; the commands do not say so.
- The tests on a real PostgreSQL server did not run on the computer of this session, which has PostgreSQL 14 only; the workflow runs them.
