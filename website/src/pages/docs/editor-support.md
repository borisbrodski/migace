---
layout: ../../layouts/Doc.astro
title: Editor support
description: A language server that knows your schema - completion, checks and quick fixes for snippets in VS Code and IntelliJ IDEA.
lead: The MIG-Ace editor support knows your database schema. It completes almost everything you type in a snippet, and it reports mistakes before any build runs.
figure: completion
audience: developer
---

## It knows your schema

Most SQL you write in a migration is typed blind: the editor does not know which tables and columns exist. MIG-Ace does. It comes with a language server, the same kind of helper that gives your IDE its Java support, and that server has your schema in memory.

In the picture above, `ship_by` is offered although no database has that column yet. An earlier part of the same snippet adds it.

## What is completed

| Where you type | What is offered |
|---|---|
| A new line in a snippet | The keys that are allowed there, such as `parts`, `testdata`, `when` |
| Inside a part | `do`, `insert`, `native`, `verify-before`, `verify-after`, `batch`, and every [action](/docs/actions/), each with a short explanation |
| Inside an action | The parameters that are still missing, the mandatory ones first |
| At the start of a statement | `alter table`, `create index`, `update` and the other statements |
| After `update`, `from`, `alter table`, `references` | The tables of your schema |
| After `set`, in `where`, in a column list | The columns of that table, each with its type |
| After `drop index`, and in the question `index … exists` | The indexes that exist at that part, each with its table |
| After `alter table <table> drop constraint`, and in the question `constraint <table>.… exists` | The constraints of that table |
| After `next value for`, and in the question `sequence … exists` | Your sequences |
| In an expression | Functions such as `upper`, `trim`, `coalesce`, `days` |
| In `ran …` | The parts of the snippets of the project, each as `<snippet>.<part>` |
| In a `testdata` row | The columns of the chosen table that still have no value, with their types: as the table is after the snippet, and for `testdata-before` as it is before it |
| In the column list of `insert` | The columns of the target table, each with its type |

A name of an index or a sequence that does not exist when its part runs is an error at the name, with the names that are close, as for a table or a column. The same holds for a column in a row of test data that its table does not have at that point. And when a row leaves out a column that is mandatory and has no default, a hint at the row names it: the proof gives such a column a value.

## The schema at that point in time

A snippet from last year must not suggest a column that was added last week. So the editor does not use today's schema. For the snippet you are editing, it works out what the schema looks like **at that point**, after all earlier snippets ran.

It follows the parts above your cursor too. A column added in the first part of a snippet is offered in the second.

## Errors while you type

```text
20260525-1100-orders-ship-by.migql.yaml:14
  The table orders has no column shipby when this part runs. Did you mean ship_by?
```

```text
20260601-0900-book-price-check.migql.yaml:9
  Constraint without a name. Suggested name: ck_book_price
```

The editor also keeps a small PostgreSQL in memory. It runs the parts of the snippet you are editing there and undoes them right away. So a table or a column that does not exist when a part runs is an error at its name while you type, and it is the error that `mig test` would report for the same part. Native SQL is checked the same way.

Whatever else PostgreSQL refuses is an error too, with the words of PostgreSQL and at the place that PostgreSQL names: a value of the wrong type at the value, a column that exists already, an operator that the types do not have. Native SQL is read by PostgreSQL's own parser before that, so a syntax error stands at the word where the parser stopped, in the editor and in `mig compile`:

```text
migrations/20261206-0900-order-note.migql.yaml:8:36: error: PostgreSQL cannot read the native SQL: syntax error at or near ")"
```

Two things are not errors. The database of the editor has no rows, so it cannot find what only your rows break; `mig test` with test data does that. And it runs a part inside a transaction that it undoes: a statement that PostgreSQL refuses there, such as `vacuum`, is a note at the part, because a run of the script does not fail there.

### Basic support and full support

