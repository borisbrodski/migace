---
type: spec
status: open
milestone: M6.2
---

# M6.2 `mig make` with an LLM: names and grouping

## Goal

With an LLM configured, `mig make` asks it how many snippets the changes deserve, what each is called, what its parts are called, and what its `doc` line says. The statements stay exactly those of M6.1. An LLM that answers badly costs the names, never the snippets.

## Non-goals

- An LLM that writes or changes a statement, a value or a condition. See [the decision](../decisions/snippet-generation-is-a-main-feature.md).
- Renaming a snippet that exists. Names are chosen once.
- An LLM in the questions of M6.1. The author answers them.

## Builds on

- [Snippet generation](../architecture/snippet-generation.md): with an LLM, it chooses names and the number of snippets. **[decided]**
- [M6.1](m6-1-mig-make.md): the parts, their order, the files.
- [M5.4](m5-4-llm-rows.md): the interface of a language model, the fake with its committed file, the connection, `npm run test:llm`.

## Choices of this spec

Each is **[direction]**.

1. **The LLM sees the parts, not the statements.** For each part: an id, the table, the kind of change (`add column`, `add foreign key` …), the names of the objects, and the parts that it must come after. Never a value, an expression or a row.
2. **The LLM groups and names; MIG-Ace orders.** The answer assigns every part id to a snippet and gives the names. MIG-Ace keeps the order of M6.1 inside a snippet and orders the snippets by what their parts need.
3. **A wrong answer falls back to M6.1** for this command, with a warning that says what was wrong.

## Acceptance criteria

### The question

- **M6.2-AC-01** With `llm.endpoint` set, and without `--no-llm`, `mig make` asks one question after the questions of M6.1 are answered, before any file is written.
- **M6.2-AC-02** The question has the facts of choice 1 for every part, and asks for one JSON object: a list of snippets, each with `name`, `doc` and its parts as a list of objects with `id` and `name`.
- **M6.2-AC-03** The question holds no value, no expression and no default of a column. A test generates parts with values that the author gave and finds none of them in the question.
- **M6.2-AC-04** The same changes give the same question, byte for byte. A `todo` part is in the question like any other.
- **M6.2-AC-05** `mig make <name>` and `--single-snippet` still ask the LLM, for the part names and the `doc` line only; the answer must then have one snippet, and a given name stays.

### The answer

- **M6.2-AC-06** The answer is taken as in M5.4: the first JSON object, also inside a fenced block.
- **M6.2-AC-07** The answer is wrong when a part id is missing, is given twice or is unknown; when a name is not a valid slug; when two snippets or two parts of one snippet have the same name; when a snippet name is the name of a snippet that exists; when a `doc` line is empty or has more than one line; or when the snippets cannot be ordered because two of them need each other. Each case has a test with the warning that names it.
- **M6.2-AC-08** With a wrong answer, a failed connection or a timeout, `mig make` writes the snippets of M6.1, warns, and ends as it would without an LLM.
- **M6.2-AC-09** With a right answer, `mig make` writes the snippets of the answer. The statements of every part, their test data entries and the result of the check after writing are those of M6.1 for the same changes: a test compares the parts without their names.
- **M6.2-AC-10** The report shows each snippet with its `doc` line, as the page Generated snippets does.

### Tests

- **M6.2-AC-11** The fake of M5.4 answers in `npm test`. Its file gets the questions of the tests of this spec and answers written by hand, among them the wrong answers of M6.2-AC-07.
- **M6.2-AC-12** `npm run test:llm` asks a real model the question for the changes of M6.1-AC-36 and checks that its answer is right in the sense of M6.2-AC-07. The journal has the model and its answer.
- **M6.2-AC-13** The page Generated snippets says which facts are sent to the LLM. The status page says what is built.

## Open points

- The text of the question, which changes with the first real models.
