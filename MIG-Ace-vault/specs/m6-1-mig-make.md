---
type: spec
status: done
milestone: M6.1
---

# M6.1 `mig make`: snippets from the comparison

## Goal

A developer changes an entity, Hibernate writes the new `schema/`, and `mig make` writes the snippets that bring an older database there. It asks what it cannot know. Without a console it writes a `todo`, and the build fails until someone decides.

`mig make` runs the comparison of the proof loop, so a generated snippet is right by construction: after writing, the tool migrates again and must find no difference.

This spec has no LLM: one snippet per table, plain names. Names and grouping by an LLM are [M6.2](m6-2-llm-names.md).

## Non-goals

- Names and grouping by an LLM. M6.2.
- Snippets for views, functions, procedures and triggers. They come from `schema/` after the snippets.
- Extensions. An administrator creates them.
- Data parts beyond one value for the rows that exist: converting old values, joins.
- Phases (`start` and `finish`) and the zero-downtime check. M7.
- Releases and the order by branch. Snippets are ordered by their time stamp, as today.
- The quick fixes of the editor. M8.

## Builds on

- [Snippet generation](../architecture/snippet-generation.md) and [the decision](../decisions/snippet-generation-is-a-main-feature.md). **[decided]**
- [M5.2](m5-2-proof-loop.md): the expected schema, loading a baseline, running the script, the comparison.
- [M5.5](m5-5-corrections.md): materialized views in the model, and what is not compared.
- [M5.6](m5-6-descriptions-in-the-script.md): `doc` of a part, and the texts for administrators of every construct. [The decision](../decisions/descriptions-for-administrators.md): `mig make` writes the descriptions. **[decided]**
- [Actions](../migql/actions.md): where an action exists, `mig make` writes the action.
- [M5.3](m5-3-test-data.md): test data entries and the coverage rule.
- The page [Generated snippets](../../website/src/pages/docs/generated-snippets.md). Where this spec and the page differ, the spec holds and the journal lists the difference.

## Choices of this spec

Each is **[direction]**. Names of commands and options are provisional.

1. **The state that the snippets reach is a baseline migrated with the snippets of now.** By default the last baseline in the order of `mig test`; `--from <name>` chooses another. A project without a baseline gets the hint to run `mig baseline` first. Test data is not inserted; only the structure counts.
2. **Where MigQL cannot say it, the part is native.** For example a sequence, an enum, a domain, a materialized view, or a default that MigQL cannot read. The report says which parts are native.
3. **A change that could lose data is asked about:** a rename candidate, a type that becomes narrower, a column that becomes mandatory without a default, and a removal of a column or a table. **[decided]** for the removal, see [Answers after M5.4](../decisions/answers-after-m5-4.md): in a terminal it is confirmed; `--batch` accepts it and prints a note.
4. **A generated snippet gets test data entries.** For every table that it creates or whose columns it changes, one entry `fill: all` and one `fill: required`. Without an LLM they have no values, so `mig test` passes after `mig make` without more work and the author sees where the rows come from. With an LLM, [M6.3](m6-3-llm-test-data.md) gives them realistic values. **[decided]**, see [Answers after M5.4](../decisions/answers-after-m5-4.md).
5. **Questions go through an interface.** In a terminal they are asked there; in the tests they are answered by the test. Without a terminal, or with `--batch`, nothing is asked and every open decision becomes a `todo`.

## Order of work

1. From two models to a list of changes, each with what it needs to know. No files, no questions.
2. From a change to the parts of MigQL, kind by kind.
3. The order of the parts and of the snippets.
4. Writing the files: name, time stamp, uid, the YAML of the profile.
5. Questions and `todo`.
6. The command, its report, and the check after writing.
7. The bookshop: each change of the page Generated snippets as a test.

## Acceptance criteria

### The comparison

