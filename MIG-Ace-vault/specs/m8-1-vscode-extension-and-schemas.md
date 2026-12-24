---
type: spec
status: done
milestone: M8.1
---

# M8.1 The VS Code extension and the schemas in the project

## Goal

An author installs one extension and gets, in every file of MIG-Ace, validation, completion, hover and quick fixes, also without a network. Every YAML and JSON file of MIG-Ace has a schema in the project, so that an editor without the extension still validates it.

## Non-goals

- Names of tables and columns from the state of the database: [M8.2](m8-2-names-from-the-state-of-a-part.md).
- IntelliJ IDEA and Eclipse: after M8.2.
- Publishing in the marketplace: with the first release, by the owner.

## Builds on

- [Editor support](../architecture/editor-support.md): the schemas in a folder of the project **[decided]**, the folder and the reference line **[direction]**.
- The language server of MigQL (`migql/src/lsp`) and the providers in `editors/vscode/`.
- [Answers after M7.5](../decisions/answers-after-m7-5.md): the simple checks of statements stay as warnings of the language server, only the low-hanging fruit. **[decided]**

## Choices of this spec

Each is **[direction]**; names are provisional.

1. **One extension,** `openbrod.migace`, in `editors/vscode/`, with the language server bundled into it. It needs no Node on the computer beyond the one of VS Code.
2. **The version of the language server is that of the project** when the project has the npm package installed (`node_modules/migace`), otherwise the bundled one; the status bar says which.
3. **The schemas** are written by `mig schemas` into `.migace/schemas/` and committed.

## Acceptance criteria

Schemas:

- **M8.1-AC-01** `mig schemas` writes one JSON Schema for each kind of file: a snippet, `migace.yaml`, the local and the user file, a release file, the fingerprint file. It writes nothing when the files are as they should be, and `mig schemas --check` ends with exit code 1 when they are not.
- **M8.1-AC-02** `mig make` writes the line `# yaml-language-server: $schema=<relative path>` at the top of a snippet; `mig release` and `mig compile` write the reference into their files. A command that writes a file with a reference writes the schemas when they are missing.
- **M8.1-AC-03** Schemas of another version of MIG-Ace than the tool: a warning in every command that reads the project, with the command that writes them again.
- **M8.1-AC-04** Every file of the bookshop and of the samples is valid against its schema, and a list of wrong files (an unknown key, a wrong type, a missing mandatory key, for each kind) is refused, by a plain JSON Schema validator in a test.

The extension:

- **M8.1-AC-05** It starts for `*.migql.yaml` and for the other files of MIG-Ace in a folder with a `migace.yaml`, and for nothing else. Opening a YAML file of another project starts nothing.
- **M8.1-AC-06** In a snippet: the findings of `mig compile` as the author types, with the same texts; completion of keys, actions, functions with their aliases, and of the names of parts and snippets where one is referred to; hover with the text for administrators of a construct; go to the snippet behind a `uid` or a name.
- **M8.1-AC-07** Quick fixes: `changed: ` for an edited released snippet, with the cursor behind it **[decided]**; a `uid` for a snippet without one; `former-names` after a rename of a part of a released snippet.
- **M8.1-AC-08** With `ha.enabled`, the simple checks of a `start` part as warnings: a drop of a table or a column, a rename, a mandatory rule, a narrower type; each with the quick fix that adds `phase: finish`. They are few and say that `mig test` decides. A project without `ha.enabled` gets none.
- **M8.1-AC-09** The commands of the palette: compile, test, make, each in a terminal of the editor with the `mig` of the project.
- **M8.1-AC-10** Nothing under `releases/` and `archive/` is treated as an active snippet; a release file is opened read-only with a line that says why.
- **M8.1-AC-11** Tests that drive a real VS Code (`@vscode/test-electron`) on the three systems of the workflow, without Docker: open the bookshop, wait for the findings of a broken snippet, apply each quick fix, complete a key. Plus the unit tests of the providers in the fast stage.
- **M8.1-AC-12** `npm run stage` builds the `.vsix` into the staging folder, and `npm run test:samples` installs it into a clean VS Code and opens a sample.
- **M8.1-AC-13** The start of the extension on the bookshop takes under two seconds on the computers of the workflow, and typing in a snippet of 200 lines gives findings within half a second; both are measured in a test and written to the journal.

## What to write down

What the YAML extension of Red Hat does in the same file, and how the two are kept from reporting the same thing twice (question 8 of the open questions is decided here: write the proposal to the journal, the owner answers).
