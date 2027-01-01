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

Not played from the spec: Windows and macOS, the editor on the large projects, and the changes of Hibernate entities, which are in [T9](t9-played.md) and [T10](t10-played.md). The sizes and the states of a project were played on 1 January 2027, see below.

## Sizes, 1 January 2027

`tests/field/odd/sizes.mjs`, product as of b268470, Node 22, PostgreSQL 18 in a container, on the Spark (20 cores, no other load but the play of the states during the last one). Seconds, and the largest memory of the process.

| Project | `mig baseline` | `mig test` | `mig compile` | `mig release` | script | upgrade | fresh install |
|---|---|---|---|---|---|---|---|
| one table | 1.9 s, 810 MB | 2.6 s, 880 MB | 0.4 s | 0.4 s | 0.15 MB | 0.3 s | 0.3 s |
| 500 tables, each with a reference, an index and a check | 6.3 s, 821 MB | 11.8 s, 796 MB (`mig make` 11.8 s) | 0.5 s | 0.6 s | 1.03 MB | 0.7 s | 2.4 s |
| a snippet of 300 parts | | 3.7 s, 823 MB | 0.5 s | 0.5 s | 1.02 MB | 0.8 s | 0.5 s |
| a native part of 5,000 lines | | 2.9 s, 934 MB | 0.4 s | 0.6 s | 0.60 MB | 0.4 s | 0.3 s |
| a test row of 2 MB | | 2.7 s, 900 MB | 0.5 s | 0.7 s | 0.15 MB | 0.3 s | 0.3 s |
| 60 releases, one snippet each | | 5.4 s, 832 MB | 0.5 s | 0.6 s, the same at the 20th and the 60th | 0.34 MB | 0.5 s | 0.4 s |
| 2,000 snippets, not released yet | | 177 s, 1,088 MB | 3.4 s | 6.9 s | 6.56 MB | 4.5 s | 2.0 s |
| a baseline of 49 MB | | 6.2 s, 1,279 MB | 0.4 s | | | | |
| a baseline of 148 MB | | 17.6 s, 2,955 MB | 0.4 s | | | | |
| a baseline of 494 MB, a million rows | | **red after 5.7 s**, 2,044 MB | 0.4 s | | | | |

In every project the upgraded database is the same as a fresh one, and a second run has nothing to do in 0.2 to 0.3 s.

- **2,000 snippets take 89 ms each** (200 take 11 s), so the time grows with their number and no faster. A snippet that a baseline has run costs nothing, so a team meets this only without a new baseline for years. `mig test` prints nothing for most of the three minutes.
- **A baseline takes 17 times its size in memory.** The one of 494 MB is refused; the finding is [its message](2027-01-01-large-baseline-ends-in-the-words-of-a-parser.md).

## States of a project, 1 January 2027

`tests/field/odd/states.sh`: 58 states, `test`, `compile`, `release` and `make` in each. Findings: [files that are not UTF-8](2027-01-01-file-that-is-not-utf-8-writes-wrong-letters.md), which damages values, and [small things](2027-01-01-small-things-of-the-states-of-a-project.md). Everything else is refused with a message that names the file and the way out, or works: folders with spaces, quotes, Chinese letters and a path of a thousand letters, a link in place of a folder, CRLF, two snippets of one minute.

## The two limits of the editor, 1 January 2027

Product as of b268470, on the Spark, ten tries each, nothing else at work. No value is over its limit.

| | Limit | Ten tries |
|---|---|---|
| From opening a snippet in VS Code 1.151.1 until the extension answers | 2,000 ms | 318, 335, 360, 389, 395, 398, 403, 406, 416, 428 ms |
| From an edit until the names are checked, 200 tables | 1,000 ms | 265, 265, 266, 267, 269, 274, 338, 339, 340, 340 ms |

The first names after a snippet is opened come after 3.1 to 3.3 s, when the state is built; the language server takes 719 to 778 MB. The suite of the extension, 18 tests in VS Code, passed ten times.
