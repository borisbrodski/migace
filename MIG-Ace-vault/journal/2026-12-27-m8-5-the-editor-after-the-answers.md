---
type: journal
date: 2026-12-27
milestones: [M8.5]
---

# M8.5: the editor after the answers

From the [spec](../specs/m8-5-the-editor-after-the-answers.md). Built on 27 December: M8.5-AC-01 to AC-04, AC-05 as far as MigQL has a place for it, and AC-06; the look of AC-07 and the proposal of AC-07a.

## A part with a condition (AC-01, AC-02)

| The condition | What the editor does | The note at the part |
|---|---|---|
| asks for rows, such as `table orders has rows` | The part is run as one that runs, so its names are checked and completed against the state before it. Then it is taken back: the parts behind it, and every later snippet, meet the state as it was before the part. | "The condition of this part asks for rows, and the database of the editor has none: the part is checked as one that runs, and what it changes is not there for the parts behind it." |
| is about the structure and holds | The part runs. | "The condition of this part holds in the state before it: the part runs here." |
| is about the structure and does not hold | The part is left out. It is grey, because its names are not checked. | "The condition of this part does not hold in the state before it: the part is left out here, and its names are not checked." |

**How it is taken back.** With a savepoint, in the database of the editor: `savepoint`, the statements of the part, `rollback to savepoint`. The owner's answer to question 128 allows savepoints inside the tool's own databases. M8.2 was built without them because nothing needed one; this does. A part with such a condition that fails, on a name that is not there, fails alone: the error stands at the name, and the parts behind it are still checked.

**Before the snippet of the editor** a condition that asks for rows counts as false, as before: the part is not run on the way from the baseline. This is the owner's rule of 27 December, "behind that snippet it counts as false".

The code: `failed` and `leftOut` in the result of `statesOfParts` (`databases/postgresql/src/part-states.ts`), and the notes in `cli/src/ls-names.ts`.

## Three kinds of snippet with the basic support (AC-03)

| The file | The reason that the status bar shows | Is a state built? |
|---|---|---|
| a snippet that the newest baseline has run | "the baseline 1.0.0 has run this snippet" | No, where the release at which the baseline stands has its release file: the file says which snippets the baseline has run. Without that file the ledger of the baseline says it, and for that the state of the baseline is built once, as before. |
| a snippet under `archive/` | "the snippet is archived" | No. |
| a file `*.migql.yaml` outside the folder of the setting `migrations` | "the file is outside migrations/, the folder of the snippets of the project" | No. |

Each has a test in `cli/test/ls-names.slow.test.ts` or `cli/test/ls-names-ha.slow.test.ts` that also looks for the folder of states and finds none.

The exception in the first row is named here because the criterion says "no state is built": the bookshop's baseline 1.0.0 has no release file, since the releases of the bookshop begin with 1.1.0.

## The settings files (AC-04)

The language server was already bound to the files `*.migql.yaml` by the extension, and the extension already starts only in a workspace with a `migace.yaml`. So nothing was offered in the settings files.

**Found by the test:** an editor that is set up to send every YAML file to the server made it throw, "The service registry contains no services for the extension '.yaml'", and a question about such a file never got an answer. Now the server takes in nothing about a file that is no snippet: a question gets the answer "nothing", and a notice that the file was opened or changed is dropped (`otherFileOf` in `migql/src/lsp/server.ts`). A saved `migace.yaml` is reported as a file on the disk, names no document, and still shows the refusal of the project.

## Indexes, sequences and constraints (AC-05)

Built for the places that MigQL has:

| Place | What completion offers | A name that is not there |
|---|---|---|
| `drop index <name>` | the indexes, each with its table | "The index … does not exist when this part runs", with the indexes that are close |
| `index <name> exists` in a condition | the indexes | no finding: the question is what asks |
| `constraint <table>.<name> exists` | the tables, and behind the dot the constraints of that table | no finding |
| `sequence <name> exists`, `next value for <name>` | the sequences | for `next value for`: "The sequence … does not exist when this part runs", with those that are close |

The constraints, the indexes and the sequences that each part meets are read with its names, in one more question to the catalog (`readObjects` in `databases/postgresql/src/names.ts`). The sequence of an identity column is left out, because no statement names it, and so is the mandatory rule that PostgreSQL 18 keeps as a constraint with a name of its own.

**Found:** in a condition, the grammar reads the word `index` as the name of a column and expects an operator next, so its list of what can follow has no name in it. Completion therefore decides these places from the words before the cursor, and not from the grammar (`placeOfAnObject` in the completion provider).

**Not built:** completion after `drop constraint`. MigQL has no such statement: question 164.

## The rows of test data (AC-06)

- **Completion** in a row of `testdata` offers the columns of its table as they are behind the snippet, and in `testdata-before` as they are before it, with their types, and without the columns that the row has already.
- **A column that the table does not have at that point** is an error at its name, with the names that are close: "The table review has no column helpfull after this snippet. Did you mean helpful?"
- **The mandatory columns without a default that a row leaves out** are named in a hint at the dash of the row: "The row gives no value for id and helpful, which are mandatory and have no default. The proof fills them." A row always has `fill`, so the proof gives such a column a value; the hint says which ones.

The check is one of the language, in `migql/src/validation/migql-validator.ts`, and it reads the names that the language server has worked out for the file. Without them, as in a command, it checks nothing. Behind a part that stops the run the state behind the snippet is not known, and the rows of `testdata` are then not checked.

## Native SQL (AC-07, AC-07a)

The look is in the note [Tree-sitter grammars for SQL](2026-12-27-tree-sitter-grammars-for-sql.md), with the proposal of AC-07a at its start. Nothing is built: the grammar of PostgreSQL has 15 MB, and how MIG-Ace brings it is question 165.

## Not built yet

- **AC-05, `drop constraint`:** question 164.
- **AC-07, the colours of native SQL:** question 165.
- **AC-08** (the page lists what is built). The page has the sections for AC-01 to AC-04; AC-05 and AC-06 are to add.

## The tests, proven by deliberate breaks

Three series in a copy of the repository, on 27 December: `m8-5-states.json` (11 breaks, the database of the editor), `m8-5-language.json` (16, completion and the check of test rows) and `m8-5-editor.json` (14, the language server with its database). All 41 were noticed in the end. What the first runs showed:

- **A test was too weak.** The rows of `testdata-before` got the mandatory columns behind the snippet, and no test saw it, because the columns that the table does not have before the snippet were filtered out afterwards. The test now has a column that is mandatory before the snippet and not behind it.
- **Two pieces of code changed nothing and were removed.** A guard that offered the indexes once for a place: completion keeps a name once anyway. And the condition that leaves a computed column out of the columns that a row must give: PostgreSQL keeps the expression of a computed column where a default stands, so the condition for a default covers it.
- One test came with the series: no index is offered where a new index gets its name.

The entries of `m8-2-names.json` were brought in line with the changed code four times while this was built; each time the small set of `npm run test:change` said so before the commit.

## The workflow

Run 52172950865, of the commit `8fa5b9f`: green on Linux, Windows and macOS, the tests in VS Code included. It has everything of this note.