- **M6.1-AC-01** `mig make` reads the project as `mig compile` does and stops with exit code 1 on an error of a snippet, also on a `todo` that is left.
- **M6.1-AC-02** It builds A from `schema/`, loads the baseline of choice 1, runs the script of the snippets of now on it, and reads B. A part that fails ends the command with exit code 1 and the report of `mig test` for that part.
- **M6.1-AC-03** When A and B are equal it prints `Nothing to generate: the snippets reach schema/.` and ends with exit code 0. It writes nothing.
- **M6.1-AC-04** Differences in views, functions, procedures, triggers and extensions are not turned into snippets. The report lists them as `left to schema/` or, for an extension, `an administrator creates it`.

### From a difference to parts

- **M6.1-AC-05** A missing table: one `create table` with its columns, its primary key, its unique constraints and its checks. Its foreign keys are separate parts with the action `constraint-add-foreign-key`; its indexes are separate parts. Every constraint and index keeps the name it has in A.
- **M6.1-AC-06** A missing column that may be empty: `alter table … add column`, with its default when it has one.
- **M6.1-AC-07** A missing mandatory column with a default: `alter table … add column … not null default …`.
- **M6.1-AC-08** A missing mandatory column without a default: three parts. The column is added so that it may be empty; the rows that exist get the value that the author gives (choice 3); the action `column-set-not-null` makes it mandatory.
- **M6.1-AC-09** A column that becomes mandatory: the rows where it is empty get the value that the author gives, then `column-set-not-null`.
- **M6.1-AC-10** A column that may become empty: `alter table … alter column … drop not null`.
- **M6.1-AC-11** A type that becomes wider: a longer `varchar`, `integer` to `bigint`, `smallint` to `integer` or `bigint`, a `numeric` with more digits before and after the point, `varchar` to `text`. One `alter column … type`, without a question.
- **M6.1-AC-12** Any other change of a type is asked about: the author confirms it, or gives the expression of the conversion as `using`. With `--batch` it is a `todo`.
- **M6.1-AC-13** A default that changes, appears or goes: `set default` or `drop default`.
- **M6.1-AC-14** A missing or unexpected constraint or index: added or dropped. A changed one: dropped and added again, in two parts. A new index on a table that exists before the snippet is written with `concurrently`, as decided.
- **M6.1-AC-15** An unexpected column or table: `drop column` or `drop table`. In a terminal each removal is confirmed: `Remove column customer.mail? Its data is lost. [Y/n]`. A removal that is not confirmed is written as a `todo` part that names the column or the table. With `--batch`, or without a terminal, every removal is accepted, and the report ends with the note `Removed without confirmation: column customer.mail, table old_report.` The report marks every removal with `!` and the words `drops data`.
- **M6.1-AC-16** A sequence, an enum, a domain or a materialized view: a native part for `postgresql`, written from the model, created, changed or dropped. A new label of an enum at its end is `alter type … add value`; any other change of the labels is asked about, or becomes a `todo`.
- **M6.1-AC-17** Every part that `mig make` writes passes the checks of MigQL and of native parts. A test generates the parts for every kind of difference that the comparison has and compiles them.

### Renames

- **M6.1-AC-18** In one table, a missing column and an unexpected column with the same type and the same nullability are a rename candidate. Two tables, one missing and one unexpected, with the same columns are a rename candidate.
- **M6.1-AC-19** For each candidate the author is asked `Is this a rename of … to …? [y/N]`. Yes writes `column-rename` or `alter table … rename to`; no writes a drop and an add. With `--batch` a candidate becomes a `todo` part that names both, and no drop is written for it.
- **M6.1-AC-20** A constraint or an index whose definition is the same and whose name differs is renamed without a question: nothing is lost.

### Questions and `todo`

