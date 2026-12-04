---
type: spec
status: open
milestone: M5.4
---

# M5.4 An LLM for the rows of a baseline

## Goal

`mig baseline` asks an LLM, where one is configured, for realistic rows: books with real titles, customers with names and addresses, orders that look like orders. The rows of M5.3 stay; the LLM adds more.

MIG-Ace gets its connection to an LLM here, built so that `mig make` of M6 uses it as well. Every test of `npm test` runs without an LLM: a fake answers from a committed file of questions and answers. A developer runs the same tests against a real local model by hand.

## Non-goals

- `mig make`, and the names of snippets that an LLM chooses. M6.
- An LLM in `mig test`. The proof uses the generated values of M5.3 only.
- An LLM that writes statements. See [the decision](../decisions/snippet-generation-is-a-main-feature.md).
- The setting `proxy`.
- A protocol other than the chat completions of OpenAI, which local servers such as llama.cpp, Ollama, vLLM and LM Studio offer.
- Streaming answers.

## Builds on

- [Answers after M4.7](../decisions/answers-after-m4-7.md), question 77: an LLM in the prototype, a fake for the tests. **[decided]**
- [M5.3](m5-3-test-data.md): `mig baseline`, the generated rows, the order of the tables.
- [M5.1](m5-1-mig-command-and-project-file.md): settings and their sources.
- [Configuration](../architecture/configuration.md): a machine setting never changes a result; a secret never in `migace.yaml`.
- The page [Configuration](../../website/src/pages/docs/configuration.md) of the website: `llm.endpoint`, `llm.model`, `llm.api-key`.

## Choices of this spec

Each is **[direction]**. Names are provisional.

1. **Only the schema goes to the LLM.** Names of tables and columns, types, lengths, whether a column may be empty, the text of check constraints, the comments of tables and columns. Never a row of any database.
2. **The LLM gives only the plain columns.** MIG-Ace fills the key, the foreign keys and the columns that the database computes. A model cannot know which keys exist.
3. **Every answer is checked by the database.** A row that the database refuses is dropped and counted. An LLM can never break a baseline; at worst it adds nothing.
4. **An LLM is a help, not a condition.** Without one, or when it fails, `mig baseline` writes the rows of M5.3 and says so.
5. **The fake knows exact questions.** A question that is not in its file is an error that prints the question, ready to paste. A test never depends on a model.
6. **`llm.endpoint` with `file:`** names a file of questions and answers instead of a server. That is how the acceptance tests, which run `mig` as a program, use the fake.

## Order of work

1. The interface of a language model, the fake and its file.
2. The questions for a table, from the model of the schema.
3. Reading and checking an answer, filling keys and foreign keys.
4. `mig baseline` with the fake.
5. The settings and the connection to a real server.
6. `npm run test:llm`, the manual run against a real model, with recording.

## Acceptance criteria

### The interface and the fake

- **M5.4-AC-01** A language model is one interface with one method: it takes a system text and a question and returns the text of the answer. `mig baseline` and the tests depend on the interface only.
- **M5.4-AC-02** The fake reads a YAML file that is a list of entries with the keys `system`, `question` and `answer`. A test of the fake shows the file format with a bookshop example.
- **M5.4-AC-03** The fake compares the system text and the question with an entry after it has replaced `\r\n` by `\n` and removed white space at the ends of lines, so that a file checked out on Windows still matches.
- **M5.4-AC-04** A question that no entry has is an error. The message has the file, and the system text and the question in the form of an entry, so that a developer can paste it and write the answer.
- **M5.4-AC-05** The committed file of the tests is `cli/test/llm/answers.yaml`. A test fails when an entry of the file is never asked by any test, so that the file does not collect old questions.

### The questions

- **M5.4-AC-06** `mig baseline` asks one question per table, in the order of M5.3. It names the table, its comment, its plain columns with the facts of choice 1, the tables that it references by name, and the number of rows. It asks for a JSON array of objects with exactly the plain columns.
- **M5.4-AC-07** Plain are the columns that are no part of the primary key, no part of a foreign key, and not computed by the database. A table without a plain column is not asked about.
- **M5.4-AC-08** The same project gives the same questions, byte for byte, on every system. The tables of the ledger are never in a question.
- **M5.4-AC-09** No question contains a value of a row. A test makes a baseline of a database with rows and finds none of their values in the questions.