- **Opening a snippet costs nothing.** It opens like any file, with basic support at once: syntax errors, the findings of `mig compile`, completion of keys, keywords and functions, hover and quick fixes. The status bar says `basic support`. Go through ten snippets to find one, and nothing is built.
- **Full support starts with your first edit,** or when you have looked at the snippet for five seconds. Then the names of its tables and columns are checked and completed.
- **The text shows how far it is.** A table or a column that was checked has a colour of its own, the colours that your theme gives to classes and properties. A name without a colour is not checked yet, or it is wrong, and then it has an error. A part whose names cannot be checked is grey: one behind a part that is broken, and one whose condition asks for rows. A snippet whose names are not checked at all, such as one that the baseline has already run, is grey as a whole, and the tooltip of the grey text says why.
- **While the state is built,** the editor shows progress in its status area, and everything of basic support keeps answering: the database works beside the language server, not in its way.

Colours, grey text and progress are standard parts of the language server protocol, so every editor that speaks it shows them.

### How the names are worked out

- **The state before the snippet is built once.** When the names of a snippet start, the language server loads the newest [baseline](/docs/proof-loop/) without its rows and runs the parts of every snippet before yours. Until that is done, the status bar says `names are not checked yet`, and everything else works. For the bookshop this takes about two seconds, and well under a second for every edit after it.
- **It is kept on your disk,** in `.migace/state/` of the project. The folder keeps itself out of git. The next start of the editor restores the state and builds nothing. The folder holds the newest four states.
- **The states form one chain.** The state before a later snippet is the state before an earlier one and the parts between them. So when you move on to another snippet, the editor goes on from the state it has, and the baseline alone is kept as a state of its own: its dump is loaded once, whatever changes in the snippets.
- **A part that cannot run leaves the state as it was.** That is a part that does not parse yet, a part that PostgreSQL refuses, and a native part for another database. The parts behind it are still completed, from the state before it, and one note at the part says that the names behind it are not checked.
- **A part with `when` is edited like any other.** A condition about the structure, such as `column orders.status exists`, is answered from the state before the part: the part runs or is left out, and a part that is left out is grey. A condition that asks for rows, such as `table orders has rows`, has no answer in a database without rows. Such a part is checked as one that runs: its names are checked and completed against the state before it. What it changes is not there for the parts behind it, and for every later snippet. A note at the part says in one sentence which of these the editor took.
- **With [rolling upgrades](/docs/zero-downtime/),** a part of the phase `start` still sees what the `finish` parts of earlier snippets of the same release will remove, and a part of the phase `finish` does not.
- **An edit can break a later snippet.** When you rename a column that a snippet behind yours still uses, the error belongs to that snippet. A second after you stop typing, the editor runs on through the snippets behind yours and shows the first part that fails, in the file of its snippet. That file does not have to be open: it is marked in the list of problems and in the explorer. Mend your edit and the mark is gone.
- **Three kinds of snippet get the basic support, and no state is built for them:** a snippet that the newest baseline has already run, a snippet in the archive, and a file `*.migql.yaml` that lies outside the folder of the snippets of the project. They keep the grammar, the keys, the actions and functions, the findings that need no database, and the quick fixes for `uid`, `former-names` and `changed`. They get nothing that needs the names of tables and columns: no suggestion, no warning, no hover, no quick fix and no colour of that kind. The text is grey when you stay on it, and the status bar says why in a few words.

### Switching it off

The PostgreSQL in memory needs about 600 MB, whatever the size of the schema. On a computer with little memory, or for a very large schema, switch the names off:

```yaml
# migace.local.yaml, or the user file, or migace.yaml for the whole team
editor:
  schema-state: off
```

The language server also switches them off by itself, until you start the editor again, when building the state takes longer than `editor.schema-state-seconds` (30) or when it uses more memory than `editor.schema-state-memory` megabytes (2048). It says so once. Everything else goes on: the checks of the file, the findings of `mig compile`, the completion of keys and functions.

