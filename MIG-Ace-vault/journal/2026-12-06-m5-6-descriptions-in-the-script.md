---
type: journal
date: 2026-12-06
milestones: [M5.6]
---

# M5.6 Descriptions of snippets and parts in the script

All 15 criteria of [M5.6](../specs/m5-6-descriptions-in-the-script.md) are built.

## What was built

| Piece | Where |
|---|---|
| `doc` of a part: grammar, envelope, hover, completion, JSON Schema | `migql/grammar/migql.langium` (`DocEntry` in `PartEntry`), `src/lexer/envelope-schema.ts` |
| `doc` does not count for the checksum | `NOT_CONTENT` in `migql/src/checksum/checksum.ts` |
| `doc` in the plan | `PlanSnippet.doc`, `PlanPart.doc` in `core/src/plan/plan.ts` |
| The comments in the script | `described` and `withComment` in `databases/postgresql/src/script.ts` |
| The description in the notice of a failed part | the last argument of `pg_temp.migace_begin` keeps it in the setting `migace.part_doc`; `pg_temp.migace_fail` adds `About this part:` and the text |
| Two cases of the client contract | `clients/contract/cases/33-descriptions-of-snippets-and-parts.json`, `34-notice-of-a-failed-part.json` |
| The texts for administrators | the section `For administrators` of every `construct.md`; generated into `migql/src/constructs/administrator-texts.ts`, exported as `ADMINISTRATOR_TEXTS` by `@openbrod/migace-migql` |
| The locks and rewrites of the texts, measured | `migql/test/server/locks-and-rewrites.test.ts`: the strongest lock in `pg_locks` while the transaction is open, and a new `relfilenode` for a rewrite |

## The form in the script

```sql
-- @migace statement label="20260309-1400-review-table, part fk-book"
-- part fk-book
--   Links every review to its book. …
select pg_temp.migace_begin(…)
```

- The comment stands after the marker of the first statement of a snippet or part, so a runner sends it with that statement, and PostgreSQL ignores it. No runner had to change.
- Each line of a description is indented by three spaces after `--`, so no line can start with `-- @migace`. An empty line is `--` alone.
- PostgreSQL ends a `--` comment at a carriage return as well as at a line feed. A carriage return inside a description would turn the rest of its line into SQL. Every kind of line break therefore starts a comment line of its own; the lexer of MigQL removes carriage returns as well.
- In `migace_begin` a description of several lines is written as `array_to_string(array['…', '…']::text[], chr(10))`, so that no line of the statement can start with text of the description.

## Different from the spec

- **M5.6-AC-14** says that the expected script changes only in its comments. It also changes in the last argument of `migace_begin`, which carries the description for the notice of **M5.6-AC-10**. The notice is raised by the script, so the script has to know the text.
- **M5.6-AC-02**: an empty `doc` was already an error of the parser, `Expected a text, but the value ends here.`, for the key alone and for an empty block. No new check was added.

## Found on the way

- A comment of the grammar over several lines kept its first star in the JSON Schema (`former-names` read `* The names that …`) and in completion. Both now use `commentOf` in `migql/src/grammar-comments.ts`.
- The texts for administrators are part of the descriptions of the actions too, so the hover text of an action and the JSON Schema show them.

## Where the claims of the texts come from (M5.6-AC-12)

The server test measures every claim about a lock or a rewrite that can be seen from inside a transaction. On PostgreSQL 15 and 18 the results are the same; no text names a difference except the one below. The other claims come from the documentation of PostgreSQL 18:

| Claim | Page |
|---|---|
| The lock of each form of `alter table`; `set not null` and a new check, unique or foreign key read every row; a new type rewrites the table unless the values fit; a default computed for each row rewrites the table; a dropped column is only marked, and its space comes back as rows are written | [ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) |
| What each lock mode blocks | [Explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html) |
| `create index concurrently` reads the table twice, runs outside a transaction, and leaves an invalid index after a failure | [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY) |
| `drop index concurrently` waits for the transactions that use the index and blocks nobody | [DROP INDEX](https://www.postgresql.org/docs/18/sql-dropindex.html) |
| `drop table` gives the space back at once | [DROP TABLE](https://www.postgresql.org/docs/18/sql-droptable.html) |
| `insert … on conflict` finds the row by the unique index of the key | [INSERT](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) |
| From PostgreSQL 18 a not-null constraint can be added as not valid; the page of 17 allows it only for foreign keys and checks | [ALTER TABLE 18](https://www.postgresql.org/docs/18/sql-altertable.html), [ALTER TABLE 17](https://www.postgresql.org/docs/17/sql-altertable.html) |
