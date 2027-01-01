---
type: guide
date: 2026-12-29
commit: 9f856d3
node: 22.22.2 (/home/agent/bin/node; the node on PATH is 24.24.0 in this sandbox)
---

# T5 the developer's side, with odd input — what was played

This table was put together from the findings of the first round in this folder; the
conversation of the first round is gone, so it names what the findings record, not every
command that was run. One line per thing that was played.

| What | Result |
|---|---|
| `mig baseline` on generated projects of 200, 452, 453 and 500 tables, 200 snippets | 200: 3.5 s; 452: 4 s; 453 and 500: no output, stopped after 300 s and 900 s — finding `2026-12-28-baseline-hangs-from-453-tables.md` |
| `mig baseline` on 50 tables with 2,000 snippets | 4.7 s, fine |
| `mig baseline` on a project with a partitioned table (range, list, with and without a default partition) | refuses: "no partition of relation … found for row" — finding `2026-12-28-baseline-refuses-partitioned-tables.md` |
| `mig make` after a column rename, without a terminal | right `column-rename` with a `todo` the manual does not explain — finding `2026-12-29-rename-todo-not-in-the-manual.md` |
| `mig test` with a failing `verify-before` check | fails with the condition only, no rows — finding `2026-12-28-failed-check-names-no-rows.md` (spec t4, played here once) |
| "Getting started" followed to the letter on an empty folder | four steps the page does not tell — finding `2026-12-29-getting-started-skips-steps.md` |
| `npx mig --version` without a local install | runs a stranger's npm package — finding `2026-12-29-npx-mig-runs-another-package.md` |
| The sample application on the bookshop database | schema validation fails: two schemas with one name — finding `2026-12-29-sample-does-not-fit-the-bookshop.md` (spec t1, played here once) |

## Names, types and objects, 1 January 2027, product as of a455563

`tests/field/odd/odd.mjs`, 132 projects in plain SQL (`cases.mjs`). Each goes from its first baseline through `mig make`, `mig test` and two releases to a server with PostgreSQL 18, which is upgraded once by the runner and once by `psql`; both are compared with a fresh install. Node 22.22.2, Temurin 21, rootless Podman 4.9.3.

**Names.** The same set of changes (new and changed tables, columns, keys, checks, indexes, a view, a function, comments) with every name in an odd form.

| Form of every name | Result |
|---|---|
| capitals, spaces, an apostrophe, a backslash, `%$$`, a colon, a dot, a dash, a question mark, Cyrillic, Chinese with an emoji, umlauts, 63 letters, words of SQL, words of YAML (`null`, `yes`, `~`, `1.0`, `*a`) | ok |
| two tables, two columns that differ by case; a name of 64 letters; another prefix of the ledger | ok |
| begins with a digit | [the snippet cannot be read](2027-01-01-table-that-begins-with-a-digit-gets-an-unreadable-snippet.md) |
| a double quote inside; `{`, comma and `#` together | [the same, rough](2027-01-01-make-writes-names-that-migql-does-not-know.md) |

**Types.** A column of the type gets mandatory after a fill, one is renamed, one is added with a default, and a new table has one. 40 types are ok: arrays of one and two dimensions, JSON, ranges, intervals, addresses, numbers with a negative scale and with a scale above the precision, `money`, `bytea`, `char`, `xml`, `tsvector`, `point`, `polygon`, times with a precision, `oid`, `pg_lsn`, `regclass`, an enum with odd labels and a list of it, a domain, a composite type. For a range, an interval, an address and eleven others `mig test` asks for a value in the test rows, with a message that helps. Not ok: [`"char"`](2027-01-01-the-type-char-in-quotes-becomes-another.md). `bit(3)` stands at the question for a value; a literal `B'101'` is not known to MigQL, as the message says.

**Objects.**

| ok | a finding |
|---|---|
| `serial`; a key that becomes an identity, `always` to `by default` | [an identity with its own start or increment](2027-01-01-options-of-an-identity-are-lost-and-proven.md) |
| a computed column: new, changed, made plain | |
| partial, expression, GIN, hash indexes, a collation, an order | [`include`, `nulls not distinct`, `match full`, `set null (…)`, a deferrable unique constraint](2027-01-01-options-of-a-constraint-are-lost-and-proven.md) |
| a foreign key that becomes deferrable or cascades; one to the table itself; a ring | [a partition, a partitioned table, inheritance](2027-01-01-new-partition-becomes-an-ordinary-table.md), and [the index on one](2027-01-01-index-on-a-partitioned-table-cannot-be-built.md) |
| comments on tables and columns with every odd sign; a comment that goes | [the comment on a view that is there](2027-01-01-comment-on-an-old-view-has-no-way.md), and [on a column of a view](2027-01-01-comment-on-a-column-of-a-view-stops-the-install.md) |
| defaults with functions, backslashes and tabs; sequences with all options; labels of an enum in the middle and at the end; a changed domain | an exclusion constraint is known |
| a materialized view, views on views, a recursive view; functions that are overloaded, variadic, return a table or another type, with a body of SQL; a procedure; triggers of every kind, with transition tables, `instead of` and deferred | an aggregate is not compared, as the page says |
| a wider type under an index, a unique constraint, a check and a view; under a key that others refer to; another primary key; 300 new columns; a table without a key | a new table without any column: "RETURNING must have at least one column" (nobody has one) |

Found beside it: [a resolved `todo` still says "Still to decide"](2027-01-01-resolved-todo-still-says-still-to-decide.md) in the script of the customer.

Not played yet from the spec: the larger sizes (snippet of 300 parts, native part of 5,000 lines, row of 2 MB, 60 releases, baseline of 500 MB); the states of a project; the two timing limits of the editor. The changes of Hibernate entities are T10.
