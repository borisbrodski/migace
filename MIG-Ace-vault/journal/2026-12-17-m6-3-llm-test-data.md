---
type: journal
date: 2026-12-17
milestones: [M6.3]
---

# M6.3 Realistic test data in generated snippets, and the context of the LLM

All 18 criteria of [M6.3](../specs/m6-3-llm-test-data.md) are built. AC-17 runs by hand with `npm run test:llm`; AC-18 is the pages Generated snippets, Configuration and status. AC-13 is built in another way than the spec says, see below.

## What was built

| Piece | Where |
|---|---|
| The context: the schema as text, in the order of the question, cut to a budget | `schemaContext`, `contextBuilder`, `earlierDescriptions` in `cli/src/llm-context.ts` |
| The setting `llm.context-length` | `cli/src/settings.ts` |
| The system text, the question, the reading of the answer into literals of MigQL | `TEST_DATA_SYSTEM`, `askedEntries`, `testDataQuestion`, `entriesWithValues` in `cli/src/make/llm-testdata.ts` |
| Values in the entries of a snippet file | `row` of `TestEntry`, `entries` of `GeneratedSnippet`, `entryLines` in `cli/src/make/files.ts` |
| The question in the command, the trial of every row, the warnings, the line of the report | `Make.withValues` and `Make.tried` in `cli/src/make-command.ts` |
| The fake's questions and answers | `cli/test/llm/make-answers.yaml` |
| The run against a real model | the third test of `cli/test/llm-real/real-model.llm-test.ts` |

## The question

After the context, every entry that needs a value has an id and its columns:

```text
e3: a row of orders with a value in every column (fill: all)
- status: character varying(20), not empty
- created_at: timestamp without time zone, not empty
- total_cents: bigint, not empty
- ship_by: date, may be empty
e4: a row of orders with only its mandatory columns (fill: required)
- status: character varying(20), not empty
…
```

The answer is one JSON object with an entry per id. A full row asks for every plain column. A minimal row asks for the mandatory columns that have no default. The entries of M6.1 carry no names, so the ids of the question stand for the "names" of AC-11.

## Findings

- **AC-13 tries the rows on the schema A, not on the migrated baseline.** The spec asks for "the database B migrated with the new snippets". For the bookshop without `order-status` (AC-15, AC-17) that database does not exist: the new foreign key fails on the baseline until the author adds the rows of the new table. So `mig make` builds the schema A from `schema/`, gives every table the generated rows of a baseline, and inserts each row with values through the row writer of the proof. A has the shape that B must reach. What this trial does not see: a clash with a row of the baseline in a unique column. `mig test` finds it.
- **No question while a `todo` is left.** The values could not be tried, and choice 5 of the spec says that every value is checked before it is written. With `--batch` and an open decision, the entries are written as in M6.1.
- **A server that failed on the question for the names is not asked again.** An answer that is wrong is another case: then the question for the test data is still asked.
- **The descriptions of the snippets that are being written go into the context only when the LLM wrote them.** A doc of MIG-Ace may name a value, as the comment in `llm-names.ts` says. A test gives the value `'ZANZIBAR'` for the rows that exist and searches the questions for it and for the rows of the baseline (AC-04).
- **A flow map cannot hold ` #`.** YAML reads it as a comment also inside quotes, and MigQL refuses the line. Such a row is written with its values below each other, each text in a block of its own. Every other row stands on one line, also when it is long: the other form needs three lines for every text.
- **A value is of the right kind by the type of its column.** A number for the numeric types, `true` or `false` for `boolean`, a text of one line for everything else: texts, dates, time stamps, uuids, enums. A number in the form `1.5e+300` is left out. `null` is left out: a full row needs a value.
- **The real model gave the same code twice.** `order_status.code` is unique, and the second row was refused. The last sentence of the question now says: "Two rows of a table get different values, above all in a column of a key or of a unique constraint." With it, both rows went in.
- **A ring of mandatory foreign keys** gives no order for the generated rows of the trial. Then no table gets them, the rows that need a referenced row are refused, and their values are left out. [M6.4](../specs/m6-4-corrections.md) handles rings.

## The run against a real model

| | |
|---|---|
| Model | `gemma-4-E2B-it-Q5_K_M.gguf`, Gemma 4 E2B with Q5_K_M quantization |
| Server | llama.cpp on the local network of the owner, `http://spark:27002/v1` |
| Date | 17 December 2026 |
| Scenario | the bookshop without `order-status`, `mig make order-status`, the answer `5` in the terminal |
| Time | 35 s for both questions |
| Result | passed: 11 of 11 values kept, 4 of 4 rows |

```yaml
testdata:
  - table: order_status
    fill: all
    row: { code: 'COMPLETED', label: 'Order Completed' }
  - table: order_status
    fill: required
    row: { code: 'PENDING', label: 'Order Pending' }
  - table: orders
    fill: all
    row: { status: 'COMPLETED', created_at: '2026-06-15T09:00:00Z', total_cents: 15000, ship_by: '2026-06-18' }
  - table: orders
    fill: required
    row: { status: 'COMPLETED', created_at: '2026-06-15T09:00:00Z', total_cents: 15000 }
```

Judgement: the values are plausible and pass the schema. They are not varied: both orders are the same, although the question asks for different values. A reviewer reads them more easily than `statusstatusstatus`, which is the goal. The first run, before the sentence about unique columns, kept 9 of 11 values. In the second run the same model gave a part name that is no slug in its answer about the names, so the snippets were named by MIG-Ace; the question for the test data was asked all the same.

## Proof of the tests

Some tests of this milestone were written together with their code. Twenty-four deliberate breaks of the new code ran against the tests: 21 made a test fail. Three did not, and each has a test now that the same break fails: the count of the values of an entry that was not asked for, an entry of the answer that is an array, and the descriptions of MIG-Ace in the context when the LLM gave no usable names.
