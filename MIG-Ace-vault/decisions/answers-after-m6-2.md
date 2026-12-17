---
type: decision
status: decided
date: 2026-12-17
---

# Answers after M6.2

## Context

The [review of `mig make`](../journal/2026-12-17-review-of-mig-make.md) asked the project owner three questions, 84 to 86. The owner answered them on 17 December 2026.

## Decisions

| Topic | Decision |
|---|---|
| 84 `current_date` in MigQL | MigQL handles some built-in functions of this kind itself, as HQL does. A name of a column goes into quotes in the generated SQL, so every database reads it as a name. |
| 85 Tables in a ring | Rings of foreign keys are detected and handled without the author noticing, up to some level of complexity. Example: one reference is set to null before a row is deleted. A spec says how. |
| 86 Test rows for a column with a check constraint | `mig make` chooses a value that passes the constraint. With an LLM available, the LLM makes the value one that makes sense. Otherwise the author is asked. Without a console the command fails. A console is expected for a command like `mig make`. |

### What follows

- **84.** `current_date` and `current_timestamp` become values of MigQL. They are key words: a column with such a name is written in quotes in a statement, `"current_date"`. `mig make` writes a default `CURRENT_DATE` or `CURRENT_TIMESTAMP` as MigQL. `now()` is PostgreSQL's own spelling and stays native. **[direction]**
- **85.** The spec [M6.4](../specs/m6-4-corrections.md) says what a ring is, what is handled and where the handling stops. That tables in a ring share one snippet stays, as **[direction]**: it is the handling that the author does not notice.
- **86.** The order is: a value read from the check; a value of the LLM, checked against the database; a question in the terminal; an error. This is the first place where `mig make` fails without a console and does not write a `todo`: a `todo` cannot stand in a test data entry. **[direction]**

## Rejected alternatives

| Rejected | Instead |
|---|---|
| The check of a statement refuses `current_date` and points to a native part | MigQL knows the value |
| Test data entries that fail `mig test` until the author gives a value | A value that passes the check, from the check itself, the LLM or the author |
