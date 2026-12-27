---
type: journal
date: 2026-12-27
milestones: [M8.5]
---

# M8.5: the editor after the answers. The first four criteria

From the [spec](../specs/m8-5-the-editor-after-the-answers.md). Built on 27 December: M8.5-AC-01 to AC-04.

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

## Not built yet

- **AC-05** (constraints, indexes, sequences). MigQL has no statement `drop constraint`: question 164.
- **AC-06** (the columns of test rows).
- **AC-07, AC-07a** (the look at tree-sitter, the colours of native SQL, the proposal).
- **AC-08** (the page lists what is built). The page has the three sections for AC-01 to AC-04 already.
- The tests of AC-01 to AC-04 are not proven by a series of deliberate breaks yet; six entries of `m8-2-names.json` were brought in line with the changed code.