### The answers

- **M5.4-AC-10** The answer may hold text around the array, and the array may stand in a fenced block. MIG-Ace takes the first JSON array that it finds. An answer without one is reported for the table, which gets no rows of the LLM.
- **M5.4-AC-11** A key of an object that is no plain column of the table is ignored, and reported once per table. A plain column that an object leaves out gets the generated value of M5.3 for `fill: all`.
- **M5.4-AC-12** The key of every row is generated as in M5.3. A foreign key takes the keys of the rows of the referenced table in turn, so that the rows spread over it. A foreign key that may be empty is filled too.
- **M5.4-AC-13** Every row is inserted on its own, behind a savepoint. A row that the database refuses is dropped. The summary has, per table, the rows of M5.3, the rows of the LLM, and the number of dropped rows with the first message of PostgreSQL.
- **M5.4-AC-14** The rows of the LLM are inserted after the rows of M5.3 of the same table, so the rows that the coverage rule needs are always there.

### `mig baseline`

- **M5.4-AC-15** With `llm.endpoint` set, `mig baseline` asks the LLM. `--no-llm` makes the baseline without it. `--llm-rows <n>` sets the number of rows per table, default 5, at most 100.
- **M5.4-AC-16** Without `llm.endpoint`, `mig baseline` works as in M5.3 and says in one line that an LLM could add realistic rows, with the name of the setting.
- **M5.4-AC-17** When the LLM cannot be reached, answers with an error, or takes longer than `llm.timeout`, the command writes a warning, makes the baseline with the rows of M5.3 for the tables that are left, and ends with exit code 0. The summary says which tables got no rows of the LLM and why.
- **M5.4-AC-18** A test with the fake makes a baseline of the bookshop with rows of the LLM, and `mig test` passes on it. The rows of the fake are realistic bookshop rows, written by hand.

### The settings and the real connection

- **M5.4-AC-19** The machine settings `llm.endpoint`, `llm.model`, `llm.api-key` and `llm.timeout` are built, with the sources of M5.1. `llm.timeout` is in seconds, default 300, because a local model can be slow. M5.1-AC-11 no longer refuses them.
- **M5.4-AC-20** `llm.endpoint` is the base address of a server, such as `http://localhost:8080/v1`, or `file:` followed by the path of a file of the fake, relative to the project folder.
- **M5.4-AC-21** `llm.api-key` in `migace.yaml` is an error that says: a secret never goes into a committed file; use `MIGACE_LLM_API_KEY` or the user file. The key never appears in output, in a message or in a log: `mig config` prints `(set)`.
- **M5.4-AC-22** The connection sends `POST <endpoint>/chat/completions` with the model, the system text and the question as two messages, and temperature 0. With a key, it sends `Authorization: Bearer <key>`. It takes the text of the first choice.
- **M5.4-AC-23** A test of the connection runs against a small HTTP server in the test process, which answers as an OpenAI server does, and as one that fails: an error status, a wrong body, no answer before the time limit. No test of `npm test` uses the network outside the test process.
- **M5.4-AC-24** `mig config` shows the four settings, the key as `(set)`.

### By hand, with a real model

- **M5.4-AC-25** `npm run test:llm` runs the tests of the questions and answers against the server of `MIGACE_LLM_ENDPOINT` and `MIGACE_LLM_MODEL`. Without them it ends with a message that names both variables. `npm test` and the workflow never run it.
- **M5.4-AC-26** These tests check what a real model must achieve: every table of the bookshop gets an answer from which at least half of the asked rows are inserted.
- **M5.4-AC-27** `npm run test:llm -- --record` writes the answers of the real model into `cli/test/llm/answers.yaml`, for every question that the tests ask. The developer reviews the diff, as with `npm run test:generate`.
- **M5.4-AC-28** The journal has the model, the server and the results of the first manual run.

### Documentation

- **M5.4-AC-29** The page Configuration says that an LLM also fills new baselines, and that only the schema is sent to it. The status page says what is built. The README of the bookshop says how its baseline was made.

## Open points

- The text of the questions. It will change with the first real models; the fake file changes with it.
- Whether a team wants a model per project. `llm.model` may stand in `migace.yaml` as a team default, as every machine setting may.
