---
type: spec
status: open
milestone: M5.5
---

# M5.5 Corrections after the review of M4.8 to M5.4

## Goal

The two findings of the [review of 5 December](../journal/2026-12-05-review-of-m4-8-to-m5-4.md) are corrected, and the proof says which objects it does not compare:

- A native part cannot create, change or drop a view, a function, a procedure or a trigger. The build says so at once.
- Materialized views are in the model, so the proof sees them.
- Objects of a kind that the model does not read are named in the report as not compared.

It comes before M6, because `mig make` writes snippets from the same model.

## Non-goals

- Generating a snippet for a materialized view. M6.1.
- Comparing the rows of a materialized view.
- The order of an install with a function of the project in an index. See [After the prototype](../after-the-prototype.md).

## Builds on

- [Replaceable objects](../architecture/replaceable-objects.md): views, functions, procedures and triggers are never migrated by snippets **[decided]**; materialized views are not replaceable and are changed by snippets **[decided]**.
- [Answers after M4.7](../decisions/answers-after-m4-7.md), question 67: a part may switch a trigger off and on itself. **[decided]**
- [M4.6](m4-6-install-and-replaceable-objects.md), AC-09 to AC-11, and [M4.8](m4-8-corrections.md), AC-10 to AC-16: the checks of native parts with PostgreSQL's parser.
- [M2](m2-schema-model.md): the model, its canonical form and the fingerprint.

## Acceptance criteria

### Native parts and replaceable objects

- **M5.5-AC-01** A native part with a statement that creates, replaces, changes, renames, drops or comments on a view, a function, a procedure or a trigger is an error at build time. This holds for an object of `schema/` and for any other object of that kind. The message names the kind and the name, and says that such objects belong in `schema/` and are brought up to date after the snippets.
- **M5.5-AC-02** The check covers at least: `create view`, `create or replace view`, `alter view`, `drop view`, `create function`, `create procedure`, `create or replace function`, `alter function`, `alter procedure`, `alter routine`, `drop function`, `drop procedure`, `drop routine`, `create trigger`, `create or replace trigger`, `alter trigger`, `drop trigger`, `comment on view`, `comment on function`, `comment on procedure`, `comment on trigger`, `grant` and `revoke` on a function or a procedure, and `alter … owner to` and `alter … set schema` of these kinds. Each has a test. Statements inside a `do` block are checked the same way.
- **M5.5-AC-03** `alter table … disable trigger …` and `alter table … enable trigger …` stay allowed, with a single trigger, with `user` and with `all`. A test shows a part that switches a trigger of `schema/` off and a later part that switches it on again.
- **M5.5-AC-04** `cascade` in a native part is an error: in `drop table`, `drop sequence`, `drop type`, `drop materialized view` and `alter table … drop column`. A cascade drops views and triggers without naming them. The same statements without `cascade` stay allowed. The script drops the views that block a change itself, see [Replaceable objects](../architecture/replaceable-objects.md).
- **M5.5-AC-05** Materialized views stay allowed: `create materialized view`, `refresh materialized view`, `alter materialized view`, `drop materialized view`, and an index on one.
- **M5.5-AC-06** The examples of the bookshop and of the website pass the check. The page Native SQL says what a native part may not do, with the reason.

### Materialized views in the model

- **M5.5-AC-07** The model has materialized views: the name, the columns with their types in their order, and the query as `pg_get_viewdef` gives it. The reader leaves out materialized views of an extension, as it does for other objects.
- **M5.5-AC-08** An index on a materialized view belongs to it, as an index on a table belongs to the table. A missing materialized view is listed once, not once with each of its indexes.
- **M5.5-AC-09** The comparison lists a materialized view as missing, unexpected, or different with the property that differs: its columns or its query. The text of the query is compared as PostgreSQL writes it, so that two ways of writing one query compare as equal when PostgreSQL gives them the same text.
- **M5.5-AC-10** The canonical form and the fingerprint include materialized views. The fingerprint of a schema without one does not change: a test shows the fingerprint of the bookshop before and after.
- **M5.5-AC-11** A test of the proof: a snippet that forgets a materialized view of `schema/`, and one that creates a materialized view that `schema/` does not have, each fail the comparison with the name.

### What the proof does not compare

- **M5.5-AC-12** After it reads a model, the reader lists the objects of the schema of a kind that the model does not read: relations other than tables, partitioned tables, views, materialized views, sequences and indexes (for example foreign tables); types other than enums and domains (for example composite and range types); collations; operators; operator classes and families; text search configurations and dictionaries; conversions; aggregates and window functions. Objects of an extension are left out.
- **M5.5-AC-13** `mig compile`, `mig test` and `mig make` print one line for every such kind with the names: `not compared: composite type address_type`. It is a note, not a failure. A test creates a composite type in `schema/` and finds the line.

### Small points of the review

- **M5.5-AC-14** `table … has rows` does not depend on the XML functions of PostgreSQL. It asks through a function of the script in `pg_temp`, as the questions about the history do. The expected SQL of the catalogue changes with it; no checksum changes.
- **M5.5-AC-15** Every line of the report of `mig test` has its result in the same column, also when the text of the step is long: a text longer than its column is cut with `…`, or the column grows for all lines. A test with a long list of tables shows it.

### Mutation testing

- **M5.5-AC-16** `cli/` is in the mutation runs: in `npm run test:mutation:full` and in the matrix of the weekly workflow. The release list says so.

## Open points

- Whether the comparison should also read the kinds of M5.5-AC-12, one by one, when a project needs them. Then they move from the note into the model.
