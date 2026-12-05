---
type: spec
status: open
milestone: M6.2
---

# M6.2 `mig make` with an LLM: names, grouping and descriptions

## Goal

With an LLM configured, `mig make` asks it how many snippets the changes deserve, what each is called, what its parts are called, and the descriptions of the snippets and of every part. The descriptions are written for the administrators who run the script on production, see [the decision](../decisions/descriptions-for-administrators.md). The statements stay exactly those of M6.1. An LLM that answers badly costs the names and the descriptions, never the snippets.

## Non-goals

- An LLM that writes or changes a statement, a value or a condition. See [the decision](../decisions/snippet-generation-is-a-main-feature.md).
- Renaming a snippet that exists. Names are chosen once.
- An LLM in the questions of M6.1. The author answers them.

## Builds on

- [Snippet generation](../architecture/snippet-generation.md): with an LLM, it chooses names and the number of snippets. **[decided]**
- [M6.1](m6-1-mig-make.md): the parts, their order, the files.
- [M5.4](m5-4-llm-rows.md): the interface of a language model, the fake with its committed file, the connection, `npm run test:llm`.
- [M5.6](m5-6-descriptions-in-the-script.md): `doc` of a part, the comments in the script, the texts for administrators of every construct.

## Choices of this spec

Each is **[direction]**.

1. **The LLM sees the parts, not the statements.** For each part: an id, the table, the kind of change (`add column`, `add foreign key` …), the names of the objects, the text `For administrators` of its construct, and the parts that it must come after. Never a value, an expression or a row.
2. **The LLM groups and names; MIG-Ace orders.** The answer assigns every part id to a snippet and gives the names. MIG-Ace keeps the order of M6.1 inside a snippet and orders the snippets by what their parts need.
3. **A wrong answer falls back to M6.1** for this command, with a warning that says what was wrong.

## Acceptance criteria

### The question

- **M6.2-AC-01** With `llm.endpoint` set, and without `--no-llm`, `mig make` asks one question after the questions of M6.1 are answered, before any file is written.
- **M6.2-AC-02** The question has the facts of choice 1 for every part, and asks for one JSON object: a list of snippets, each with `name`, `doc` and its parts as a list of objects with `id`, `name` and `doc`.
- **M6.2-AC-03** The system text of the question says for whom the descriptions are: administrators who run the script on a production database, who did not write the change, and who must judge from the comment what the part changes, which lock it takes and for how long, whether data is at risk, and what to look at when it fails. It asks for plain sentences, no marketing, nothing that the facts do not say, and at most three sentences for a part.
- **M6.2-AC-04** The question holds no value, no expression and no default of a column. A test generates parts with values that the author gave and finds none of them in the question.
- **M6.2-AC-05** The same changes give the same question, byte for byte. A `todo` part is in the question like any other.
- **M6.2-AC-06** `mig make <name>` and `--single-snippet` still ask the LLM, for the part names and the `doc` line only; the answer must then have one snippet, and a given name stays.

### The answer

- **M6.2-AC-07** The answer is taken as in M5.4: the first JSON object, also inside a fenced block.
- **M6.2-AC-08** A `doc` of a part that is empty or longer than 600 characters is replaced by the description of M6.1 for that part, with a warning; the rest of the answer is kept.
- **M6.2-AC-09** The answer is wrong when a part id is missing, is given twice or is unknown; when a name is not a valid slug; when two snippets or two parts of one snippet have the same name; when a snippet name is the name of a snippet that exists; when the `doc` of a snippet is empty; or when the snippets cannot be ordered because two of them need each other. Each case has a test with the warning that names it.
- **M6.2-AC-10** With a wrong answer, a failed connection or a timeout, `mig make` writes the snippets of M6.1, warns, and ends as it would without an LLM.
- **M6.2-AC-11** With a right answer, `mig make` writes the snippets of the answer. The statements of every part, their test data entries and the result of the check after writing are those of M6.1 for the same changes: a test compares the parts without their names.
- **M6.2-AC-12** The report shows each snippet with its `doc` line, as the page Generated snippets does.

### Tests

- **M6.2-AC-13** The fake of M5.4 answers in `npm test`. Its file gets the questions of the tests of this spec and answers written by hand, among them the wrong answers of M6.2-AC-09.
- **M6.2-AC-14** `npm run test:llm` asks a real model the question for the changes of M6.1-AC-37 and checks that its answer is right in the sense of M6.2-AC-09. The journal has the model and its answer.
- **M6.2-AC-15** `npm run test:llm` also shows the descriptions of the real model in its output, so that the developer can judge them. The journal has a few of them, and the judgement.
- **M6.2-AC-16** The page Generated snippets says which facts are sent to the LLM, and that the LLM writes the descriptions for administrators. The status page says what is built.

## Open points

- The text of the question, which changes with the first real models.
