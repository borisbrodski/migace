---
type: spec
status: in work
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

- **M8.5-AC-05** Completion offers names where MigQL has a place for them, from the state before the part: the names of constraints in the question `constraint <table>.<name> exists`, the names of indexes after `drop index` and in `index <name> exists`, and the names of sequences in `next value for` and `sequence <name> exists`. A name of this kind that does not exist there is an error at the name with the names that are close, as for a table. **Corrected by the review on 28 December (question 164):** the criterion named `drop constraint`, a statement that MigQL does not have; that was a mistake of the spec. Whether MigQL gets such a statement is a question of its own for the owner.
- **M8.5-AC-06** In a row of `testdata` completion offers the columns of the table as they are after the snippet, and of `testdata-before` as they are before it, with their types in the detail; a column that the table does not have at that point is an error at its name. A mandatory column without a default that a row leaves out is named in a hint.
- **M8.5-AC-07** Native SQL, for the prototype: syntax highlighting and nothing more; no completion in it, and its names are checked as today. **[decided]** The way is the owner's idea of 27 December: tree-sitter inside the language server, so that every editor gets the same. First a look, written to the journal before code: the grammars of tree-sitter for SQL that exist today, for PostgreSQL, MySQL and MariaDB, Oracle with PL/SQL, and SQL Server, each with its licence, how alive it is, how it is loaded in Node (as WebAssembly), its size, and how many of a set of real statements of each database it reads without an error; for PostgreSQL also the statements of the bookshop and of `migql/constructs/`. Then build, for PostgreSQL: the language server reads the text of a native part with the grammar and gives the editor the colours as semantic tokens. The key of the native part (`postgresql`, later others) picks the grammar. Nothing is reported as an error from this reading: for PostgreSQL the parser of PostgreSQL itself decides, as today.
- **M8.5-AC-07a** The look of M8.5-AC-07 covers the procedural languages too, everything that a native part can hold: PL/pgSQL, PL/SQL, the procedures of MySQL and of SQL Server. **[decided]** The journal ends with a proposal for the owner, not built, under these decisions of 27 December: a permissive grammar is fine; whatever such a reading finds is a warning, never an error; and a comment in the native text switches one finding off, by its code, for the statement that follows, because a newer syntax than the grammar knows may be in use. The proposal says the form of that comment, which findings would be reported, and for which database it is worth it, given how many real statements its grammar reads.
- **M8.5-AC-08** The website page of the editor lists what is built, and nothing else.

