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

## Test rows that pass a check (AC-07 to AC-13)

Built. Before `mig make` writes a file, it inserts every test row of the new snippets into the schema A, in which every table has the generated rows of a baseline. This is the trial that M6.3 made for the values of an LLM; it now runs whenever an entry has a value or its table has a check.

| Piece | Where |
|---|---|
| A value read from the checks of a column; the columns of a check | `valueForChecks`, `columnsOfCheck` in `migql/generators/postgresql/check-values.ts`, with PostgreSQL's parser |
| The loop for one row: insert, read a value, ask, take the values of the LLM back | `passing` and `passingEntries` in `cli/src/make/passing-rows.ts` |
| The question in the terminal | `valueForCheck` of `Questions`, in `cli/src/make/questions.ts` |
| The trial in the command, and the failure without a terminal | `Make.passing` in `cli/src/make-command.ts` |

What happens to a row that PostgreSQL refuses:

1. A check of one column refused it: the value that the checks of this column tell is set, once. It replaces a value of the LLM for that column; the other values of the LLM stay.
2. No value was read, the read value did not pass, or the check is about several columns: the author is asked for each column of the check, again while the row is refused. An empty answer, `--batch` or no terminal ends the command with exit code 2, before any file is written.
3. Another reason, such as a unique constraint: the values of the LLM are taken out, with a warning, and the row is tried again. Without values of the LLM the row stays as it is, and `mig test` reports it.

Findings:

- **The checks are read from PostgreSQL's parse tree, not from the text.** PostgreSQL stores `format in ('a', 'b')` as `((format)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[]))`, and `x > -5` as `(x > '-5'::integer)`. The parser gives the same tree for all spellings.
- **Parts of a check that are not read are ignored, and the database decides.** `n > 5 and n % 2 = 0` gives the candidate 6, which passes. `floor > 2 and floor % 2 = 0` gives 3, which does not; then the author is asked.
- **A value above a bound is the next whole number.** `n > 0.5` gives 1. For a column of whole numbers this is the only right answer, and for a numeric column it is a right one.
- **The generated rows of the trial pass their checks too.** Otherwise a table with a check on a list would stay empty in the trial, and every row that points to it would be refused for a missing row.
- **A deliberate break had stayed in the code.** The session that built this part ended while a series of breaks edited the working copy. The line that sets a read value only once was gone, and `mig make` would have tried the same value forever. The next session found it by reading, put it back, and runs such series in a copy of the repository only. Its first run showed six breaks that no test saw, and the second run two more; each has a test now.
- **M6.3 changed with AC-09.** A value of the LLM that a check refuses no longer costs the row its other values. The fake's answer with `stars: 9` now gives a row with `stars: 1` and the three other values of the LLM.

Not built, and open:

- **A check of a domain.** PostgreSQL names the check of the domain in its message, and the table has no check of that name. Such a row goes the way of "another reason".
- **`mig baseline` still fails on a check that refuses a generated value.** The decision of the owner speaks of `mig make`. The same reading of a check would help `mig baseline`; it is one call of `passingEntries` away.
- **The round-trip test does not use the trial.** Its case with a check on a list still runs without test data.

## Rings of foreign keys (AC-14 to AC-20)

Built.

| Piece | Where |
|---|---|
| The rings of a model, the order of the rows, the message for a ring without a first row | `ringsOf`, `insertOrder`, `ringText` in `core/src/schema/rings.ts` |
| A reference that waits, and the call that sets it | `insert` and `complete` of `rowWriter` in `databases/postgresql/src/test-rows.ts` |
| The rows of a baseline, also used by the trial of `mig make` | `generatedRows` in `cli/src/baseline-command.ts` |
| One snippet for the tables of a ring | `withoutRings` in `cli/src/make/order.ts` |

How a row of a ring is inserted:

1. The row writer looks for a row to point to. When the table it points to is empty, and the foreign key closes a ring, the reference waits.
2. A reference that may be empty is left empty. For a mandatory one whose foreign key is deferrable, the writer opens a transaction, defers the constraints, and gives the column a generated value that points nowhere.
3. `complete()` runs after the last row of a group: after the rows of a baseline, and after the `testdata` or `testdata-before` of one snippet. It sets every waiting reference with one update per row, checks the constraints, and ends the transaction.

Findings:

- **Dropping the tables of a ring failed.** `mig make` wrote `drop table` for the first one while another still pointed to it. The new cases of the round-trip test showed it. The foreign keys of the ring now go first, in parts of their own.
- **The model did not know whether a foreign key is deferrable.** `ForeignKey` now has `deferrable`, the comparison shows it, and `mig make` writes it, as native SQL, because the action `constraint-add-foreign-key` has no parameter for it. Before, `mig make` wrote such a key without the word, and nobody noticed. The fingerprint of a schema without a deferrable key does not change. Deferrable primary keys and unique constraints are still not in the model.
- **A foreign key over several columns can wait when one of its columns may be empty.** PostgreSQL does not check a key with an empty column. Before, MIG-Ace set all its columns to `null`, also a mandatory one, and the row was refused.
- **A row of a table that points to itself gets another row as its reference.** It points to itself only when it is the only row.
- **The order of a baseline's rows also follows the foreign keys that may be empty.** Before, such a key outside a ring stayed empty when its table came first in the alphabet. Now only a ring makes a reference wait. The rows of an LLM come after all generated rows.
- **PostgreSQL could insert a ring of mandatory keys that are not deferrable**, with one statement that inserts into both tables, because it checks the keys at the end of a statement. The spec says that such a ring is an error, and it stays one.

Proof of the tests: 49 deliberate breaks of the new code ran in a copy of the repository. The first run missed 15. Two were lines without effect, which are gone; for the others a test was added or sharpened, among them the case of a check over several columns next to a check of one of them. The second run noticed all 49.

Deviations and limits:

- **AC-17 has nothing to act on.** MIG-Ace deletes no row that it inserted. The trial of `mig make`, the proof and `mig baseline` each use a database in memory that is thrown away as a whole. No code was written for it. The first feature that deletes such rows must set the references to null first.
- **AC-18 in `mig make`** is an error only when all tables of the ring are new. When one of them is in the baseline, it has rows there, and the others can point to them. `mig test` and `mig baseline` name the ring whenever they need a first row.
- **An LLM that groups the snippets may still separate the tables of a ring** when their parts do not need each other, such as a new column in each. That works, because the rows of the ring are in the baseline by then.
- **A one-to-one reference** is not handled: a full and a minimal row of the same table both point to the row with the smallest key, so a unique constraint on a mandatory foreign key refuses the second row. This was so before, with and without a ring.
