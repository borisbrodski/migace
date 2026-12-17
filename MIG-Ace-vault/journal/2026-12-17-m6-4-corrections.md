---
type: journal
date: 2026-12-17
milestones: [M6.4]
---

# M6.4 Corrections after the review of M6.1 to M6.3

The spec [M6.4](../specs/m6-4-corrections.md) builds the owner's [answers to questions 84 to 86](../decisions/answers-after-m6-2.md). This note grows with the three parts.

## The date and the time of now in MigQL (AC-01 to AC-06)

Built. `current_date` and `current_timestamp` are an expression of their own in the grammar (`CurrentValue`), and the PostgreSQL generator writes them in lower case.

| Piece | Where |
|---|---|
| The grammar and the generator | `Primary` in `migql/grammar/migql.langium`, `migql/generators/postgresql/expressions.ts` |
| The catalogue example with its expected SQL | `migql/constructs/update/dsls/20260525-1105-ship-by-default.migql.yaml` |
| `mig make`: a default `CURRENT_DATE` or `CURRENT_TIMESTAMP` is MigQL | `migqlDefault` and `hasSqlValueWord` in `cli/src/make/sql.ts` |
| The notes | [Functions](../migql/functions.md), [Keywords](../migql/keywords.md), the page Statements of the website |

Findings:

- **The words are the first key words with an underscore.** Two places took a key word for a word of letters only: the advice "write it in double quotes" of the parser's messages, and the test that compares the key words of the grammar with the note. Both now allow an underscore.
- **A statement that named a column `current_date` without quotes changes its meaning.** Before, MigQL read the word as a column and wrote `"current_date"`. No released snippet can have relied on that for the value of today, because it failed in the database. A column that really has this name must now stand in quotes; `mig make` writes it so, because PostgreSQL reserves both words.
- **PostgreSQL stores `CURRENT_TIMESTAMP` for `current_timestamp`, and `now()` for `now()`.** The comparison of schemas compares the stored text. So a default `now()` stays a native part: written as `current_timestamp`, the proof would report a difference.
- **`current_time`, `localtimestamp` and `current_user` are not added.** They stay words that send a check or a default to a native part.
