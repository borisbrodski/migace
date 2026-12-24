---
type: architecture
status: mixed
---

# Editor support

How an editor helps the author of a snippet. The language server of MigQL exists since M1; this note holds what the project owner decided on 19 December 2026 and the working assumptions for M8. See [Answers after M6.4](../decisions/answers-after-m6-4.md).

## Schemas in the project

- Every file of MIG-Ace that is YAML or JSON has a JSON Schema: a snippet, `migace.yaml`, the local and the user file, a release file, and the file of the fingerprint. **[direction]**
- The schemas are files in one folder of the project, so that an editor validates and completes without a network and without the language server of MigQL. **[decided]**
- The folder is provisionally `.migace/schemas/`. `mig` writes it and brings it up to date with its own version; it is committed. A file of another version of MIG-Ace than the tool is a warning with the command that writes it again. **[direction]**
- Built with [M8.1](../specs/m8-1-vscode-extension-and-schemas.md): `mig schemas` writes `migql.schema.json` (a snippet), `migace.schema.json`, `migace.local.schema.json`, `user.schema.json`, `release.schema.json` and `fingerprint.schema.json`, each with a line `$comment` that names the version of MIG-Ace that wrote it; `mig schemas --check` ends with 1 when one is missing or different. The schema of a setting stands with its check in `cli/src/settings.ts`, and a test tries the same values on both. `mig make` writes the reference as the first line of a snippet, `mig release` as the second line of a release file, behind the line that says who wrote the file, and `mig compile` as the key `$schema` of the fingerprint file. A file outside the project folder gets no reference: the fingerprint file that the Gradle plugin puts into a JAR has none. These commands write the schemas when the project lacks one, and never when it has all. **[direction]**
- A folder alone is not enough: an editor finds a schema through a reference. A YAML file carries the line `# yaml-language-server: $schema=<relative path>` at its top, which the YAML servers of VS Code, IntelliJ, Neovim and others read; a JSON file carries the key `$schema`. `mig make`, `mig release` and the build write them. The schema is also proposed to the public catalogue SchemaStore for editors that are online. **[direction]**

## Names of tables and columns

- The language server knows the exact schema that a part meets, and completes and validates names against it: a table that does not exist yet at this part is an error while the author types. **[decided]** as a goal.
- The state is built as the proof builds it: the baseline, then every earlier snippet and part. **[decided]**
- The language server always works in PostgreSQL in memory (PGlite), whatever the database of the project is. A server such as Oracle is too slow to ask on every key stroke. **[direction]**, proposed by the owner.

Working assumptions of the review, **[direction]**:

- **No rows.** Names need the structure only. The language server loads the baseline without its rows, so every statement runs on empty tables in milliseconds, and a data part costs nothing.
- **A neutral statement runs in its PostgreSQL form.** MigQL is neutral, so the PostgreSQL generation of a part gives the same names as the generation for another database. A native part for another database cannot run in PGlite; the state after it is taken as unchanged, and names after it are completed without being validated.
- **One state per snippet is kept.** The database as it is before the snippet that is edited is built once in the background and kept. Authors edit the newest snippets, so this state rarely changes. It is stored on disk under a key made of the baseline and the checksums of every earlier part, so the next start of the editor finds it.
- **Inside the snippet, parts are replayed.** The parts of the edited snippet run in one transaction with a savepoint before each part; after each part the names are read. An edit of part 4 goes back to the savepoint of part 4 and runs from there. Statements that cannot run in a transaction, such as an index built concurrently, run in their plain form.
- **A part that does not parse or fails** leaves the state as it was. The parts after it are completed from that state, and the server says that names there are not checked.
- **It can be switched off.** **[decided]** for large databases and for computers with few resources. The machine setting is provisionally `editor.schema-state`, with `on`, the default, and `off`. As a machine setting it can stand in `migace.yaml` for a whole project with a large schema, or in the user file for one weak computer. The server also switches itself off for the session, with a note to the author, when building the state takes longer or needs more memory than a limit that can be set. **[decided]** on 19 December 2026; the name of the setting and the limits are **[direction]**.
- **Without a baseline, or while the state is built,** the server works as today: syntax, checks without names, hover.

