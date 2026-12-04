---
type: spec
status: open
milestone: M4.8
---

# M4.8 Corrections after the review of M4.4 to M4.7

## Goal

The one defect and the two weak points of the [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) are corrected, and the answers of the owner of 4 December are built: no function outside the allowed ones in a part, also in native SQL; the part API; `expect-rows` with named bounds and without `batch`; the checks no longer count for the checksum. It comes before M5.1.

## Non-goals

- Triggers during a run. They stay on, question 67; nothing is built.
- The order of an install with a function of the project in an index, a default or a constraint. It waits for question 68.
- Checks of a function that runs without being named: a trigger, a default, a constraint, an operator or a cast.

## Builds on

- [M4.7 Data parts](m4-7-data-parts.md).
- [Answers after M4.7](../decisions/answers-after-m4-7.md). **[decided]**
- [Functions](../migql/functions.md): the part API and the rule for native SQL.
- [The review](../journal/2026-11-29-review-of-m4-4-to-m4-7.md).
- [Stable state and release](../engineering/stable-state-and-release.md), for the break series.

## Acceptance criteria

### The range of a portion

- **M4.8-AC-01** A part with `batch` whose statement contains the text `@migace_range@`, for example in a string, runs and changes the rows that the statement names. The text arrives in the rows as written. Today the part fails with a syntax error.
- **M4.8-AC-02** The script does not search the text of a statement for a marker. The statement of a batched part is given to the script in two pieces, the text before the range and the text after it, and the script joins them around the range of the portion.
- **M4.8-AC-03** The ledger and the log show the statement of a batched part as today: the statement as it runs without `batch`, without a range. The checksum of the part does not change. No line of the committed list of checksums changes.
- **M4.8-AC-04** The break series has a break for the join of the two pieces, and a test notices it.

### The break series

- **M4.8-AC-05** `tools/break-the-script.mjs` makes its breaks in a copy of the repository, not in the working tree. While the series runs, `git status` of the working tree shows nothing that the series did.
- **M4.8-AC-06** The series ends with a list of the breaks that no test noticed, and with an exit code that is not zero when the list is not empty. This holds as today.
- **M4.8-AC-07** [Stable state and release](../engineering/stable-state-and-release.md) no longer says that nothing may be committed during the series.

### One criterion per test

- **M4.8-AC-08** A test names the criterion that it proves. The tests of M4.6 that name a range ("M4.6-AC-24 to M4.6-AC-33", "37 to 40") name one criterion each, or the few that the one test proves, one by one.
- **M4.8-AC-09** A check in `tools/` lists every criterion of the specs with status done that no test names. It runs with `npm test`. Criteria that describe the process, the website or the journal are listed in the check by hand, each with a reason.

### Functions in native SQL

- **M4.8-AC-10** A native statement that calls a function of `schema/`, a function with another schema in front (`util.normalize(…)`), or a function that does not come with PostgreSQL is an error at build time. The message names the function, the snippet and the part, and says what is allowed. The finding of M4.6 for a function of `schema/` becomes this error.
- **M4.8-AC-11** The functions that come with PostgreSQL are a committed list of the names in `pg_catalog`, for every major version that MIG-Ace supports. A test on a real server compares the list with the server and fails when a name is missing. A call with `pg_catalog.` in front is checked against the same list.
- **M4.8-AC-12** A call in a condition or a check of a native part is checked in the same way. So is a call of a procedure.
- **M4.8-AC-13** The code of a `do` block is read with the PL/pgSQL parser of `libpg-query`. Every SQL expression in it is checked like a statement. The finding "the code inside a do block was not checked" is gone.
- **M4.8-AC-14** `execute` in a `do` block is an error at build time, unless its argument is a single string literal; then the literal is checked like a statement.
- **M4.8-AC-15** A function that is not named in the part is not checked: a trigger, a default, a check constraint. A test shows a native `insert` into a table with a trigger of `schema/`, and the build accepts it.
- **M4.8-AC-16** A MigQL statement keeps its rule: only the functions of [Functions](../migql/functions.md) and the questions of the part API.

### The part API

- **M4.8-AC-17** MigQL has the questions `constraint <table>.<name> exists`, `sequence <name> exists`, `column <table>.<column> is nullable`, `column <table>.<column> is not nullable`, `column <table>.<column> has type <type>` and `table <table> has rows`, besides the three that exist. They are allowed wherever a condition is: `when`, `verify-before`, `verify-after`, and the expressions of MigQL statements.
- **M4.8-AC-18** Each is generated as a query of the catalogue in the schema of the run, with the schema marker. A table of the same name in another schema does not change the answer. A test shows it with two schemas.
- **M4.8-AC-19** `has type` compares with the type as MigQL writes it. Two names of one type are the same: `int` and `integer`, `varchar(20)` and `character varying(20)`. The length, the precision and the scale count.
- **M4.8-AC-20** A question about a table or a column that does not exist is false, and no error.
- **M4.8-AC-21** Completion and hover of the editor offer the questions with a description from the note Functions, as for the three that exist.
- **M4.8-AC-22** Every question has a folder in `migql/constructs/` with the generated SQL, as the other constructs.

### `expect-rows`

- **M4.8-AC-23** The value of `expect-rows` is a map with the keys `exactly`, `at-least`, `at-most`, `more-than` and `less-than`, each with a whole number of 0 or more. The block form and the flow form `{ at-least: 0, at-most: 1000 }` are both valid.
- **M4.8-AC-24** `exactly` stands alone. Otherwise at most one of `at-least` and `more-than`, and at most one of `at-most` and `less-than`. An empty map, a key twice, a pair that no number satisfies (`{ at-least: 10, less-than: 10 }`) and an unknown key are errors that name the problem.
- **M4.8-AC-25** A number (`expect-rows: 5`) and a range (`expect-rows: 0..50`) are errors. The message shows the same limit in the new form: `{ exactly: 5 }`, `{ at-least: 0, at-most: 50 }`.
- **M4.8-AC-26** The message of a part that changed a number outside the bounds names the number and the bounds as they were written: `changed 51 rows; expect-rows allows at-least 0, at-most 50`.
- **M4.8-AC-27** A part with `expect-rows` and `batch` is an error at build time at `expect-rows`. The code that counts the rows before the first portion is removed with its tests. M4.7-AC-18 no longer holds.
- **M4.8-AC-28** Hover, completion and the JSON Schema describe the map and its keys.

### The checksum

- **M4.8-AC-29** `verify-before` and `verify-after` no longer count for the checksum of a part, as `batch`, `expect-rows`, `former-names` and `retired` do not. A test shows a part with and without its checks with the same checksum.
- **M4.8-AC-30** How the checksums that exist change is built as the owner answers question 81. With (a), the committed list is written again once, and the journal says why. With (b), rule `v2` is added, new checksums are written with `v2`, the committed list of `v1` stays unchanged and still passes, a second list for `v2` is committed, and a run against a ledger that holds `v1` checksums compares them with rule `v1`. **This criterion waits for the answer.**

### The bookshop and the website

- **M4.8-AC-31** The bookshop writes `expect-rows: { at-least: 0, at-most: 1000 }`. The pages Data migrations, Complete example and Snippets show the new form. The page Conditions shows the part API. The page Native SQL says which functions a native part may call. The status page says what is built.

## Open points

- Question 68: the install of an object of `schema/` that uses a function of the project.
- Question 81: the version of the checksum rule. M4.8-AC-30 waits for it; the other criteria do not.
- More questions for the part API come from real migrations. The list is in [Functions](../migql/functions.md#the-part-api).
