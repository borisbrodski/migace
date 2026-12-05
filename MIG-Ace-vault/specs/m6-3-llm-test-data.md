---
type: spec
status: open
milestone: M6.3
---

# M6.3 Realistic test data in generated snippets, and the context of the LLM

## Goal

With an LLM configured, the test data entries that `mig make` writes get realistic values: a customer with a name and an address, a review with a sentence, not `name_name_name`. The LLM understands what the tables are for, because it sees the whole schema with its comments, as much as its context allows.

The context of the LLM is built in one place. The questions of `mig baseline` (M5.4) and of `mig make` (M6.2 and this spec) all use it.

## Non-goals

- Test data entries for snippets written by hand. The quick fix of the editor is M8.
- An LLM that writes a statement, a condition, or a value for the rows that exist.
- Counting tokens exactly with the tokenizer of a model.

## Builds on

- [Answers after M5.4](../decisions/answers-after-m5-4.md), question 82. **[decided]**
- [M6.1](m6-1-mig-make.md): the test data entries of a generated snippet, the check after writing.
- [M6.2](m6-2-llm-names.md): the question for names and descriptions.
- [M5.4](m5-4-llm-rows.md): the interface of a language model, the fake, the connection, `npm run test:llm`, and the rule that no row of a database goes to the LLM.
- [M5.3](m5-3-test-data.md): test data entries, `any`, named rows, generated values.

## Choices of this spec

Each is **[direction]**.

1. **The context is a text of the schema A.** For each table: its name and comment, its columns with type, length, whether they may be empty, default and comment, its keys, unique constraints, checks and foreign keys. Then the labels of enums and the checks of domains. No row, no value that an author gave.
2. **What matters most comes first.** The tables of the question, then the tables that they reference or that reference them, one step further at a time, then all other tables by name. Then the descriptions of the snippets that are being written, then those of the existing snippets that touched the tables of the question, newest first. A table is in the context whole or not at all.
3. **The length is estimated**, four characters to a token. A quarter of `llm.context-length` is kept free for the answer.
4. **The LLM writes the values of the entries; MIG-Ace keeps the structure.** The entries of M6.1 stay: the table, `fill`, and the names. The LLM gives values for the plain columns of M5.4. Keys stay generated, foreign keys stay `any` or a named row.
5. **Every value is checked before it is written.** A row that the database refuses, or a value that is no literal of MigQL, falls back to the entry of M6.1 without that value.

## Acceptance criteria

### The context

- **M6.3-AC-01** One function builds the context from a model, the tables of the question, the descriptions of choice 2, and a budget in tokens. `mig baseline`, the question of M6.2 and the question of this spec use it.
- **M6.3-AC-02** The context has the facts of choice 1 in the order of choice 2. A test with the bookshop shows the whole text.
- **M6.3-AC-03** With a small budget, tables are left out from the end, whole. The context then ends with the line `Not shown: 4 tables (order_status, review, …).` The tables of the question are always in, also when they alone are longer than the budget; then the command warns once that the context is longer than `llm.context-length`.
- **M6.3-AC-04** The context holds no row of a database and no value that an author gave in an answer of M6.1. A test makes a baseline with rows and gives answers with values, and finds none of them in any question.
- **M6.3-AC-05** The same project gives the same context, byte for byte, on every system.
- **M6.3-AC-06** The machine setting `llm.context-length`, in tokens, default 8,000, is built with the sources of M5.1 and shown by `mig config`. A value below 1,000 is an error.

### `mig baseline` with the context

- **M6.3-AC-07** The question of M5.4 for a table has the context of choice 2 before its own text. The committed file of the fake gets the new questions. The answers of the fake do not change.
- **M6.3-AC-08** The question of M6.2 has the context of the tables that the parts touch.

### Values for the entries of a generated snippet

- **M6.3-AC-09** With `llm.endpoint` set and without `--no-llm`, `mig make` asks one question for the test data of each snippet that it writes, after the question of M6.2. The question has the context, the entries of the snippet with their tables, their `fill` and their names, and for each the plain columns that need a value: all of them for `fill: all`, the mandatory ones for `fill: required`.
- **M6.3-AC-10** The system text says what the rows are for: test rows that a developer reads in a review and that a proof inserts into a database; they look like rows of a real application, and they keep to the checks and lengths of the schema.
- **M6.3-AC-11** The answer is one JSON object with an entry per name, each with the values of its columns. It is read as in M5.4.
- **M6.3-AC-12** A value is written into the entry as a literal of MigQL: a text in quotes, a number, `true` or `false`, a date or a time stamp as a text. A value of the wrong kind for its column, a key that is no plain column of the table, and a missing entry leave that value out; the entry keeps what it has. The report counts what was left out.
- **M6.3-AC-13** Before the files are written, `mig make` inserts the rows of every entry with values into the database B migrated with the new snippets, in the order of the entries, as `mig test` would. An entry whose row is refused loses its values from the LLM and is written as in M6.1, with a warning that names the entry and the message of PostgreSQL.
- **M6.3-AC-14** When the LLM fails or answers badly, the entries are written as in M6.1, with a warning, and the command goes on.
- **M6.3-AC-15** After `mig make` with the fake, `mig test` passes on the copy of the bookshop of M6.1-AC-37. The written entries are compared whole in the test.

### Tests

- **M6.3-AC-16** The fake answers in `npm test`, with answers written by hand, among them one with a value that a check of the schema refuses and one with a key that is no column.
- **M6.3-AC-17** `npm run test:llm` asks a real model for the test data of the snippet of M6.1-AC-37, inserts the rows, and asks that at least half of the values are kept. The journal has the model, the values and a judgement.

### The website

- **M6.3-AC-18** The page Generated snippets says that an LLM fills the test data with realistic values and what it sees; the page Configuration has `llm.context-length`. The status page says what is built.