Every finding of `mig compile` is shown too, with the same text at the same place, for what you have typed and not yet saved. That includes what only the whole project shows, such as a snippet without a `uid` or a part that takes views away for a time. It comes a moment after you stop typing.

A mistake in `migace.yaml` or `migace.local.yaml` shows in that file when you save it, in the words of the commands.

## Native SQL in colours

A `native` part holds SQL of your database, which MigQL sends as it is. The editor still shows it as SQL: keywords, names, texts, numbers and comments each have their colour. In a `do` block, and in the body of a function, the same holds for PL/pgSQL, and for the SQL inside it.

![A snippet in VS Code: a statement of MigQL, a native update with a subquery, and a do block in PL/pgSQL, each in the colours of its language](/img/editor-native-sql.png)

- **It needs nothing from you.** The language server brings the grammars of PostgreSQL and of PL/pgSQL, so every editor that talks to it shows the same colours. Nothing is installed or compiled on your computer for them.
- **The key picks the grammar.** Under `postgresql:` the text is read as SQL of PostgreSQL. SQL of another database has no colours yet.
- **Keywords are completed** from the same grammar, where it can say what follows: at the start of a statement, and behind a complete piece such as `alter table orders `, where it offers `add`, `alter`, `drop`, `rename` and the rest. The list is long rather than exact. Inside a piece that is not finished, such as behind `select id from `, the grammar knows nothing and the editor offers nothing; names of tables and columns are not completed in native SQL.
- **This reading reports nothing.** Whether PostgreSQL takes a statement is decided by PostgreSQL's own parser, and a table or a column that does not exist is an error from the database of the editor, as described above.
- **The same in the list `new-column`** of a rename, for an item in the SQL of the database.

## Hints for rolling upgrades

In a project with `ha.enabled`, a part of the phase `start` runs while the release before still runs. The editor warns when such a part plainly takes something from that release:

- it drops a table,
- it gives a column another name with `alter table … rename column`,
- it makes a column mandatory,
- it gives a column a narrower type than the column has: a shorter text, a smaller whole number, or a number with fewer digits. The message names both types.

```text
This part runs in the phase start, while instances of the release before still run, and it drops the table order_archive,
which they may still use. "mig test" decides: when its proof of the rolling upgrade refuses the part, the part belongs in
the phase finish.
```

These are hints, and only the editor gives them. The [proof](/docs/zero-downtime/) of `mig test` decides. The drop of a column and the action `column-rename` get no such hint: MIG-Ace spreads them over the two phases itself.

