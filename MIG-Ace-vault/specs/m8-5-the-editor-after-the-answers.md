---
type: spec
status: open
milestone: M8.5
---

# M8.5 The editor after the answers of 27 December

## Goal

Three answers of the owner about the editor are built. **[decided]**, see [Answers after M7.5](../decisions/answers-after-m7-5.md), sixth round.

## Acceptance criteria

- **M8.5-AC-01** A condition that the database of the editor cannot answer, one that asks for rows: in the snippet that is edited the part counts as one that runs. Its names are checked and completed, and the parts behind it in the same snippet see what it changes. In every snippet before the edited one, such a part counts as one that does not run, and the state goes on without it. A condition about the structure (`table … exists`, `column … exists` and the like) is answered from the state, as today. **[direction]**: this is how the review reads "true inside, false behind"; if the coder reads it otherwise, ask.
- **M8.5-AC-02** The note at such a part says in one sentence which of the two was taken and why. There is no stop of the checks behind it.
- **M8.5-AC-03** A snippet that the newest baseline has run, a snippet under `archive/`, and a file `*.migql.yaml` outside the folder of the setting `migrations` get the basic support: the grammar, the keys, the actions and functions, the findings that need no database, the quick fixes for `uid`, `former-names` and `changed`. They get nothing that needs the names of tables and columns: no suggestion, no warning, no hover and no quick fix of that kind, and no colour for a checked name. The status bar says in a few words why. No state is built for such a file. A test for each of the three kinds of file.
- **M8.5-AC-04** The language server offers no completion and no hover in `migace.yaml` and the other settings files, and the extension does not start for a `.yaml` file that is no file of MIG-Ace. What is built for the settings files stays: a refusal of the project is shown in the file when it is saved. The page of the editor says that completion in the settings files comes from the schemas of the project and a YAML extension.
