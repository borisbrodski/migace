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

## 28 December: the colours of native SQL (AC-07), and the last pass over the page (AC-08)

The owner answered question 165 on 28 December: both grammars, brought by MIG-Ace itself as WebAssembly. Before the answer they asked two things. How large is the grammar of PL/pgSQL: 135 KB, built on 27 December. Does the computer of a user need a compiler, or can a parser in JavaScript take its place: neither; a grammar of tree-sitter is WebAssembly, which Node runs as it is, and tree-sitter makes no parser in JavaScript.

### What was built

- **The grammars,** `migql/grammars/`: `postgres.wasm.gz` is the prebuilt file of the release v19.0.0 of `gmr/tree-sitter-postgres`, compressed, 751 KB of its 15 MB; `plpgsql.wasm.gz` was built from the sources of the same release with the command line of tree-sitter 0.27.3, 26 KB of 135 KB; the two queries for the colours and the licence beside them. The README of the folder says where each comes from, its size and its digest, and how to make them again. `tools/grammars/grammars.test.ts` holds the two files against those digests.
- **The runtime** is the npm package `web-tree-sitter` 0.27.3, a dependency of MigQL and of the npm package `migace` with an exact version, as the other packages with WebAssembly are. It has no script for an install and no native code.
- **`migql/src/lsp/native-colours.ts`:** reads a text with the grammar of SQL, and gives every capture of the query a kind of the protocol: keyword, variable, string, number, comment, type, function, operator, parameter. A body in dollar quotes of a `do` block or of a function is read by the grammar of its language: PL/pgSQL, or SQL again. Inside PL/pgSQL every piece of SQL is one node, which the grammar of SQL reads. A colour over several lines is one for each line, and no two colours overlap. The grammars are loaded when the first native text is coloured. Where they are missing or do not load, native SQL has no colours and nothing else changes.
- **The provider of the colours** (`migql-semantic-token-provider.ts`) gives them as semantic tokens, for every `native` text and for an item in SQL of the list `new-column`. So every editor that talks to the language server gets the same. The key picks the grammar: `postgresql` has one, another database has no colours yet.
- **The npm package** brings the folder `grammars/` and the runtime. `tests/package/package.test.ts` asks the language server of the installed package for the colours of a `do` block.
- **Nothing is reported from this reading,** as the criterion says.

### Measured

- The npm package: 1,307 kB packed and 4,473 kB unpacked, with the grammars. Its limit is 5 MB.
- The picture of the website, `website/public/img/editor-native-sql.png`, is a real one: VS Code 1.151.1 with the extension of this repository and its bundled server, on a copy of the bookshop with one more snippet, in a nested display (Xephyr), which this computer has in place of xvfb.

### Found on the way

- The query of the SQL grammar gives `<>` no colour, and `=` and `>` the colour of an operator. Left as the grammar has it.
- An `npm install` in the root rewrote 26 flags `"dev": true` of the lock. The lock that is committed is what npm writes for the new dependency.

### The tests, proven by deliberate breaks

`tools/break-series/breaks/m8-5-colours.json`, 22 breaks, in a copy: all are noticed. The first run had 24 and left two unnoticed, and both pointed at code that did nothing: a filter that kept the colour of a whole body away from its words, and a rule for two colours with the same start. The query of the grammar gives a text in dollar quotes no colour at all, so neither ever applied. Both are gone.

The tests of the extension in a real VS Code passed here with the new server, in the nested display. They have no test of their own for the colours: the test of the installed package asks its language server for them, and the picture shows them.

### The last pass over the page (AC-08)

The page of the editor listed quick fixes and hovers that do not exist: a missing `testdata` entry, a name for a constraint, a move to a `native` part, a block back into one line, the `todo` of `mig make`; the hover of a column with its type, the jump from the name of a snippet in a release file, and the search for every snippet that touches a table. The jump from the `uid` in a release file exists, in VS Code, and stays on the page. The two lists name what the language server has now. The section "Native SQL in colours" is new, with the picture.

### `drop constraint` (AC-05, question 164)

The owner answered question 164 on 28 December: MigQL gets the statement.

- **The statement:** `alter table <table> drop constraint <name>`, one more alternative of `alter table` in the grammar, with the construct `alter-table-drop-constraint` in `migql/constructs/`: its page, two examples that run on a database, two that are refused, and the text for administrators.
- **Completion** offers the constraints that the table has when the part runs, behind `alter table <table> drop constraint`. The table is the one of the statement.
- **A name that the table does not have** is an error at the name in an editor, with the names that are close. That needed no code: the database of the editor says it, as for an index.
- **`mig make`** writes the statement under `do` where it wrote native SQL: for a dropped check, unique constraint, foreign key and primary key.
- Nothing changes in a rolling upgrade: the drop of a constraint takes nothing from a version that runs.

### What is left of M8.5

Nothing of the spec. Run 52266351527 of `336bd72` (the colours) and run 52279925450 of `94ae198` (`drop constraint`, the last commit of the milestone) are green on Linux, Windows and macOS, in every job.


## 28 December: can the grammar give errors and completion too? A first try

The owner asked whether syntax errors or warnings and a basic completion can be derived from the grammar of tree-sitter, in a generic way, without a case for each statement. Tried with the SQL grammar of PostgreSQL and `web-tree-sitter` 0.27.3, in a script outside the repository. Nothing of it is built.

**Completion of words.** The runtime can say which symbols may follow a state of the parser (`language.lookaheadIterator(state)`, with the state behind the last word, `node.nextParseState`). That needs no case for a statement.

| Text before the cursor | Symbols that may follow | What they are |
|---|---|---|
| `create ` | 55 | `index`, `table`, `function`, `sequence`, `unique`, `temporary`, … |
| `alter table orders ` | 83 | `add`, `alter`, `drop`, `enable`, `attach`, … |
| `update orders set total = 1 ` | 73 | `where`, `from`, `returning`, the operators, … |
| `select id from orders ` | 433 | nearly every keyword: most keywords of PostgreSQL may also be a name, here the short name of the table |
| `select id from ` | 535 | everything: the text does not parse, the parser is in its error state and knows nothing |
| `alter table orders add column note text not ` | 535 | the same |

So it is generic and it is rough: good at the start of a statement and behind a complete piece, useless in the middle of a piece that does not parse yet, which is where an author types most of the time. Names of tables and columns do not come from a grammar at all; they come from the database of the editor, and where the grammar expects a table and where a column would be a small list of node types for each grammar.

**Errors.** The tree has `ERROR` and `MISSING` nodes, with no case for a statement either. What they say:

| Text | The tree says |
|---|---|
| `select id form orders` | an error at `orders`, not at `form`: `form` is read as the short name of `id` |
| `alter table orders add colum note text` | an error at `note`, not at `colum` |
| `create index ix on orders (note` | the whole statement is one error |
| `select from where;` | no error |

For PostgreSQL this adds nothing: the parser of PostgreSQL itself reads every native part already, and says exactly what and where. For a database without such a parser in MIG-Ace (Oracle, SQL Server, MySQL) it is what M8.5-AC-07a proposes: a warning, never an error, with a comment that switches it off.
