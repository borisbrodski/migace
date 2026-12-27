---
type: spec
status: open
milestone: M8.5
---

# M8.5 The editor after the answers of 27 December

## Goal

Three answers of the owner about the editor are built. **[decided]**, see [Answers after M7.5](../decisions/answers-after-m7-5.md), sixth round.

## Acceptance criteria

- **M8.5-AC-01** A part with a condition that the database of the editor cannot answer, one that asks for rows, is edited like any other: it counts as one that runs, its names are checked against the state before it, and completion works in it. What it changes does not go on: the part behind it, and every snippet behind, sees the state as it was before the conditional part. **[decided]** A condition about the structure (`table … exists`, `column … exists` and the like) is answered from the state, as today, and its part runs or does not run by the answer. **[direction]**
- **M8.5-AC-02** The note at such a part says in one sentence which of the two was taken and why. There is no stop of the checks behind it.
- **M8.5-AC-03** A snippet that the newest baseline has run, a snippet under `archive/`, and a file `*.migql.yaml` outside the folder of the setting `migrations` get the basic support: the grammar, the keys, the actions and functions, the findings that need no database, the quick fixes for `uid`, `former-names` and `changed`. They get nothing that needs the names of tables and columns: no suggestion, no warning, no hover and no quick fix of that kind, and no colour for a checked name. The status bar says in a few words why. No state is built for such a file. A test for each of the three kinds of file.
- **M8.5-AC-04** The language server offers no completion and no hover in `migace.yaml` and the other settings files, and the extension does not start for a `.yaml` file that is no file of MIG-Ace. What is built for the settings files stays: a refusal of the project is shown in the file when it is saved. The page of the editor says that completion in the settings files comes from the schemas of the project and a YAML extension.

Completion, from question 145. **[decided]**

- **M8.5-AC-05** Completion offers the names of the constraints of the table after `drop constraint`, the names of the indexes after `drop index`, and the names of the sequences where a statement takes one, from the state before the part. A name of this kind that does not exist there is an error at the name with the names that are close, as for a table.
- **M8.5-AC-06** In a row of `testdata` completion offers the columns of the table as they are after the snippet, and of `testdata-before` as they are before it, with their types in the detail; a column that the table does not have at that point is an error at its name. A mandatory column without a default that a row leaves out is named in a hint.
- **M8.5-AC-07** Native SQL gets syntax highlighting and nothing more: the extension for VS Code marks the text of a native part as SQL for the colours of the editor, by the grammar of the editor for SQL, and for PostgreSQL by the one for that dialect where the editor has one. No completion in it; its names are checked as today. Write to the journal how the other editors get the same: IntelliJ IDEA by its injection of a language, and the editors that use tree-sitter by a query that injects their SQL grammar into the YAML of a snippet, with the file that such an editor needs in `editors/`.
- **M8.5-AC-08** The website page of the editor lists what is built, and nothing else.

