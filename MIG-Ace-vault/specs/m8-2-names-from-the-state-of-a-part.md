---
type: spec
status: done
milestone: M8.2
---

# M8.2 Names from the state of a part

## Goal

While an author writes a part, the editor knows the tables and columns that exist exactly at this part: it completes them, and a name that does not exist there is an error before any command runs.

## Builds on

- [Editor support](../architecture/editor-support.md), the section "Names of tables and columns": the exact state for each part **[decided]**; PostgreSQL in memory for every project, no rows, one kept state for each snippet, the switch `editor.schema-state` **[decided]**; the rest **[direction]**.
- [M8.1](m8-1-vscode-extension-and-schemas.md).

## Choices of this spec

1. **This is a part of the language server,** not of the VS Code extension, so the editors that follow get it without new work. **[direction]**
2. **Savepoints.** The design replays the parts of the edited snippet with a savepoint before each. The owner decided on 22 December that MIG-Ace itself uses no savepoints. Here the database is the tool's own, in memory, and never one of a user. Until the owner says otherwise this spec avoids them all the same: the state after each part is kept as a copy of the structure that was read, and a replay starts from the kept state of the snippet. If that is too slow, the coder measures both and asks. **[open]**

## Acceptance criteria

- **M8.2-AC-01** For a snippet that is open, the server builds the state before it in the background: the baseline without rows, then every earlier snippet and part, as the proof does. Until it is there, the editor works as in M8.1 and says in the status bar that names are not checked yet.
- **M8.2-AC-02** The state before a snippet is kept on disk, under a key of the baseline and the checksums of every earlier part, in a folder that is not committed. A second start of the editor on the same project does not build it again; a test measures it.
- **M8.2-AC-03** In a part, a table or column that does not exist in the state before this part is an error at the name, with the names that are close. One that an earlier part of the same snippet creates is known in the later parts, and not in the earlier ones.
- **M8.2-AC-04** Completion offers the tables at the place of a table and the columns of that table at the place of a column, with their types in the detail.
- **M8.2-AC-05** A part that does not parse or fails leaves the state as it was; the parts behind it are completed from that state, and one hint says that names behind this part are not checked.
- **M8.2-AC-06** A native part for another database than PostgreSQL is not run; names behind it are completed and not checked, with the same hint.
- **M8.2-AC-07** With `ha.enabled`, the state knows the phase: a part of `phase: start` sees what the `finish` parts of earlier snippets of the same release have not removed yet.
- **M8.2-AC-08** `editor.schema-state: off` in a machine setting switches all of this off. The server switches it off by itself for the session when building the state takes longer than a limit or the memory of the process goes over a limit, both settings with defaults that the journal reasons, and says so once.
- **M8.2-AC-09** An edit in a snippet of 200 lines with ten parts gives checked names within one second on the computers of the workflow, with the bookshop grown to 200 tables by a script of the tests. Measured in a test.
- **M8.2-AC-10** The findings about names are the same that `mig test` would give for a part that fails for a missing table or column: a list of broken snippets is run through both, and each is reported by both at the same part.

## What to write down

The times and the memory for 50, 200 and 1000 tables. Whether a replay without savepoints is fast enough (choice 2).
