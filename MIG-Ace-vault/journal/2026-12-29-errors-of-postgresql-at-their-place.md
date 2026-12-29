---
type: journal
date: 2026-12-29
milestones: [M8.5]
---

# Errors of PostgreSQL at their place in the editor

What the owner asked on 29 December, after [M8.5](../specs/m8-5-the-editor-after-the-answers.md) was done, and what was built for it. There is no spec for this; the words of the owner are the reference. The decision is in [Answers after M7.5](../decisions/answers-after-m7-5.md).

## What the owner asked

The owner asked whether the grammar of tree-sitter could give errors, completion and formatting of native SQL too. The coder had answered that "PostgreSQL's parser" already gives exact errors. The owner asked what that means, and said:

> Do you mean, building the db from baseline up will give us nice errors? If this is, what you mean, I agree. Lets show these errors (as actual errors, no downgrading to warning). This will only work for active real snippets, not some old backup snippet from other folder, but that is 100% ok.

## What was there before, and what was wrong in the coder's answer

The answer of the coder said more than was true. Before this day:

- **A syntax error in native SQL** was an error of the build, found by PostgreSQL's own parser (the library `libpg-query`, the code of the server as WebAssembly). It stood at the name of the part, not at the word.
- **A table or a column that does not exist** was an error at the name, from the database of the editor.
- **Everything else that PostgreSQL refuses** (a value of the wrong type, a column that exists already) was no error. It was a note at the part, and only where a part stood behind it. At the last part of a snippet it was not shown at all.

## What was built

- **A part that PostgreSQL refuses in the database of the editor is an error,** with the words of PostgreSQL. It stands at the place that PostgreSQL names, where the statement is in the file as it was sent, and else at the name of the part. A statement of MigQL that the generator writes in another form, such as a call of `nvl`, has its error at the part.
- **A syntax error of native SQL stands at the word where the parser stopped,** in `mig compile` and in the editor.
- **`placeInText`** in `migql/src/place-in-text.ts` finds the place: the lines of the statement are looked for as the ends of lines of the file that follow each other. So it needs no knowledge of YAML, and a literal block with its indentation works.
- **A failure that only the transaction of the editor causes stays a note.** The database of the editor runs a part inside a transaction that it undoes. A statement that PostgreSQL refuses there (`vacuum`, a `commit` in a block, as the copy of a rename in two phases has) does not fail in a run of the script. The run marks such a failure (`transaction` of `Failure` in `databases/postgresql/src/part-states.ts`, the error classes 25 and 2D), and the editor shows it as before. This was found by two tests of the rename, which turned red when every failure became an error.

## Findings

- **The parser counts characters, not bytes.** `sqlDetails.cursorPosition` of `libpg-query` is the index of a character, counted from 0. `migql/generators/postgresql/schema-folder.ts` reads it as a place in bytes (`characterIndex`). With letters of more than one byte before the error, the line that a problem of `schema/` names can be too early. Not corrected here; it needs a test first.
- **A place behind the text.** For "syntax error at end of input" the parser names the place behind the last character, and the problem stands there.
- **The small set missed nothing,** but `databases/postgresql/src/index.ts` had no row in the table of `tools/test-change/test-change.mjs`; it has one now.

## What is not built

The other half of the owner's idea: warnings from the reading of tree-sitter, completion of keywords in native SQL, and formatting. It is question 168.

## Tests

- `databases/postgresql/test/part-states.test.ts`: the statement and the character of a failure, and the mark of a failure of the transaction.
- `migql/test/place-in-text.test.ts`: the place of a character in a file.
- `migql/test/plan/plan.test.ts`: the place of a syntax error of native SQL.
- `cli/test/ls-names.slow.test.ts`: what the editor shows.
- The deliberate breaks are in `tools/break-series/breaks/errors-at-their-place.json`: thirty, all noticed. Two were not noticed at first (a last line behind the end of the file, and the same text in two parts), and each got its test case.