Built with [M8.2](../specs/m8-2-names-from-the-state-of-a-part.md), and where it differs from the assumptions above:

- **No savepoint.** The parts of the edited snippet run in one transaction that is never committed and is rolled back at the end; the next edit runs them again. The run stops at the first part that fails or is not run, and the parts behind it get the names before that part. Measured: 0.05 to 0.25 seconds for ten parts on 50 to 1,000 tables.
- **A name is checked by running the part.** What PostgreSQL does not find is the error, at the name in the text; so native SQL is checked like MigQL, and the finding is the one of `mig test`.
- **The state is kept as the compressed files of the database** in `.migace/state/` of the project, 5 to 9 MB each, the newest four. The folder has a `.gitignore` of its own. The key is made of the statements of the earlier parts, not of their checksums: another version of MIG-Ace can generate other statements for the same checksum.
- **The names** are the tables and views with their columns and the types of the columns. Completion offers them at the place of a table and of a column in a statement of MigQL.
- **The settings** are `editor.schema-state` (`on`, `off`), `editor.schema-state-seconds` (30) and `editor.schema-state-memory` (2,048 MB), all machine settings and provisional names.
- **The editor is told** with the notification `migace/names`: `waiting`, `building`, `checked`, `unchecked` with a reason, `off` with a reason. The extension for VS Code shows it in the status bar.
- **With rolling upgrades** the state follows the phases: see `cli/src/names-timeline.ts`.

Built after the owner's answers of 24 December ([Answers after M7.5](../decisions/answers-after-m7-5.md), question 147):

- **Opening a file costs nothing.** The names of a snippet start with its first edit, or when the author has looked at it for five seconds. The protocol has no message for a file that is looked at: the file of the last question that the editor asked about one file counts (`onAsked` in `migql/src/lsp/server.ts`, which reads every message before the server takes it). An editor asks such questions, colours, folding, symbols, for a file that it shows. A file that is only open is told `waiting` with `migace/names`.
- **A checked name has a colour.** The language server answers the semantic tokens of the protocol (`migql/src/lsp/migql-semantic-token-provider.ts`): a table is a `class`, a column a `property`, where the names before or behind its part have it. The names behind a part are those before the next one, and behind the last part those at the end of the run (`after` of `statesOfParts`). A part that the run did not reach has no colours.
- **A part that stays unchecked is grey.** A part that the run did not reach, and a snippet whose names are not checked at all, get a finding of the kind "hint" with the tag "unnecessary" (`greyOf` in `cli/src/ls-names.ts`), which editors show as grey text and put in no list. Names that are switched off leave the text as it is: a choice of the session, since the author or a limit decided that, and a whole project in grey would be hard to read.
- **One chain of states.** The key of a state is a digest of the key before it and of the next part, from the key of the baseline alone (`planOf` in `cli/src/ls-names.ts`). `SchemaStates.at` takes the chain and starts from the furthest state on it that is there: the database in memory, which then goes on, or the files of one. The baseline alone is kept as the first state of every chain.
- **An edit that breaks a later snippet.** When the names of a file are worked out and the author has paused for a second, `NamesOfAnEditor.behind` runs the parts of the file and then `partsBehind` of `cli/src/names-timeline.ts` in one transaction that is taken back. The first part that fails there is a finding for the file of its snippet, kept in a store of its own (`validation.BehindFindings`), so that the names of that file, when it is edited itself, take its place. The language server publishes findings for a file that is not open, as it does for the findings of `mig compile`. It builds no state for this.
- **While a state is built** the server shows progress of the protocol with the title "MIG-Ace: reading the names of the schema", and asks the editor to fetch the colours again when the names of a file are there.
- **The database works in a thread of its own.** PGlite keeps the thread that asks it from everything else while it starts, 1.2 seconds for the first database and about three on a slow computer. In the thread of the language server that was a server that did not answer. See `workerDatabases` in `databases/postgresql/`.

The measurements and the decisions of the session are in the [journal](../journal/2026-12-24-m8-2-names-from-the-state-of-a-part.md); questions 142 to 145 wait for the owner.