One finding about a start part is an error, with full support: a `column-rename` without the list `new-column`, for a column that has an index or a constraint when the run reaches the part. In a rolling upgrade the rename builds the column a second time, with what the part says and nothing else, so the index would be gone after the finish phase. The editor knows what the column has, and a quick fix writes the list. `mig test` fails for the same reason, with the same text. See [The part says what the new column has](/docs/zero-downtime/#the-part-says-what-the-new-column-has).

Where MIG-Ace generates something else than the part says, the editor tells you so, as an information at the operation: at `column-rename`, at the drop of a column, and at a `create index` or a unique constraint in a start part, whose index is built with `concurrently`. The text says what is generated and why. `mig compile` prints the same once for a part, as a note; see [What MIG-Ace generates instead](/docs/zero-downtime/#what-mig-ace-generates-instead).

## Quick fixes

- Add `changed:` to a released snippet that you edited, with the cursor behind it, ready for the reason.
- Keep the released name of a part that you renamed: `former-names`. Then the snippet is as it was released, and needs no `changed:`.
- Give a snippet its `uid`.
- Move a part to the phase `finish`, at a hint for rolling upgrades.
- Write what the new column of a `column-rename` has: the list `new-column`, from what the column has before the part.
- Write the action in place of a statement under `do` that an action does better, such as `column-set-not-null`.
- Move a one-line value into a literal block, where YAML would read the line another way.
- Add `todo` to a part that still has a `?` in its statement.

## Hover and navigation

- Hover over the name of a part to see the exact PostgreSQL statements MIG-Ace will run for it, and below them what they do to a database that is in use: the text for administrators, which the migration script carries too.
- Hover over a key, an action, one of its parameters or a function to see what it is for.
- Hover over `ran order-status.link-status` to see the statement of that part, and jump to the part.
- Hover over a name that `let` defines to see its definition, and jump to it.
- In a release file, in VS Code, go from the `uid` of a snippet to the snippet.

## In VS Code

- **One language server for each project.** A project is a folder with a `migace.yaml`. The server is the one of the npm package `migace` that the project has installed, so the editor and your build know the same MigQL. A project without the package gets the server that the extension brings. The status bar says which one runs: `MIG-Ace 0.3.1`, or `MIG-Ace 0.4.0 (bundled)`. Behind it, it says when the names of tables and columns of the snippet you look at are not checked, and its tooltip says why.
- **No Node on your computer.** The server runs with the Node of VS Code.
- **The palette** has `MIG-Ace: Compile`, `MIG-Ace: Test` and `MIG-Ace: Make`. Each runs `mig` in the project of the file you look at, in a terminal of the editor.
- **A release file and an archived snippet are opened read-only,** with a line that says why. `mig release` writes a release file, and nobody edits it; an archived snippet has run on every database.
- **It stays out of other projects.** In a workspace without a `migace.yaml` the extension does nothing, also for YAML files.

## Installation

| Editor | How |
|---|---|
| VS Code | Install the MIG-Ace extension. |
| IntelliJ IDEA | Install the MIG-Ace plugin. |
| Neovim and others | Use `mig ls` as the language server for `*.migql.yaml` files. |

## Without the extension

Snippet files end in `.migql.yaml` and are valid YAML. Any editor shows them with YAML colours.

For basic help without the MIG-Ace extension, the project holds a JSON Schema for every file of MIG-Ace, in `.migace/schemas/`. [`mig schemas`](/docs/commands/#mig-schemas) writes them, and you commit them, so they work without a network. A YAML editor then completes the keys of the file format, shows their documentation and reports a wrong or unknown key. Statements inside `do` are plain text in this mode.

An editor finds the schema of a file through a reference in the file. `mig make` writes it as the first line of a snippet, `mig release` into the release file, and `mig compile` into the fingerprint file as the key `$schema`:

```yaml
# yaml-language-server: $schema=../.migace/schemas/migql.schema.json
migration: 20260309-1400-review-table
```

The path is relative to the file. The YAML support of VS Code, IntelliJ IDEA, Neovim and others reads this line. Add it yourself to a snippet you write by hand, and to `migace.yaml` with `$schema=.migace/schemas/migace.schema.json`.

## The settings files

The language server of MIG-Ace is for snippets, the files `*.migql.yaml`. It offers no completion and no hover in `migace.yaml`, `migace.local.yaml`, a release file or any other YAML file, and the extension does not start for a YAML file that is no file of MIG-Ace.

Completion and hover in the settings files come from the JSON Schemas of the project and the YAML support of your editor, as the section before says. One thing the language server does for the project file: when you save a `migace.yaml` that the commands would refuse, the refusal is shown in the file, with the text of the commands.

## How it is built

The language server is written in TypeScript with [Langium](https://langium.org), a framework for building languages and their editor support. For the schema it uses [PGlite](https://pglite.dev), a real PostgreSQL that runs in memory inside the language server. Nothing has to be installed or started for it. It runs in a thread of its own, so the editor keeps answering while the schema is built.

## In code review

A snippet is a small YAML file with familiar SQL inside, so it reads well in a pull request on GitHub or GitLab without any tool. The [release file](/docs/releases-and-branches/) and the schema snapshot show the reviewer what a change means for released snippets and for the schema.