- **M6.1-AC-21** The value for the rows that exist is a MigQL expression. An answer that is not one is asked again with the message of the parser. An empty answer is a `todo`.
- **M6.1-AC-22** A `todo` part has the key `todo` with a text that says what is missing, and a statement with the placeholder `?` where the answer goes. `mig compile` and `mig test` fail on it, as today.
- **M6.1-AC-23** Questions are asked only when standard input and standard output are terminals and `--batch` is not given. The tests answer through the interface of choice 5; one acceptance test runs the command without a terminal and finds the `todo`.
- **M6.1-AC-24** The report ends with the number of `todo` parts and, for each, the file and the part.

### Snippets and files

- **M6.1-AC-25** (changed by [M6.4](m6-4-corrections.md): the tables of a ring of foreign keys share one snippet) Without a name, `mig make` writes one snippet per table, named after the table: `customer`, `order-item` for `order_item`. It then prints `Tip: "mig make --single-snippet" writes all changes into one snippet.`
- **M6.1-AC-26** `--single-snippet` writes one snippet, named after the first table. `mig make <name>` writes one snippet with that name. A name that is not a valid slug is an error with exit code 2.
- **M6.1-AC-27** Parts are ordered so that every part comes after what it needs: a table before a foreign key that points to it, a column before its index, a fill before `column-set-not-null`, a drop of a foreign key before the drop of its table. Snippets are ordered the same way across tables. A cycle of foreign keys is broken by adding the foreign keys after both tables.
- **M6.1-AC-28** Part names without an LLM: `<table>-<what>-<object>`, for example `orders-add-column-status-id` and `orders-add-fk-orders-status`. They are slugs, unique in the snippet.
- **M6.1-AC-29** The file name is `<time stamp>-<name>.migql.yaml` in `migrations`, with the time stamp `YYYYMMDD-HHMM` of now in local time. It is later than every snippet that exists; if now is not, it is one minute after the latest. Snippets written together get consecutive minutes in their order. An existing file is never overwritten.
- **M6.1-AC-30** Every snippet has `migration`, a new `uid`, a `doc` line that lists what changes (`Adds the column customer.loyalty_level`), its parts, and the test data entries of choice 4. It follows the YAML profile in the form of the bookshop's snippets: two spaces of indent, the flow form `{ … }` for the parameters of an action that fit on one line, no quotes.
- **M6.1-AC-31** Every part that `mig make` writes has a `doc` for administrators: one sentence on what it changes, with the names of the objects, followed by the text `For administrators` of its construct from M5.6. A part with a `todo` says what is still to decide. A test compares the `doc` of each kind of part.
- **M6.1-AC-32** The clock and the source of the uid are given to the generator. The tests fix both and compare whole files.
- **M6.1-AC-33** `mig make <name> --empty` writes a snippet with no parts and with `todo: write the parts` as its only part, so that the build reminds the author.

### The check after writing

- **M6.1-AC-34** When no `todo` is left, `mig make` migrates the same baseline again with the new snippets and compares with A. Any difference is a defect of MIG-Ace: the report lists it, the files stay, and the command ends with exit code 3.
- **M6.1-AC-35** The report lists the files that were written, for each the parts with `+`, `~` or `-`, the native parts, the `!` lines, and the line `Run "mig test" to prove the new snippets with data.`

### The bookshop

- **M6.1-AC-36** Each row of the table "What is generated" on the page Generated snippets is a test on a copy of the bookshop: the change in `schema/`, `mig make`, and the snippet that it writes. After each, `mig test` passes, with the answers that the test gives.
- **M6.1-AC-37** A copy of the bookshop where the snippet `order-status` is removed: `mig make` writes snippets that reach `schema/`, and `mig test` passes. The journal shows the generated snippet next to the one written by hand.
- **M6.1-AC-38** The status page of the website says what is built. The journal lists where the page Generated snippets and the tool differ.

## Open points

- Hints for renames as options of the command. See [After the prototype](../after-the-prototype.md).
- Whether `mig make` should offer `--from` for each baseline in turn when they reach different states. The proof fails in that case anyway.
