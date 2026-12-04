---
type: journal
date: 2026-12-04
milestones: [M4.8]
---

# M4.8 Corrections after the review of M4.4 to M4.7

All 31 criteria of [M4.8](../specs/m4-8-corrections.md) are built. With them the answers of 4 December to questions 67, 68 and 72 to 74 are in the code, and [M4.7](../specs/m4-7-data-parts.md) is done.

## What was built

| Group | Result |
|---|---|
| The range of a portion | The script gets a batched statement in two pieces and joins them around the range of the portion. It searches no text for a marker, so a statement that contains `@migace_range@` runs. The range comes first: `where <range> and (<condition>)`. With the range at the end the second piece would always be empty, and a break of the join could not be noticed. |
| The break series | `tools/break-the-script.mjs` copies the repository, with the changes that are not committed, into a temporary folder and breaks only the copy. The installed packages are links. It ends with the list of the breaks that no test noticed. 47 breaks: three are new, the join and each bound of `expect-rows`; the one for the count before the first portion is gone with that count. |
| One criterion per test | The tests of M4.6 that named a range name each criterion. `tools/criteria/` lists every criterion of a done spec that no test names; it runs with `npm test`. 21 tests got the names of the criteria they prove. 31 criteria are listed by hand, each with its reason: the workflow, the README, the journal, the website, and four criteria that a later one replaced. |
| Functions in native SQL | Every statement, condition and check of a part is read with PostgreSQL's parser, the code of a `do` block with its PL/pgSQL parser. A call of a function or a procedure of `schema/`, of another schema, or one that PostgreSQL does not have is an error. `execute` takes only a single string literal, which is read like a statement. |
| The part API | Six new questions: `constraint … exists`, `sequence … exists`, `column … is [not] nullable`, `column … has type …`, `table … has rows`. Every question has a folder in the catalogue. Completion offers them in conditions, hover describes them. |
| `expect-rows` | Named bounds, in the flow form and below the key. The old forms are errors that show the new form. `expect-rows` with `batch` is an error; the count before the first portion is gone. |
| The checksum | `verify-before` and `verify-after` no longer count, with the checks below them. |

## Choices on the way

- **The lists of functions.** The owner answered in the fifth round of [Answers after M4.7](../decisions/answers-after-m4-7.md): the list of the lowest version that the project runs on. `pg_catalog.` in front proves nothing, because a superuser can create a function in `pg_catalog`. `tools/postgresql-functions.mjs` writes the names of `pg_catalog` for each version it is given, into `migql/generators/postgresql/built-in-functions.ts`: 2,647 names for PostgreSQL 15, 2,788 for 18. A version between two lists takes the lower one. Until M5.1 brings `postgresql.version`, the version is 18, the one of PGlite. A test shows that the list of 18 is exactly the list of PGlite 0.5.17, and the server test compares the list with the server of its version.
- **The functions of the script.** A condition about the history calls `pg_temp.migace_ran`, which the script brings. Calls of `pg_temp.migace_*` are allowed; they are written by the generator.
- **The schema of the run, without a marker.** The spec asks for the schema marker. The questions use `current_schema()` instead: a run sets the search path to the schema of the run, with the schemas of `extra_schemas` behind it, so `current_schema()` is that schema. The same SQL works in a condition and in a statement, and needs no replacement by the script. The three questions of M3 used `to_regclass`, which looks through the whole search path; a table of the same name in a schema of `extra_schemas` made them true. They are corrected the same way. The tests show the difference only with a second schema in the search path, because without `extra_schemas` the search path holds one schema.
- **`table … has rows` of a table that does not exist.** A query that names the table fails before it runs when the table is missing, also in a branch of `case` that is not taken. The question builds the query when it is asked, with `query_to_xml`, behind a check that the table exists. It needs PostgreSQL with XML; PGlite has it, and so do the servers of the workflow.
- **`has type`** compares with `format_type`: `character varying(20)`, `numeric(10,2)`, `timestamp(3) without time zone`. The name of standard SQL of a type of the list is taken for any of its aliases.
- **The conditions in the expected files.** The catalogue showed the statements of a part, not its conditions, so a question in `when` was nowhere in the expected SQL. The expected file of a part now starts with `-- when:`, `-- verify-before:` and `-- verify-after:` lines. No example of the catalogue had a condition before, so no expected file changed. The test that runs the catalogue on PGlite asks the `when` of a part and leaves the part out when it is false, as a run does.
- **A broken question.** Most first words of a question may be names, so `table review exist` was read as the name `table` and the message said "Unknown condition". It now says which questions start with the word.
- **The bounds** are a map with any keys, like the parameters of an action, and the check names a wrong key. Completion offers the bounds that are not given; hover describes each.

## The checksum, once more

`verify-before` and `verify-after` no longer count for the checksum of a part. The rule stays `v1`, and the committed list was written again once: three parts of the bookshop changed, `order-status` part `default-unknown`, `orders-ship-by` part `fill-ship-by` and `book-price-check` part `price-not-negative`, each with a check. A test compares the list with the one from before M4.8, which is kept as `migql/test/plan/checksums-v1-before-m4-8.txt`, and shows that exactly the parts with checks changed. Why a second rule was not needed is question 81 in [Answers after M4.7](../decisions/answers-after-m4-7.md): nobody depends on these checksums yet. From the first public release on, a rule never changes.

## Where the website and the tool differ

- The website showed `when: not index ix_orders_customer exists` and the other questions as examples only; the page Conditions now has the table of all eight.
- The page Native SQL shows the message of the check with the version that the project runs on; the setting that names it comes with M5.1.

## Numbers

| | Before | After |
|---|---|---|
| TypeScript tests in one run (`npm run test:coverage`) | 1,718 | 1,978 |
| Lines covered | 99.4 % | 99.4 % |
| Branches covered | 94.7 % | 94.8 % |
| Breaks of the script | 45 | 47 |
| Tests on a real PostgreSQL, 18.7 and 15.20 | 39 | 40 |
